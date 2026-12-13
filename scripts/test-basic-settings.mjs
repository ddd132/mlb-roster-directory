import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { draftRound, newSave, pickRound, replaySeason } from "../docs/draft/draft.js";
import { withFielding } from "../docs/draft/fielding.js";
import { advanceLeague, createLeague, startLeague } from "../docs/draft/expansion.js";
import { leagueOptions, withHomePark } from "../docs/draft/league-schedule.js";
import { withRatings } from "../docs/draft/rating.js";
import { makePool } from "../docs/draft/model.js";
import { applySettings } from "../docs/draft/basic-settings.js";
import { exportSeason } from "../docs/draft/season-export.js";

const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const compressed = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
const archive = compressed("draft-forecast");
archive.minor = compressed("draft-expansion");
const snapshot = JSON.parse(read("rosters.json"));
const fieldingArchive = compressed("draft-fielding");
const pool = withFielding(withRatings(makePool(snapshot, compressed("draft-stats"), archive.minor), archive), fieldingArchive, archive);

const original = { ...newSave(pool, "測試隊", "basic", 2026), expansion: leagueOptions({ homePF: 119 }) };
assert.deepEqual(withHomePark(original).expansion.homePark, { name: "測試隊主場", runs: 119, hr: 119, hits: 112.35 });
assert.equal(Object.keys(pool.parks).length, 30);
const values = { name: "球隊", parkName: "測試球場", division: "NL West", schedule: "division", pace: "one", strategy: "rest" };
const factors = { runs: 103, hr: 115, hits: 99 };
let save = applySettings(original, values, factors);
while (save.phase === "draft") {
  const round = draftRound(save, pool);
  save = pickRound(save, pool, round.number, round.recommendations.slice(0, round.limits.max).map(row => row.id));
}
assert.equal(save.configs[0].strategy, "rest");
const plan = createLeague(save, pool);
const park = { name: values.parkName, ...factors };
assert.deepEqual(plan.teams[0].park, park);
assert.equal(plan.playerSchedule.filter(row => row.home === 0 && row.park === plan.teams[0].park).length, 81);
save = startLeague(save, plan);
do {
  const result = advanceLeague(save, plan);
  save = result.save;
  if (plan.playerSchedule[save.played.length - 1].home === 0) {
    assert.deepEqual(result.game.park, park);
    break;
  }
} while (save.played.length < 162);
const changed = applySettings(save, { ...values, name: "新隊名", parkName: "", strategy: "leverage", pace: "series",
  division: "AL East", schedule: "balanced" }, { runs: 100, hr: 100, hits: 100 });
assert.deepEqual(changed.expansion, { ...save.expansion, pace: "series", homePark: { ...park, name: "新隊名主場" } });
assert.equal(changed.configs[0].strategy, "leverage");
assert.equal(changed.expansion.homePF, 103);
assert.equal(replaySeason(changed, pool).expansion.homePF, 100);
const { blob } = await exportSeason(save, plan.pool, plan, { readGame: async () => null, readAnalysis: async () => null });
const contents = await blob.text();
assert.ok(contents.includes("主場 · 測試球場 · 得分 PF 103 · 全壘打 PF 115 · 安打 PF 99"));
assert.ok(contents.includes('"homePark":' + JSON.stringify(park)));
console.log("PASS: legacy PF, draft strategy, 81 home dates, game park, lock, replay and export");
