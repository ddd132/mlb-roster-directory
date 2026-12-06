import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { keyPlays, seasonAnalysis } from "../docs/draft/analysis.js";
import { advanceSeason, boxScore } from "../docs/draft/box-score.js";
import { draftLimits, draftRound, makeSchedule, matchText, newSave, pickRound, validateLineup } from "../docs/draft/draft.js";
import { canField, withFielding } from "../docs/draft/fielding.js";
import { withRatings } from "../docs/draft/rating.js";
import { replaceRunner, simulateGame, timingRuns } from "../docs/draft/game.js";
import { countAfterCall, makePool, matchup, pitchTransitions, shrink } from "../docs/draft/model.js";
import { seasonReviewData } from "../docs/draft/season-review.js";
import { seasonView } from "../docs/draft/season-view.js";

const read = path => readFileSync(new URL(path, import.meta.url));
const snapshot = JSON.parse(read("../docs/data/rosters.json"));
const archive = JSON.parse(gunzipSync(read("../docs/data/draft-stats.json.gz")));
const compressed = name => JSON.parse(gunzipSync(read("../docs/data/" + name + ".json.gz")));
const forecast = { ...compressed("draft-forecast"), minor: compressed("draft-expansion") };
const pool = withFielding(withRatings(makePool(snapshot, archive, forecast.minor), forecast), compressed("draft-fielding"), forecast);
const seed = "2026-TEST";
const draftPool = makePool(snapshot, archive);
let save = newSave(draftPool, "測試隊", seed, 2026);

assert.equal(shrink(20, 100, 0.22), 0.21);
assert.deepEqual(draftLimits(20, 20), { min: 2, max: 2, doubles: 10 });
assert.deepEqual(draftLimits(20, 10), { min: 1, max: 1, doubles: 0 });
assert.equal(matchText("我選 Shohei OHTANI。", [pool.players[660271]])[0].matches[0].id, 660271);
const modeled = matchup(pool.players[660271], pool.players[660271], pool.league, 0.2);
assert.deepEqual(pool.players[660271].roles, ["hitting", "pitching"]);
assert.ok(Math.abs(modeled.target.reduce((a, b) => a + b) - 1) < 1e-9);

// Reconstruct the absorption probabilities of the weighted ball/strike model.
const targets = [0.26, 0.10, 0.016, 0.624];
const memo = new Map();
function terminalModel(balls, strikes) {
  const key = balls + "/" + strikes;
  if (memo.has(key)) return memo.get(key);
  const weights = pitchTransitions(balls, strikes, targets);
  const all = [0, 0, 0, 0];
  let denominator = 0;
  weights.forEach((weight, index) => {
    const next = countAfterCall(balls, strikes, index);
    if (next.end != null) all[next.end] += weight;
    else if (next.balls === balls && next.strikes === strikes) return;
    else terminalModel(next.balls, next.strikes).forEach((p, i) => { all[i] += weight * p; });
    denominator += weight;
  });
  const rates = all.map(x => x / denominator);
  memo.set(key, rates);
  return rates;
}
terminalModel(0, 0).forEach((p, i) => assert.ok(Math.abs(p - targets[i]) < 1e-12));

while (save.phase === "draft") {
  const round = draftRound(save, draftPool);
  assert.equal(round.first, (round.number - 1) % 2);
  const choices = round.recommendations.slice(0, round.limits.max).map(p => p.id);
  const previous = save;
  save = pickRound(save, draftPool, round.number, choices);
  assert.throws(() => pickRound(save, draftPool, round.number, choices));
  assert.deepEqual(draftRound(previous, draftPool).ai, round.ai);
  const confirmed = save.rounds.at(-1);
  assert.ok(confirmed.ai.every(pick => !choices.includes(pick.id)));
  if (round.first === 0) {
    assert.equal(round.ai.length, 0);
    assert.ok(confirmed.ai.length > 0);
  } else assert.deepEqual(confirmed.ai, round.ai);
}
assert.equal(new Set(save.order).size, 30);
assert.equal(new Set(save.rosters.flat()).size, 80);
assert.equal(save.rounds.filter(round => round.player.length === 2).length, 10);
assert.equal(save.rounds.filter(round => round.ai.length === 2).length, 10);
save.configs.forEach((config, side) => validateLineup(config, save.rosters[side]));

const schedule = makeSchedule(2026, seed);
assert.equal(schedule.filter(game => game.home === 0).length, 81);
assert.equal(schedule.filter(game => game.home === 1).length, 81);
assert.deepEqual(timingRuns([1, 2], { forceThird: true }), []);
assert.deepEqual(timingRuns([1, 2], { walkOff: 1, homeRun: true }), [1, 2]);
assert.deepEqual(timingRuns([1, 2], { walkOff: 1 }), [1]);
assert.deepEqual(replaceRunner({ id: 11, pitcher: 17 }, 12), { id: 12, pitcher: 17 });

