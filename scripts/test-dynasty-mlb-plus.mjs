import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Season = await import('../docs/dynasty/season.js');
const Farm = require('../docs/dynasty/farm.js');
const Dynasty = require('../docs/dynasty/career.js');
const TeamHall = require('../docs/dynasty/hall.js');
globalThis.Season = Season;

const src = fs.readFileSync(new URL('../docs/dynasty/scoreboard.js', import.meta.url), 'utf8');

function batLine({ G = 100, PA = 400, AB = 360, H = 100, d = 20, tr = 2, HR = 20, BB = 35, HBP = 5, SF = 0, SO = 70, R = 60, RBI = 60, SB = 5, CS = 2, SH = 0, GDP = 5, GS = 100 } = {}) {
  return { G, GS, PA, AB, R, H, '2B': d, '3B': tr, HR, RBI, BB, HBP, SO, SB, CS, SF, SH, GDP };
}
function pitchLine({ G = 30, GS = 30, W = 12, L = 8, HLD = 0, SV = 0, BS = 0, O = 540, BF = 750, P = 2800, H = 160, R = 75, ER = 72, HR = 18, BB = 50, HBP = 5, SO = 180 } = {}) {
  return { G, GS, W, L, HLD, SV, BS, O, BF, P, H, R, ER, HR, BB, HBP, SO };
}

// Season 1 (1995): league average ~ .330 OBP, .420 SLG, 4.00 ERA
const s1995 = {
  year: 1995,
  manager: 'LAN',
  usage: {},
  results: [{ day: 0 }],
  names: { 1: 'Star Bat', 2: 'Avg Bat', 3: 'Ace Arm', 4: 'Avg Arm', 5: 'Zero ERA', 6: 'Walk Only' },
  byTeam: {
    LAN: {
      w: 90, l: 54, r: 700, ra: 580, last: ['W'], home: 72, homeW: 48,
      stats: {
        1: { bat: batLine({ PA: 400, AB: 350, H: 120, d: 30, tr: 5, HR: 35, BB: 45, HBP: 5 }), pitch: { G: 0 }, field: { RF: { O: 3000, GS: 100, Plays: 200, E: 3 } } },
        3: { bat: { G: 0 }, pitch: pitchLine({ O: 540, ER: 54 }), field: {} }, // 2.70 ERA
        5: { bat: { G: 0 }, pitch: pitchLine({ O: 30, ER: 0 }), field: {} }, // 0.00 ERA
        6: { bat: batLine({ G: 1, PA: 2, AB: 0, H: 0, d: 0, tr: 0, HR: 0, BB: 2, HBP: 0 }), pitch: { G: 0 }, field: {} },
      },
    },
    NYA: {
      w: 72, l: 72, r: 620, ra: 620, last: ['L'], home: 72, homeW: 36,
      stats: {
        2: { bat: batLine({ PA: 1200, AB: 1080, H: 280, d: 50, tr: 5, HR: 30, BB: 110, HBP: 10 }), pitch: { G: 0 }, field: { CF: { O: 3000, GS: 100, Plays: 200, E: 3 } } },
        4: { bat: { G: 0 }, pitch: pitchLine({ O: 1620, ER: 258 }), field: {} }, // 4.30 ERA
      },
    },
  },
};

// Season 2 (2000): higher offense environment (~ .370 OBP, .500 SLG, 5.00 ERA)
const s2000 = {
  year: 2000,
  manager: 'LAN',
  usage: {},
  results: [{ day: 0 }, { day: 1 }],
  names: { 1: 'Star Bat', 2: 'Avg Bat', 3: 'Ace Arm', 4: 'Avg Arm' },
  byTeam: {
    LAN: {
      w: 88, l: 74, r: 800, ra: 720, last: ['W'], home: 81, homeW: 48,
      stats: {
        1: { bat: batLine({ PA: 600, AB: 520, H: 170, d: 35, tr: 3, HR: 40, BB: 70, HBP: 10 }), pitch: { G: 0 }, field: { RF: { O: 3500, GS: 140, Plays: 240, E: 4 } } },
        3: { bat: { G: 0 }, pitch: pitchLine({ O: 600, ER: 80 }), field: {} }, // 3.60 ERA
      },
    },
    NYA: {
      w: 81, l: 81, r: 780, ra: 780, last: ['W'], home: 81, homeW: 41,
      stats: {
        2: { bat: batLine({ PA: 1400, AB: 1220, H: 360, d: 75, tr: 8, HR: 65, BB: 165, HBP: 15 }), pitch: { G: 0 }, field: { CF: { O: 3500, GS: 140, Plays: 240, E: 4 } } },
        4: { bat: { G: 0 }, pitch: pitchLine({ O: 1800, ER: 360 }), field: {} }, // 5.40 ERA
      },
    },
  },
};

