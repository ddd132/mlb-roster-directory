'use strict';
const assert = require('node:assert/strict');
const O = require('../docs/dynasty/office.js'),
  A = require('../docs/dynasty/amateur.js');
const { columns, counts, ...meta } = require('../docs/dynasty/data/league.json');
const d = {
  ...meta,
  players: counts.flatMap((_, i) =>
    require('../docs/dynasty/data/players-' + i + '.json').map((row) =>
      !Array.isArray(row) ? row : Object.fromEntries(columns.map((key, j) => [key, row[j]])),
    ),
  ),
  classes: require('../docs/dynasty/data/class-1995.json'),
  intake: require('../docs/dynasty/data/intake-1995.json'),
};
(async () => {
  global.Season = await import('../docs/dynasty/season.js');
  for (let y = 1995; y <= 2026; y++) {
    const days = Season.schedule(y, 28, O.rules(y).len),
      games = {};
    for (const pairs of days) {
      assert.equal(new Set(pairs.flat()).size, pairs.length * 2);
      for (const [a, b] of pairs)
        for (const t of [a, b]) {
          const row = (games[t] ??= { home: 0, total: 0, vs: new Set(), counts: {} });
          row.home += +(b === t);
          row.total++;
          row.vs.add(a === t ? b : a);
          const opp = a === t ? b : a;
          row.counts[opp] = (row.counts[opp] || 0) + 1;
        }
    }
    assert.equal(Object.keys(games).length, y < 1998 ? 28 : 30);
    for (const a of Object.values(games)) {
      assert.equal(a.total, Season.games(y));
      assert.equal(a.home, a.total / 2);
      const counts = Object.values(a.counts);
      if (y === 2020) {
        assert.equal(counts.filter((n) => n === 10).length, 4);
        assert.equal(counts.filter((n) => n === 4).length, 5);
      }
      if (y >= 2023) {
        assert.equal(a.vs.size, 29);
        assert.equal(counts.filter((n) => n === 13).length, 4);
        assert.equal(counts.filter((n) => n === 3).length, 14);
      }
    }
  }
  console.log('PASS 32 schedules');
  const start = O.start(d, 'LAN');
  let w = structuredClone(start);
  w.year = w.season.year = w.recruit.year = 1997;
  w.phase = 'winter';
  w.day = 187;
  for (const count of [15, 3, 3]) {
    const ids = Season.expansionPool(w, w.me)
      .filter((p) => !w.expansion?.protected[w.me].includes(p.id) && !w.expansion?.picks.some((x) => x.id === p.id))
      .slice(0, count)
      .map((p) => p.id);
    w = O.commit(w, d, { op: 'expand', ids });
    w = O.migrate(JSON.parse(JSON.stringify(w)), true, d.model);
  }
  assert.equal(new Set(w.expansion.picks.map((p) => p.id)).size, 70);
  for (const t of ['ARI', 'TBA']) assert.equal(w.expansion.picks.filter((p) => p.to === t).length, 35);
  for (const q of w.expansion.picks) assert(!w.expansion.protected[q.from].includes(q.id));
  const board = { trust: 10, warnings: 3, owner: { aim: 'contend', patience: 2, rank: 1, youth: 80, limit: 50 } };
  const verdict = (shield) => O.M.verdict(board, 28, { youth: 5, cost: 120, oct: { points: 100, shield } });
  assert(verdict(false).fired);
  assert(!verdict(true).fired);
  console.log('PASS expansion protections, 70 picks, save/reload and GM job protection');
  w = structuredClone(start);
  w.year = w.season.year = w.recruit.year = 2000;
  w.phase = 'winter';
  w.day = 187;
  w = O.migrate(w, true, d.model);
  const q = O.by(w, 400085);
  assert(q && q.s === 'F');
  w.teams.LAN.budget = 150000000;
  w = O.commit(w, d, { op: 'bid', id: q.id, years: 2, pay: 20000000 });
  for (let i = 0; i < 4 && w.exchange.bids.length; i++) w = O.commit(w, d, { op: 'round' });
  assert.equal(O.by(w, q.id).t, 'LAN');
  assert.equal(O.migrate(w, true, d.model).ps.filter((x) => x.id === q.id).length, 1);
  console.log('PASS Ichiro winter signing + no duplicate');
  w = structuredClone(start);
  const plan = Season.planFor(w),
    a = plan.list.filter((q) => q.s === 'A' && Season.starter(q)),
    rel = plan.list.filter((q) => q.s === 'A' && !Season.starter(q));
  const order = [
    ...a.slice(0, 5),
    ...rel.slice(0, 1),
    ...a.slice(5),
    ...rel.slice(1),
    ...plan.list.filter((p) => p.s !== 'A'),
  ].map((p) => p.id);
  const roles = { [rel[0].id]: 'SW', [rel[1].id]: 'CL', [rel[2].id]: 'SU' };
  w = O.commit(w, d, { op: 'arms', plan: { order, role: roles, back: { CL: [rel[2].id] } } });
  const { bullpen } = await import('../docs/dynasty/arms.js');
  const config = { depth: Season.planFor(w) };
  bullpen(w, config, rel);
  assert.equal(config.assignment.CL, rel[1].id);
  bullpen(
    w,
    config,
    rel.filter((q) => q !== rel[1]),
  );
  assert.equal(config.assignment.CL, rel[0].id);
  assert.equal(config.assignment.SU, rel[2].id);
  config.rotation = [rel[0].id];
  bullpen(w, config, rel.slice(3).concat(rel[0]));
  assert(!Object.values(config.assignment).includes(rel[0].id));
  assert.equal(config.assignment.CL, rel[3].id);
  assert.equal(config.assignment.SU, rel[4].id);
  assert.deepEqual(
    new Set(order),
    new Set(
      O.club(w)
        .filter((p) => p.r === 'P' && O.forty(p))
        .map((p) => p.id),
    ),
  );
  const legacy = structuredClone(w),
    old = legacy.teams[w.me].arms;
  delete old.version;
  old.back = { CL: [rel[2].id] };
  old.role[rel[3].id] = 'CL';
  old.role[rel[4].id] = 'FIRE';
  old.order.push(
    ...O.club(legacy)
      .filter((q) => q.r === 'P' && q.s === 'M')
      .map((q) => q.id),
  );
  const migrated = O.migrate(legacy, true, d.model).teams[w.me].arms;
  assert.equal(migrated.back, undefined);
  assert.deepEqual(migrated.order, order);
  assert.equal(migrated.role[rel[3].id], 'RP');
  assert.equal(migrated.role[rel[4].id], 'RP');
  assert.throws(
    () => O.commit(w, d, { op: 'arms', plan: { order, role: { ...roles, [rel[3].id]: 'CL' } } }),
    /只能指定一人/,
  );
  console.log('PASS 40-man filter, legacy plan, distinct CL/SU and automatic replacements');
  const injured = structuredClone(w);
  injured.season.usage[a[1].id] = { until: 60, ilType: 60 };
  O.health(injured);
  assert(!Season.planFor(injured).order.includes(a[1].id));
  assert.equal(Season.slots(injured, Season.planFor(injured))[1], rel[0].id);
  const tired = structuredClone(w);
  tired.day = 10;
  tired.season.usage[rel[1].id] = { pitches: [[9, 30]] };
  bullpen(tired, config, rel);
  assert.notEqual(config.assignment.CL, rel[1].id);
  assert.equal(config.assignment.SU, rel[2].id);
  console.log('PASS long IL hidden, SP slot retained, tired closer covered');
  const expected = Season.slots(w, Season.planFor(w));
  assert.equal(expected[1], a[1].id);
  w.season.usage[a[1].id] = { until: 15, ilType: 15 };
  O.health(w);
  assert.equal(Season.slots(w, Season.planFor(w))[1], rel[0].id);
  w = O.commit(w, d, { op: 'clock', days: 4 });
  const sp = w.season.results
    .filter((g) => g.box)
    .map((g) => g.box[g.pair.indexOf(w.me)].find((l) => l[1] && l[3])[0]);
  assert.equal(sp[1], rel[0].id);
  assert(!sp.includes(rel[1].id));
  console.log('PASS actual SP2 substitution, CL protected', sp);
  w = structuredClone(start);
  w.day = 160;
  for (const [i, t] of Season.teams.entries())
    Object.assign(w.season.byTeam[t], { w: t === w.me ? 100 : 50 + i, l: 144 - (t === w.me ? 100 : 50 + i) });
  Season.beginPlayoffs(w);
  const p = w.season.post,
    game = Season.nextGames(p).find((g) => g.pair.includes(w.me));
  w = O.commit(w, d, { op: 'rosterPO', ids: Season.autoRoster(w, w.me, game.day), size: 3, pitches: 85 });
  const live = (w, mode, decision) => O.commit(w, d, { op: 'playoffs', scope: 'day', manual: { mode, decision } });
  const immediate = O.commit(w, d, { op: 'playoffs', scope: 'day' });
  w = live(w, 'start');
  assert.equal(w.season.post.live.i, 0);
  const defense = w.season.post.live.off ? live(w, 'half') : w;
  const walk = live(defense, 'pa', { op: 'ibb' });
  assert.equal(walk.season.post.live.state.bases[0].id, defense.season.post.live.slot.id);
  assert.equal(walk.season.post.live.state.outs, 0);
  console.log('PASS manual intentional walk');
  w = live(w, 'pa');
  assert.equal(w.season.post.live.i, 1);
  w = live(O.migrate(JSON.parse(JSON.stringify(w)), true, d.model), 'half');
  assert(w.season.post.live.i >= 3);
  w = live(w, 'finish');
  assert.deepEqual(w.season.post.results, immediate.season.post.results);
  console.log('PASS manual PA, half, save/reload, auto finish, same result');
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
