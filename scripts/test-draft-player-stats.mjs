import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { arenaCardView } from "../docs/draft/arena-view.js";
import { availableList, draftHistory, roundReceipt } from "../docs/draft/draft-view.js";
import { draftPlayerHistory, draftStatYears, draftYearStats } from "../docs/draft/draft-player-view.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";
import { comparison } from "../docs/draft/view.js";

const read = path => readFileSync(new URL("../docs/data/" + path, import.meta.url));
const packed = name => JSON.parse(gunzipSync(read("draft-" + name + ".json.gz")));
const archive = packed("stats");
const forecast = { ...packed("forecast"), minor: packed("expansion"), fielding: packed("fielding") };
const history = packed("player-stats");
const pool = withRatings(makePool(JSON.parse(read("rosters.json")), archive, forecast.minor), forecast);
const ohtani = pool.players[660271];
const judge = pool.players[592450];
const bernardino = pool.players[657514];
const field = (markup, key, value) => {
  assert.ok(markup.includes(">" + key + "</dt><dd>" + value + "</dd>"), key + " " + value);
};

assert.deepEqual(draftStatYears(archive, forecast), [2026, 2025, 2024]);
for (const [year, weight] of [[2024, "20%"], [2025, "30%"], [2026, "50%"]]) {
  const body = draftYearStats(judge, year, archive, forecast, history);
  const line = history.years[year].hitting[judge.id];
  assert.match(body, new RegExp('id="draft-year-heading">' + year + ' 年 MLB 例行賽'));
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

const current = draftPlayerHistory(ohtani, 2026, archive, forecast, history);
assert.equal((current.match(/data-action="draft-history-year"/g) ?? []).length, 3);
assert.match(current, /data-year="2026" aria-pressed="true"/);
assert.match(current, /MLB 打擊成績/);
assert.match(current, /MLB 投球成績/);
assert.match(current, /<dt>Stuff\+<\/dt><dd><span class="draft-advanced-value">\d/);
assert.match(current, /<dt title="中繼成功">HLD<\/dt><dd>0<\/dd>/);
const past = draftYearStats(ohtani, 2024, archive, forecast, history);
assert.match(past, /沒有 MLB 投球紀錄/);
field(past, "實際比重", "0.0%");
assert.doesNotMatch(past, /<dt>Stuff\+<\/dt>/);
const fallback = draftYearStats(judge, 2024, archive, forecast, null);
field(fallback, "HR", 58);
field(fallback, "fWAR", "—");

const pitcher = draftPlayerHistory(bernardino, 2024, archive, forecast, history);
assert.match(pitcher, /class="draft-position-badge">P · 投手/);
assert.doesNotMatch(pitcher.split('<div id="draft-season-stats"')[0], /能力|本輪選秀/);
assert.deepEqual([...pitcher.matchAll(/<dd class="draft-kpi-caption">([^<]+)/g)].map(match => match[1]),
  ["防禦率", "被上壘率", "局數", "勝利貢獻"]);
for (const [key, value] of [["ERA", "4.06"], ["WHIP", "1.41"], ["IP", "51.0"], ["fWAR", "0.2"], ["W-L", "4-3"], ["R/ER", "25/23"]]) {
  field(pitcher, key, value);
}
assert.match(pitcher, /<dt>當年換算 FIP<\/dt><dd>4\.10<\/dd>/);
assert.match(pitcher, /<dt>FIP−<\/dt><dd><span class="draft-advanced-value">101\.6<\/span>[\s\S]*?<dd class="draft-advanced-original">FIP 4\.15<\/dd>/);
assert.match(pitcher, /<dt>快速球<\/dt><dd><span class="draft-advanced-value">91\.4 mph<\/span>/);
assert.match(pitcher, /<b>\.308<\/b> 被 wOBA/);
assert.match(pitcher, /三季加權與數據分析[\s\S]*?draft-detail-chevron/);
assert.match(pitcher, /左右對戰樣本/);
assert.match(pitcher, /預測表現/);
const aiPick = { id: bernardino.id, role: "RP", score: 65.22 };
const game = { name: "測試隊", aiName: "電腦隊", rosters: [[judge.id], [bernardino.id]],
  rounds: [{ number: 1, team: pool.teams[0].id, player: [judge.id], ai: [aiPick],
    gm: { candidates: [aiPick], revisedSecond: aiPick } }] };
for (const markup of [pitcher, current, comparison(ohtani, bernardino), draftHistory(game, pool), roundReceipt(game, pool)]) {
  assert.doesNotMatch(markup, /選秀分|本輪評分|能力分|加扣|計分項目|守位評級|GM 評分卡|65\.2/);
}
assert.match(comparison(ohtani, bernardino), /預測 FIP/);
assert.match(draftHistory(game, pool), /Brennan Bernardino/);

const exempt = { id: 9000000, name: "未出賽球員", position: "CF" };
const listed = availableList({ candidates: [judge, ohtani], limits: { max: 2 }, owned: new Map([[judge.id, 0]]),
  team: { exemptPlayers: [exempt] } }, { selected: new Set(), position: "", search: "" });
assert.equal((listed.match(/data-action="draft-stats"/g) ?? []).length, 3);
assert.match(listed, /40 人名額外/);
assert.match(draftYearStats(exempt, 2024, archive, forecast, history), /沒有 MLB 打擊紀錄/);

const ids = [...new Set([judge.id, ...pool.teams.flatMap(team => team.players)])].slice(0, 39).concat(bernardino.id);
const roster = { id: "saved-team", name: "已完成選秀", ids };
const playerStatsIds = markup => [...markup.matchAll(/data-action="draft-stats" data-player="(\d+)"/g)]
  .map(([, id]) => Number(id));
assert.deepEqual(playerStatsIds(arenaCardView(roster, pool)), ids);
const splitRoster = arenaCardView({ ...roster, opening: ids.slice(0, 26) }, pool);
const [opening, reserves] = splitRoster.split('>深度名單</h3>');
assert.deepEqual(playerStatsIds(opening), ids.slice(0, 26));
assert.deepEqual(playerStatsIds(reserves), ids.slice(26));
console.log("Verified separate draft seasons, MLB leaderboard stats, fielding, split ratings, and no-data states.");
