// The existing pitch-by-pitch engine and official scorer are shared with the draft game.
import {simulateGame} from '../draft/game.js?v=50-shortage-fix';
import {seeded,shuffle,POSITIONS,clamp} from '../draft/model.js';
import {eligibleLineup} from '../draft/draft.js';
import {canField,fieldingSkill,isOutfield} from '../draft/fielding.js?v=36';
import {configureDefense,originals,fieldState} from './positions.js?v=37';
export {originals,positionsFor,savePositions,readyBat,isBat,coverBats,baseBats,fieldState,saveCurrent,syncFields} from './positions.js?v=37';
import {pitchingRoom,canStart} from '../draft/pitching-roles.js';
import {fieldTeam,leagueStarter,recentLoad,catcherRest,restingReliever} from '../draft/lineup.js?v=50-shortage-fix';
import {addGameTotals,blankStats,BAT_KEYS,PITCH_KEYS,rates,innings,fieldTotals} from '../draft/box-score.js';
import {warEnvironment,playerWar} from '../draft/war.js';
const divisions={'美東':'BAL BOS DET NYA TOR','美中':'CHA CLE KCA MIN ML4','美西':'CAL OAK SEA TEX','國東':'ATL FLO MON NYN PHI','國中':'CHN CIN HOU PIT SLN','國西':'COL LAN SDN SFN'};
const teams=Object.values(divisions).join(' ').split(' ');
import {planFor,manage,bullpen,bull} from './arms.js?v=34';
export {planFor,rotationPool,migrateArms,slots,roles,savePlan,starter,bull} from './arms.js?v=34';
import {alignment,groups,league,calendar,rename} from './history.js';
export {groups};
export {expand,expansionPool,expansionDue} from './expansion.js?v=54-perf';
const games=y=>y===1995?144:y===2020?60:162;
const scheduleCache=new Map();
function schedule(year,seed,len,s={alignment:alignment(year)}){
 const historical=!!s.alignment&&year>=1997;const key=year+'-'+seed+(historical?'-hist':'');
 if(scheduleCache.has(key))return scheduleCache.get(key);
 if(historical){const cal=calendar(year,len,s.alignment,seeded(key),shuffle);scheduleCache.set(key,cal);return cal}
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
 const teams=Object.keys(w.teams);
 const byTeam=Object.fromEntries(teams.map(t=>[t,{w:0,l:0,r:0,ra:0,home:0,homeW:0,last:[],stats:{},startingOuts:0,bullpenOuts:0}]));
 w.v=6;w.archive??={};
 w.season={alignment:alignment(w.year,!!w.teams.ARI),clubNames:Object.fromEntries(teams.map(t=>[t,w.teams[t].name])),year:w.year,manager:w.me,from:w.day,byTeam,results:[],usage:{},injuries:{},names:{}};
 if(w.day>0&&w.phase==='season')for(const t of teams)w.teams[t].board.partial=true;
}
function rollover(w){
 const s=w.season;
 if(s.results.length){
  const {usage,injuries,...summary}=s;
  w.archive[s.year]=JSON.stringify(summary)
 }
 rename(w);init(w)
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
 const fieldPositions=[pos];
 const player={id:p.id,jerseyNumber:p.jerseyNumber,name:p.name,roles:[isP?'pitching':'hitting'],position:isP?(sp?'SP':'RP'):pos,
  bats:['L','R','S'].includes(p.entry?.hands?.[0])?p.entry.hands[0]:rng()<.32?'L':'R',throws:['L','R'].includes(p.entry?.hands?.[1])?p.entry.hands[1]:rng()<.28?'L':'R',speed,fieldPositions,defense:Object.fromEntries(fieldPositions.map(k=>[k,{rating:clamp(v[6]-50,-18,18)}])),
  hitting:profile,pitching:profile,pitchContact:{},pitchMix:{FF:.56,SL:.24,CH:.20},
  baserunning:{eliteSpeed:speed>29,speedFactor:clamp((speed-27)/3,-1,1),sbaRate:clamp(.085*Math.exp((v[4]-50)*.075),.004,.57),sbSuccess:clamp(.726+(v[5]-50)*.009,.4,.94),pitcherFactor:1}};
 if(!isP)configureDefense(player,p,clamp(v[6]-50,-18,18));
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
 const day=w.day,s=w.season,groups=Object.fromEntries(Object.keys(s.byTeam).map(t=>[t,[]]));
 for(const p of w.ps)if(groups[p.t]&&['A','M','R'].includes(p.s)&&(s.usage[p.id]?.until??0)<=day&&(p.s==='A'||!(p.recall>day)))groups[p.t].push(p);
 return {pool,profile,groups}
}
function prepare(w,t,ctx,depth,register,loans=new Set()){
 const {groups,pool,profile}=ctx,s=w.season,r=s.byTeam[t],day=w.day;
 const plan=t===w.me&&w.teams[t].arms?planFor(w):null;
 const current=t===w.me&&!s.october?fieldState(w):null;
 const healthy=groups[t].filter(p=>!plan||plan.role[p.id]!=='OFF'),active=healthy.filter(p=>p.s==='A'||loans.has(p.id));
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
   if(!reserve)return false;
   loans.add(reserve.id);
   return true
  }
  // A newly signed free agent was outside the club when today's groups were built.
  if(result&&result.t===t&&result.s==='A'&&!groups[t].includes(result))groups[t].push(result);
  return Boolean(result)
 }
 const rebuild=()=>prepare(w,t,ctx,depth,register,loans);
 let startingBats=[];
 for(let n=0;n<18;n++){
  const rested=p=>!catcherRest(p,s.usage[p.id],day,!!s.october);
  const backup=hitters.some(p=>canField(p,'C')&&rested(p));
  const lineup=eligibleLineup(hitters,undefined,(p,k)=>canField(p,k)&&(k!=='C'||!backup||rested(p))),gap=lineup.find(x=>!x.id);
  if(!gap){startingBats=lineup.map(x=>x.id);break}
  const keep=t!==w.me&&hitters.length<9?hitters.map(p=>p.id):lineup.map(x=>x.id);
  if(t===w.me)for(const p of hitters)if(current?.positions[p.id])keep.push(p.id);
  if(promote(gap.position,p=>canField(p,gap.position),keep))return rebuild();
  // Emergency defense uses only a player already on the active roster.
  if(hitters.length<9&&gap.position!=='DH'&&promote('DH',p=>canField(p,'DH'),hitters.map(p=>p.id)))return rebuild();
  // Prefer unclassified bats for emergency duty; fall back to any spare bench bat with a game-only penalty.
  const unused=hitters.filter(p=>!lineup.some(x=>x.id===p.id)&&(
   p.emergencyBat||['DH','?'].includes(p.position)&&!originals(active.find(q=>q.id===p.id)).length));
  const outOfPos=!unused.length;
  if(outOfPos)unused.push(...hitters.filter(p=>!lineup.some(x=>x.id===p.id)&&p.position!=='TWP'));
  if(!unused.length)unused.push(...hitters.filter(p=>!lineup.some(x=>x.id===p.id)));
  const emergencyOF=t===w.me&&isOutfield(gap.position);
  const emergencyDefense=gap.position==='C'||outOfPos;
  const id=unused.sort((a,b)=>emergencyOF?b.speed-a.speed||a.id-b.id:Number(b.position==='?')-Number(a.position==='?'))[0]?.id;
  if(!id&&hitters.length<9){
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
  if(!id)throw Object.assign(Error(t+' 無法組成九人打線，缺少 '+gap.position+'（第 '+day+' 天）'),{rosterPause:true,team:t});
  const i=hitters.findIndex(p=>p.id===id);
  const backupBat={...hitters[i],fieldPositions:[...hitters[i].fieldPositions,gap.position]};
  if(emergencyOF||emergencyDefense){
   const base=fieldingSkill(backupBat,gap.position);
   backupBat.fielding={...backupBat.fielding,[gap.position]:{...base,range:base.range-.029,errorRate:base.errorRate+.029*.23,
    ...(gap.position==='C'?{framing:-.003,blocking:-.002,throwing:-.002}:{})}}
  }
  hitters[i]=pool.players[id]=backupBat;
 }
 const restedArm=p=>day-(s.usage[p.id]?.lastStart??-10)>=5&&!restingReliever(s.usage[p.id],day);
 // If every arm is injured or resting, use only spare, healthy bench bats.
 // Give them replacement pitching rates, never their batting ratings.
 if((s.october&&t!==w.me&&arms.filter(restedArm).length<2)||!arms.length){
  const spare=hitters.filter(p=>!startingBats.includes(p.id)&&p.position!=='TWP'&&!p.emergencyBat&&restedArm(p))
   .sort((a,b)=>Number(a.position==='C')-Number(b.position==='C')||a.hitting.ability-b.hitting.ability);
  for(const bat of spare){
   if(arms.filter(restedArm).length>=(arms.length?3:1))break;
   const rates=convert([.09,.13,.055,.22]);
   const pitching={...bat.pitching,ability:5,rates,splits:{L:{rates},R:{rates}}};
   hitters.splice(hitters.indexOf(bat),1);
   arms.push(pool.players[bat.id]={...bat,position:'RP',roles:['pitching'],pitching});
  }
 }
 const priority=p=>p.position==='TWP'||focus.has(p.id);
 if(plan)for(const q of arms)if(!canStart(q)&&['SP','SW'].includes(plan.role[q.id])){
  q.draftRating={pitcher:{role:'swing',inningsCap:270}};q.opener=true
 }
 const sp=arms.filter(q=>canStart(q)&&!bull(plan?.role[q.id])).sort((a,b)=>Number(b.id===w.chosenStarter)-Number(a.id===w.chosenStarter)||Number(priority(b))-Number(priority(a))||b.pitching.ability-a.pitching.ability);
 const club={name:w.teams[t].name,games:r.w+r.l,opening:active.map(p=>p.id),lastDay:r.lastDay,startingOuts:r.startingOuts,bullpenOuts:r.bullpenOuts};
 const config={rotation:sp.slice(0,s.october?4:5).map(p=>p.id),lineup:POSITIONS.map(position=>({position,id:null})),bench:[],strategy:w.teams[t].board.team.manager?.style===0?'leverage':'rest'};
 // With no rested relief depth, release extra rested starters for long relief.
 if(s.october&&t!==w.me){
  const first=sp.find(restedArm);
  if(first&&arms.filter(p=>!canStart(p)&&restedArm(p)).length<2)config.rotation=[first.id];
 }
 if(plan)manage(w,arms,config,club,plan);
 if(t===w.me)config.dynastyPositions=s.october?w.teams[t].strategyPO?.positions:current.positions;
 if(s.october&&t===w.me){
  const st=w.teams[t].strategyPO||{};
  config.batOrder=st.order;config.shortRest=st.size===3;config.limit=st.pitches;config.strategy=st.style||config.strategy;
  if(!plan&&!w.chosenStarter&&sp.length){const n=Math.min(sp.length,st.size||4),top=sp.slice(0,n),off=club.games%n;config.rotation=top.slice(off).concat(top.slice(0,off)).map(q=>q.id)}
 }
 const ids=a=>a.map(p=>p.id);
 const starter=()=>leagueStarter(ids(arms),config,pool,s.usage,{day,clubs:[club],postseason:s.october},0);
 let starterId;
 try{starterId=starter().starter}catch(e){
  if(!e.message.includes('沒有可用先發投手'))throw e;
  if(promote('先發投手',p=>canStart(p)&&!bull(plan?.role[p.id])&&restedArm(p)&&pitchingRoom(p,s.usage[p.id],{starter:true})>=3))return rebuild();
  // Bullpen day / emergency opener. Only the game-local profile changes, never the saved role or usage.
  const ready=p=>!canStart(p)&&!bull(plan?.role[p.id])&&restedArm(p)&&pitchingRoom(p,s.usage[p.id],{starter:false,high:true})>=6;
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
  let opener=reserve||options[0]||arms.find(p=>!bull(plan?.role[p.id])&&!canStart(p)&&!restingReliever(s.usage[p.id],day));
  if(!opener){
   if(promote('後援投手',p=>p.roles.includes('pitching')&&ready(p),config.rotation))return rebuild();
   opener=arms.slice().sort((a,b)=>recentLoad(s.usage[a.id],day)-recentLoad(s.usage[b.id],day)||outs(a)-outs(b))[0];
   if(!opener)throw e;
   config.emergencyStarter=opener.id;
  }
  pool.players[opener.id]=reserve||{...opener,draftRating:{pitcher:{
   role:'swing',score:opener.pitching.ability,inningsCap:outs(opener)+(config.emergencyStarter?9:6)
  }}};
  config.chosen=opener.id;config.rotation=[opener.id,...config.rotation.filter(id=>id!==opener.id).slice(0,4)];
  try{starterId=starter().starter}catch{config.emergencyStarter=opener.id;starterId=starter().starter}
 }
 const eligible=p=>plan?.role[p.id]!=='SP'&&p.id!==starterId&&!config.rotation.includes(p.id)&&(plan?.role[p.id]||(s.usage[p.id]?.seasonStarts||0)<3)&&day-(s.usage[p.id]?.lastStart??-10)>=5;
 const room=p=>pitchingRoom(p,s.usage[p.id],{starter:false,high:true});
 const available=p=>eligible(p)&&room(p)>=12;
 const relief=p=>available(p)&&pitchingRoom(p,s.usage[p.id],{starter:false})>=12;
 const pen=arms.filter(relief);
 // After September expansion a thin AI bullpen can run out of legal pitchers in extras.
 // Use open active slots for rested reserves. Never displace a regular to reach this target.
 if(!s.october&&t!==w.me&&w.year<2020&&day>=(w.year===1995?129:156)&&pen.length<8&&register&&
    w.ps.filter(p=>p.t===t&&p.s==='A').length<40&&
    promote('後援投手',p=>p.roles.includes('pitching')&&!canStart(p)&&relief(p)&&restedArm(p)&&
      healthy.some(q=>q.id===p.id&&q.s==='R'),ids(active)))return rebuild();
 // Four innings is a planning buffer, not the minimum for a short appearance.
 // The engine still enforces the actual workload at each pitching change.
 const short=pen.length<4?arms.filter(p=>eligible(p)&&!canStart(p)&&room(p)>=3&&room(p)<12):[];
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
   const rested=q=>!catcherRest(q,s.usage[q.id],day,!!s.october);
   const backup=others.some(q=>canField(q,'C')&&rested(q));
   if(eligibleLineup(others,undefined,(q,k)=>canField(q,k)&&(k!=='C'||!backup||rested(q))).every(x=>x.id)){p.roles=['pitching'];continue}
  }
  const recent=(s.usage[p.id]?.starts||[]).filter(d=>day-d<=10).length;
  if(recent<9)config.dynastyBats.set(p.id,20-recent)
 }
 // Stagger days off. Only relax a tired starter if a complete defense remains.
 if(current&&hitters.length>9){
  const starts=p=>(s.usage[p.id]?.starts||[]).filter(n=>day-n<=11);
  const tired=hitters.filter(p=>current.positions[p.id]&&current.positions[p.id]!=='C'&&
    starts(p).length>=10&&starts(p).at(-1)===day-1)
    .sort((a,b)=>starts(b).length-starts(a).length||a.id-b.id);
  for(const p of tired){
   const available=hitters.filter(q=>q!==p&&q.roles.includes('hitting'));
   const rested=q=>!catcherRest(q,s.usage[q.id],day,false);
   const backup=hitters.some(q=>canField(q,'C')&&rested(q));
   if(eligibleLineup(available,undefined,(q,k)=>canField(q,k)&&(k!=='C'||!backup||rested(q))).some(x=>!x.id))continue;
   config.restBat=p.id;
   delete config.dynastyPositions[p.id];
   config.dynastyBats.delete(p.id);
   // Keep him available off the bench. Existing position locks outrank this preference.
   for(const q of available)config.dynastyBats.set(q.id,25+(config.dynastyBats.get(q.id)||0));
   break
  }
 }
 bullpen(w,config,pen.length?pen:short);
 config.dynastyPen=new Set(arms.filter(p=>focus.has(p.id)&&!canStart(p)).map(p=>p.id));
 const roster=[...new Set(ids([...hitters,...arms.filter(p=>p.id===starterId||config.rotation.includes(p.id)||available(p)||short.includes(p))]))];
 club.roster=roster;
 return {club,config,roster,loans,usage:Object.fromEntries(roster.filter(id=>s.usage[id]).map(id=>[id,s.usage[id]]))}
}
// Use the game engine's own matchup, workload and defensive assignment.
// No register callback: viewing this page cannot sign, option or promote anyone.
export function previewField(w,d,D,fixture){
 if(!fixture||w.phase!=='season')return null;
 const {day,pair}=fixture, view={...w,day,season:{...w.season}};
 const ctx=setup(view,d,D), side=prepare(view,w.me,ctx);
 const getStart=a=>leagueStarter(a.roster,a.config,ctx.pool,a.usage,{day,clubs:[a.club]},0);
 let hand;
 try{
  const opponent=prepare(view,pair.find(t=>t!==w.me),ctx);
  hand=ctx.pool.players[getStart(opponent).starter].throws;
 }catch{ /* Opponent may need a call-up. Preview against a right-hander. */ }
 const team=fieldTeam(side.roster,side.config,ctx.pool,side.usage,{day,clubs:[side.club],dynasty:true},0,getStart(side),hand);
 return {byPosition:Object.fromEntries(team.original.map(x=>[x.position,x.id])),rest:side.config.restBat,hand}
}
// Resolve the actual lineup before filling spare openings with general depth.
export function coverOpenings(w,d,D,len,depth,register){
 if(schedule(w.year,w.seed,len,w.season)[w.day]?.some(pair=>pair.includes(w.me)))
  prepare(w,w.me,setup(w,d,D),depth,register)
}
function playDay(w,d,D,len,depth,fixtures=schedule(w.year,w.seed,len,w.season)[w.day],register){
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
   out=simulateGame({seed:w.seed+'|'+w.year,year:w.year,configs:sides.map(a=>a.config),rosters:sides.map(a=>a.roster),usage:sides.map(a=>a.usage),callupBoard:{},clubIds:pair},ctx.pool,{number,day,home:1,clubs:sides.map(a=>a.club),dynasty:true,neutral:s.october&&w.year===2020&&s.rounds.at(-1).key!=='WC',control:pair.includes(w.me)&&w.control?{...w.control,side:pair.indexOf(w.me)}:null,postseason:s.october});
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
  if(s.october||pair.includes(w.me)){
   rec.box=[[],[]];
   rec.starters=game.teams.map(team=>team.starting.map(slot=>[slot.id,slot.position]));
  }
  if(s.october){
   rec.highlights=(game.events||[]).filter(e=>e.scored?.length||e.outcome==='HR').map(e=>[e.before.inning,e.before.side,e.batter||e.runner||null,e.outcome,e.scored.length]);
   rec.injuries=game.injuries.map(x=>[x.id,x.days])
  }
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
 for(const t in s.byTeam){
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
 return Object.keys(s.byTeam).sort((a,b)=>{
  const x=s.byTeam[a],y=s.byTeam[b];
  return y.w*(x.w+x.l)-x.w*(y.w+y.l)||(y.r-y.ra)-(x.r-x.ra)||a.localeCompare(b)
 })
}
export {teamERA,init,rollover,playDay,schedule,order,line,teams,games,divisions,league,rates,innings,fieldTotals,warEnvironment,playerWar,BAT_KEYS,PITCH_KEYS};

import {qualify,fieldSize,makeRound,recordDate,nextGames,roundNames} from './playoffs.js?v=33';
export {fieldSize,nextGames,roundNames};
import {seeds} from './race.js';
export function bracket(s){return seeds(s,order(s))}
export function breakTies(w,data,D,register){
 const s=w.season;
 if(w.year>=2022||w.year===2020||s.from||s.tieGames)return;
 const {ties}=bracket(s);
 if(!ties.length)return;
 s.tieGames=[];
 const used=new Set();
 for(const [challenger,favorite] of ties){
  const field=bracket(s).field[league(challenger,s)];
  if(field.includes(challenger))continue;
  const rival=field.includes(favorite)?favorite:field.at(-1);
  if(used.has(challenger)||rival===challenger)continue;
  used.add(challenger);
  const day=w.day+s.tieGames.length;
  playDay({...w,day},data,D,day+60,null,[[challenger,rival]],register);
  s.tieGames.push(s.results.length-1)
 }
}
export function beginPlayoffs(w){
 const s=w.season;
 // Old partial seasons cannot establish fair seeds. Never replay a completed year.
 if(s.post||s.series||Object.keys(s.byTeam).some(t=>s.byTeam[t].w+s.byTeam[t].l<games(w.year)))return false;
 const copy={...w,day:0};
 init(copy);
 const p=s.post=Object.assign(copy.season,bracket(s),{alignment:s.alignment,october:true,rounds:[],center:s.center});
 const qualified=new Set([...p.field.AL,...p.field.NL]);
 // Carry rest and injuries across the boundary, but not annual playing-time totals.
 for(const q of w.ps)if(qualified.has(q.t)&&s.usage[q.id]){
  const {pitches,lastStart,catchDays,starts,until}=s.usage[q.id];
  if(!(lastStart>w.day||until>w.day+180))p.usage[q.id]={pitches,lastStart,catchDays,starts,until}
 }
 if(w.year>=2003&&w.year<=2016){
  const best=lg=>w.ps.filter(q=>q.s==='A'&&league(q.t,s)===lg).sort((a,b)=>b.grade-a.grade).slice(0,28).reduce((v,q)=>v+q.grade,0);
  p.allStar=seeded(w.seed+'AS'+w.year)()<best('AL')/(best('AL')+best('NL'))?'AL':'NL'
 }
 makeRound(p,fieldSize(w.year)===4?'DS':'WC',w.day+2+(s.tieGames?.length||0));
 w.phase='postseason';
 return true
}
import {rosterDay,eligible} from './roster-po.js?v=54-perf';
export {eligible,autoRoster,quota,registerPO,catcherLoan} from './roster-po.js?v=54-perf';
const isStarter=q=>q.r==='P'&&(q.pos==='SP/DH'||q.career.units[0].mu[4]>=49);
export function availableStarters(w){
 const p=w.season.post,game=nextGames(p).find(g=>g.pair.includes(w.me));
 if(!game)return [];
 const ids=p.rounds.at(-1).rosters?.[w.me];
 return eligible(w,w.me,game.day).filter(q=>{
  if(ids&&!ids.includes(q.id)||bull(w.teams[w.me].arms?.role[q.id]))return false;
  const u=p.usage[q.id];
  return q.t===w.me&&isStarter(q)&&['A','R'].includes(q.s)&&(u?.until??0)<=game.day&&
   game.day-(u?.lastStart??-10)>=(w.teams[w.me].strategyPO?.size===3?4:5)&&!restingReliever(u,game.day)
 }).sort((a,b)=>b.grade-a.grade)
}
function playOctoberDate(w,d,D,p,choice){
 const fixtures=nextGames(p),day=fixtures[0].day,playing=new Set(fixtures.flatMap(x=>x.pair));
 const first=p.results.length;
 // Build game-only depth charts, including any emergency catcher. Emergency coverage
 // changes only these copies and cannot spend options, service days or payroll.
 const ps=rosterDay(w,p,fixtures,day,choice,d.priority);
 const post={...w,ps,day,season:p,seed:w.seed+'-October',chosenStarter:choice};
 function cover(t,role,candidates){
  if(role==='備援投手'||!candidates.length)return false;
  candidates[0].s='A';
  return true
 }
 playDay(post,d,D,w.day+60,null,fixtures.map(x=>x.pair),cover);
 recordDate(p,fixtures,first);
 for(const {series} of fixtures)if(series.winner){
  const z=finalResult(p,series);series.mvp=z.mvp;series.star=z.name
 }
}
function finalResult(p,ws=p.rounds.at(-1).series[0]){
 const winner=ws.winner,other=1-ws.clubs.indexOf(winner);
 const totals=new Map();
 // Only World Series appearances count for its MVP, even if an earlier round was longer.
 for(const i of ws.games){
  const g=p.results[i];
  for(const [id,pitch,...values] of g.box[g.pair.indexOf(winner)]){
   const keys=pitch?PITCH_KEYS:BAT_KEYS,get=k=>values[keys.indexOf(k)];
   const score=pitch?get('O')*.6+get('SO')*.4-3*get('ER')+get('SV'):
    get('H')+get('2B')+2*get('3B')+3*get('HR')+get('BB')+get('RBI')+get('R')-.4*get('AB');
   totals.set(String(id),(totals.get(String(id))||0)+score)
  }
 }
 const mvp=[...totals].sort((a,b)=>b[1]-a[1])[0][0];
 return {winner,loser:ws.clubs[other],wins:4,losses:ws.wins[other],players:[...new Set([...totals.keys(),...p.rounds.flatMap(r=>[...(r.rosters?.[winner]||[]),...(r.replacements||[]).filter(z=>z.t===winner).map(z=>z.id)].map(String))])],mvp,name:p.names[mvp]}
}
export function playPostseason(w,d,D,{scope,starter,manual}){
 const p=w.season.post;
 if(w.phase!=='postseason'||!p||p.winner||!['day','round','all'].includes(scope))throw Error('目前沒有可推進的季後賽');
 if(starter&&!availableStarters(w).some(q=>q.id===starter))throw Error('這名先發投手目前無法出賽');
 const round=p.rounds.length;
 if(p.live||manual){
  const old=p.live;
  if(!nextGames(p).some(g=>g.pair.includes(w.me)))throw Error('本隊今天沒有比賽');
  starter=old?.starter??starter;
  const actions=old?.actions||{};
  if(old&&manual?.decision)actions[old.i]=manual.decision;
  const control={from:old?.i??0,half:old?.key,mode:old?(manual?.mode||'finish'):'start',actions};
  try{
   playOctoberDate({...w,control},d,D,p,starter);delete p.live;
  }catch(e){if(!e.live)throw e;p.live={...e.live,starter,actions};return}
  if(p.winner){w.season.series=finalResult(p);delete p.usage}
  if(scope==='day'||p.winner||scope==='round'&&p.rounds.length!==round)return;
  starter=null
 }
 do{
  playOctoberDate(w,d,D,p,starter);
  starter=null;
  if(scope==='day'||scope==='round'&&p.rounds.length!==round)break
 }while(!p.winner);
 if(p.winner){
  w.season.series=finalResult(p);
  delete p.usage
 }
}
