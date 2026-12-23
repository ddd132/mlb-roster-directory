const O=Office,$=id=>document.getElementById(id),esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),money=n=>(n<0?'−':'')+'$'+Math.abs(n).toLocaleString('en-US'),short=n=>(n<0?'−':'')+'$'+(Math.abs(n)/1000000).toFixed(2)+'M';
const line=(k,v)=>'<div class="line"><span>'+esc(k)+'</span><b>'+esc(v)+'</b></div>',btn=(k,v,cl='')=>'<button class="'+cl+'" data-c="'+k+'">'+esc(v)+'</button>',sel=(arr,id)=>'<select id="'+id+'">'+arr.map(([v,n])=>'<option value="'+esc(v)+'">'+esc(n)+'</option>').join('')+'</select>';
function playerQuery(value){
 const q=String(value).normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/[\s.,'’\-]+/g,'');
 if(['一朗','鈴木一朗','铃木一朗','イチロー'].includes(q))return 'ichiro';
 const alias={達比修有:'yudarvish',山本由伸:'yamamoto',陳偉殷:'weiyinchen',鈴木誠也:'seiyasuzuki',松井秀喜:'hidekimatsui'};if(Object.hasOwn(alias,q))return alias[q];
 return q==='大谷'?'ohtani':q==='大谷翔平'?'shoheiohtani':q==='adolischapman'?'aroldischapman':q
}
function matchesPlayer(p,q){
 return !q||playerQuery(p.name).includes(q)||String(p.id).includes(q)
}
let imported=null;
let w,d,tab='A',page=0,current,candidate,undo=null;
const tabs={A:'一軍',R:'40 人',M:'農場',P:'親選球員',K:'重點培養',I:'傷兵',N:'新秀榜',C:'合約',F:'自由市場',J:'國際自由球員',T:'交易',W:'讓渡',V:'Rule 5'};
const policy={win:'即戰力優先',balance:'均衡經營',build:'重建養成'};
const teamName=t=>t==='RET'?'已退休':w.teams[t]?.name||'自由市場',my=()=>O.club(w),winter=()=>w.phase==='winter',code=t=>franchiseCode(t,w?.year);
function franchiseCode(t,y){
 if(t==='MON'&&y>=2005)return 'WSH';
 if(t==='FLO'&&y>=2012)return 'MIA';
 if(t==='CAL'&&y>=1997)return y>=2005?'LAA':'ANA';
 if(t==='TBA')return y>=2008?'TB':'TBD';
 if(t==='OAK'&&y>=2025)return 'ATH';
 return O.codes[t]||t
}
const october=()=>w.phase==='postseason';
const day=()=>october()?w.year+' 年季後賽':winter()?w.year+' 年休季':O.date(w.year,w.day);
const modal=(name,content)=>{$('subject').textContent=name;$('body').innerHTML=content;$('error').textContent='';if(!$('dlg').open)$('dlg').showModal();$('dlg').scrollTop=0};
const close=()=>$('dlg').close();
function kpi(name,val,label,frac){return '<div class="summary"><small>'+name+'</small><b>'+esc(val)+'</b><div class="track"><i class="'+(frac>1?'hot':'')+'" style="width:'+Math.max(0,Math.min(100,frac*100))+'%"></i></div><small>'+esc(label)+'</small></div>'}
function render(){
 const a=O.info(w),f=O.future(w),r=O.rules(w.year,w.day),own=my(),tm=w.teams[w.me];
 const warn=own.filter(p=>p.s==='R'&&O.canDown(w,p)),danger=own.filter(p=>p.s==='D'||p.s==='W'),count=own.filter(p=>O.eligible(p,w.year)).length;
 let task='',action='';
 const room=a.n40+own.filter(p=>p.s==='I'&&p.ilType===60).length-40;
 if(october()){task='季後賽期間凍結名單，仍可與本隊球員提前續約。';action=btn('z-nav-october','查看季後賽','go')}
 else if(winter()){task='休季決策　｜　'+count+' 名未受保護球員符合 Rule 5 條件。先處理仲裁和保護，再進入新球季。';action=btn('tabV','查看名單')}
 else if(w.day+1>=r.len&&room>0){task='季末將恢復 60 天 IL 的 40 人資格，請先騰出 '+room+' 個名額。';action=btn('tabR','檢查 40 人名單')}
 else if(w.day===0&&warn.length){task='有 '+warn.length+' 人不能直接下放。請先處理 '+warn[0].name+' 的去留。';action=btn('p'+warn[0].id,'處理球員')}
 else if(a.n>r.limit||w.year===1995&&w.day<=20&&a.n>25){task='5 月 15 日縮編　｜　需移出 '+(a.n-25)+' 名球員。下放保留 40 人資格，DFA 將立即騰出名額。';if(w.year!==1995)task='目前登錄超額，請先調整名單。';action=btn('trim','預覽教練團建議')}
 else if(danger.length){task=danger.length+' 名球員等待讓渡處理。';action=btn('tabW','查看讓渡')}
 else if(a.n<Math.min(24,r.limit)){task='登錄未達本版推進門檻 24 人。';action=btn('fill','預覽必要補人')}
 else{task='40 人名單中有 '+own.filter(p=>O.pendingFA(w,p)).length+' 人可能在季末取得自由球員資格。';action=btn('checkFA','檢查合約')}
 if(Season.expansionDue(w)){task='擴編選秀｜下一季將有 30 隊，直接開季將自動提交保護名單。';action=btn('z-nav-expansion','選擇保護球員','go')}
 $('top').innerHTML='<div class="flex club"><div class="actions"><div class="badge">'+esc(code(w.me))+'</div><div><h2>'+esc(tm.name)+'</h2><div class="muted">'+day()+'　·　'+policy[tm.policy]+'</div></div></div><div class="actions">'+(october()?(view==='october'?'':btn('z-nav-october','進入季後賽','go')):Amateur.gate(w)?btn('z-nav-recruit',Amateur.gate(w)==='draft'?'進入選秀會':'國際業餘簽約','go'):winter()?btn('next','結算並進入 '+(w.year+1)+' 球季','go'):btn('day','＋1 天')+btn('week','＋7 天')+btn('end','推進至季末','go'))+'</div></div>'+
 '<div class="kpis">'+kpi(winter()?'休季前留隊登錄':'大聯盟登錄',winter()?a.n:a.n+' / '+r.limit,'投手 '+a.pitch+' 人　野手 '+(a.n-a.pitch)+' 人',a.n/r.limit)+kpi('40 人名單',a.n40+' / 40','剩餘 '+(40-a.n40)+' 個名額',a.n40/40)+kpi(winter()?'次季薪資估算':'本季名目年薪',short(winter()?f.pay:a.pay),'球團預算 '+short(winter()?f.budget:a.budget),winter()?f.pay/f.budget:a.pay/a.budget)+kpi(winter()?'次季預估餘額':'可動用預算',short(winter()?f.free:a.free),'以美元計價　M 為百萬',winter()?f.free/f.budget:a.free/a.budget)+'</div><div class="task flex"><strong>'+esc(task)+'</strong>'+action+'</div>';
 $('side').innerHTML='<section class="panel"><div class="head">BASEBALL OPERATIONS</div><h3>球團方針</h3>'+line('養成及照護支出',money(a.dev))+line('本季留付薪資',money(tm.dead[0]))+line('選秀淨費用',money(tm.fees))+btn('plan','調整經營方針','go')+'<p class="footnote">你決定預算和球員去留，教練團依方針安排訓練及出賽。</p></section>'+
 '<section class="panel"><h3>未來薪資</h3>'+a.sums.slice(1).map((x,i)=>line((w.year+i+1)+' 已保障',money(x))).join('')+'<hr>'+line('次年含控管與仲裁',money(f.pay))+'<p class="footnote">未確認年限的歷史薪資只計一年。估算依年資與表現調整。低於 24 人可超支登錄自家球員，赤字會限制新約。</p></section>'+
 '<section class="panel"><h3>異動紀錄</h3>'+w.log.slice(0,5).map(([dt,msg])=>'<div class="log"><small>'+esc(dt)+'</small>'+esc(msg)+'</div>').join('')+btn('log','全部紀錄')+(undo?btn('undo','復原上一個決定'):'')+'</section>';
 draw();render5();renderSeason();recruitNotice();Retention.banner();
 if(winter()&&view==='roster'&&w.ps.some(q=>q.s==='F'&&q.basis==='internationalFA'))$('top').insertAdjacentHTML('beforeend',btn('tabJ','國際職業自由球員 · 立即報價','go'))
}
function draw(){
 $('tabs').innerHTML=Object.entries(tabs).map(([k,v])=>btn('tab'+k,v,k===tab?'active':'')).join('');
 $('tradeDesk').hidden=tab!=='T';
 $('order').hidden=tab==='N';
 const contracts=$('contractFilter');
 contracts.hidden=tab!=='C';
 const faOption=contracts.querySelector('[value="fa"]');
 faOption.hidden=faOption.disabled=winter();
 if(winter()&&contracts.value==='fa')contracts.value='';
 const scope=tab==='C'?contracts.value:'';
 if(tab==='N')return prospectBoard();
 if(tab==='T'){TradeUI.mount();return}
 const q=playerQuery($('q').value),r=$('role').value,k=$('order').value;
 const all=w.ps.filter(p=>{switch(tab){
 case 'J':return p.s==='F'&&p.basis==='internationalFA';case 'F':return p.s==='F';case 'W':return p.s==='W'||p.s==='D'&&p.t===w.me;case 'V':return O.eligible(p,w.year)&&(winter()||p.t===w.me);
 case 'P':return O.personal(w,p)&&Retention.filter(p);
 case 'K':return p.t===w.me&&p.focusTeam===w.me;
 case 'R':return p.t===w.me&&O.forty(p);
 case 'C':return scope==='fa'?O.pendingFA(w,p):p.t===w.me&&(O.forty(p)||!scope&&(p.pay>0||!!p.ext));
 default:return p.t===w.me&&p.s===tab
 }});
 const grades=new Map(),rating=p=>{if(!grades.has(p.id))grades.set(p.id,M.report(w,p).overall);return grades.get(p.id)};
 const terms=new Map(),termOf=p=>{if(!terms.has(p.id))terms.set(p.id,O.contract(w,p));return terms.get(p.id)};
 const rows=all.filter(p=>matchesPlayer(p,q)&&(!r||p.r===r||p.pos==='SP/DH')).sort((a,b)=>(tab==='V'?Number(b.t===w.me)-Number(a.t===w.me):0)||(k==='grade'?rating(b)-rating(a):k==='term'?termOf(b).years-termOf(a).years:['age','opts'].includes(k)?a[k]-b[k]:b[k]-a[k])||a.id-b.id);
 const max=Math.max(1,Math.ceil(rows.length/40));page=Math.max(0,Math.min(page,max-1));
 $('num').textContent=rows.length+' 名球員';$('title').textContent=tabs[tab]+'名單';
 $('guide').textContent=({J:'國際職業球員於赴美前一個休季開放。點姓名報價，再到交易與競標查看回覆。已簽約者不重複出現。',K:'從本隊球員頁開啟或取消重點培養。球員在目前層級優先出賽，仍受守位、傷停與休息限制。',I:'點球員姓名可提前續約，例行賽也可指定讓渡。傷兵不占一軍名額，60 天傷兵也不占 40 人名額。',A:'選擇球員處理下放、DFA 或續約。年資以整年加剩餘天數顯示。',R:'含一軍及 40 人預備。下放累計達 20 天才會消耗一個選擇權年度。',C:'直接檢視剩餘合約年數、預估 FA 年與次季薪資。休季可提出仲裁、續約或不續約。',M:'加入 40 人名單可以保護球員，也可點姓名提前低價綁定長約。評分為球探估值，不代表最終成就。',F:'可提出不限 7 年上限的多年期合約，到「交易與競標」查看回覆。簽約需有 40 人空位與預算。',V:winter()?'自家球員列在前方。保護想留下的球員，也能從其他球團選一人。':'目前列出自家季末可能被選走的球員。休季開放選人。',W:'讓渡期為兩個模擬日。開季第五天起會有其他球團釋出球員。'})[tab];
 if(tab==='A'&&w.phase==='season')$('guide').innerHTML=btn('z-nav-field',w.day===0?'安排開季先發':'安排先發野手','go')+'　'+$('guide').textContent;
 if(tab==='P')$('guide').innerHTML=Retention.board();
 if(['F','J'].includes(tab))$('guide').innerHTML+='<div>'+btn('z-nav-desk','追蹤競標 · '+w.exchange.bids.length)+'</div>';
 if(scope==='fa')$('guide').textContent='本季合約到期且尚未續約，預估持續登錄至季末可滿 6 年年資。點選姓名可查看合約。';
 if(tab==='C'&&winter()&&!scope){
  const suffix=' 合約期滿，進入自由市場';
  const departures=w.log.filter(([date,msg])=>date===w.year+' 冬季'&&msg.endsWith(suffix)).map(([,msg])=>msg.slice(0,-suffix.length));
  if(departures.length)$('guide').textContent+=' 本季合約期滿進入自由市場的球員有 '+departures.join('、')+'。';
 }
 if(w.phase==='season'&&['A','R','M'].includes(tab)){
  $('guide').innerHTML+='<div class="actions rosterTools">'+btn('fill','手動補滿名單','go')+'<small>自動補位優先：重點培養 ＞ 親選球員 ＞ 球探總評與 40 人預備；推進時不自動塞滿 40 人空位</small></div>'
 }
 if(tab==='W'&&w.phase==='season'){
  const pending=my().filter(p=>p.s==='D').length;
  if(pending)$('guide').innerHTML+='<div class="rosterTools">'+btn('waivePending','一鍵讓渡全部 DFA（'+pending+' 人）','warn')+'</div>'
 }
 const farm=['M','V','K','P'].includes(tab),contractTab=tab==='C',pickedTab=tab==='P';
 const optTag=p=>p.terms?.kind==='team'?' · 球團選':p.terms?.kind==='player'?' · 球員選':p.terms?.kind==='exit'?' · 跳脫':'';
 const payCell=p=>{
  if(p.s==='F')return money(O.ask(p,w,1,true));
  if(p.s==='X')return '—';
  const c=termOf(p);
  if(contractTab){
   const sub=p.ext?'次季 '+money(p.ext.pay):p.arb!=null?'仲裁 '+money(p.arb):'';
   return money(p.pay)+(sub?'<small class="termSub'+(p.ext?' long':'')+'">'+esc(sub)+'</small>':'')
  }
  const sub=p.ext?(c.years>p.ext.years?'剩 '+c.years+' 年（含續 '+p.ext.years+' 年）':'已續 '+p.ext.years+' 年 · '+money(p.ext.pay)):c.years>1?'剩 '+c.years+' 年'+optTag(p):p.arb!=null?'仲裁 1 年':c.years===1?'剩 1 年'+(O.pendingFA(w,p)?' · 季末 FA':''):'';
  return money(p.pay)+(sub?'<small class="termSub'+(p.ext||c.years>1?' long':'')+'">'+esc(sub)+'</small>':'')
 };
 const termCell=p=>{
  const c=termOf(p),long=!!p.ext||c.years>1,tag=optTag(p);
  const main=p.ext?(c.years>p.ext.years?'剩 '+c.years+' 年':'續約 '+p.ext.years+' 年'):c.years>0?'剩 '+c.years+' 年':'待續約';
  const sub=(p.ext&&c.years>p.ext.years?'含續約 '+p.ext.years+' 年'+tag+' · ':tag?tag.slice(3)+' · ':'')+c.fa+' FA';
  return '<span class="termBadge'+(long?' long':'')+'">'+esc(main)+'</span><small class="termSub">'+esc(sub)+'</small>'
 };
 const statusText=p=>{
  if(pickedTab&&p.t!==w.me)return p.s==='X'?'已退休':p.s==='F'?'自由球員':'現效力 '+code(p.t);
  if(p.s==='I')return p.ilType+' 天 IL';
  if(p.recommend&&['M','R'].includes(p.s))return '建議升遷';
  if(p.r5)return 'Rule 5';
  if(contractTab){
   const c=termOf(p);
   if(p.ext)return '已續約 '+p.ext.years+' 年';
   if(p.arb!=null)return '已仲裁';
   if(p.years>1)return '保障合約（剩 '+c.years+' 年）';
   return O.decision(p)
  }
  return p.s==='R'&&O.canDown(w,p)?'下放受限':O.status[p.s]
 };
 const heads=['球員',...(farm?['層級','規則五']:[]),'年齡','球探',...(pickedTab?['隊史 WAR']:[]),'年薪',...(contractTab?['合約年限']:[]),'年資','選擇權',contractTab?'目前狀態':'狀態','操作'];
 $('table').innerHTML='<thead><tr>'+heads.map((h,i)=>'<th>'+(['F','J'].includes(tab)&&i===3?'一年開價':h)+'</th>').join('')+'</tr></thead><tbody>'+rows.slice(page*40,page*40+40).map(p=>{
  const pWar=pickedTab?Retention.warOf(p):0;
  const levelCol=p.s==='X'?'退休':p.s==='F'?'FA':['A','I'].includes(p.s)?'MLB':farmLabel(p);
  const ruleCol=pickedTab&&p.t!==w.me?'已離隊':ruleLabel(p);
  const qoTag=p.s==='F'&&p.qo===w.year&&p.former?(w.year<2012?(p.former===w.me?'<small class="pill">本隊 Type '+p.faType+'</small>':p.faType==='A'?'<small class="warn">Type A · 簽約轉讓選秀權</small>':'<small class="pill">Type B · 原隊獲首輪補償</small>'):(p.former===w.me?'<small class="pill">本隊 QO</small>':'<small class="warn">QO · 簽約失選秀權</small>')):'';
  return '<tr data-id="'+p.id+'"><td><b>'+esc(p.name)+'</b>'+Retention.badge(p)+(p.focusTeam===w.me&&p.t===w.me?'<small class="pill">★ 重點培養</small>':'')+qoTag+(contractTab&&O.pendingFA(w,p)?'<small class="warn">季末可能成為 FA</small>':'')+'<small>'+esc(p.pos)+' · '+esc(code(p.t))+' · '+(p.pos==='SP/DH'?'二刀流':p.r==='P'?'投手':'野手')+'</small></td>'+(farm?cells6([levelCol,ruleCol]):'')+'<td>'+p.age+'</td><td><span class="pill">'+rating(p)+'</span></td>'+(pickedTab?'<td>'+(pWar>0?'+':'')+pWar.toFixed(1)+'</td>':'')+'<td>'+payCell(p)+'</td>'+(contractTab?'<td>'+termCell(p)+'</td>':'')+'<td>'+O.service(p)+'</td><td>'+p.opts+'</td><td>'+esc(statusText(p))+'</td><td>'+rowActions(p)+btn('p'+p.id,['F','J'].includes(tab)?'洽談':'管理','ghost')+tradeButton(p)+'</td></tr>'
 }).join('')+'</tbody>';
 $('pages').innerHTML=rows.length?'<small>第 '+(page+1)+' / '+max+' 頁</small><div class="actions">'+(page?btn('prev','上一頁'):'')+(page<max-1?btn('more','下一頁'):'')+'</div>':'<p>目前沒有符合條件的球員。</p>';
 $('scroll').scrollTop=0
}
function farmLabel(p){return Dynasty.levels[O.farmLevel(p)]}
function ruleLabel(p){
 if(p.r5)return '規則五限制中';
 if(O.forty(p)||p.s==='I')return '已受保護';
 if(p.s!=='M')return O.status[p.s];
 const n=O.rule5Years(p,w.year);
 return n===null?'簽約年不明':n?'還有 '+n+' 年':'已符合規則五'
}
function rowActions(p){
 if(p.t!==w.me||w.dismissed||october())return '';
 const button=(op,label,cl='go')=>btn('roster-'+op+'-'+p.id,label,cl);
 if(p.s==='M')return button('protect','加入 40 人');
 if(winter())return '';
 if(p.s==='D')return button('waive','一鍵讓渡','warn');
 if(!['A','R'].includes(p.s)||tab==='N'&&p.s==='A')return '';
 return (p.s==='R'?button('up','升上一軍'):'')+button('direct','一鍵讓渡','warn')
}
const outgoing={down:'下放小聯盟',dfa:'指定讓渡 DFA',direct:'一鍵讓渡',nontender:'不續約'};
function rosterAction(op,p){
 current=p;
 if(!['protect','up','restore'].includes(op))return move({op,id:p.id,consent:true});
 const space=O.spaceOptions(w,p,op);
 if(!space)return move({op,id:p.id});
 const {need40,needPitch,needActive,options}=space;
 const reasons=[needActive?'一軍':'',needPitch?'投手':'',need40?'40 人名單':''].filter(Boolean);
 const players=[...new Set(options.map(o=>o.q))];
 modal((op==='up'?'升上一軍':op==='restore'?'傷癒復出':'加入 40 人')+' · '+p.name,
  '<p>'+reasons.join('、')+' 已滿，請選擇要移出的球員。</p>'+
  (players.length?'<label>騰出名額的球員'+sel([['','請選擇球員'],...players.map(q=>[q.id,q.name+' · '+q.pos+' · '+O.status[q.s]+' · 球探 '+M.report(w,q).overall])],'clearPlayer')+'</label><div id="clearMethods"></div>':
   '<p>目前沒有可直接移出的人選，請先交易或調整名單。</p>')+btn('cancel','取消'));
 if(!players.length)return;
 $('clearPlayer').onchange=()=>{
  const id=+$('clearPlayer').value,q=players.find(q=>q.id===id);
  $('clearMethods').innerHTML=q?
   '<p>'+esc(q.name)+'　'+money(q.pay)+'　剩餘選擇權 '+q.opts+' 年</p>'+
   '<p class="muted">'+esc(winter()?'不續約後將進入自由市場。':need40?'下放仍占 40 人名額。':O.canDown(w,q)||'下放會保留 40 人資格，並啟動召回等待期。')+'</p>'+
   '<div class="actions">'+options.filter(o=>o.q===q).map(o=>btn('swap-'+op+'-'+o.op+'-'+id,outgoing[o.op],o.op==='down'?'go':'warn')).join('')+'</div>':''
 }
}
function player(p){
 current=p;const career=careerTable(p),report=M.report(w,p),mine=p.t===w.me,fa=p.s==='F',free=!p.ext&&p.arb==null,can=mine&&O.forty(p),r=O.rules(w.year,w.day);
 let content='<div class="muted">'+esc(teamName(p.t))+'　·　'+esc(p.pos)+(report.batting?' 二刀流':'')+'　·　'+p.age+' 歲　·　'+(p.jerseyNumber!=null?'背號 '+p.jerseyNumber+'　·　':'')+'ID '+p.id+'</div><div class="summary">'+(report.batting?line('投球 / 打擊球探評分',report.overall+' / '+report.batting.overall):line('本隊球探總評',report.overall+' / 80'))+line('本季 WAR',metric6('WAR',career.seasonWar))+line('生涯累積 WAR',metric6('WAR',career.careerWar))+line('球員狀態',O.status[p.s]+(p.r5?'　Rule 5 限制':''))+line('已結算年資',O.service(p))+line('本季登錄 / 下放天數',p.active+' / '+p.md)+line('剩餘選擇權',p.opts+' 年'+(p.used?'（本季已扣）':''))+(fa?'':line('本季年薪',money(p.pay))+line('預估次季薪資',money(O.nextPay(p,w))))+(p.ext?line('續約',p.ext.years+' 年 × '+money(p.ext.pay)):'')+(p.due&&['W','D'].includes(p.s)?line('期限',O.date(w.year,p.due)):'')+'</div>';
 if(Season.isBat(p))content+='<div class="summary">'+line('常守位置',Season.originals(p).join(' / ')||'—')+line('可排位置',Season.positionsFor(p).join(' / '))+'</div>';
 if(mine&&!w.dismissed&&['A','R','M','I'].includes(p.s)){
  const on=p.focusTeam===w.me;
  const usage=report.batting?'優先排進先發輪值與 DH':p.r==='B'?'優先排進先發打線':p.career.units[0].mu[4]>=49?'優先排進先發輪值':'休息充足時優先安排後援';
  content+='<div class="summary">'+btn('develop',on?'★ 取消重點培養':'☆ 設為重點培養',on?'':'go')+
   '<small style="display:block;margin-top:8px">'+usage+'。依目前層級安排，仍需輪休。傷停時暫停，轉隊後取消。</small></div>'
 }
 content+=Front.profile(p);
 content=Retention.profile(p)+content+(p.entry?entrySummary(p):'')+Retention.tradeSummary(p);
 if(p.s==='M'||p.s==='R')content+=line('目前農場層級',farmLabel(p))+line('規則五',ruleLabel(p));
 content+=report.batting?playerSeason(p)+career.html+contractView(p):contractView(p)+playerSeason(p)+career.html;
 if(report.batting)content+='<details><summary>打擊球探報告</summary>'+Dynasty.dim.B.map((k,i)=>line(k,report.batting.grades[i]+'　估計 '+report.batting.bands[i].join('–'))).join('')+'</details>';
 if(report.rank)content+=line('BA 全聯盟排名 ／ 榜單潛力','#'+report.rank+' ／ '+report.potential);
 if(p.recommend&&['M','R'].includes(p.s))content+=line('球探建議升上一軍', (p.r==='P'?'ERA+ ':'OPS+ ')+p.plus);
 if(!TradeUI.ready())content+=tradeButton(p);
 if(p.s==='I')content+=line('傷兵名單',p.ilType+' 天 · '+(p.ilType===60?'不占 40 人':'保留 40 人資格'));
 if(p.last&&p.last.season!==w.year)content+='<p>'+p.last.season+(p.last.mlb===false?' 小聯盟　':' 模擬球季　')+p.last.n+(p.r==='P'?' BF':' PA')+'　'+p.last.k+' K　'+p.last.bb+' BB　'+p.last.hr+' HR</p>';
 content+='<details><summary>'+(report.batting?'投球':'')+'球探報告與資料依據</summary>'+Dynasty.dim[p.r].map((k,i)=>line(k,report.grades[i]+'　估計 '+report.bands[i].join('–'))).join('')+'<p class="muted">'+esc(({rights:'1995 開季權利候選',affiliate:'1994 附屬球隊推估',released:'歷史離隊事件',internationalFA:'國際自由球員',intake:'年度補入或落選後簽約',draft:'新人選秀簽約',intl:'國際業餘簽約'})[p.basis])+'。'+(p.src==='prior'?'能力依層級與當期可用資料估算。':'')+(p.initial?'1995 年薪資料 '+money(p.initial)+'。':'沒有配對到 1995 年薪。')+'年資、選擇權和合約長度為模擬估值。</p></details>';
 let action='';
 if(mine&&!winter()&&!october()){
  if(p.s==='A')action+=O.canDown(w,p)?'<small>'+O.canDown(w,p)+'</small>':btn('down','下放小聯盟');
  if(['M','R'].includes(p.s))action+=btn('up','登錄一軍');
  if(p.s==='I')action+=btn('restore','傷癒復出');
  if(O.onRoster(p))action+=btn('dfa','指定讓渡 DFA','warn')+btn('direct','一鍵讓渡','warn');
  if(p.s==='D')action+=btn('waive','啟動讓渡','warn')+btn('withdraw','撤回 DFA')
 }
 if(mine&&p.s==='I'&&!O.canExtend(w,p)){
  const why=p.ext?'已簽延長合約':p.r5?'受 Rule 5 限制':p.arb!=null?'已進入薪資仲裁':'僅限合約最後一年';
  action+='<small>暫無法提前續約 · '+why+'</small>'
 }
 if(!october()&&mine&&p.s==='M')action+=btn('protect','加入 40 人','go');
 if(!october()&&!mine&&p.s==='W')action+=btn('claim','申領並承接合約','go');
 if(!mine&&winter()&&view==='roster'&&tab==='V'&&O.eligible(p,w.year))action+=btn('draft','Rule 5 選入 · '+money(r.fee),'go');
 if(winter()&&can&&p.years===1&&free&&!p.r5)action+=btn('nontender','不提出合約','warn');
 content+='<div class="actions">'+action+'</div>';
 if(TradeUI.ready()&&['A','R','M'].includes(p.s)&&!p.r5){
  content+='<hr>'+btn('t-add-'+p.id,TradeUI.selected(p)?'從提案移除':mine?'加入送出名單':'加入換入名單','go')
 }else if(fa&&!october()||O.canExtend(w,p)){
  content+='<hr><h3>'+(fa?'自由球員報價':p.s==='M'?'提前綁定長約 · 農場新秀（次季起生效）':'延長合約 · 次季起生效')+'</h3><div class="two"><label>合約年數（可自填長約）<input type="number" id="term" min="1" max="30" step="1" value="1"></label><label>每年薪資（美元）<input type="number" id="amount"></label></div><div class="termPresets28" role="group" aria-label="快速選擇合約年數">'+[1,3,5,8,10,12,15].map(n=>'<button type="button" data-term="'+n+'">'+n+' 年</button>').join('')+'</div>'+Front.clauses(fa)+'<div class="muted" id="ask"></div>'+btn('sign',fa?'預覽競標':'預覽合約','go');
  if(!fa&&winter()&&(p.super||p.sv>=516)&&p.sv<1032)content+='<hr><h3>薪資仲裁</h3><p>球員提出 '+money(Math.round(O.nextPay(p,w)*1.12/1000)*1000)+'。仲裁者會在雙方金額中擇一。</p><label>球團提出金額<input id="arb" type="number" value="'+O.nextPay(p,w)+'"></label>'+btn('arb','送交仲裁')
 }
 content+=Dugout.career(p);modal(p.name,content);
 if($('term'))Front.initTerms(p,fa);

}
function move(x){
 if(Retention.intercept(x))return;
 if(['clock','next','playoffs','offseason'].includes(x.op))return simulate(x);
 return preview(x)
}
function preview(x,prepared){
 if(x.op==='playoffs')return October.preview(prepared||O.commit(w,d,x));
 const prior=O.info(w),a=prepared||O.commit(w,d,x),next=O.info(a),before=O.future(w),after=O.future(a);
 const change=(name,v,u)=>line(name,v+' → '+u);
 const news=a.log.slice(0,12).filter(([date,msg])=>!w.log.some(r=>r[0]===date&&r[1]===msg));
 const drop=my().filter(p=>p.s==='A'&&O.by(a,p.id)?.s==='R').map(p=>p.name);
 const mode=x.out?.op||x.op;
 const policyNote=['direct','waive','waivePending'].includes(mode)?'確認後直接進入兩日讓渡期，其他球團可申領，無法撤回 DFA。':mode==='dfa'?(O.by(w,x.out?.id??x.id)?.ilType===60?'60 天傷兵原本就不占 40 人名額。':'DFA 立即移出 40 人。')+'到期前需另行同意讓渡，未決定時日曆會暫停。':mode==='down'?'本次下放會啟動召回等待期。':x.op==='next'?'未手動處理的受控球員會依估價續留。AI 會執行自由市場、保護與 Rule 5。低於 24 人時，可超支補齊最低編制。':x.op==='clock'&&a.phase==='postseason'?'例行賽結束。確認後進入季後賽，尚未結算合約。':x.op==='offseason'||x.op==='clock'?(a.phase==='winter'?'即將結算全季並開放自由市場。到期且已滿六年的球員會離隊，請先完成想保留的續約。':'超過登錄限制時會暫停。'):'';
 const priorPlayers=new Map(w.ps.map(p=>[p.id,p]));
 const additions=O.club(a).filter(p=>p.s==='A'&&priorPlayers.get(p.id)?.s!=='A').map(p=>p.name);
 const protectedNames=O.club(a).filter(p=>O.forty(p)&&priorPlayers.get(p.id)?.s==='M'&&priorPlayers.get(p.id).t===w.me).map(p=>p.name);
 const fieldSummary=x.op==='fieldCurrent'&&x.picks?Object.entries(x.picks).map(([pos,id])=>line(pos,id?O.by(w,id).name:'教練安排')).join(''):x.op==='fieldPlan'&&x.positions?Object.entries(x.positions).map(([id,pos])=>line(pos,O.by(w,id).name)).join(''):'';
 const changes=fieldSummary+(x.out?line(outgoing[mode],O.by(w,x.out.id).name):'')+(protectedNames.length?'<p>加入 40 人　'+esc(protectedNames.join('、'))+'</p>':'');
 candidate=a;
 modal(['dfa','waive','direct'].includes(x.op)?'確認'+(x.op==='dfa'?'指定讓渡 DFA':'啟動讓渡')+' · '+O.by(w,x.id).name:'確認球團決定',(x.op==='clock'?resultPreview(a)+(Amateur.gate(a)?'<p class="warn">日曆暫停，確認後進入'+(Amateur.gate(a)==='draft'?'新人選秀':'國際業餘簽約')+'。</p>':''):'')+Retention.warning(a)+changes+'<p>'+esc(news[0]?.[1]||'預覽完成')+'</p>'+(x.op==='arb'?'<p class="muted">預覽採公開模型估算，確認後才會記入合約。</p>':'')+'<div class="summary">'+change('大聯盟登錄',prior.n,next.n)+change('40 人名單',prior.n40,next.n40)+change('年度薪資',money(prior.pay),money(next.pay))+change('可動用餘額',money(prior.free),money(next.free))+change('下季預估支出',money(before.pay),money(after.pay))+'</div>'+(additions.length?'<p>登錄球員　'+esc(additions.join('、'))+'</p>':'')+(next.free<0?'<p class="warn">預算超支 '+money(-next.free)+'，額外簽約將受到限制。</p>':'')+(drop.length?'<p>下放球員　'+esc(drop.join('、'))+'</p>':'')+'<p class="muted">'+esc(policyNote)+'</p><div class="actions">'+btn('yes','確認執行','go')+btn('cancel','取消')+'</div>')
}
function plan(){
 const m=w.teams[w.me];modal('球團經營方針','<label>人事優先順序'+sel(Object.entries(policy),'style')+'</label><p class="muted">即戰力優先會保留較高層級者，重建養成傾向留下年輕球員。方針會改變縮編建議。</p><label>本季養成與照護預算'+sel([[0,'維持現況'],[2,'教練與照護 '+money(O.min(w.year)*2)],[5,'加強設施、教練和照護 '+money(O.min(w.year)*5)]],'invest')+'</label><p class="muted">訓練由教練團安排。升級影響本季養成及復健，下一季重新編列。</p>'+btn('strategy','預覽預算','go'));$('style').value=m.policy;$('invest').value=m.dev/O.min(w.year)
}
function jump(k,scope=''){tab=k;page=0;$('q').value='';$('role').value='';$('contractFilter').value=scope;draw()}
function cmd(k){
 if(working)return;
 if(Progress.pending&&['yes','restart','undo','localConfirm'].includes(k))return problem(Error('上次決定仍在儲存中，請稍候再按一次。'));
 if(k.startsWith('retain-'))return Retention.command(k);
 if(['day','week','end','next'].includes(k)&&$('fieldStatus')?.textContent)throw Error('請先儲存陣容再推進日曆。');
 if(k.startsWith('gm-'))return Dugout.command(k);
 if(k.startsWith('po-'))return October.command(k);
 if(k.startsWith('f-'))return Front.command(k);
 if(k.startsWith('hof-'))return HallUI.command(k.slice(4));
 if(k==='saveList')return Progress.menu();
 if(k==='newSave')return Progress.newGame(true);
 if(k==='restart')return Progress.create();
 if(k.startsWith('deleteSave-'))return Progress.confirmDelete(k.slice(11));
 if(k==='deleteConfirm')return Progress.remove();
 if(k==='importSave')return $('load').click();
 if(k.startsWith('local-'))return Progress.choose(k.slice(6));
 if(k==='localConfirm')return Progress.accept();
 if(k.startsWith('offer'))return TradeUI.fromPlayer(O.by(w,k.slice(5)));
 if(k.startsWith('t-'))return TradeUI.cmd(k);
 if(k.startsWith('r-'))return recruitCmd(k);
 if(k.startsWith('s-'))return statsCommand(k);
 if(k.startsWith('z-'))return staffCmd(k);
 if(k==='cancel'){candidate=null;close();return}
 if(k==='yes'){const fresh=imported===candidate;
 const switchTeam=!fresh&&(w.me!==candidate.me||w.dismissed),finish=!fresh&&!winter()&&candidate.phase==='winter';
 undo=fresh?null:w;w=candidate;imported=null;Progress.save(fresh);
 if(fresh){current=null;resetStats();view=october()?'october':'roster';candidate=null;close();jump('A');render();showGame();window.scrollTo(0,0);return}
 if(undo.year!==w.year||switchTeam||undo.day>w.day)resetStats();candidate=null;close();if(Amateur.gate(w)&&!Amateur.gate(undo)&&!switchTeam){resetRecruit();view='recruit'}else if(switchTeam){view='roster';jump('A')}else if(october()&&undo.phase!=='postseason'){resetStats();view='october'}else if(finish)view='owner';else if(view==='recruit'&&O.info(w).n>O.rules(w.year,w.day).limit)view='roster';else if(undo.phase==='winter'&&!winter())view='roster';render();
 const due=my().find(p=>p.s==='D'&&(p.due<=w.day||w.day+1>=O.rules(w.year).len));
 if(due&&!w.dismissed)player(due);
 if(finish&&!w.dismissed&&w.teams[w.me].hofPending.length)HallUI.command("pending");
 if(finish||switchTeam||view==='october')window.scrollTo(0,0);return}
 if(k==='undo'){if(undo){w=undo;undo=null;Progress.save();resetStats();render()}return}
 if(k==='develop'){
  const p=current;
  candidate=O.commit(w,d,{op:'develop',id:p.id});
  return modal(p.name,'<p>'+esc(candidate.log[0][1])+'</p><p class="muted">不會自動升降或改變能力值。確認後會儲存這項安排。</p>'+btn('yes','確認執行','go')+btn('cancel','取消'))
 }
 if(k==='plan')return plan();
 if(k==='log')return modal('球團異動紀錄',w.log.map(([dt,t])=>'<div class="log"><small>'+esc(dt)+'</small>'+esc(t)+'</div>').join(''));
 if(k==='checkFA'){jump('C','fa');$('title').scrollIntoView({block:'start'});return}
 if(k.startsWith('tab'))return jump(k.slice(3));
 if(k==='prev'||k==='more'){page+=k==='prev'?-1:1;draw();return}
 if(/^p[0-9]+$/.test(k))return player(O.by(w,k.slice(1)));
 if(['day','week','end'].includes(k))return move({op:'clock',days:{day:1,week:7,end:190}[k]});
 if(k==='strategy')return move({op:k,policy:$('style').value,cost:+$('invest').value});
 if(k==='next'&&w.teams[w.me].hofPending.length)return HallUI.command('pending');
 if(['trim','fill','next'].includes(k))return move({op:k});
 if(k==='myProspects'){rankTeam=w.me;page=0;draw();return}
 if(k==='waivePending')return move({op:k,consent:true});
 if(k.startsWith('roster-')){
  const [,op,id]=k.split('-');return rosterAction(op,O.by(w,id))
 }
 if(k.startsWith('swap-')){
  const [,op,method,id]=k.split('-');
  return move({op,id:current.id,out:{op:method,id:+id},consent:true})
 }
 if(k==='up'||k==='protect'||k==='restore')return rosterAction(k,current);
 const x={op:k,id:current.id};
 if(['dfa','waive','direct'].includes(k))x.consent=true;
 if(k==='sign'){Object.assign(x,Front.fields());x.op=current.s==='F'?'bid':'extend'}
 if(k==='arb')x.pay=+$('arb').value;
 move(x)
}
function problem(e){if(!$('dlg').open)modal('無法執行','');$('error').textContent=e.message}
document.addEventListener('click',e=>{const b=e.target.closest('[data-c]'),row=e.target.closest('tr[data-id]');if(!b&&!row)return;try{cmd(b?b.dataset.c:'p'+row.dataset.id)}catch(err){problem(err)}});
$('close').onclick=close;
$('help').onclick=()=>modal('總經理的權限與規則','<h3>你負責人事與經營</h3><p>先到「老闆考核」查看目標，再到「教練與主管」調整人選和部門經費。你決定登錄、40 人保護、交易、自由市場與資源配置。點選本隊球員可設為重點培養，教練團會優先安排出賽。若多人競爭同一位置，仍須依守位和負荷調度。老闆依球團規模設定年度預算。每次推進依日程逐場模擬。請到「戰績與賽程」看比分，或從「球員數據」切換投打與守備。1995 年每隊 144 場、2020 年 60 場，其餘球季 162 場。1997 年起加入跨聯盟賽程，2013 年太空人轉入美西，賽程依年代模擬生成，兩聯盟均用 DH，例行賽結束後進入「季後賽」，依年代決定外卡與種子。「先發野手」可設定基本先發。教練會自動安排傷停補位、輪休及歸隊。若一軍額滿，優先下放可合法調回的替補。若仍無空間，請至傷兵名單處理。「當前出賽陣容」可臨時換人或交給教練，不會清除基本先發。「投手調度」可排先發順位、指定固定後援與替補。季後賽可指定下一場先發、逐打席下戰術，或快速模擬一天、整輪或直到封王。兩聯盟冠軍打七戰四勝制世界大賽，確認進入休季後結算合約。歷史投打慣用手與球種不足處用模型估計，推進日曆時如有名額，優先從隊內新秀榜補足一軍及 40 人。隊內名次與層級各占一半，受預算、召回期、投手上限和守位需求限制。留給 60 天傷兵、待處理 DFA 的名額不會自動填滿。單場臨時守位或投手支援不改變正式登錄。</p><h3>多人交易</h3><p>到「球員名單」的「交易」選擇對手，可在送出與換入兩側加入一軍、40 人預備或農場球員。對方會考慮即戰力、年齡、守位、合約和新秀潛力，次要籌碼會逐一折價。球季中 7 月 31 日截止，休季重新開放。預覽會列出兩隊的升降與預算，確認後才會生效。</p><h3>開局與推進</h3><p>先檢視 28 人，於 5 月 15 日完成縮編。選擇權看累計下放天數，1995 年一般召回需等 10 天。DFA 在 2017 年前為 10 天，之後為 7 天。到期會暫停，須另行確認讓渡。選「一鍵讓渡」確認後可直接開始讓渡，無須再處理 DFA。讓渡窗口簡化為 2 天。其他球團在第 5 天起每 30 天檢視預備名單，想申領時可逐日推進。</p><h3>年資與休季</h3><p>年資 2.100 表示兩年又 100 天。172 天算一年，通常滿三年可仲裁，六年可進入自由市場。可在季末前延長合約。未手動處理的受控合約採估算年薪。選進的 Rule 5 球員須整季留在一軍，至少有 90 天登錄。</p><h3>資料界線</h3><p>開局有 28 隊，1997 年休季進行三輪擴編選秀，1998 年加入響尾蛇與魔鬼魚。已過擴編年度的 28 隊舊存檔會在下一次休季補辦。國際職業球員在加盟前一個休季進入「球員名單 → 國際自由球員」，採自由市場競標。歷史歸屬、合約年限、年資與選擇權含估計。選秀與國際簽約分別在季中暫停日曆，簽約後進入農場。其他未入隊者依年度紀錄補入，養成由遊戲決定。金額採年度承諾，不依交易日拆帳。沒有精確傷兵名單或完整勞資協議例外。此版僅有歷史接管入口。</p><p>球員個性為遊戲設定。競標按送出順序檢查預算，推進日曆會結算未決報價。1995–2011 年採 Type A／Type B 自由球員補償制度：依同守位前 20%（Type A）與前 40%（Type B）分級，原隊提出一年仲裁報價遭拒並轉隊時，Type A 原隊可獲簽約隊首輪（前 15 順位保護改拿次輪）＋首輪補償籤；Type B 原隊獲首輪補償籤且簽約隊不扣籤。合格報價自 2012 年季末起全聯盟實施，金額為前 125 份年薪平均，合約約滿或跳脫（含不執行選擇權）皆具資格；2017 年起每人限收一次。拒絕合格報價並改簽他隊者，原隊統一於首輪後獲得補償選秀權，簽約隊則失去明年選秀權（2012–16 年保護前十順位，否則失首輪；2017 年起失次輪）。確認操作後自動存到此瀏覽器。重開網頁會接續最近進度，也能在「我的存檔」切換。換裝置前請匯出備份。</p>');
for(const k of ['q','order','role','contractFilter'])$(k).oninput=()=>{page=0;draw()};
let downloadURL = null;
$('dlg').addEventListener('close', () => {
  if ($('dlg').open) return;
  if (imported) {
    if (candidate === imported) candidate = null;
    imported = null;
  }
  if (downloadURL) {
    const url = downloadURL;
    downloadURL = null;
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
});
$('save').onclick = () => Progress.transfer('正在分批匯出存檔…', async () => {
  const { file, zip } = await DynastyStore.portable(w);
  const name = 'GM_' + w.me + '_' + w.year + '_' + w.day + (zip ? '.gm' : '.json');
  modal('存檔已準備好', '<p>請按下方連結將存檔下載到裝置。</p><a id="downloadGM" class="go"></a>');
  const a = $('downloadGM');
  a.download = name;
  a.textContent = '下載 ' + name;
  a.href = downloadURL = URL.createObjectURL(file);
  a.focus();
});
$('load').onchange = () => {
 const file = $('load').files[0];
 $('load').value = '';
 if (!file) return;
 return Progress.transfer('正在分批讀取存檔…', async () => {
 const raw=await DynastyStore.readFile(file),version=raw.v;
 const a=O.migrate(raw,true,d.model);if(!Object.keys(a.teams).every(t=>Object.hasOwn(d.teams,t)||['ARI','TBA'].includes(t))||!Object.hasOwn(a.teams,a.me)||!a.ps.every(p=>Number.isSafeInteger(p.id)&&Number.isInteger(p.age)&&Number.isInteger(p.grade)&&Number.isInteger(p.opts))||!Number.isSafeInteger(a.year)||!Number.isSafeInteger(a.day))throw Error('存檔格式不正確');
 imported=candidate=a;modal('讀取存檔','<p>'+esc(a.teams[a.me].name)+'　'+a.year+' 年　'+esc(a.phase==='winter'?'休季':a.phase==='postseason'?'季後賽':'球季中')+'</p>'+(version===5?'<p>舊存檔沒有逐場比分，戰績將從接續日開始計算。</p>':version===4?'<p>將保留原有名單、合約與進度，加入管理階層。季中接手當季僅試評。</p>':'')+btn('yes','確認讀取','go'))
 });
};

function tradeButton(p){
 return ['A','R','M'].includes(p.s)&&!p.r5&&!w.dismissed?btn('offer'+p.id,'交易','ghost'):''
}
function contractView(p){
 if(!w.teams[p.t])return '';
 const a=O.contract(w,p);
 return '<h3>合約與球團控制</h3><div class="summary">'+line('剩餘保障年限',a.years+' 年')+
 line('剩餘保障總額',money(a.total))+line('預估可仲裁球季',a.arb||'無／保障約涵蓋')+
 line('預估自由球員首季',a.fa)+'<small>以持續登錄估算，休季扣除已完賽年度。首年歷史合約年限不明時以一年計。</small></div>'
}
let rankTeam='';
function prospectBoard(){

 const q=playerQuery($('q').value),role=$('role').value;
 const all=O.boardRows(w,w.ps.filter(p=>w.teams[p.t]&&(!rankTeam||rankTeam===p.t)));
 const rows=all.map(({p,r},i)=>({p,r,i})).filter(({p})=>(!role||p.r===role||p.pos==='SP/DH')&&matchesPlayer(p,q));
 const max=Math.max(1,Math.ceil(rows.length/40));page=Math.min(page,max-1);
 $('title').textContent=w.year+' 新秀榜';$('num').textContent='已對應 BA '+all.filter(a=>a.r.rank).length+' 人';
 $('guide').innerHTML=sel([['','全聯盟'],...Object.keys(w.teams).map(t=>[t,teamName(t)])],'rankTeam')+btn('myProspects','本隊新秀')+
  '<p>依當年 Baseball America 名次排序。各隊榜依遊戲內歸屬篩選。缺少史實名次者依本隊球探估值列於其後，自動補位以隊內排名和農場層級各占 50%，同分優先選排名較前者。</p>';
 $('rankTeam').value=rankTeam;$('rankTeam').onchange=e=>{rankTeam=e.target.value;page=0;draw()};
 $('table').innerHTML='<thead><tr>'+['球員','BA 全聯盟',rankTeam?'隊內序':'排序','球團','層級','規則五','現況','榜單潛力','操作'].map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+
 rows.slice(page*40,page*40+40).map(({p,r,i})=>'<tr data-id="'+p.id+'">'+cells6([(p.focusTeam===w.me?'★ ':'')+esc(p.name)+Retention.badge(p),r.rank||'估計',i+1,esc(code(p.t)),p.s==='A'||p.s==='I'?'MLB':farmLabel(p),ruleLabel(p),r.overall,r.potential||'—',rowActions(p)+tradeButton(p)])+'</tr>').join('')+'</tbody>';
 $('pages').innerHTML='<small>第 '+(page+1)+' / '+max+' 頁</small>'+(page?btn('prev','上一頁'):'')+(page<max-1?btn('more','下一頁'):'');
 $('scroll').scrollTop=0
}
