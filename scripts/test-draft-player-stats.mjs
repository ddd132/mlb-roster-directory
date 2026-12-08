import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { availableList } from "../docs/draft/draft-view.js";
import { draftPlayerHistory, draftStatYears, draftYearStats } from "../docs/draft/draft-player-view.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";

const read = path => readFileSync(new URL("../docs/data/" + path, import.meta.url));
const packed = name => JSON.parse(gunzipSync(read("draft-" + name + ".json.gz")));
const archive = packed("stats");
const forecast = { ...packed("forecast"), minor: packed("expansion"), fielding: packed("fielding") };
const history = packed("player-stats");
const pool = withRatings(makePool(JSON.parse(read("rosters.json")), archive, forecast.minor), forecast);
const ohtani = pool.players[660271];
const judge = pool.players[592450];
const field = (markup, key, value) => {
  assert.ok(markup.includes(">" + key + "</dt><dd>" + value + "</dd>"), key + " " + value);
};

assert.deepEqual(draftStatYears(archive, forecast), [2026, 2025, 2024]);
for (const [year, weight] of [[2024, "20%"], [2025, "30%"], [2026, "50%"]]) {
  const body = draftYearStats(judge, year, archive, forecast, history);
  const line = history.years[year].hitting[judge.id];
  assert.match(body, new RegExp('id="draft-year-heading">' + year + ' 年'));
  assert.equal((body.match(/id="draft-year-heading"/g) ?? []).length, 1);
  field(body, "原始權重", weight);
  field(body, "PA", line.plateAppearances);
  field(body, "GS", line.gamesStarted);
  field(body, "HR", line.homeRuns);
  field(body, "RBI", line.rbi);
  field(body, "fWAR", line.WAR.toFixed(1));
  assert.match(body, /<dt[^>]*>DRS<\/dt><dd>[+−-]?\d/);
  assert.match(body, /<dt[^>]*>OAA<\/dt><dd>[+−-]?\d/);
}

const current = draftPlayerHistory(ohtani, null, 2026, archive, forecast, history);
assert.equal((current.match(/data-action="draft-history-year"/g) ?? []).length, 3);
assert.match(current, /data-year="2026" aria-pressed="true"/);
assert.match(current, /MLB 打擊成績/);
assert.match(current, /MLB 投球成績/);
assert.match(current, /<dt>Stuff\+<\/dt><dd>\d/);
assert.match(current, /<dt title="中繼成功">HLD<\/dt><dd>0<\/dd>/);
const past = draftYearStats(ohtani, 2024, archive, forecast, history);
assert.match(past, /沒有 MLB 投球紀錄/);
field(past, "實際比重", "0.0%");
assert.doesNotMatch(past, /<dt>Stuff\+<\/dt>/);
const fallback = draftYearStats(judge, 2024, archive, forecast, null);
field(fallback, "HR", 58);
field(fallback, "fWAR", "—");

const exempt = { id: 9000000, name: "未出賽球員", position: "CF" };
const listed = availableList({ candidates: [judge, ohtani], limits: { max: 2 }, owned: new Map([[judge.id, 0]]),
  team: { exemptPlayers: [exempt] } }, { selected: new Set(), position: "", search: "" });
assert.equal((listed.match(/data-action="draft-stats"/g) ?? []).length, 3);
assert.match(listed, /40 人名額外/);
assert.match(draftYearStats(exempt, 2024, archive, forecast, history), /沒有 MLB 打擊紀錄/);
console.log("Verified separate draft seasons, MLB leaderboard stats, fielding, split ratings, and no-data states.");
