'use strict';
const Office=(()=>{
const Market=typeof require==='function'?require('./market'):DynastyMarket;
const H=typeof require==='function'?require('./hall'):TeamHall;
const FarmStats=typeof require==='function'?require('./farm'):Farm;
const A=typeof require==='function'?require('./amateur'):Amateur;
const D=typeof require==='function'?require('./career'):Dynasty;
const R=Math.round,cap=(x,a,b)=>Math.min(b,Math.max(a,x));
const mins=[109,109,150,170,200,200,200,200,300,300,316,327,380,390,400,400,414,480,490,500,507.5,507.5,535,545,555,563.5,570.5,700,720,740,760,780];
const min=y=>y<=2026?mins[y-1995]*1000:R(780000*1.03**(y-2026));
const club=(w,t=w.me)=>w.ps.filter(p=>p.t===t),live=p=>p.s==='A',forty=p=>['A','R'].includes(p.s)||p.s==='I'&&p.ilType!==60;
const onRoster=p=>['A','R','I'].includes(p.s);
const canExtend=(w,p)=>p?.t===w.me&&['A','R','M','I'].includes(p.s)&&p.years<=1&&!p.ext&&!p.r5&&p.arb==null;
const byIndex=new WeakMap();
function by(w,id){
 const ps=w?.ps;if(!ps)return undefined;
 const key=Number(id);
 let entry=byIndex.get(ps);
 if(!entry||entry.len>ps.length){
  const map=new Map();
  for(let i=0;i<ps.length;i++)map.set(ps[i].id,ps[i]);
  entry={map,len:ps.length};
  byIndex.set(ps,entry);
 }else if(entry.len<ps.length){
  for(let i=entry.len;i<ps.length;i++)entry.map.set(ps[i].id,ps[i]);
  entry.len=ps.length;
 }
 const hit=entry.map.get(key);
 if(hit&&hit.id===key)return hit;
 const found=ps.find(p=>p.id===key);
 if(found)entry.map.set(key,found);
 return found
}
function clubs(w){
 const groups=new Map();
 for(const t of Object.keys(w.teams))groups.set(t,[]);
 for(const p of w.ps){const g=groups.get(p.t);if(g)g.push(p)}
 return groups
}
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const status={I:'傷兵名單',A:'大聯盟',R:'40 人預備',M:'農場',F:'自由球員',D:'指定讓渡',W:'讓渡中',X:'退休'};
const codes={LAN:'LAD',NYA:'NYY',NYN:'NYM',CHN:'CHC',CHA:'CWS',SFN:'SF',SDN:'SD',SLN:'STL',KCA:'KC',ML4:'MIL',FLO:'FLA'};
function date(y,d){return new Date(Date.UTC(y,y===1995?3:y===2020?6:2,(y===1995?25:y===2020?23:29)+d)).toISOString().slice(0,10)}
function rules(y,d=0){
 const day=date(y,d).slice(5),sep=day>='09-01';
 const len=y===1995?160:y===2020?67:187;
 return {len,limit:y===2020?(d<14?30:28):y===1995&&d<20?28:y<2020?(sep?40:25):(sep?28:26),pitch:y>=2022?(sep?14:13):40,
 dfa:y<2017?10:7,recall:y>=2022?15:10,fee:y>=2016?100000:50000,super:y<2012?.17:.22,sign:y>=2006?4:3,min:min(y)}
}
function rule5Years(p,y){
 // Evaluate the protection window in the actual draft year, including the 2006 change.
 for(let n=0;n<=5;n++)if(y+n-p.start+1>=rules(y+n).sign+Number(p.firstAge<=18))return n;
 return null
}
function eligible(p,y){return p.s==='M'&&rule5Years(p,y)===0}
function sort(a,b){return b.grade-a.grade||b.level-a.level||a.id-b.id}
function service(p){return Math.floor(p.sv/172)+'.'+String(p.sv%172).padStart(3,'0')}
function market(p,y){return R(min(y)*cap(2.35*Math.exp((p.grade-46)*.147)*cap(1+(30-p.age)*.023,.65,1.13),1,46)/1000)*1000}
function salary(p,y){return p.sv>=1032?market(p,y):p.sv>=516||p.super?Math.max(min(y),R(Math.max(p.pay*.86,market(p,y)*cap(.45+(p.sv/172-3)*.18,.33,.9))/1000)*1000):min(y)}
function decision(p){return p.years>1?'保障合約':p.sv>=1032?'可成為 FA':p.super?'Super Two':p.sv>=516?'薪資仲裁':'球團控制'}
const POSADA_ID=120691;
function make(q,m,seed){
 if(q.pid===POSADA_ID)q={...q,pos:'C'};
 if(q.pid===660271)q={...q,role:'P',pos:'SP/DH',starts:1};
 let s=D.create(q,m,seed);D.twoWay(s);const rep=D.scout(s,1)[0];
 return {id:q.pid,name:q.name,pos:q.pos,r:q.role,t:q.org,s:q.org==='FA'?'F':'M',basis:q.basis,src:q.src,age:q.age+1,level:q.level,start:q.start,firstAge:q.age-(1994-q.start),sv:q.sv,opts:q.opt,initial:q.rate,pay:0,years:0,grade:rep.overall,grades:rep.grades,vol:q.total,used:false,md:0,active:0,recall:0,times:0,super:false,career:s,priorTeam:null}
}
function addDead(team,i,amount){
 if(i<0||!amount)return;
 while(team.dead.length<=i)team.dead.push(0);
 team.dead[i]+=amount
}
function info(w,t=w.me,roster=null){
 const a=roster||club(w,t),team=w.teams[t],r=rules(w.year,w.day),act=a.filter(live),pitch=act.filter(p=>p.r==='P').length;
 const sums=Array.from({length:4},(_,i)=>a.reduce((v,p)=>v+(i>0&&p.ext&&p.ext.years>=i?p.ext.pay:p.years>i?p.pay:0),0)+(team.dead[i]||0));
 return {n:act.length,n40:a.filter(forty).length,pitch,limit:r.limit,pitchLimit:r.pitch,pay:sums[0],sums,budget:team.budget,free:team.budget-sums[0]-team.dev-team.fees,dev:team.dev,fees:team.fees}
}
const note=(w,msg)=>{w.log.unshift([w.phase==='winter'?w.year+' 冬季':w.phase==='postseason'?w.year+' 季後賽':date(w.year,w.day),msg]);w.log.length=Math.min(w.log.length,300)};
const M=(typeof require==='function'?require('./management'):management)({D,R,cap,min,club,info,note,check,rules});
const E=(typeof require==='function'?require('./exchange'):exchange)({club,by,check,M,info,tradeGrade,deal,note,date,rules,min,H,cap,forty});
const N=(typeof require==='function'?require('./negotiations'):negotiations)({E,check,by,club,min,market,ask,info,future,nextPay,forty,canExtend,M,note,cap,rules,addDead});
function select(p,w){p.s='R';p.pay=p.pay||min(w.year);p.years=p.years||1}
function start(data,me='LAN',seed=28){
 const w={v:5,ilRules:true,me,year:1995,day:0,phase:'season',teams:{},log:[],ps:[],seed,history:[]};
 for(const [t,name] of Object.entries(data.teams))w.teams[t]={name,dead:Array(10).fill(0),dev:0,fees:0,budget:0,policy:'balance'};
 check(w.teams[me],'未知球團');
 w.ps=data.players.map(p=>make(p,data.model,seed));
 const byTeam=clubs(w);
 for(const t of Object.keys(w.teams)){
  const a=byTeam.get(t)||[];
  const rank=p=>(p.sv>=860?125:0)+(p.initial>min(w.year)?78:0)+(p.level===7?41:0)+(p.basis==='rights'?12:0)+p.grade+p.level*3+Math.log1p(p.vol);
  a.sort((a,b)=>rank(b)-rank(a));
  const active=[...a.filter(p=>p.r==='P').slice(0,13),...a.filter(p=>p.r==='B').slice(0,15)];
  for(const p of active)p.s='A';
  for(const p of a.filter(p=>!live(p)&&p.sv<860&&p.opts>0).slice(0,10))p.s='R';
  for(const p of a)if(forty(p)||p.initial>109000){p.pay=Math.max(109000,p.initial||salary(p,1995));p.years=1}
  const cost=info(w,t,a).pay;
  w.teams[t].budget=R(Math.max(cost*1.13,data.teamPay[t]*1.08)/10000)*10000;
  w.teams[t].policy=cost>34000000?'win':cost<23000000?'build':'balance'
 }
 w.teams[me].policy='balance';M.init(w);Season.init(w);E.init(w);H.init(w);A.init(w,min);note(w,'接任 '+w.teams[me].name+' 總經理。5 月 15 日前將登錄人數從 28 人調至 25 人。');return w
}
function canDown(w,p){
 if(p.r5)return 'Rule 5 球員不得直接下放';
 if(p.sv>=860)return '五年年資球員未同意下放';
 if(!p.used&&p.opts<=0)return '選擇權已用完，須先通過讓渡';
 if(w.year>=2022&&p.times>=5)return '本季已下放五次';
 return ''
}
function send(w,p){
 const reason=canDown(w,p);check(!reason,reason);
 p.s='R';p.times++;p.recall=w.day+(p.r==='P'?rules(w.year).recall:10)
}
function ready(w,p){return !(w.season.usage[p.id]?.until>w.day)&&(!p.recall||w.day>=p.recall)}
function restore(w,p){
 const c=info(w,p.t);
 check(p.s==='I'&&ready(w,p),'尚未到復出日');
 check(p.ilType!==60||c.n40<40,'請先騰出 40 人名額');
 check(c.n<c.limit&&(p.r!=='P'||c.pitch<c.pitchLimit),'請先騰出一軍名額');
 p.s='A';delete p.ilType
}
// Reopen an active slot without touching waivers, guaranteed veterans or a
// different specified starter. Never option anybody if a 40-man slot is blocked.
function roomForBat(w,p){
 const c=info(w),team=w.teams[w.me];
 if(c.n!==c.limit||(p.ilType===60&&c.n40>=40))return;
 const replacement=team.fieldCover?.[p.id];
 if(!replacement&&!team.fieldPlan?.[p.id])return;
 const a=club(w),active=a.filter(q=>live(q)&&!(w.season.usage[q.id]?.until>w.day));
 const reserved=new Set(Object.values(team.fieldChanges?.slots||{}).filter(x=>x.untilId!==p.id).map(x=>x.id));
 const choices=active.filter(q=>!canDown(w,q)&&!team.fieldPlan?.[q.id]&&!reserved.has(q.id)&&
  !team.arms?.role?.[q.id]&&(q.r==='B'||q.id===replacement&&c.pitch>10)&&
  (q.id===replacement||(!q.ext&&q.focusTeam!==w.me&&!personal(w,q))));
 choices.sort((x,y)=>Number(y.id===replacement)-Number(x.id===replacement)||x.grade-y.grade);
 const before=Season.coverBats(active).gaps.length;
 const back=choices.find(q=>Season.coverBats([...active.filter(b=>b!==q),p]).gaps.length<=before);
 if(back){send(w,back);note(w,'傷癒歸隊 · '+p.name+'，下放 '+back.name)}
}
function health(w){
 const teams=new Map(),losses=[];
 // Account for today's new vacancies before making room for returning players.
 for(const p of club(w)){
  const u=w.season.usage[p.id];
  if(live(p)&&u?.until>w.day&&u.ilType){
   p.s='I';p.ilType=u.ilType;losses.push(p);note(w,p.name+' 列入 '+p.ilType+' 天 IL')
  }
 }
 for(const p of w.ps){
  const u=w.season.usage[p.id];
  if(p.s==='A'&&u?.until>w.day&&u.ilType){
   p.s='I';p.ilType=u.ilType;teams.set(p.t,true);
  }else if(p.s==='I'&&ready(w,p)){
   if(p.t===w.me&&p.r==='B')roomForBat(w,p);
   if(p.t===w.me&&p.r==='P'&&w.teams[p.t].arms){
    const plan=w.teams[p.t].arms,q=by(w,plan.cover?.[p.id]),c=info(w);
    if(plan.mode==='hold')continue;
    if(q?.t===p.t&&live(q)&&!canDown(w,q)&&(p.ilType!==60||c.n40<40)&&(c.n>=c.limit||c.pitch>=c.pitchLimit))send(w,q)
   }
   if(p.t!==w.me){
    const c=info(w,p.t);
    if(c.n>=c.limit||p.r==='P'&&c.pitch>=c.pitchLimit){
     const q=club(w,p.t).filter(q=>live(q)&&q.r===p.r&&!canDown(w,q)).sort(sort).pop();
     if(q)send(w,q)
    }
   }
   try{restore(w,p);if(p.t===w.me)note(w,p.name+' 傷癒復出')}
   catch{if(p.t===w.me&&u?.until===w.day)note(w,p.name+' 可復出，請先騰出名額')}
  }
 }
 if(losses.length&&w.day<rules(w.year).len)fillMine(w,losses);
 Season.syncFields(w);
 for(const t of teams.keys())if(t!==w.me)fillAI(w,t,rules(w.year,w.day).limit,false)
}
function contract(w,p){
 const y=w.year,off=w.phase==='winter',remaining=Math.max(0,p.years-(off?1:0));
 const awarded=off&&p.arb!=null&&!p.ext;
 const years=remaining+(p.ext?.years||0)+Number(awarded),total=remaining*p.pay+(p.ext?p.ext.pay*p.ext.years:awarded?p.arb:0);
 const base=y+Number(off),len=rules(y).len;
 // Project continuous MLB service with the same short-option credit as winter settlement.
 const projected=off?p.sv:p.sv+Math.min(172,R((p.active+(p.md<20?p.md:0)+Math.max(0,len-w.day))*(y===1995||y===2020?172/len:1)));
 const when=n=>y+1+Math.ceil(Math.max(0,n-projected)/172);
 const fa=Math.max(when(1032),base+years);
 const arb=Math.max(p.super?y+1:when(516),base+years);
 return {years,total,arb:arb<fa?arb:null,fa}
}
function ownRecruit(w,p){
 return p?.entry?.team===w.me&&['draft','intl'].includes(p.entry.kind)
}
function personalRecruit(w,p){
 return ownRecruit(w,p)&&(p.entry.manual===true||p.entry.manual==null&&p.entry.confirmed===true)
}
function personalTrade(w,p){
 return p?.tradedPick?.team===w.me
}
function personal(w,p){
 return personalRecruit(w,p)||personalTrade(w,p)
}
// Only warn about decisions still pending with the current club.
function retention(w){
 const winter=w.phase==='winter',risks=[];
 if(w.dismissed)return risks;
 const expansion=winter&&Season.expansionDue(w);
 const pool=expansion?new Set(Season.expansionPool(w,w.me).map(p=>p.id)):null;
 for(const p of club(w)){
  if(!personal(w,p))continue;
  const reasons=[];
  if(!winter){
   if(pendingFA(w,p))reasons.push('fa');
   if(p.s==='M'&&p.minorDeal<=w.year&&!p.years&&!p.ext)reasons.push('minor');
   const b=p.terms;
   if(!p.ext&&p.years>=2&&(b?.kind==='player'&&p.years===2||b?.kind==='exit'&&w.year===b.start+Math.ceil(b.years/2)-1))reasons.push('optOut');
  }
  if(eligible(p,w.year)&&!reasons.includes('minor'))reasons.push('rule5');
  if(winter&&p.optionDue)reasons.push('option');
  if(expansion&&pool.has(p.id)&&!w.expansion?.protected?.[w.me]?.includes(p.id)&&!w.expansion?.picks.some(q=>q.id===p.id))reasons.push('expansion');
  if(reasons.length)risks.push({p,reasons})
 }
 if(winter)for(const p of w.ps){
  const marketHit=ownRecruit(w,p)&&p.entry.marketYear===w.year||personalTrade(w,p)&&p.tradedPick.marketYear===w.year;
  if(p.s==='F'&&marketHit&&personal(w,p)&&!w.exchange.bids.some(b=>b.id===p.id))risks.push({p,reasons:['market']})
 }
 return risks
}
function pendingFA(w,p){
 return w.phase!=='winter'&&p.t===w.me&&onRoster(p)&&p.years===1&&!p.ext&&p.arb==null&&
  (!p.r5||p.r5.days+rules(w.year).len-w.day>=90)&&contract(w,p).fa===w.year+1
}
// The board and roster planner must use the same scouting report and tie breakers.
function boardRows(w,players){
 return players.filter(p=>['A','R','M','I'].includes(p.s)&&(A.ranks.rank(w.year,p.id)||p.sv<45&&p.age<=26))
  .map(p=>({p,r:M.report(w,p)}))
  .sort((a,b)=>(a.r.rank||1000)-(b.r.rank||1000)||b.r.overall-a.r.overall||a.p.age-b.p.age||a.p.id-b.p.id)
}
const farmLevel=p=>cap(p.level||1,1,6);
function callupScore(w,p){
 const r=M.report(w,p),ovr=r.overall||p.grade||40,lvl=farmLevel(p);
 const isFocus=p.focusTeam===w.me,isPersonal=personal(w,p),on40=p.s==='R';
 const personalBonus=isPersonal?(on40||lvl>=4||ovr>=45?12:5):0;
 return {
  p,ovr,lvl,isFocus,isPersonal,on40,
  score:ovr+(isFocus?18:0)+personalBonus+(on40?4:0)+(lvl-4)*.5
 }
}
function priority(w,players){
 return players.filter(p=>['A','R','M','I'].includes(p.s))
  .map(p=>callupScore(w,p))
  .sort((a,b)=>b.score-a.score||Number(b.isFocus)-Number(a.isFocus)||Number(b.isPersonal)-Number(a.isPersonal)||
   b.ovr-a.ovr||Number(b.on40)-Number(a.on40)||b.lvl-a.lvl||b.p.grade-a.p.grade||a.p.id-b.p.id)
  .map(a=>a.p)
}
function pickReserve(pool,active,loss){
 const bats=active.filter(p=>p.r==='B'),arms=active.length-bats.length;
 const need=loss&&(loss.r==='P'||!bats.some(p=>p.pos===loss.pos));
 const field=need&&pool.find(p=>p.pos===loss.pos||
  ['LF','CF','RF','OF'].includes(p.pos)&&['LF','CF','RF','OF'].includes(loss.pos)||p.pos==='IF'&&['1B','2B','3B'].includes(loss.pos));
 const catcher=bats.filter(p=>p.pos==='C').length<2&&pool.find(p=>p.pos==='C');
 const role=loss?.r||(arms<11?'P':bats.length<12?'B':null);
 return field||catcher||(role&&pool.find(p=>p.r===role))||pool[0]
}
function reserveSlots(a){
 // Never consume the space needed to withdraw a DFA or reinstate a 60-day IL player.
 return a.filter(p=>p.s==='D'||p.s==='I'&&p.ilType===60).length
}
function fillMine(w,losses=[],{pad40=false}={}){
 const a=club(w),c=info(w,w.me,a),active=a.filter(live);
 // In April 1995 the GM may already have trimmed the temporary 28-man roster to 25.
 const limit=w.year===1995&&w.day<20&&c.n+losses.length<=25?25:c.limit;
 let room=40-c.n40-reserveSlots(a),free=c.free,pitch=c.pitch;
 if(c.n>=limit&&(!pad40||room<=0))return;
 const ranked=priority(w,a),pool=ranked.filter(p=>['M','R'].includes(p.s)&&ready(w,p));
 const cost=p=>p.pay?0:min(w.year);
 const worthSelect=p=>p.s==='R'||p.focusTeam===w.me||personal(w,p)||M.report(w,p).overall>=45;
 const added=[],up=[];
 function protect(p){
  free-=cost(p);room--;select(p,w);added.push(p.name)
 }
 while(active.length<limit){
  const needMin=active.length<24;
  const valid=p=>(p.r!=='P'||pitch<c.pitchLimit)&&(p.s==='R'||room>0&&(cost(p)<=free||needMin))&&
   (pad40||needMin||worthSelect(p));
  const available=pool.filter(valid);
  const loss=losses[active.length-c.n],plan=w.teams[w.me].arms;
  let pick;
  if(plan&&loss?.r==='P'){
   const arms=a.filter(q=>q.r==='P'&&forty(q));
   const ordered=plan.order.map(id=>a.find(q=>q.id===id&&(forty(q)||q.s==='I'))).filter(Boolean);
   const starters=ordered.filter(q=>!Season.bull(plan.role[q.id])&&(Season.starter(q)||plan.role[q.id]==='SW'));
   const reserves=starters.slice(5).map(q=>q.id);
   const sp=starters.slice(0,5).includes(loss);
   const ids=sp?reserves:arms.filter(q=>!starters.slice(0,5).includes(q)).sort(sort).map(q=>q.id);
   pick=ids.map(id=>available.find(q=>q.id===id)).find(Boolean);
  }
  if(!pick&&!available.length&&needMin){const healed=a.find(q=>q.s==='I'&&ready(w,q)&&(q.r!=='P'||pitch<c.pitchLimit)&&(q.ilType!==60||info(w).n40<40));if(healed){restore(w,healed);active.push(healed);pitch+=Number(healed.r==='P');continue}}
  const p=pick||pickReserve(available,active,loss);
  if(plan&&loss?.r==='P'&&p)(plan.cover??={})[loss.id]=p.id;
  if(loss?.r==='B'&&p)(w.teams[w.me].fieldCover??={})[loss.id]=p.id;
  if(!p)break;
  if(p.s==='M')protect(p);
  p.s='A';active.push(p);pitch+=Number(p.r==='P');up.push(p.name);
  pool.splice(pool.indexOf(p),1)
 }
 if(pad40)for(const p of pool){
  if(room<=0)break;
  if(p.s==='M'&&!canDown(w,p)&&cost(p)<=free)protect(p)
 }
 if(added.length)note(w,'加入 40 人名單 · '+added.join('、'));
 if(up.length)note(w,'升上一軍 · '+up.join('、'))
}
function fillAI(w,t,limit,allowNew=true){
 const a=club(w,t),r=rules(w.year,w.day);
 let act=a.filter(live),n=act.length,np=act.filter(p=>p.r==='P').length,n40=a.filter(forty).length;
 const pool=a.filter(p=>p.s==='R'&&ready(w,p)||allowNew&&p.s==='M'&&ready(w,p)).sort((a,b)=>(b.s==='R')-(a.s==='R')||sort(a,b));
 for(const p of pool){
  if(n>=limit)break;if(p.r==='P'&&np>=r.pitch||p.s==='M'&&n40===40)continue;
  if(p.s==='M'){select(p,w);n40++}
  p.s='A';n++;np+=+(p.r==='P')
 }
}
function trim(w,t,n){
 const merit=p=>M.assignment(w,t,p)+(w.teams[t].policy==='win'?p.level*2:w.teams[t].policy==='build'?Math.min(7,28-p.age):0);
 const a=club(w,t).filter(live).sort((a,b)=>Number(a.focusTeam===t)-Number(b.focusTeam===t)||
  Number(t===w.me&&personal(w,a))-Number(t===w.me&&personal(w,b))||merit(a)-merit(b)||a.sv-b.sv);
 let count=a.length,pitch=a.filter(p=>p.r==='P').length;
 const lim=rules(w.year,w.day).pitch;
 for(const p of a){
  if(count<=n&&pitch<=lim)break;
  if(canDown(w,p)||pitch>lim&&p.r!=='P'||p.pos==='C'&&a.filter(q=>live(q)&&q.pos==='C').length<=1)continue;
  send(w,p);count--;pitch-=+(p.r==='P');if(t===w.me)note(w,p.name+' 下放至小聯盟')
 }
 return count<=n&&pitch<=lim
}
function value(w,p,t){return M.breakdown(w,p,t).total}
// Trade-only estimate. Use the negotiating club's scouting report, not hidden ceilings.
function tradeGrade(w,p,t){
 const g=M.board(w,t).gm,policy=w.teams[t].policy,grade=M.report(w,p,t).overall;
 const major=live(p)||p.level===7,level=cap(p.level,1,7),youth=cap(27-p.age,0,10);
 const production=R(Math.max(0,grade+(p.form||0)*.5-40)*(major?3.4:2.45)*(major?1:.35+.065*level));
 const listed=A.ranks.future(A.ranks.rank(w.year,p.id));
 const potential=R(Math.max(0,listed-49)*2.2)+(major?0:R(Math.max(0,grade-37+youth*.85)*(policy==='build'?1.12:policy==='win'?.62:.88)*(.7+g.youth/180)));
 const control=R(cap(6-p.sv/172,0,6)*(major?2:1)+youth*(.4+g.youth/130));
 const core=major&&grade>=55;
 const premium=core?R((grade-53)*3+(policy==='win'?11:6)):0;
 const salary=-R((p.pay/min(w.year))*(.13+g.frugal/510)+(p.ext?p.ext.pay/min(w.year)*.13:0));
 const risk=-R(Math.max(0,(p.ext?.years||p.years)-2)*Math.max(0,p.age-28)*g.caution/100);
 const part=[production,potential,control,premium,salary,risk];
 return {grade,core,part,total:part.reduce((sum,x)=>sum+x,0)}
}
function packageScore(w,group,t,remain){
 const items=group.map(p=>({p,...tradeGrade(w,p,t)})).sort((a,b)=>b.total-a.total||a.p.id-b.p.id);
 const part=Array(8).fill(0),covered=new Set(remain.filter(live).map(p=>p.pos));
 let weight=1;
 for(const [i,item] of items.entries()){
  const {p,total}=item;
  item.part.forEach((n,k)=>part[k]+=n);
  const need=live(p)&&!covered.has(p.pos)&&!['?','DH'].includes(p.pos)?R(2+M.board(w,t).gm.need/12):0;
  if(live(p))covered.add(p.pos);
  part[6]+=need;
  // Depth has diminishing returns. Negative contracts keep their full cost.
  if(i)weight*=i===1?.84:i===2?.72:.6;
  part[7]-=R(Math.max(0,total+need)*(1-weight))
 }
 return {items,part,total:part.reduce((sum,x)=>sum+x,0)}
}
function planClub(w,t,leaving,arriving,preferred=[],cash=0){
 const here=club(w,t).filter(p=>!leaving.includes(p)),after=here.concat(arriving);
 const c=info(w,t),next=future(w,t),limits=rules(w.year,w.day);
 const delta=fn=>arriving.reduce((n,p)=>n+fn(p),0)-leaving.reduce((n,p)=>n+fn(p),0);
 let free=c.free-cash-delta(p=>p.pay),later=next.free-delta(p=>nextPay(p,w)),n40=after.filter(forty).length;
 const errors=[],down=[],up=[],active=after.filter(live),pitcher=p=>p.r==='P';
 let n=active.length,pitch=active.filter(pitcher).length;
 const fail=s=>errors.push((codes[t]||t)+'　'+s);
 if(free<Math.min(0,c.free))fail('本季預算不足，還差 $'+(-free).toLocaleString('en-US'));
 if(later<Math.min(0,next.free))fail('下季預算不足，還差 $'+(-later).toLocaleString('en-US'));
 if(n40>40)fail('40 人名單多出 '+(n40-40)+' 人，請增加送出的 40 人名單球員或先騰出名額。');
 const merit=p=>M.assignment(w,t,p);
 const canMove=here.filter(p=>live(p)&&!canDown(w,p)).sort((a,b)=>Number(a.focusTeam===t)-Number(b.focusTeam===t)||
  Number(t===w.me&&personal(w,a))-Number(t===w.me&&personal(w,b))||merit(a)-merit(b)||a.id-b.id);
 let catchers=active.filter(p=>p.pos==='C').length;
 const choices=[];
 if(w.phase==='season'){
  while(n>limits.limit||pitch>limits.pitch){
   const opts=canMove.filter(p=>!down.includes(p)&&(pitch<=limits.pitch||pitcher(p))&&(p.pos!=='C'||catchers>1));
   if(!opts.length){fail('沒有可合法下放的一軍球員，請調整提案。');break}
   const p=opts.find(q=>q.id===preferred[down.length])||opts[0];
   choices.push(opts);down.push(p);n--;pitch-=+pitcher(p);if(p.pos==='C')catchers--
  }
  const reserves=after.filter(p=>p.s==='R'&&ready(w,p)&&!p.r5).sort((a,b)=>merit(b)-merit(a)||a.id-b.id);
  const goal=Math.min(limits.limit,Math.max(24,c.n));
  const ranked=t===w.me&&n<goal?priority(w,after).filter(p=>['R','M'].includes(p.s)&&ready(w,p)&&!p.r5):[];
  const lost=leaving.filter(live);
  while(n<goal){
   const available=p=>!up.includes(p)&&(!pitcher(p)||pitch<limits.pitch);
   const fits=p=>p.s==='R'||n40+reserveSlots(after)<40&&free>=(p.pay?0:limits.min);
   const list=ranked.filter(p=>available(p)&&fits(p));
   const p=t===w.me?pickReserve(list.length?list:reserves.filter(available),active.filter(q=>!down.includes(q)).concat(up),lost[up.length]):
    reserves.find(p=>available(p)&&(!catchers?p.pos==='C':pitch<c.pitch?pitcher(p):!pitcher(p)))||reserves.find(available);
   if(!p)break;
   if(p.s==='M'){
    n40++;free-=p.pay?0:limits.min;
    later-=nextPay({...p,s:'A',pay:p.pay||limits.min,years:p.years||1},w)-nextPay(p,w)
   }
   up.push(p);n++;pitch+=+pitcher(p);if(p.pos==='C')catchers++
  }
  if(n<24)fail('可立即登錄的人選不足 24 人，請加入一軍或可召回球員。')
 }
 const protect=!catchers&&leaving.some(p=>live(p)&&p.pos==='C');
 if(protect)fail('交易後會失去唯一登錄捕手。');
 return {t,c,next,free,later,n40,n,pitch,down,up,choices,errors,protect,here}
}
function deal(w,give,get,options={}){
 const ids=new Set(),index=new Map(w.ps.map(p=>[p.id,p]));
 const resolve=raw=>{
  const list=Array.isArray(raw)?raw:[raw];
  check(list.length,'交易雙方都要選擇球員');
  return list.map(item=>{
   const id=item?.id??item,p=index.get(id);
   check(p&&!ids.has(id),'球員不存在或重複加入');
   ids.add(id);
   check(E.eligible(p)&&!p.optionDue,'非賣品、不可交易條款、選擇權待決、Rule 5 或名單限制');
   return p
  })
 };
 const out=resolve(give),incoming=resolve(get),t=incoming[0].t;
 check(!w.dismissed&&Object.hasOwn(w.teams,t)&&t!==w.me&&(!options.team||options.team===t)&&out.every(p=>p.t===w.me)&&incoming.every(p=>p.t===t),'交易只能包含我方及同一支對手球團的球員');
 check(w.phase==='winter'||date(w.year,w.day).slice(5)<='07-31','已過遊戲交易截止日，休季再談。');
 const retain=options.retain??0;
 check([0,25,50].includes(retain)&&(!retain||w.phase==='season'),'僅球季中可留付 25% 或 50%');
 const cash=R(out.reduce((s,p)=>s+p.pay,0)*retain/100);
 const mine=planClub(w,w.me,out,incoming,options.down,cash),rival=planClub(w,t,incoming,out,[],-cash);
 const receive=packageScore(w,out,t,rival.here),sendAway=packageScore(w,incoming,t,rival.here);
 const a=receive.total+R(cash/min(w.year)*.25),b=sendAway.total,margin=1+Math.floor(M.board(w,t).gm.caution/25);
 const errors=mine.errors.concat(rival.errors);
 const reasons=['即戰力','新秀潛力','年齡與控制年限','核心球員加值','薪資成本','長約風險','守位需求','多人折價'].map((label,i)=>({label,delta:receive.part[i]-sendAway.part[i]}));
 const core=sendAway.items.find(i=>i.core);
 if(core&&receive.items[0].total<core.total*.4)errors.push('對方要求一名主力或高潛力新秀作為交易核心。');
 return {a,b,cash,margin,yes:!errors.length&&a>=b+margin,errors,reasons,protect:rival.protect,mine,rival,out,incoming,t}
}
function executeTrade(w,x){
 const vote=deal(w,x.give??x.id,x.get??x.other,x);
 check(vote.yes,vote.errors[0]||'對方拒絕，請提高籌碼');
 const marked=new Set(Array.isArray(x.mark)?x.mark.map(Number):[]);
 const picked=vote.incoming.filter(p=>marked.has(p.id)&&!personalRecruit(w,p));
 const tradeYear=w.year+Number(w.phase==='winter'),tradeDay=w.phase==='winter'?0:w.day;
 E.record(w,w.me,vote.t,vote.out,vote.incoming,vote.cash,picked.map(p=>p.id));
 w.teams[w.me].dead[0]+=vote.cash;w.teams[vote.t].dead[0]-=vote.cash;
 for(const p of vote.out)p.t=vote.t;
 for(const p of vote.incoming){
  p.t=w.me;
  if(marked.has(p.id)&&!personalRecruit(w,p))p.tradedPick={team:w.me,year:tradeYear,day:tradeDay,from:vote.t};
  else if(p.tradedPick?.team===w.me)delete p.tradedPick;
 }
 for(const plan of [vote.mine,vote.rival]){
  for(const p of plan.down)send(w,p);
  for(const p of plan.up){if(p.s==='M')select(p,w);p.s='A'}
  const actual=info(w,plan.t);
  check(actual.n===plan.n&&actual.n40===plan.n40&&actual.pitch===plan.pitch&&actual.free===plan.free&&future(w,plan.t).free===plan.later,'交易後名單或預算與預覽不一致')
 }
 const names=arr=>arr.map(p=>p.name).join('、');
 const msg='與 '+w.teams[vote.t].name+' 完成 '+vote.out.length+' 換 '+vote.incoming.length+'，送出 '+names(vote.out)+'，換回 '+names(vote.incoming)+
  (picked.length?'。標為親選 '+names(picked):'')+(vote.mine.down.length?'。下放 '+names(vote.mine.down):'')+(vote.mine.up.length?'。升上一軍 '+names(vote.mine.up):'');
 note(w,msg);M.mail(w,'交易完成',msg,'棒球事務部')
}
function waive(w,p,consent=false){check(p.t!==w.me||consent,'讓渡須經本人確認');p.s='W';p.due=w.day+2}
function outright(w,p){
 const old=p.t;
 delete p.ilType;
 if(p.r5){
  const back=p.r5.from,fee=R(p.r5.fee/2);p.t=back;if(w.teams[back].retiredNumbers?.includes(p.jerseyNumber))H.init(w);p.s='M';p.r5=null;p.years=0;p.pay=0;
  w.teams[old].fees-=fee;w.teams[back].fees+=fee;
  if([old,back].includes(w.me))note(w,p.name+' 通過讓渡，退回原球團');return
 }
 if(p.outright||p.sv>=516){
  const team=w.teams[old];if(p.sv>=860){for(let i=0;i<p.years;i++)addDead(team,i,p.pay);if(p.ext)for(let i=1;i<=p.ext.years;i++)addDead(team,i,p.ext.pay)}p.ext=null;
  p.t='FA';p.s='F';p.years=0;p.pay=0;delete p.terms
 }else{p.s='M';p.outright=true}
 if(old===w.me)note(w,p.name+(p.s==='F'?' 選擇自由球員市場':' 通過讓渡並移出 40 人名單'))
}
function claim(w,p,to){
 check(p.s==='W'&&p.t!==to,'無法申領');
 const c=info(w,to);check(c.n40<40&&c.free>=p.pay,'沒有 40 人空間或預算');
 const must=p.r5||p.sv>=860||(!p.opts&&!p.used);
 if(p.ilType&&w.phase==='season'&&w.season.usage[p.id]?.until>w.day){
  p.t=to;p.s='I';p.due=null;p.recall=0;
  if(w.teams[to].retiredNumbers?.includes(p.jerseyNumber))H.init(w);
  return
 }
 delete p.ilType;
 if(must)check(c.n<c.limit&&(p.r!=='P'||c.pitch<c.pitchLimit),'申領需要大聯盟空位');
 p.t=to;p.s=must?'A':'R';if(w.teams[to].retiredNumbers?.includes(p.jerseyNumber))H.init(w);p.due=null;p.recall=0
}
function settle(w,p){
 const old=p.t;
 const teams=Object.keys(w.teams).filter(t=>t!==w.me&&t!==old).sort((a,b)=>w.teams[a].budget-w.teams[b].budget);
 for(const t of teams){
  if(p.grade<51||value(w,p,t)<48)continue;
  try{claim(w,p,t);if(old===w.me)note(w,p.name+' 被 '+t+' 申領，合約轉移');return}catch{}
 }
 outright(w,p)
}
// Resolve actual game-day vacancies through the same contract and roster states as manual moves.
function registerForGame(w,remember,t,role,candidates,keep){
 const mine=t===w.me,a=club(w,t),c=info(w,t),pitch=role.endsWith('投手');
 const depth=!mine&&role==='備援投手';
 const room=40-c.n40-(mine?reserveSlots(a):0);
 // Match fillMine when the GM already trimmed the temporary 1995 opening roster.
 const limit=mine&&w.year===1995&&w.day<20&&c.n===25?25:c.limit;
 const full=c.n>=limit||pitch&&c.pitch>=c.pitchLimit;
 const eligible=candidates.filter(p=>p.t===t&&['R','M'].includes(p.s)&&ready(w,p));
 // Optional bullpen depth must never cost a waiver, a protected spot or a starting bat.
 if(depth){
  if(c.pitch>=Math.min(13,c.pitchLimit))return false;
  const arm=eligible.find(p=>p.s==='R'||room>reserveSlots(a)&&c.free>=Math.max(0,min(w.year)-p.pay));
  if(!arm)return false;
  if(full){
   const bats=a.filter(q=>live(q)&&q.r==='B'&&ready(w,q)).length;
   const swapRole=bats>13&&c.pitch<11?'B':'P';
   const spare=a.filter(p=>live(p)&&!keep.has(p.id)&&!canDown(w,p)&&!p.ext&&
    (p.r==='P'||p.pos!=='C'&&bats>11))
    .sort((x,y)=>Number(x.r!==swapRole)-Number(y.r!==swapRole)||sort(y,x))[0];
   if(!spare)return false;
   remember(spare);send(w,spare)
  }
  remember(arm);
  if(arm.s==='M')select(arm,w);
  arm.s='A';
  return true
 }
 const pick=eligible.find(p=>p.s==='R'||room>0&&(!mine||p.pay>=min(w.year)||c.free>=min(w.year)-p.pay||c.n<24));
 if(mine){
  const reason=!eligible.length?'沒有可立即登錄的人選':!pick?(room<=0?'40 人名單沒有可用空位':'薪資預算不足'):'';
  // Expanded rosters may look open while every remaining spot is reserved
  // for a 60-day IL return. Use a bench bat before stopping the calendar.
  if(reason&&['LF','CF','RF'].includes(role)&&c.limit>26&&room<=0&&
    a.filter(p=>live(p)&&p.r==='B'&&!(w.season.usage[p.id]?.until>w.day)).length>=9)return false;
  if(reason)throw Object.assign(Error('缺少可用的'+role+'，'+reason+'。請至球員名單調整後再推進。'),{rosterPause:true});
 }
 // A controlled club can option a spare, but must never auto-waive a player.
 const short=!mine&&!pitch&&a.filter(p=>live(p)&&p.r==='B'&&!(w.season.usage[p.id]?.until>w.day)).length<9;
 // Only after the entire organization has been checked for a healthy bat.
 const relief=p=>p.r==='P'&&p.career.units[0].mu[4]<49;
 const needFielder=!mine&&!pitch&&role!=='DH';
 const needPitcher=!mine&&pitch&&!depth;
 const faBudget=Math.max(c.free,min(w.year));
 const faArmOk=p=>{
  const u=w.season.usage[p.id];
  if(w.day-(u?.lastStart??-10)<5||u?.pitches?.some(([d])=>d===w.day-1))return false;
  return role==='先發投手'?!relief(p)&&(u?.outs||0)<360:relief(p)&&(u?.outs||0)<200;
 };
 const incoming=pick||eligible[0]||((short&&role==='DH'||needFielder)&&w.ps.filter(p=>p.s==='F'&&p.t==='FA'&&
  (role==='DH'||(typeof Season!=='undefined'?Season.positionsFor(p).includes(role):p.pos===role))&&
  p.r==='B'&&!p.r5&&!p.ext&&ready(w,p)&&salary(p,w.year)<=faBudget)
  .sort((a,b)=>salary(a,w.year)-salary(b,w.year)||sort(a,b))[0])||(needPitcher&&w.ps.filter(p=>p.s==='F'&&p.t==='FA'&&
  p.r==='P'&&!p.r5&&!p.ext&&ready(w,p)&&faArmOk(p)&&salary(p,w.year)<=faBudget)
  .sort((a,b)=>salary(a,w.year)-salary(b,w.year)||sort(a,b))[0]);
 if(!incoming)return false;
 const spareArm=p=>relief(p)&&!p.ext&&p.years<=1;
 const expendable=p=>live(p)&&(!mine||!w.teams[t].arms?.role[p.id]||['auto','SW'].includes(w.teams[t].arms.role[p.id]))&&!keep.has(p.id)&&!p.r5&&(p.r===incoming.r||
   !pitch&&(short?c.pitch>6&&spareArm(p):c.pitch>10&&relief(p)));
 let down=full&&a.filter(p=>expendable(p)&&!canDown(w,p))
  .sort((x,y)=>Number(ready(w,x))-Number(ready(w,y))||Number(x.focusTeam===t)-Number(y.focusTeam===t)||
   Number(mine&&personal(w,x))-Number(mine&&personal(w,y))||Number(x.r!==incoming.r)-Number(y.r!==incoming.r)||sort(y,x))[0];
 if(mine&&full&&!down)throw Object.assign(Error('缺少可用的'+role+'，沒有可合法下放的替補。請先調整名單。'),{rosterPause:true});
 if(full&&!down&&!pitch&&!needFielder&&a.filter(p=>live(p)&&p.r==='B'&&ready(w,p)).length>=9)return false;
 const cut=full&&!down?a.filter(expendable).sort(sort).pop():null;
 if(full&&!down&&!cut)return false;
 if(!forty(incoming)&&room<=0&&!cut){
  // September: short IL can fill the 40 even with no reserves. AI only.
  const spare=a.filter(p=>p.s==='R'&&!p.r5&&!p.ext&&p.years<=1).sort(sort).pop()||
   (needFielder&&a.filter(p=>expendable(p)&&!p.ext&&p.years<=1).sort(sort).pop())||
   (short&&a.filter(p=>expendable(p)&&spareArm(p)).sort(sort).pop())||
   (!mine&&role==='先發投手'&&a.filter(p=>expendable(p)&&p.years<=1&&!p.ext&&
    p.r==='P'&&p.career.units[0].mu[4]<49).sort(sort).pop());
  if(!spare)return false;
  if(live(spare))down=null; // This one move frees both slots.
  remember(spare);waive(w,spare)
 }
 if(cut){remember(cut);waive(w,cut)}
 if(down){remember(down);send(w,down);if(mine)note(w,'下放 · '+down.name+'（補足'+role+'）')}
 remember(incoming);
 if(incoming.s==='F'){
  incoming.t=t;incoming.years=1;incoming.pay=salary(incoming,w.year);incoming.recall=0;incoming.due=null;
  incoming.s='A';
  return incoming
 }
 if(incoming.s==='M'){
  select(incoming,w);
  if(mine)note(w,'加入 40 人名單 · '+incoming.name)
 }
 incoming.s='A';
 if(mine)note(w,'升上一軍 · '+incoming.name+'（'+role+'）');
 return true
}
function advance(w,days,data){
 check(w.phase==='season','休季請先完成球員保護與合約');
 check(Number.isInteger(days)&&days>0&&days<=200,'推進天數不合法');
 check(!A.gate(w),'請先到「選秀與簽約」完成本次招募。');
 const y=w.year,r=rules(y,w.day);let count=0;
 const depth=new Map(priority(w,club(w)).map((p,i)=>[p.id,i]));w.teams[w.me].arms?.order.forEach((id,i)=>depth.set(id,i-10000));
 while(count<days&&w.day<r.len&&!A.gate(w)){
  const mine=club(w);
  const pending=mine.find(p=>p.s==='D'&&(w.day>=p.due||w.day+1>=r.len));
  if(pending){if(count)break;throw Error(pending.name+' 的 DFA 待決，請至讓渡名單確認或撤回。')}
  if(w.day+1>=r.len){
   const n=info(w,w.me,mine).n40,il=mine.filter(p=>p.s==='I'&&p.ilType===60).length;
   if(n+il>40){
    const reason='季末 40 人名單現有 '+n+' 人，另有 '+il+' 名 60 天 IL 球員要歸隊。請先騰出 '+(n+il-40)+' 個 40 人名額，僅下放不會騰出名額。';
    if(count){note(w,'日曆暫停 · '+reason);break}
    throw Error(reason)
   }
  }
  // On a blocked date, retain completed dates only, including their roster decisions.
  const changes=new Map();
  let priorLog;
  function remember(p){
   if(!count)return;
   priorLog??=w.log.slice();
   if(!changes.has(p))changes.set(p,{...p})
  }
  const register=(...args)=>registerForGame(w,remember,...args);
  if(!count){
   const c=info(w,w.me,mine);
   if(c.n<c.limit||c.n40<40)Season.coverOpenings(w,data,D,r.len,depth,register);
   fillMine(w)
  }
  if(!w.season.cutoff&&date(y,w.day).slice(5)>='08-31'){
   const byTeam=clubs(w);
   w.season.cutoff=Object.fromEntries(Object.keys(w.teams).map(t=>[t,(byTeam.get(t)||[]).filter(p=>forty(p)||p.s==='I').map(p=>p.id)]))
  }
  const now=rules(y,w.day),next=rules(y,w.day+1),curMine=count?mine:club(w),a=info(w,w.me,curMine);
  if(w.day===0&&curMine.some(p=>p.s==='R'&&canDown(w,p)))throw Error('有預備球員不能直接下放，請先登錄、交易或 DFA');
  if(a.n>now.limit||a.pitch>now.pitch){if(count)break;throw Error('先完成縮編或下放超額投手')}
  if(a.n<Math.min(24,now.limit)){if(count)break;throw Error('登錄不足 24 人，請先補人')}
  try{
   Season.playDay(w,data,D,r.len,depth,undefined,register)
  }catch(e){
   if(!e.rosterPause||!count)throw e;
   for(const [p,old] of changes){
    for(const key of Object.keys(p))if(!(key in old))delete p[key];
    Object.assign(p,old)
   }
   if(priorLog)w.log=priorLog;
   note(w,'日曆暫停 · '+e.message);
   break
  }
  FarmStats.day(w,D,data.model);
  M.tick(w);
  for(const p of w.ps){
   if(p.s==='I')p.active++;
   if(p.s==='A'){M.recordDay(w,p);p.active++;if(p.r5)p.r5.days++}
   if(p.s==='R'){p.md++;if(p.md===20&&!p.used){p.opts=Math.max(0,p.opts-1);p.used=true}}
  }
  w.day++;count++;health(w);M.bulletin(w);if(data.progress)data.progress(w.day,r.len);
  for(const p of w.ps){
   if(p.s==='D'&&p.t!==w.me&&w.day>=p.due)waive(w,p);
   if(p.s==='W'&&w.day>=p.due)settle(w,p)
  }
  E.tick(w);
  if(w.day%30===0&&w.day<r.len&&w.year!==2020){
   FarmStats.summary(w.season);
   for(const p of w.ps)if(p.s==='R'||p.s==='M'){
    const evidence=FarmStats.merit(w.season,p);
    if(!evidence||evidence.r.n<65)continue;
    p.form=evidence.score;p.plus=evidence.plus;
    if(p.level>=5&&p.grade+p.form>=48&&p.plus>=110&&!p.recommend){
     p.recommend=true;
     if(p.t===w.me)M.mail(w,'升遷建議 · '+p.name,D.levels[Math.min(6,p.level)]+'　'+(p.r==='P'?'ERA+ ':'OPS+ ')+p.plus+'，請至球員名單評估登錄。','農場主管')
    }
   }
  }
  if(w.day%30===5&&w.day+2<r.len){
   const others=Object.keys(w.teams).filter(t=>t!==w.me);
   for(let i=0;i<3;i++){
    const other=others[(Math.floor(w.day/30)*3+i+w.year)%others.length];
    const pool=club(w,other).filter(p=>p.s==='R'&&!p.r5&&!p.ext&&p.years<=1).sort((a,b)=>a.grade-b.grade);
    const p=pool[0];if(p&&p.grade<52){waive(w,p);note(w,other+' 將 '+p.name+' 放上讓渡名單')}
   }

  }
  if(w.day<r.len&&next.limit>now.limit)fillMine(w);
  if(next.limit<now.limit){
   for(const t in w.teams)if(t!==w.me)trim(w,t,next.limit);
   if(info(w).n>next.limit){note(w,'登錄上限降至 '+next.limit+' 人，須先完成縮編。');break}
  }
 }
 if(A.gate(w))M.mail(w,A.gate(w)==='draft'?'選秀日到了':'國際業餘簽約開放','請至「選秀與簽約」決定人選，也可委託球探處理。','球探總監');
 if(w.day===r.len){
  Season.breakTies(w,data,D,(...args)=>registerForGame(w,()=>{},...args));
  if(!Season.beginPlayoffs(w))winter(w,data);
  else{
   const seed=w.season.post.field[Season.league(w.me,w.season)].indexOf(w.me)+1;
   M.mail(w,'例行賽結束',seed?'以第 '+seed+' 種子晉級季後賽。':'本季未晉級，可在季後賽頁面追蹤其他球隊。')
  }
 }
 return count
}
// Chapman entered on a major league contract in January 2010, outside
// the amateur market. Use the regular winter bidding and 40-man rules.
function internationalFA(w,model){
 if(!model||w.phase==='postseason')return;
 const debut=w.year+Number(w.phase==='winter'),added=[];
 for(const [key,[year,name,age,pos]] of Object.entries(A.pros)){
  const pid=+key;
  if(year!==debut||by(w,pid))continue;
  const p=make({pid,name,org:'FA',age:age-1,role:pos==='P'?'P':'B',pos,level:6,
   start:year,sv:0,rate:0,opt:3,basis:'internationalFA',src:'prior',starts:pos==='P'?0.6:0,run:0,steal:0,vol:0,
   ch3:0,run_n:0,total:0,def:0,quality:0,ml_k:0,ml_bb:0,ml_hr:0,ml_safe:0},model,w.seed);
  p.career.year=year-1;p.firstAge=age;
  w.ps.push(p);added.push(name)
 }
 if(added.length)M.mail(w,'國際職業自由球員開放報價',added.join('、')+' 已進入自由市場。請在開季前至球員名單 → 國際自由球員提出報價。')
}
function winter(w,data){
 const watched=club(w).filter(p=>personal(w,p));
 N.decide(w,true);E.init(w).offers=[];
 const y=w.year,len=rules(y).len;w.phase='winter';FarmStats.summary(w.season);
 H.finish(w,data,D);
 const recent=Market.recent(w,H);
 const snapshot=Object.fromEntries(Object.keys(w.teams).map(t=>[t,M.goals(w,t)])),expenses=info(w),devRows=[];
 for(const p of w.ps){
  if(p.s==='X')continue;
  if(p.s==='I'){
   if(p.t!==w.me&&p.ilType===60&&info(w,p.t).n40>=40){
    const cut=club(w,p.t).filter(q=>forty(q)&&!q.r5&&q.s!=='I').sort(sort).pop();
    if(cut){waive(w,cut);settle(w,cut)}
   }
   p.s='A';delete p.ilType
  }
  if(p.s==='D'){check(p.t!==w.me,'請先確認 DFA');waive(w,p)}
  if(p.s==='W')settle(w,p);
  const wasMine=p.t===w.me,beforeGrade=p.grade,beforeLevel=p.level,beforeGrades=wasMine&&Array.isArray(p.grades)?p.grades.slice():null;
  const credit=p.active+(p.md<20?p.md:0);
  p.credit=Math.min(172,R(credit*(y===2020||y===1995?172/len:1)));
  p.tenure=p.tenureTeam===p.t?(p.tenure||0)+1:1;p.tenureTeam=p.t;p.sv+=p.credit;p.super=false;
  if(p.r5&&p.r5.days>=90)p.r5=null;
  const mlb=Season.line(w.season,p);
  const result=FarmStats.merit(w.season,p),minor=result?.r;
  const l=mlb?7:minor?.l??(p.t==='FA'||y===2020?0:cap(p.level,1,6));

  const staff=M.coaching(w,p,l);staff.coach=cap(staff.coach+E.coach(w,p),-1,1);
  const byRole=p.pos==='SP/DH'?Object.fromEntries(['P','B'].map(role=>{
   const a=Season.line(w.season,{id:p.id,r:role});
   const total={role,n:0,k:0,bb:0,hr:0,h:0,sb:0,cs:0,ch:0,errors:0,armPlays:0,...a};
   // Include every farm level without treating batters faced as plate appearances.
   for(const line of Object.values(w.season.farm?.[p.id]||{})){
    if((line.role||p.r)!==role)continue;
    for(const k of ['n','k','bb','hr','h','sb','cs'])total[k]+=line[k]||0
   }
   return [role,total]
  })):null;
  const row=D.advance(p.career,data.model,{byRole,recent:recent.get(p.id),service:p.sv,guaranteed:p.years>1||!!p.ext,gmLevel:l,minor:minor?{...minor,role:p.r,ch:0,errors:0}:null,gmShare:l===7?p.active/len:p.entry?.year===y?Math.max(.05,1-p.entry.day/len):1,...staff,mlb:l===7?(mlb||{role:p.r,n:0,k:0,bb:0,hr:0,h:0,sb:0,cs:0,ch:0,errors:0}):null,missed:w.season.injuries[p.id]||0});
  const qoReady=!row.retired&&w.teams[p.t]&&p.sv>=1032&&!p.ext&&!(w.year>=2017&&p.qoUsed)&&
   (!p.joined||p.joined.year<w.year||p.joined.day===0)&&Object.keys(p.orgDays||{}).every(t=>t===p.t);
  if(qoReady)p.qoEligibleYear=w.year;
  if(!row.retired)N.options(w,p);
  if(qoReady&&((p.s==='F'&&p.former)||(w.teams[p.t]&&p.years===1&&!p.r5&&!p.ext)))p.qoYear=w.year;
  p.orgDays=null;
  p.last={...row.lines[0],days:row.days,season:y,mlb:l===7};p.grade=row.report[0].overall;p.grades=row.report[0].grades;
  if(row.l)p.level=row.l;
  FarmStats.promote(p,result,mlb);
  if(p.recommend&&p.t===w.me)note(w,p.name+' 建議升上一軍，'+(p.r==='P'?'ERA+ ':'OPS+ ')+p.plus);
  if(row.tags.includes('大器晚成')&&p.t===w.me)note(w,p.name+' 大器晚成，球探已更新評級');
  // Complete box scores are kept once in the season archive, including split stints.
  p.career.history.pop();p.age++;
  if(wasMine&&!row.retired){
   const delta=p.grade-beforeGrade,lvlDelta=p.level-beforeLevel,breakout=row.tags.includes('大器晚成');
   const isPersonal=personal(w,p),isFocus=p.focusTeam===w.me;
   if(delta!==0||lvlDelta!==0||breakout||isPersonal||isFocus){
    let bestDim=-1,bestShift=0;
    if(beforeGrades&&Array.isArray(p.grades)){
     for(let i=0;i<Math.min(beforeGrades.length,p.grades.length);i++){
      const diff=p.grades[i]-beforeGrades[i];
      if(Math.abs(diff)>Math.abs(bestShift)){bestShift=diff;bestDim=i}
     }
    }
    const item={id:p.id,name:p.name,pos:p.pos,r:p.r,age:p.age,s:p.s,before:beforeGrade,after:p.grade,delta,beforeLv:beforeLevel,afterLv:p.level,lvlDelta,breakout,personal:isPersonal,focus:isFocus};
    if(bestDim>=0&&Math.abs(bestShift)>=2){item.dim=bestDim;item.dimDelta=bestShift}
    devRows.push(item)
   }
  }
  if(row.retired){
   if(p.t===w.me)note(w,p.name+' 宣布退休');
   p.s='X';p.t='RET';H.nominate(w,p);p.pay=0;p.years=0;p.r5=null;p.ext=null
  }
 }
 w.devReport={year:y,team:w.me,rows:devRows};
 M.review(w,snapshot);
 for(const p of w.ps)if(p.minorDeal<=y){
  if(p.s==='M'&&!p.years&&!p.ext){p.t='FA';p.s='F';p.pay=0}
  delete p.minorDeal
 }
 const sup=w.ps.filter(p=>p.s!=='X'&&p.sv>=344&&p.sv<516&&p.credit>=86).sort((a,b)=>b.sv-a.sv);
 sup.slice(0,R(sup.length*rules(y).super)).forEach(p=>p.super=true);
 const t=expenses;w.history.push({year:y,spend:t.pay+t.dev+t.fees,club:w.me,budget:t.budget});
 for(const p of w.ps)if(w.teams[p.t]&&p.years===1&&p.sv>=1032&&!p.r5&&!p.ext){
  p.former=p.t;p.prevPay=p.pay;delete p.terms;
  if(p.t===w.me)note(w,p.name+' 合約期滿，進入自由市場');
  p.t='FA';p.s='F';p.pay=0;p.years=0;p.arb=null;
 }
 if(w.year<2012)N.classifyFreeAgents(w,recent);
 N.aiQualifyingOffers(w);
 for(const p of watched)if(p.s==='F'){if(ownRecruit(w,p))p.entry.marketYear=y;if(personalTrade(w,p))p.tradedPick.marketYear=y}
 internationalFA(w,data.model);
 note(w,'球季結束。請處理薪資仲裁、續約及 Rule 5 保護。')
}
function nextPay(p,w){
 if(p.ext)return p.ext.pay;
 if(p.years>1)return p.pay;
 if(p.arb!=null)return p.arb;
 if(!forty(p)&&p.s!=='I')return 0;
 return salary(p,w.year+1)
}
function future(w,t=w.me,roster=null){
 const b=w.teams[t],budget=R(b.budget*b.board.factor*cap(min(w.year+1)/min(w.year),1.025,1.14)/10000)*10000;
 const pay=(roster||club(w,t)).reduce((a,p)=>a+nextPay(p,w),b.dead[1]);
 return {budget,pay,free:budget-pay}
}
function ask(p,w,years,fa=false){
 const y=w.year+(fa&&w.phase==='season'?0:1),val=market(p,y),baseMin=min(y);
 if(fa){
  const mult=years<=7?.94*(.98+.02*years):.94*Math.max(.82,1.12-(years-7)*.022-Math.max(0,p.age+years-36)*.01);
  return Math.max(baseMin,R(val*mult/1000)*1000)
 }
 const farmWait=p.s==='M'?cap((7-cap(p.level||1,1,6))*.4,.4,2):0,svYrs=p.sv/172;
 const ctrlLeft=Math.max(0,6-svYrs+farmWait);
 const earlyMult=p.s==='M'?cap(.64-farmWait*.04,.56,.66):cap(.96-Math.max(0,6-svYrs)*.045,.69,.96);
 let sum=0;
 for(let k=0;k<years;k++){
  const ageK=p.age+1+k,ageDecay=ageK>32?cap(1-(ageK-32)*.035,.58,1):1;
  const effSv=svYrs+Math.max(0,k-farmWait);
  if(k<farmWait||effSv<3)sum+=baseMin;
  else if(effSv<6){
   const arbFrac=cap(.42+(effSv-3)*.18,.35,.85);
   sum+=Math.max(baseMin,k===0&&p.s!=='M'?salary(p,y)*.96:0,val*arbFrac*(p.s==='M'?.78:.92))
  }else sum+=Math.max(baseMin,val*earlyMult*ageDecay)
 }
 const termAdj=ctrlLeft>=2?cap(1.02-Math.max(0,years-6)*.012,.9,1.02):years<=7?.98+.02*years:Math.max(.94,1.12-(years-7)*.018);
 return Math.max(baseMin,R((sum/years)*termAdj/1000)*1000)
}
function canSign(w,p,years,amount){
 const fa=p.t==='FA';
 check(fa||canExtend(w,p),'無法提出新合約');
 check(Number.isInteger(years)&&years>0&&years<=30&&Number.isSafeInteger(amount)&&amount>0,'合約限 1～30 年及整數年薪');
 check(M.board(w).trust>=45||years<=3,'老闆信任低於 45，僅授權三年內合約');
 const price=ask(p,w,years,fa);check(amount>=price,'經紀人最低要求 $'+price.toLocaleString('en-US'));
 const i=info(w);if(fa)check(i.n40<40,'需要 40 人名單空位');
 if(fa&&w.phase==='season')check(i.free>=amount,'本年度預算不足');
 if(w.phase==='winter'||!fa||years>1)check(future(w).free+(fa?0:nextPay(p,w))>=amount,'下一季預算不足，先減少薪資承諾');
}
function arbitration(w,p,bid){
 check(w.phase==='winter'&&p.t===w.me&&forty(p)&&p.years===1&&!p.ext&&p.arb==null&&(p.super||p.sv>=516)&&p.sv<1032,'沒有可仲裁的合約');
 const expected=salary(p,w.year+1),demand=R(expected*1.12/1000)*1000;
 check(Number.isSafeInteger(bid)&&bid>=min(w.year+1)&&bid<=demand,'請提出底薪至球員報價間的年薪');
 const neutral=expected*(.94+((p.id*17+w.year*11)%13)/100);
 return Math.abs(bid-neutral)<=Math.abs(demand-neutral)?bid:demand
}
function r5(w,p,t){
 const c=info(w,t),old=p.t,fee=rules(w.year).fee;
 check(w.phase==='winter'&&!w.teams[t].picked&&w.teams[old]&&old!==t&&eligible(p,w.year),'目前無法透過 Rule 5 選進');
 check(c.n40<40&&c.free>=fee&&future(w,t).free>=min(w.year+1),'沒有名額或選秀預算');
 p.t=t;p.s='R';p.r5={from:old,fee,days:0};p.years=1;p.pay=0;p.ext=null;delete p.terms;p.arb=min(w.year+1);
 w.teams[t].picked=true;w.teams[t].fees+=fee;w.teams[old].fees-=fee;
 if([old,t].includes(w.me))note(w,t+' 在 Rule 5 選入 '+old+' 的 '+p.name)
}
function newYear(w,data){
 check(w.phase==='winter','尚未進入休季');
 check(!w.teams[w.me].hofPending.length,'請先在名人堂確認本屆提名，可全數略過');
 while(Season.expansionDue(w))Season.expand(w,null,M.stamp);
 N.decide(w,true);
 const y=w.year;
 const byTeamPre=clubs(w);
 for(const t in w.teams)if(t!==w.me){
  const a=byTeamPre.get(t)||[],needs=a.filter(p=>eligible(p,y)||p.s==='M'&&p.recommend).sort((a,b)=>(b.grade+b.form)-(a.grade+a.form));
  let room=39-a.filter(forty).length;
  for(const p of needs)if(room>0&&(p.grade>=51||p.recommend)){select(p,w);room--}
 }
 const recent=Market.recent(w,H);
 const signed=Market.run(w,recent,{club,clubs,forty,future,nextPay,ask,min,canRelease,report:M.report,rules});
 const nextOrder=Season.order(w.season).reverse();
 nextOrder.push(...Object.keys(w.teams).filter(t=>!nextOrder.includes(t)));
 N.compensate(w,nextOrder);E.track(w);
 const taken=new Set();
 const pool=w.ps.filter(p=>w.teams[p.t]&&eligible(p,y)&&p.grade>=49).sort(sort);
 for(const t of Object.keys(w.teams).sort((a,b)=>w.teams[a].budget-w.teams[b].budget)){
  if(t===w.me||info(w,t).n40>=40)continue;
  const p=pool.find(p=>!taken.has(p.id)&&p.t!==t);
  if(p)try{r5(w,p,t);taken.add(p.id)}catch{}
 }
 for(const t in w.teams){
  const team=w.teams[t];team.budget=R(team.budget*team.board.factor*cap(min(w.year+1)/min(w.year),1.025,1.14)/10000)*10000;
  team.dead.shift();if(team.dead.length<10)team.dead.push(0);team.dev=0;team.fees=0;team.picked=false
 }
 for(const p of w.ps){
  if(p.s==='X')continue;
  p.active=p.md=p.times=p.recall=0;p.used=false;delete p.qoEligibleYear;delete p.faType;delete p.prevPay;delete p.qoOffered;
  if(!w.teams[p.t])continue;
  const pay=nextPay(p,w);
  p.years=p.ext?p.ext.years:p.years>1?p.years-1:pay>0?1:0;p.pay=pay;
  p.ext=null;p.arb=null;p.super=false;
  if(forty(p))p.s='R'
 }
 A.I.settle(w);
 w.year++;w.day=0;w.phase='season';Season.rollover(w);M.renew(w);A.init(w,min,nextOrder);
 w.recruit.comp=E.init(w).picks.slice();
 w.recruit.forfeits=(E.init(w).forfeits||[]).map(x=>({...x}));
 const seen=new Set(w.ps.map(p=>p.id));
 for(const [pid,name,t,age,pos,layer] of data.intake[y]||[]){
  if(A.pros[pid]||seen.has(pid))continue;seen.add(pid);
  // Match Ohtani's international listing on the unsigned intake path.
  const role=pos==='P'||pid===660271||pos==='?'&&D.primaryRole(pid)==='P'?'P':'B';
  const lv=({Rk:1,'A-':2,A:3,'A+':4,AA:5,AAA:6,MLB:6})[layer]||1;
  const p=make({pid,name,org:t,age:age-1,role,pos:role==='P'?'P':pos,level:lv,start:y,sv:0,rate:0,opt:3,basis:'intake',src:'prior',starts:role==='P'?.5:0,run:0,steal:0,vol:0,ch3:0,run_n:0,total:0,def:0,quality:0,ml_k:0,ml_bb:0,ml_hr:0,ml_safe:0},data.model,w.seed);
  p.career.year=y;p.age=age+1;p.career.age=age;p.firstAge=age;
  w.ps.push(p)
 }
 const lim=rules(w.year).limit,byTeamOpen=clubs(w);
 for(const t in w.teams){
  const a=(byTeamOpen.get(t)||[]).filter(forty);
  const openingRank=p=>t===w.me?(p.focusTeam===w.me?4:0)+(personal(w,p)?2:0):(signed.has(p.id)?1:0)+(p.years>1?2:0)+(recent.get(p.id)?.star?4:0);
  a.sort((a,b)=>Number(!!b.r5)-Number(!!a.r5)||openingRank(b)-openingRank(a)||Number(!!canDown(w,b))-Number(!!canDown(w,a))||M.assignment(w,t,b)-M.assignment(w,t,a)||sort(a,b));
  let num=0,np=0;
  for(const p of a){
   if(num>=lim||p.r==='P'&&np>=rules(w.year).pitch)continue;
   p.s='A';num++;np+=+(p.r==='P')
  }
  if(t===w.me)fillMine(w);else fillAI(w,t,lim);
  for(const p of a)if(p.s==='R'&&canDown(w,p)){if(t!==w.me){if(p.years<=1){p.s='W';p.due=2}}else note(w,p.name+' 無法直接下放，請在推進前決定去留')}
 }
 note(w,'新球季開始。教練團已排出建議登錄名單，請確認薪資與名額。')
}
function spaceOptions(w,p,op){
 const c=info(w),up=op==='up'||op==='restore',season=w.phase==='season';
 const need40=(p.s==='M'||op==='restore'&&p.ilType===60)&&c.n40>=40;
 const needPitch=up&&p.r==='P'&&c.pitch>=c.pitchLimit;
 const needActive=up&&(c.n>=c.limit||needPitch);
 if(!need40&&!needActive)return null;
 const options=[];
 for(const q of club(w).filter(q=>['A','R'].includes(q.s)&&q!==p).sort((a,b)=>a.grade-b.grade)){
  if(needActive&&!live(q)||needPitch&&q.r!=='P')continue;
  if(!season){
   if(canRelease(q))options.push({q,op:'nontender'});
   continue
  }
  if(!need40&&!canDown(w,q))options.push({q,op:'down'});
  options.push({q,op:'dfa'},{q,op:'direct'})
 }
 return {need40,needPitch,needActive,options}
}
function canRelease(p){return forty(p)&&p.years===1&&!p.ext&&!p.r5&&p.arb==null}
function activeTradeRecord(w,p){
 if(!p||p.t!==w.me)return null;
 const trades=w.exchange?.trades||[];
 for(let i=trades.length-1;i>=0;i--){
  const x=trades[i];
  if(x.a===w.me){const r=x.left.find(item=>item.id===p.id&&item.end==null);if(r)return {x,r,from:x.b}}
  if(x.b===w.me){const r=x.right.find(item=>item.id===p.id&&item.end==null);if(r)return {x,r,from:x.a}}
 }
 return null
}
function doAction(w,d,x){
 const p=by(w,x.id),t=w.me,c=info(w),r=rules(w.year,w.day);
 let msg='',mine=p?.t===t;
 if(['restore','withdraw','down','up','protect','direct','dfa','waive','nontender','arb'].includes(x.op))check(mine,'無此球員權利');
 check(!w.dismissed||x.op==='job','已解除 GM 職務，請先接受新球團聘書');
 if(w.phase==='postseason'&&w.season.post.live&&x.op!=='playoffs')throw Error('請先完成當場比賽');
 if(w.phase==='postseason')check(['rosterPO','arms','playoffs','offseason','develop','personal','tradePick','extend','hof','hofEdit','hofRemove'].includes(x.op),'季後賽期間名單已凍結，請在季後賽頁面推進。');
 if(x.out){
  check(mine&&['up','protect','restore'].includes(x.op),'無效的升遷操作');
  const options=spaceOptions(w,p,x.op)?.options;
  check(options?.some(o=>o.q.id===x.out.id&&o.op===x.out.op),'該球員無法騰出需要的名額');
  doAction(w,d,{op:x.out.op,id:x.out.id,consent:x.consent});
  return doAction(w,d,{op:x.op,id:x.id})
 }
 if(w.expansion?.round>0&&w.expansion.round<3)check(['expand','next','hof','job'].includes(x.op),'請先完成三輪擴編選秀');
 switch(x.op){
 case 'rosterPO':Season.registerPO(w,x,Season.nextGames(w.season.post).find(g=>g.pair.includes(t)));note(w,'本輪名單已更新');return;
 case 'fieldPlan':Season.savePositions(w,x.positions);note(w,x.positions?'基本先發陣容已更新':'已清除基本先發指定');return;
 case 'fieldCurrent':Season.saveCurrent(w,x);note(w,x.mode==='restore'?'已恢復基本先發陣容':x.mode==='coach'?'當前陣容由教練全權安排':'當前出賽陣容已更新');return;
 case 'arms':Season.savePlan(w,x.plan);note(w,'投手調度已更新');return;
 case 'expand':Season.expand(w,x.ids,M.stamp);note(w,'擴編選秀第 '+w.expansion.round+' 輪完成');return;
 case 'amateur':A.run(w,d,x.action,{make,check,note,min,D,M});return;
 case 'hof':case 'hofEdit':case 'hofRemove':H.apply(w,x);return;
 case 'listing':case 'decline':return E.action(w,p,x);
 case 'bid':case 'round':case 'retract':case 'extend':case 'option':case 'qo':return N.request(w,p,x);
 case 'job':E.init(w).bids=[];M.join(w,x.team);H.history(w);return;
 case 'staff':M.hire(w,x.role,x.candidate);return;
 case 'alloc':M.allocate(w,x.alloc);return;
 case 'personal':{
  check(ownRecruit(w,p)&&p.entry.manual==null,'只能補標舊檔中未記錄選擇方式的球員');
  p.entry.confirmed=!p.entry.confirmed;
  note(w,p.name+(p.entry.confirmed?' · 已補標為親選球員':' · 已移除補標'));return
 }
 case 'tradePick':{
  check(mine,'只能調整本隊在籍球員的親選交易標記');
  const rec=activeTradeRecord(w,p);
  if(personalTrade(w,p)){
   delete p.tradedPick;
   if(rec)delete rec.r.picked;
   note(w,p.name+' · 已移除親選交易標記');return
  }
  check(rec&&!personalRecruit(w,p),'只能補標經由交易換入的球員');
  p.tradedPick={team:t,year:rec.x.year,day:0,from:rec.from};
  rec.r.picked=true;
  note(w,p.name+' · 已補標為親選交易');return
 }
 case 'develop':{
  check(mine&&['A','R','M','I'].includes(p.s),'只能指定本隊在籍球員');
  if(p.focusTeam===t)delete p.focusTeam;else p.focusTeam=t;
  note(w,p.name+(p.focusTeam?' · 列為重點培養':' · 取消重點培養'));return
 }
 case 'playoffs':{
  Season.playPostseason(w,{...d,priority},D,x);
  const p=w.season.post;
  if(p.winner){
   const r=w.season.series;
   msg=w.teams[r.winner].name+' 以 4–'+r.losses+' 奪下世界大賽冠軍，MVP '+r.name;
   M.mail(w,'世界大賽落幕',msg)
  }else msg='季後賽 · '+Season.roundNames[p.rounds.at(-1).key]+'，累計完成 '+p.results.length+' 場';
  break
 }
 case 'offseason':
  check(w.phase==='postseason'&&w.season.post?.winner&&w.season.series?.winner===w.season.post.winner,'世界大賽尚未結束');
  winter(w,d);return;
 case 'clock':{N.decide(w,true);const n=advance(w,x.days,d);msg='推進 '+n+' 天';if(n<x.days&&w.log[0]?.[1].startsWith('日曆暫停'))msg+=' · '+w.log[0][1];break}
 case 'next':newYear(w,d);return;
 case 'strategy':{
  check(['win','balance','build'].includes(x.policy),'方針無效');
  check([0,2,5].includes(x.cost)&&(x.cost===0||x.cost*r.min<=c.free+c.dev),'預算不足');
  check(w.phase==='season','請於球季期間調整');w.teams[t].policy=x.policy;w.teams[t].dev=x.cost*r.min;
  msg='更新經營方針與養成預算';break}
 case 'trim':{
  check(w.phase==='season','不在球季');const target=w.year===1995&&w.day<=20?25:r.limit;
  check(trim(w,t,target),'沒有足夠可下放球員，須先交易或 DFA');msg='完成縮編至 '+target+' 人';break}
 case 'fill':check(w.phase==='season','不在球季');fillMine(w,[],{pad40:true});msg='已依重點培養、親選球員、球探總評與 40 人預備順序補滿名單，並保留待撤回 DFA 與 60 天 IL 名額';break;
 case 'up':
  check(w.phase==='season'&&['M','R'].includes(p.s),'不符合登錄條件');
  check(ready(w,p),'尚須等待 '+(Math.max(p.recall||0,w.season.usage[p.id]?.until||0)-w.day)+' 天');
  check(c.n<r.limit&&(p.r!=='P'||c.pitch<r.pitch),'大聯盟名額已滿');
  if(p.s==='M'){check(c.n40<40&&c.free>=Math.max(0,r.min-p.pay),'缺少名額或薪資');select(p,w)}
  p.s='A';msg='升上大聯盟';break;
 case 'down':check(w.phase==='season'&&live(p),'沒有登錄');send(w,p);msg='下放至小聯盟';break;
 case 'protect':
  check(w.phase==='winter'||!canDown(w,p),'此球員需直接升上大聯盟');check(p.s==='M'&&c.n40<40,'缺少 40 人空位或已受保護');
  check(c.free>=Math.max(0,r.min-p.pay),'預算不足');select(p,w);msg='加入 40 人名單';break;
 case 'restore':restore(w,p);msg='移出傷兵名單';break;
 case 'withdraw':
  check(p.s==='D'&&(p.ilType===60||c.n40<40),'撤回 DFA 需要 40 人空位');
  if(p.ilType){p.s='I';p.due=null;msg='撤回 DFA，回到原傷兵名單';break}
  check(c.n<r.limit&&(p.r!=='P'||c.pitch<r.pitch),'需一軍空位才能撤回');
  p.s='A';p.due=null;msg='撤回 DFA';break;
 case 'direct':
  check(w.phase==='season'&&onRoster(p),'限球季中的一軍、40 人預備或傷兵球員');
  waive(w,p,x.consent===true);msg='進入兩日讓渡期';break;
 case 'waivePending':{
  const pending=club(w).filter(q=>q.s==='D');
  check(pending.length,'沒有待處理的 DFA 球員');
  for(const q of pending)waive(w,q,x.consent===true);
  msg='一併啟動兩日讓渡 · '+pending.map(q=>q.name).join('、');break}
 case 'dfa':check(w.phase==='season'&&onRoster(p),'限球季中的一軍、40 人預備或傷兵球員');check(x.consent===true,'DFA 須經本人確認');p.s='D';p.due=w.day+r.dfa;msg='DFA，期限 '+date(w.year,p.due);break;
 case 'waive':check(p.s==='D','尚未 DFA');waive(w,p,x.consent===true);msg='進入兩日讓渡期';break;
 case 'claim':claim(w,p,t);msg='申領成功，承接合約';break;
 case 'sign':{
  if(p.t==='FA'&&w.phase==='winter')return N.request(w,p,{...x,op:'bid'});
  canSign(w,p,x.years,x.pay);
  if(p.t==='FA'){
   p.t=t;p.s='R';p.recall=0;
   if(w.phase==='season'&&(p.sv>=860||!p.opts)){
    check(c.n<c.limit&&(p.r!=='P'||c.pitch<c.pitchLimit),'此球員需要大聯盟空位');p.s='A'
   }
   if(w.phase==='season'){p.pay=x.pay;p.years=x.years}
   else {p.pay=0;p.years=1;p.ext={pay:x.pay,years:x.years}}
  }else p.ext={pay:x.pay,years:x.years};
  msg='簽下 '+x.years+' 年，年薪 $'+x.pay.toLocaleString('en-US');break}
 case 'arb':p.arb=arbitration(w,p,x.pay);msg='仲裁結果 $'+p.arb.toLocaleString('en-US');break;
 case 'nontender':check(w.phase==='winter'&&canRelease(p),'不符合不續約資格');p.t='FA';p.s='F';p.pay=0;p.years=0;p.arb=null;delete p.terms;msg='不提出合約，進入自由市場';break;
 case 'draft':r5(w,p,t);return;
 case 'trade':executeTrade(w,x);return;
 default:throw Error('未知操作')
 }
 note(w,(p?p.name+'　':'')+msg)
}
function validate(w){
 M.validate(w);
 if(w.phase==='postseason'){
  const p=w.season?.post;
  check(w.day===rules(w.year).len&&p?.year===w.year&&p.rounds?.length&&Array.isArray(p.results)&&
   (p.winner?w.season.series?.winner===p.winner:p.usage&&Season.nextGames(p).length),'季後賽進度不完整')
 }
 check(w.recruit?.year===w.year&&w.recruit.order.length===Object.keys(w.season.byTeam).length&&new Set(w.recruit.order).size===w.recruit.order.length&&w.recruit.order.every(t=>w.teams[t]&&w.recruit.spent[t]>=0&&(w.year<2017||w.recruit.used[t]<=A.I.cap(w.recruit,t))),'招募資料不完整');
 check(w.v===6&&w.season?.year===w.year&&Array.isArray(w.season.results)&&w.archive&&Season.teams.every(t=>w.season.byTeam[t]?.stats)&&Object.keys(w.season.byTeam).every(t=>w.teams[t])&&w.teams[w.me]&&new Set(w.ps.map(p=>p.id)).size===w.ps.length,'存檔或 ID 錯誤');
 for(const p of w.ps){
  check((p.s==='F'?p.t==='FA':p.s==='X'?p.t==='RET':!!w.teams[p.t])&&status[p.s],'歸屬不一致');
  check(Number.isFinite(p.pay)&&p.pay>=0&&p.opts>=0&&p.sv>=0&&Number.isFinite(p.grade),'球員狀態異常');
  if(p.r5)check(w.phase==='winter'||w.day===0||['A','I','D','W'].includes(p.s),'Rule 5 限制違反')
 }
 const byTeam=clubs(w);
 for(const t in w.teams)check(info(w,t,byTeam.get(t)).n40<=40,'40 人名單超限')
 return true
}
function copyWorld(world){
 const {archive,ps,...rest}=world;
 const livePs=[],retiredPs=[];
 if(Array.isArray(ps))for(const p of ps)(p.s==='X'&&p.t==='RET'?retiredPs:livePs).push(p);
 const payload=Array.isArray(ps)?{...rest,ps:livePs}:rest;
 const copied=typeof structuredClone==='function'?structuredClone(payload):JSON.parse(JSON.stringify(payload));
 if(retiredPs.length)copied.ps.push(...retiredPs);
 if(archive)copied.archive={...archive};
 return copied
}
function commit(w,d,x,opts){
 const next=opts?.inPlace?w:copyWorld(w);E.init(next);doAction(next,d,x);E.prune(next);E.track(next);
 for(const p of next.ps)if(p.focusTeam&&(p.focusTeam!==next.me||p.t!==next.me||!['A','R','M','I'].includes(p.s)))delete p.focusTeam;
 Season.syncFields(next);H.init(next);validate(next);return next
}
// Newly decoded save data is already detached from the active world.
function migrate(raw,detached=false,model){
 const w=detached?raw:copyWorld(raw);
 if(w.v===4)M.init(w,true);
 if(w.teams?.[w.me]?.arms)Season.migrateArms(w);
 if(w.v===5){
  Season.init(w);
  M.mail(w,'已啟用逐場戰績','保留原有名單與合約。舊檔缺少逐場比分，戰績及個人數據從讀檔日開始累計。')
 }
 if(!w.recruit)A.init(w,min);else if(!w.recruit.base)A.I.init(w,w.recruit,true);
 if(w.phase==='season'&&!w.ilRules){
  w.ilRules=true;
  for(const p of w.ps)if(p.s==='A'){
   const u=w.season.usage[p.id],n=w.season.injuries[p.id];
   if(u?.until>w.day&&!u.ilType&&n>=(p.r==='P'?15:10))u.ilType=u.until-w.day>=60?60:p.r==='P'?15:10
  }
  health(w)
 }
 internationalFA(w,model);
 // The 1995 affiliate record incorrectly listed Jorge Posada as DH.
 const posada=by(w,POSADA_ID);
 if(posada){
  posada.pos='C';
  for(const unit of posada.career.units)if(unit.r==='B')unit.pos='C'
 }
 const dual=by(w,660271);
 if(dual){
  D.twoWay(dual.career);
  dual.pos='SP/DH';dual.r='P'
 }
 E.init(w);E.prune(w);Season.syncFields(w);H.init(w);H.history(w);validate(w);return w
}
return {M,E,N,contract,pendingFA,personal,personalRecruit,personalTrade,activeTradeRecord,ownRecruit,retention,health,migrate,start,rules,info,club,by,decision,nextPay,future,service,live,forty,onRoster,canExtend,eligible,rule5Years,boardRows,priority,farmLevel,spaceOptions,market,ask,canDown,value,tradeGrade,deal,validate,commit,date,status,codes,arbitration,min,archiveYear:H.archiveYear,clearArchiveCache:H.clearArchiveCache,clubs}
})();
if(typeof module==='object')module.exports=Office;
