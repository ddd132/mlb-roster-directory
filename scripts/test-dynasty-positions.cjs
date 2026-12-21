'use strict';
const assert = require('node:assert/strict');
const root = '../docs/dynasty/';
const O = require(root+'office.js'), D = require(root+'career.js');
const S = global.Season = require(root+'season.js');
const { history } = require(root+'data/positions.js');
const { configureDefense } = require(root+'positions.js');
const { canField, fieldingSkill } = require('../docs/draft/fielding.js');
const { POSITIONS } = require('../docs/draft/model.js');
const { counts, columns, ...d } = require(root+'data/league.json');
d.players = counts.flatMap((_,i) => require(root+'data/players-'+i+'.json').map(row =>
  Array.isArray(row) ? Object.fromEntries(columns.map((k,j)=>[k,row[j]])) : row));
const bat = (pos,id) => ({pos,id,r:'B'});
assert.deepEqual(S.positionsFor(bat('1B')), ['1B','LF','RF','DH']);
assert.deepEqual(S.positionsFor(bat('3B')), ['1B','3B','LF','RF','DH']);
assert.deepEqual(S.positionsFor(bat('C')), ['C','1B','DH']);
for (const pos of ['SS','2B']) assert.deepEqual(S.positionsFor(bat(pos)), POSITIONS.slice(1));
assert.deepEqual(S.positionsFor({pos:'SP/DH',r:'P'}), ['DH']);
assert.deepEqual(S.positionsFor(bat('DH',120691)), ['C','1B','DH']);
assert.deepEqual(S.positionsFor(bat('1B',405395)), ['1B','3B','LF','RF','DH']);
assert.deepEqual(S.positionsFor(bat('2B',110987)), POSITIONS);
for (const q of [...Object.keys(history).map(id=>bat('DH',+id)), ...POSITIONS.map(k=>bat(k))]) {
  const profile = { roles:['hitting'], position:q.pos };
  configureDefense(profile,q,7);
  const allowed = S.positionsFor(q);
  assert.deepEqual(POSITIONS.filter(k=>canField(profile,k)),allowed);
  assert.equal(allowed.includes('C'),S.originals(q).includes('C'));
  for (const k of allowed) if (k !== 'DH' && !S.originals(q).includes(k))
    assert(fieldingSkill(profile,k).range < 7*.00115);
}
console.log('PASS eligibility and defense for',Object.keys(history).length,'historical players and fallback roles');
const start=O.start(d,'OAK');
const save=(w,positions)=>O.commit(w,d,{op:'fieldPlan',positions});
const plan={115725:'C',110119:'1B',114654:'2B',111515:'3B',111234:'SS',118743:'LF',114545:'CF',115749:'RF',122722:'DH'};
assert.throws(()=>save(start,{118743:'C'}),/無法/);
assert.throws(()=>save(start,{118743:'CF'}),/無法/);
assert.throws(()=>save(start,{118743:'1B',110119:'1B'}),/重複/);
assert.throws(()=>save(start,{119234:'C'}),/名單/);
assert.throws(()=>save(start,{115725:'1B',115488:'LF',122722:'DH'}),/無人可守/);
const w=O.migrate(JSON.parse(JSON.stringify(save(start,plan))),true,d.model);
assert(!start.teams.OAK.fieldPlan);
assert.deepEqual(w.teams.OAK.fieldPlan,plan);
const lineup=(s,t)=>{const g=s.results.at(-1);return Object.fromEntries(g.starters[g.pair.indexOf(t)])};
const play=world=>S.playDay(world,d,D,160,null,[['OAK','SEA']]);
play(w);
assert.deepEqual(lineup(w.season,'OAK'),plan);
for(const [id,k] of Object.entries(plan)) assert.equal(w.season.byTeam.OAK.stats[id].field[k].GS,1);
console.log('PASS nine requested starters, actual opening field GS, validation and reload');
w.day++;
w.season.usage[118743].until=2;
play(w);
const sub=lineup(w.season,'OAK');
assert(!sub[118743]);
for(const [id,k] of Object.entries(plan)) if(+id!==118743)assert.equal(sub[id],k);
w.day++;
play(w);
assert.equal(lineup(w.season,'OAK')[118743],'LF');
assert(!save(w,null).teams.OAK.fieldPlan);
console.log('PASS injury cover, healthy starters preserved, return and reset');
for (const pos of ['1B','LF','RF']) {
  const v=structuredClone(start);
  const p=O.by(v,118743);
  p.id=p.career.pid=405395;p.name='Albert Pujols';
  const z=save(v,{405395:pos});
  play(z);
  assert.equal(lineup(z.season,'OAK')[405395],pos);
}
console.log('PASS Pujols starts at 1B, LF and RF in three opening-game fixtures');
const a=save(start,{118743:'RF'});
a.year=2024;a.day=0;
S.init(a);
for(const t of ['OAK','SEA']) {
 const arms=O.club(a,t).filter(p=>p.r==='P'&&O.live(p));
 while(O.info(a,t).n>26)arms.pop().s='R';
 assert.equal(O.info(a,t).n,26);
}
play(a);
assert.equal(lineup(a.season,'OAK')[118743],'RF');
console.log('PASS 26-man roster partial assignment');

