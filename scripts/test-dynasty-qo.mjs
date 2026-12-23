import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('../docs/dynasty/', import.meta.url).pathname;
const O = require(root + 'office.js');
const Amateur = require(root + 'amateur.js');
const league = require(root + 'data/league.json');
global.Season = require(root + 'season.js');

const d = {
 ...league,
 classes: {},
 players: league.counts.flatMap((_, i) => require(root + 'data/players-' + i + '.json'))
  .map(r => Array.isArray(r) ? Object.fromEntries(league.columns.map((k, i) => [k, r[i]])) : r)
};

const base = O.start(d);
const commit = (w, op, x = {}) => O.commit(w, d, { op, ...x });

// 1. 2012-2016 allows repeat QO; 2017+ enforces once-per-career
{
 const w = structuredClone(base);
 w.phase = 'winter';
 w.year = w.season.year = w.recruit.year = 2015;
 w.teams[w.me].budget = 2e8;
 const p = w.ps.find(q => q.s === 'F');
 Object.assign(p, { grade: 78, former: w.me, qoYear: 2015, qoUsed: true, sv: 1300 });
 assert.equal(O.N.qoEligible(w, p, w.me), true, '2015 should allow repeat QO');
 const after2015 = commit(w, 'qo', { id: p.id });
 assert.equal(O.by(after2015, p.id).qo, 2015, 'Repeat QO in 2015 should succeed');

 const w2017 = structuredClone(base);
 w2017.phase = 'winter';
 w2017.year = w2017.season.year = w2017.recruit.year = 2017;
 const p2 = w2017.ps.find(q => q.s === 'F');
 Object.assign(p2, { grade: 78, former: w2017.me, qoYear: 2017, qoUsed: true, sv: 1300 });
 assert.equal(O.N.qoEligible(w2017, p2, w2017.me), false, '2017+ must enforce once-per-career QO');
 assert.throws(() => commit(w2017, 'qo', { id: p2.id }), /不符合合格報價資格/);
 console.log('PASS 1: 2012-2016 allows repeat QO; 2017+ enforces once-per-career');
}

// 2. Opt-out / Player Option / Declined Team Option grants QO eligibility
{
 const w = structuredClone(base);
 w.phase = 'winter';
 w.year = w.season.year = w.recruit.year = 2021;
 const p = O.club(w).find(q => q.s === 'A');
 Object.assign(p, {
  sv: 1200, years: 2, pay: 5000000, grade: 75, qoEligibleYear: 2021, optionDue: true,
  terms: { years: 4, pay: 5000000, kind: 'team', start: 2019, later: 0, issuer: w.me, openMarket: true }
 });
 const declined = commit(w, 'option', { id: p.id, keep: false });
 const fa = O.by(declined, p.id);
 assert.equal(fa.s, 'F');
 assert.equal(fa.former, w.me);
 assert.equal(fa.qoYear, 2021, 'Declining team option on full-season eligible veteran preserves QO eligibility');
 assert.equal(O.N.qoEligible(declined, fa, w.me), true);

 // Also test player opt-out via N.options()
 const w2 = structuredClone(base);
 w2.phase = 'winter';
 w2.year = w2.season.year = w2.recruit.year = 2021;
 const optOut = O.club(w2).find(q => q.s === 'A');
 Object.assign(optOut, {
  sv: 1200, years: 2, pay: 1000000, grade: 78, qoEligibleYear: 2021,
  terms: { years: 2, pay: 1000000, kind: 'player', start: 2020, later: 0, issuer: w2.me, openMarket: true }
 });
 O.N.options(w2, optOut);
 assert.equal(optOut.s, 'F');
 assert.equal(optOut.qoYear, 2021, 'Player opting out into FA must remain eligible for QO');
 assert.equal(O.N.qoEligible(w2, optOut, w2.me), true);
 console.log('PASS 2: Opt-out and declined club option both preserve QO eligibility');
}

