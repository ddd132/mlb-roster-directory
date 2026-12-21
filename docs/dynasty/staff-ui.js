const M=O.M;
let view='roster',peer='NYA';
const nav5={roster:'球員名單',field:'先發野手',arms:'投手調度',...{expansion:'擴編選秀'},desk:'交易與競標',museum:'王朝歷史',hall:'名人堂',stand:'戰績與賽程',october:'季後賽',stats:'球員數據',recruit:'選秀與簽約',staff:'教練與主管',owner:'老闆考核',league:'聯盟 GM',mail:'信箱'};
const jobDesc={
 manager:'影響一軍出賽負荷、縮編建議和下一季開幕名單。',
 hit:'安排野手的訓練重心，影響打擊能力成長。',
 pitch:'安排投手的訓練重心，影響投球能力成長。',
 farm:'調整小聯盟球員的養成環境，依層級與年齡加強訓練。',
 med:'協助預防傷病及復健，影響受傷機率與缺陣天數。',
 scout:'估計球員能力。經費與專長影響評分誤差和估計範圍。'
};
const dollars=n=>money(Math.round(n*M.unit(w)));
const bar5=n=>'<div class="track"><i style="width:'+Math.min(100,Math.max(0,n))+'%"></i></div>';
function render5(){
 const b=M.board(w),o=b.owner;
 if(w.dismissed){if(!['stand','stats','october'].includes(view))view='jobs'}else if(view==='jobs')view='owner';
 $('staffNav').innerHTML=Object.entries(w.dismissed?{jobs:'聘書',stand:nav5.stand,october:nav5.october,stats:nav5.stats}:nav5).map(([k,v])=>btn('z-nav-'+k,k==='desk'&&w.exchange.offers.length+w.exchange.bids.length?v+' ('+(w.exchange.offers.length+w.exchange.bids.length)+')':v,k===view?'active':'')).join('');
 document.querySelector('.cols').hidden=view!=='roster';
 document.querySelector('#top .kpis').hidden=view!=='roster';
 document.querySelector('#top .task').hidden=view!=='roster';
 $('top').hidden=w.dismissed;
 $('orgview').hidden=view==='roster';
 $('side').insertAdjacentHTML('afterbegin','<section class="panel"><div class="head">董事會 · '+M.aims[o.aim]+'</div><h3>'+esc(o.name)+'</h3>'+line('老闆信任',b.trust+' / 100')+bar5(b.trust)+line('職員到任',Object.values(b.team).filter(Boolean).length+' / 6')+btn('z-nav-owner','查看年度目標')+'</section>');
 $('orgview').innerHTML=({field:Dugout.field,arms:Dugout.rotation,expansion:Dugout.expansion,october:October.page,desk:Front.desk,museum:Front.page,hall:HallUI.page,recruit:recruitPage,stand:statsPage,stats:statsPage,staff:staff5,owner:owner5,league:league5,mail:mail5,jobs:jobs5,roster:()=>''})[view]();
 if(view==='october')October.bind();
 if(view==='hall')HallUI.filter();
 if(view==='owner'&&winter())$('orgview').insertAdjacentHTML('afterbegin',HallUI.summary());
 if(view==='league'){$('peer').value=peer;$('peer').onchange=()=>{peer=$('peer').value;render()}}
}
function staff5(){
 const b=M.board(w),fund=M.budget(b),ctx=M.context(w,w.me);
 return '<div class="brief flex"><div><small>球團管理專款　/　年度餘額</small><h2>'+dollars(fund.free)+'</h2><p>人事 '+dollars(fund.pay)+'　部門 '+dollars(fund.program)+'　解約 '+dollars(b.severance)+'　總額 '+dollars(b.grant)+'</p></div>'+btn('z-budget','分配部門預算')+'</div>'+
 '<div class="flex"><h3>教練團與部門主管</h3><small>能力滿分 100 分，部門經費會影響實際效能。</small></div><div class="sgrid">'+M.keys.map(k=>{
 const s=b.team[k],role=M.roles[k],eff=Math.round(ctx[k]);
 return '<article class="panel staffcard"><div class="flex"><span class="head">'+role[0]+'</span><span class="pill">'+(s?role[s.style+1]:'出缺')+'</span></div><h3>'+esc(s?.name||'代理人')+'</h3>'+line('能力 '+(s?.skill||30)+'　效能 '+eff,dollars(s?.cost||0)+' / 年')+bar5(eff)+'<p>'+jobDesc[k]+'</p><div class="actions">'+btn('z-pool-'+k,s?'查看替換人選':'聘任人選','go')+(s?btn('z-fire-'+k,'解聘','warn'):'')+'</div></article>'
 }).join('')+'</div><small>這筆專款獨立於球員薪資。每季續聘，解聘支付半季補償。球季中調整會按任職天數影響養成，球探評價立即更新。休季任命影響下一季，專款每季重算。</small>'
}
function budget5(){
 const b=M.board(w),fund=M.budget(b);
 modal('分配部門預算','<p>經費會加成或降低主管效能。每格 '+dollars(50)+'，標準經費為 '+dollars(100)+'。未用完的專款可以留給本季換人。</p><div class="two">'+Object.entries(M.departments).map(([k,v])=>'<label>'+v+sel([0,50,100,150,200,250,300].map(i=>[i,dollars(i)+(i===100?' · 標準':'')]),'dep'+k)+'</label>').join('')+'</div><div id="estimate" class="summary"></div>'+btn('z-allocate','預覽支出','go'));
 const refresh=()=>{const left=fund.free+fund.program-Object.values(alloc5()).reduce((x,y)=>x+y,0);$('estimate').innerHTML=line('調整後專款餘額',dollars(left))+(left<0?'<b class="warn">請調降經費後再送出。</b>':'');$('body').querySelector('[data-c="z-allocate"]').disabled=left<0};
 for(const k in M.departments){$('dep'+k).value=b.alloc[k];$('dep'+k).onchange=refresh}refresh()
}
const alloc5=()=>Object.fromEntries(Object.keys(M.departments).map(k=>[k,+$('dep'+k).value]));
function pool5(k){
 const b=M.board(w),s=b.team[k],room=M.budget(b).free+Math.floor((s?.cost||0)/2);
 modal(M.roles[k][0]+'人選','<p>'+(s?'現任 '+esc(s.name)+'，能力 '+s.skill+'。替換須支付 '+dollars(Math.ceil(s.cost/2))+' 補償。':'目前由代理人暫代。')+' 可負擔年薪 '+dollars(room)+'。</p>'+w.market[k].map((a,i)=>({a,i})).sort((a,b)=>b.a.skill-a.a.skill).map(({a,i})=>'<div class="flex btns5"><div><b>'+esc(a.name)+'</b><small>能力 '+a.skill+'　'+M.roles[k][1+a.style]+'　'+dollars(a.cost)+'</small></div>'+(a.cost<=room?btn('z-hire-'+k+'-'+i,'聘任','go'):'<small>專款不足</small>')+'</div>').join(''))
}
function owner5(){
 const b=M.board(w),o=b.owner,r=b.record.at(-1),g=winter()&&r?r:M.goals(w),review=winter()&&r;
 const metric=(label,value,goal,ok)=>'<article class="panel"><div class="flex"><span class="head">'+label+'</span><small>'+(ok==null?'待結算':ok?'達標':'待改善')+'</small></div><b class="num5">'+esc(value)+'</b><small>'+goal+'</small></article>';
 return '<div class="brief flex"><div><small>球團老闆　/　'+M.aims[o.aim]+'</small><h2>'+esc(o.name)+'</h2><p>任期內連續 '+b.warnings+' 次警告　·　'+(b.trust<45?'合約上限 3 年':'合約上限 7 年')+'</p></div><div><small>老闆信任</small><h2>'+b.trust+' / 100</h2>'+bar5(b.trust)+'</div></div><div class="flex"><h3>'+w.year+' 年'+(review?'度結果':'度目標')+'</h3><small>指標依老闆偏好加權</small></div><div class="sgrid">'+
 metric('例行賽勝率排名',review?'第 '+r.rank+' 名':'季末公布','全聯盟前 '+o.rank+' 名',review?r.rank<=o.rank:null)+metric('25 歲以下登錄占比',g.youth==null?'尚無紀錄':g.youth+'%','至少 '+o.youth+'%',g.youth==null?null:g.youth>=o.youth)+metric('球員與養成預算',g.cost+'%','不超過 '+o.limit+'%',g.cost<=o.limit)+'</div>'+
 '<div class="swide"><section class="panel"><h3>年度考核紀錄</h3>'+(b.record.length?b.record.slice().reverse().map(x=>'<div class="btns5"><div class="flex"><b>'+x.year+'　'+esc(x.gm)+'　'+x.overall+' 分</b><span class="pill">'+(x.partial?'試評':x.fired?'解職':x.warnings?'警告':'留任')+'</span></div>'+line('排名 / 青年登錄 / 支出','#'+x.rank+'　'+x.youth+'%　'+x.cost+'%')+(x.oct?line('季後賽 '+x.oct.round+' · 權重 '+x.weights[3]+'%',x.oct.points+' 分'+(x.oct.shield?' · 免解職':'')):'')+line('信任',x.before+' → '+x.trust)+'</div>').join(''):'<p class="desc5">季末依全聯盟例行賽勝率計算排名。青年占比依實際一軍登錄人日計算。支出含薪資、養成和選秀淨費用。</p>')+btn('z-nav-mail','查看信件')+'</section><section class="panel"><h3>老闆怎麼評分</h3>'+['勝率排名','青年登錄','控制支出','季後賽'].map((v,i)=>line(v,M.verdict(b,1,{cost:0,youth:0,oct:{points:100}}).weights[i]+'%')).join('')+'<p class="desc5">依全聯盟勝率評分，同勝率時依得失分差、球隊代碼排序。舊版的考核紀錄沿用當年的投打排名。</p><hr>'+line('下季球員預算估計',money(O.future(w).budget))+'<p class="desc5">世界冠軍保障至下個球季，亞軍當季免解職，聯盟冠軍賽止步減少一次警告。其他情形低於 62 分會收到警告。信任低於 45 時，新約最多 3 年。連續 '+Math.max(2,o.patience)+' 季以上警告且信任低於 36，將遭解僱。信任也影響下季預算。</p></section></div>'
}
function league5(){
 const teams=Object.entries(w.teams).filter(([t])=>t!==w.me);
 if(!teams.some(([t])=>t===peer))peer=teams[0][0];
 const b=M.board(w,peer),g=b.gm,o=b.owner,u=w.teams[peer];
 const prefs=[['偏好年輕球員',g.youth],['重視薪資成本',g.frugal],['迴避長約風險',g.caution],['補強守位需求',g.need]];
 return '<div class="brief flex"><div><small>交易對象　/　'+policy[u.policy]+'</small><h2>'+esc(u.name)+'</h2><p>總經理　'+esc(g.name)+'</p></div>'+sel(teams.map(([t,v])=>[t,v.name]),'peer')+'</div><div class="swide"><section class="panel"><h3>談判偏好</h3><p class="desc5">數字越高，這位 GM 越重視該項。交易時會依對方球探的估值、陣容與合約重新評分。</p>'+prefs.map(([label,n])=>line(label,n+' / 100')+bar5(n)).join('')+'<hr>'+btn('z-trade','向這支球隊提案','go')+'</section><section class="panel"><h3>球團概況</h3>'+line('老闆',o.name)+line('經營目標',M.aims[o.aim])+line('GM 信任',b.trust)+line('本季可用預算',short(O.info(w,peer).free))+line('40 人名單',O.info(w,peer).n40+' 人')+'<hr>'+M.keys.map(k=>line(M.roles[k][0],b.team[k]?.name||'代理人')).join('')+'</section></div>'
}
function mail5(){return '<div class="mails5">'+w.inbox.map(m=>'<article class="panel"><div class="flex"><span class="head">'+esc(code(m.t))+'　/　'+esc(m.from)+'</span><small>'+esc(m.phase==='winter'?m.year+' 年休季':O.date(m.year,m.day))+'</small></div><h3>'+esc(m.title)+'</h3><p>'+esc(m.text)+'</p></article>').join('')+'</div>'}
function jobs5(){
 const b=M.board(w);
 return '<div class="brief"><small>'+w.year+' 休季　/　人事異動</small><h2>'+esc(teamName(w.me))+' 已解除你的 GM 職務</h2><p>'+esc(w.inbox.find(m=>m.title==='解除職務')?.text)+'</p></div><h3>選擇新球團，延續目前的聯盟</h3><div class="sgrid">'+w.jobs.map((t,i)=>{
 const o=M.board(w,t).owner;
 return '<article class="panel staffcard"><span class="head">'+M.aims[o.aim]+'</span><h3>'+esc(teamName(t))+'</h3>'+line('老闆',o.name)+line('勝率排名目標','前 '+o.rank+' 名')+line('青年登錄目標',o.youth+'%')+line('下季預估餘額',short(O.future(w,t).free))+'<hr>'+btn('z-job-'+i,'檢視聘書','go')+'</article>'
 }).join('')+'</div>'
}
function staffCmd(k){
 const [,act,key,index]=k.split('-');
 if(act==='nav'){resetStats();if(key==='recruit')resetRecruit();view=key;render();window.scrollTo(0,0);return}
 if(act==='trade'){view='roster';TradeUI.reset(peer);jump('T');render();$('tabs').scrollIntoView({block:'start'});return}
 if(act==='pool')return pool5(key);
 if(act==='budget')return budget5();
 const x=act==='job'?{op:'job',team:w.jobs[key]}:act==='allocate'?{op:'alloc',alloc:alloc5()}:{op:'staff',role:key,candidate:act==='fire'?null:w.market[key][index].id};
 const a=O.commit(w,d,x),b=M.board(w),c=M.board(a);candidate=a;
 let content='';
 if(x.op==='job')content='<p>接任 '+esc(teamName(x.team))+' 總經理，信任從 65 開始。原球團由其他 GM 管理。</p>'+line('新球團下季預算',money(O.future(a).budget));
 else{
  if(x.op==='staff')content=line(M.roles[key][0],(b.team[key]?.name||'代理人')+' → '+(c.team[key]?.name||'代理人'))+line('本次解約補償',dollars(c.severance-b.severance))+line('職位年薪',dollars(c.team[key]?.cost||0));
  else for(const dep in M.departments)content+=line(M.departments[dep],dollars(b.alloc[dep])+' → '+dollars(c.alloc[dep]));
  content+='<hr>'+line('管理專款餘額',dollars(M.budget(b).free)+' → '+dollars(M.budget(c).free))
 }
 modal('確認球團決定','<div class="summary">'+content+'</div><div class="actions">'+btn('yes','確認執行','go')+btn('cancel','取消')+'</div>')
}
