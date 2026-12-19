'use strict';
const assert=require('node:assert/strict');
const O=require('../docs/dynasty/office.js');
const w={year:2026,day:0,phase:'season',me:'LAN'};
const p={t:'LAN',s:'A',years:1,sv:860,active:0,md:0};
const pending=(player={},world={})=>O.pendingFA({...w,...world},{...p,...player});
for(const year of [1995,2020,2026]){
 assert.equal(pending({},{year}),true);
 assert.equal(pending({sv:859},{year}),false);
 assert.equal(pending({active:O.rules(year).len-1},{year,day:O.rules(year).len-1}),true);
}
console.log('PASS normal and shortened seasons, 6-year service threshold');
for(const s of ['A','R'])assert.equal(pending({s}),true);
for(const ilType of [10,15,60])assert.equal(pending({s:'I',ilType}),ilType!==60);
for(const s of ['M','D','W','X','F'])assert.equal(pending({s,pay:1500000}),false);
for(const change of [{t:'NYA'},{years:2},{arb:500000},{ext:{pay:900000,years:1}}])assert.equal(pending(change),false);
assert.equal(pending({sv:1032},{phase:'winter'}),false);
console.log('PASS 40-man membership, IL, contract and team exclusions');
const end={day:186};
assert.equal(pending({active:152,md:19},end),true);
assert.equal(pending({active:152,md:20},end),false);
assert.equal(pending({active:171,r5:{days:88}},end),false);
assert.equal(pending({active:171,r5:{days:89}},end),true);
console.log('PASS short options and Rule 5 limits');
