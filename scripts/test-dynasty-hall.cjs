// Run with Node 22.13+ from the repository root.
'use strict';
const assert = require('node:assert/strict');
const root = __dirname + '/../docs/dynasty/';
const O = require(root + 'office.js'),
  league = require(root + 'data/league.json');
const d = {
  ...league,
  players: league.counts
    .flatMap((_, i) => require(root + 'data/players-' + i + '.json'))
    .map((r) => (Array.isArray(r) ? Object.fromEntries(league.columns.map((k, i) => [k, r[i]])) : r)),
};
global.Season = require(root + 'season.js');
const H = require(root + 'hall'),
  A = require(root + 'amateur');
d.classes = require(root + 'data/class-1995.json');
d.intake = require(root + 'data/intake-1995.json');
let w = O.start(d);
const move = (op, x = {}) => (w = O.commit(w, d, { op, ...x }));
const club = () => w.teams[w.me];
delete club().teamHallOfFame;
delete club().retiredNumbers;
w = O.migrate(w);
assert.deepEqual(club().teamHallOfFame, []);
assert.deepEqual(club().retiredNumbers, []);
console.log('PASS legacy');
club().retiredNumbers = [7, 21, 42];
{
  const give = O.club(w)
    .filter((p) => p.s === 'A')
    .sort((a, b) => b.grade - a.grade)[0];
  const get = w.ps.find((p) => p.t === 'NYA' && p.s === 'M' && p.grade < 40);
  get.jerseyNumber = 42;
  const deal = O.commit(w, d, { op: 'trade', give: [give.id], get: [get.id] });
  assert.notEqual(O.by(deal, get.id).jerseyNumber, 42);
  const f = w.ps.find((p) => p.t === 'FA');
  f.jerseyNumber = 21;
  const signed = O.commit(O.commit(w, d, { op: 'trim' }), d, {
    op: 'sign',
    id: f.id,
    years: 1,
    pay: O.ask(f, w, 1, true),
  });
  assert.notEqual(O.by(signed, f.id).jerseyNumber, 21);
  console.log('PASS trade and free agency');
}
move('trim');
for (let i = 0; i < 30 && w.phase === 'season'; i++) {
  const market = A.gate(w);
  if (market) move('amateur', { action: { market, op: 'auto' } });
  else if (O.info(w).n > O.rules(w.year, w.day).limit) move('trim');
  else move('clock', { days: 200 });
  assert(O.club(w).every((p) => !club().retiredNumbers.includes(p.jerseyNumber)));
}
assert.equal(w.phase, 'postseason');
move('playoffs', { scope: 'all' });
move('offseason');
assert.equal(w.phase, 'winter');
assert(w.season.series.mvp);
assert(
  Object.values(club().hofBook.players)
    .flat()
    .every((a) => Number.isFinite(a.WAR)),
);
console.log('PASS full season');
const { winner, mvp, players } = w.season.series;
assert(w.season.honors[winner][mvp].includes('wsMvp'));
assert(players.every((id) => w.season.honors[winner][id].includes('champion')));
assert.equal(w.season.results.length, 144 * 14);
assert(O.club(w).some((p) => p.entry?.kind === 'draft' || p.entry?.pick));
assert(O.club(w).some((p) => p.entry?.kind === 'intl' || p.entry?.intl));
console.log('PASS regular season isolation and both recruitment periods');
const id = +Object.keys(club().hofBook.players)[0],
  p = O.by(w, id);
const own = w.season.byTeam[w.me].stats[id],
  other = structuredClone(own);
other.bat.HR = 999;
w.season.byTeam.NYA.stats[id] = other;
w.season.honors.NYA = { [id]: ['mvp', 'cy'] };
w.season.honors[w.me] = { [id]: ['star'] };
delete club().hofBook;
p.s = 'X';
p.t = 'RET';
p.r5 = null;
w = O.migrate(w);
const m = H.profile(w, O.by(w, id));
assert.equal(m.teamStats.bat.HR, own.bat.HR);
assert.equal(m.teamStats.WAR, H.warFor(w.season)(id, own, w.me).total);
assert(!m.isOneTeamPlayer);
assert.equal(m.awardsWithTeam.mvp, 0);
assert.equal(m.awardsWithTeam.star, 1);
console.log('PASS team splits, award attribution and WAR');
const rows = club().hofBook.players[id],
  a = rows[0];
a.WAR = 17;
a.awards = [];
H.nominate(w, p);
assert(!club().hofPending.includes(id));
for (let i = 1; i <= 3; i++) rows.push({ ...a, year: 1995 - i, WAR: 0 });
a.WAR = 16.49;
H.nominate(w, p);
assert(!club().hofPending.includes(id));
a.WAR = 16.5;
H.nominate(w, p);
assert(club().hofPending.includes(id));
club().hofPending = [];
rows.length = 1;
for (const key of ['wsMvp', 'mvp', 'cy']) {
  a.awards = [key];
  H.nominate(w, p);
  assert(club().hofPending.includes(id));
  club().hofPending = [];
}
a.awards = Object.keys(H.labels);
H.nominate(w, p);
assert.equal(H.profile(w, p).teamHofScore, 91);
move('hof', { auto: true, items: [{ id, number: 18, retire: true }] });
assert.equal(club().teamHallOfFame[0].inductionType, 'auto');
assert.equal(club().hofPending.length, 0);
assert.throws(
  () =>
    move('hof', {
      items: [{ custom: { name: 'Test', position: 'P', start: 1990, end: 1994 }, number: 18, retire: true }],
    }),
  /已退休/,
);
move('hofEdit', { index: 0, note: '傳奇' });
w = O.migrate(JSON.parse(JSON.stringify(w)));
assert.equal(club().teamHallOfFame[0].customNote, '傳奇');
assert(O.club(w).every((p) => p.jerseyNumber !== 18));
console.log('PASS thresholds, three exceptions, formula, duplicate protection and persistence');
const custom = (name) => ({ custom: { name, position: 'P', start: 1990, end: 1994 }, number: 7 });
move('hof', { items: [custom('A'), custom('B')] });
const before = w;
assert.throws(() => move('hofRemove', { index: 1, playerId: id }), /名單已更新/);
move('hofRemove', { index: 0, playerId: id });
assert.equal(before.teams[w.me].teamHallOfFame.length, 3);
assert.deepEqual(club().retiredNumbers, [7, 21, 42]);
assert.deepEqual(club().hofBook, before.teams[w.me].hofBook);
assert.deepEqual(w.season, before.season);
move('hof', { items: [custom('C')] });
assert.equal(new Set(club().teamHallOfFame.map((m) => m.playerId)).size, 3);
move('hofRemove', { index: 1, playerId: club().teamHallOfFame[1].playerId });
assert.deepEqual(club().teamHallOfFame.map((m) => m.name), ['A', 'C']);
assert.deepEqual(club().retiredNumbers, [7, 21, 42]);
move('hof', { items: [{ id, number: 18, retire: true }] });
w = O.migrate(JSON.parse(JSON.stringify(w)));
assert.equal(club().teamHallOfFame.at(-1).teamStats.WAR, 16.5);
console.log('PASS removal, history, retired numbers, custom IDs, re-induction and persistence');
