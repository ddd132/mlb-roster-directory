'use strict';
let board8='',filter8='',pos8='',sort8='future',offset8=0,players8=[],loading8=0,error8='';
function resetRecruit(){
 board8=Amateur.gate(w)||(!w.recruit.draftDone?'draft':!w.recruit.intlDone?'intl':'history');
 filter8=pos8=error8='';sort8='future';offset8=0
}
function recruitNotice(){
 if(w.dismissed||view==='recruit'||!Amateur.gate(w))return;
 $('top').insertAdjacentHTML('afterbegin','<div class="legacy6">日曆已暫停。請先完成'+(Amateur.gate(w)==='draft'?'新人選秀':'國際業餘簽約')+'，或委託球探處理。</div>')
}
const marketName=kind=>kind==='draft'?'新人選秀':'國際業餘簽約';
const pickLabel=(n,c=w.recruit.comp?.length||0,size=w.recruit.order.length,slot=null)=>{
 const s=slot||(typeof Amateur!=='undefined'&&Amateur.slots?Amateur.slots(w.recruit)[n-1]:null);
 if(s)return (s.comp?'首輪補償輪':'第 '+s.round+' 輪')+' · 總第 '+n+' 順位';
 return (n>size&&n<=size+c?'首輪補償輪':'第 '+(1+Math.floor((n-1-(n>size?c:0))/size))+' 輪')+' · 總第 '+n+' 順位';
};
function entrySummary(p){
 const e=p.entry;
 const slot=e.round?{round:e.round,comp:!!e.comp}:null;
 return '<div class="summary"><b>'+e.year+'　'+esc(code(e.team))+'　'+marketName(e.kind)+'</b>'+line(e.pick?pickLabel(e.pick,e.compCount||0,w.recruit.order.length,slot):'簽約金',money(e.price))+line('打擊 / 投球',e.hands.split('').join(' / '))+'</div>'
}
// Load signing classes on demand. Share requests between the board and lookup.
const classRequests8=new Map();
function loadClass8(y){
 if(d.classes[y]||y<1995||y>2026)return Promise.resolve();
 const first=y-(y-1995)%2;
 if(!classRequests8.has(first)){
  const job=dataFile('class-'+first).then(data=>{
   for(const k of [first,first+1]){
    if(!Array.isArray(data[k])||data[k].length!==2||!data[k].every(a=>Array.isArray(a)&&a.length))throw Error(k+' 年名單不完整')
   }
   Object.assign(d.classes,data)
  }).finally(()=>classRequests8.delete(first));
  classRequests8.set(first,job)
 }
 return classRequests8.get(first)
}
function ready8(y,intl){
 const loaded=k=>k<1995||k>2026||!!d.classes[k];
 return loaded(y)&&(!intl||loaded(y-1))
}
async function fetch8(y,intl){
 if(loading8===y)return;
 loading8=y;
 try{
  await Promise.all([loadClass8(y),intl&&loadClass8(y-1)]);error8=''
 }catch(e){error8=e.message}
 finally{loading8=0;if(view==='recruit'&&y===w.year)render()}
}
function lookup8(value){
 modal('查球員去向','<input id="find8" type="search" aria-label="查球員去向" placeholder="姓名或球員 ID" value="'+esc(value)+'" style="width:100%"><div id="hits8"></div>');
 const field=$('find8'),hits=$('hits8');
 let index=[],pending=true,failed=false;
 // Only fetch the historical classes when the GM opens this search.
 const drawHits=()=>{
  if(!field.isConnected||!$('dlg').open)return;
  const q=playerQuery(field.value);
  if(!q){hits.innerHTML='<p>搜尋全聯盟、自由市場、退休球員及歷屆國際新秀。</p>';return}
  const rows=[];
  for(const p of w.ps){
   if(!matchesPlayer(p,q))continue;
   const club=w.teams[p.t]?code(p.t)+' · ':'';
   const state=club+O.status[p.s]+(p.s==='M'?' '+farmLabel(p):'')+(p.r5?' · Rule 5 限制':'');
   rows.push([p.id,p.name,state,true])
  }
  for(const p of index){
   if(!matchesPlayer(p,q))continue;
   const y=p.year;
   const state=p.pro?'2009 年休季 · 自由市場':
     y>w.year?y+' 年國際簽約 · 尚未開放':
     (y===w.year||y===w.year-1)&&!w.recruit.intlDone?
      w.year+' 年國際簽約 · '+(Amateur.gate(w)==='intl'?(y<w.year?'可再次報價':'可報價'):'開市前'):
     y===w.year?y+' 年未簽約 · 若未入隊，隔年可再報價':y+' 年國際新秀 · 目前未入隊';
   rows.push([p.id,p.name,state,false])
  }
  rows.sort((a,b)=>Number(String(b[0])===q||playerQuery(b[1])===q)-Number(String(a[0])===q||playerQuery(a[1])===q));
  hits.innerHTML=(rows.length?rows.slice(0,30).map(([id,name,state,live])=>'<div class="line"><span>'+(live?btn('p'+id,name,'team6'):esc(name))+'<small> #'+id+'</small></span><b>'+esc(state)+'</b></div>').join(''):'')+
   (rows.length>30?'<p>共 '+rows.length+' 名，顯示前 30 名。請縮小搜尋範圍。</p>':'')+
   (pending?'<p>正在查詢歷屆國際名單…</p>':failed?'<p>部分年度載入失敗，請重新開啟查詢。</p>':!rows.length?'<p>目前存檔與歷屆國際名單都查無此人。</p>':'')
 };
 field.oninput=drawHits;field.focus();drawHits();
 const seen=new Set(w.ps.map(p=>p.id));
 if(!seen.has(547973))index.push({id:547973,name:'Aroldis Chapman',pro:true});
 let next=1995;
 async function readBlocks(){
  while(field.isConnected&&$('dlg').open&&next<=2025){
   const first=next;next+=2;
   try{
    await loadClass8(first);
    for(const year of [first,first+1])for(const [id,name] of Amateur.internationalRows(year,d.classes[year])){
     if(!seen.has(id)){index.push({id,name,year});seen.add(id)}
    }
   }catch{failed=true}
  }
 }
 Promise.all(Array.from({length:4},readBlocks)).then(()=>{pending=false;drawHits()})
}
function recruitPage(){
 if(!board8)resetRecruit();
 const a=w.recruit,intl=board8==='intl',current=Amateur.gate(w),ready=current===board8,
  done=intl?a.intlDone:a.draftDone,when=O.date(w.year,intl?a.intlDay:a.draftDay);
 const tabs=Object.entries({draft:'新人選秀',intl:'國際業餘簽約',history:'招募紀錄'}).map(([k,v])=>btn('r-view-'+k,v,k===board8?'active':'')).join('');
 const head='<div class="flex"><h2>'+w.year+'　選秀與簽約</h2><div class="actions recruitNav">'+tabs+'</div>'+btn('r-find','查球員去向','ghost')+'</div>';
 if(board8==='history')return head+records8();
 const myComp=(a.comp||[]).filter(t=>t===w.me).length;
 const myGain=(a.forfeits||[]).filter(f=>f.to===w.me).map(f=>'自 '+code(f.team)+' 轉入第 '+f.round+' 輪');
 const myLost=(a.forfeits||[]).filter(f=>f.team===w.me).map(f=>(f.to?'轉讓給 '+code(f.to)+' ':'失去')+'第 '+f.round+' 輪');
 const parts=[myComp?'獲得 '+myComp+' 支首輪補償籤':'',myGain.length?myGain.join('、'):'',myLost.length?myLost.join('、'):''].filter(Boolean);
 const qoNote=!intl&&parts.length?'本屆自由球員補償調整：'+parts.join('；')+'。':'';
 const my=a.order.indexOf(w.me)+1,n=a.opened?a.picks.length+1:my;
 const title=done?'本屆已結束':ready?(intl?'開放報價':a.opened?'輪到你選人':'選秀日'):'開放前球探報告';
 const detail=intl?International.mode(w.year)+' · 單筆可用 '+money(International.remaining(w,w.me)):'每隊 '+a.rounds+' 輪　·　'+(done?'已選 '+a.picks.length+' 人':a.opened?pickLabel(n):'首輪第 '+my+' 順位');
 const intro=(intl?poolPanel(a,ready):'')+'<div class="brief flex"><div><small>'+when+'　／　'+title+'</small><h2>'+detail+'</h2><p>'+(intl?'報價達開價才可競標。對手出價更高就會簽走球員，同額由你優先。':'依順位配發簽約金，選中即簽進農場。球探評估會有誤差。'+(qoNote?' '+qoNote:''))+'</p></div>'+
 (done?btn('r-view-history','查看招募紀錄'):!ready&&!current?btn('r-skip','推進至下一次招募'):ready?'<div class="actions">'+(!intl&&!a.opened?btn('r-open','開始選秀'):'')+btn('r-auto',intl?'委託球探簽約':'委託剩餘輪次')+(intl?btn('r-pass','結束報價'):'')+'</div>':'')+'</div>';
 const info='<details class="panel rules8"><summary>名單來源與遊戲規則</summary><p>1995 年首輪依歷史順序每隊取一席，缺席球團補在末尾。之後依上季戰績倒序。每隊每輪一席，2020 年 5 輪，其餘 20 輪。選秀使用當年紀錄，重複入選者一旦已簽約即排除。</p><p>國際市場以首次美職紀錄、年齡、出生地與簽約線索篩選，可能有缺漏或誤分，早年尤其明顯。2027 年起為模擬新秀。能力、潛力、守位、簽約金與日程均含估計。球探預算及人選影響判讀，其他球團依方針與需求選人。</p><p>2012 年前由球隊預算競標，2012–16 年超支另計稅費與後續限制，2017 年起採獨立硬上限。球團額度與開市日含估算。歷史國際新秀若未簽約且尚未入隊，隔年可再報價一次。落選或未簽球員日後仍可能以小聯盟合約補入。季末 Rule 5 另外處理。</p></details>';
 if(done)return head+intro+records8(board8)+info;
 if(!ready8(w.year,intl)){
  if(!error8)queueMicrotask(()=>fetch8(w.year,intl));
  return head+intro+'<div class="panel">'+(error8?esc(error8)+' '+btn('r-retry','重試'):'讀取本屆球員名單…')+'</div>'
 }
 players8=Amateur.pool(w,d,board8).map(p=>({...p,...Amateur.report(w,p)}));
 const positions=[...new Set(players8.map(p=>p.pos))].sort();
 const options=(pairs,current)=>pairs.map(([k,v])=>'<option value="'+esc(k)+'" '+(current===k?'selected':'')+'>'+esc(v)+'</option>').join('');
 return head+intro+'<section class="panel recruit8"><div class="tools8"><input id="query8" type="search" aria-label="搜尋新秀" placeholder="搜尋姓名或 ID" value="'+esc(filter8)+'"><select id="pos8" aria-label="篩選守位">'+options([['','全部守位'],...positions.map(k=>[k,k])],pos8)+'</select><select id="sort8" aria-label="新秀排序">'+options([['future','潛力優先'],['now','目前能力'],['age','年齡由小到大'],...(intl?[['ask','開價由低到高']]:[])],sort8)+'</select></div><div id="pool8">'+rows8()+'</div></section>'+info
}
function records8(kind){
 const rows=w.ps.filter(p=>p.entry&&(kind?p.entry.year===w.year&&p.entry.kind===kind:p.entry.team===w.me))
  .sort((a,b)=>b.entry.year-a.entry.year||a.entry.day-b.entry.day||a.entry.pick-b.entry.pick);
 const html=rows.map(p=>{
  const e=p.entry;
  return '<tr class="'+(e.team===w.me?'focus6':'')+'">'+cells6([btn('p'+p.id,p.name,'team6')+Retention.badge(p)+'<small>'+e.year+'　'+esc(p.pos)+'</small>',code(e.team),e.pick?'#'+e.pick:'國際',money(e.price),esc(code(p.t))+' '+esc(O.status[p.s]),p.age,M.report(w,p).overall])+'</tr>'
 }).join('');
 return '<section class="panel"><h3>'+(kind?'本屆全聯盟結果':'本隊歷年簽約')+'　·　'+rows.length+' 人</h3>'+(rows.length?table6(['球員','簽約球隊','順位','簽約金','現況','年齡','球探'],html):'<p>尚無招募紀錄。</p>')+'</section>'
}
function rows8(){
 const intl=board8==='intl',a=w.recruit,show=Amateur.gate(w)===board8&&(intl||a.opened);
 const q=playerQuery(filter8),list=players8.filter(p=>(!pos8||p.pos===pos8)&&matchesPlayer(p,q))
   .sort((a,b)=>(['age','ask'].includes(sort8)?a[sort8]-b[sort8]:b[sort8]-a[sort8])||b.now-a.now||a.id-b.id);
 offset8=Math.max(0,Math.min(Math.ceil(list.length/30)-1,offset8));
 const body=list.slice(30*offset8,30*offset8+30).map(p=>'<tr>'+cells6([btn('r-info-'+p.id,p.name,'team6')+'<small>'+esc(p.pos)+'　'+p.age+' 歲'+(p.returning?' · 再次報價':'')+'</small>','<b class="pill">'+p.future+'</b>',p.now,...(intl?[money(p.ask)]:[]),btn('r-info-'+p.id,show?(intl?'報價':'選入'):'評估','ghost'),esc(p.hands.split('').join(' / ')),intl?esc(p.source):p.id])+'</tr>').join('');
 return '<div class="flex"><small>'+list.length+' 人　·　點姓名看球探報告</small><div class="actions">'+(offset8?btn('r-prev','上一頁','ghost'):'')+'<small>'+(offset8+1)+' / '+Math.max(1,Math.ceil(list.length/30))+'</small>'+(30*(offset8+1)<list.length?btn('r-more','下一頁','ghost'):'')+'</div></div>'+
  (body?table6(['候選人','潛力','能力',...(intl?['開價']:[]),'操作','打 / 投',intl?'出生地':'ID'],body):'<p>沒有符合條件的新秀。</p>'+btn('r-find','查其他年份及已簽約球員','ghost'))
}
function scout8(id){
 const p=players8.find(p=>p.id===id),a=w.recruit,open=Amateur.gate(w)===board8;
 if(!p)return;
 let html='<p>'+esc(p.pos)+'　'+p.age+' 歲　·　打 / 投 '+esc(p.hands.split('').join(' / '))+'　·　#'+id+'</p><div class="summary">'+line('目前能力',p.now+' / 80')+line('球探預估潛力',p.future+'（約 '+Math.max(20,p.future-p.spread)+'–'+Math.min(80,p.future+p.spread)+'）')+line('預計起點',p.age>=21?'短期 A':'新人聯盟')+'</div>';
 if(p.estimated)html+='<p class="muted">年齡或守位含推估。</p>';
 if(p.intl){
  const cash=International.remaining(w,w.me);
  html+=line('出生地',p.source)+line(p.historical?'史實簽約金開價':'推估開價',money(p.ask))+line('剩餘額度',money(cash))+'<p>'+(p.verified?'有首年簽約線索':'依首次美職紀錄推估')+'。其他球團可能出價競爭，確認後即結算。</p>';
  if(open)html+=cash>=p.ask?'<label>簽約金（美元）<input id="bid8" type="number" min="'+p.ask+'" max="'+cash+'" step="1000" value="'+p.ask+'"></label>'+btn('r-bid-'+id,'預覽報價','go'):'<p class="warn">額度不足。</p>'
 }else if(open&&a.opened)html+='<p>'+pickLabel(a.picks.length+1)+'</p>'+btn('r-pick-'+id,'預覽選入','go');
 modal(p.name,html)
}
function recruitCmd(k){
 const [,op,v]=k.split('-');
 if(op==='find')return lookup8($(v==='trade'?'q9':'query8')?.value||'');
 if(op==='space')return move({op:'amateur',action:{market:'intl',op:'space',team:$('partner8').value,id:+$('out8').value,pay:+$('space8').value}});
 if(op==='info')return scout8(+v);
 if(op==='retry'){error8='';render();return}
 if(op==='view'){resetRecruit();board8=v;render();return}
 if(op==='skip')return move({op:'clock',days:(w.recruit.draftDone?w.recruit.intlDay:w.recruit.draftDay)-w.day});
 if(op==='more'||op==='prev'){offset8+=op==='more'?1:-1;$('pool8').innerHTML=rows8();return}
 if(!ready8(w.year,board8==='intl'))return problem(Error('請等待本屆名單載入，或按重試。'));
 const action={market:board8,op,id:+v,pay:op==='bid'?+$('bid8').value:0};
 const result=O.commit(w,d,{op:'amateur',action});
 const picks=result.ps.slice(w.ps.length).filter(p=>p.entry.team===w.me);
 candidate=result;
 modal('確認招募決定',(board8==='intl'?poolPanel(result.recruit,false,result):'')+'<p>'+esc(result.log[0][1])+'</p>'+(picks.length?'<div class="summary">'+picks.map(p=>line(p.name+' · '+p.pos,money(p.entry.price))).join('')+'</div>':'')+
 (op==='pass'?'<p>剩餘額度不保留，其他球團將完成簽約。</p>':'')+
 '<div class="actions">'+btn('yes','確認執行','go')+btn('cancel','取消')+'</div>')
}
document.addEventListener('input',e=>{
 if(!['query8','pos8','sort8'].includes(e.target.id))return;
 filter8=$('query8').value;pos8=$('pos8').value;sort8=$('sort8').value;offset8=0;$('pool8').innerHTML=rows8()
});
function poolPanel(a,ready,state=w){
 const t=state.me,y=state.year,I=International,b=I.cap(a,t),lim=I.limit(state,t),pen=state.teams[t].nextSanction;
 let text=line('已簽約支出',money(a.cash[t]));
 if(y>=2012)text+=line('計入額度 ／ 簽約金池',money(a.used[t])+' ／ '+money(b));
 if(y>=2012&&y<2017)text+=line('超支稅',money(a.tax[t]));
 if(Number.isFinite(lim))text+=line('本期單筆限制',money(lim));
 if(pen)text+=line('下期至 '+pen.through+' 年限制',money(pen.max)+(pen.exception?'，一次例外':''));
 if(ready&&I.fraction(y)){
  const players=my().filter(p=>p.s==='M'&&!p.pay&&!p.ext&&!p.r5).sort((a,b)=>b.grade-a.grade);
  const n=Math.floor((a.base[t]*I.fraction(y)-a.received[t])/250000);
  if(n&&players.length)text+='<details><summary>用農場球員換取額度 · 最多 '+money(n*250000)+'</summary>'+
   '<label>交易對象'+sel(a.order.filter(k=>k!==t).map(k=>[k,teamName(k)+' · '+money(I.cap(a,k)-a.used[k])]),'partner8')+'</label>'+
   '<label>送出球員'+sel(players.map(p=>[p.id,p.name+' · '+p.pos]),'out8')+'</label>'+
   '<label>換入額度'+sel(Array.from({length:n},(_,i)=>[(i+1)*250000,money((i+1)*250000)]),'space8')+'</label>'+btn('r-space','預覽額度交易')+'</details>'
 }
 return '<section class="panel">'+text+'</section>'
}
