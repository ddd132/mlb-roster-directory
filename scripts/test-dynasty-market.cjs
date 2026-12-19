'use strict';
const assert=require('node:assert/strict');
const Market=require('../docs/dynasty/market'),D=require('../docs/dynasty/career');
const {columns,model}=require('../docs/dynasty/data/league.json');
const row=require('../docs/dynasty/data/players-0.json')[1];
const batter=Object.fromEntries(columns.map((k,i)=>[k,row[i]]));
const fake=(a,b)=>({byTeam:{A:{stats:{1:a}},B:{stats:{1:b}}}});
const H={warFor:()=>((id,n)=>({total:n}))};
for(const [name,age,war,b,c] of [['Berkman',29,8.3,8.1,7.4],['Crawford',28,3.4,2.1,1.4]]){
 const archive={2004:JSON.stringify(fake(b,0)),2003:fake(c,0)};
 const recent=Market.recent({year:2005,archive,season:fake(war-1,1)},H).get(1);
 assert.deepEqual(recent.war,[war,b,c]);assert(recent.star);
 for(let seed=0;seed<1000;seed++){
  const s=D.create(batter,model,seed);
  Object.assign(s,{age:age+1,year:2006,prior:true,away:1});
  const gap=Market.recent({year:2007,archive:{2005:fake(war,0)},season:fake(0,0)},H).get(1);
  assert(!D.advance(s,model,{recent:gap,gmLevel:0}).retired);
  Object.assign(s,{age:41,away:9});
  assert(!D.advance(s,model,{guaranteed:true,gmLevel:0}).retired);
  assert(D.advance(s,model,{gmLevel:0}).retired)
 }
 console.log('PASS',name,'1000 seeds: two idle seasons, guarantee, then retirement');
}
function market(free,full=false,locked=false,away=0){
 const p={id:1,s:'F',t:'FA',grade:62,sv:1100,age:29,pos:'LF',r:'B',career:{prior:true,away}};
 const team={budget:1000000,dead:Array(10).fill(0),board:{factor:1}};
 const ps=[p,...Array.from({length:full?40:0},(_,i)=>({id:2+i,t:'CPU',s:'R',pos:'RF',grade:40,years:locked?2:1,pay:100,opts:2,sv:0}))];
 const w={year:2005,me:'USER',teams:{USER:{},CPU:team},ps};
 Market.run(w,new Map([[1,{war:[8.3],form:7,star:true}]]),{
  club:(w,t)=>w.ps.filter(q=>q.t===t),forty:q=>q.s==='R',future:()=>({free}),nextPay:q=>q.pay,ask:()=>10000,min:()=>100,
  canRelease:q=>q.years===1,report:()=>({overall:62}),rules:()=>({limit:25,pitch:13})
 });
 assert(ps.filter(q=>q.s==='R').length<=40);
 assert(!ps.some(q=>q.t==='USER'));return p
}
assert.equal(market(9900,true).ext.years,7);
assert.equal(market(8000).ext.years,3);
assert.equal(market(5000).ext.years,1);
assert.equal(market(100,false,false,2).ext.pay,100);
assert.equal(market(100).s,'M');
assert.equal(market(0).s,'F');
assert.equal(market(10000,true,true).s,'M');
console.log('PASS full team, expiring contracts, three bid rounds, AAA, no budget, player club exclusion');
