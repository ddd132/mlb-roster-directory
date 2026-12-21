'use strict';
const assert=require('node:assert/strict');
const dir='../docs/dynasty/',O=require(dir+'office.js'),D=require(dir+'career.js'),Farm=require(dir+'farm.js'),A=require(dir+'amateur.js'),H=require(dir+'hall.js');
const d=require(dir+'data/league.json'),id=660271;
d.players=d.counts.flatMap((_,i)=>require(dir+'data/players-'+i+'.json').map(r=>Array.isArray(r)?Object.fromEntries(d.columns.map((k,j)=>[k,r[j]])):r));
d.classes=require(dir+'data/class-2017.json');
function league(year){
 const w=O.start(d,'OAK');
 w.year=year;Season.init(w);A.init(w,O.min);return w
}
// Reproduce the old P-only reliever assignment with an active Oakland roster slot.
function legacy(year){
 const w=league(year),p=O.club(w).find(x=>x.r==='P'&&x.s==='A'&&x.career.units[0].mu[4]<49);
 p.id=p.career.pid=id;p.name='Shohei Ohtani';p.age=25;p.career.age=24;p.career.year=year-1;p.pos='P';p.start=2018;
 return w
}
function play(w,n){
 for(let i=0;i<n;i++,w.day++)Season.playDay(w,d,D,187,null,[['OAK','SEA']]);
 return w.season.byTeam.OAK.stats
}
const develop=(w,id)=>O.commit(w,d,{op:'develop',id});
(async()=>{
 global.Season=await import(dir+'season.js');
 for(const year of [2019,2022,2023]){
  const raw=legacy(year),before=O.info(raw),w=O.migrate(raw,false,d.model),p=O.by(w,id);
  assert.deepEqual(O.info(w),before);assert.equal(p.pos,'SP/DH');
  assert.deepEqual(p.career.units.map(u=>u.r),['P','B']);
  assert.deepEqual(p.career.units[0].v,O.by(raw,id).career.units[0].v);
  assert.deepEqual(O.by(O.migrate(w,false,d.model),id).career,p.career);
  // A fixed game seed with a first-week 60-day injury under the historical position profiles.
  if(year===2023)w.seed=174;
  const a=play(w,15)[id],lines=w.season.results.map(g=>g.box[0].filter(x=>x[0]===id));
  if(year===2023){assert.equal(w.season.usage[id].ilType,60);assert.ok(lines.slice(5).every(x=>!x.length))}
  else assert.ok(a.pitch.GS>=2&&a.bat.PA>=25);
  assert.equal(lines.some(x=>x.length===2),year>=2022);
  for(const [role,key,keys] of [[0,'PA',Season.BAT_KEYS],[1,'O',Season.PITCH_KEYS]]){
   const total=lines.flat().filter(x=>x[1]===role).reduce((s,x)=>s+x[2+keys.indexOf(key)],0);
   assert.equal(total,(role?a.pitch:a.bat)[key])
  }
  const war=H.warFor(w.season)(id,a,'OAK');
  assert.ok(Number.isFinite(war.total));assert.equal(war.total,war.pitch+war.bat);
  const byRole=Object.fromEntries(['P','B'].map(r=>[r,Season.line(w.season,{id,r})]));
  const row=D.advance(structuredClone(p.career),d.model,{gmLevel:7,mlb:byRole.P,missed:0,byRole});
  assert.deepEqual(row.lines.map(x=>x.n),[a.pitch.BF,a.bat.PA]);
  assert.ok(row.report.every(r=>Number.isFinite(r.overall)));
  console.log('PASS',year,'GS',a.pitch.GS,'PA',a.bat.PA,'both',lines.filter(x=>x.length===2).length,'WAR',war.total.toFixed(2));
 }
 const intl=league(2017);intl.recruit.draftDone=true;intl.day=intl.recruit.intlDay;
 assert.equal(A.pool(intl,d,'intl').find(p=>p.id===id).pos,'SP/DH');
 const signed=O.commit(intl,d,{op:'amateur',action:{op:'bid',market:'intl',id,pay:4000000}});
 const rookie=O.by(signed,id);assert.equal(rookie.t,'OAK');assert.equal(rookie.career.units.length,2);
 for(let i=0;i<18;i++,signed.day++)Farm.day(signed,D,d.model);
 const rows=Object.values(signed.season.farm[id]);
 assert.ok(rows.some(r=>r.role==='P'&&r.GS>=2)&&rows.some(r=>r.role==='B'&&r.n>15));
 console.log('PASS international signing and farm',rows.map(r=>[r.role,r.G,r.n]));
 const base=league(1995),ids=[124696,122775,119228];
 for(const i of ids)O.by(base,i).career.units[0].v.fill(24,0,4);
 const on=ids.reduce(develop,base);
 assert.throws(()=>develop(base,O.club(base,'SEA')[0].id));
 assert.equal(O.by(develop(on,ids[0]),ids[0]).focusTeam,undefined);
 const active=O.migrate(JSON.parse(JSON.stringify(on)),true,d.model);
 assert.ok(ids.every(i=>O.by(active,i).focusTeam==='OAK'));
 const simulate=w=>O.commit(w,d,{op:"clock",days:18}).season.byTeam.OAK.stats;
 const off=simulate(base),yes=simulate(active);
 for(const [j,k] of ['bat','pitch','pitch'].entries()){
  const key=['PA','GS','G'][j],value=a=>a[ids[j]]?.[k][key]||0;
  console.log('Focus',key,value(off),'->',value(yes));assert.ok(value(yes)>value(off))
 }
 const injured=develop(league(2019),ids[0]);injured.season.usage[ids[0]]={until:7};
 assert.ok(!play(injured,6)[ids[0]]);
 const farm=league(2019),a=O.club(farm).filter(p=>p.s==='M'&&p.r==='B').slice(0,20);
 for(const p of a)p.level=6;
 const focused=develop(farm,a[0].id);
 for(const w of [farm,focused])for(;w.day<21;w.day++)Farm.day(w,D,d.model);
 const games=w=>w.season.farm[a[0].id]?.OAK6?.G||0;
 console.log('Farm G',games(farm),'->',games(focused));assert.ok(games(focused)>games(farm));
 console.log('PASS focus, injury, roster, persistence and removal')
})().catch(e=>{console.error(e);process.exitCode=1});
