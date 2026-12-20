// One daily matchup per affiliate squad. Incomplete affiliates use neutral replacements.
const Farm=(()=>{
 function day(w,D,m){
  if(w.year===2020)return;
  const played=new Set(),s=w.season;
  for(let i=s.results.length-1;i>=0&&s.results[i].day===w.day;i--){
   for(const id of s.results[i].played||[])played.add(id);
   delete s.results[i].played
  }
  if(w.day%7===6)return;
  const levels=Array.from({length:7},()=>new Map());
  let seed=(w.seed^Math.imul(w.year,1299709)^Math.imul(w.day+1,2654435761))>>>0;
  const f=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296};
  function shuffle(a){for(let i=a.length-1;i>0;i--){const j=Math.floor(f()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
  for(const p of w.ps){
   if((p.s!=='M'&&p.s!=='R')||played.has(p.id)||s.usage[p.id]?.until>w.day)continue;
   const l=Math.min(6,Math.max(1,p.level));
   if(l<3&&w.day<70)continue;
   const clubs=levels[l];
   if(!clubs.has(p.t))clubs.set(p.t,{B:[],P:[]});
   clubs.get(p.t)[p.r].push(p);
   if(p.pos==='SP/DH')clubs.get(p.t).B.push(p)
  }
  const bucket=s.farm??={};
  for(let l=1;l<=6;l++){
   const clubs=shuffle([...levels[l].values()]);
   if(!clubs.length)continue;
   const env=D.environment(w.year);
   function enter(p,starter=false,role='P'){
    if(!p)return {a:env,r:{},v:[50,50,50,50,50,50]};
    const u=p.career.units[role===p.r?0:1],rows=bucket[p.id]??={};
    const key=p.t+l+(role===p.r?'':role);
    const r=rows[key]??={t:p.t,l,G:0,n:0,k:0,bb:0,h:0,hr:0,d:0,tr:0,sb:0,cs:0,O:0,ER:0,R:0,GS:0};
    if(p.pos==='SP/DH')r.role=role;
    r.G++;r.GS+=+starter;r.rbi??=0;r.hbp??=0;r.roe??=0;
    if(role==='P')r.rest=w.day+(starter?5:2);
    return {a:D.rates(u,m,l,0,w.year),r,v:u.v}
   }
   for(const club of clubs){
    shuffle(club.B);shuffle(club.P);
    const priority=p=>p.focusTeam===w.me&&p.t===w.me||p.pos==='SP/DH';
    const rank=(p,role)=>priority(p)?1/(1+(bucket[p.id]?.[p.t+l+(role===p.r?'':role)]?.G||0)):0;
    club.B.sort((a,b)=>rank(a,'B')-rank(b,'B'));
    club.P.sort((a,b)=>rank(b,'P')-rank(a,'P'));
    club.P=club.P.filter(p=>!(bucket[p.id]?.[p.t+l]?.rest>w.day));
   }
   for(let i=0;i<clubs.length;i++){
    const home=clubs[i],away=clubs.length>1?clubs[(i+1)%clubs.length]:{B:[],P:[]};
    const count=Math.max(1,Math.round(home.B.length/11),Math.round(away.P.length/11));
    for(let g=0;g<count;g++){
     const hitters=Array.from({length:9},()=>enter(home.B.pop(),false,'B'));
     function pitcher(start){
      const j=away.P.findIndex(p=>(p.pos==='SP/DH'||p.career.units[0].mu[4]>=49)===start);
      return enter(j<0?undefined:away.P.splice(j,1)[0],start)
     }
     let arm=pitcher(true),slot=0;
     for(let inning=1;inning<=9;inning++){
      if(inning===6||inning===8||inning===9)arm=pitcher(false);
      const bases=[null,null,null],pr=arm.r;
      let outs=0,virtual=0;
      while(outs<3){
       const bat=hitters[slot++%9],br=bat.r;
       if(bases[0]&&!bases[1]&&f()<Math.min(.45,.06*Math.exp((bases[0].bat.v[4]-50)*.07))){
        const runner=bases[0];bases[0]=null;
        if(f()<.73+(runner.bat.v[5]-50)*.008){runner.bat.r.sb++;bases[1]=runner}
        else{runner.bat.r.cs++;outs++;virtual++;pr.O++;if(outs===3){slot--;break}}
       }
       br.n++;pr.n++;
       const event=k=>{br[k]++;pr[k]++};
       const score=(runner,rbi=true)=>{
        runner.bat.r.R++;pr.R++;if(!runner.error&&virtual<3)pr.ER++;if(rbi)br.rbi++
       };
       const rate=k=>Math.max(.001,bat.a[k]+arm.a[k]-env[k]);
       const runner={bat,error:false};
       let z=f(),advance=0;
       if((z-=rate(0))<0)event('k');
       else if((z-=rate(1)+.009)<0){
        event(z>-.009?'hbp':'bb');
        let forced=runner;
        for(let b=0;b<3&&forced;b++) [bases[b],forced]=[forced,bases[b]];
        if(forced)score(forced);
        continue
       }else if((z-=rate(2))<0){advance=4;event('hr')}
       else if((z-=rate(3))<0){const t=f();advance=t<.025?3:t<.24?2:1;if(advance>1)event(advance===2?'d':'tr')}
       else if(z<.012){runner.error=true;br.roe++;virtual++;advance=1}
       if(!advance){outs++;virtual++;pr.O++;continue}
       if(!runner.error)event('h');
       for(let b=2;b>=0;b--)if(bases[b]){
        const move=bases[b];bases[b]=null;
        let dest=b+advance;
        if(!runner.error&&dest<3&& !bases[dest+1]&&f()<.38)dest++;
        if(dest>=3)score(move,!runner.error);else bases[dest]=move
       }
       if(advance===4)score(runner);else bases[advance-1]=runner;
      }
     }
    }
   }
  }
 }
 function rates(r){
  const ab=r.n-r.bb-(r.hbp||0),obp=(r.h+r.bb+(r.hbp||0))/Math.max(1,r.n),slg=ab?(r.h+r.d+2*r.tr+3*r.hr)/ab:0;
  return {ab,avg:ab?r.h/ab:null,obp,slg,ops:obp+slg,era:r.O?27*r.ER/r.O:null}
 }
 function summary(s){
  const totals={};
  for(const a of Object.values(s.farm||{}))for(const r of Object.values(a)){
   const t=totals[r.l+(r.role||(r.O?'P':'B'))]??={};
   for(const k in r)if(k!=='t'&&k!=='role')t[k]=(t[k]||0)+r[k]
  }
  s.minorAvg=Object.fromEntries(Object.entries(totals).map(([key,r])=>[key,rates(r)]))
 }
 function merit(s,p){
  const rows=Object.values(s.farm?.[p.id]||{}).filter(r=>(r.role||p.r)===p.r).sort((a,b)=>b.n-a.n);
  const r=rows[0],lg=s.minorAvg?.[r?.l+p.r];
  if(!r||!lg)return null;
  const a=rates(r),arm=p.r==='P';
  const plus=arm?100*lg.era/Math.max(.25,a.era):100*(a.obp/lg.obp+a.slg/lg.slg-1);
  return {r,plus:Math.round(plus),score:Math.min(10,Math.max(-8,(plus-100)*.18))*Math.min(1,r.n/(arm?150:220))}
 }
 function promote(p,result,major){
  const minor=result?.r;
  p.form=result?.score||0;p.plus=result?.plus??null;
  if(minor&&!major&&minor.n>=65&&p.grade+p.form>=28+2.4*minor.l)p.level=Math.min(6,minor.l+(p.form>=6?2:1));
  p.recommend=!!(p.level>=5&&minor&&minor.n>=90&&p.grade+p.form>=48)
 }
 return {day,rates,summary,merit,promote}
})();
if(typeof module==='object')module.exports=Farm;
