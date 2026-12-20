const Growth=typeof require==='function'?require('./development'):Development;
const Dynasty=(()=>{
'use strict';
const levels=['無出賽','Rk','A−','A','A+','AA','AAA','MLB'];
const dim={B:['接觸','選球','長打','非全壘打安打','跑壘積極度','盜壘技巧','守備穩定','傳球'],P:['奪三振','控球','壓制全壘打','壓制安打','耐力','恢復','守備穩定','牽制']};
const unit={B:[-.0048,.00235,.00132,.0025],P:[.0046,-.0019,-.00083,-.00175]};
const weight={B:[.19,.14,.24,.19,.055,.035,.10,.05],P:[.35,.27,.18,.10,.04,.04,.01,.01]};
const config={coach:0,facility:0,load:1,scout:0,focus:-1,rehab:0};
const C=(x,l=20,h=80)=>Math.min(h,Math.max(l,x)),R=Math.round;
function rng(x){return ()=>{x=(x+0x6D2B79F5)|0;let t=Math.imul(x^(x>>>15),1|x);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296}}
const Z=f=>Math.sqrt(-2*Math.log(1-f()))*Math.cos(6.28318530718*f());
const pick=(a,f)=>{let v=f()*a.reduce((s,x)=>s+x,0);for(let j=0;j<a.length;j++)if((v-=a[j])<0)return j;return a.length-1};
const rating=(v,r)=>v.reduce((s,x,i)=>s+x*weight[r][i],0);
function center(p){
 const a=[p.ml_k,p.ml_bb,p.ml_hr,p.ml_safe].map((x,i)=>C(50+x/unit[p.role][i]));
 if(p.role==='B')a.push(C(50+95*p.run),C(50+75*p.steal));else a.push(C(38+26*p.starts),50);
 a.push(C(50+p.def*950),50);return a
}
function create(p,m,seed=1){
 const key=(Math.imul(seed,2654435761)^Math.imul(p.pid,1597334677)^m.y)|0,f=rng(key);
 const build=q=>{
  const mu=center(q),shared=Z(f),v=mu.map((x,i)=>C(x+(.3*shared+.95*Z(f))*(i<4?2+5/Math.sqrt(1+q.vol/110):i===6&&q.ch3?3:5)));
  return {r:q.role,pos:q.pos,v,mu,initial:rating(mu,q.role),ceiling:v.map(x=>C(x+Math.max(0,27-p.age)*1.3+Math.max(1,6+Z(f)*5),x,80)),strength:q.quality,split:C(2+Z(f)*2,-5,10),vol:q.vol,field:q.ch3,runN:q.run_n}
 };
 const result={pid:p.pid,cut:m.y,seed,key,base:p.level,horizons:[p.D1,p.D3,p.D5],debutY:null,year:m.y,age:p.age,l:p.level,last:p.level,prior:!!p.vet,retired:false,away:0,il:0,fragility:Math.exp(.34*Z(f)),maturity:C(24.8+Z(f)*2.15,20,31),learn:C(1+.35*Z(f),.3,1.9),units:[build(p),...(p.alt?[build(p.alt)]:[])],first:p.D1==null?null:[p.D1,p.up_minor,p.same,p.down,p.none],history:[]};
 Growth.initialize(result,p);
 for(const u of result.units)u.initial=rating(u.v,u.r);
 return result
}
// Complete the missing skill set without rerolling the existing career or its history.
function twoWay(s){
 if(s.pid!==660271)return;
 const units=['P','B'].map(role=>{
  const old=s.units.find(u=>u.r===role);
  if(old)return old;
  const level=s.l||s.base||1;
  const extra=create({pid:s.pid,role,pos:role==='P'?'P':'DH',age:s.age,level,starts:1,
   vol:0,run_n:0,run:0,steal:0,def:0,ch3:0,quality:0,ml_k:0,ml_bb:0,ml_hr:0,ml_safe:0},
   {y:s.cut},s.seed).units[0];
  // Apply the ordinary historical development curve through the current age, never future seasons.
  for(let age=22;age<=s.age;age++)Growth.grow({pid:s.pid,age:age-1},extra,extra.v.slice(),[],false);
  extra.initial=rating(extra.v,role);
  return extra
 });
 units[0].mu[4]=Math.max(49,units[0].mu[4]);
 s.units=units
}
function scout(s,quality=0){
 const f=rng(s.key^Math.imul(s.year,2133451)^631);
 return s.units.map(u=>{
  const grades=[],bands=[];
  u.v.forEach((x,i)=>{
   const n=i===6?u.field:i===7||i===5&&u.r==='P'?0:i>=4&&u.r==='B'?u.runN:u.vol;
   const q=C(quality,0,2),scale=q<=1?1-.28*q:.72-.26*(q-1);
   const sigma=(1.55+4/Math.sqrt(1+n/90))*scale;
   const g=C(R(x+Z(f)*sigma));grades.push(g);bands.push([C(R(g-1.28*sigma)),C(R(g+1.28*sigma))])
  });
  return {role:u.r,pos:u.pos,grades,bands,overall:R(rating(grades,u.r))}
 })
}
function chances(s,m){
 const u=s.units[0],l=s.last,b=[19,22,25,28,31,34,37].filter(n=>s.age>n).length;
 const q=u.strength+(rating(u.v,u.r)-u.initial)*.0024;
 let key=[u.r,l,+s.prior,b,q>.012?2:q<-.012?0:1].join('.');
 while(!m.move[key]&&key.includes('.'))key=key.slice(0,key.lastIndexOf('.'));
 let a=(m.move[key]||m.move[l]).slice();
 const first=s.first&&s.year===s.cut;
 if(first&&s.first[1]!=null){
  const [deb,up,same,down,none]=s.first;
  const su=a.slice(l+1,7).reduce((s,x)=>s+x,0),sd=a.slice(1,l).reduce((s,x)=>s+x,0);
  for(let j=1;j<=6;j++)a[j]=j===l?same:j>l?up*(su?a[j]/su:+(j===l+1)):down*(sd?a[j]/sd:+(j===l-1));
  a[0]=none;a[7]=deb
 }else if(first){
  const p=s.first[0],rest=a.slice(0,7).reduce((s,x)=>s+x,0);
  a=a.map((x,i)=>i===7?p:rest?x*(1-p)/rest:i===l?1-p:0)
 }else{
  const merit=C((rating(u.v,u.r)-[0,34,36,38,40,42,44,48][l])*.063,-1,1.1);
  a=a.map((x,i)=>x*Math.exp((i===0?-1:i===7?1:i>l?.6:i<l?-.25:0)*merit));
  if(s.away){a[0]=a.slice(1).reduce((s,x)=>s+x,0)*(s.prior?1.55:3.5);a[7]*=.36}
 }
 // Conditional two-year hazards. Only the next season is sampled.
 const t=s.year-s.cut;
 if(!s.prior&&t>0&&t<=4&&s.horizons[0]!=null){
  const [d1,d3,d5]=s.horizons,lo=t<=2?d1:d3,hi=t<=2?d3:d5;
  if(hi!=null){
   const base=1-Math.sqrt(C((1-hi)/Math.max(.000001,1-lo),0,1));
   const quality=(rating(u.v,u.r)-u.initial)*.04;
   const progress=.17*(l-Math.min(6,s.base+.58*t));
   const odds=Math.exp(C(progress+quality,-1,1))*(s.away?.14:1)*1.27;
   const target=C(base*odds/(1-base+base*odds),0,.995);
   const rest=a.slice(0,7).reduce((v,x)=>v+x,0);
   a=a.map((x,i)=>i===7?target:rest?x*(1-target)/rest:0);
  }
 }
 if(!s.prior&&t>4)a[7]*=.55;
 if(s.debutY&&s.year-s.debutY<=2)a[7]*=.40;
 if(s.year===2019)a=[a.slice(0,7).reduce((v,x)=>v+x,0),0,0,0,0,0,0,a[7]];
 const sum=a.reduce((v,x)=>v+x,0);
 return a.map(x=>x/sum)
}
function rates(u,m,l,split=0,year=1995,center){
 const [k,bb,hr,h]=Growth.env(year),pitch=u.r==='P',base=center?.[u.r]||[50,50,50,50];
 // Work in conditional contact rates before combining odds in draft/model.js.
 // In particular, a strikeout is never another opportunity for an in-play hit.
 const ref=l===7?0:50-[0,29,31,34,37,40,44][l];
 const diff=i=>u.v[i]-base[i]+ref;
 const so=C(k+(l===7?.005:0)+(diff(0)+split*u.split)*(pitch?.0049:-.0038),.045,.46);
 const walk=C(bb-(l===7?.0007:0)+diff(1)*(pitch?-.0021:.00245),.023,.2);
 const contact=1-so-walk-.009,neutral=1-k-bb-.009;
 const homers=contact*C(hr/neutral*(l===7?.967:1)*Math.exp(diff(2)*(pitch?-.029:.035)),.003,.16);
 const babip=C(h/(neutral-hr)-(l===7?.007:0)+diff(3)*(pitch?-.00145:.00215)+(pitch?0:diff(0)*.00065),.205,.395);
 return [so,walk,homers,(contact-homers)*babip]
}
function play(u,m,l,n,f){
 let k=0,bb=0,hr=0,safe=0,sb=0,cs=0;
 const x=rates(u,m,l,.28),y=rates(u,m,l,-.72);
 for(let i=0;i<n;i++){
  const a=f()<.72?x:y;let r=f();
  if((r-=a[0])<0)k++;else if((r-=a[1])<0)bb++;else if((r-=a[2])<0)hr++;else if(r<a[3])safe++;
 }
 if(u.r==='B')for(let i=0;i<R((safe+bb)*.75);i++)if(f()<C(.09*Math.exp((u.v[4]-50)*.077),.002,.7)){
  if(f()<C(.73+(u.v[5]-50)*.009,.39,.97))sb++;else cs++
 }
 // Simulated fielding chances are independent of the historical fielding sample.
 let ch=0,errors=0,assists=0;
 const pos=u.pos,fieldRate=({C:1.85,'1B':1.92,'2B':1.03,SS:1.05,'3B':.7,LF:.48,CF:.61,RF:.5,OF:.52,P:.075})[pos]||0;
 ch=R(n*fieldRate);
 for(let j=0;j<ch;j++){
  if(f()<C((pos==='1B'||pos==='C'?.006:.018)*Math.exp((50-u.v[6])*.044),.001,.12))errors++;
  else if(f()<C(.016*Math.exp((u.v[7]-50)*.037),0,.10))assists++
 }
 return {role:u.r,n,k,bb,hr,h:hr+safe,sb,cs,ch,errors,armPlays:assists}
}
function advance(s,m,options={}){
 if(s.cut!==m.y)throw Error('Model cutoff mismatch');
 if(s.retired)return null;
 const c={...config,...options},load=C(c.load,.55,1.2),coach=C(c.coach,-1,1),fac=C(c.facility,-1,1),rehab=C(c.rehab,0,1);
 const key=s.key^Math.imul(s.year+1,12820163),health=rng(key^42117),event=rng(key^831217),old=s.last,age=s.age;
 let l=options.gmLevel ?? pick(chances(s,m),rng(key^99231));
 if(s.il>=182&&!c.mlb)l=0;
 const pause=s.year===2019&&l===0,yr=s.year+1,injury=[],multi=s.units.length===2;
 const scale=yr===1995?144/162:yr===2020?60/162:1;
 let carry=c.mlb?c.missed:s.il,days=0,major=carry>=65;
 const pitcher=s.units.find(u=>u.r==='P');
 const recovery=pitcher?C(1-(pitcher.v[5]-50)*.012,.65,1.35):1;
 const risk=(multi||s.units[0].r==='P'?.012:.008)*s.fragility*(1+Math.max(0,age-29)*.039)*load**2*(1-.18*rehab)*(multi?1.24:1);
 const months=Array(6).fill(0),capacity=Array(6).fill(0);
 for(let w=0;w<26;w++){
  const mo=Math.floor(w*6/26);capacity[mo]+=7;
  const ticket=health(),sev=health(),len=health();
  if(!c.mlb&&l&&carry===0&&ticket<risk*scale){
   carry=R((sev<.68?4+len*12:sev<.91?17+len*44:70+len*320)*(1-.14*rehab)*recovery);
   if(carry>=65)major=true;injury.push([w+1,carry])
  }
  const miss=Math.min(7,carry);carry-=miss;days+=miss;months[mo]+=7-miss
 }
 s.il=Math.max(0,carry-183);
 if(days===182&&!c.mlb)l=0;
 const e=event(),change=e<.032?1:e>.963?-1:0,lines=[],tags=[];
 if(change&&l&&s.pid>=100000000)tags.push(change>0?'突破':'低潮');
 if(injury.length)tags.push(major?'重傷':'傷停');
 if(l===7&&!s.prior)tags.push('初登場');
 else if(l>old)tags.push('升級');else if(l&&l<old)tags.push('降級');
 if(!l)tags.push(pause?'停賽期':days?'復健':'待機');
 s.units.forEach((u,id)=>{
  const f=rng(key^(id?1887:342)),games=rng(key^(id?91323:25112)),r=u.r;
  const v=u.v,grade=rating(v,r),pitch=r==='P',newcomer=l===7&&!s.prior;
  const target=[0,32,34,36,38,41,44,49][l],fit=Math.exp(-((grade-target)**2)/260);
  const vol=pitch?(v[4]>51?780:280):660;
  const usage=C((l===7?.65:.84)+.022*(grade-target)+.16*Z(f),.09,1);
  const part=newcomer?.02+.88*f()**2.4:s.debutY&&yr-s.debutY<=2?.55:s.debutY&&yr-s.debutY===3?.8:1,opportunity=Math.min(1,load*usage)*part*(multi&&pitch?.74:1);
  const planned=l?vol*opportunity*scale*(options.gmShare??1)*(l===1||l===2?.55:1):0;
  const actual=c.byRole?.[r];
  const n=actual?actual.n:c.mlb?c.mlb.n:l?Math.max(1,R(planned*(1-days/182))):0;
  const practice=Math.sqrt(actual||c.mlb?Math.min(1,n/vol):opportunity)*(.48+.52*fit);
  const band=[23,26,29,32,35].filter(x=>age>x).length,delta=m[r].age[band];
  const avg=v.map(()=>0);
  for(let j=0;j<6;j++){
   const effort=(l?practice:pause?.43:.17)*(months[j]/capacity[j]);
   const share=Z(f),common=Z(f);
   for(let i=0;i<v.length;i++){
    const trend=i<4?C(delta[i+1]/unit[r][i],-1.5,1.5)*.58:0;
    const speed=!pitch&&i===4,late=age-(speed?24:pitch&&i===1?30:28);
    const decline=Math.max(0,late)*(.13+(speed?.1:0))+(age>35?.65:0);
    const room=C((u.ceiling[i]-v[i])/11,0,1.4);
    const learn=C((s.maturity+3-age)/6,0,1)*1.72*s.learn*room;
    const care=(.48*coach+.34*fac+(c.focus===i?.86:c.focus>=0?-.125:0))*C((34-age)/10,.15,1);
    const penalty=major?(pitch&&(i===0||i===4)||speed?3.1:1.15):0;
    const shock=(.48*share+(i<4?.35*common:0)+.75*Z(f))*(age<=23?1.24:.91);
    v[i]=C(v[i]+(trend-decline+(learn+care)*effort+(l?change*3.6:0)-penalty)/6+shock);
    avg[i]+=v[i]/6
   }
  }
  Growth.grow(s,u,avg,tags,major);
  const line=actual||c.mlb||c.minor||play({...u,v:avg},m,l,n,games);
  u.vol=.65*u.vol+n;u.field=.7*u.field+line.ch;u.runN=.7*u.runN+n*.24;
  lines.push({...line,planned})
 });
 s.age++;s.year++;s.l=l;
 if(l===7&&!s.prior)s.debutY=yr;
 if(l){s.last=l;s.away=0;s.prior=s.prior||l===7}
 else if(!pause&&!days)s.away++;
 const value=rating(s.units[0].v,s.units[0].r);
 // Guaranteed years survive injury rehab. A missed season is not a retirement.
 const recent=c.recent,productive=recent?.star||value>=58;
 const established=s.prior||c.service>=516;
 const riskAge=s.age-(l===7?37:established?34:32);
 let chance=C(.075*riskAge+.012*Math.max(0,45-value)+.05*major-.035*(recent?.form||0),0,.95);
 if(riskAge<0)chance=0;
 if(s.away>=2){
  const wait=established?3:2;
  const idle=.18*(s.away-wait+1)+.025*(s.age-29)+.015*(44-value);
  if(s.away>=wait)chance=Math.max(chance,C(idle,0,.96))
 }
 if(productive&&s.age<40)chance=s.age<36?0:chance*.05;
 if(s.away>=6)chance=Math.max(chance,C(.2*(s.away-5),0,1));
 s.retired=!c.guaranteed&&!pause&&!s.il&&(s.age>=49||event()<chance);
 if(s.retired)tags.push('退休');
 const row={year:yr,age:s.age,l,days,injury,lines,tags,report:scout(s,c.scout),retired:s.retired};
 s.history.push(row);return row
}
function run(p,m,seed,options={},years=36){
 const s=create(p,m,seed);for(let i=0;i<years&&!s.retired;i++)advance(s,m,options);return s.history
}
function batch(p,m,seed,options={},count=300,years=35){
 const stats=[],visits=[];let deb=0,used=0,last=0,retired=0,inj=0;
 for(let i=0;i<count;i++){
  const rows=run(p,m,seed+i,options,years),ml=rows.filter(x=>x.l===7),d=ml.filter(x=>x.year<=m.y+5);
  deb+=+(d.length>0);used+=+(d.reduce((a,x)=>a+x.lines[0].n,0)>=500);last+=ml.length;retired+=+rows.at(-1).retired;
  inj+=rows.reduce((a,x)=>a+x.days,0);
  rows.forEach((x,j)=>{(stats[j]??=[]).push(x.report[0].overall);visits[j]=(visits[j]||0)+(x.l===7)})
 }
 const curves=stats.map((a,j)=>{a.sort((x,y)=>x-y);return {year:m.y+j+1,active:a.length,mlb:visits[j]/count,grades:[.1,.5,.9].map(q=>a[Math.floor((a.length-1)*q)])}});
 return {count,curves,deb:deb/count,used:used/count,seasons:last/count,retired:retired/count,inj:inj/count}
}
return {twoWay,primaryRole:Growth.primaryRole,environment:Growth.env,levels,dim,config,center,create,advance,scout,run,batch,rates,chances};
})();
if(typeof module==='object')module.exports=Dynasty;