// 3. AI clubs issue QOs during winter settlement (stars reject with QO tag; borderline accept)
{
 const w = structuredClone(base);
 w.phase = 'winter';
 w.year = w.season.year = w.recruit.year = 2019;
 const aiTeam = Object.keys(w.teams).find(t => t !== w.me);
 w.teams[aiTeam].budget = 5e8;
 const star = w.ps.find(q => q.s === 'F');
 Object.assign(star, { former: aiTeam, qoYear: 2019, qoUsed: false, sv: 1300, grade: 80, age: 27 });
 O.N.aiQualifyingOffers(w);
 assert.equal(star.qoUsed, true, 'AI club should offer QO to star FA');
 assert.equal(star.qo, 2019, 'Star FA should reject AI QO and carry QO tag on FA market');
 console.log('PASS 3: AI clubs issue QO to star FAs and attach QO tag on rejection');
}

// 4. Forfeit round rules: 2012-2016 top-10 protection vs 2017+ Round 2 protection, all comp picks in 1st-round comp
{
 const w = structuredClone(base);
 const order = Object.keys(w.teams);
 const top10Team = order[2];     // 3rd overall (protected in 2012-2016)
 const contender = order[20];    // 21st overall (unprotected in 2012-2016)
 const formerA = order[12];
 const formerB = order[13];

 // 2015 rules
 w.phase = 'winter';
 w.year = w.season.year = w.recruit.year = 2015;
 const fas = w.ps.filter(p => p.s === 'F').slice(0, 2);
 Object.assign(fas[0], { qo: 2015, former: formerA, t: contender, s: 'R' });
 Object.assign(fas[1], { qo: 2015, former: formerB, t: top10Team, s: 'R' });
 O.N.compensate(w, order);
 assert.deepEqual(w.exchange.picks, [formerA, formerB]);
 assert.deepEqual(w.exchange.forfeits, [
  { team: contender, round: 1 },
  { team: top10Team, round: 2 }
 ], '2012-2016: non-top-10 loses Round 1, top-10 loses Round 2');

 // 2019 rules (2017+): Round 1 protected, 1st QO loses Round 2, 2nd QO loses Round 3
 const w19 = structuredClone(base);
 w19.phase = 'winter';
 w19.year = w19.season.year = w19.recruit.year = 2019;
 const fas19 = w19.ps.filter(p => p.s === 'F').slice(0, 2);
 Object.assign(fas19[0], { qo: 2019, former: formerA, t: contender, s: 'R' });
 Object.assign(fas19[1], { qo: 2019, former: formerB, t: contender, s: 'R' });
 O.N.compensate(w19, order);
 assert.deepEqual(w19.exchange.picks, [formerA, formerB]);
 assert.deepEqual(w19.exchange.forfeits, [
  { team: contender, round: 2 },
  { team: contender, round: 3 }
 ], '2017+: 1st QO signing loses Round 2, 2nd loses Round 3');

 // Verify Amateur.slots puts all comp picks right after Round 1 and actually skips forfeited picks
 const slots2015 = Amateur.slots({ order, rounds: 5, comp: [formerA, formerB], forfeits: w.exchange.forfeits });
 const r1 = slots2015.filter(s => s.round === 1 && !s.comp);
 const comp = slots2015.filter(s => s.comp);
 const r2 = slots2015.filter(s => s.round === 2);
 assert.equal(r1.length, order.length - 1, 'Contender forfeited its Round 1 pick');
 assert(!r1.some(s => s.team === contender), 'Contender must not appear in Round 1');
 assert.deepEqual(comp.map(s => s.team), [formerA, formerB], 'Both comp picks sit in 1st-round comp round');
 assert(comp.every(s => s.round === 1 && s.comp), 'Comp picks are in Round 1 comp round');
 assert.equal(r2.length, order.length - 1, 'Top-10 team forfeited its Round 2 pick');
 assert(!r2.some(s => s.team === top10Team), 'Top-10 team must not appear in Round 2');
 assert.equal(slots2015.length, order.length * 5 + 2 - 2, 'Total slots = base + comp - forfeits');
 console.log('PASS 4: Draft slots place all comp picks in 1st-round comp round and skip forfeited picks accurately');
}
