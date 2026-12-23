'use strict';
// No future season data. Combine traded players' stints before scoring a season.
const DynastyMarket=(()=>{
 function recent(w,H){
  const book=new Map();
  for(let i=0;i<3;i++){
   const raw=i?w.archive?.[w.year-i]:w.season;
   if(!raw)continue;
   const s=i&&H.archiveYear?H.archiveYear(w,w.year-i):typeof raw==='string'?JSON.parse(raw):raw,war=H.warFor(s);
   for(const [team,r] of Object.entries(s.byTeam))for(const [id,stats] of Object.entries(r.stats)){
    const key=Number(id),row=book.get(key)||{war:[0,0,0],honor:false};
    const value=war(id,stats,team).total;
    if(Number.isFinite(value))row.war[i]+=value;
    if(s.honors?.[team]?.[id]?.some(k=>['star','cy','mvp'].includes(k)))row.honor=true;
    book.set(key,row)
   }
  }
  for(const row of book.values()){
   const [a,b,c]=row.war;
   row.form=.55*a+.3*b+.15*c;
   row.star=a>=3||row.form>=2||Math.max(b,c)>=3||row.honor
  }
  return book
 }
 function run(w,book,api){
  const {club,clubs,forty,future,nextPay,ask,min,canRelease,report,rules}=api;
  const floor=min(w.year+1),lim=rules(w.year+1),signed=new Set();
  const comeback=p=>p.career.away>=1&&(p.career.prior||p.sv>=516)&&p.grade>=54;
  const form=p=>book.get(p.id),star=p=>form(p)?.star||p.grade>=60;
  const score=p=>p.grade+Math.min(16,Math.max(-4,(form(p)?.form||0)*3))+(star(p)?6:0);
  const byTeam=clubs?clubs(w):null;
  const teams=Object.keys(w.teams).filter(t=>t!==w.me).map(t=>{
   const roster=byTeam?byTeam.get(t)||[]:club(w,t);
   const a=roster.filter(forty),team=w.teams[t];
   const costs=Array.from({length:7},(_,i)=>i===0?future(w,t,roster).free:
    futureBudget(team,w.year+1,i,min)-team.dead[i+1]-a.reduce((sum,p)=>sum+(p.ext?p.ext.years>i?p.ext.pay:0:p.years>i+1?p.pay:0),0));
   return {t,a,costs,team,count:0,minor:0}
  });
  const pool=w.ps.filter(p=>p.s==='F'&&p.t==='FA'&&(star(p)||p.grade>=44||form(p)?.form>=.5))
   .sort((a,b)=>score(b)-score(a)||a.id-b.id);
  // Opening bids, shorter offers, then one-year prove-it contracts.
  for(const discount of [1,.76,.48,0])for(const p of pool){
   if(p.s!=='F'||(!discount&&!comeback(p)))continue;
   const strong=star(p)||comeback(p),last=form(p)?.war[0]||0;
   const term=comeback(p)?1:strong?(last>=5||p.grade>=65?7:5):p.grade>=53?3:1;
   let best;
   for(const state of teams){
    const {a,t,team,costs,count}=state;
    if(!strong&&(a.length>=38||count>=(team.policy==='build'?3:team.policy==='win'?9:6)))continue;
    const locked=a.filter(q=>q.r5||q.sv>=860||!q.opts||signed.has(q.id));
    if(locked.length>=lim.limit||p.r==='P'&&locked.filter(q=>q.r==='P').length>=lim.pitch)continue;
    const years=Math.max(1,Math.min(term,37-p.age,discount===1?7:discount>.5?3:1));
    const pay=Math.max(floor,Math.round(ask(p,w,years,true)*discount/1000)*1000);
    if(costs.slice(1,years).some(room=>room<pay))continue;
    let cut=null;
    if(a.length>=40||costs[0]<pay){
     if(!strong)continue;
     // Non-tender only an inferior, expiring player. Never erase guarantees.
     cut=a.filter(q=>canRelease(q)&&!star(q)&&!signed.has(q.id)&&q.pos!=='C'&&score(q)+5<score(p)&&costs[0]+nextPay(q,w)>=pay)
      .sort((x,y)=>score(x)-score(y))[0];
     if(!cut)continue
    }
    const depth=a.filter(q=>q.pos===p.pos).length;
    const qoCost=p.qo===w.year&&p.former&&p.former!==t&&(w.year>=2012||p.faType==='A')?(w.year<2012?4:3.5):0;
    const bid=report(w,p,t).overall+Math.min(5,costs[0]/floor/10)-depth*.45-qoCost+
     (team.policy==='win'?2:team.policy==='build'?(27-p.age)*.45:0)-count;
    if(!best||bid>best.bid)best={state,cut,years,pay,bid}
   }
   if(!best)continue;
   const {state,cut,years,pay}=best;
   if(cut){
    state.costs[0]+=nextPay(cut,w);state.a.splice(state.a.indexOf(cut),1);
    Object.assign(cut,{t:'FA',s:'F',years:0,pay:0,arb:null})
   }
   Object.assign(p,{t:state.t,s:'R',years:1,pay:0,ext:{pay,years},arb:null,recall:0});
   for(let i=0;i<years;i++)state.costs[i]-=pay;
   state.a.push(p);state.count++;signed.add(p.id)
  }
  // One-season AAA opportunities. Remain outside the 40 until selected.
  for(const p of pool){
   if(p.s!=='F'||(!p.career.prior&&!p.sv)||p.age>=41)continue;
   const state=teams.filter(x=>x.minor<2&&x.costs[0]>=floor).sort((a,b)=>a.minor-b.minor||b.costs[0]-a.costs[0])[0];
   if(!state)break;
   Object.assign(p,{s:'M',t:state.t,level:6,years:0,pay:0,arb:null,ext:null,minorDeal:w.year+1});
   state.minor++
  }
  return signed
 }
 function futureBudget(team,y,i,min){
  const factor=Math.max(1.025,Math.min(1.14,min(y)/min(y-1)));
  return Math.round(team.budget*team.board.factor*factor/10000)*10000*min(y+i)/min(y)
 }
 return {recent,run}
})();
if(typeof module==='object')module.exports=DynastyMarket;
