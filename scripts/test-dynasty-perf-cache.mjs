import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.Season = await import('../docs/dynasty/season.js');
const H = require('../docs/dynasty/hall.js');
const O = require('../docs/dynasty/office.js');
const Growth = require('../docs/dynasty/development.js');
const Prospects = require('../docs/dynasty/prospects.js');

// 1. archiveYear LRU cap (4) + save-switch invalidation + clearArchiveCache + warFor cache
{
  const makeSeasonRaw = (year, wins = 78) =>
    JSON.stringify({
      year,
      byTeam: {
        LAN: {
          w: wins,
          l: 144 - wins,
          r: 634,
          ra: 609,
          stats: {
            101: {
              bat: { G: 140, PA: 600, AB: 530, H: 165, '2B': 32, '3B': 3, HR: 28, BB: 60, SO: 95, HBP: 5, SB: 10, CS: 3, SF: 5, SH: 0, GDP: 12, R: 90, RBI: 95 },
              pitch: { G: 0 },
              field: { RF: { O: 3500, GS: 135, Plays: 250, E: 4, OAA: 3, DRS: 4 } },
            },
          },
        },
      },
      names: { 101: 'Test Star' },
    });

  const raw1995 = makeSeasonRaw(1995, 78);
  const raw1995Alt = makeSeasonRaw(1995, 90);
  const archive = {
    1995: raw1995,
    1996: makeSeasonRaw(1996, 80),
    1997: makeSeasonRaw(1997, 82),
    1998: makeSeasonRaw(1998, 84),
    1999: makeSeasonRaw(1999, 86),
  };

  const w1 = { archive };
  const w2 = { archive: { ...archive } };
  const origParse = JSON.parse;
  let parses = 0;
  JSON.parse = (...args) => {
    parses++;
    return origParse(...args);
  };
  try {
    O.clearArchiveCache();
    const a1 = O.archiveYear(w1, 1995);
    const a2 = O.archiveYear(w2, 1995);
    const a3 = H.archiveYear(w2, '1995');
    assert.strictEqual(a1, a2, 'same archive JSON string across commits must hit cache');
    assert.strictEqual(a2, a3, 'numeric and string year keys share cache');
    assert.strictEqual(parses, 1, 'should only JSON.parse once for identical archive string');

    // Archived season caches warFor; live mutable season does not
    const wf1 = H.warFor(a1);
    const wf2 = H.warFor(a2);
    assert.strictEqual(wf1, wf2, 'archived season must reuse cached warFor function');

    const liveSeason = origParse(raw1995);
    const lwf1 = H.warFor(liveSeason);
    const lwf2 = H.warFor(liveSeason);
    assert.notStrictEqual(lwf1, lwf2, 'mutable live season must compute fresh warFor');

    // LRU cap of 4: parsing 1996, 1997, 1998, 1999 must evict 1995
    O.archiveYear(w1, 1996);
    O.archiveYear(w1, 1997);
    O.archiveYear(w1, 1998);
    O.archiveYear(w1, 1999);
    assert.strictEqual(parses, 5);
    // 1999 is hot (hit)
    O.archiveYear(w1, 1999);
    assert.strictEqual(parses, 5);
    // 1995 was evicted by LRU cap=4, so re-reading parses it again
    O.archiveYear(w1, 1995);
    assert.strictEqual(parses, 6);

    // clearArchiveCache releases all cached seasons
    O.clearArchiveCache();
    O.archiveYear(w1, 1995);
    assert.strictEqual(parses, 7);

    // Switching to another save with different raw string for same year must invalidate
    const wAlt = { archive: { 1995: raw1995Alt } };
    const alt = O.archiveYear(wAlt, 1995);
    assert.strictEqual(alt.byTeam.LAN.w, 90);
    assert.strictEqual(parses, 8, 'different raw string must re-parse');
  } finally {
    JSON.parse = origParse;
    O.clearArchiveCache();
  }
  console.log('PASS archiveYear 4-entry LRU, clearArchiveCache, save-switch invalidation, and warFor caching');
}

