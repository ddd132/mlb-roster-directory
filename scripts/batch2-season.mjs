import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { draftRound, newSave, pickRound } from "../docs/draft/draft.js";
import { withFielding } from "../docs/draft/fielding.js";
import { leagueOptions } from "../docs/draft/league-schedule.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";

// Observe all games before the league reduces AI games to totals.
const starts = [], injuries = [];
globalThis.observeB2 = game => {
  if (game.postseason) return;
  for (const team of game.teams) starts.push(team.pitching[0]);
  for (const injury of game.injuries) if (injury.il) injuries.push(injury.days);
};
registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (url.endsWith("/draft/game.js")) result.source = result.source.toString().replace(
    "const scored = boxScore(game);", "globalThis.observeB2(game); const scored = boxScore(game);");
  return result;
}});
const { createLeague, startLeague, advanceLeague } = await import("../docs/draft/expansion.js");
const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const compressed = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
const archive = compressed("draft-forecast");
archive.minor = compressed("draft-expansion");
const snapshot = JSON.parse(read("rosters.json"));
const fieldingArchive = compressed("draft-fielding");
const pool = withFielding(withRatings(makePool(snapshot, compressed("draft-stats"), archive.minor), archive), fieldingArchive, archive);
const seed = process.argv[2];
let save = { ...newSave(pool, "B2", seed, 2026), expansion: leagueOptions() };
while (save.phase === "draft") {
  const round = draftRound(save, pool);
  save = pickRound(save, pool, round.number, round.recommendations.slice(0, round.limits.max).map(p => p.id));
}
const plan = createLeague(save, pool);
save = startLeague(save, plan);
while (save.phase !== "complete") {
  const next = advanceLeague(save, plan);
  save = next.save;
  if (!next.game) break;
}
assert.equal(starts.length, 5022);
assert.equal(save.phase, "complete");
assert.ok(injuries.length);
const records = Object.entries(save.league.records);
assert.equal(records.length, 31);
const arms = records.flatMap(([club, r]) => Object.values(r.awardPitch).map(p => ({...p, club})));
const bats = records.flatMap(([, r]) => Object.values(r.bat));
const sum = rows => key => rows.reduce((s, r) => s + r[key], 0);
const b = sum(bats), p = sum(arms), s = sum(starts);
const regular = arms.filter(a => a.GS >= 20 && +a.club !== 0);
const pure = arms.filter(a => !a.GS && a.G).sort((a,b) => b.G-a.G);
const rp = sum(pure);
const rate = (list, test) => 100 * list.filter(test).length/list.length;
assert.equal(p("GS"), starts.length);
console.log(JSON.stringify({seed, pbf:p("P")/p("BF"), ip:s("outs")/15066, pitches:s("pitches")/5022,
  deep:rate(starts,a=>a.outs>=21), early:rate(starts,a=>a.outs<=12), rp:rp("O")/3/rp("G"),
  sv:Math.max(...arms.map(a=>a.SV)), teamSV:p("SV")/31, hld:p("HLD")/31, bs:p("BS")/31,
  ai:(sum(regular)("G")-sum(regular)("GS"))/regular.length, max:pure[0].G, topIP:pure[0].O/3,
  g65:pure.filter(a=>a.G>=65).length, il:injuries.length/31, med:rate(injuries,d=>d>=20&&d<60),
  runs:b("R")/5022, ops:(b("H")+b("BB")+b("HBP"))/(b("AB")+b("BB")+b("HBP")+b("SF"))
    +(b("H")+b("2B")+2*b("3B")+3*b("HR"))/b("AB"),
  k:100*b("SO")/b("PA"), bb:100*b("BB")/b("PA"), hr:b("HR")/31, sb:b("SB")/31, success:100*b("SB")/(b("SB")+b("CS"))}));