const w = {
  year: 2000,
  day: 162,
  me: 'LAN',
  phase: 'season',
  season: s2000,
  archive: { 1995: JSON.stringify(s1995) },
  ps: [
    { id: 1, name: 'Star Bat', r: 'B', pos: 'RF', start: 1995 },
    { id: 3, name: 'Ace Arm', r: 'P', pos: 'P', start: 1995 },
    { id: 5, name: 'Zero ERA', r: 'P', pos: 'P', start: 1995 },
    { id: 6, name: 'Walk Only', r: 'B', pos: 'DH', start: 1995 },
  ],
};

const ctx = {
  Season,
  Farm,
  Dynasty,
  TeamHall,
  w,
  O: {
    by: (world, id) => world.ps.find((p) => p.id === Number(id)),
    date: (y, d) => `${y}-04-${String(d + 1).padStart(2, '0')}`,
    rules: () => ({ len: 187 }),
  },
  esc: (s) => String(s ?? ''),
  btn: (id, label) => `[${id}:${label}]`,
  line: (k, v) => `${k}:${v}|`,
  code: (t) => t,
  teamName: (t) => t,
  winter: () => false,
  october: () => false,
  $: () => ({}),
  view: 'stats',
};

vm.createContext(ctx);
vm.runInContext(src, ctx);

// 1. Verify league averages & single-season MLB OPS+ / ERA+
const lg1995 = ctx.mlbAvg6(s1995);
const lg2000 = ctx.mlbAvg6(s2000);
assert.ok(lg1995.obp > 0.3 && lg1995.obp < 0.4);
assert.ok(lg1995.era > 3.5 && lg1995.era < 4.5);
assert.ok(lg2000.era > lg1995.era, '2000 should be a higher-scoring environment than 1995');

const starBat1995 = Season.rates(s1995.byTeam.LAN.stats[1].bat, 'bat');
const starOpsPlus1995 = ctx.mlbPlus6(starBat1995, lg1995, false);
const expectedStar1995 = Math.round(100 * (starBat1995.OBP / lg1995.obp + starBat1995.SLG / lg1995.slg - 1));
assert.strictEqual(starOpsPlus1995, expectedStar1995);
assert.ok(starOpsPlus1995 > 140, `Expected elite OPS+ > 140, got ${starOpsPlus1995}`);

const aceArm1995 = Season.rates(s1995.byTeam.LAN.stats[3].pitch, 'pitch');
const aceEraPlus1995 = ctx.mlbPlus6(aceArm1995, lg1995, true);
assert.strictEqual(aceEraPlus1995, Math.round((100 * lg1995.era) / aceArm1995.ERA));
assert.ok(aceEraPlus1995 > 130, `Expected elite ERA+ > 130, got ${aceEraPlus1995}`);

// Edge cases: 0.00 ERA and 0 AB should return null (rendered as —), never Infinity or NaN
assert.strictEqual(ctx.mlbPlus6(Season.rates(s1995.byTeam.LAN.stats[5].pitch, 'pitch'), lg1995, true), null);
assert.strictEqual(ctx.mlbPlus6(Season.rates(s1995.byTeam.LAN.stats[6].bat, 'bat'), lg1995, false), null);
console.log('PASS 1: MLB league avg, OPS+/ERA+ formulas, and 0.00 ERA / 0 AB edge cases');

