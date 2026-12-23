import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as Season from '../docs/dynasty/season.js';
const require = createRequire(import.meta.url);
globalThis.Season = Season;
const O = require('../docs/dynasty/office');
const read = (n) => require('../docs/dynasty/data/' + n + '.json');
const { columns, counts, ...meta } = read('league');
const d = {
  ...meta,
  classes: {},
  intake: {},
  players: counts.flatMap((_, i) =>
    read('players-' + i).map((r) =>
      Array.isArray(r) ? Object.fromEntries(columns.map((k, j) => [k, r[j]])) : r,
    ),
  ),
};
for (let y = 1995; y <= 2026; y += 2) Object.assign(d.classes, read('class-' + y));
for (let y = 1995; y <= 2026; y += 4) Object.assign(d.intake, read('intake-' + y));

let w = O.start(d, 'OAK');
w.phase = 'postseason';
w.day = O.rules(w.year).len;
w.season.post = { year: w.year, winner: 'OAK', rounds: [{ key: 'WS', series: [] }], results: [] };
w.season.series = { winner: 'OAK', loser: 'LAN', losses: 2, players: [], mvp: null, name: '' };

const sampleP = O.club(w).find((p) => p.s === 'M');
assert(sampleP);
sampleP.focusTeam = 'OAK';
sampleP.tradedPick = { team: 'OAK', year: 1995, day: 0, from: 'NYA' };

w = O.commit(w, d, { op: 'offseason' });
assert(w.devReport && w.devReport.year === 1995 && w.devReport.team === 'OAK', 'devReport recorded on winter');
assert(w.devReport.rows.length > 10, 'devReport contains club development rows');
const tracked = w.devReport.rows.find((r) => r.id === sampleP.id);
assert(tracked && tracked.personal === true && tracked.focus === true, 'tracked personal+focus player included');
assert(w.devReport.rows.some((r) => r.delta > 0), 'devReport records risers');
assert(w.devReport.rows.some((r) => r.delta < 0), 'devReport records fallers');

const migrated = O.migrate(JSON.parse(JSON.stringify(w)), true, d.model);
assert.equal(migrated.devReport.rows.length, w.devReport.rows.length, 'devReport survives save/reload');
console.log('PASS annual development report recorded on winter settlement and survives reload');
