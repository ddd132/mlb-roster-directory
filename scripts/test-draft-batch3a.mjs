import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (url.endsWith("/draft/game.js")) result.source += "\nexport { contact, fieldedHit, pitchCall };";
  return result;
}});
const { contact, fieldedHit, pitchCall } = await import("../docs/draft/game.js");
const { chooseReliever, fieldTeam } = await import("../docs/draft/lineup.js");
const { fieldingPlay, withFielding } = await import("../docs/draft/fielding.js");
const { makePool, countAfterCall, seeded } = await import("../docs/draft/model.js");
const { withRatings } = await import("../docs/draft/rating.js");
const { canStart } = await import("../docs/draft/pitching-roles.js");
const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const compressed = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
const archive = compressed("draft-forecast");
archive.minor = compressed("draft-expansion");
const source = makePool(JSON.parse(read("rosters.json")), compressed("draft-stats"), archive.minor);
const pool = withFielding(withRatings(source, archive), compressed("draft-fielding"), archive);
const batter = pool.players[677951];
const arms = Object.values(pool.players).filter(canStart);
const pitcher = arms[0];
function check(name, test) {
  try { test(); console.log("PASS", name); }
  catch (error) { console.error("FAIL", name, error); process.exitCode = 1; }
}
function play(rolls) {
  const runner = { id: batter.id, pitcher: pitcher.id };
  const state = { inning: 3, side: 0, outs: 0, score: [0, 0], bases: [null, null, runner] };
  const context = { pool, state, wind: 0, random: () => rolls.shift() ?? 0.99, schedule: {},
    teams: [{}, { lineup: [{ position: "SS", id: batter.id }] }] };
  const event = { batter: 42, pitcher: pitcher.id, detail: [], scored: [],
    matchup: { baseline: { hr: 0.02, hit: 0.3 }, fatigue: 0, stance: "R" } };
  return { context, event, state };
}
check("#09 grounder scores, holds or cuts down the runner", () => {
  for (const [go, tag, runs, outcome] of [[0, 1, 1, "GO"], [1, 1, 0, "GO"], [0, 0, 0, "FC"]]) {
    const { context, event, state } = play([0.9, 0, 0.5, 0.95, 0.95, 0.95, go, tag]);
    contact(context, event, batter, pitcher, "FF");
    assert.equal(event.outcome, outcome);
    assert.equal(event.scored.length, runs);
    assert.equal(state.outs, 1);
    assert.equal(Boolean(state.bases[2]), Boolean(go));
    if (!tag) assert.equal(state.bases[0].id, 42);
  }
});
check("#10 identical ball and roll, positive / neutral / negative range", () => {
  for (const sign of [1, 0, -1]) {
    const skill = { zone: "SS", range: 0.00400 + sign * 0.01, errorRate: 0.0256 };
    const play = fieldingPlay(0.3, false, skill, 0.35);
    const roll = (play.hit + play.neutralHit) / 2;
    const oaa = Number(roll >= play.hit) - Number(roll >= play.neutralHit);
    assert.equal(oaa, sign);
    assert.equal(Math.sign(oaa * 0.79), sign);
    assert.equal(play.errorRate, play.neutralError);
  }
});
check("#11 arm assist on a hit ends inning without scoring", () => {
  const { context, event, state } = play([0, 0.12]);
  state.outs = 2;
  state.bases = [null, state.bases[2], null];
  event.fielder = { position: "RF" };
  fieldedHit(context, event, { id: 42 }, 1, 0.06);
  assert.equal(state.outs, 3);
  assert.equal(event.armOut, batter.id);
  assert.ok(event.armRuns > 0 && event.advances[0].runs < 0);
  assert.equal(event.scored.length, 0);
});
check("#12 ABS reverses framing and recomputes the full count", () => {
  const catcher = { id: 1, fielding: { C: { framing: 0.008 } } };
  const random = seeded("3A-framing");
  let reversals = 0;
  for (let i = 0; i < 5000; i++) {
    const rolls = [];
    const pitch = abs => pitchCall({ year: 2026, state: { balls: 3, strikes: 2 },
      pool: { players: { 1: catcher } }, random: () => {
        if (!abs) return rolls.shift();
        const value = random(); rolls.push(value); return value;
      } }, { abs, side: 0 }, { abs, side: 1, lineup: [{ position: "C", id: 1 }], pitching: [{ pitches: 0 }] },
    { target: [0.22, 0.08, 0.01, 0.69] }, { pitchMix: { FF: 1 } });
    const p = pitch(2);
    if (!p.review?.overturned) continue;
    assert.equal(p.result, p.trueCall);
    assert.notEqual(p.result, p.called);
    assert.equal(p.framing, undefined);
    assert.equal(p.end, countAfterCall(3, 2, p.trueCall).end);
    assert.deepEqual([p.afterBalls, p.afterStrikes], p.trueCall ? [3, 3] : [4, 2]);
    if (pitch(0).framing?.runs > 0) reversals++;
  }
  assert.ok(reversals > 0);
});
check("A depth starter available, rotation and recent or regular starters protected", () => {
  const rotation = arms.slice(0, 5).map(p => p.id);
  const id = arms[5].id;
  const team = { side: 0, rotation, bench: [id], active: new Set([id]), used: new Set(),
    activePitch: new Set([id]), injured: new Set(), pitching: [{ bf: 12, outs: 9 }] };
  const pick = row => chooseReliever(team, pool, { [id]: row }, { clubs: [{ games: 60 }], day: 70 },
    { inning: 5, lead: -2, outs: 0 }, false)?.id;
  assert.equal(pick({ lastStart: 65, seasonStarts: 2 }), id);
  assert.equal(pick({ lastStart: 65, seasonStarts: 3 }), undefined);
  assert.equal(pick({ lastStart: 65 }), id);
  team.manualPitching = true;
  assert.equal(pick({}), id);
  assert.equal(pick({ lastStart: 66 }), undefined);
  assert.equal(pick({ lastStart: 50, seasonStarts: 5 }), undefined);
  team.rotation = [id];
  assert.equal(pick({}), undefined);
});
check("B AI retains healthy slugger while another starter is injured", () => {
  const players = { ...pool.players };
  function hitter(id, position, bat, range) {
    players[id] = { ...batter, id, position, fieldPositions: [position],
      draftRating: { ...batter.draftRating, hitter: { right: bat, left: bat } },
      fielding: { [position]: { range, errorRate: 0.02, neutralError: 0.02,
        arm: 0, dp: 0, framing: 0, blocking: 0, throwing: 0 } } };
    return { id, position };
  }
  const lineup = ["RF","C","SS","2B","3B","1B","LF","CF","DH"].map((pos,i) =>
    hitter(10+i, pos, i === 0 ? 165 : i === 8 ? 180 : 100, 0));
  hitter(20, "RF", 50, 0.03);
  hitter(21, "C", 80, 0);
  const starter = pitcher.id, rotation = [starter], bench = [20, 21];
  const opening = [...lineup.map(p => p.id), starter, ...bench];
  const t = fieldTeam(opening, { lineup, rotation, bench, manualHands: [] }, { ...pool, players },
    { 11: { until: 10 } }, { day: 2, clubs: [{ opening, games: 1 }] }, 0,
    { starter, expected: starter, rotation }, "R");
  assert.equal(t.lineup.find(p => p.position === "RF").id, 10);
  assert.equal(t.lineup.find(p => p.position === "C").id, 21);
});
