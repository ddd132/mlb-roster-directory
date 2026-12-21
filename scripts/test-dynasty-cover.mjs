import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Season from '../docs/dynasty/season.js';
import {fieldingSkill,canField} from '../docs/draft/fielding.js';
const source=f=>fs.readFileSync(new URL('../docs/dynasty/'+f+'.js',import.meta.url),'utf8');
const O=vm.runInNewContext(source('exchange')+'\n'+source('negotiations')+'\n'+source('office').replace('return {M,E,N,contract','return {registerForGame,priority,M,E,N,contract')+'\nOffice',{
 DynastyMarket:{},TeamHall:{},Farm:{},Amateur:{ranks:{rank:()=>0}},Dynasty:{},management:()=>({report:(w,p)=>({overall:p.grade})})
});
const D={environment:()=>[.22,.08,.03,.18],rates:()=>[.22,.08,.03,.18]};
function world(of){
 const w={ps:[],me:'OAK',day:65,year:2012,seed:34,teams:{},log:[],phase:'season'};
 for(const t of ['OAK','CLE']){
  w.teams[t]={name:t,dead:[],fees:0,budget:2e8,dev:0,board:{team:{}}};
  const positions=['C','1B','2B','SS','3B',...(t==='OAK'?of:['LF','CF','RF'])];
  while(positions.length<14)positions.push('DH');
  positions.push(...Array(5).fill('SP'),...Array(6).fill('RP'),...Array(14).fill('DH'),'RF','CF');
  positions.forEach((pos,i)=>{
   const id=w.ps.length+1,v=[50,50,50,50,pos==='RP'?35:55,50,56];
   w.ps.push({id,name:'P'+id,t,pos,r:i>=14&&i<25?'P':'B',grade:i===39?65:50,level:i===40?2:6,
    s:i<25?'A':i<39?'R':'M',age:23,sv:0,opts:3,times:0,pay:0,years:0,career:{units:[{mu:v,v}]}})
  })
 }
 for(const t of Season.teams)w.teams[t]??={board:{}};Season.init(w);return w
}
const game=(x,pairs=[["OAK","BAL"]])=>Season.playDay(x,{},D,187,null,pairs,(...args)=>O.registerForGame(x,()=>{},...args));
function play(w){
 const depth=new Map(O.priority(w,O.club(w)).map((p,i)=>[p.id,i]));
 Season.playDay(w,{},D,187,depth,[['OAK','CLE']],(...args)=>O.registerForGame(w,()=>{},...args));
 assert.equal(w.season.results.length,1);
 assert(w.season.results[0].played.every(id=>w.ps[id-1].s==='A'));
 assert.equal(O.info(w).n,25);assert(O.info(w).n40<=40)
}
const w=world(['RF','CF']);play(w);
assert.equal(w.ps[39].s,'A');assert.equal(O.info(w).n40,40);
assert.equal(O.club(w).filter(p=>p.times===1&&p.s==='R').length,1);
console.log('PASS 25/25 39/40, ranked farm promotion and legal option');
for(const pos of ['LF','CF','RF']){
 const x=world([pos,pos,pos]);play(x);assert.equal(x.log.length,0);
 const field=Object.values(x.season.byTeam.OAK.stats).flatMap(s=>Object.keys(s.field));
 for(const k of ['LF','CF','RF'])assert(field.includes(k));
}
console.log('PASS all three outfield directions with no roster change');
const moduleText=source('season').replaceAll("'./","'"+new URL('../docs/dynasty/',import.meta.url).href).replaceAll("'../draft/","'"+new URL('../docs/draft/',import.meta.url).href)+'\nexport {makePlayer}';
const {makePlayer}=await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));
for(const pos of ['LF','CF','RF']){
 const p=makePlayer({...w.ps[5],pos},{},D,2012,{});
 const native=fieldingSkill(p,pos);
 assert(native.range>0);assert(!canField(p,'C'));
 for(const k of ['LF','CF','RF'])if(k!==pos){
  const skill=fieldingSkill(p,k);
  assert(Math.abs(native.range-skill.range-(k==='CF'?.029:.012))<1e-9);
  assert(skill.errorRate>native.errorRate)
 }
}
console.log('PASS six shifts apply range and error penalties exactly once');
{
 const x=world(['CF','RF']);x.ps[40].s='R';play(x);
 assert.equal(x.ps[40].s,'A');assert.equal(x.ps[39].s,'M');
 console.log('PASS 40/40 recall without waivers')
}
{
 const x=world(['CF','RF']);
 for(const p of O.club(x).filter(O.live))p.opts=0;
 game(x,[['OAK','CLE']]);
 assert(x.season.results[0].played.includes(x.ps[39].id));
 assert(!x.ps.some(p=>p.s==='W'||p.s==='D'));assert.equal(x.ps[39].s,'M');
 console.log('PASS protected roster cannot be auto-waived')
}
{
 const x=world(['LF','CF','RF']);x.day=175;
 for(const p of [...x.ps]){
  if(p.t==='CLE')p.t='SLN';
  x.ps.push({...p,id:p.id+100,t:p.t==='OAK'?'DET':'CHN'})
 }
 for(const t of ['SLN','DET','CHN'])x.teams[t]={...x.teams.CLE,name:t};
 const pitchers=x.ps.filter(p=>p.t==='SLN'&&p.r==='P');
 for(const p of pitchers.filter(p=>p.pos==='SP'))x.season.usage[p.id]={outs:540,seasonStarts:31,lastStart:169};
 const [hurt,tired]=pitchers.filter(p=>p.pos==='RP');
 x.season.usage[hurt.id]={until:190};
 x.season.usage[tired.id]={pitches:[[174,35]]};
 const before=JSON.stringify(x.ps);
 const advance=()=>Season.playDay(x,{},D,187,null,[['OAK','DET'],['SLN','CHN']],(...args)=>O.registerForGame(x,()=>{},...args));
 advance();
 const opener=pitchers.find(p=>x.season.usage[p.id]?.lastStart===175);
 assert(opener&&opener.pos==='RP'&&opener!==hurt&&opener!==tired);
 assert(x.season.usage[opener.id].outs<=6);
 assert.equal(JSON.stringify(x.ps),before);
 assert.equal(x.season.results.length,2);
 x.day++;advance();
 assert.equal(x.season.usage[opener.id].lastStart,175);
 assert.equal(x.season.results.length,4);
 for(let i=0;i<6;i++){x.day++;advance()}
 assert.equal(x.season.results.length,16);
 assert.equal(x.season.byTeam.SLN.w+x.season.byTeam.SLN.l,8);
 assert.equal(JSON.stringify(x.ps),before);
 assert(pitchers.some(p=>p.pos==='SP'&&x.season.usage[p.id].outs>540));
 for(const g of x.season.results)for(const id of g.played)
  assert(x.ps.some(p=>p.id===id&&p.s==='A'&&g.pair.includes(p.t)));
 console.log('PASS SLN rotation exhausted, eight dates including OAK-DET, rested registered openers only')
}
function baltimore(){
 const x=world(['LF','CF','RF']);x.day=175;
 x.teams.BAL={...x.teams.CLE,name:'BAL'};
 for(const p of x.ps)if(p.t==='CLE')p.t='BAL';
 const bats=x.ps.filter(p=>p.t==='BAL'&&p.r==='B');
 // Eight healthy hitters, no reserves, 21 short IL slots and a full 40.
 for(const p of bats.slice(8,29)){
  p.s='I';p.ilType=15;x.season.usage[p.id]={until:190,ilType:15}
 }
 return x
}
function checkNine(x){
 const g=x.season.results.at(-1);
 const bats=g.played.map(id=>x.ps.find(p=>p.id===id)).filter(p=>p.t==='BAL'&&p.r==='B');
 assert(new Set(bats.map(p=>p.id)).size>=9);
 assert(bats.every(p=>p.s==='A'&&!(x.season.usage[p.id]?.until>x.day)));
 assert(O.info(x,'BAL').n40<=40);assert(O.info(x,'BAL').n<=O.info(x,'BAL').limit)
}
{
 const x=baltimore(),oak=JSON.stringify(O.club(x));
 assert.equal(O.info(x,'BAL').n40,40);
 game(x);checkNine(x);
 assert.equal(JSON.stringify(O.club(x)),oak);
 assert.equal(x.ps.filter(p=>p.t==='BAL'&&p.s==='W'&&p.pos==='RP').length,1);
 assert.equal(x.ps.filter(p=>p.s==='I').length,21);
 console.log('PASS BAL short IL full 40, no reserve, legal call-up, OAK unchanged')
}
{
 const x=baltimore();
 const farm=x.ps.filter(p=>p.t==='BAL'&&p.s==='M');
 for(const p of farm)p.recall=185;
 const fa={...farm[0],id:500,t:'FA',s:'F',recall:0};
 x.ps.push(fa);game(x);checkNine(x);
 assert(fa.t==='BAL'&&fa.s==='A'&&fa.years===1&&fa.pay>0);
 assert(farm.every(p=>p.s==='M'));
 console.log('PASS BAL no recall eligible, signed and registered healthy free agent')
}
{
 const x=baltimore();
 for(const p of x.ps.filter(p=>p.t==='BAL'&&p.r==='P'))p.years=3;
 const before=JSON.stringify(x.ps);game(x);
 const stats=x.season.byTeam.BAL.stats;
 const sub=x.ps.find(p=>p.t==='BAL'&&p.r==='P'&&stats[p.id]?.bat.G);
 assert(sub&&sub.s==='A'&&!stats[sub.id].pitch.G);
 assert.equal(JSON.stringify(x.ps),before);
 console.log('PASS protected full 40, emergency batter cannot pitch or change saved role')
}
{
 const x=baltimore();
 for(const p of [...x.ps].filter(p=>p.t==='OAK')){
  for(const [i,t] of ['SLN','DET'].entries()){
   x.teams[t]??={};
   x.teams[t]={...x.teams.OAK,name:t};
   const id=p.id+100*(i+1);
   x.ps.push({...p,t,id});
   if(t==='SLN'&&p.pos==='SP')x.season.usage[id]={outs:540,seasonStarts:31,lastStart:169}
  }
 }
 for(let i=0;i<8;i++,x.day++){
  game(x,[['OAK','DET'],['SLN','BAL']]);
  assert.equal(x.season.results.length,2*(i+1));
  const g=x.season.results.at(-1);
  const played=g.played.map(id=>x.ps.find(p=>p.id===id));
  assert(played.every(p=>p.s==='A'&&g.pair.includes(p.t)));
  assert(played.filter(p=>p.t==='BAL'&&x.season.byTeam.BAL.stats[p.id].bat.G).length>=9);
  assert(O.info(x,'BAL').n40<=40)
 }
 console.log('PASS OAK-DET and SLN-BAL, simultaneous lineup and rotation shortage, eight days')
}
{
 const x=baltimore();
 const catcher=x.ps.find(p=>p.t==='BAL'&&p.pos==='C');
 x.season.usage[catcher.id]={until:180};
 const farm=x.ps.filter(p=>p.t==='BAL'&&p.s==='M');
 farm[0].pos='C';
 const extra={...farm[0],id:501,pos:'DH'};x.ps.push(extra);
 game(x);checkNine(x);
 assert.equal(farm[0].s,'A');assert.equal(extra.s,'A');
 assert(!x.season.results[0].played.includes(catcher.id));
 assert.equal(O.info(x,'BAL').n40,40);
 console.log('PASS seven bats, catcher and DH filled together, injured catcher excluded')
}
{
 const x=baltimore();
 const spare=x.ps.find(p=>p.t==='BAL'&&p.s==='I');
 spare.s='R';delete x.season.usage[spare.id];
 game(x);checkNine(x);assert.equal(spare.s,'A');
 assert(!x.ps.some(p=>p.s==='W'));
 console.log('PASS 40-man reserve precedes a waiver or signing')
}
{
 const x=baltimore();x.day=65;
 const inactive=x.ps.filter(p=>p.t==='BAL'&&p.s==='I');
 for(const p of inactive.slice(0,6))p.s='A';
 assert.equal(O.info(x,'BAL').n,25);
 game(x);checkNine(x);
 assert.equal(O.info(x,'BAL').n,25);assert.equal(O.info(x,'BAL').n40,40);
 assert(!x.ps.some(p=>p.t==='BAL'&&p.s==='R'));
 console.log('PASS full active and 40, one transaction frees both slots')
}
for(const mode of ['tired','rotation','two missing']){
 const x=baltimore(),bal=x.ps.filter(p=>p.t==='BAL');
 for(const p of bal.filter(p=>p.r==='P')){
  p.years=3;
  if(p.pos==='RP'){
   if(mode==='rotation'){p.pos='SP';p.career=structuredClone(p.career);p.career.units[0].mu[4]=55}
   else x.season.usage[p.id]={pitches:[[174,32]]}
  }
 }
 if(mode==='two missing')x.season.usage[bal[2].id]={until:180};
 const before=JSON.stringify(x.ps);
 game(x);
 const stats=x.season.byTeam.BAL.stats;
 const bats=bal.filter(p=>stats[p.id]?.bat.G);
 assert.equal(bats.length,9);
 assert(bats.every(p=>p.s==='A'&&!stats[p.id].pitch.G));
 assert.equal(JSON.stringify(x.ps),before);
 console.log('PASS BAL without a rested reliever: '+mode)
}
{
 const x=world(['LF','CF']);x.day=185;
 const mine=O.club(x),reserved=mine.filter(p=>p.s==='R').slice(0,4);
 for(const p of reserved){p.s='I';p.ilType=60}
 mine[39].s='R';mine[39].recall=190;
 const before=JSON.stringify(x.ps);
 game(x,[['OAK','CLE']]);
 assert.equal(JSON.stringify(x.ps),before);
 assert.equal(O.info(x).n40,36);
 assert(Object.values(x.season.byTeam.OAK.stats).some(s=>s.field.RF));
 console.log('PASS September OF covered without consuming 60-day IL slots or waiving anyone')
}