// 2. O.by indexed lookup correctness across push, splice, in-place mutation, and clone
{
  const ps = Array.from({ length: 6000 }, (_, i) => ({ id: 100000 + i, t: i % 2 ? 'LAN' : 'NYA', s: 'A' }));
  const w = { me: 'LAN', teams: { LAN: {}, NYA: {} }, ps };
  assert.strictEqual(O.by(w, 100000), ps[0]);
  assert.strictEqual(O.by(w, '105999'), ps[5999]);
  assert.strictEqual(O.by(w, 999999), undefined);

  const rookie = { id: 777777, t: 'LAN', s: 'M' };
  ps.push(rookie);
  assert.strictEqual(O.by(w, 777777), rookie);

  ps.pop();
  assert.strictEqual(O.by(w, 777777), undefined);
  assert.strictEqual(O.by(w, 100500), ps[500]);

  const replacement = { id: 888888, t: 'NYA', s: 'R' };
  ps[10] = replacement;
  assert.strictEqual(O.by(w, 888888), replacement);

  const grouped = O.clubs(w);
  assert.strictEqual(grouped.get('LAN').length, O.club(w, 'LAN').length);
  assert.strictEqual(grouped.get('NYA').length, O.club(w, 'NYA').length);

  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    assert.ok(O.by(w, 100000 + ((i * 13) % 5900)));
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 100, `2000 indexed O.by lookups took ${ms.toFixed(1)}ms`);
  console.log(`PASS O.by O(1) index & O.clubs grouping (2000 lookups in ${ms.toFixed(2)}ms)`);
}

// 3. Late-dynasty OOM protection: copyWorld shares immutable retired players & slim Worker inPlace commit matches
{
  Growth.load(JSON.parse(fs.readFileSync(new URL('../docs/dynasty/data/talent.json', import.meta.url), 'utf8')));
  Prospects.load(JSON.parse(fs.readFileSync(new URL('../docs/dynasty/data/ranks.json', import.meta.url), 'utf8')));
  const league = JSON.parse(fs.readFileSync(new URL('../docs/dynasty/data/league.json', import.meta.url), 'utf8'));
  const { columns, counts, ...meta } = league;
  const parts = counts.map((_, i) =>
    JSON.parse(fs.readFileSync(new URL(`../docs/dynasty/data/players-${i}.json`, import.meta.url), 'utf8')).map((r) =>
      Array.isArray(r) ? Object.fromEntries(columns.map((k, j) => [k, r[j]])) : r,
    ),
  );
  const d = { ...meta, players: parts.flat(), intake: {}, classes: {} };
  const w = O.start(d, 'LAN', 28);
  // Add 25,000 retired players (simulating 2023+ retired archive) + 25 archived season strings
  const retiredSample = [];
  for (let i = 0; i < 25000; i++) {
    const rp = { id: 9000000 + i, name: 'Ret ' + i, pos: 'P', r: 'P', t: 'RET', s: 'X', pay: 0, years: 0, opts: 0, sv: 1200, grade: 40, career: { units: [{ r: 'P', pos: 'P', v: [40, 40, 40, 40, 40, 40, 40, 40] }] } };
    w.ps.push(rp);
    if (i < 5) retiredSample.push(rp);
  }
  for (let yr = 1995; yr < 2020; yr++) w.archive[yr] = JSON.stringify({ year: yr, pad: 'x'.repeat(1000) });

  // Normal commit must share retired player object references and keep live players cloned
  const t0 = performance.now();
  const next = O.commit(w, d, { op: 'clock', days: 3 });
  const commitMs = performance.now() - t0;
  assert.strictEqual(next.day, 3);
  assert.strictEqual(w.day, 0, 'original world must not be mutated');
  for (const rp of retiredSample) {
    assert.strictEqual(O.by(next, rp.id), rp, 'immutable retired player should be shared without cloning');
  }
  const activePlayer = w.ps.find((p) => p.s === 'A' && p.t === 'LAN');
  assert.notStrictEqual(O.by(next, activePlayer.id), activePlayer, 'live player must still be cloned');

  // Slim Worker path + inPlace:true must produce exact same state as normal commit
  const activePs = [],
    retiredPs = [];
  for (const p of w.ps) (p.s === 'X' && p.t === 'RET' ? retiredPs : activePs).push(p);
  const slimClone = structuredClone({ ...w, ps: activePs, archive: {} });
  const workerNext = O.commit(slimClone, { model: d.model }, { op: 'clock', days: 3 }, { inPlace: true });
  workerNext.archive = { ...w.archive };
  workerNext.ps.push(...retiredPs);
  assert.strictEqual(workerNext.day, next.day);
  assert.strictEqual(workerNext.ps.length, next.ps.length);
  assert.deepStrictEqual(workerNext.season.byTeam.LAN.w, next.season.byTeam.LAN.w);
  assert.deepStrictEqual(workerNext.season.byTeam.LAN.l, next.season.byTeam.LAN.l);
  assert.strictEqual(workerNext.season.results.length, next.season.results.length);
  console.log(`PASS 2023-scale OOM fix (25k retired shared, slim Worker inPlace matches, 3-day commit in ${commitMs.toFixed(0)}ms)`);
}

// 4. P3 hygiene: mobile-check.html removed from published docs/dynasty
assert.strictEqual(fs.existsSync(new URL('../docs/dynasty/mobile-check.html', import.meta.url)), false);
console.log('PASS P3 dev page removed');
