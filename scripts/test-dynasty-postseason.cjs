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
function regular() {
  let w = O.start(d, 'LAN');
  while (w.day < 159) {
    const market = A.gate(w);
    const action = market
      ? { op: 'amateur', action: { market, op: 'auto' } }
      : w.day === 20 && O.info(w).n > 25
        ? { op: 'trim' }
        : { op: 'clock', days: 159 - w.day };
    const last = w.day;
    w = O.commit(w, d, action);
    console.log('1995', action.op, w.day, w.log[0]);
    if (action.op === 'clock') assert(w.day > last);
  }
  return w;
}
function checkBracket(s) {
  const p = s.post,
    seen = new Set();
  for (const r of p.rounds)
    for (const x of r.series) {
      assert.equal(x.wins[x.clubs.indexOf(x.winner)], Math.ceil(r.best / 2));
      assert.equal(x.games.length, x.wins[0] + x.wins[1]);
      assert(x.games.length <= r.best);
      const tally = [0, 0];
      for (const [i, index] of x.games.entries()) {
        assert(!seen.has(index));
        seen.add(index);
        const g = p.results[index];
        assert(g.box.every((a) => a.length >= 10));
        assert.notEqual(g.score[0], g.score[1]);
        const home =
          r.key === 'DS' && (s.year <= 1997 || s.year === 2012)
            ? +(i < 2)
            : r.key === 'WC' || i < 2 || i >= (r.key === 'DS' ? 4 : 5)
              ? 0
              : 1;
        assert.deepEqual(g.pair, [x.clubs[1 - home], x.clubs[home]]);
        const winner = g.pair[Number(g.score[1] > g.score[0])];
        assert(Math.max(...tally) < r.best / 2);
        tally[x.clubs.indexOf(winner)]++;
      }
      assert.deepEqual(tally, x.wins);
    }
  assert.equal(seen.size, p.results.length);
  assert.equal(p.rounds.at(-1).key, 'WS');
  assert.equal(p.winner, s.series.winner);
  assert(s.series.players.includes(s.series.mvp));
  assert.equal(p.names[s.series.mvp], s.series.name);
  assert.notEqual(Season.league(s.series.winner), Season.league(s.series.loser));
}
async function main() {
  global.Season = await import('../docs/dynasty/season.js');
  const D = require('../docs/dynasty/career.js');
  const old = regular();
  const start = O.commit(O.migrate(JSON.parse(JSON.stringify(old)), true, d.model), d, { op: 'clock', days: 1 });
  assert.equal(start.phase, 'postseason');
  assert.equal(start.season.results.length, 2016 + (start.season.tieGames?.length || 0));
  for (const i of start.season.tieGames || []) {
    const g = start.season.results[i];
    assert.notEqual(g.score[0], g.score[1]);
    assert(i >= 2016);
  }
  assert(!start.season.post.field.NL.includes(start.me));
  assert.throws(() => O.commit(start, d, { op: 'offseason' }), /尚未結束/);
  assert.throws(() => O.commit(start, d, { op: 'next' }));
  assert.throws(() => O.commit(start, d, { op: 'playoffs', scope: 'day', starter: 1 }));
  const snapshot = (s) => JSON.stringify([s.byTeam, s.results, s.usage, s.injuries]);
  const untouched = snapshot(start.season);
  const play = (w, scope) => O.commit(w, d, { op: 'playoffs', scope });
  const day = play(start, 'day');
  assert.equal(day.season.post.results.length, 4);
  assert.equal(start.season.post.results.length, 0);
  const round = play(O.migrate(JSON.parse(JSON.stringify(day)), true, d.model), 'round');
  assert.equal(round.season.post.rounds.at(-1).key, 'CS');
  const final = play(round, 'all'),
    s = final.season;
  checkBracket(s);
  assert.equal(snapshot(s), untouched);
  assert.deepEqual(
    final.ps.map((q) => [q.id, q.s, q.sv, q.opts, q.pay, q.active]),
    start.ps.map((q) => [q.id, q.s, q.sv, q.opts, q.pay, q.active]),
  );
  assert.deepEqual(s.post.results, play(start, 'all').season.post.results);
  assert.throws(() => play(final, 'day'));
  let winter = O.commit(final, d, { op: 'offseason' });
  assert.equal(winter.phase, 'winter');
  const { winner, mvp } = s.series;
  assert(winter.season.honors[winner][mvp].includes('wsMvp'));
  assert(winter.season.honors[winner][mvp].includes('champion'));
  assert.throws(() => O.commit(winter, d, { op: 'offseason' }));
  const legacy = structuredClone(winter);
  delete legacy.season.post;
  assert.deepEqual(O.migrate(legacy, true, d.model).season.series, s.series);
  if (winter.teams[winter.me].hofPending.length) winter = O.commit(winter, d, { op: 'hof', auto: true, items: [] });
  const next = O.commit(winter, d, { op: 'next' });
  assert.equal(next.year, 1996);
  assert.equal(next.phase, 'season');
  assert(!next.season.post);
  assert.deepEqual(JSON.parse(next.archive[1995]).post.results, s.post.results);
  console.log(
    'PASS 1995: 2,016 scheduled games + applicable tiebreakers, nonqualifier, reload, deterministic advancement, separate stats, awards, single settlement, 1996 archive',
  );
  for (const [year, n, expected] of [
    [1995, 4, [4, 2, 1]],
    [2011, 4, [4, 2, 1]],
    [2012, 5, [2, 4, 2, 1]],
    [2019, 5, [2, 4, 2, 1]],
    [2020, 8, [8, 4, 2, 1]],
    [2021, 5, [2, 4, 2, 1]],
    [2022, 6, [4, 4, 2, 1]],
    [2026, 6, [4, 4, 2, 1]],
  ]) {
    // Reuse one roster to isolate year-specific rules and seed pairings.
    // Don't carry 1995 day-160 injuries back in time to the end of the 67-day 2020 season.
    const a = { ...start, year, day: O.rules(year).len, season: { ...start.season, usage: {}, post: null, year, byTeam: {} } };
    for (const [i, t] of Season.teams.entries()) {
      const wins = Season.games(year) - i - 5;
      a.season.byTeam[t] = { w: wins, l: Season.games(year) - wins, r: 1, ra: 1 };
    }
    assert(Season.beginPlayoffs(a));
    const p = a.season.post;
    assert.equal(p.field.AL.length, n);
    assert.equal(p.field.NL.length, n);
    assert.deepEqual(p.field.AL.slice(0, 3), ['BAL', 'CHA', 'CAL']);
    if (n === 8) assert.deepEqual(p.field.AL.slice(3), ['BOS', 'CLE', 'OAK', 'DET', 'NYA']);
    if (n === 4) assert.deepEqual(p.rounds[0].series[0].clubs, ['BAL', 'CAL']);
    if (n === 6) assert.deepEqual(p.rounds[0].series[0].clubs, ['BOS', 'DET']);
    if (n === 5) assert.equal(p.rounds[0].best, 1);
    Season.playPostseason(a, d, D, { scope: 'all' });
    checkBracket(a.season);
    assert.deepEqual(
      p.rounds.map((r) => r.series.length),
      expected,
    );
    console.log('PASS', year, n * 2, 'clubs', p.results.length, 'games', p.winner);
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