let persisted, example, homers = 0, automatic = 0, forced = 0, injuries = 0, changedOuts = 0, injuryMoves = 0;
const digests = new Map();
const digest = game => createHash("sha256").update(JSON.stringify(game)).digest("hex");
for (const scheduled of schedule) {
  const { game, usage } = simulateGame(save, pool, scheduled);
  assert.notEqual(game.score[0], game.score[1]);
  assert.deepEqual(boxScore(game).box, game.box);
  assert.ok(game.events.at(-1).final);
  for (const side of [0, 1]) {
    const batting = game.teams[side].hitters.map(id => game.box[id].bat);
    const pitching = game.teams[1 - side].pitching.map(({ id }) => game.box[id].pitch);
    assert.ok(game.teams[side].appearances.every(({ id }) => id > 0));
    assert.ok(game.teams[side].fielded.every(({ id, position }) => canField(pool.players[id], position)));
    const events = game.events.filter(event => event.side === side);
    const bat = key => batting.reduce((sum, stat) => sum + stat[key], 0);
    const pitch = key => pitching.reduce((sum, stat) => sum + stat[key], 0);
    assert.equal(game.score[side], game.lines[side].reduce((sum, runs) => sum + runs, 0));
    assert.equal(game.score[side], events.reduce((sum, event) => sum + event.scored.length, 0));
    assert.equal(bat("R"), pitch("R"));
    assert.equal(bat("R"), game.score[side]);
    for (const key of ["H", "HR", "BB", "SO", "HBP"]) assert.equal(bat(key), pitch(key));
    assert.equal(pitch("BF"), bat("PA"));
    assert.equal(pitch("O"), events.reduce((sum, event) => sum + event.after.outs - event.before.outs, 0));
    assert.equal(pitch("P"), game.teams[1 - side].pitching.reduce((sum, row) => sum + row.pitches, 0));
    assert.equal(new Set(game.teams[side].starting.map(row => row.id)).size, 9);
  }
  let fieldRuns = 0;
  const positions = game.teams.map(team => Object.fromEntries(team.starting.map(row => [row.position, row.id])));
  for (const event of game.events) {
    if (event.position && ["PH", "PR", "DEF", "MOVE"].includes(event.outcome)) positions[event.team][event.position] = event.to;
    if (event.outcome === "MOVE") {
      injuryMoves++;
      assert.ok(game.box[event.to].field[event.position].G && game.box[event.to].field[event.fromPosition].G);
    }
    if (event.fielder) assert.equal(positions[1 - event.side][event.fielder.position], event.fielder.id);
    if (event.forceThird) {
      assert.equal(event.scored.length, 0);
      forced++;
    }
    if (event.outcome === "AUTO") {
      assert.equal(event.after.bases[1], event.runner);
      assert.ok(event.after.inning >= 10);
      automatic++;
    }
    if (event.final && event.outcome === "HR") {
      assert.equal(event.scored.length, event.before.bases.filter(Boolean).length + 1);
      homers++;
    }
    if (event.contact?.outExpected != null) {
      const out = Number(event.after.outs > event.before.outs);
      const neutralOut = event.contact.neutralOut;
      assert.ok(neutralOut === 0 || neutralOut === 1);
      if (out !== neutralOut) changedOuts++;
      const runValue = event.contact.popup ? 0.71 : ["LF", "CF", "RF"].includes(event.fielder.position) ? 0.93 : 0.79;
      fieldRuns += (out - neutralOut) * runValue + (event.armRuns ?? 0) + (event.dpRuns ?? 0);
    }
  }
  const boxFieldRuns = Object.values(game.box).flatMap(row => Object.entries(row.field))
    .filter(([position]) => position !== "C").reduce((sum, [, row]) => sum + row.DRS, 0);
  assert.ok(Math.abs(fieldRuns - boxFieldRuns) < 1e-8);
  if (game.injuries.length) {
    for (const injury of game.injuries) assert.ok(usage[injury.side][injury.id].until > scheduled.day);
    injuries += game.injuries.length;
  }
  if (game.inning > 9 && !example) example = game;
  save = advanceSeason(save, game, usage);
  if (scheduled.number === 81) persisted = JSON.parse(JSON.stringify(save));
  if (scheduled.number > 81) digests.set(scheduled.number, digest(game));
}
assert.equal(save.phase, "complete");
assert.ok(save.rosters.flat().every(id => save.totals[id]));
assert.ok(automatic > 0 && forced > 0 && injuries > 0 && homers > 0 && changedOuts > 0 && injuryMoves > 0);
for (const record of save.records) assert.equal(record.w + record.l, 162);
const review = seasonReviewData(save);
assert.equal(review.reference, "對手");
assert.equal(review.metrics["R/G"].benchmark, save.records[1].r / 162);
assert.ok(Object.values(review.metrics).every(row => Number.isFinite(row.value) && Number.isFinite(row.benchmark)));
assert.match(seasonView(save, pool, schedule, { month: "all" }), /球季總結/);

for (const scheduled of schedule.slice(81)) {
  const { game, usage } = simulateGame(persisted, pool, scheduled);
  assert.equal(digest(game), digests.get(scheduled.number));
  persisted = advanceSeason(persisted, game, usage);
}
assert.deepEqual(persisted.totals, save.totals);
const analysis = keyPlays(example, pool.league, seed);
assert.equal(analysis.samples, 400);
assert.deepEqual(analysis, keyPlays(example, pool.league, seed));
assert.equal(analysis.terminal, example.score[example.home] > example.score[1 - example.home] ? 1 : 0);
assert.ok(analysis.plays.every(row => example.events.some(event => event.id === row.id)));
const season = seasonAnalysis(save.played, 0);
for (const group of [season.months, season.venue, season.margins, season.rotation, season.injuries]) {
  assert.equal(new Set(group.flatMap(row => row.ids)).size, 162);
}
console.log("Passed: 30 rounds, 80 players, 162 games, scoring, pitch calibration, restart and 400-run analysis.");
console.log({ forcedThirdOuts: forced, walkOffHomers: homers, automaticRunners: automatic, injuries, records: save.records });
