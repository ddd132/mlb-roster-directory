import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
globalThis.Season = await import('../docs/dynasty/season.js');
const H = require('../docs/dynasty/hall.js');
const O = require('../docs/dynasty/office.js');

// 1. archiveYear memoization + save-switch invalidation + warFor cache on archived seasons only
{
  const raw1995 = JSON.stringify({
    year: 1995,
    byTeam: {
      LAN: { w: 78, l: 66, r: 634, ra: 609, stats: { 101: { bat: { G: 140, PA: 600, AB: 530, H: 165, '2B': 32, '3B': 3, HR: 28, BB: 60, SO: 95, HBP: 5, SB: 10, CS: 3, SF: 5, SH: 0, GDP: 12, R: 90, RBI: 95 }, pitch: { G: 0 }, field: { RF: { O: 3500, GS: 135, Plays: 250, E: 4, OAA: 3, DRS: 4 } } } } },
    },
    names: { 101: 'Test Star' },
  });
  const raw1995Alt = JSON.stringify({
    year: 1995,
    byTeam: { LAN: { w: 90, l: 54, r: 700, ra: 550, stats: {} } },
    names: {},
  });

  const w1 = { archive: { 1995: raw1995 } };
  const w2 = { archive: { 1995: raw1995 } }; // simulates O.commit shallow copy of archive
  const origParse = JSON.parse;
  let parses = 0;
  JSON.parse = (...args) => {
    parses++;
    return origParse(...args);
  };
  try {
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

    // Switching to another save with different raw string for same year must invalidate
    const wAlt = { archive: { 1995: raw1995Alt } };
    const alt = O.archiveYear(wAlt, 1995);
    assert.strictEqual(alt.byTeam.LAN.w, 90);
    assert.strictEqual(parses, 2, 'different raw string must re-parse');
  } finally {
    JSON.parse = origParse;
  }
  console.log('PASS archiveYear memoization, save-switch invalidation, and warFor caching');
}

// 2. O.by indexed lookup correctness across push, splice, in-place mutation, and clone
{
  const ps = Array.from({ length: 6000 }, (_, i) => ({ id: 100000 + i, t: i % 2 ? 'LAN' : 'NYA', s: 'A' }));
  const w = { me: 'LAN', teams: { LAN: {}, NYA: {} }, ps };
  assert.strictEqual(O.by(w, 100000), ps[0]);
  assert.strictEqual(O.by(w, '105999'), ps[5999]);
  assert.strictEqual(O.by(w, 999999), undefined);

  // Push new player (rookie intake / draft)
  const rookie = { id: 777777, t: 'LAN', s: 'M' };
  ps.push(rookie);
  assert.strictEqual(O.by(w, 777777), rookie);

  // Shrink array (splice)
  ps.pop();
  assert.strictEqual(O.by(w, 777777), undefined);
  assert.strictEqual(O.by(w, 100500), ps[500]);

  // In-place replacement at existing index
  const replacement = { id: 888888, t: 'NYA', s: 'R' };
  ps[10] = replacement;
  assert.strictEqual(O.by(w, 888888), replacement);

  // O.clubs single-pass grouping matches O.club
  const grouped = O.clubs(w);
  assert.strictEqual(grouped.get('LAN').length, O.club(w, 'LAN').length);
  assert.strictEqual(grouped.get('NYA').length, O.club(w, 'NYA').length);

  // Benchmark sanity check: 2000 lookups on 6000 players should be very fast
  const t0 = performance.now();
  for (let i = 0; i < 2000; i++) {
    assert.ok(O.by(w, 100000 + ((i * 13) % 5900)));
  }
  const ms = performance.now() - t0;
  assert.ok(ms < 100, `2000 indexed O.by lookups took ${ms.toFixed(1)}ms`);
  console.log(`PASS O.by O(1) index & O.clubs grouping (2000 lookups in ${ms.toFixed(2)}ms)`);
}

// 3. P3 hygiene: mobile-check.html removed from published docs/dynasty
assert.strictEqual(fs.existsSync(new URL('../docs/dynasty/mobile-check.html', import.meta.url)), false);
console.log('PASS P3 dev page removed');
