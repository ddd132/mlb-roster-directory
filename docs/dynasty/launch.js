'use strict';
let working=false;
async function dataFile(name) {
  const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),25000);
  try {
    const res=await fetch('./data/'+name+'.json',{signal:ctrl.signal,mode:'same-origin',cache:'no-cache'});
    if(!res.ok)throw Error('HTTP '+res.status);
    return await res.json()
  } catch(err) {
    throw Error('讀取 '+name+' 失敗（'+(err.name==='AbortError'?'連線逾時':err.message)+'）')
  } finally { clearTimeout(timer) }
}
function showGame(){
  document.body.classList.remove('starting');
  $('launch').hidden=true
}
async function startLeague(){
  const status=document.getElementById('progress'),hint=document.getElementById('hint');
  try {
    if(typeof Office==='undefined'||typeof render5!=='function'||typeof render!=='function')throw Error('遊戲程式載入不完整');
    status.textContent='讀取 1995 年聯盟資料…';
    globalThis.Season=await import('./season.js?v=50-shortage-fix');
    const [talent,ranks,league]=await Promise.all(['talent','ranks','league'].map(dataFile));
    Growth.load(talent);Prospects.load(ranks);
    const {columns,counts,...meta}=league;
    let total=0;
    const parts=await Promise.all(counts.map(async(count,i)=>{
      const rows=await dataFile('players-'+i);
      if(rows.length!==count)throw Error('球員名單不完整');
      total+=count;
      if(!status.dataset.failed)status.textContent='已讀取 '+total.toLocaleString('en-US')+' / 5,694 名球員';
      return rows.map(row=>Array.isArray(row)?Object.fromEntries(columns.map((key,j)=>[key,row[j]])):row)
    }));
    if(total!==5694||Object.keys(meta.teams).length!==28)throw Error('開季資料不完整');
    d={...meta,players:parts.flat(),intake:{},classes:{}};
    status.textContent='正在接續最近進度…';
    w=location.search==='?layout-test=1'?O.start(d):await Progress.resume();
    if(!w)return;
    O.validate(w);
    const honors = !w.dismissed && new URLSearchParams(location.search).get('view') === 'honors';
    if(october())view='october';
    if(honors) Front.openHonors();
    render();
    showGame();
    if(honors) $('orgview').scrollIntoView({block:'start'})
  } catch(err){
    status.dataset.failed='true';
    status.textContent='無法啟動王朝模式';
    hint.textContent=err.message+'。請檢查網路後重新載入。';
    console.error(err)
  }
}
// Read the relevant intake block only when the GM advances to a new year.
// Failed downloads must never result in a season without that year's rookies.
async function simulate(action){
  if(working)return;
  working=true;
  $('busy-label').textContent=action.op==='playoffs'?'正在模擬季後賽…':action.op==='next'?'正在準備新球季…':'正在推進聯盟日曆…';
  $('busy').hidden=false;
  document.querySelector('header').inert=true;
  $('game').inert=true;
  try{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    const y=w.year;
    if(action.op==='next'&&y>=1995&&y<=2026&&!d.intake[y]){
      const block=1995+Math.floor((y-1995)/4)*4;
      const data=await dataFile('intake-'+block);
      for(let i=block;i<block+4;i++){
        if(!Array.isArray(data[i])||!data[i].length)throw Error(i+' 年新秀資料不完整')
      }
      d.intake=data
    }
    const result=await calculate(action);
    if(action.manual&&result.season.post?.live){candidate=result;working=false;cmd('yes')}
    else preview(action,result)
  }catch(err){problem(err)}
  finally{
    $('busy').hidden=true;
    document.querySelector('header').inert=false;
    $('game').inert=false;
    working=false
  }
}
startLeague();

async function calculate(action){
 if(!['clock','playoffs'].includes(action.op)||typeof Worker==='undefined'||!globalThis.structuredClone)return O.commit(w,d,action);
 const end=Math.min(w.day+(action.days||0),O.rules(w.year).len);
 let worker;
 try{
  worker=new Worker('./simulate.js?v=51-callup-priority');
  return await new Promise((resolve,reject)=>{
   worker.onerror=e=>{e.preventDefault();resolve(null)};
   worker.onmessage=({data})=>{
    if(data.failed)return reject(Error(data.failed));
    if(data.day!=null){$('busy-label').textContent='模擬賽事中　'+data.day+' / '+end+' 天';return}
    resolve(data.world)
   };
   worker.postMessage({world:w,model:d.model,action})
  })
 }finally{worker?.terminate()}
}
