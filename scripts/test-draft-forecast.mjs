import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { battingValue, draftRound, newSave, pickRound } from "../docs/draft/draft.js";
import { log5, pythagenpat, runForecast } from "../docs/draft/forecast.js";
import { BASELINE, prepareTalent, toWoba, toWrc } from "../docs/draft/forecast-talent.js";
import { makePool } from "../docs/draft/model.js";
import { RATING_VERSION, withRatings } from "../docs/draft/rating.js";

const read = path => readFileSync(new URL(path, import.meta.url));
const archive = JSON.parse(gunzipSync(read("../docs/data/draft-forecast.json.gz")));
archive.minor = JSON.parse(gunzipSync(read("../docs/data/draft-expansion.json.gz")));
const pool = makePool(JSON.parse(read("../docs/data/rosters.json")), JSON.parse(gunzipSync(read("../docs/data/draft-stats.json.gz"))));
const playerResult = prepareTalent(pool, archive, [622268, 811965, 660271]);
const walton = playerResult[622268].bat;
assert.equal(walton.rows[0].pa, 268);
assert.equal(walton.rows[2].pa, 25);
assert.ok(walton.wrc > 94 && walton.wrc < 109, "one improved half-season should project near the neutral baseline");
assert.ok(playerResult[811965].bat.sample > 180, "use Kuroda-Grauer's observed Minor League seasons");
assert.ok(playerResult[660271].bat.wrc - walton.wrc >= 22);
assert.ok(Math.abs(toWrc(toWoba(BASELINE.replacementRC)) - 75) < 1e-9);
assert.equal(pythagenpat(712.8, 712.8), 0.5);
assert.ok(Math.abs(log5(0.64, 0.55) + log5(0.55, 0.64) - 1) < 1e-12);

const old = newSave(pool, "球季推演測試隊", "2026-TEST", 2026);
const oldWalton = draftRound(old, pool).recommendations.find(row => row.id === 622268);
assert.ok(oldWalton.score > 80);
pool.key = "fixture";
const rated = withRatings(pool, archive);
assert.equal(rated.ratingVersion, RATING_VERSION);
assert.deepEqual(rated.players[622268].draftRating.hitter.seasons.map(row => row.weight), [0.50, 0.30, 0.20]);
const prospect = Object.values(rated.players).find(row => row.name === "Josue De Paula").draftRating.hitter;
assert.ok(prospect.seasons.reduce((sum, row) => sum + row.sample, 0) < 100);
assert.ok(prospect.sample > 100 && prospect.projection > 110);
const first = draftRound(old, rated);
const selections = [...first.ai, ...first.recommendations];
const waltonDraft = selections.find(row => row.id === 622268);
const kGraph = selections.find(row => row.id === 811965);
assert.ok(waltonDraft.ability >= 48 && waltonDraft.ability <= 54);
assert.ok(waltonDraft.score < 61 && kGraph.score < 63);
for (const row of first.recommendations) {
  assert.ok(row.needPoints >= 0 && row.needPoints <= 5);
  assert.ok(row.flexibilityPoints >= 0 && row.flexibilityPoints <= 3);
  assert.equal(row.samplePenalty, undefined);
}
assert.ok(rated.players[660271].draftRating.hitter.score > waltonDraft.ability + 15);
assert.ok(rated.players[667670].draftRating.hitter.score > waltonDraft.ability);
assert.ok(battingValue(rated.players[660271]) > battingValue(rated.players[622268]) + 15);

let save = old;
while (save.phase === "draft") {
  const round = draftRound(save, rated);
  save = pickRound(save, rated, round.number, round.recommendations.slice(0, round.limits.max).map(x => x.id));
}
assert.equal(new Set(save.rosters.flat()).size, 80);

const count = process.argv.includes("--full") ? 1000 : 80;
const baseline = runForecast(save, rated, archive, { count });
assert.equal(baseline.series.wins.reduce((a, b) => a + b), count);
assert.equal(baseline.series.outcome.reduce((sum, row) => sum + row.count, 0), count);
assert.ok(baseline.series.outcome.every(row => Math.max(...row.score) === 4 && Math.min(...row.score) < 4));
assert.ok(baseline.series.sample.games.length >= 4 && baseline.series.sample.games.length <= 7);
assert.deepEqual(baseline.series.sample.games.map(game => game.day), [0, 1, 3, 4, 5, 7, 8].slice(0, baseline.series.sample.games.length));
assert.ok(baseline.regular.every(row => row.low <= row.median && row.median <= row.high && row.title <= row.playoff));
for (const [side, season] of baseline.sample.season.entries()) {
  assert.equal(season.pa[0] + season.pa[1], 6150);
  assert.equal(season.ip, 4335);
  assert.equal(season.workloads.reduce((sum, row) => sum + row.ip, 0) + season.replacementOuts, 4335);
  assert.equal(season.workloads.reduce((sum, row) => sum + row.pa[0] + row.pa[1], 0) + season.replacementPA, 6150);
  assert.equal(season.workloads.length, 40);
  assert.equal(season.ledger.length, 162);
  assert.equal(season.wins, season.ledger.filter(row => row.score[0] > row.score[1]).length);
  const roster = baseline.rosters[side];
  assert.equal(roster.batters.length + roster.missing[0], 13);
  assert.equal(roster.starter.length + roster.bullpen.length + roster.missing[1], 13);
  assert.equal(new Set([roster.batters, roster.starter, roster.bullpen, roster.depth].flat()).size, 40);
  for (const row of season.ledger) {
    assert.ok(row.active.length <= 26);
    assert.equal(row.load.evidence.reduce((sum, pitch) => sum + pitch.outs, 0), row.outs);
    assert.equal(row.offense.evidence.reduce((sum, batter) => sum + batter.pa + (batter.pinch ? 1 : 0), 0), row.pa);
    assert.ok(row.affected.every(id => !row.active.includes(id)));
  }
  for (const player of season.workloads) {
    assert.ok(player.ip <= player.inningsLimit);
    assert.ok(player.catcherGames <= player.catcherCap && player.catcherGames <= 115);
    assert.ok(player.catcherOuts <= 3000);
  }
}
assert.deepEqual(runForecast(save, rated, archive, { count: 3 }), runForecast(save, rated, archive, { count: 3 }));
console.log("Forecast verified:", count, "seasons and series;",
  baseline.regular.map(row => [row.low, row.median, row.high, Math.round(row.rs), Math.round(row.ra)]),
  "series wins", baseline.series.wins);
console.log("Athletics rating checked:", JSON.stringify({ oldWalton: oldWalton.score, waltonDraft, kGraph, selected: first.ai }));
