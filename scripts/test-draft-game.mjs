import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { keyPlays, seasonAnalysis } from "../docs/draft/analysis.js";
import { advanceSeason, boxScore } from "../docs/draft/box-score.js";
import { draftLimits, draftRound, makeSchedule, matchText, newSave, pickRound, validateLineup } from "../docs/draft/draft.js";
import { FIELDING_YEAR_FACTORS, canField, fieldingSkill, withFielding } from "../docs/draft/fielding.js";
import { withRatings } from "../docs/draft/rating.js";
import { replaceRunner, simulateGame, timingRuns } from "../docs/draft/game.js";
import { baserunningProfile, countAfterCall, makePool, matchup, pitchTransitions, shrink, stealChances, withBaserunning } from "../docs/draft/model.js";
import { seasonReviewData } from "../docs/draft/season-review.js";
import { seasonView } from "../docs/draft/season-view.js";

const read = path => readFileSync(new URL(path, import.meta.url));
const snapshot = JSON.parse(read("../docs/data/rosters.json"));
const archive = JSON.parse(gunzipSync(read("../docs/data/draft-stats.json.gz")));
const compressed = name => JSON.parse(gunzipSync(read("../docs/data/" + name + ".json.gz")));
const forecast = { ...compressed("draft-forecast"), minor: compressed("draft-expansion") };
const fielding = compressed("draft-fielding");
const pool = withFielding(withRatings(makePool(snapshot, archive, forecast.minor), forecast), fielding, forecast);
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

// Compare runners of identical speed and verify that an old pool can be upgraded without rewriting it.
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-12, actual + " vs " + expected);
const stealLine = (stolenBases, caughtStealing, hits = 100) => ({ hits, doubles: 16, triples: 4,
  homeRuns: 10, baseOnBalls: 28, hitByPitch: 2, stolenBases, caughtStealing });
const runningArchive = { models: Object.fromEntries([2024, 2025, 2026].map((year, i) => [year, { season: {
  hitting: { 1: stealLine(10 * (i + 1), 4, 80 + i * 10), 2: stealLine(0, 0) },
  pitching: { 1: stealLine(20, 5), 2: stealLine(0, 0) },
} }])) };
const legacy = { players: { 1: { id: 1, speed: 27 }, 2: { id: 2, speed: 27 }, 3: { id: 3, originalId: 1, speed: 27 } } };
const upgraded = withBaserunning(legacy, runningArchive);
const runner = upgraded.players[1].baserunning;
near(runner.sbaRate, (23 + 4 + 18 * 0.085) / (93 + 18));
near(runner.sbSuccess, (23 + 18 * 0.79) / (23 + 4 + 18));
assert.ok(runner.sbaRate > 10 * upgraded.players[2].baserunning.sbaRate);
assert.ok(runner.pitcherFactor > 1 && upgraded.players[2].baserunning.pitcherFactor < 1);
assert.deepEqual(runner, upgraded.players[3].baserunning);
assert.equal(legacy.players[1].baserunning, undefined);
assert.equal(withBaserunning(upgraded, runningArchive), upgraded);
const rookie = baserunningProfile({ hitting: { source: "MiLB", stat: stealLine(50, 1) } });
near(rookie.sbaRate, 0.085);
near(rookie.sbSuccess, 0.79);
assert.equal(rookie.pitcherFactor, 1);
assert.equal(baserunningProfile({ speed: 31 }).speedFactor, 1);
assert.equal(baserunningProfile({ speed: 23 }).speedFactor, -1);
assert.equal(baserunningProfile({ speed: 23, speedObserved: false, hitting: { stat: stealLine(40, 5) } }).speedFactor, 1);
near(baserunningProfile({ speed: 28.9 }).sbSuccess, 0.79);
near(baserunningProfile({ speed: 29 }).sbSuccess, 0.81);
near(baserunningProfile({ speed: 29, speedObserved: false }).sbSuccess, 0.79);
near(baserunningProfile({ speedPercentile: 90 }).sbSuccess, 0.81);
const slowLeague = { speed: Object.fromEntries(Array.from({ length: 10 }, (_, id) => [id, 26 + id * 0.2])) };
near(baserunningProfile({ speed: 27.8 }, slowLeague).sbSuccess, 0.81);
const cached = { id: 4, speed: 30, hitting: { stat: stealLine(7, 14) }, baserunning: { sbSuccess: 0.61, sbaRate: 0.2 } };
const elite = withBaserunning({ players: { 4: cached } }, runningArchive).players[4].baserunning;
near(elite.sbSuccess, 0.76);
assert.equal(cached.baserunning.sbSuccess, 0.61);
near((runner.pitcherFactor * 2 + upgraded.players[2].baserunning.pitcherFactor) / 3, 1);

const chances = (state = {}, profile = {}) => stealChances({ sbaRate: 0.34, sbSuccess: 0.8, ...profile },
  { base: 0, inning: 1, lead: 0, outs: 0, ...state });
