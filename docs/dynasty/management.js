'use strict';
// All people and their preferences are fictional. Integer staffing credits cost 1% of the season minimum.
function management({D,R,cap,min,club,info,note,check,rules}){
 const roles={
  manager:['總教練','主力優先','輪休保護','新人機會'],
  hit:['打擊教練','接觸','選球','長打'],
  pitch:['投手教練','三振','控球','壓制長打'],
  scout:['球探總監','野手評估','投手評估','低階新秀'],
  farm:['農場主管','低階打底','高階銜接','適齡培養'],
  med:['醫療主管','投手照護','野手照護','老將復健']
 };
 const keys=Object.keys(roles),departments={field:'一軍教練',scout:'球探',farm:'農場',med:'醫療'};
 const first='Evan Lucas Marcus Theo Julio Kenji Miguel Hugo Avery Isaac Julian Robin Terry Alex Drew Andre Victor Quinn Mateo Felix Bruno Ray Daniel Jonah Elias Omar Nate Kai Max Henry Joel Leo Emil Sam Jasper Eric Luis Tony Reed Roman Adrian Elliott Andre Zack Caleb Nolan Alan Dylan Arthur Diego Sean Mason Riley Leon Andres Jonas Tom Henry Noah Jack Casey Ellis Ken Justin Jose Oscar Blake Paul Kim Reese Chris Willie Ryan Marco Ellis Nate Taylor Logan Bill Jon Eddie Jason Nick Juan Dale Frank Peter Felix Martin Gabriel Devon'.split(' ');
 const last='Mercer Ramos Yu Silva Tanaka Calder Vega Monroe Delgado Rojas Herrera Santos Bishop Ortega Grant Morris Foster Hill Sutton Cruz Parker Kim Gibson Liu Navarro Ward Carver Clarke Bennett Ito Lane Huang Black Turner Flores Jensen Walsh Morales Lane Blake Nash Romero Leon Costa Choi Wong Cooper Reed Morgan Cruz Lowe Diaz Cook Castillo Malone Kato Lee Duval Kim Garcia Moore Davis Lin Baker Patel Rocha Perez Ortiz Adams Yamada Harris Rivera Stone Park Long Xu Cabrera Wells Soto Bell Ng Coleman Hansen Ellis Torres Wu Kelly Hayes Bishop Ford Lewis Palmer Dunn Salas'.split(' ');
 function roll(...v){let x=2166136261;for(const c of v.join('/'))x=Math.imul(x^c.charCodeAt(0),16777619);x=Math.imul(x^x>>>16,0x7feb352d);x=Math.imul(x^x>>>15,0x846ca68b);return ((x^x>>>16)>>>0)/4294967296}
 function random(w,...x){return n=>Math.floor(roll(w.seed,...x,n)*100)}
 function person(w,key){
  const ni=Math.floor(roll(w.seed,key,'N')*first.length),li=Math.floor(roll(w.seed,key,'L')*last.length);
  const base=first[ni]+' '+last[li],names=w.staffNames??={};
  let name=base,i=0;
  while(names[name]&&names[name]!==key)name=first[ni]+' '+String.fromCharCode(65+i++)+'. '+last[li];
  names[name]=key;return name
 }
 function staff(w,key,k,boost=0){
  const h=random(w,key,k),skill=cap(39+Math.floor(.35*h(1))+boost,35,90),style=h(2)%3;
  return {id:key+'-'+k,name:person(w,key+'-'+k),k,skill,style,cost:R((22+(skill-35)*2.6+h(3)*.18)*(k==='manager'?1.42:1)),since:w.year}
 }
 function gmProfile(w,t,generation=0){
  const key=t+'-gm-'+generation,f=random(w,key);
  return {name:person(w,key),youth:20+f(1)%71,frugal:20+f(2)%71,caution:20+f(3)%71,need:20+f(4)%71,generation}
 }
 function stamp(w,t){
  const team=w.teams[t],h=random(w,t,'owner');
  const aim=team.budget>=37000000?'contend':team.budget<27000000?'develop':['contend','develop','cash'][h(1)%3];
  const owner={name:person(w,t+'-owner'),aim,patience:1+h(2)%3,spend:30+h(3)%61,rank:aim==='contend'?7+h(4)%5:aim==='develop'?18+h(4)%6:14+h(4)%6,youth:(aim==='develop'?18:aim==='cash'?12:9)+h(5)%5,limit:aim==='cash'?92:100};
  const staffList=Object.fromEntries(keys.map(k=>[k,staff(w,t+'-0',k)]));
  const grant=R(1250+owner.spend*2);
  team.board={owner,gm:gmProfile(w,t),team:staffList,grant,alloc:{field:100,scout:100,farm:100,med:100},severance:0,trust:65,warnings:0,record:[],factor:1,season:null};
  reset(team.board)
 }
 function reset(b){b.season={days:0,young:0,all:0,ledger:{},sample:0};b.severance=0}
 const unit=w=>min(w.year)/100;
 function budget(b){const pay=Object.values(b.team).reduce((a,v)=>a+(v?.cost||0),0),program=Object.values(b.alloc).reduce((a,v)=>a+v,0);return {pay,program,free:b.grant-pay-program-b.severance}}
 function replenish(w){
  w.market=Object.fromEntries(keys.map(k=>[k,Array.from({length:9},(_,i)=>staff(w,'free-'+w.year+'-'+i,k,(i%3)*5))]));
 }
 function board(w,t=w.me){return w.teams[t].board}
 function mail(w,title,text,from='董事會',t=w.me){
  w.inbox.unshift({year:w.year,day:w.day,phase:w.phase,title,text,from,t});
  w.inbox.length=Math.min(100,w.inbox.length)
 }
 const aims={contend:'即戰力',develop:'新人養成',cash:'財務紀律'};
 function welcome(w){
  const b=board(w),o=b.owner;
  mail(w,'本季委託 · '+aims[o.aim],'例行賽勝率排名目標為前 '+o.rank+' 名。請讓 25 歲以下球員取得至少 '+o.youth+'% 的一軍登錄人日，並將球員及養成支出控制在預算的 '+o.limit+'% 內。董事會另編列人事與部門專款，由你分配。',o.name)
 }
 function init(w,legacy=false){
  w.v=5;w.inbox=[];w.jobs=[];w.tenure=[];w.dismissed=false;
  for(const t in w.teams){
   stamp(w,t);
   const b=board(w,t);if(legacy&&w.phase==='season'&&w.day>0)b.partial=true;
   if(!legacy&&t!==w.me)w.teams[t].policy=b.owner.aim==='contend'?'win':b.owner.aim==='develop'?'build':b.gm.frugal>=62?'build':'balance'
  }
  replenish(w);welcome(w);
  if(legacy)mail(w,'已接續第四階段存檔','保留原名單、球季、合約及預算。今天起建立人事紀錄。若從季中接手，當季僅提供試評，不會扣除信任或解僱。');
  return w
 }
 function validate(w){
  check(w.teams&&Object.keys(w.teams).length===(w.teams.ARI&&w.teams.TBA&&w.year>=1997?30:28)&&w.teams[w.me]&&['winter','season','postseason'].includes(w.phase)&&Number.isSafeInteger(w.year)&&w.year>=1995&&Number.isInteger(w.day)&&w.day>=0&&w.day<=rules(w.year).len,'聯盟資料不完整');
  check(Array.isArray(w.inbox)&&Array.isArray(w.jobs)&&Array.isArray(w.tenure)&&typeof w.dismissed==='boolean','管理資料不完整');
  const ids=new Set();
  function unique(s,k){check(s&&s.k===k&&typeof s.id==='string'&&!ids.has(s.id)&&Number.isInteger(s.style)&&s.style>=0&&s.style<=2&&s.skill>=35&&s.skill<=90&&Number.isInteger(s.cost)&&s.cost>0,'人員身分錯誤或重複');ids.add(s.id)}
  for(const k of keys)for(const s of w.market[k])unique(s,k);
  for(const t in w.teams){
   const b=board(w,t);check(b&&Number.isInteger(b.trust)&&Number.isInteger(b.grant)&&Number.isInteger(b.severance)&&b.severance>=0&&b.trust>=0&&b.trust<=100&&b.season&&budget(b).free>=0,'人事專款或信任異常');
   for(const k of keys)if(b.team[k])unique(b.team[k],k);
   for(const k in departments)check([0,50,100,150,200,250,300].includes(b.alloc[k]),'部門預算不符')
  }
  check(Object.keys(w.teams).every(t=>/^[A-Z0-9]{2,4}$/.test(t)),'球隊代碼錯誤');
  if(w.dismissed)check(w.phase==='winter'&&w.jobs.length===3&&w.jobs.every(t=>w.teams[t]&&t!==w.me),'轉職狀態不符')
 }
 function hire(w,k,id,t=w.me){
  const b=board(w,t);check(Object.hasOwn(roles,k),'職務無效');
  const old=b.team[k],i=w.market[k].findIndex(v=>v.id===id);
  check(id===null?!!old:i>=0,'人選已離開市場或該職務已出缺');
  const candidate=id===null?null:w.market[k][i];
  const fee=old?Math.ceil(old.cost*.5):0;
  check(budget(b).free+(old?.cost||0)>=fee+(candidate?.cost||0),'專款不足，請先調降其他部門的預算');
  b.severance+=fee;
  if(old)w.market[k].push(old);
  if(candidate){w.market[k].splice(i,1);candidate.since=w.year}
  b.team[k]=candidate;
  if(t===w.me){
   const text=roles[k][0]+'　'+(old?'解聘 '+old.name+'，補償 $'+(fee*unit(w)).toLocaleString('en-US')+'。':'')+(candidate?'聘任 '+candidate.name+'，專長為'+roles[k][1+candidate.style]+'。':'暫由代理人接手。');
   note(w,text);mail(w,'部門人事異動',text,'人事主管')
  }
 }
 function allocate(w,x){
  const b=board(w),next={};
  for(const k in departments){const n=x[k];check(Number.isInteger(n)&&n>=0&&n<=300&&n%50===0,'預算刻度不符');next[k]=n}
  check(budget({...b,alloc:next}).free>=0,'部門支出超過管理專款');
  b.alloc=next;note(w,'調整四部門經費，管理專款餘額 $'+(unit(w)*budget(b).free).toLocaleString('en-US'))
 }
 function score(b,k){
  const bucket=['manager','hit','pitch'].includes(k)?'field':k;
  return cap((b.team[k]?.skill??30)+(b.alloc[bucket]-100)*.065,20,95)
 }
 function report(w,p,t=w.me){
  const b=board(w,t),sc=b.team.scout;
  const expert=sc&&[p.r==='B',p.r==='P',p.level<=4][sc.style];
  const precision=cap((score(b,'scout')+(expert?9:0)-27)/27,0,2);
  const id=sc?.id||t;
  const key=p.career.key^Math.floor(roll(id,t)*2147483647);
  const reports=D.scout({...p.career,key},precision),r=reports[0];
  if(p.pos==='SP/DH')r.batting=reports[1];
  const ranks=typeof require==='function'?require('./prospects'):Prospects;
  r.rank=ranks.rank(w.year,p.id);r.potential=ranks.future(r.rank);
  return r
 }
 function context(w,t){
  const b=board(w,t),tm=w.teams[t],obj={};
  for(const k of keys){
   obj[k]=score(b,k);for(let i=0;i<3;i++)obj[k+i]=+(b.team[k]?.style===i)
  }
  obj.invest=+(tm.dev>0);obj.plus=+(tm.dev>min(w.year)*3);
  return obj
 }
 function tick(w){
  for(const t in w.teams){
   const s=board(w,t).season,z=context(w,t);s.days++;
   for(const k in z)s.ledger[k]=(s.ledger[k]||0)+z[k];
  }
 }
 function recordDay(w,p){
  const s=board(w,p.t).season;s.all++;if(p.age<=25)s.young++;
  if(!p.orgDays)p.orgDays={};p.orgDays[p.t]=(p.orgDays[p.t]||0)+1
 }
 function average(w,t){
  const s=board(w,t).season;
  return !s.days?context(w,t):Object.fromEntries(Object.entries(s.ledger).map(([k,v])=>[k,v/s.days]))
 }
 function coaching(w,p,l){
  if(!w.teams[p.t]&&!p.orgDays)return {coach:0,facility:0,rehab:0,load:1,focus:-1};
  const origins=Object.entries(p.orgDays||{}),a={};
  if(!origins.length)Object.assign(a,average(w,p.t));
  else{
   const total=origins.reduce((n,[,v])=>n+v,0);
   for(const [t,days] of origins)for(const [k,v] of Object.entries(average(w,t)))a[k]=(a[k]||0)+v*days/total
  }
  const h=p.r==='P'?'pitch':'hit',milb=l<7;
  const specialty=p.r==='P'?a.med0:a.med1;
  const ageFit=p.age>=30?a.med2:0;
  const farmFit=l<=3?a.farm0:a.farm1;
  const f=[0,1,2].find(i=>a[h+i]>.5);
  const prime=p.grade>=52?1:-.35;
  const load=1+.068*a.manager0*prime-.078*a.manager1+.079*a.manager2*(p.age<=25?1:-.32);
  return {load:cap(load,.88,1.12),coach:cap((a[h]-54)/40+(a.manager-56)/145+.24*a.invest,-1,1),
   facility:cap((milb?(a.farm-52)/40+.19*farmFit+(p.age<=22?.19*a.farm2:0):0)+.34*a.plus,-1,1),
   rehab:cap((a.med-28)/88+.12*specialty+.11*ageFit+.14*a.invest,0,1),focus:f??-1}
 }
 function assignment(w,t,p){
  const b=board(w,t),s=b.team.manager?.style;
  return report(w,p,t).overall+(p.form||0)*.6+(s===0?p.level*.64:s===2?cap(26-p.age,0,6)*.74:s===1&&p.age>32?-1:0)
 }
 function breakdown(w,p,t){
  const b=board(w,t),g=b.gm,policy=w.teams[t].policy,young=cap(27-p.age,0,10),y=min(w.year);
  const need=club(w,t).filter(a=>a.pos===p.pos&&a.s==='A'&&a.id!==p.id).length;
  const grade=report(w,p,t).overall;
  const part=[R((grade-40)*(policy==='win'?3:2)+p.level*1.8),R(young*((policy==='build'?1.7:.45)+g.youth/80)+cap(6-p.sv/172,0,6)*1.3),need?0:R(2+g.need/12),-R((p.pay/y)*(.4+g.frugal/115)+(p.ext?p.ext.pay/y*.26:0)),-R(Math.max(0,(p.ext?.years||p.years)-2)*Math.max(0,p.age-28)*g.caution/100)];
  return {grade,part,total:10+part.reduce((s,x)=>s+x,0)}
 }
 function goals(w,t=w.me){
  const b=board(w,t),s=b.season,c=info(w,t);
  return {youth:s.all?Math.round(1000*s.young/s.all)/10:null,cost:Math.round(1000*(c.pay+c.dev+c.fees)/Math.max(1,c.budget))/10}
 }
 function briefing(w){
  const b=board(w),own=club(w),farm=own.filter(p=>p.s==='M'&&p.age<=25);
  const best=farm.map(p=>({p,grade:report(w,p).overall})).sort((a,b)=>b.grade-a.grade||b.p.level-a.p.level)[0];
  if(best)mail(w,'農場觀察 · '+best.p.name,best.p.age+' 歲的 '+best.p.name+'（'+best.p.pos+'）目前在本隊農場，球探總評 '+best.grade+' / 80。'+(info(w).n40>=40?'40 人已滿，升上大聯盟前須先清出名額。':'可以先列入 40 人保護，再視一軍空間安排升遷。')+'這是觀察建議，尚未變動名單。',b.team.farm?.name||'代理農場主管')
 }
 function healthReport(w){
  const b=board(w),a=club(w).filter(p=>p.last?.season===w.year&&p.last.days>0&&p.active>0).sort((p,q)=>q.last.days-p.last.days);
  if(a.length)mail(w,'年度醫療摘要','留隊且有一軍登錄的球員中，'+a.length+' 人曾在模型中因傷缺陣。缺陣最久的球員為 '+a.slice(0,3).map(p=>p.name+'（'+p.last.days+' 天）').join('、')+'。天數來自年度養成模擬，含球員轉隊前的期間。',b.team.med?.name||'代理醫療主管')
 }
 function bulletin(w){
  if(w.day===15)briefing(w);
  if(w.day!==30&&w.day!==90)return;
  const b=board(w),g=goals(w),o=b.owner;
  mail(w,'第 '+w.day+' 天 · 經營進度','年輕球員登錄占 '+g.youth+'%（目標 '+o.youth+'%），預算使用 '+g.cost+'%（上限 '+o.limit+'%）。'+(g.youth<o.youth?'請與總教練檢查可升上一軍的年輕人選。':g.cost>o.limit?'請壓低新增的薪資承諾。':'目前達到兩項要求，季末會再評估全聯盟相對表現。'),o.name)
 }
 function verdict(b,rank,g){
  const o=b.owner,weights={contend:[55,20,25],develop:[25,50,25],cash:[25,20,55]}[o.aim];
  const part=[cap(85+(o.rank-rank)*4.5,0,100),cap(85+(g.youth-o.youth)*4,0,100),cap(85+(o.limit-g.cost)*3,0,100)];
  if(g.oct){
   weights.splice(0,3,...({contend:[30,15,20,35],develop:[20,40,20,20],cash:[20,15,45,20]})[o.aim]);
   part.push(g.oct.points)
  }
  const overall=R(part.reduce((a,v,i)=>a+v*weights[i]/100,0));
  const delta=overall>=85?10:overall>=73?4:overall>=62?-3:overall>=52?-10:-18;
  const trust=b.partial?b.trust:cap(b.trust+delta+(g.oct?.bonus||0),0,100);
  const warnings=b.partial?b.warnings:g.oct?.shield?0:g.oct?.round==='CS'?Math.max(0,b.warnings-1):overall<62?b.warnings+1:0;
  const fired=!b.partial&&trust<36&&warnings>=Math.max(2,o.patience)&&b.warnings>=1;
  return {rank,...g,overall,weights,part:part.map(R),before:b.trust,trust,warnings,fired,partial:!!b.partial}
 }
 function review(w,snapshot={}){
  healthReport(w);
  const clubs=Season.order(w.season);
  for(const [i,t] of clubs.entries()){
   const b=board(w,t),g=snapshot[t]||goals(w,t);g.youth=g.youth??0;
   const post=w.season.post;
   if(post?.winner){
    const rounds=post.rounds.filter(r=>r.series.some(x=>x.clubs.includes(t)));
    const round=post.winner===t?'champ':rounds.at(-1)?.key||'out';
    const streak=round==='out'?0:(b.record.at(-1)?.oct?.streak||0)+1;
    if(round==='champ')b.safeUntil=w.year+(b.record.at(-1)?.oct?.round==='champ'?2:1);
    const shield=round==='WS'||b.safeUntil>=w.year;
    const bonus=(streak>=3?3:0)+(i+5<b.owner.rank&&b.owner.aim!=='contend'?3:0);
    const base={champ:100,WS:95,CS:85,DS:75,WC:65,out:b.owner.aim==='contend'?30:cap(85+(b.owner.rank-i-1)*4,30,95)}[round];
    g.oct={round,streak,bonus,shield,points:Math.min(100,base+(round!=='out'&&b.owner.rank>=15?12:0))}
   }
   const result={year:w.year,record:[w.season.byTeam[t].w,w.season.byTeam[t].l],gm:w.me===t?'你':b.gm.name,...verdict(b,i+1,g)};
   b.record.push(result);b.trust=result.trust;b.warnings=result.warnings;
   b.factor=cap(1+(b.trust-65)*.001+(b.owner.spend-60)*.0005,.935,1.055);
   b.partial=false;
   const change=result.fired?'解除職務':result.partial?'接手試評':b.warnings?'改善通知':'年度考核';
   if(t===w.me){
    const body='勝率排名第 '+result.rank+' 名，青年登錄 '+g.youth+'%，支出 '+g.cost+'%。'+(g.oct?'季後賽 '+g.oct.round+' '+g.oct.points+' 分'+(g.oct.shield?'（免解職）':'')+'。':'')+'考核 '+result.overall+' 分，信任 '+result.before+' → '+result.trust+'。'+(result.fired?'連續 '+result.warnings+' 季未達標，董事會決定更換總經理。':result.partial?'本季不調整信任。':result.warnings?'連續 '+b.warnings+' 季低於 62 分，請優先改善最弱的項目。':'本季考核已結束，下一季預算將反映信任與老闆的投資意願。');
    mail(w,change,body,b.owner.name);note(w,body);
    if(result.fired){
     w.dismissed=true;w.jobs=clubs.filter(k=>k!==t).reverse().slice(0,3);
     w.tenure.push({year:w.year,t,trust:b.trust})
    }
   }else{
    if(result.fired){b.gm=gmProfile(w,t,b.gm.generation+1);b.trust=60;b.warnings=0}
    w.teams[t].policy=i<8&&b.gm.frugal<75?'win':i>=19||b.gm.youth>76?'build':'balance'
   }
  }
 }
 function join(w,t){
  check(w.dismissed&&w.jobs.includes(t),'沒有這份聘書');
  const old=board(w);old.gm=gmProfile(w,w.me,old.gm.generation+1);old.trust=60;old.warnings=0;
  w.me=t;w.dismissed=false;w.jobs=[];
  const b=board(w);b.trust=65;b.warnings=0;
  note(w,'接受 '+w.teams[t].name+' 聘書，延續同一個聯盟。');welcome(w)
 }
 function renew(w){
  replenish(w);
  for(const t in w.teams){
   const b=board(w,t);reset(b);
   if(t===w.me)continue;
   const weakest=keys.slice().sort((i,j)=>score(b,i)-score(b,j))[0];
   const replacement=w.market[weakest].filter(s=>s.skill>score(b,weakest)+6).sort((a,b)=>b.skill-a.skill)[0];
   if(replacement&&budget(b).free+Math.floor((b.team[weakest]?.cost||0)/2)>=replacement.cost)hire(w,weakest,replacement.id,t);
   if(budget(b).free+budget(b).program>=400)b.alloc={field:100,scout:100,farm:100,med:100};
   const key=w.teams[t].policy==='build'?'farm':b.gm.need>54?'scout':'field';
   if(budget(b).free>=100&&b.alloc[key]<=200)b.alloc[key]+=100
  }
  welcome(w)
 }
 return {stamp,roles,keys,departments,unit,board,init,budget,hire,allocate,validate,report,context,tick,recordDay,coaching,assignment,breakdown,goals,bulletin,verdict,review,renew,join,aims,mail}
}
if(typeof module==='object')module.exports=management;
