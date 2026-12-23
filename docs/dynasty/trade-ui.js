'use strict';
const TradeUI=(()=>{
 let world,team='',give=[],get=[],down=[],marked=new Set(),side='get',offset=0,quote;
 const completed=new WeakSet(),size=24,level={A:'一軍',R:'40 人預備',M:'農場'};
 const filter=()=>({q:'',s:'',position:'',sort:'value'});
 let filters,retain=0;
 function reset(target){
  retain=0;world=w;team=target&&target!==w.me&&w.teams[target]?target:Object.keys(w.teams).find(t=>t!==w.me);
  give=[];get=[];down=[];marked=new Set();quote=null;side='get';offset=0;filters={get:filter(),give:filter()}
 }
 function ready(){return world===w&&tab==='T'&&view==='roster'}
 const rosterName=p=>level[p.s]+(p.s==='M'?' '+(Dynasty.levels[p.level]||''):'');
 const selected=p=>(p.t===w.me?give:get).includes(p.id);
 const options=(rows,current)=>rows.map(([id,name])=>'<option value="'+esc(id)+'" '+(id===current?'selected':'')+'>'+esc(name)+'</option>').join('');
 function mount(){
  if(world!==w)reset(team||peer);
  $('title').textContent='交易提案';
  const receipt=completed.has(w)?'<div class="review9 good9" role="status"><strong>交易完成</strong><p>'+esc(w.log[0][1])+'</p></div>':'';
  $('tradeDesk').innerHTML=receipt+btn('z-nav-desk','收到的交易提案 · '+w.exchange.offers.length)+'<div class="target9"><label>交易對象<select id="other">'+options(Object.keys(w.teams).filter(t=>t!==w.me).map(t=>[t,code(t)+' · '+teamName(t)]),team)+'</select></label>'+
   '<div><small>對方總經理 · '+policy[w.teams[team].policy]+'</small><strong>'+esc(M.board(w,team).gm.name)+'</strong></div></div>'+
   (winter()?'':'<label>我方留付送出球員本季年薪'+sel([[0,'不留付'],[25,'25%'],[50,'50%']],'retain28')+'</label>')+
   '<div class="pair9" id="selections9"></div><div id="vote9"></div><div id="chooser9"></div><div id="pool9"></div>';
  $('other').onchange=e=>{const outgoing=give;reset(e.target.value);give=outgoing;mount()};
  if($('retain28')){$('retain28').value=retain;$('retain28').onchange=e=>{retain=+e.target.value;refresh(true)}}
  chooser();refresh()
 }
 function chooser(){
  const f=filters[side];
  $('chooser9').innerHTML='<div class="switch9">'+btn('t-side-get','選擇換入 · '+code(team),side==='get'?'active':'')+btn('t-side-give','選擇送出 · '+code(w.me),side==='give'?'active':'')+'</div>'+
   '<div class="filter9"><input type="search" id="q9" aria-label="搜尋交易球員" placeholder="'+(side==='get'?'全聯盟搜尋姓名或 ID':'我方球員姓名或 ID')+'" value="'+esc(f.q)+'">'+
   '<select id="tier9" aria-label="名單層級">'+options([['','全部名單'],['A','一軍'],['R','40 人預備'],['M','農場新秀']],f.s)+'</select>'+
   '<select id="pos9" aria-label="交易守位">'+options([['','所有守位'],['P','投手'],['B','野手'],...['C','1B','2B','3B','SS','LF','CF','RF','OF','IF','DH'].map(k=>[k,k])],f.position)+'</select>'+
   '<select id="sort9" aria-label="交易排序">'+options([['value','對方估值'],['grade','球探評分'],['pay','年薪高到低'],['age','年齡小到大']],f.sort)+'</select></div>';
  for(const [key,id] of Object.entries({q:'q9',s:'tier9',position:'pos9',sort:'sort9'}))$(id).oninput=e=>{f[key]=e.target.value;offset=0;pool()}
 }
 function pool(keep=false){
  const f=filters[side],q=playerQuery(f.q),league=side==='get'&&!!q;
  const players=league?w.ps:O.club(w,side==='get'?team:w.me);
  const rows=players.filter(p=>(!league||(p.t!==w.me&&w.teams[p.t]))&&level[p.s]&&!p.r5&&(!f.s||f.s===p.s)&&(!f.position||p.r===f.position||p.pos===f.position||p.pos==='SP/DH'&&['B','DH','SP'].includes(f.position))&&
   matchesPlayer(p,q)).map(p=>({p,age:p.age,pay:p.pay,value:O.tradeGrade(w,p,league?p.t:team).total,grade:M.report(w,p).overall}));
  rows.sort((a,b)=>(f.sort==='age'?a.age-b.age:b[f.sort]-a[f.sort])||b.grade-a.grade||a.p.id-b.p.id);
  const pages=Math.max(1,Math.ceil(rows.length/size));
  offset=Math.max(0,Math.min(offset,pages-1));
  const old=keep?$('list9')?.scrollTop:0;
  const body=rows.slice(offset*size,(offset+1)*size).map(({p,value,grade})=>{
   const on=selected(p),c=O.contract(w,p);
   const termTxt=p.ext?' · 續 '+p.ext.years+' 年':c.years>1?' · 剩 '+c.years+' 年':c.years===1?' · 1 年':'';
   return '<div class="row9'+(on?' picked9':'')+'"><button class="person9" data-c="p'+p.id+'"><b>'+esc(p.name)+'</b>'+Retention.badge(p)+'<small>'+(league?esc(code(p.t)+' · '+teamName(p.t))+' · ':'')+esc(p.pos)+' · '+p.age+' 歲 · '+esc(rosterName(p))+'</small></button>'+
    '<div class="grade9"><b>'+grade+'</b><small>球探</small></div><div class="cost9"><b>'+value+' 分</b><small>'+money(p.pay)+termTxt+'</small></div>'+
    '<button class="'+(on?'active':'')+'" data-c="t-add-'+p.id+'" aria-pressed="'+on+'" aria-label="'+(on?'移除 ':'加入 ')+esc(p.name)+'">'+(on?'移除':'＋ 加入')+'</button></div>'
  }).join('');
  $('pool9').innerHTML='<div class="flex count9"><small>'+(league?'全聯盟換入 · ':'')+rows.length+' 人　·　對方估值與年薪</small><div class="actions">'+(offset?btn('t-back','上頁','ghost'):'')+'<small>'+(offset+1)+' / '+pages+'</small>'+(offset+1<pages?btn('t-more','下頁','ghost'):'')+'</div></div>'+
   (league?btn('r-find-trade','查球員去向（含不可交易球員）','ghost'):'')+
   '<div id="list9">'+(body||'<p>沒有符合條件的可交易球員。</p>')+'</div><p class="footnote">點姓名查看球員。Rule 5、指定讓渡及讓渡中球員不可交易。單人估值尚未計入守位需求與多人折價。</p>';
  if(old)$('list9').scrollTop=old
 }
 function packageCard(ids,t,label,incoming=false){
  const rows=ids.map(id=>O.by(w,id));
  return '<section><div class="flex"><strong>'+label+' · '+code(t)+'</strong><b>'+ids.length+' 人</b></div>'+
   (rows.map(p=>{
    const ownDraft=incoming&&O.personalRecruit(w,p),on=incoming&&marked.has(p.id);
    const markUI=incoming?(ownDraft?'<span class="picked35 markTag9">◆ 原生親選</span>':'<button class="markBtn9'+(on?' active':'')+'" data-c="t-mark-'+p.id+'" aria-pressed="'+on+'">'+(on?'◆ 親選球員':'☆ 標為親選')+'</button>'):'';
    return '<div class="chip9'+(incoming?' incoming9':'')+'"><button class="chipName9" data-c="p'+p.id+'">'+esc(p.name)+'<small>'+esc(p.pos)+' · '+esc(level[p.s])+'</small></button><button class="remove9" data-c="t-add-'+p.id+'" aria-label="從提案移除 '+esc(p.name)+'">×</button>'+markUI+'</div>'
   }).join('')||'<small>尚未選擇</small>')+
   (incoming&&rows.length?'<small class="markHint9">可選擇要歸檔為親選球員的換入目標，打算裁掉者免選。</small>':'')+
   '<div class="sum9">年薪 '+money(rows.reduce((sum,p)=>sum+p.pay,0))+'</div></section>'
 }
 function planHTML(plan){
  const row=(k,b,a)=>line(k,b+' → '+a);
  return '<h3>'+esc(code(plan.t))+'　名單與預算</h3>'+row('一軍 / 40 人',plan.c.n+' / '+plan.c.n40,plan.n+' / '+plan.n40)+
   row('本季餘額',money(plan.c.free),money(plan.free))+row('下季預估餘額',money(plan.next.free),money(plan.later))+
   plan.down.map(p=>line('下放',p.name)).join('')+plan.up.map(p=>line(p.s==='M'?'加入 40 人並升上一軍':'升上一軍',p.name)).join('')
 }
 function voteHTML(){
  quote=null;
  if(!winter()&&O.date(w.year,w.day).slice(5)>'07-31')return '<p class="legacy6">已過 7 月 31 日交易截止日，休季可再提案。</p>';
  if(!give.length||!get.length)return '<p class="guide9">雙方都可加入多名球員。先選球員，再切換另一側組合報價。</p>';
  try{quote=O.deal(w,give,get,{team,down,retain})}catch(e){return '<p class="legacy6">'+esc(e.message)+'</p>'}
  const z=quote,gap=z.b+z.margin-z.a;
  down=z.mine.down.map(p=>p.id);
  const verdict=z.yes?'對方願意接受':z.errors.length?'需要調整提案':'還差 '+gap+' 分';
  const adjustments=z.mine.down.map((p,i)=>'<label>我方下放人選<select data-drop="'+i+'">'+options(z.mine.choices[i].map(q=>[q.id,q.name+' · '+q.pos]),p.id)+'</select></label>').join('');
  return '<div class="review9 '+(z.yes?'good9':'')+'"><div class="flex"><div role="status"><strong>'+verdict+'</strong><small>我方報價 '+z.a+' 分　·　門檻 '+(z.b+z.margin)+' 分</small></div>'+
   '<button data-c="t-preview" class="go" '+(z.yes?'':'disabled')+'>預覽交易</button></div>'+
   (z.cash?line('本季我方留付',money(z.cash)):'')+z.errors.map(s=>'<p class="warn">'+esc(s)+'</p>').join('')+adjustments+
   '<details><summary>查看估值和雙方名單變動</summary>'+z.reasons.map(r=>line(r.label,(r.delta>0?'+':'')+r.delta)).join('')+
    line('對方送出估值 / 談判加價',z.b+' / +'+z.margin)+planHTML(z.mine)+planHTML(z.rival)+'</details></div>'
 }
 function refresh(keep=false){
  $('num').innerHTML=(get.length||give.length)?btn('t-clear','清空提案','ghost'):'';
  $('selections9').innerHTML=packageCard(give,w.me,'送出')+packageCard(get,team,'換入',true);
  const open=$('vote9').querySelector('details')?.open;
  $('vote9').innerHTML=voteHTML();
  if(open&&$('vote9').querySelector('details'))$('vote9').querySelector('details').open=true;
  $('vote9').onchange=e=>{if(e.target.hasAttribute('data-drop')){down[+e.target.dataset.drop]=+e.target.value;refresh(true)}};
  pool(keep)
 }
 function toggle(id){
  const p=O.by(w,id);
  if(!p||!w.teams[p.t]||!level[p.s]||p.r5)throw Error('這名球員無法加入提案。');
  if(p.t!==w.me&&p.t!==team){
   if(get.length&&!confirm('改與「'+teamName(p.t)+'」交易？將移除「'+teamName(team)+'」的 '+get.length+' 名換入球員，保留我方送出名單。'))return;
   team=p.t;get=[id];down=[];marked=new Set();side='get';offset=0;filters.get=filter();
   if($('dlg').open)close();
   mount();return
  }
  const list=p.t===w.me?give:get,i=list.indexOf(id);
  if(i<0)list.push(id);else{list.splice(i,1);if(p.t!==w.me)marked.delete(id)}
  down=[];if($('dlg').open)close();refresh(true)
 }
 function openPreview({team:targetTeam,give:giveIds,get:getIds,down:dropIds=[],retain:keepPct=0,markSet,fromDesk=false,dealQuote}){
  const z=dealQuote||O.deal(w,giveIds,getIds,{team:targetTeam,down:dropIds,retain:keepPct});
  if(!z?.yes)throw Error(z?.errors?.[0]||'對方拒絕，請提高籌碼');
  const build=()=>{
   const next=O.commit(w,d,{op:'trade',team:targetTeam,give:giveIds,get:getIds,down:dropIds,retain:keepPct,mark:[...markSet]});
   candidate=next;if(!fromDesk)completed.add(next);return next
  };
  const next=build();
  const selectable=z.incoming.filter(p=>!O.personalRecruit(w,p));
  const summaryText=()=>{
   const count=selectable.filter(p=>markSet.has(p.id)).length;
   return count?'已標記 '+count+' / '+selectable.length+' 人為親選交易（成交後歸入「親選球員」並顯示 ◆ 親選交易 標誌）':'未標記親選球員（只勾選想留下的目標，打算裁掉者免勾；成交後仍可在球員頁補標）'
  };
  const group=(title,items)=>'<h3>'+title+'</h3>'+items.map(p=>line(p.name+' · '+p.pos,money(p.pay))).join('');
  const incomingHTML='<h3>我方換入</h3><div id="tradeIncoming9">'+z.incoming.map(p=>{
   const ownDraft=O.personalRecruit(w,p),on=markSet.has(p.id);
   return '<div class="tradePickRow9'+(on||ownDraft?' marked9':'')+'"><div class="tradePickInfo9"><b>'+esc(p.name)+' · '+esc(p.pos)+'</b><small>'+money(p.pay)+' · '+esc(rosterName(p))+'</small></div>'+
    (ownDraft?'<span class="picked35">◆ 原生親選</span>':'<label class="tradeMarkLabel9"><input type="checkbox" data-trade-mark="'+p.id+'"'+(on?' checked':'')+'><span>◆ 標為親選</span></label>')+'</div>'
  }).join('')+'</div>'+(selectable.length?'<p class="tradeMarkSummary9" id="tradeMarkSummary9">'+esc(summaryText())+'</p>':'');
  modal('確認交易　'+giveIds.length+' 換 '+getIds.length,
   Retention.warning(next)+'<p>'+esc(teamName(targetTeam))+' 同意提案，球員合約與年資將隨交易移轉。</p>'+
   group('我方送出',z.out)+'<hr>'+incomingHTML+
   '<div class="summary">'+planHTML(z.mine)+'</div><div class="summary">'+planHTML(z.rival)+'</div>'+
   '<div class="actions">'+btn('yes','確認執行','go')+btn('cancel','返回調整')+'</div>');
  const box=$('tradeIncoming9');
  if(box)box.onchange=e=>{
   const input=e.target;if(!input.hasAttribute('data-trade-mark'))return;
   const pid=+input.dataset.tradeMark;
   if(input.checked)markSet.add(pid);else markSet.delete(pid);
   input.closest('.tradePickRow9')?.classList.toggle('marked9',input.checked);
   build();
   if($('tradeMarkSummary9'))$('tradeMarkSummary9').textContent=summaryText();
   if(!fromDesk&&ready())$('selections9').innerHTML=packageCard(give,w.me,'送出')+packageCard(get,team,'換入',true)
  }
 }
 function previewTrade(){
  if(!quote?.yes)return;
  openPreview({team,give,get,down,retain,markSet:marked,fromDesk:false,dealQuote:quote})
 }
 function previewOffer(o){
  openPreview({team:o.team,give:o.give,get:o.get,markSet:new Set(),fromDesk:true})
 }
 function cmd(k){
  if(!ready())return;
  const [,op,v]=k.split('-');
  if(op==='preview')return previewTrade();
  if(op==='add')return toggle(+v);
  if(op==='mark'){
   const id=+v,p=O.by(w,id);
   if(get.includes(id)&&p&&!O.personalRecruit(w,p)){if(marked.has(id))marked.delete(id);else marked.add(id);refresh(true)}
   return
  }
  if(op==='clear'){give=[];get=[];down=[];marked=new Set();refresh(true);return}
  if(op==='side'){side=v;offset=0;chooser();pool();return}
  if(op==='more'||op==='back'){offset+=op==='more'?1:-1;pool()}
 }
 function fromPlayer(p){
  close();view='roster';
  const own=p.t===w.me;
  if(world!==w||!own&&p.t!==team)reset(own?peer:p.t);
  if(!selected(p))(own?give:get).push(p.id);
  down=[];side=own?'get':'give';offset=0;
  jump('T');render();$('tabs').scrollIntoView({block:'start'})
 }
 function counter(o){
  close();view='roster';reset(o.team);give=o.give.slice();get=o.get.slice();
  jump('T');render();$('tabs').scrollIntoView()
 }
 return {counter,fromPlayer,previewOffer,reset,mount,ready,selected,cmd}
})();
