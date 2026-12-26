'use strict';
let boardYear=0,boardClub='',section6='division',stat6='bat',sort6='',asc6=false,qualified=false;
function resetStats(){boardYear=0;boardClub='';section6='division';stat6='bat';sort6='';qualified=false}
const scoreCols={
 bat:'G GS PA AB R H 2B 3B HR RBI BB SO HBP SB CS SF SH GDP AVG OBP SLG OPS OPS+ WAR'.split(' '),
 pitch:'G GS W L HLD SV BS IP ERA WHIP BF P H R ER HR BB HBP SO K/9 BB/9 ERA+ WAR'.split(' '),
 field:'GS Plays E OAA DRS ARM DP CAT'.split(' ')
};
const warCache=new WeakMap(),mlbAvgCache=new WeakMap();
function selectedSeason(){
 if(!boardYear||boardYear==='CAREER'||boardYear===w.year||!w.archive[boardYear])return w.season;
 return TeamHall.archiveYear(w,boardYear)||w.season
}
function mlbAvg6(s){
 if(!s?.byTeam)return null;
 const n=s.results?.length??-1,hit=mlbAvgCache.get(s);
 if(hit&&hit.n===n)return hit.avg;
 let H=0,d=0,tr=0,hr=0,bb=0,hbp=0,ab=0,sf=0,er=0,outs=0;
 for(const club of Object.values(s.byTeam)){
  for(const a of Object.values(club.stats||{})){
   const b=a.bat,p=a.pitch;
   if(b?.PA){H+=b.H||0;d+=b['2B']||0;tr+=b['3B']||0;hr+=b.HR||0;bb+=b.BB||0;hbp+=b.HBP||0;ab+=b.AB||0;sf+=b.SF||0}
   if(p?.O){er+=p.ER||0;outs+=p.O||0}
  }
 }
 const obpDen=ab+bb+hbp+sf;
 const avg={obp:obpDen>0?(H+bb+hbp)/obpDen:null,slg:ab>0?(H+d+2*tr+3*hr)/ab:null,era:outs>0?27*er/outs:null};
 mlbAvgCache.set(s,{n,avg});
 return avg
}
function mlbPlus6(rates,lg,arm){
 if(!rates||!lg)return null;
 if(arm)return rates.ERA!=null&&rates.ERA>0&&lg.era>0?Math.round(100*lg.era/rates.ERA):null;
 return rates.OBP!=null&&rates.SLG!=null&&lg.obp>0&&lg.slg>0?Math.round(100*(rates.OBP/lg.obp+rates.SLG/lg.slg-1)):null
}
function metric6(k,v){
 if(v==null||!Number.isFinite(v))return '—';
 if(k==='IP')return Season.innings(v);
 if(['AVG','OBP','SLG','OPS','PCT'].includes(k))return v.toFixed(3).replace(/^0\./,'.');
 if(['ERA','WHIP','K/9','BB/9','HR/9'].includes(k))return v.toFixed(2);
 if(['OAA','DRS','WAR','ARM','DP','CAT'].includes(k))return v.toFixed(1);
 return String(v)
}
const diff6=x=>(x>0?'+':'')+x,record6=r=>r.w+' 勝 '+r.l+' 敗',pct6=r=>metric6('PCT',r.w+r.l?r.w/(r.w+r.l):null);
const division6=(t,s=selectedSeason())=>Object.keys(Season.groups(s)).find(k=>Season.groups(s)[k].split(' ').includes(t));
const members6=(s,k)=>Season.order(s).filter(t=>division6(t,s)===k);
function next6(s,t){
 if(s!==w.season||winter())return [];
 return Season.schedule(s.year,w.seed,O.rules(s.year).len,s).flatMap((pairs,day)=>day<w.day?[]:pairs.filter(a=>a.includes(t)).map(pair=>({day,pair})))
}
function score6(g,t){
 const i=g.pair.indexOf(t),win=g.score[i]>g.score[1-i];
 return '<span class="'+(win?'win6':'loss6')+'">'+(win?'勝':'敗')+'</span> '+g.score[i]+'–'+g.score[1-i]
}
function hero6(s,t){
 const r=s.byTeam[t],div=division6(t),last=s.results.findLast?s.results.findLast(a=>a.pair.includes(t)):s.results.slice().reverse().find(a=>a.pair.includes(t));
 const n=next6(s,t)[0],pos=members6(s,div).indexOf(t)+1;
 const item=(title,body)=>'<div><small>'+title+'</small><b>'+body+'</b></div>';
 return '<div class="rec6">'+item(s.year+'　'+esc(code(t))+'　例行賽',record6(r))+item(div+'　'+(last?'第 '+pos+' 名':'尚未開打'),'勝率 '+pct6(r))+
 item('得分 '+r.r+'　失分 '+r.ra,'得失分差 '+diff6(r.r-r.ra))+
 item('上一場'+(last?'　'+O.date(s.year,last.day).slice(5):''),last?score6(last,t)+' '+code(last.pair.find(a=>a!==t)):'—')+
 item('下一場',n?O.date(s.year,n.day).slice(5)+' '+(n.pair[0]===t?'客場':'主場')+' '+code(n.pair.find(a=>a!==t)):'例行賽結束')+'</div>'+
 (s.from?'<div class="legacy6">舊檔未保存逐場比分。'+(s.from>=O.rules(s.year).len?'下季起開始記錄。':'本季僅統計 '+O.date(s.year,s.from)+' 起的賽事。')+'</div>':'')
}
function renderSeason(){
 if(w.dismissed&&view==='jobs')return;
 if(view!=='stats'&&view!=='stand'&&view!=='october')document.querySelector('#top .club').insertAdjacentHTML('afterend',hero6(w.season,w.me));
 if(view==='stats'||view==='stand'){
  $('year6').value=view==='stats'&&boardYear==='CAREER'?'CAREER':selectedSeason().year;
  $('club6').value=boardClub||w.me;
  $('year6').onchange=()=>{const v=$('year6').value;boardYear=v==='CAREER'?'CAREER':+v;if(boardYear!=='CAREER')boardClub=selectedSeason().manager;refresh6()};
  $('club6').onchange=()=>{boardClub=$('club6').value;refresh6()}
 }
}
function refresh6(){
 if(view==='october'){October.refresh();return}
 $('orgview').innerHTML=statsPage();renderSeason()
}
function resultPreview(a){
 const before=w.season.byTeam[w.me],r=a.season.byTeam[w.me];
 const games=a.season.results.slice(w.season.results.length).filter(g=>g.pair.includes(w.me));
 return '<div class="summary"><span class="head">'+(games.length?'本次 '+games.length+' 場　'+(r.w-before.w)+' 勝 '+(r.l-before.l)+' 敗':'本次沒有比賽')+'</span>'+line('累積戰績',record6(r))+
 games.slice(-7).reverse().map(g=>'<div class="line"><span>'+O.date(a.year,g.day)+'　'+code(g.pair[0])+' @ '+code(g.pair[1])+'</span><b>'+score6(g,w.me)+'</b></div>').join('')+(games.length>7?'<small>最近 7 場，確認後可查看完整賽程。</small>':'')+'</div>'
}
function table6(head,body){
 return '<div class="grid6"><table><thead><tr>'+head.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>'
}
const cells6=arr=>arr.map(x=>'<td>'+x+'</td>').join('');
function standings6(s,t,clubs,title){
 const leader=s.byTeam[clubs[0]];
 return '<h3>'+title+'</h3>'+table6(['球隊','勝','敗','勝率','勝差','得分','失分','ERA','得失分差','主場','客場','近十場','連勝敗'],clubs.map((id,i)=>{
  const r=s.byTeam[id],l=r.last.at(-1),streak=r.last.slice().reverse().join('').split(l==='W'?'L':'W')[0].length;
  const gb=(leader.w-leader.l-r.w+r.l)/2;
  return '<tr class="'+(id===t?'focus6':'')+'">'+cells6([btn('s-team-'+id,(i+1)+'　'+(s.clubNames?.[id]||teamName(id)),'team6'),r.w,r.l,pct6(r),gb||'—',r.r,r.ra,metric6('ERA',Season.teamERA(r)),diff6(r.r-r.ra),r.homeW+'–'+(r.home-r.homeW),(r.w-r.homeW)+'–'+(r.l-r.home+r.homeW),r.last.length?r.last.filter(x=>x==='W').length+'–'+r.last.filter(x=>x==='L').length:'—',l?(r.streak??streak)+(l==='W'?' 連勝':' 連敗'):'—'])+'</tr>'
 }).join(''))
}
function schedule6(s,t){
 const played=s.results.map((g,i)=>({...g,i})).filter(g=>g.pair.includes(t)).reverse(),future=next6(s,t);
 const head=['比賽日','客隊','主隊','終場比分','結果','勝投','敗投','救援','戰報'];
 const name=id=>esc(s.names[id]||'—');
 return '<h3>已賽　'+played.length+' 場</h3>'+(played.length?'<small>點比賽日期查看戰報</small>'+table6(head,played.map(g=>'<tr>'+cells6([btn('s-box-'+g.i,O.date(s.year,g.day),'team6'),...g.pair.map(code),g.score.join(' – '),score6(g,t).split('</span>')[0]+'</span>',name(g.decisions.win),name(g.decisions.loss),name(g.decisions.save),btn('s-box-'+g.i,g.box?'單場明細':'逐局比分','ghost')])+'</tr>').join('')):'<p>目前尚無已完成的比賽。</p>')+
 (future.length?'<h3>未來賽程　'+future.length+' 場</h3>'+table6(['比賽日','客隊','主隊','場地'],future.map(g=>'<tr>'+cells6([O.date(s.year,g.day),...g.pair.map(a=>esc(teamName(a))),g.pair[0]===t?'客場':'主場'])+'</tr>').join('')):'')
}
function box6(i,s=selectedSeason()){
 const g=s.results[i],n=Math.max(...g.lines.map(a=>a.length));
 let html=table6(['球隊',...Array.from({length:n},(_,i)=>i+1),'R'],g.lines.map((a,j)=>'<tr>'+cells6([code(g.pair[j]),...Array.from({length:n},(_,k)=>a[k]??'X'),'<b>'+g.score[j]+'</b>'])+'</tr>').join(''));
 html+='<p>'+['win','loss','save'].map((k,j)=>['勝投','敗投','救援'][j]+' '+esc(s.names[g.decisions[k]]||'—')).join('　')+'</p>';
 if(g.highlights?.length)html+='<details open><summary>得分過程</summary>'+g.highlights.map(([n,i,id,o,r])=>line(n+(i?'下':'上')+' '+(s.names[id]||code(g.pair[i])),(o||'跑壘')+' · '+r+' 分')).join('')+'</details>';
 if(g.injuries?.length)html+='<h3>傷情報告</h3>'+g.injuries.map(([id,n])=>line(s.names[id]||id,'預計休息 '+n+' 天')).join('');
 if(g.box)for(const [side,lines] of g.box.entries()){
  html+='<h3>'+esc(teamName(g.pair[side]))+'</h3>';
  const starters=g.starters?.[side];
  if(starters)html+='<details open><summary>先發打線與守位</summary>'+starters.map(([id,k],j)=>line((j+1)+' 棒　'+k,s.names[id])).join('')+'</details>';
  for(const pitch of [0,1]){
   const columns=pitch?['IP','H','R','ER','BB','SO','HR','P','BF']:['PA','AB','R','H','2B','3B','HR','RBI','BB','SO','SB'];
   const keys=pitch?Season.PITCH_KEYS:Season.BAT_KEYS;
   html+=table6([pitch?'投手':'打者',...columns],lines.filter(a=>a[1]===pitch).map(([id,_,...v])=>'<tr>'+cells6([esc(s.names[id]),...columns.map(k=>metric6(k,v[keys.indexOf(k==='IP'?'O':k)]))])+'</tr>').join(''))
  }
 }
 modal(O.date(s.year,g.day)+'　'+g.pair.map(code).join(' @ '),html)
}
function war6(s){
 if(!warCache.has(s))warCache.set(s,TeamHall.warFor(s));
 return warCache.get(s)
}
function stats6(s,t,role){
 const all=t==='ALL',clubs=all?Object.keys(s.byTeam):[t],rows=[],columns=s.october?scoreCols[role].filter(k=>!['WAR','OPS+','ERA+'].includes(k)):scoreCols[role];
 const key=sort6||({bat:'PA',pitch:'IP',field:'DRS'})[role];
 const war=s.october?null:war6(s),lg=s.october||role==='field'?null:mlbAvg6(s);
 for(const team of clubs){
  const club=s.byTeam[team];
  for(const [id,a] of Object.entries(club.stats)){
   if(role==='field'?!Object.keys(a.field).some(p=>p!=='DH'):!a[role].G)continue;
   if(qualified&&role!=='field'&&(role==='bat'?a.bat.PA<Math.round(3.1*(club.w+club.l)):a.pitch.O<3*(club.w+club.l)))continue;
   const x=role==='field'?Season.fieldTotals(a.field):Season.rates(a[role],role);
   if(role==='field')for(const k of ['ARM','DP','CAT'])x[k]=Object.values(a.field).reduce((sum,y)=>sum+(y[k]||0),0);
   if(role==='pitch'){x.IP=x.O;for(const k of ['K','BB'])x[k+'/9']=x.O?x[k==='K'?'SO':'BB']*27/x.O:null}
   if(lg)x[role==='pitch'?'ERA+':'OPS+']=mlbPlus6(x,lg,role==='pitch');
   if(war&&role!=='field')x.WAR=war(id,a,team)[role];
   const pos=Object.keys(a.field).filter(k=>role!=='field'||k!=='DH').join('/')||'P';
   rows.push({id,x,team,pos})
  }
 }
 rows.sort((a,b)=>{let u=a.x[key],v=b.x[key];return (u==null&&v==null?0:u==null?1:v==null?-1:(asc6?u-v:v-u))||Number(a.id)-Number(b.id)});
 const top=role==='field'?'守備':'投打';
 const body=rows.map(({id,x,team,pos},i)=>'<tr class="'+(all&&w.me===team?'focus6':'')+'">'+cells6([btn('p'+id,s.names[id],'team6')+'<small>'+(i+1)+'　'+code(team)+' · '+esc(pos)+'</small>',...columns.map(k=>'<span class="'+(key===k?'sel6':'')+'">'+metric6(k,x[k])+'</span>')])+'</tr>').join('');
 return '<div class="flex"><small>'+rows.length+' 筆　點欄位排序，左右滑動看完整數據</small>'+(role==='field'?'':btn('s-qual',qualified?'顯示全部':'只看達規定打席／局數','ghost'))+'</div>'+
 (rows.length?table6(['球員',...columns.map(k=>btn('s-sort-'+k,k+(k===key?(asc6?' ↑':' ↓'):''),'sort6'))],body):'<p class="empty6">'+(qualified?'尚無符合門檻的球員。':'尚無出賽紀錄。推進日曆後，這裡會顯示'+top+'數據。')+'</p>')+
 '<small>依出賽球隊分列，含傷病與守位臨時遞補。'+(role==='field'?'Plays 為守備處理次數，E 為失誤。':s.october?'僅統計本季季後賽，不計入例行賽 WAR 與 OPS+／ERA+。':'OPS+／ERA+ 以當季聯盟平均 100 為基準；WAR 沿用選秀遊戲估值。達標門檻為每隊場次 × 3.1 打席（四捨五入）或每場 1 局。')+'</small>'
}
function allSeasons6(){
 const list=[w.season];
 for(const y of Object.keys(w.archive).sort((a,b)=>Number(b)-Number(a))){
  if(Number(y)===w.year)continue;
  const s=TeamHall.archiveYear(w,y);
  if(s)list.push(s)
 }
 return list
}
function stats6Career(t,role){
 const all=t==='ALL',columns=scoreCols[role],key=sort6||({bat:'PA',pitch:'IP',field:'DRS'})[role];
 const acc=new Map(),counts=role==='bat'?Season.BAT_KEYS:role==='pitch'?Season.PITCH_KEYS:null;
 let seasonCount=0;
 for(const s of allSeasons6()){
  if(!s?.byTeam)continue;
  seasonCount++;
  const war=s.october?null:war6(s),lg=s.october||role==='field'?null:mlbAvg6(s);
  const clubs=all?Object.keys(s.byTeam):s.byTeam[t]?[t]:[];
  for(const team of clubs){
   const club=s.byTeam[team];
   for(const [id,a] of Object.entries(club.stats||{})){
    if(role==='field'?!Object.keys(a.field||{}).some(p=>p!=='DH'):!a[role]?.G)continue;
    let rec=acc.get(id);
    if(!rec){
     rec={id,name:s.names?.[id]||O.by(w,id)?.name||('#'+id),teams:new Set(),years:new Set(),pos:new Set(),war:0,wPA:0,wObp:0,wSlg:0,wO:0,wEra:0,raw:counts?Object.fromEntries(counts.map(k=>[k,0])):{GS:0,Plays:0,E:0,OAA:0,DRS:0,ARM:0,DP:0,CAT:0,tracked:false}};
     acc.set(id,rec);
    }
    rec.teams.add(team);rec.years.add(s.year);
    if(s.names?.[id])rec.name=s.names[id];
    for(const pos of Object.keys(a.field||{}))if(role!=='field'||pos!=='DH')rec.pos.add(pos);
    if(counts){
     for(const k of counts)rec.raw[k]+=a[role][k]||0;
     if(lg&&role==='bat'&&a.bat.PA>0&&lg.obp>0&&lg.slg>0){rec.wPA+=a.bat.PA;rec.wObp+=a.bat.PA*lg.obp;rec.wSlg+=a.bat.PA*lg.slg}
     if(lg&&role==='pitch'&&a.pitch.O>0&&lg.era>0){rec.wO+=a.pitch.O;rec.wEra+=a.pitch.O*lg.era}
     if(war)rec.war+=war(id,a,team)[role]||0;
    }else{
     const ft=Season.fieldTotals(a.field);
     rec.raw.GS+=ft.GS||0;rec.raw.Plays+=ft.Plays||0;rec.raw.E+=ft.E||0;
     if(ft.OAA!=null){rec.raw.OAA+=ft.OAA;rec.raw.tracked=true}
     if(ft.DRS!=null){rec.raw.DRS+=ft.DRS;rec.raw.tracked=true}
     for(const k of ['ARM','DP','CAT'])rec.raw[k]+=Object.values(a.field).reduce((sum,y)=>sum+(y[k]||0),0);
    }
   }
  }
 }
 const rows=[];
 for(const rec of acc.values()){
  if(qualified&&role!=='field'&&(role==='bat'?rec.raw.PA<200:rec.raw.O<150))continue;
  const x=role==='field'?{...rec.raw,OAA:rec.raw.tracked?rec.raw.OAA:null,DRS:rec.raw.tracked?rec.raw.DRS:null}:Season.rates(rec.raw,role);
  if(role==='pitch'){
   x.IP=x.O;for(const k of ['K','BB'])x[k+'/9']=x.O?x[k==='K'?'SO':'BB']*27/x.O:null;
   x['ERA+']=rec.wO>0?mlbPlus6(x,{era:rec.wEra/rec.wO},true):null
  }else if(role==='bat'){
   x['OPS+']=rec.wPA>0?mlbPlus6(x,{obp:rec.wObp/rec.wPA,slg:rec.wSlg/rec.wPA},false):null
  }
  if(role!=='field')x.WAR=rec.war;
  const tList=[...rec.teams];
  const teamTag=tList.length>2?tList.slice(0,2).map(code).join('/')+'+'+(tList.length-2):tList.map(code).join('/');
  const pos=[...rec.pos].slice(0,3).join('/')||(role==='pitch'?'P':'DH');
  rows.push({id:rec.id,name:rec.name,x,teamTag,years:rec.years.size,mine:rec.teams.has(w.me),pos});
 }
 rows.sort((a,b)=>{let u=a.x[key],v=b.x[key];return (u==null&&v==null?0:u==null?1:v==null?-1:(asc6?u-v:v-u))||Number(a.id)-Number(b.id)});
 const body=rows.map((r,i)=>'<tr class="'+(all&&r.mine?'focus6':'')+'">'+cells6([btn('p'+r.id,r.name,'team6')+'<small>'+(i+1)+'　'+esc(r.teamTag)+' · '+r.years+' 季 · '+esc(r.pos)+'</small>',...columns.map(k=>'<span class="'+(key===k?'sel6':'')+'">'+metric6(k,r.x[k])+'</span>')])+'</tr>').join('');
 return '<div class="flex"><small>生涯累積（涵蓋 '+seasonCount+' 季）· '+rows.length+' 人　點欄位排序，左右滑動看完整數據</small>'+(role==='field'?'':btn('s-qual',qualified?'顯示全部':'只看達生涯門檻（200 PA / 50 IP）','ghost'))+'</div>'+
 (rows.length?table6(['球員',...columns.map(k=>btn('s-sort-'+k,k+(k===key?(asc6?' ↑':' ↓'):''),'sort6'))],body):'<p class="empty6">'+(qualified?'尚無符合生涯門檻的球員。':'尚無大聯盟出賽紀錄。推進日曆後，這裡會累積生涯數據。')+'</p>')+
 '<small>生涯累積僅統計本存檔內已進行的大聯盟例行賽。比率數據與 OPS+／ERA+ 皆依各季打席／投球局數跨季加權計算。</small>'
}
function statsPage(){
 const s=selectedSeason(),stat=view==='stats',careerMode=stat&&boardYear==='CAREER',chosen=boardClub==='ALL'?'ALL':s.byTeam[boardClub]?boardClub:s.byTeam[w.me]?w.me:s.manager,t=chosen==='ALL'?s.manager:chosen;
 const years=[w.year,...Object.keys(w.archive).map(Number).sort((a,b)=>b-a)];
 const yearOptions=[...(stat?[['CAREER','生涯累積']]:[]),...years.map(y=>[y,y+' 球季'])];
 const switcher='<div class="flex"><h2>'+(stat?'球員數據':'戰績與賽程')+'</h2><div class="actions controls6">'+sel(yearOptions,'year6')+sel([...(stat?[['ALL','全聯盟']]:[]),...Object.keys(s.byTeam).map(id=>[id,(id===w.me?'★ ':'')+(s.clubNames?.[id]||teamName(id))])],'club6')+'</div></div>';
 const mode=stat?stat6:section6;
 const options=stat?{bat:'打擊',pitch:'投球',field:'守備'}:{division:'分區排名',all:'全聯盟',schedule:'逐場戰報與賽程'};
 let body='';
 if(stat)body=careerMode?stats6Career(chosen,stat6):stats6(s,chosen,stat6);
 else if(mode==='schedule')body=schedule6(s,t);
 else if(mode==='all')body=standings6(s,t,Season.order(s),'全聯盟排名');
 else body=[division6(t),...Object.keys(Season.groups(s)).filter(k=>k!==division6(t))].map(k=>standings6(s,t,members6(s,k),k)).join('');
 return switcher+(chosen==='ALL'||careerMode?'':hero6(s,t))+'<section class="panel report6"><div class="actions">'+Object.entries(options).map(([k,v])=>btn('s-view-'+k,v,mode===k?'active':'')).join('')+'</div>'+body+'</section>'
}
function statsCommand(k){
 const [,op,v]=k.split('-');
 if(op==='box')return box6(Number(v));
 if(op==='sort'){const previous=sort6||({bat:'PA',pitch:'IP',field:'DRS'})[stat6];asc6=previous===v?!asc6:['ERA','WHIP','BB/9','E'].includes(v);sort6=v}
 if(op==='qual')qualified=!qualified;
 if(op==='team'){boardClub=v;view='stats';stat6='bat';sort6='';render();window.scrollTo(0,0);return}
 if(op==='view'){
  if(view==='stats'||view==='october'){stat6=v;sort6='';asc6=false;qualified=false}else section6=v
 }
 const old=document.querySelector('.grid6')?.scrollLeft||0;
 refresh6();if(op==='sort'&&document.querySelector('.grid6'))document.querySelector('.grid6').scrollLeft=old
}
function playerSeason(p){
 const s=w.season,a=Season.line(s,p),miss=s.usage[p.id]?.until,lg=mlbAvg6(s);
 let out=miss>w.day&&!winter()?'<p class="warn">傷停中，預計還需 '+(miss-w.day)+' 天。</p>':'';
 if(!a)return out+'<p class="muted">本季尚無大聯盟出賽紀錄。</p>';
 for(const t of Object.keys(s.byTeam)){
  const row=s.byTeam[t].stats[p.id];if(!row)continue;
  for(const arm of [false,true]){
  if(!(arm?row.pitch:row.bat).G)continue;
  const x=arm?Season.rates(row.pitch,'pitch'):Season.rates(row.bat,'bat');
  const plus=mlbPlus6(x,lg,arm);
  out+='<div class="summary"><b>'+s.year+'　'+code(t)+'　'+(arm?'投球':'打擊')+' '+x.G+' 場</b>'+(arm?line('勝敗 / 投球局數',x.W+'–'+x.L+'　'+x.IP+' 局')+line('ERA / WHIP / ERA+',metric6('ERA',x.ERA)+' / '+metric6('WHIP',x.WHIP)+' / '+metric6('ERA+',plus))+line('三振 / 保送',x.SO+' / '+x.BB):line('打席 / 安打 / 全壘打 / 打點',[x.PA,x.H,x.HR,x.RBI].join(' / '))+line('AVG / OBP / SLG / OPS / OPS+',['AVG','OBP','SLG','OPS'].map(k=>metric6(k,x[k])).join(' / ')+' / '+metric6('OPS+',plus))+line('盜壘 / 盜壘失敗',x.SB+' / '+x.CS))+'</div>'
  }
 }
 return out
}
function playerCareerMetrics(p,role){
 const arm=role==='P',keys=arm?Season.PITCH_KEYS:Season.BAT_KEYS;
 const blank=()=>Object.fromEntries(keys.map(k=>[k,0]));
 const curRaw=blank(),carRaw=blank(),years=new Set(),teams=new Set();
 let seasonWar=0,careerWar=0,curW=0,curObp=0,curSlg=0,curEra=0,carW=0,carObp=0,carSlg=0,carEra=0;
 function merge(s,isCurrent){
  const lg=mlbAvg6(s);
  for(const t of Object.keys(s.byTeam||{})){
   const item=s.byTeam[t].stats?.[p.id],r=arm?item?.pitch:item?.bat;
   if(!item)continue;
   const val=war6(s)(p.id,item,t)[p.pos==='SP/DH'?(arm?'pitch':'bat'):'total']||0;
   if(r?.G||val){
    careerWar+=val;
    if(isCurrent)seasonWar+=val;
   }
   if(!r?.G)continue;
   years.add(s.year);teams.add(code(t));
   for(const k of keys){
    carRaw[k]+=r[k]||0;
    if(isCurrent)curRaw[k]+=r[k]||0;
   }
   if(lg){
    if(arm&&r.O>0&&lg.era>0){
     carW+=r.O;carEra+=r.O*lg.era;
     if(isCurrent){curW+=r.O;curEra+=r.O*lg.era}
    }else if(!arm&&r.PA>0&&lg.obp>0&&lg.slg>0){
     carW+=r.PA;carObp+=r.PA*lg.obp;carSlg+=r.PA*lg.slg;
     if(isCurrent){curW+=r.PA;curObp+=r.PA*lg.obp;curSlg+=r.PA*lg.slg}
    }
   }
  }
 }
 merge(w.season,true);
 for(const y of Object.keys(w.archive).reverse())if(+y>=(p.start??0)&&+y!==w.year){const s=TeamHall.archiveYear(w,y);if(s)merge(s,false)}
 const enrich=(raw,wt,obpSum,slgSum,eraSum)=>{
  const x=Season.rates(raw,arm?'pitch':'bat');
  if(arm){
   x['K/9']=raw.O?raw.SO*27/raw.O:null;
   x['BB/9']=raw.O?raw.BB*27/raw.O:null;
   x['HR/9']=raw.O?raw.HR*27/raw.O:null;
   x['ERA+']=wt>0?mlbPlus6(x,{era:eraSum/wt},true):null;
  }else{
   x['OPS+']=wt>0?mlbPlus6(x,{obp:obpSum/wt,slg:slgSum/wt},false):null;
  }
  return x;
 };
 return {
  role,
  season:{raw:curRaw,rates:enrich(curRaw,curW,curObp,curSlg,curEra),war:seasonWar},
  career:{raw:carRaw,rates:enrich(carRaw,carW,carObp,carSlg,carEra),war:careerWar,seasons:years.size,teams:[...teams]}
 }
}
function careerTable(p){
 const dual=p.pos==='SP/DH';
 const main=careerRole(p,p.r,dual);
 if(!dual)return main;
 const bat=careerRole(p,'B',true);
 return {html:bat.html+main.html,seasonWar:main.seasonWar+bat.seasonWar,careerWar:main.careerWar+bat.careerWar}
}
function careerRole(p,role,dual){
 let seasonWar=0,careerWar=0,wDen=0,wObp=0,wSlg=0,wEra=0;
 const arm=role==='P',rows=[],keys=arm?Season.PITCH_KEYS:Season.BAT_KEYS;
 const mlbTotals=Object.fromEntries(keys.map(k=>[k,0])),mlbYears=new Set(),mlbTeams=new Set();
 const cols=arm?
  ['年度','球隊','層級','G','GS','IP','BF','H','R','ER','HR','BB','SO','ERA','WHIP','ERA+']:
  ['年度','球隊','層級','G','PA','AB','H','2B','3B','HR','R','RBI','HBP','BB','SO','SB','CS','AVG','OBP','SLG','OPS','OPS+'];
 function add(s){
  const lg=mlbAvg6(s);
  for(const t of Object.keys(s.byTeam)){
   const item=s.byTeam[t].stats[p.id],r=arm?item?.pitch:item?.bat;
   if(!item)continue;
   const value=war6(s)(p.id,item,t)[dual?(arm?'pitch':'bat'):'total'];
   careerWar+=value;
   if(s===w.season)seasonWar+=value;
   if(!r?.G&&!value)continue;
   if(r?.G){
    mlbYears.add(s.year);mlbTeams.add(code(t));
    for(const k of keys)mlbTotals[k]+=r[k]||0;
    if(lg){
     if(arm&&r.O>0&&lg.era>0){wDen+=r.O;wEra+=r.O*lg.era}
     else if(!arm&&r.PA>0&&lg.obp>0&&lg.slg>0){wDen+=r.PA;wObp+=r.PA*lg.obp;wSlg+=r.PA*lg.slg}
    }
   }
   const x=Season.rates(r,arm?'pitch':'bat');
   x[arm?'ERA+':'OPS+']=mlbPlus6(x,lg,arm);
   rows.push({cells:[s.year,code(t),'MLB',metric6('WAR',value),...cols.slice(3).map(k=>metric6(k,k==='IP'?r.O:x[k]))],total:false})
  }
  for(const r of Object.values(s.farm?.[p.id]||{}).filter(r=>(r.role||p.r)===role).sort((a,b)=>b.l-a.l)){
   const z=Farm.rates(r),lg=s.minorAvg?.[r.l+role],plus=lg?(arm?z.era?Math.round(100*lg.era/z.era):null:Math.round(100*(z.obp/lg.obp+z.slg/lg.slg-1))):null;
   const stats=arm?[r.G,r.GS,Season.innings(r.O),r.n,r.h,r.R,r.ER,r.hr,r.bb,r.k,metric6('ERA',z.era),metric6('WHIP',(r.h+r.bb)*3/r.O)]:
    [r.G,r.n,z.ab,r.h,r.d,r.tr,r.hr,r.rbi==null?"—":r.R,r.rbi??"—",r.hbp??"—",r.bb,r.k,r.sb,r.cs,...[z.avg,z.obp,z.slg,z.ops].map(x=>metric6('OPS',x))];
   rows.push({cells:[s.year,code(r.t),Dynasty.levels[r.l],'—',...stats,plus??'—'],total:false})
  }
 }
 add(w.season);
 for(const y of Object.keys(w.archive).reverse())if(+y>=(p.start??0)&&+y!==w.year){const s=TeamHall.archiveYear(w,y);if(s)add(s)}
 cols.splice(3,0,'WAR');
 let summaryCard='';
 if(mlbTotals.G>0){
  const cx=Season.rates(mlbTotals,arm?'pitch':'bat');
  const k9=mlbTotals.O?mlbTotals.SO*27/mlbTotals.O:null;
  const careerPlus=wDen>0?mlbPlus6(cx,arm?{era:wEra/wDen}:{obp:wObp/wDen,slg:wSlg/wDen},arm):null;
  const kpiBox=(lbl,val,sub)=>'<div class="cStatBox"><small>'+lbl+'</small><b>'+esc(val)+'</b>'+(sub?'<span>'+esc(sub)+'</span>':'')+'</div>';
  summaryCard='<div class="careerSumCard"><div class="careerSumHead"><div><span class="head">MLB CAREER TOTALS</span><strong>生涯'+(dual?(arm?'投球':'打擊'):'')+'累積數據 · '+mlbYears.size+' 季</strong></div><small>'+esc([...mlbTeams].join(' · '))+'</small></div><div class="careerSumGrid">'+
   (arm
    ? kpiBox('生涯 WAR',metric6('WAR',careerWar),mlbTotals.G+' 場 · '+mlbTotals.GS+' 先發')+
      kpiBox('勝敗 / 救援',mlbTotals.W+'–'+mlbTotals.L,mlbTotals.SV+' 救援 · '+mlbTotals.HLD+' 中繼')+
      kpiBox('防禦率 ERA',metric6('ERA',cx.ERA),'WHIP '+metric6('WHIP',cx.WHIP)+' · ERA+ '+metric6('ERA+',careerPlus))+
      kpiBox('投球局數 IP',cx.IP,mlbTotals.SO+' 三振 · K/9 '+metric6('K/9',k9))
    : kpiBox('生涯 WAR',metric6('WAR',careerWar),mlbTotals.G+' 場 · '+mlbTotals.PA+' 打席')+
      kpiBox('安打 / 全壘打',mlbTotals.H+' 安',mlbTotals.HR+' 轟 · '+mlbTotals.RBI+' 打點')+
      kpiBox('打擊三圍',metric6('AVG',cx.AVG)+' / '+metric6('OBP',cx.OBP),'長打率 '+metric6('SLG',cx.SLG))+
      kpiBox('攻擊指數 OPS',metric6('OPS',cx.OPS),'OPS+ '+metric6('OPS+',careerPlus)+' · '+mlbTotals.BB+' 保送 · '+mlbTotals.SB+' 盜壘')
   )+'</div></div>';
  rows.push({
   total:true,
   cells:['生涯合計',mlbTeams.size+' 隊','MLB',metric6('WAR',careerWar),...cols.slice(4).map(k=>k==='ERA+'||k==='OPS+'?metric6(k,careerPlus):metric6(k,k==='IP'?mlbTotals.O:cx[k]))]
  });
 }
 const html='<h3>逐季'+(dual?(arm?'投球':'打擊'):'')+'成績</h3>'+summaryCard+(rows.length?table6(cols,rows.map(row=>'<tr'+(row.total?' class="careerTotalRow"':'')+'>'+cells6(row.cells.map(esc))+'</tr>').join(''))+
 '<p class="muted">'+(dual?'本表只列'+(arm?'投球':'打擊')+' WAR，總覽合計投打。':'')+'WAR 按球團分列，生涯合計僅計大聯盟例行賽。MLB 與農場皆按當季／同層級聯盟平均計算 OPS+／ERA+（100 為平均），生涯合計依打席／投球局數跨季加權。舊存檔未記錄的成績不回填。</p>':'<p class="muted">目前沒有出賽紀錄。</p>')
 return {html,seasonWar,careerWar}
}
