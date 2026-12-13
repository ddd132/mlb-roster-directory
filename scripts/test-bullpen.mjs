import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { recentLoad } from "../docs/draft/lineup.js";
import { draftRound, leagueLineup, newSave, pickRound, pitchingValue } from "../docs/draft/draft.js";
import { advanceLeague, createLeague, startLeague } from "../docs/draft/expansion.js";
import { withFielding } from "../docs/draft/fielding.js";
import { leagueOptions } from "../docs/draft/league-schedule.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";
import { canStart } from "../docs/draft/pitching-roles.js";
const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const packed = name => JSON.parse(gunzipSync(read("draft-" + name + ".json.gz")));
const models = { ...packed("forecast"), minor: packed("expansion") };
const pool = withFielding(withRatings(makePool(JSON.parse(read("rosters.json")), packed("stats"), models.minor), models),
  packed("fielding"), models);
let base = { ...newSave(pool, "接力測試", "B4-1", 2026), expansion: leagueOptions({ ownership: "parallel" }) };
while (base.phase === "draft") {
  const round = draftRound(base, pool);
  base = pickRound(base, pool, round.number, round.recommendations.slice(0, round.limits.max).map(p => p.id));
}
const arm = p => p.roles.includes("pitching");
const pure = p => arm(p) && !canStart(p) && p.roles.length === 1;
const players = base.rosters[0].map(id => pool.players[id]);
// Keep six starter-capable pitchers; fill the remaining pitching slots with pure relievers.
const depth = Object.values(pool.players).filter(p => pure(p) && !players.includes(p) && pool.teams.some(t => t.players.includes(p.id)))
  .sort((a,b) => pitchingValue(b) - pitchingValue(a));
const extra = players.filter(p => canStart(p) && p.roles.length === 1).sort((a,b) => pitchingValue(b) - pitchingValue(a)).slice(6);
const roster = players.map(p => extra.includes(p) ? depth.shift() : p);
base.rosters[0] = roster.map(p => p.id);
base.configs = [leagueLineup(roster)];
function season(strategy) {
  let save = structuredClone(base);
  save.configs[0].strategy = strategy;
  const plan = createLeague(save, pool);
  for (const club of Object.values(plan.teams)) {
    if (club.id !== 0) assert.notEqual(club.gameConfig.strategy, "bullpen");
  }
  save = startLeague(save, plan);
  const reserve = roster.filter(p => pure(p) && !plan.teams[0].opening.includes(p.id));
  const hash = createHash("sha256");
  let activeMax = 0, swaps = 0, short = 0, outings = 0, reliefOuts = 0, starterOuts = 0;
  for (let i = 0; i < 162; i++) {
    const prev = structuredClone(save.league.records[0].usage);
    const result = advanceLeague(save, plan);
    save = result.save;
    const { game } = result;
    const team = game.teams[0];
    hash.update(JSON.stringify([game.score, game.teams.map(t => t.pitching), game.box]));
    const active = save.league.records[0].active;
    activeMax = Math.max(activeMax, active.filter(id => arm(plan.pool.players[id])).length);
    assert.ok(active.length <= 26);
    const optioned = team.appearances.filter(row => row.reason === "牛棚輪調休養");
    assert.ok(optioned.length <= 2);
    for (const row of optioned) {
      assert.ok(pure(plan.pool.players[row.id]));
      assert.notEqual(row.id, plan.teams[0].config.closer);
      assert.ok(!active.includes(row.id));
    }
    for (const row of team.appearances.filter(row => row.reason === "牛棚輪調升上一軍")) {
      assert.ok(pure(plan.pool.players[row.id]));
      assert.ok((prev[row.id]?.until ?? -1) <= game.day);
      assert.equal(recentLoad(prev[row.id], game.day), 0);
    }
    swaps += optioned.length;
    for (const side of [0, 1]) {
      const bat = key => game.teams[side].hitters.reduce((sum,id) => sum + game.box[id].bat[key], 0);
      const pitch = key => game.teams[1-side].pitching.reduce((sum,p) => sum + game.box[p.id].pitch[key], 0);
      for (const key of ["R", "H", "HR", "BB", "SO", "HBP"]) assert.equal(bat(key), pitch(key));
      assert.equal(bat("R"), game.score[side]);
      assert.equal(pitch("BF"), bat("PA"));
      assert.equal(pitch("O"), game.events.filter(e => e.side === side).reduce((n,e) => n + e.after.outs - e.before.outs, 0));
    }
    starterOuts += game.box[team.pitching[0].id].pitch.O;
    for (const { id } of team.pitching.slice(1)) {
      const outs = game.box[id].pitch.O;
      outings++;
      reliefOuts += outs;
      if (outs <= 4) short++;
    }
  }
  const rec = save.league.records[0];
  assert.equal(rec.startingOuts, starterOuts);
  assert.equal(rec.bullpenOuts, reliefOuts);
  assert.equal(Object.values(rec.pitching).reduce((n,p) => n+p.O,0), starterOuts+reliefOuts);
  assert.ok(activeMax <= 13);
  const summary = { strategy, starterIP: starterOuts / 486, share: reliefOuts / (starterOuts + reliefOuts),
    starterOuts, reliefOuts, activeMax, swaps, short, outings,
    maxGames: Math.max(...Object.values(rec.usage).map(row => row.reliefGames ?? 0)),
    reserve: reserve.map(p => [p.name,rec.usage[p.id]?.reliefGames ?? 0]), digest: hash.digest("hex") };
  console.log(JSON.stringify(summary));
  return summary;
}
const rest = season("rest");
const leverage = season("leverage");
const bullpen = season("bullpen");
// Optionally compare full-season score, pitcher and box digests with a pre-change run.
if (process.argv[2]) {
  const baseline = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
  for (const row of [rest, leverage]) {
    assert.equal(row.digest, baseline.find(b => b.strategy === row.strategy).digest);
    console.log("PASS unchanged", row.strategy, row.digest);
  }
}
assert.ok(rest.swaps === 0 && leverage.swaps === 0);
assert.ok(bullpen.starterIP >= 3.8 && bullpen.starterIP <= 4.3);
assert.ok(bullpen.share >= .5 && bullpen.share <= .56 && bullpen.share > rest.share + .1);
assert.ok(bullpen.swaps > 0 && bullpen.maxGames <= 75 && bullpen.short / bullpen.outings > .9);
assert.ok(bullpen.reserve.some(([name, g]) => g > 0 && rest.reserve.some(([n, r]) => n === name && r === 0)));
console.log("PASS 486 games: workload, bullpen shuttle, 26/13 limits, pitching and batting ledgers");
