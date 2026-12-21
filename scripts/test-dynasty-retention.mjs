import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as Season from '../docs/dynasty/season.js';
const require = createRequire(import.meta.url);
globalThis.Season = Season;
const O = require('../docs/dynasty/office'),
  A = require('../docs/dynasty/amateur');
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
let w = O.start(d, 'OAK');
const act = (op, fields = {}) => (w = O.commit(w, d, { op, ...fields }));
const recruit = (market, op, fields = {}) => act('amateur', { action: { market, op, ...fields } });
w.day = w.recruit.draftDay;
recruit('draft', 'open');
const pick = A.pool(w, d, 'draft')[0];
recruit('draft', 'pick', { id: pick.id });
recruit('draft', 'auto');
assert.deepEqual(
  w.ps.filter((p) => O.personal(w, p)).map((p) => p.id),
  [pick.id],
);
const auto = O.club(w).find((p) => p.entry?.manual === false);
assert(auto);
assert.throws(() => act('personal', { id: auto.id }));
delete auto.entry.manual;
assert(!O.personal(w, auto));
act('personal', { id: auto.id });
assert(O.personal(w, O.by(w, auto.id)));
act('personal', { id: auto.id });
assert(!O.personal(w, O.by(w, auto.id)));
console.log('PASS one manual draft pick, delegated picks excluded, old save opt-in reversible');
w.day = w.recruit.intlDay;
w.teams.OAK.budget = 200000000;
const international = A.pool(w, d, 'intl')[0];
recruit('intl', 'bid', { id: international.id, pay: Math.max(1000000, international.ask * 3) });
recruit('intl', 'auto');
w = O.migrate(JSON.parse(JSON.stringify(w)), true, d.model);
assert.deepEqual(
  w.ps.filter((p) => O.personal(w, p)).map((p) => p.id),
  [pick.id, international.id],
);
console.log('PASS international manual signing, AI excluded and reload');
const id = pick.id;
const risks = () => O.retention(w).find((r) => r.p.id === id)?.reasons || [];
const prospect = O.by(w, id);
prospect.start = 1990;
w.day = O.rules(w.year).len;
w.phase = 'winter';
assert(risks().includes('rule5'));
if (O.info(w).n40 >= 40) O.club(w).find((q) => q.s === 'R').s = 'M';
act('protect', { id });
assert(!risks().length);
const q = O.by(w, id);
w.phase = 'season';
q.sv = 1032;
q.active = 0;
q.years = 1;
assert.deepEqual(risks(), ['fa']);
act('extend', { id, years: 1, pay: O.N.quote(w, q, 1) + 1000 });
assert.equal(risks().length, 0);
const p = O.by(w, id);
p.ext = null;
p.t = 'LAN';
assert.equal(risks().length, 0);
p.t = 'OAK';
p.s = 'M';
p.minorDeal = w.year;
p.years = 0;
assert.deepEqual(risks(), ['minor']);
w.phase = 'winter';
p.s = 'R';
p.optionDue = true;
assert.deepEqual(risks(), ['option']);
w.year = 1997;
assert(risks().includes('expansion'));
console.log('PASS Rule 5 protection, FA extension, traded players excluded, minor contracts, options and expansion');

p.t = 'FA';
p.s = 'F';
p.entry.marketYear = w.year;
assert.deepEqual(risks(), ['market']);
w.exchange.bids.push({ id });
assert(!risks().length);
console.log('PASS winter re-signing notice clears after a bid');
