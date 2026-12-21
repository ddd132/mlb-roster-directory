// The existing pitch-by-pitch engine and official scorer are shared with the draft game.
import {simulateGame} from '../draft/game.js?v=29-pen';
import {seeded,shuffle,POSITIONS,clamp} from '../draft/model.js';
import {eligibleLineup} from '../draft/draft.js';
import {canField,fieldingSkill,isOutfield} from '../draft/fielding.js';
import {pitchingRoom,canStart} from '../draft/pitching-roles.js';
import {leagueStarter,recentLoad,catcherRest,restingReliever} from '../draft/lineup.js?v=27-dev';
import {addGameTotals,blankStats,BAT_KEYS,PITCH_KEYS,rates,innings,fieldTotals} from '../draft/box-score.js';
import {warEnvironment,playerWar} from '../draft/war.js';
const divisions={'美東':'BAL BOS DET NYA TOR','美中':'CHA CLE KCA MIN ML4','美西':'CAL OAK SEA TEX','國東':'ATL FLO MON NYN PHI','國中':'CHN CIN HOU PIT SLN','國西':'COL LAN SDN SFN'};
const teams=Object.values(divisions).join(' ').split(' ');
const index=t=>teams.indexOf(t),league=t=>index(t)<14?'AL':'NL';
const games=y=>y===1995?144:y===2020?60:162;
const scheduleCache=new Map();
function schedule(year,seed,len){
 const key=year+'-'+seed;
 if(scheduleCache.has(key))return scheduleCache.get(key);
 const days=Array.from({length:len},()=>[]),rounds=games(year)/3;
 for(const offset of [0,14]){
  const a=shuffle(teams.slice(offset,offset+14),seeded(key+offset));
  for(let r=0;r<rounds;r++){
   const start=Math.floor(r*(len-3)/(rounds-1));
   for(let i=0;i<7;i++){
    const pair=[a[i],a[13-i]];
    if((Math.floor(r/13)+(r%13)%2+i)%2)pair.reverse();
    // In two halves, reverse each pairing for exactly equal home dates.
    if(r>=rounds/2)continue;
    const second=Math.floor((r+rounds/2)*(len-3)/(rounds-1));
    for(let n=0;n<3;n++){days[start+n].push(pair);days[second+n].push([pair[1],pair[0]])}
   }
   a.splice(1,0,a.pop())
  }
 }
 scheduleCache.set(key,days);return days
}
function init(w){
 const byTeam=Object.fromEntries(teams.map(t=>[t,{w:0,l:0,r:0,ra:0,home:0,homeW:0,last:[],stats:{},startingOuts:0,bullpenOuts:0}]));
 w.v=6;w.archive??={};
 w.season={year:w.year,manager:w.me,from:w.day,byTeam,results:[],usage:{},injuries:{},names:{}};
 if(w.day>0&&w.phase==='season')for(const t of teams)w.teams[t].board.partial=true;
}
function rollover(w){
 const s=w.season;
 if(s.results.length){
  const {usage,injuries,...summary}=s;
  w.archive[s.year]=JSON.stringify(summary)
 }
 init(w)
}
const counting=(x,ks)=>ks.map(k=>x[k]||0);
function convert(a){
 const [k,bb,hr,safe]=a,contact=Math.max(.2,1-k-bb-.009);
 return {k,bb,hbp:.009,hr:hr/contact,hit:safe/Math.max(.15,contact-hr),double:.216,triple:.027}
}
function makePlayer(p,model,D,year,center){
 const u=p.career.units[0],v=u.v,isP=p.r==='P',rng=seeded('hands'+p.id);
 const speed=clamp(27+(v[4]-50)*.15,23,31),pos=!isP&&['SP','RP','P'].includes(p.pos)?'DH':p.pos;
 const ability=clamp(50+((v[0]*.26+v[1]*.22+v[2]*.3+v[3]*.22)-50)*2,5,98);
 const profile={ability,ground:.435,metrics:[0],rates:convert(D.rates(u,model,7,0,year,center)),splits:{}};
 for(const hand of ['R','L'])profile.splits[hand]={rates:convert(D.rates(u,model,7,hand==='R'?.28:-.72,year,center))};
 const sp=p.pos==='SP/DH'||u.mu[4]>=49;
 if(isP)profile.stat={gamesStarted:sp?30:0,gamesPitched:sp?31:60,outs:sp?Math.round(clamp(480+(v[4]-52)*7,395,610)):185};
 const fieldPositions=pos==='OF'?['LF','CF','RF']:pos==='IF'?['2B','3B','1B']:pos==='?'?['LF','RF']:[pos];
 const player={id:p.id,jerseyNumber:p.jerseyNumber,name:p.name,roles:[isP?'pitching':'hitting'],position:isP?(sp?'SP':'RP'):pos,
  bats:['L','R','S'].includes(p.entry?.hands?.[0])?p.entry.hands[0]:rng()<.32?'L':'R',throws:['L','R'].includes(p.entry?.hands?.[1])?p.entry.hands[1]:rng()<.28?'L':'R',speed,fieldPositions,defense:Object.fromEntries(fieldPositions.map(k=>[k,{rating:clamp(v[6]-50,-18,18)}])),
  hitting:profile,pitching:profile,pitchContact:{},pitchMix:{FF:.56,SL:.24,CH:.20},
  baserunning:{eliteSpeed:speed>29,speedFactor:clamp((speed-27)/3,-1,1),sbaRate:clamp(.085*Math.exp((v[4]-50)*.075),.004,.57),sbSuccess:clamp(.726+(v[5]-50)*.009,.4,.94),pitcherFactor:1}};
 // Preserve the native range and apply the shared shift once, including in live plays.
 if(isOutfield(pos)&&!isP){
  const base=fieldingSkill(player,pos).range;
  player.fielding={};
  for(const k of ['LF','CF','RF'])if(k!==pos){
   const skill=fieldingSkill(player,k);
   player.fielding[k]={...skill,range:base+skill.range}
  }
 }
 if(p.pos==='SP/DH'){
  const bat=makePlayer({...p,r:'B',pos:'DH',career:{units:[p.career.units[1]]}},model,D,year,center);
  Object.assign(player,{position:'TWP',roles:['pitching','hitting'],bats:'L',throws:'R',
   hitting:bat.hitting,speed:bat.speed,baserunning:bat.baserunning,fieldPositions:['DH'],defense:bat.defense})
 }
 return player
}
function setup(w,d,D){
 const cache=new Map(),pool={players:{},league:convert(D.environment(w.year))};
 // Recenter the league once a month. Preserve every player-to-player difference.
 if(!w.season.center||w.day%28===0){
  const center={};
  for(const r of ['P','B']){
   const group=w.ps.filter(p=>p.s==='A'&&p.r===r);
   const total=[0,0,0,0];let sum=0;
   for(const p of group){
    const u=p.career.units[0],weight=r==='P'?(u.mu[4]>=49?1.6:1):clamp(1+(p.grade-50)*.06,.45,1.45);
    sum+=weight;total.forEach((v,i)=>total[i]+=u.v[i]*weight)
   }
   center[r]=total.map(x=>sum?x/sum:50)
  }
  w.season.center=center
 }
 function profile(p){
  if(!cache.has(p.id))cache.set(p.id,makePlayer(p,d.model,D,w.year,w.season.center));
  return pool.players[p.id]=cache.get(p.id)
 }
 const day=w.day,s=w.season,groups=Object.fromEntries(teams.map(t=>[t,[]]));
 for(const p of w.ps)if(groups[p.t]&&['A','M','R'].includes(p.s)&&(s.usage[p.id]?.until??0)<=day&&(p.s==='A'||!(p.recall>day)))groups[p.t].push(p);
 return {pool,profile,groups}
}
function prepare(w,t,ctx,depth,register,loans=new Set()){
 const {groups,pool,profile}=ctx,s=w.season,r=s.byTeam[t],day=w.day;
 const healthy=groups[t],active=healthy.filter(p=>p.s==='A'||loans.has(p.id));
 const focus=new Set(active.filter(p=>p.t===w.me&&p.focusTeam===w.me).map(p=>p.id));
 const hitters=active.filter(p=>p.r==='B'||p.pos==='SP/DH').map(profile),arms=active.filter(p=>p.r==='P').map(profile);
 // Prefer normal registration. Emergency loans expire with this game.
 function promote(role,match,keep=[]){
  if(!register)return false;
  const candidates=healthy.filter(p=>['R','M'].includes(p.s)&&!loans.has(p.id)&&match(profile(p)))
   .sort((a,b)=>(t===w.me&&depth?(depth.get(a.id)??Infinity)-(depth.get(b.id)??Infinity):0)||
    Number(b.s==='R')-Number(a.s==='R')||b.level-a.level||b.grade-a.grade||a.id-b.id);
  let result;
  try{result=register(t,role,candidates,new Set(keep))}
  catch(e){
   if(t!==w.me||!e.rosterPause)throw e;
   const reserve=candidates[0];
   if(!reserve){
    if(isOutfield(role)&&hitters.length>=9)return false;
    throw e
   }
   loans.add(reserve.id);
   return true
  }
  // A newly signed free agent was outside the club when today's groups were built.
  if(result&&result.t===t&&result.s==='A'&&!healthy.includes(result))healthy.push(result);
  return Boolean(result)
 }
 const rebuild=()=>prepare(w,t,ctx,depth,register,loans);
 let startingBats=[];
 for(let n=0;n<18;n++){
  const rested=p=>!catcherRest(p,s.usage[p.id],day,false);
  const backup=hitters.some(p=>canField(p,'C')&&rested(p));
  const lineup=eligibleLineup(hitters,undefined,(p,k)=>canField(p,k)&&(k!=='C'||!backup||rested(p))),gap=lineup.find(x=>!x.id);
  if(!gap){startingBats=lineup.map(x=>x.id);break}
  const keep=t!==w.me&&hitters.length<9?hitters.map(p=>p.id):lineup.map(x=>x.id);
  if(promote(gap.position,p=>canField(p,gap.position),keep))return rebuild();
  // Emergency defense uses only a player already on the active roster.
  if(hitters.length<9&&gap.position!=='DH'&&promote('DH',p=>canField(p,'DH'),hitters.map(p=>p.id)))return rebuild();
  const unused=hitters.filter(p=>p.position!=='TWP'&&!lineup.some(x=>x.id===p.id));
  const emergencyOF=t===w.me&&isOutfield(gap.position);
  const id=unused.sort((a,b)=>emergencyOF?b.speed-a.speed||a.id-b.id:Number(b.position==='?')-Number(a.position==='?'))[0]?.id;
  if(!id&&t!==w.me){
   // Pitching rest limits apply to pitching. Reserve the actual starter
   // and bullpen depth before borrowing a healthy arm for the batting order.
   const canPitch=p=>day-(s.usage[p.id]?.lastStart??-10)>=5&&!restingReliever(s.usage[p.id],day);
   const rotation=arms.filter(canStart).sort((a,b)=>b.pitching.ability-a.pitching.ability);
   const offset=(r.w+r.l)%Math.max(1,Math.min(5,rotation.length));
   const turn=rotation.slice(offset,5).concat(rotation.slice(0,offset),rotation.slice(5));
   const starter=turn.find(p=>canPitch(p)&&pitchingRoom(p,s.usage[p.id],{starter:true})>=3)
    ||arms.find(p=>!canStart(p)&&canPitch(p)&&pitchingRoom(p,s.usage[p.id],{starter:false,high:true})>=6)
    ||turn.find(canPitch);
   const priority=p=>!canPitch(p)?0:canStart(p)?1:2;
   const sub=arms.filter(p=>p!==starter&&p.position!=='TWP').sort((a,b)=>priority(a)-priority(b)||
    recentLoad(s.usage[a.id],day)-recentLoad(s.usage[b.id],day)||a.pitching.ability-b.pitching.ability)[0];
   if(sub&&arms.length>2){
    arms.splice(arms.indexOf(sub),1);
    const rates=convert([.42,.035,.006,.22]);
    const hitting={...sub.hitting,ability:5,rates,splits:{L:{rates},R:{rates}}};
    hitters.push(pool.players[sub.id]={...sub,emergencyBat:true,roles:['hitting'],position:'DH',fieldPositions:['DH'],hitting});
    continue
   }
  }
  if(!id)throw Error(t+' 無法組成九人打線（可用野手 '+hitters.length+'、投手 '+arms.length+'，第 '+day+' 天，v25）');
  const i=hitters.findIndex(p=>p.id===id);
  const backupBat={...hitters[i],fieldPositions:[...hitters[i].fieldPositions,gap.position]};
  if(emergencyOF){
   const base=fieldingSkill(backupBat,gap.position);
   backupBat.fielding={...backupBat.fielding,[gap.position]:{...base,range:base.range-.029,errorRate:base.errorRate+.029*.23}}
  }
  hitters[i]=pool.players[id]=backupBat;
 }
 const priority=p=>p.position==='TWP'||focus.has(p.id);
 const sp=arms.filter(canStart).sort((a,b)=>Number(priority(b))-Number(priority(a))||b.pitching.ability-a.pitching.ability);
 const club={name:w.teams[t].name,games:r.w+r.l,opening:active.map(p=>p.id),lastDay:r.lastDay,startingOuts:r.startingOuts,bullpenOuts:r.bullpenOuts};
 const config={rotation:sp.slice(0,5).map(p=>p.id),lineup:POSITIONS.map(position=>({position,id:null})),bench:[],strategy:w.teams[t].board.team.manager?.style===0?'leverage':'rest'};
 const ids=a=>a.map(p=>p.id);
 const starter=()=>leagueStarter(ids(arms),config,pool,s.usage,{day,clubs:[club]},0);
 const restedArm=p=>day-(s.usage[p.id]?.lastStart??-10)>=5&&!restingReliever(s.usage[p.id],day);
 let starterId;
 try{starterId=starter().starter}catch(e){
  if(!e.message.includes('沒有可用先發投手'))throw e;
  if(promote('先發投手',p=>canStart(p)&&restedArm(p)&&pitchingRoom(p,s.usage[p.id],{starter:true})>=3))return rebuild();
  if(t===w.me)throw e;
  // AI bullpen day. Only the game-local profile changes, never the saved role or usage.
  const ready=p=>!canStart(p)&&restedArm(p)&&pitchingRoom(p,s.usage[p.id],{starter:false,high:true})>=6;
  const options=arms.filter(ready).sort((a,b)=>recentLoad(s.usage[a.id],day)-recentLoad(s.usage[b.id],day)||
   (s.usage[a.id]?.seasonStarts||0)-(s.usage[b.id]?.seasonStarts||0)||b.pitching.ability-a.pitching.ability);
  // Keep enough relief behind the opener. If the pen is depleted, allow a
  // rested SP one short outing beyond his projection, within the 216 IP ceiling.
  const outs=p=>s.usage[p.id]?.outs||0;
  const reserve=options.length<4&&sp.filter(restedArm).sort((a,b)=>outs(a)-outs(b)).map(p=>{
   // Recalculate the workload from this season's actual outs, capped at five more innings.
   const starts=s.usage[p.id]?.seasonStarts??0;
   const pitcher={role:'starter',score:p.pitching.ability,inningsCap:outs(p)+15,
    seasons:[{starts,games:starts+(s.usage[p.id]?.reliefGames||0),outs:outs(p)}]};
   return {...p,draftRating:{pitcher}}
  }).find(p=>pitchingRoom(p,s.usage[p.id],{starter:true})>=15);
  const opener=reserve||options[0];
  if(!opener){
   if(promote('後援投手',p=>p.roles.includes('pitching')&&ready(p),config.rotation))return rebuild();
   throw e
  }
  pool.players[opener.id]=reserve||{...opener,draftRating:{pitcher:{
   role:'swing',score:opener.pitching.ability,inningsCap:outs(opener)+6
  }}};
  config.rotation=[opener.id,...config.rotation.filter(id=>id!==opener.id).slice(0,4)];
  starterId=starter().starter
 }
 const eligible=p=>p.id!==starterId&&!config.rotation.includes(p.id)&&(s.usage[p.id]?.seasonStarts||0)<3&&day-(s.usage[p.id]?.lastStart??-10)>=5;
 const room=p=>pitchingRoom(p,s.usage[p.id],{starter:false,high:true});
 const available=p=>eligible(p)&&room(p)>=12;
 const relief=p=>available(p)&&pitchingRoom(p,s.usage[p.id],{starter:false})>=12;
 const pen=arms.filter(relief);
 // After September expansion a thin AI bullpen can run out of legal pitchers in extras.
 // Use open active slots for rested reserves. Never displace a regular to reach this target.
 if(t!==w.me&&w.year<2020&&day>=(w.year===1995?129:156)&&pen.length<8&&register&&
    w.ps.filter(p=>p.t===t&&p.s==='A').length<40&&
    promote('後援投手',p=>p.roles.includes('pitching')&&!canStart(p)&&relief(p)&&restedArm(p)&&
      healthy.some(q=>q.id===p.id&&q.s==='R'),ids(active)))return rebuild();
 // Four innings is a planning buffer, not the minimum for a short appearance.
 // The engine still enforces the actual workload at each pitching change.
 const short=t!==w.me&&pen.length<4?arms.filter(p=>eligible(p)&&!canStart(p)&&room(p)>=3&&room(p)<12):[];
 // Build depth before first pitch. Protect the rotation, primary bullpen and lineup.
 if(t!==w.me&&register&&pen.length<4&&
    promote('備援投手',p=>p.roles.includes('pitching')&&!canStart(p)&&relief(p)&&restedArm(p),
     [starterId,...config.rotation,...ids(pen),...startingBats]))return rebuild();
 if(!pen.length&&!short.length&&
    promote('後援投手',p=>p.roles.includes('pitching')&&!canStart(p)&&relief(p),[starterId,...config.rotation,...ids(pen)]))return rebuild();
 config.closer=(pen.length?pen:short).sort((a,b)=>b.pitching.ability-a.pitching.ability)[0]?.id;
 // Start a focused bat when there is a legal fit. Rotate competing priorities by recent use.
 config.dynastyBats=new Map();
 for(const p of hitters){
  if(!priority(p))continue;
  // Earlier seasons use the DH on days off the mound. Keep an emergency ninth bat available.
  if(p.position==='TWP'&&starterId===p.id&&w.year<2022&&hitters.length>9){
   const others=hitters.filter(q=>q!==p);
   const rested=q=>!catcherRest(q,s.usage[q.id],day,false);
   const backup=others.some(q=>canField(q,'C')&&rested(q));
   if(eligibleLineup(others,undefined,(q,k)=>canField(q,k)&&(k!=='C'||!backup||rested(q))).every(x=>x.id)){p.roles=['pitching'];continue}
  }
  const recent=(s.usage[p.id]?.starts||[]).filter(d=>day-d<=10).length;
  if(recent<9)config.dynastyBats.set(p.id,20-recent)
 }
 config.dynastyPen=new Set(arms.filter(p=>focus.has(p.id)&&!canStart(p)).map(p=>p.id));
 const roster=[...new Set(ids([...hitters,...arms.filter(p=>p.id===starterId||config.rotation.includes(p.id)||available(p)||short.includes(p))]))];
 club.roster=roster;
 return {club,config,roster,loans,usage:Object.fromEntries(roster.filter(id=>s.usage[id]).map(id=>[id,s.usage[id]]))}
}
// Resolve the actual lineup before filling spare openings with general depth.
export function coverOpenings(w,d,D,len,depth,register){
 if(schedule(w.year,w.seed,len)[w.day]?.some(pair=>pair.includes(w.me)))
  prepare(w,w.me,setup(w,d,D),depth,register)
}
function playDay(w,d,D,len,depth,fixtures=schedule(w.year,w.seed,len)[w.day],register){
 if(!fixtures.length)return;
 const ctx=setup(w,d,D),s=w.season,day=w.day;
 // Stage the entire date. A roster pause must never commit half a day of games.
 const managed=fixtures.some(pair=>pair.includes(w.me))?prepare(w,w.me,ctx,depth,register):null;
 const registered=new Map(w.ps.map(p=>[p.id,p]));
 const games=fixtures.map((pair,index)=>{
  const sides=pair.map(t=>t===w.me?managed:prepare(w,t,ctx,depth,register)),number=s.results.length+index+1;
  const allowed=(id,i)=>registered.get(id)?.t===pair[i]&&(registered.get(id).s==='A'||
   pair[i]===w.me&&sides[i].loans.has(id)&&['R','M'].includes(registered.get(id).s));
  if(sides.some((v,i)=>v.roster.some(id=>!allowed(id,i))))throw Error('出賽名單包含未登錄球員');
  let out;
  try{
   out=simulateGame({seed:w.seed+'|'+w.year,year:w.year,configs:sides.map(a=>a.config),rosters:sides.map(a=>a.roster),usage:sides.map(a=>a.usage),callupBoard:{},clubIds:pair},ctx.pool,{number,day,home:1,clubs:sides.map(a=>a.club),dynasty:true});
  }catch(e){
   if(e.code==='PITCHING_EXHAUSTED'&&pair[e.side]){
    const t=pair[e.side],name=w.teams[t].name;
    const hint=t===w.me?'請調整一軍後援投手。':'電腦球隊已無法遞補，你的球隊不需調整。';
    throw Object.assign(Error(name+'（'+t+'）第 '+e.inning+' 局牛棚局數不足。'+hint),{rosterPause:true,team:t})
   }
   throw e
  }
  for(const [i,team] of out.game.teams.entries())for(const row of team.appearances){
   if(!allowed(row.id,i)||!sides[i].roster.includes(row.id))throw Error('未登錄球員不得出賽');
  }
  return {pair,sides,out}
 });
 for(const {pair,sides,out} of games){
  const {game,usage}=out;const rec={day,pair,score:game.score,lines:game.lines,decisions:game.decisions};
  if(pair.includes(w.me))rec.box=[[],[]];
  for(let i=0;i<2;i++){
   const t=pair[i],row=s.byTeam[t],rs=game.score[i],ra=game.score[1-i],win=rs>ra;
   row[win?'w':'l']++;row.r+=rs;row.ra+=ra;row.lastDay=day;
   if(i){row.home++;if(win)row.homeW++}
   row.streak=(row.last.at(-1)===(win?'W':'L')?row.streak||0:0)+1;row.last.push(win?'W':'L');if(row.last.length>10)row.last.shift();
   Object.assign(s.usage,usage[i]);
   const played=sides[i].roster.filter(id=>game.box[id]?.bat.G||game.box[id]?.pitch.G||Object.keys(game.box[id]?.field||{}).length);
   (rec.played??=[]).push(...played);
   row.stats=addGameTotals(row.stats,game,played);
   for(const id of played){
    const p=ctx.pool.players[id],line=game.box[id];
    row.stats[id].jerseyNumber=p.jerseyNumber;
    s.names[id]=p.name;
    row[line.pitch.GS?'startingOuts':'bullpenOuts']+=line.pitch.O;
    if(rec.box){
     if(line.bat.G)rec.box[i].push([id,0,...counting(line.bat,BAT_KEYS)]);
     if(line.pitch.G)rec.box[i].push([id,1,...counting(line.pitch,PITCH_KEYS)])
    }
   }
  }
  for(const injury of game.injuries){
   const id=injury.id;
   const use=s.usage[id]??={};
   if(injury.il){use.ilType=injury.il;use.until=Math.max(use.until||0,injury.until)}
   else if(!use.ilType||use.until===injury.until)delete use.ilType;
   s.injuries[id]=(s.injuries[id]||0)+Math.min(len-day-1,injury.days)
  }
  s.results.push(rec)
 }
}
function line(s,p){
 let total;
 for(const t of teams){
  const a=s.byTeam[t].stats[p.id];if(!a)continue;
  total??=blankStats();
  for(const k of ['bat','pitch'])for(const key in total[k])total[k][key]+=a[k][key]||0;
  for(const f of Object.values(a.field)){total.ch=(total.ch||0)+f.Plays;total.errors=(total.errors||0)+f.E}
 }
 if(!total)return null;
 const x=p.r==='P'?total.pitch:total.bat;
 return {role:p.r,n:x.PA??x.BF,k:x.SO,bb:x.BB,hr:x.HR,h:x.H,sb:x.SB||0,cs:x.CS||0,ch:total.ch||0,errors:total.errors||0,armPlays:0}
}
function teamERA(row){
 let outs=0,earned=0;
 for(const {pitch} of Object.values(row.stats)){outs+=pitch.O;earned+=pitch.ER}
 return outs?27*earned/outs:null
}
function order(s){
 return teams.slice().sort((a,b)=>{
  const x=s.byTeam[a],y=s.byTeam[b];
  return y.w*(x.w+x.l)-x.w*(y.w+y.l)||(y.r-y.ra)-(x.r-x.ra)||a.localeCompare(b)
 })
}
export {teamERA,init,rollover,playDay,schedule,order,line,teams,games,divisions,league,rates,innings,fieldTotals,warEnvironment,playerWar,BAT_KEYS,PITCH_KEYS};

