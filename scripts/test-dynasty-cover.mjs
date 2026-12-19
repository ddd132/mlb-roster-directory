import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as Season from '../docs/dynasty/season.js';
import {fieldingSkill,canField} from '../docs/draft/fielding.js';
const source=f=>fs.readFileSync(new URL('../docs/dynasty/'+f+'.js',import.meta.url),'utf8');
const O=vm.runInNewContext(source('office').replace('return {M,contract','return {registerForGame,priority,M,contract')+'\nOffice',{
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
const moduleText=source('season').replaceAll("'../draft/","'"+new URL('../docs/draft/',import.meta.url).href)+'\nexport {makePlayer}';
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
 assert.throws(()=>play(x),/沒有可合法下放/);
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