near(chances({ outs: 2 }).attempt, 0.4);
near(chances({ lead: -3 }).attempt, 0.4 * 0.2);
near(chances({ lead: 5 }).attempt, 0.4 * 0.3);
near(chances({ inning: 7, lead: -2 }).attempt, 0.4 * 1.15);
near(chances({ pitcherFactor: 0.92 }).attempt, 0.4 * 0.92);
near(chances({ base: 1 }).attempt, 0.4 * 0.15);
assert.equal(chances({ base: 1, outs: 2 }), null);
assert.equal(chances({ base: 1 }, { sbaRate: 0.139 }), null);
near(chances({ base: 1 }, { sbaRate: 0.14 }).attempt, 0.14 / 0.85 * 0.15);
near(chances({}, { sbaRate: 0.9 }).attempt, 0.55);
near(chances({ throwing: 0.004 }).attempt, 0.4 * 0.60);
near(chances({ throwing: -0.004 }).attempt, 0.4 * 1.25);
near(chances({ throwing: 0.004 }).success, 0.75);
near(chances({ throwing: -0.004 }).success, 0.85);
near(chances({ throwing: 0.004 }, { sbSuccess: 0.72 }).attempt, 0.4 * 0.60 * 0.4);
near(chances({ throwing: 0, pitcherFactor: 1 }).success, 0.80);
near(chances({ pitcherFactor: 0.92 }).success, 0.79);
near(chances({ pitcherFactor: 1.08 }).success, 0.81);
near(chances({ throwing: 0.004, pitcherFactor: 0.92 }, elite).success, 0.71);
near(chances({ throwing: -0.004, pitcherFactor: 1.08 }, elite).success, 0.81);
near(chances({ base: 1, outs: 1 }, elite).success, chances({}, elite).success);
near(chances({}, elite).attempt, elite.sbaRate / 0.75);
near(chances({ throwing: 0.004 }, elite).attempt, chances({}, elite).attempt * 0.60);
near(chances({ throwing: -0.004 }, elite).attempt, chances({}, elite).attempt * 1.25);
near(chances({ base: 1 }, elite).attempt, chances({}, elite).attempt * 0.15);
near(chances({}, { sbSuccess: 0.68 }).attempt, 0.4);
near(chances({}, { sbSuccess: 0.3 }).success, 0.45);
near(chances({}, { sbSuccess: 0.99 }).success, 0.94);

const catcherProfiles = Object.values(pool.players).filter(player => player.fielding.C?.stealDefense);
const groups = new Map();
let weightedChange = 0, weightedOuts = 0;
for (const catcher of catcherProfiles) {
  const { stealDefense } = catcher.fielding.C;
  const { attempt, success } = chances({ stealDefense });
  groups.set(stealDefense.attempt, (groups.get(stealDefense.attempt) ?? 0) + 1);
  near(attempt, 0.4 * stealDefense.attempt);
  assert.ok(Math.abs(success - 0.8) <= 0.05 + 1e-12);
  const outs = Object.keys(forecast.years).sort().reverse().slice(0, FIELDING_YEAR_FACTORS.length).reduce((sum, year, i) => {
    const record = forecast.years[year];
    const caught = fielding.years[year][catcher.id]?.C?.[0] || record.field[catcher.id]?.C || 0;
    return Number.isFinite(record.catcher[catcher.id]?.throwing)
      ? sum + caught * FIELDING_YEAR_FACTORS[i] : sum;
  }, 0);
  weightedChange += (success - 0.80) * outs;
  weightedOuts += outs;
}
near(weightedChange / weightedOuts, 0);
assert.equal(groups.get(0.60), Math.ceil(catcherProfiles.length * 0.15));
assert.equal(groups.get(1.25), Math.ceil(catcherProfiles.length * 0.25));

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

// A season can legitimately have no walk-off homers. Exercise the multi-run case independently.
let walkOff;
for (let i = 0; i < 512 && !walkOff; i++) {
  const { game } = simulateGame({ ...save, simulationSeed: "walkoff-" + i }, pool, schedule[0]);
  const last = game.events.at(-1);
  if (last.outcome === "HR" && last.before.bases.some(Boolean)) walkOff = last;
}
assert.ok(walkOff?.final);
assert.equal(walkOff.scored.length, walkOff.before.bases.filter(Boolean).length + 1);