// A separate series keeps postseason usage, injuries and box scores out of regular-season WAR.
export function worldSeries(w,d,D){
 const ranked=order(w.season),home=ranked[0],away=ranked.find(t=>league(t)!==league(home));
 if(![home,away].every(t=>w.season.byTeam[t].w+w.season.byTeam[t].l>=games(w.year)))return null;
 const post={...w,seed:w.seed+'-WS'};
 init(post);
 post.season.center=w.season.center;
 for(const [i,offset] of [3,4,6,7,8,10,11].entries()){
  post.day=w.day+offset;
  const pair=i<2||i>=5?[away,home]:[home,away];
  playDay(post,d,D,w.day+12,null,[pair]);
  const winner=pair.find(t=>post.season.byTeam[t].w===4);
  if(!winner)continue;
  const stats=post.season.byTeam[winner].stats,players=Object.keys(stats);
  const value=({bat:b,pitch:p})=>b.H+b['2B']+2*b['3B']+3*b.HR+b.BB+b.RBI+b.R-.4*b.AB+p.O*.6+p.SO*.4-3*p.ER+p.SV;
  const mvp=players.sort((a,b)=>value(stats[b])-value(stats[a]))[0];
  return {winner,loser:pair.find(t=>t!==winner),wins:4,losses:i-3,players,mvp,name:post.season.names[mvp]}
 }
}