// 2. Verify live mlbAvgCache invalidates when s.results grows
const beforeEra = ctx.mlbAvg6(s2000).era;
s2000.byTeam.NYA.stats[4].pitch.ER += 90;
s2000.results.push({ day: 2 });
const afterEra = ctx.mlbAvg6(s2000).era;
assert.ok(afterEra > beforeEra, 'live season mlbAvgCache must refresh when new games are added');
// restore
s2000.byTeam.NYA.stats[4].pitch.ER -= 90;
s2000.results.pop();
console.log('PASS 2: live season mlbAvgCache invalidates on new games');

// 3. Verify careerTable (season rows + career summary card + career total row) & playerSeason & playerCareerMetrics
const batCard = ctx.careerTable(w.ps[0]);
assert.ok(batCard.html.includes('OPS+'), 'batter career table includes OPS+');
assert.ok(batCard.html.includes(String(starOpsPlus1995)), '1995 MLB row shows computed OPS+');
const batMetrics = ctx.playerCareerMetrics(w.ps[0], 'B');
assert.ok(Number.isInteger(batMetrics.season.rates['OPS+']), 'season metrics include MLB OPS+');
assert.ok(Number.isInteger(batMetrics.career.rates['OPS+']), 'career metrics include era-weighted MLB OPS+');
assert.ok(batCard.html.includes('OPS+ ' + batMetrics.career.rates['OPS+']), 'career summary card shows career OPS+');

const pitchCard = ctx.careerTable(w.ps[1]);
assert.ok(pitchCard.html.includes('ERA+'), 'pitcher career table includes ERA+');
assert.ok(pitchCard.html.includes(String(aceEraPlus1995)), '1995 MLB row shows computed ERA+');
const pitchMetrics = ctx.playerCareerMetrics(w.ps[1], 'P');
assert.ok(Number.isInteger(pitchMetrics.season.rates['ERA+']), 'season metrics include MLB ERA+');
assert.ok(Number.isInteger(pitchMetrics.career.rates['ERA+']), 'career metrics include era-weighted MLB ERA+');
assert.ok(pitchCard.html.includes('ERA+ ' + pitchMetrics.career.rates['ERA+']), 'career summary card shows career ERA+');

const batSeasonHtml = ctx.playerSeason(w.ps[0]);
assert.ok(batSeasonHtml.includes('OPS+') && batSeasonHtml.includes(String(batMetrics.season.rates['OPS+'])));
const pitchSeasonHtml = ctx.playerSeason(w.ps[1]);
assert.ok(pitchSeasonHtml.includes('ERA+') && pitchSeasonHtml.includes(String(pitchMetrics.season.rates['ERA+'])));
console.log('PASS 3: playerSeason, playerCareerMetrics, career summary card, and season-by-season MLB rows + totals');

// 4. Verify leaderboards (single-season stats6 & career stats6Career) include OPS+ and ERA+ columns & values
const batBoard = ctx.stats6(s2000, 'ALL', 'bat');
assert.ok(batBoard.includes('[s-sort-OPS+:OPS+]'), 'single-season batting leaderboard has sortable OPS+ column');
assert.ok(batBoard.includes(String(batMetrics.season.rates['OPS+'])));

const pitchBoard = ctx.stats6(s2000, 'ALL', 'pitch');
assert.ok(pitchBoard.includes('[s-sort-ERA+:ERA+]'), 'single-season pitching leaderboard has sortable ERA+ column');
assert.ok(pitchBoard.includes(String(pitchMetrics.season.rates['ERA+'])));

const careerBatBoard = ctx.stats6Career('ALL', 'bat');
assert.ok(careerBatBoard.includes('[s-sort-OPS+:OPS+]'), 'career batting leaderboard has sortable OPS+ column');
assert.ok(careerBatBoard.includes(String(batMetrics.career.rates['OPS+'])));

const careerPitchBoard = ctx.stats6Career('ALL', 'pitch');
assert.ok(careerPitchBoard.includes('[s-sort-ERA+:ERA+]'), 'career pitching leaderboard has sortable ERA+ column');
assert.ok(careerPitchBoard.includes(String(pitchMetrics.career.rates['ERA+'])));
console.log('PASS 4: single-season and career leaderboards show sortable MLB OPS+ and ERA+');
