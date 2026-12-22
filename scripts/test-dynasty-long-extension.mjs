import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as Season from '../docs/dynasty/season.js';
const require = createRequire(import.meta.url);
globalThis.Season = Season;
const O = require('../docs/dynasty/office');
const read = (name) => require('../docs/dynasty/data/' + name + '.json');
const { columns, counts, ...meta } = read('league');
const d = {
  ...meta,
  classes: {},
  intake: {},
  players: counts.flatMap((_, i) =>
    read('players-' + i).map((row) =>
      Array.isArray(row) ? Object.fromEntries(columns.map((k, j) => [k, row[j]])) : row,
    ),
  ),
};
for (let y = 1995; y <= 2026; y += 2) Object.assign(d.classes, read('class-' + y));
for (let y = 1995; y <= 2026; y += 4) Object.assign(d.intake, read('intake-' + y));

// Use a small-market club (OAK)
let w = O.start(d, 'OAK');
const act = (op, fields = {}) => (w = O.commit(w, d, { op, ...fields }));

// 1. Verify early-lockup pricing: farm < pre-arb < arb < pending FA for identical grade & age
const sample = O.club(w).find((p) => p.s === 'M' && !p.r5);
assert(sample, 'expected an OAK farm prospect');
assert(O.canExtend(w, sample), 'farm prospect must be eligible for early extension');

const clonePlayer = (patch) => ({ ...sample, grade: 60, age: 22, pay: O.min(w.year), ...patch });
const farm12 = O.ask(clonePlayer({ s: 'M', level: 4, sv: 0 }), w, 12, false);
const rookie12 = O.ask(clonePlayer({ s: 'A', level: 7, sv: 172 }), w, 12, false);
const arb12 = O.ask(clonePlayer({ s: 'A', level: 7, sv: 688 }), w, 12, false);
const fa12 = O.ask(clonePlayer({ s: 'A', level: 7, sv: 1032 }), w, 12, false);
assert(farm12 < rookie12, `expected farm12 (${farm12}) < rookie12 (${rookie12})`);
assert(rookie12 < arb12, `expected rookie12 (${rookie12}) < arb12 (${arb12})`);
assert(arb12 < fa12, `expected arb12 (${arb12}) < fa12 (${fa12})`);
console.log('PASS early-lockup pricing curve: farm < rookie < arb < pending FA', { farm12, rookie12, arb12, fa12 });

// 2. Sign a 15-year extension with club option + 20% deferral on a farm prospect
const pay15 = O.N.quote(w, sample, 15, 'team', true, false);
act('extend', { id: sample.id, years: 15, pay: pay15, kind: 'team', defer: true, ntc: false });
const extPlayer = O.by(w, sample.id);
assert.equal(extPlayer.ext.years, 15);
assert.equal(extPlayer.terms.kind, 'team');
assert.equal(extPlayer.s, 'M', 'farm extension keeps prospect in farm without burning 40-man/options prematurely');
const deferIdx = extPlayer.terms.start + 15 - w.year;
assert(w.teams.OAK.dead.length > deferIdx, 'dead array grew dynamically beyond index 10');
assert(Number.isFinite(w.teams.OAK.dead[deferIdx]) && w.teams.OAK.dead[deferIdx] > 0, 'deferred dead money recorded without NaN');
assert(!O.canExtend(w, extPlayer), 'already extended player cannot be double-extended');
console.log('PASS 15-year farm extension with team option & deferral (dynamic dead array len=' + w.teams.OAK.dead.length + ')');

// 3. Sign a 12-year extension on a pre-arb MLB player
const preArb = O.club(w).find((p) => p.s === 'A' && p.sv < 516 && O.canExtend(w, p));
assert(preArb);
const pay12 = O.N.quote(w, preArb, 12, 'plain', false, false);
act('extend', { id: preArb.id, years: 12, pay: pay12, kind: 'plain', defer: false, ntc: false });
assert.equal(O.by(w, preArb.id).ext.years, 12);
console.log('PASS 12-year pre-arb MLB extension');

// 4. Roll over to next season and verify 15-year farm contract activates and survives 40-man promotion
w.phase = 'winter';
w.day = O.rules(w.year).len;
w.recruit.draftDone = w.recruit.intlDone = true;
const deadBefore = w.teams.OAK.dead[deferIdx];
act('next');
const nextProspect = O.by(w, sample.id);
assert.equal(nextProspect.years, 15);
assert.equal(nextProspect.pay, Math.round(pay15 - Math.round(pay15 * 0.2)));
assert.equal(w.teams.OAK.dead[deferIdx - 1], deadBefore, 'deferred dead money shifted down cleanly on newYear');
if (O.info(w).n40 >= 40) O.club(w).find((q) => q.s === 'R' && !q.r5).s = 'M';
const lockedPay = nextProspect.pay;
act('protect', { id: sample.id });
assert.equal(O.by(w, sample.id).s, 'R');
assert.equal(O.by(w, sample.id).years, 15, 'protecting preserves 15-year contract');
assert.equal(O.by(w, sample.id).pay, lockedPay, 'protecting preserves locked extension salary');
console.log('PASS newYear rollover & 40-man promotion preserve long-term farm contract and shifted dead money');

// 5. Verify owner trust < 45 still caps deals at 3 years
const other = O.club(w).find((p) => O.canExtend(w, p));
assert(other);
w.teams.OAK.board.trust = 40;
assert.throws(
  () => act('extend', { id: other.id, years: 10, pay: O.N.quote(w, other, 10) }),
  /老闆信任/,
);
console.log('PASS low owner trust still caps contract length at 3 years');