{
 const x=world(['RF','CF']);x.year=2013;x.day=51;
 const mine=O.club(x);
 for(const p of mine.slice(11,14)){p.r='P';p.pos='RP';p.career.units[0].mu[4]=35}
 mine[25].s='R';mine[40].s='R';mine[40].recall=55;
 assert.equal(O.info(x).n,25);assert.equal(O.info(x).n40,40);assert.equal(O.info(x).pitch,14);
 const before=JSON.stringify(x.ps);
 game(x,[['OAK','CLE']]);
 assert(x.season.byTeam.OAK.stats[mine[39].id].field.LF);
 assert.equal(JSON.stringify(x.ps),before);
 console.log('PASS OAK 2013 25/25 14 arms 11 bats 40/40, temporary LF, unchanged roster')
}

// Isolate a short start and an exhausted bullpen without relying on any private save.
function depleted(t,bench=true,short=false){
 const x=world(['LF','CF','RF']),a=O.club(x,t);
 const starters=a.filter(p=>p.pos==='SP'),relievers=a.filter(p=>p.pos==='RP');
 const u=x.season.usage;
 for(const p of starters)u[p.id]={seasonStarts:25,outs:531,lastStart:60}; // 3 outs left
 for(const p of relievers)u[p.id]={outs:231,reliefOuts:231};
 const left=short?3:12;
 u[relievers[0].id]={outs:231-left,reliefOuts:231-left};
 if(!bench)for(const p of a.slice(9,14))u[p.id]={until:90};
 return {x,a,arm:relievers[0]}
}
{
 const {x,a,arm}=depleted('CLE',true,true);
 const before=JSON.stringify(x.ps);
 game(x,[['OAK','CLE']]);
 const stats=x.season.byTeam.CLE.stats;
 assert(stats[arm.id].pitch.G&&x.season.usage[arm.id].outs<=231);
 const backups=a.filter(p=>p.r==='B'&&stats[p.id]?.pitch.G);
 assert(backups.length&&backups.every(p=>p.s==='A'&&!stats[p.id].bat.G));
 assert.equal(JSON.stringify(x.ps),before);
 assert.equal(x.season.results.length,1);
 console.log('PASS short relief, then unused registered emergency bat, no role or roster changes')
}
{
 const {x,a}=depleted('CLE');
 const rp=a.slice(25,29);
 for(const p of rp){p.r='P';p.pos='RP';p.career.units[0].mu[4]=35}
 rp[0].recall=x.day+1;
 const oak=JSON.stringify(O.club(x));
 game(x,[['CLE','OAK']]);
 assert.equal(rp[0].s,'R');assert(rp.slice(1).every(p=>p.s==='A'));
 assert.equal(O.info(x,'CLE').n,25);assert.equal(O.info(x,'CLE').n40,39);
 assert(!a.some(p=>p.s==='W'||p.s==='D'));assert.equal(JSON.stringify(O.club(x)),oak);
 console.log('PASS AI refills to four legal arms, recall wait and full active roster respected')
}
for(const [t,pair,me] of [['CLE',['OAK','CLE'],'OAK'],['CLE',['CLE','OAK'],'OAK'],['OAK',['CLE','OAK'],'OAK'],['CLE',['OAK','CLE'],'DET']]){
 const {x}=depleted(t,false);x.me=me;
 assert.throws(()=>game(x,[pair]),e=>e.rosterPause&&e.team===t&&e.message.includes('（'+t+'）')&&
   e.message.includes(t===me?'請調整一軍後援':'你的球隊不需調整'));
 assert.equal(x.season.results.length,0);assert.equal(x.season.byTeam[t].w+x.season.byTeam[t].l,0);
 console.log('PASS exhausted side '+t+', '+pair.join('-')+', GM '+me+', no partial game')
}
