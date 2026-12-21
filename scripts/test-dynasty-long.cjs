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
const fs = require('node:fs');
for (let y = 1995; y <= 2026; y += 2) Object.assign(d.classes, require('../docs/dynasty/data/class-' + y + '.json'));
for (let y = 1995; y <= 2026; y += 4) Object.assign(d.intake, require('../docs/dynasty/data/intake-' + y + '.json'));
async function run() {
  global.Season = await import('../docs/dynasty/season.js');
  const file = process.env.CHECKPOINT;
  let w =
    file && fs.existsSync(file) ? O.migrate(JSON.parse(fs.readFileSync(file)), true, d.model) : O.start(d, 'OAK');
  const act = (op, fields = {}) => (w = O.commit(w, d, { op, ...fields }));
  while (w.year <= Number(process.env.LAST || 2026)) {
    try {
      while (w.phase === 'season') {
        const market = A.gate(w),
          c = O.info(w);
        if (market) {
          act('amateur', { action: { market, op: 'auto' } });
          continue;
        }
        if (c.n > c.limit || (w.year === 1995 && w.day === 20 && c.n > 25)) {
          act('trim');
          continue;
        }
        const stuck = O.club(w).find((q) => q.s === 'R' && O.canDown(w, q));
        if (!w.day && stuck) {
          act('direct', { id: stuck.id, consent: true });
          continue;
        }
        if (c.n < 24) {
          act('fill');
          if (O.info(w).n > c.n) continue;
          const q = O.club(w)
            .filter((p) => p.s === 'R' && !p.r5)
            .sort((a, b) => a.grade - b.grade)[0];
          if (q) {
            act('direct', { id: q.id, consent: true });
            continue;
          }
        }
        const before = w.day;
        act('clock', { days: 200 });
        assert(w.day > before);
      }
      const s = w.season;
      assert.equal(Object.keys(s.byTeam).length, w.year >= 1998 ? 30 : 28);
      assert.equal(w.phase, 'postseason');
      assert(s.results.length >= (Season.games(w.year) * Object.keys(s.byTeam).length) / 2);
      act('playoffs', { scope: 'all' });
      const p = w.season.post;
      for (const r of p.rounds) for (const x of r.series) assert.equal(Math.max(...x.wins), Math.ceil(r.best / 2));
      assert.equal(p.winner, w.season.series.winner);
      act('offseason');
      console.log('PASS', w.year, w.me, s.results.length, p.results.length, p.winner, w.ps.length);
      if (w.dismissed) act('job', { team: w.jobs[0] });
      if (w.teams[w.me].hofPending.length) act('hof', { auto: true, items: [] });
      if (Season.expansionDue(w)) {
        for (let j = 0; j < 3; j++) act('expand');
        assert.equal(w.expansion.picks.length, 70);
      }
      act('next');
      if (file) fs.writeFileSync(file, JSON.stringify(w));
    } catch (e) {
      console.error(w.year, w.day, w.phase, w.log.slice(0, 2), O.info(w));
      throw e;
    }
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