// Two independent ILs. The cards are fixtures with real MLBAM IDs and the
// existing 1995 roster's ratings, so there is no dependency on a private save.
function fixture(){
  const v=structuredClone(start);
  for(const [prev,id,name] of [[110119,115732,'Todd Helton'],[118743,405395,'Albert Pujols']]){
    const p=O.by(v,prev);
    p.id=p.career.pid=id;p.name=name;p.pos='1B';
  }
  return save(v,{115732:'1B',405395:'LF',115749:'RF',111234:'SS'});
}
const current=(v,picks,mode='manual')=>O.commit(v,d,{op:'fieldCurrent',mode,picks});
const hurt=(v,id,until,ilType=10)=>{v.season.usage[id]={until,ilType};O.health(v)};
const next=(v,n)=>{v.day=n;O.health(v);for(const t of ["OAK","SEA"])v.season.byTeam[t].lastDay=n-1};
const preview=v=>S.previewField(v,d,D,{pair:['OAK','SEA'],day:v.day});
function compare(v){
  const before=JSON.stringify(v);
  const expected=preview(v).byPosition;
  assert.equal(JSON.stringify(v),before,'preview mutated league');
  play(v);
  const actual=lineup(v.season,v.me);
  assert.deepEqual(expected,Object.fromEntries(Object.entries(actual).map(([id,k])=>[k,+id])));
  assert.equal(Object.keys(actual).length,9);
  return actual;
}
{
  const v=fixture(),base=structuredClone(v.teams.OAK.fieldPlan);
  hurt(v,115732,10);
  const called=v.teams.OAK.fieldCover[115732];
  assert(called&&O.live(O.by(v,called)));
  const interim=compare(v);
  assert(!interim[115732]);assert.equal(interim[405395],'LF');
  next(v,10);
  assert.equal(O.by(v,115732).s,'A');
  assert.equal(O.by(v,called).s,'R');
  const actual=compare(v);
  assert.equal(actual[115732],'1B');assert.equal(actual[405395],'LF');
  assert.deepEqual(v.teams.OAK.fieldPlan,base);
  console.log('PASS automatic IL coverage, legal option on return, preview and actual GS');
}
{
  let v=fixture();
  const base=structuredClone(v.teams.OAK.fieldPlan);
  hurt(v,115732,10);hurt(v,115749,15);
  assert.throws(()=>current(v,{'1B':115732}),/出賽/);
  assert.throws(()=>current(v,{'1B':405395,RF:405395}),/兩個/);
  assert.throws(()=>current(v,{C:405395}),/守位/);
  v=current(v,{'1B':405395,LF:122218,RF:116506});
  const during=compare(v);
  assert.equal(during[405395],'1B');assert.equal(during[122218],'LF');assert.equal(during[116506],'RF');
  assert.deepEqual(v.teams.OAK.fieldPlan,base);
  v=O.migrate(JSON.parse(JSON.stringify(v)),true,d.model);
  v=save(v,{115732:'1B',405395:'LF',115749:'RF',114545:'SS'});
  assert.equal(v.teams.OAK.fieldChanges.slots.LF.untilId,115732);
  next(v,10);
  const first=compare(v);
  assert.equal(first[115732],'1B');assert.equal(first[405395],'LF');assert.equal(first[116506],'RF');
  assert.equal(first[114545],'SS');
  assert.deepEqual(Object.keys(v.teams.OAK.fieldChanges.slots),['RF']);
  next(v,15);
  const last=compare(v);
  assert.equal(last[115749],'RF');assert.equal(last[114545],'SS');
  assert(!v.teams.OAK.fieldChanges);
  console.log('PASS Helton / Pujols / Sierra, two separate injuries, reload and independent SS edit');
}
{
  let v=fixture();
  const prior=v.teams.OAK.fieldPlan;
  v=current(v,{RF:0});assert(!S.fieldState(v).positions[115749]);
  v=current(v,{},'coach');assert.deepEqual(S.fieldState(v).positions,{});
  assert.deepEqual(v.teams.OAK.fieldPlan,prior);
  v=current(v,{},'restore');assert.deepEqual(S.fieldState(v).positions,prior);
  v.day=11;v.season.usage[405395]={starts:[1,2,3,4,5,6,7,8,9,10]};
  assert.equal(preview(v).rest,405395);
  assert(!compare(v)[405395]);next(v,12);
  assert.equal(compare(v)[405395],'LF');
  console.log('PASS selective and global coach modes, restore, fatigue rest and return');
}
{
  let v=current(fixture(),{LF:122218});
  hurt(v,122218,10);
  assert.equal(compare(v)[405395],'LF');
  v=current(v,{LF:122218,SS:114545});
  next(v,10);
  assert.equal(compare(v)[122218],'LF');
  console.log('PASS injured temporary starter yields to healthy regular, survives unrelated edit and returns');
}
{
  const v=fixture();
  hurt(v,115732,10);
  const options=O.club(v).map(p=>p.times);
  v.season.usage[115749]={until:20,ilType:10};
  next(v,10);
  assert.equal(O.by(v,115732).s,'A');
  assert.equal(O.by(v,115749).s,'I');
  assert.deepEqual(O.club(v).map(p=>p.times),options);
  console.log('PASS same-day IL and return without an unnecessary option');
}
{
  const v=fixture();
  hurt(v,115732,60,60);
  while(O.info(v).n40<40)O.club(v).find(q=>q.s==='M').s='R';
  const active=O.club(v).filter(O.live).map(p=>p.id);
  next(v,60);
  assert.equal(O.by(v,115732).s,'I');
  assert.deepEqual(O.club(v).filter(O.live).map(p=>p.id),active);
  assert(!O.club(v).some(p=>['D','W'].includes(p.s)));
  console.log('PASS no surprise waiver or option on blocked 60-day return');
}
