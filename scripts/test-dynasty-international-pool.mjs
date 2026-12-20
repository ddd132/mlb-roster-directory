import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import * as Season from '../docs/dynasty/season.js';
const require=createRequire(import.meta.url);
globalThis.Season=Season;
const O=require('../docs/dynasty/office'),A=require('../docs/dynasty/amateur');
const read=name=>require('../docs/dynasty/data/'+name+'.json');
const {columns,counts,...meta}=read('league');
const d={...meta,classes:{},intake:{},players:counts.flatMap((_,i)=>read('players-'+i).map(row=>
 Array.isArray(row)?Object.fromEntries(columns.map((k,j)=>[k,row[j]])):row))};
for(let y=1995;y<=2026;y+=2)Object.assign(d.classes,read('class-'+y));
for(let y=1995;y<=2026;y+=4)Object.assign(d.intake,read('intake-'+y));
const shohei=660271,ronald=660670,aroldis=547973;
const years=new Map();
for(let y=1995;y<=2026;y++){
 const rows=A.internationalRows(y,d.classes[y]);
 for(const [id] of rows){
  assert(!years.has(id),'duplicate original class '+id);
  years.set(id,y);
 }
 const w={year:y,ps:[],seed:28};
 A.init(w,O.min);
 const pool=A.pool(w,d,'intl');
 assert.equal(new Set(pool.map(p=>p.id)).size,pool.length);
 for(const p of pool)assert.equal(years.get(p.id),p.returning??y);
}
assert.equal(years.get(ronald),2014);
assert.equal(years.get(shohei),2017);
assert(!years.has(aroldis));
console.log('PASS 1995–2026 unique international classes:',years.size);
const open=(year,w=O.start(d,'OAK'))=>{
 w.year=w.season.year=year;
 w.day=95;w.phase='season';
 A.init(w,O.min,Season.teams);
 w.recruit.draftDone=true;
 return w
};
const find=(w,id)=>A.pool(w,d,'intl').find(p=>p.id===id);
const bid=(w,id,pay)=>O.commit(w,d,{op:'amateur',action:{op:'bid',market:'intl',id,pay}});
const a=open(2014);
a.teams.OAK.budget=1e8;
assert.equal(find(a,ronald).age,16);
assert.equal(find(a,ronald).ask,100000);
const signed=bid(a,ronald,200000);
assert.equal(O.by(signed,ronald).t,'OAK');
assert(!find(open(2015,signed),ronald));
assert.equal(find(open(2015,a),ronald).age,17);
assert(!find(open(2016,a),ronald));
console.log('PASS Acuña signed once, unsigned can return once');
const b=open(2017);
assert.equal(find(b,shohei).ask,2315000);
assert.throws(()=>bid(b,shohei,A.I.remaining(b,b.me)+1000),/額度/);
const after=bid(b,shohei,4000000);
assert.equal(O.by(after,shohei).r,'P');
assert.equal(after.recruit.used.OAK,4000000);
assert(!find(open(2018,after),shohei));
const second=open(2018,b);
const retry=find(second,shohei);
assert.deepEqual([retry.age,retry.returning,retry.ask],[24,2017,2315000]);
const won=bid(second,shohei,4000000);
assert.equal(won.ps.filter(p=>p.id===shohei).length,1);
assert.equal(O.by(won,shohei).entry.year,2018);
assert(!find(won,shohei));
for(const s of ['A','M','I','F','D','W','X']){
 O.by(won,shohei).s=s;
 assert(!find(won,shohei))
}
console.log('PASS Ohtani rollover, hard cap, duplicate guard across statuses');
const c=open(2009);
c.phase='winter';c.day=187;c.recruit.intlDone=true;
const winter=O.migrate(c,false,d.model);
assert(!O.by(c,aroldis));
assert.equal(O.by(winter,aroldis).s,'F');
assert.equal(O.by(winter,aroldis).start,2010);
assert.equal(O.migrate(winter,true,d.model).ps.filter(p=>p.id===aroldis).length,1);
const old=open(2010,c);
assert.equal(O.migrate(old,true,d.model).ps.filter(p=>p.id===aroldis).length,1);
const veteran=O.by(old,aroldis);
veteran.s='M';veteran.t='CIN';
assert.equal(O.by(O.migrate(old,true,d.model),aroldis).t,'CIN');
console.log('PASS Chapman winter FA, existing player retained, migration idempotent');
// Run AI signing and real year rollover, with a controlled winter snapshot.
function rollover(w){
 w.day=O.rules(w.year).len;w.phase='winter';
 return O.commit(w,d,{op:'next'})
}
const initial=open(2017);
const market=O.commit(initial,d,{op:'amateur',action:{op:'pass',market:'intl'}});
assert(market.recruit.intlDone);
const next=rollover(market);
assert.equal(next.year,2018);
assert.equal(Number(!!find(next,shohei))+Number(!!O.by(next,shohei)),1);
assert.equal(next.ps.filter(p=>p.id===shohei).length,Number(!!O.by(market,shohei)));
console.log('PASS 2017 AI close → 2018',O.by(next,shohei)?.t||'available for another offer');
const winter2018=open(2018);
winter2018.recruit.intlDone=true;
const fallback=rollover(winter2018);
assert.equal(fallback.ps.filter(p=>p.id===shohei).length,1);
assert.equal(O.by(fallback,shohei).basis,'intake');
console.log('PASS 2018 unsigned fallback into 2019');
assert.equal(O.by(fallback,shohei).r,'P');
const signed2018=bid(open(2018),shohei,4000000);
signed2018.recruit.intlDone=true;
const kept=rollover(signed2018);
assert.equal(kept.ps.filter(p=>p.id===shohei).length,1);
assert.equal(O.by(kept,shohei).entry.team,'OAK');
assert.equal(O.by(kept,shohei).t,'OAK');
console.log('PASS 2019 intake preserves actual signing and role');
