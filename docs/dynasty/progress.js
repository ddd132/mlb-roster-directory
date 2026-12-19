'use strict';
// Keep snapshots separate from the draft simulator. The pointer and the payload
// change in one transaction. A failed write leaves the last good revision intact.
const Progress=(()=>{
 const DB='mlb-dynasty-progress',meta='careers',body='snapshots';
 let db,active=null,pending=false,dirty=false,preview=null;
 const id=()=>crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(36).slice(2);
 const state=(label,tone='')=>{$('progressLine').dataset.state=tone;$('progressText').textContent=label};
 const stamp=m=>new Date(m.at).toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
 const label=m=>code(m.team)+'　'+m.date+'　'+m.record;
 function message(e){
  const quota=e?.name==='QuotaExceededError';
  return (quota?'裝置空間不足':'瀏覽器無法存取進度')+'，請先匯出存檔，勿直接離開。'
 }
 function open(){
  if(db)return Promise.resolve(db);
  return new Promise((ok,no)=>{
   const req=indexedDB.open(DB,1);
   req.onupgradeneeded=()=>{req.result.createObjectStore(meta);req.result.createObjectStore(body)};
   req.onblocked=()=>no(Error('blocked'));req.onerror=()=>no(req.error);
   req.onsuccess=()=>{
    db=req.result;
    db.onversionchange=()=>{db.close();db=null};db.onclose=()=>{db=null};ok(db)
   }
  })
 }
 async function read(store,key){
  const conn=await open();
  return new Promise((ok,no)=>{
   const s=conn.transaction(store).objectStore(store),req=key===undefined?s.getAll():s.get(key);
   req.onsuccess=()=>ok(req.result);req.onerror=()=>no(req.error)
  })
 }
 async function list(){return (await read(meta)).sort((a,b)=>b.at-a.at)}
 async function load(m){
  const raw=await read(body,m.rev);
  if(!raw||raw.rev!==m.rev)throw Error('進度已更新，請重新開啟存檔列表。');
  const value=O.migrate(JSON.parse(raw.json));
  if(!d.teams[value.me]||!Number.isSafeInteger(value.day)||!Number.isSafeInteger(value.year))throw Error('無效存檔');
  return value
 }
 async function resume(){
  try{
   const [m]=await list();
   if(!m){state('自動存檔已開啟，確認決定後儲存於此瀏覽器');return}
   try{
    const value=await load(m);active=m;
    state('已接續 '+label(m)+'　·　'+stamp(m),'ok');return value
   }catch(e){
    state('最近存檔無法讀取，請到「我的存檔」選擇備份。','bad')
   }
  }catch(e){state('無法啟用自動存檔，離開前請匯出存檔。','bad')}
 }
 function write(world,target,unchanged){
  const r=world.season.byTeam[world.me];
  const data={at:Date.now(),team:world.me,record:r.w+' 勝 '+r.l+' 敗',date:world.phase==='winter'?world.year+' 休季':O.date(world.year,world.day),rev:id()};
  const json=JSON.stringify(world);
  return new Promise((ok,no)=>{
   let tx;
   try{tx=db.transaction([meta,body],'readwrite',{durability:'strict'})}
   catch{tx=db.transaction([meta,body],'readwrite')}
   const index=tx.objectStore(meta),snap=tx.objectStore(body);
   // Queue all writes before yielding. Explicit commit lets the browser
   // finish even if the page closes before the first callback is delivered.
   const result={...data,previous:unchanged?target.previous:target?{...target,previous:null}:null};
   snap.put({rev:data.rev,json},data.rev);
   index.put(result,data.rev);
   if(target)index.delete(target.rev);
   if(unchanged)snap.delete(target.rev);
   if(target?.previous&&!unchanged)snap.delete(target.previous.rev);
   tx.oncomplete=()=>ok(result);
   tx.onabort=()=>no(tx.error||Error('aborted'));
   tx.commit?.()
  })
 }
 async function save(fresh=false,manual=false,resuming=false){
  if(typeof location!=='undefined'&&location.search==='?layout-test=1'){state('版面測試不儲存進度');return}
  if(pending)return;
  if(fresh)active=null;
  const target=active,unchanged=target&&(resuming||(manual&&!dirty));
  dirty=true;pending=true;state('儲存中，請稍候…','busy');
  $('saveNow').disabled=true;
  try{
   if(!db)await open();
   active=await write(w,target,unchanged);dirty=false;
   const msg=manual?'已儲存':'已自動儲存';
   state(msg+'　'+code(active.team)+' '+active.date+'　·　'+stamp(active),'ok')
  }catch(e){state('尚未儲存。'+message(e),'bad')}
  finally{pending=false;$('saveNow').disabled=false}
 }
 function row(m,backup=false){
  const here=active?.rev===m.rev;
  return '<article class="saveEntry"><div><b>'+esc(label(m))+'</b><small>'+(backup?'上一次備份':here?'目前進度':'已儲存')+'　'+stamp(m)+'</small></div>'+
   (here&&!dirty?'<strong>遊玩中</strong>':btn('local-'+m.rev,backup?'還原為新檔':'繼續遊戲','go'))+'</article>'
 }
 async function menu(){
  if(pending||working)return;
  try{
   const entries=await list();
   modal('我的存檔','<p>每次確認決定後會自動儲存，下次開啟會接續最近進度。接管新球團和匯入檔案會另建存檔。</p>'+
    (entries.map(m=>row(m)+(m.previous?'<details><summary>上一個進度</summary>'+row(m.previous,true)+'</details>':'')).join('')||'<p class="empty6">還沒有存檔。按「立即儲存」即可保存目前進度。</p>')+
    '<p class="muted">只保存在這個裝置的同一瀏覽器。換裝置、使用私密瀏覽或清除網站資料前，請先匯出存檔。</p>')
  }catch(e){modal('無法開啟存檔','<p>'+message(e)+'</p>')}
 }
 async function choose(rev){
  try{
   const entries=await list();
   const m=entries.flatMap(a=>[a,a.previous]).find(m=>m?.rev===rev);
   if(!m)throw Error('存檔已有更新，請重新開啟「我的存檔」。');
   const value=await load(m);
   preview={value,entry:entries.find(a=>a.rev===rev)||null};
   modal('接續進度','<p>'+esc(label(m))+'</p>'+(dirty?'<p class="warn">目前有未存進度，請先匯出備份。</p>':'')+btn('localConfirm','確認接續','go')+btn('cancel','取消'))
  }catch(e){problem(e)}
 }
 function accept(){
  if(!preview)return;
  const {value,entry}=preview;preview=null;active=entry;
  w=value;candidate=null;undo=null;resetStats();view='roster';close();save(false,false,true);jump('A');render();window.scrollTo(0,0)
 }
 $('saveNow').onclick=()=>{if(!working)save(false,true)};
 $('localList').onclick=menu;
 return {resume,save,choose,accept,get pending(){return pending},get dirty(){return dirty}}
})();