let persisted, example, homers = 0, automatic = 0, forced = 0, injuries = 0, changedOuts = 0, injuryMoves = 0;
let stealsOfThird = 0, caughtEndingHalf = 0, pickoffs = 0;
const advancementChecks = new Set();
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
    for (const key of ["SB", "CS"]) assert.equal(bat(key), events.filter(event => event.outcome === key).length);
    for (const key of ["H", "HR", "BB", "SO", "HBP"]) assert.equal(bat(key), pitch(key));
    assert.equal(pitch("BF"), bat("PA"));
    assert.equal(pitch("O"), events.reduce((sum, event) => sum + event.after.outs - event.before.outs, 0));
    assert.equal(pitch("P"), game.teams[1 - side].pitching.reduce((sum, row) => sum + row.pitches, 0));
    assert.equal(new Set(game.teams[side].starting.map(row => row.id)).size, 9);
  }
  let fieldRuns = 0;
  const positions = game.teams.map(team => Object.fromEntries(team.starting.map(row => [row.position, row.id])));
  const battingOrders = game.teams.map(team => team.starting.map(row => row.id));
  const nextSlot = [0, 0];
  for (const event of game.events) {
    if (["PH", "PR", "DEF"].includes(event.outcome)) {
      const order = battingOrders[event.team];
      order[order.indexOf(event.from)] = event.to;
    }
    if (event.type === "pa") {
      // Even a third out on the bases must leave the next hitter due to lead off the next inning.
      assert.equal(event.batter, battingOrders[event.side][nextSlot[event.side]++ % 9]);
    }
    if (event.outcome === "PK") {
      pickoffs++;
      assert.ok(event.detail.every(row => row.key !== "嘗試盜壘"));
      assert.equal(game.box[event.runner].bat.CS,
        game.events.filter(row => row.runner === event.runner && row.outcome === "CS").length);
    }
    if (["SB", "CS"].includes(event.outcome)) {
      const { before, after, runner, outcome } = event;
      const from = before.bases.indexOf(runner);
      assert.ok(from === 0 || from === 1);
      assert.equal(before.bases[from + 1], null);
      if (from === 1) {
        assert.ok(before.outs < 2 && pool.players[runner].baserunning.sbaRate >= 0.14);
        stealsOfThird++;
      }
      const bases = [...before.bases];
      bases[from] = null;
      if (outcome === "SB") bases[from + 1] = runner;
      assert.deepEqual(after.bases, bases);
      assert.equal(after.outs, before.outs + Number(outcome === "CS"));
      if (after.outs === 3) caughtEndingHalf++;
    }
    if (event.position && ["PH", "PR", "DEF", "MOVE"].includes(event.outcome)) positions[event.team][event.position] = event.to;
    if (event.outcome === "MOVE") {
      injuryMoves++;
      assert.ok(game.box[event.to].field[event.position].G && game.box[event.to].field[event.fromPosition].G);
    }
    if (event.fielder) assert.equal(event.fielder.position === "P" ? event.pitcher : positions[1 - event.side][event.fielder.position], event.fielder.id);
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
      const skill = fieldingSkill(pool.players[event.fielder.id], event.fielder.position);
      const dp = event.detail.find(row => row.key === "雙殺");
      if (dp) {
        assert.ok(event.before.bases[0] && event.before.outs < 2);
        near(dp.limit, Math.min(0.75, 0.452 * (1 - 0.25 * pool.players[event.batter].baserunning.speedFactor) + 2.8 * skill.dp));
        advancementChecks.add("GDP");
      }
      if (event.contact.length) {
        const { roll, triple, double } = event.contact.length;
        const bases = roll < triple ? 3 : roll < triple + double ? 2 : 1;
        const chances = event.detail.filter(row => row.key === "跑者多推進一個壘包");
        assert.equal(chances.length, event.advances?.length ?? 0);
        for (const [i, chance] of chances.entries()) {
          const id = event.advances[i].id;
          const from = 1 + event.before.bases.indexOf(id);
          const speed = pool.players[id].baserunning.speedFactor;
          const expected = bases === 2 ? 0.42 + 0.18 * speed : (from === 1 ? 0.28 : 0.58) + 0.16 * speed;
          near(chance.limit, Math.max(0.05, Math.min(0.97, expected - 1.9 * event.contact.arm)));
          advancementChecks.add(bases + "B from " + from);
        }
      }
      const out = Number(event.after.outs > event.before.outs && !event.contact.length);
      const neutralOut = event.contact.neutralOut;
      assert.ok(neutralOut === 0 || neutralOut === 1);
      if (out !== neutralOut) changedOuts++;
      const runValue = event.contact.popup ? 0.71 : ["LF", "CF", "RF"].includes(event.fielder.position) ? 0.93 : 0.79;
      fieldRuns += (out - neutralOut) * runValue + (event.armRuns ?? 0) + (event.dpRuns ?? 0);
    }
  }
  const boxFieldRuns = Object.values(game.box).flatMap(row => Object.entries(row.field))
    .reduce((sum, [, row]) => sum + row.DRS - row.CAT, 0);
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
assert.ok(stealsOfThird > 0 && caughtEndingHalf > 0 && pickoffs > 0);
assert.deepEqual(advancementChecks, new Set(["1B from 1", "1B from 2", "2B from 1", "GDP"]));
assert.ok(save.rosters.flat().every(id => save.totals[id]));
assert.ok(automatic > 0 && forced > 0 && injuries > 0 && changedOuts > 0 && injuryMoves > 0);
for (const record of save.records) assert.equal(record.w + record.l, 162);
const review = seasonReviewData(save);
assert.equal(review.reference, "對手");
assert.equal(review.metrics["R/G"].benchmark, save.records[1].r / 162);
assert.equal(review.metrics.SB.value, save.rosters[0].reduce((n, id) => n + save.totals[id].bat.SB, 0));
assert.equal(review.metrics.SB.benchmark, save.rosters[1].reduce((n, id) => n + save.totals[id].bat.SB, 0));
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
