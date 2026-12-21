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
