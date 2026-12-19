// Run with Node 22.13+ from the repository root.
'use strict';
const assert=require('node:assert/strict');
const root=__dirname+'/../docs/dynasty/';
const O=require(root+'office.js'),league=require(root+'data/league.json');
const d={...league,players:league.counts.flatMap((_,i)=>require(root+'data/players-'+i+'.json')).map(r=>Array.isArray(r)?Object.fromEntries(league.columns.map((k,i)=>[k,r[i]])):r)};
global.Season=require(root+'season.js');
const w=O.start(d),club=O.club(w),mine=s=>club.filter(p=>p.s===s);
const commit=(base,op,x={})=>O.commit(base,d,{op,...x});
const reserve=mine('R')[0],active=mine('A').find(p=>!O.canDown(w,p)),out={op:'down',id:active.id};
const ranked=O.boardRows(w,club);
const scores=ranked.map(({p},i)=>({p,score:(ranked.length-1-i)*5+(O.farmLevel(p)-1)*(ranked.length-1)})).sort((a,b)=>b.score-a.score);
const expected=scores.filter(({p})=>p.s==='M'&&!O.canDown(w,p)).map(({p})=>p);
let count=0;
function test(label,f){f();console.log('PASS',++count,label)}
test('1995 開局與 40 人自家新秀順位',()=>{
 assert.equal(w.ps.length,5694);
 assert.equal(O.info(w).n40,38);
 const a=commit(w,'fill');
 assert.equal(O.info(a).n40,40);
 assert.deepEqual(expected.slice(0,2).map(p=>O.by(a,p.id).s),['R','R']);
 assert.equal(O.info(a).n,28)
});
test('滿編升遷與下放同步，原存檔不變',()=>{
 const a=commit(w,'up',{id:reserve.id,out});
 assert.equal(O.by(a,reserve.id).s,'A');assert.equal(O.by(a,out.id).s,'R');
 assert.equal(O.info(a).n,28);assert.equal(active.s,'A');assert.equal(reserve.s,'R');
 assert.ok(O.by(a,out.id).recall>=10)
});
test('滿編保護、同時清出兩個名額與失敗回滾',()=>{
 const a=commit(w,'fill'),id=expected[2].id;
 assert.throws(()=>commit(a,'protect',{id,out}),/無法騰出/);
 assert.throws(()=>commit(a,'up',{id,out:{...out,op:'direct'}}),/確認/);
 const b=commit(a,'protect',{id,out:{id:reserve.id,op:'dfa'},consent:true});
 assert.equal(O.by(b,id).s,'R');assert.equal(O.by(b,reserve.id).s,'D');assert.equal(O.info(b).n40,40);
 const c=commit(a,'up',{id,out:{...out,op:'direct'},consent:true});
 assert.equal(O.by(c,id).s,'A');assert.equal(O.by(c,out.id).s,'W');assert.equal(O.by(c,out.id).due,2);
 assert.equal(O.info(c).n,28);assert.equal(O.info(c).n40,40);
 assert.equal(O.by(a,id).s,'M');assert.equal(O.by(a,out.id).s,'A')
});
test('讓渡僅限我方、批次僅處理 DFA，且須同意',()=>{
 assert.throws(()=>commit(w,'direct',{id:w.ps.find(p=>p.s==='R'&&p.t!==w.me).id,consent:true}),/權利/);
 assert.throws(()=>commit(w,'direct',{id:expected[0].id,consent:true}),/限球季/);
 let a=w;
 for(const p of [reserve,active])a=commit(a,'dfa',{id:p.id,consent:true});
 assert.throws(()=>commit(a,'waivePending'),/確認/);
 const b=commit(a,'waivePending',{consent:true});
 assert.equal(O.club(b).filter(p=>p.s==='W'&&p.due===2).length,2)
});
test('規則五倒數與選秀資格一致，涵蓋新舊年制',()=>{
 for(const [firstAge,start,y,n] of [[18,2022,2025,1],[18,2022,2026,0],[19,2023,2026,0],[19,2024,2026,1],[19,1995,1997,0],[18,2003,2005,2]]){
  const p={firstAge,start,s:'M'};assert.equal(O.rule5Years(p,y),n);assert.equal(O.eligible(p,y),!n);
  assert.equal(O.eligible({...p,s:'R'},y),false)
 }
 for(const p of w.ps.filter(p=>p.s==='M'))assert.ok(Number.isInteger(O.rule5Years(p,w.year)))
});
test('一軍補位跨 40 人內外比較，遵守召回與投手上限',()=>{
 const a=structuredClone(w);a.year=a.recruit.year=a.season.year=2026;
 const players=O.club(a),bats=players.filter(p=>p.s==='A'&&p.r==='B'&&p.pos!=='C');
 for(const p of bats.slice(0,3)){p.s='R';p.recall=10}
 assert.equal(O.info(a).pitch,13);
 const ranked=O.boardRows(a,players);
 const top=ranked.map(({p},i)=>({p,score:(ranked.length-1-i)*5+(O.farmLevel(p)-1)*(ranked.length-1)}))
  .filter(({p})=>p.r==='B'&&['M','R'].includes(p.s)&&!p.recall).sort((x,y)=>y.score-x.score)[0].p;
 const b=commit(a,'fill');
 assert.equal(O.info(b).pitch,13);assert.equal(O.info(b).n,26);assert.equal(O.by(b,top.id).s,'A');
 assert.ok(O.spaceOptions(b,O.club(b).find(p=>p.s==='R'&&p.r==='P'),'up').options.every(o=>o.q.r==='P'));
 assert.ok(bats.slice(0,3).every(p=>O.by(b,p.id).s==='R'))
});
test('傷兵補位優先同角色，保留 60 天 IL 空間，未簽 FA',()=>{
 const a=structuredClone(w),q=mine('A').find(p=>p.r==='P');
 a.season.usage[q.id]={until:60,ilType:60};O.health(a);O.validate(a);
 assert.equal(O.info(a).n,28);assert.equal(O.info(a).pitch,13);assert.equal(O.info(a).n40,39);
 assert.equal(O.by(a,q.id).s,'I');assert.equal(a.ps.filter(p=>p.s==='F').length,w.ps.filter(p=>p.s==='F').length)
});
test('預算不足不強行填滿 40 人，預留撤回 DFA 空間',()=>{
 const a=structuredClone(w);a.teams[a.me].budget=O.info(a).pay;
 assert.equal(O.info(commit(a,'fill')).n40,38);
 const b=commit(w,'dfa',{id:reserve.id,consent:true});
 assert.equal(O.info(commit(b,'fill')).n40,39)
});
test('實跑七天，既有縮編不反彈，存檔可讀回',()=>{
 const a=commit(w,'trim'),b=commit(a,'clock',{days:7});
 assert.equal(b.day,7);assert.ok(b.season.results.length>0);assert.equal(O.info(b).n,25);
 assert.equal(O.info(b).n40,40);O.validate(O.migrate(JSON.parse(JSON.stringify(b))));
 console.log('Games:',b.season.results.length)
});
test('交易後由榜上新秀補進一軍，合約與預覽相符',()=>{
 const give=mine('A').sort((a,b)=>b.grade-a.grade)[0],get=w.ps.find(p=>p.t==='NYA'&&p.s==='M'&&p.grade<40);
 const z=O.deal(w,[give.id],[get.id]);
 assert.ok(z.yes);assert.equal(z.mine.up[0].s,'M');
 const b=commit(w,'trade',{give:[give.id],get:[get.id]});
 assert.equal(O.by(b,z.mine.up[0].id).s,'A');assert.equal(O.info(b).free,z.mine.free);
 assert.equal(O.info(b).n40,z.mine.n40);assert.equal(O.future(b).free,z.mine.later)
});
test('休季 40 人滿編只能選可不續約的球員',()=>{
 const a=commit(w,'fill');a.phase='winter';
 const id=expected[2].id,opts=O.spaceOptions(a,O.by(a,id),'protect').options;
 assert.ok(opts.length&&opts.every(o=>o.op==='nontender'));
 const old=opts[0].q;
 const b=commit(a,'protect',{id,out:{op:'nontender',id:old.id},consent:true});
 assert.equal(O.by(b,id).s,'R');assert.equal(O.by(b,old.id).s,'F');assert.equal(O.info(b).n40,40)
});
test('傷癒復出可同步下放，等待期內操作不會清掉原球員',()=>{
 const a=commit(w,'fill'),q=O.by(a,active.id);
 q.s='I';q.ilType=10;a.season.usage[q.id]={until:10};
 const b=commit(a,'up',{id:reserve.id});
 const x={id:q.id,out:{op:'down',id:reserve.id}};
 assert.throws(()=>commit(b,'restore',x),/復出日/);
 assert.equal(O.by(b,reserve.id).s,'A');b.day=10;
 const c=commit(b,'restore',x);
 assert.equal(O.by(c,reserve.id).s,'R');assert.equal(O.by(c,q.id).s,'A')
});
