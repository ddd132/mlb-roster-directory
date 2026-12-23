'use strict';
const Amateur=(()=>{
 const pros={"112681": [1996, "Francisco Cordova", 23, "P"], "114080": [1996, "Osvaldo Fernandez", 27, "P"], "115586": [1997, "Shigetoshi Hasegawa", 28, "P"], "121215": [1997, "Ricardo Rincon", 26, "P"], "134180": [1998, "Masato Yoshii", 32, "P"], "277408": [2000, "Kazuhiro Sasaki", 31, "P"], "400085": [2001, "Ichiro Suzuki", 27, "RF"], "408193": [2002, "Kaz Ishii", 28, "P"], "425686": [2003, "Hideki Matsui", 28, "LF"], "430565": [2004, "Kazuo Matsui", 28, "SS"], "430788": [2004, "Akinori Otsuka", 31, "P"], "435338": [2005, "Tadahito Iguchi", 30, "2B"], "492706": [2006, "Kenji Johjima", 29, "C"], "493137": [2007, "Daisuke Matsuzaka", 26, "P"], "506606": [2007, "Hideki Okajima", 31, "P"], "493120": [2008, "Kosuke Fukudome", 30, "RF"], "493131": [2008, "Masa Kobayashi", 33, "P"], "493133": [2008, "Hiroki Kuroda", 32, "P"], "493351": [2008, "Alexei Ramirez", 26, "2B"], "493157": [2009, "Koji Uehara", 33, "P"], "499877": [2009, "Kenshin Kawakami", 33, "P"], "612672": [2012, "Wei-Yin Chen", 26, "P"], "547874": [2012, "Hisashi Iwakuma", 30, "P"], "493128": [2012, "Munenori Kawasaki", 30, "SS"], "506433": [2012, "Yu Darvish", 25, "P"], "493114": [2012, "Norichika Aoki", 29, "RF"], "547943": [2013, "Hyun Jin Ryu", 25, "P"], "628329": [2014, "Rusney Castillo", 26, "CF"], "547989": [2014, "José Abreu", 26, "1B"], "547888": [2014, "Masahiro Tanaka", 25, "P"], "628356": [2015, "Jung Ho Kang", 27, "3B"], "628317": [2016, "Kenta Maeda", 27, "P"], "493200": [2016, "Seunghwan Oh", 33, "P"], "579328": [2019, "Yusei Kikuchi", 27, "P"], "673451": [2020, "Shogo Akiyama", 31, "LF"], "547942": [2020, "Kwang Hyun Kim", 31, "P"], "685493": [2020, "Shun Yamaguchi", 32, "P"], "673490": [2021, "Ha-Seong Kim", 25, "SS"], "660261": [2023, "Shintaro Fujinami", 28, "P"], "807799": [2023, "Masataka Yoshida", 29, "LF"], "673540": [2023, "Kodai Senga", 29, "P"], "684007": [2024, "Shota Imanaga", 30, "P"], "673513": [2024, "Yuki Matsui", 28, "P"], "808982": [2024, "Jung Hoo Lee", 25, "CF"], "672960": [2026, "Kazuma Okamoto", 29, "3B"], "547973": [2010, "Aroldis Chapman", 22, "P"], "808967": [2024, "Yoshinobu Yamamoto", 25, "P"], "673548": [2022, "Seiya Suzuki", 27, "RF"]};
 const I=typeof require==='function'?require('./international'):International;
 const ranks=typeof require==='function'?require('./prospects'):Prospects;
 const opening='CAL SDN SEA CHN OAK FLO TEX COL ML4 PIT DET SLN MIN PHI BOS SFN TOR NYN KCA LAN BAL HOU CLE CHA ATL NYA MON CIN'.split(' ');
 const limit=(x,a=20,b=80)=>Math.max(a,Math.min(b,Math.round(x)));
 const thousand=n=>Math.max(1000,Math.round(n/1000)*1000);
 function roll(n){
  n=Math.imul(n^(n>>>16),0x7feb352d);n=Math.imul(n^(n>>>15),0x846ca68b);return ((n^(n>>>16))>>>0)/4294967296
 }
 function init(w,min,order){
  const old=w.archive?.[w.year-1];
  const prev=old?(typeof TeamHall!=='undefined'&&TeamHall.archiveYear?TeamHall.archiveYear(w,w.year-1):typeof old==='string'?JSON.parse(old):old):null;
  const teams=order||(prev?Season.order(prev).reverse():opening.slice());
  const ended=w.phase==='winter';
  const late=w.year===2020;
  w.recruit={year:w.year,order:teams,rounds:late?5:20,draftDay:late?8:w.year===1995?37:65,intlDay:late?30:w.year===1995?68:95,
   picks:[],signed:[],draftDone:ended,intlDone:ended,opened:false,cap:thousand(min(w.year)*8),spent:Object.fromEntries(teams.map(t=>[t,0]))};I.init(w,w.recruit)
 }
 function gate(w){
  const a=w.recruit;
  if(w.phase!=='season')return '';
  if(!a.draftDone)return w.day>=a.draftDay?'draft':'';
  return !a.intlDone&&w.day>=a.intlDay?'intl':''
 }
 function fictional(y){
  const positions=['P','SS','C','P','CF','P','2B','3B','P','1B','P','OF'];
  return [0,1].map(k=>Array.from({length:k?360:850},(_,i)=>{
   const id=100000000+(y-2027)*2000+1000*k+i;
   return [id,'模擬新秀 '+y+'-'+(k?'I':'D')+(i+1),Math.floor(roll(id)*5)+(k?16:18),positions[Math.floor(roll(id+33)*positions.length)],'??',k?'模擬':i+1,0]
  }))
 }
 function prospect(w,r,intl){
  const [id,name,age0,listed,hands,source,verified]=r;
  const pos0=id===660271?'SP/DH':id===608597?'1B':listed;
  const key=id^Math.imul(w.seed,31415)^w.year,rand=n=>roll(key+17*n);
  const age=age0||(intl?18:21),pos=pos0==='?'?['RF','LF','SS','P','C','P'][Math.floor(rand(1)*6)]:pos0;
  const real=intl?I.bonuses[id]:0,ba=ranks.rank(w.year,id);
  const rank=intl?real?Math.max(0,Math.min(1,Math.log(real/15000)/5.1)):rand(2)**5:Math.exp(-source/172);
  const potential=ranks.future(ba)||(real&&real<=15000?37:limit(39+rank*23+12*(rand(3)-.5)+9*(rand(4)-.5)+Math.max(0,19-age)*.65));
  const current=limit(potential-10-Math.max(0,22-age)*1.55+rand(5)*6-3,23,56);
  const ask=real||thousand((w.year<2012?w.recruit.cap:w.year===2012?2900000:w.year<2017?3100000:w.recruit.cap)*Math.min(.73,.009*Math.pow(1.17,potential-40)*(.78+rand(6)*.42)));
  return {id,name,age,pos,hands,source,verified,intl,historical:!!real,estimated:!age0||pos0==='?',potential,current,ask,key}
 }
 // Keep corrected signing years in one place for both scouting and lookup.
 const corrections={
  608070:2009,593934:2009,660670:2014
 };
 // Cleveland signed Ramírez in November 2009, before his 2011 minor league debut.
 const joseRamirez=[608070,'José Ramírez',17,'3B','SR','Dominican Republic',1];
 const acuna=[660670,'Ronald Acuña Jr.',16,'RF','RR','Venezuela',1];
 function internationalRows(year,data){
  const rows=[...(I.add[year]||[]),...data[1]];
  if(year===2009)rows.unshift(joseRamirez);
  if(year===2014)rows.unshift(acuna);
  return rows.filter(([id])=>!pros[id]).filter(([id])=>!corrections[id]||corrections[id]===year)
 }
 function pool(w,d,kind){
  const data=d.classes?.[w.year]||(w.year>2026?fictional(w.year):null);
  if(!data)throw Error('本屆名單尚未載入，請重新開啟選秀與簽約。');
  const intl=kind==='intl',seen=new Set(w.ps.map(p=>p.id)),list=[];
  for(const r of intl?internationalRows(w.year,data):data[0]){
   if(seen.has(r[0]))continue;
   seen.add(r[0]);list.push(prospect(w,r,intl))
  }
  // One more signing period for unsigned historical players. Reuse the original
  // scouting seed and published bonus. The live roster includes intake, FA and retired IDs.
  const y=w.year-1,previous=d.classes?.[y];
  if(intl&&previous&&y>=1995&&y<=2026){
   const old={year:y,seed:w.seed,recruit:w.recruit};
   for(const r of internationalRows(y,previous)){
    if(seen.has(r[0]))continue;
    const p=prospect(old,r,true);
    seen.add(p.id);p.age++;p.returning=y;list.push(p)
   }
  }
  return list
 }
 function report(w,p,t=w.me){
  const b=w.teams[t].board,sc=b.team.scout;
  const spread=limit(10-(sc?.skill||25)*.065-(b.alloc.scout-100)*.016-(sc?.style===2?1:0)+(p.age<19?2:0),3,13);
  const jitter=n=>(roll(p.key+opening.indexOf(t)*353+n)-.5)*spread*2;
  return {now:limit(p.current+jitter(7)*.7),future:limit(p.potential+jitter(8)),spread}
 }
 function slots(a){
  const list=[],adj=new Map((a.forfeits||[]).map(f=>[f.team+':'+f.round,f]));
  const push=(t,r)=>{
   const f=adj.get(t+':'+r);
   if(f){
    if(f.to)list.push({team:f.to,round:r,comp:false,from:t});
    return
   }
   list.push({team:t,round:r,comp:false})
  };
  for(const t of a.order)push(t,1);
  for(const t of a.comp||[])list.push({team:t,round:1,comp:true});
  for(let r=2;r<=a.rounds;r++)for(const t of a.order)push(t,r);
  return list
 }
 function run(w,d,x,api){
  const {make,check,note,min,D,M}=api,a=w.recruit,kind=gate(w);
  check(kind&&x.market===kind,'目前不在此招募期間');
  const intl=kind==='intl',list=pool(w,d,kind),poolMap=new Map(list.map(p=>[p.id,p]));
  const chosen=[],owner=w.me,scale=min(w.year);
  if(intl&&x.op==='space')return I.transfer(w,x.team,w.ps.find(p=>p.id===x.id),x.pay,api);
  if(intl){
   a.payroll=Object.fromEntries(a.order.map(t=>[t,w.teams[t].dead[0]]));
   for(const p of w.ps)if(p.t in a.payroll)a.payroll[p.t]+=p.pay;
  }
  function sign(p,t,price,pick=0,slot=null){
   check(poolMap.delete(p.id),'球員已被簽下');
   if(intl){
    I.sign(w,t,price,check);a.signed.push(p.id)
   }else a.picks.push(p.id);
   const role=p.pos==='P'||p.id===660271?'P':'B';
   const q={pid:p.id,name:p.name,org:t,age:p.age-1,role,pos:p.pos,level:p.age>=21?2:1,start:w.year,sv:0,rate:0,opt:3,basis:kind,src:'scouting',
    starts:role==='P'&&roll(p.key+26)>.38?.83:.12,run:0,steal:0,vol:0,ch3:0,run_n:0,total:0,def:0,quality:0,ml_k:0,ml_bb:0,ml_hr:0,ml_safe:0};
   const rookie=make(q,d.model,w.seed),c=rookie.career,u=c.units[0];
   c.year=w.year-1;c.age=p.age-1;rookie.firstAge=p.age;rookie.age=p.age;
   for(let i=0;i<u.v.length;i++){
    if(role==='P'&&i>=4&&i<=5)continue;
    const tool=14*(roll(p.key+51+i)-.5);
    u.v[i]=limit(p.current+tool);u.mu[i]=u.v[i];u.ceiling[i]=limit(Math.max(u.v[i],p.potential+tool))
   }
   const rep=D.scout(c,1)[0];rookie.grade=rep.overall;rookie.grades=rep.grades;
   rookie.entry={manual:t===owner&&p.id===x.id&&x.op===(intl?'bid':'pick'),year:w.year,day:w.day,team:t,kind,pick,price,hands:p.hands,source:p.source,verified:!!p.verified,estimated:p.estimated};
   if(!intl&&a.comp?.length)rookie.entry.compCount=a.comp.length;
   if(slot){rookie.entry.round=slot.round;if(slot.comp)rookie.entry.comp=true}
   w.ps.push(rookie);
   if(t===owner)chosen.push(p.name)
  }
  const needs={};
  for(const t of a.order)needs[t]={};
  for(const p of w.ps)if(needs[p.t]&&p.age<25&&p.s==='M')needs[p.t][p.pos]=(needs[p.t][p.pos]||0)+1;
  const value=(p,t)=>{
   const s=report(w,p,t),policy=w.teams[t].policy;
   const pref=policy==='win'?.56:policy==='build'?.18:.34;
   return s.now*pref+s.future*(1-pref)+4/(1+(needs[t][p.pos]||0))+roll(p.key+3*opening.indexOf(t))*2
  };
  let result='';
  if(!intl){
   const orderSlots=slots(a),target=orderSlots.length;
   const turn=n=>orderSlots[n]?.team;
   check(['open','pick','auto'].includes(x.op),'無效選秀操作');
   if(x.op==='open')check(!a.opened,'選秀已經開始');
   if(x.op==='pick')check(a.opened&&turn(a.picks.length)===owner&&poolMap.has(x.id),'尚未輪到你或該球員已被選走');
   a.opened=true;
   const queues={};let manual=x.op==='pick';
   while(a.picks.length<target&&poolMap.size){
    const n=a.picks.length,slot=orderSlots[n],t=slot.team;let p;
    if(t===owner&&manual){p=poolMap.get(x.id);manual=false}
    else if(t===owner&&x.op!=='auto')break;
    else{
     if(!queues[t])queues[t]=list.map(p=>[value(p,t),p]).sort((a,b)=>a[0]-b[0]);
     do{p=queues[t].pop()[1]}while(!poolMap.has(p.id))
    }
    sign(p,t,thousand(scale*(.12+14*Math.exp(-n/45))),n+1,slot)
   }
   a.draftDone=a.picks.length>=target||!poolMap.size;
   result=(chosen.length?'選入 '+chosen.slice(0,3).join('、')+(chosen.length>3?' 等 '+chosen.length+' 人':'')+'。':'')+(a.draftDone?'本屆選秀完成。':'輪到你，第 '+(a.picks.length+1)+' 順位。')
  }else{
   check(['bid','auto','pass'].includes(x.op),'無效簽約操作');
   const offer=(p,t)=>{
    const score=value(p,t);
    const price=thousand(p.ask*(.83+.34*roll(p.key+opening.indexOf(t)*113)+.007*(score-50)));
    if(w.year<2017&&a.cash[t]+price>Math.max(w.teams[t].budget*.054,p.ask*1.22))return 0;
    return price>=p.ask&&I.charge(w,t,price).ok?price:0
   };
   if(x.op==='bid'){
    const p=poolMap.get(x.id);
    check(p&&Number.isSafeInteger(x.pay)&&x.pay>=p.ask&&I.charge(w,owner,x.pay).ok,'報價須達開價，且不可超過剩餘額度');
    let high=x.pay,t=owner;
    for(const team of a.order)if(team!==owner){
     const price=offer(p,team);if(price>high){high=price;t=team}
    }
    sign(p,t,high);result=p.name+' 以 $'+high.toLocaleString('en-US')+' 加入 '+w.teams[t].name+'。'
   }else{
    const teams=a.order.filter(t=>x.op==='auto'||t!==owner);
    const queues=teams.map(t=>list.map(p=>[value(p,t),p]).sort((a,b)=>a[0]-b[0]));
    let left=true;
    while(left&&poolMap.size){
     left=false;
     for(const [i,t] of teams.entries()){
      while(queues[i].length){
       const p=queues[i].pop()[1];if(!poolMap.has(p.id))continue;
       const price=offer(p,t);if(!price)continue;
       sign(p,t,price);left=true;break
      }
     }
    }
    a.intlDone=true;result='國際市場關閉，本次新增 '+chosen.length+' 名國際新秀。'
   }
   if(!poolMap.size)a.intlDone=true
  }
  delete a.payroll;note(w,result);
  if(intl?a.intlDone:a.draftDone)M.mail(w,intl?'國際業餘簽約結束':'新人選秀結束',result+' 已簽新秀可在農場及招募紀錄查看。','球探總監')
 }
 return {init,slots,pros,gate,pool,run,report,I,ranks,internationalRows}
})();
if(typeof module==='object')module.exports=Amateur;
