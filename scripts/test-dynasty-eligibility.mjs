import * as S from '../docs/dynasty/season.js'
import {createRequire} from 'node:module'
const require=createRequire(import.meta.url)
const O=require('../docs/dynasty/office'), D=require('../docs/dynasty/career'),{columns,counts,...meta}=require('../docs/dynasty/data/league.json')
require('../docs/dynasty/development').load(require('../docs/dynasty/data/talent.json'))
require('../docs/dynasty/prospects').load(require('../docs/dynasty/data/ranks.json'))
const d={...meta,players:counts.flatMap((n,i)=>require('../docs/dynasty/data/players-'+i+'.json').map(row=>!Array.isArray(row)?row:Object.fromEntries(columns.map((k,j)=>[k,row[j]]))))}

import assert from 'node:assert/strict'
global.Season=S

const start=O.start(d,'OAK')
const play=w=>O.commit(w,d,{op:'clock',days:1})
function setup(room=true){
 const w=structuredClone(start),a=O.club(w)
 for(const p of a)if(S.positionsFor(p).includes('C')){
  if(p.s==='A')w.season.usage[p.id]={until:4}
  else p.s='M'
 }
 const chosen=a.find(p=>p.s==='M'&&S.positionsFor(p).includes('C'))
 for(const p of a)if(p!==chosen&&S.positionsFor(p).includes('C')&&p.s==='M')p.recall=4
 if(room)Object.assign(a.find(p=>p.s==='A'&&p.pos==='LF'),{s:'R',opts:3,sv:0})
 return {w,a,chosen}
}
{
 const {w,a,chosen}=setup(false)
 const old=JSON.stringify(w)
 const z=play(w)
 assert.equal(O.by(z,chosen.id).active,1)
 assert(a.some(p=>p.s==='A'&&O.by(z,p.id).s==='R'))
 assert.equal(O.info(z).n,O.info(w).n)
 assert.equal(JSON.stringify(w),old)
 console.log('PASS active full, unchanged input')
}
{
 const {w,a,chosen}=setup()
 while(O.info(w).n40<40)a.find(p=>p.s==='M'&&p.pos!=='C'&&p.opts>0&&p.sv<860).s='R'
 const loan=play(w)
 assert(loan.season.byTeam.OAK.stats[chosen.id].bat.G)
 assert.equal(O.by(loan,chosen.id).s,'M')
 assert.equal(O.info(loan).n40,40)
 console.log('PASS 40 full')
 chosen.s='R';a.find(p=>p.s==='R'&&p.pos!=='C').s='M';chosen.opts=3;chosen.sv=0
 const z=play(w)
 assert.equal(O.by(z,chosen.id).active,1)
 assert.equal(O.info(z).n40,40)
 console.log('PASS recall within 40')
}
{
 const {w,a,chosen}=setup()
 chosen.pay=0;chosen.years=0
 const z=play(w),p=O.by(z,chosen.id)
 assert(O.forty(p));assert.equal(p.active,1);assert.equal(p.pay,O.min(w.year))
 assert.equal(z.season.byTeam.OAK.stats[p.id].bat.G,1)
 assert(!z.season.farm?.[p.id])
 console.log('PASS M to 40 to active, salary, service, game, no farm duplication')
}
{
 const w=structuredClone(start)
 for(const p of O.club(w).filter(O.live))if(p.r==='P')w.season.usage[p.id]={lastStart:0}
 for(const p of O.club(w))if(p.r==='P'&&!O.live(p))p.recall=5
 const z=play(w)
 assert(z.season.results.some(g=>g.pair.includes(z.me)))
 assert(O.club(z).filter(p=>p.r==='P'&&p.recall===5).every(p=>!O.live(p)))
 console.log('PASS no SP recovered via emergency starter without breaking recall wait')
}
{
 const w=structuredClone(start)
 for(const p of O.club(w).filter(O.live))if(p.r==='P'&&p.career.units[0].mu[4]<49)w.season.usage[p.id]={until:3}
 const sp=O.club(w).filter(p=>O.live(p)&&p.r==='P'&&p.career.units[0].mu[4]>=49)
 for(const p of sp.slice(1))w.season.usage[p.id]={until:3}
 for(const p of O.club(w))if(p.r==='P'&&!O.live(p))p.recall=5
 const z=play(w)
 assert(z.season.results.some(g=>g.pair.includes(z.me)))
 assert(O.club(z).filter(p=>p.r==='P'&&p.recall===5).every(p=>!O.live(p)))
 console.log('PASS no RP recovered without breaking recall wait')
}
{
 const {w,chosen}=setup()
 chosen.recall=5
 const z=play(w)
 assert(z.season.results.some(g=>g.pair.includes(z.me)))
 assert.notEqual(O.by(z,chosen.id).s,'A')
 console.log('PASS recall waiting period respected while emergency defense prevents freeze')
}
{
 const w=structuredClone(start)
 const hitters=O.club(w).filter(p=>p.r==='B'&&O.live(p))
 for(const p of hitters.filter(p=>p.pos==='C').slice(1))w.season.usage[p.id]={until:2}
 const z=play(w)
 const players=Object.values(z.season.byTeam).flatMap(t=>Object.keys(t.stats))
 for(const id of players)assert.equal(O.by(z,id).active,1)
 console.log('PASS one catcher, all appearances earned service')
}
