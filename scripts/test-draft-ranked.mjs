import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { arenaPlayerId, arenaRivalConfig, rosterCard, rosterHistory } from "../docs/draft/arena.js";
import { draftRound, newSave, pickRound, replaySeason } from "../docs/draft/draft.js";
import { withFielding } from "../docs/draft/fielding.js";
import { leagueOptions } from "../docs/draft/league-schedule.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";
import { RANKED_GAMES, runRankedSeasons } from "../docs/draft/ranked.js";
import { rankedPair, rankedView } from "../docs/draft/ranked-view.js";
import { exportRanked } from "../docs/draft/season-export.js";

const read = path => readFileSync(new URL("../docs/data/" + path, import.meta.url));
const packed = name => JSON.parse(gunzipSync(read("draft-" + name + ".json.gz")));
const model = { ...packed("forecast"), minor: packed("expansion") };
const original = makePool(JSON.parse(read("rosters.json")), packed("stats"), model.minor);
const pool = withFielding(withRatings(original, model), packed("fielding"), model);
let save = { ...newSave(pool, "隊伍 A", "RANKED-TEST", 2026), id: "team-a", expansion: leagueOptions({ ownership: "parallel" }) };
while (save.phase === "draft") {
  const round = draftRound(save, pool);
  const picks = round.recommendations.slice(0, round.limits.max).map(player => player.id);
  save = pickRound(save, pool, round.number, picks);
}
const first = rosterCard(save);
const mirror = { ...first, id: "team-b", name: "隊伍 B" };
const newcomer = newSave(pool, "選秀還沒完成", "RANKED-DRAFT", 2026);
const saved = rosterHistory([save, replaySeason(save, pool), newcomer], [first, mirror]);
assert.deepEqual(new Set(saved.groups.map(({ card }) => card.id)), new Set(["team-a", "team-b"]));
assert.deepEqual(saved.drafts, [newcomer]);

const editRates = (profile, adjustments) => {
  const adjust = rates => ({ ...rates, ...Object.fromEntries(Object.entries(adjustments).map(([key, ratio]) => [key, rates[key] * ratio])) });
  return { ...profile, rates: adjust(profile.rates), splits: Object.fromEntries(Object.entries(profile.splits).map(([hand, split]) =>
    [hand, { ...split, rates: adjust(split.rates) }])) };
};
const weaker = first.ids.map(id => {
  const player = pool.players[id];
  return { ...player, id: arenaPlayerId(id), hitting: editRates(player.hitting, { hr: 0.61, hit: 0.88, k: 1.22 }),
    pitching: editRates(player.pitching, { hr: 1.37, hit: 1.07, bb: 1.12 }),
    fielding: Object.fromEntries(Object.entries(player.fielding).map(([pos, skill]) => [pos, { ...skill, range: skill.range - 0.027 }])) };
});
const source = { ...pool, players: { ...pool.players, ...Object.fromEntries(weaker.map(player => [player.id, player])) } };
const weak = { ...first, id: "team-c", name: "弱化測試隊", ids: weaker.map(player => player.id), config: arenaRivalConfig(first.config) };
const entrants = [mirror, weak, first];
const snapshot = structuredClone(entrants);
assert.throws(() => runRankedSeasons([first], source, { count: 1 }), /兩套/);
assert.throws(() => runRankedSeasons([first, first], source, { count: 1 }), /不同/);
const fast = runRankedSeasons(entrants, source, { count: 4 });
assert.deepEqual(runRankedSeasons([...entrants].reverse(), source, { count: 4 }), fast);
assert.deepEqual(entrants, snapshot);
const stealTest = { ...source, players: { ...source.players } };
for (const [card, sbaRate] of [[first, 0], [weak, 0.34]]) {
  for (const id of card.ids) {
    const player = source.players[id];
    stealTest.players[id] = { ...player, baserunning: { ...player.baserunning, sbaRate, sbSuccess: 0.82 } };
  }
}
const running = runRankedSeasons([first, weak], stealTest, { count: 5 });
assert.equal(running.table.find(row => row.id === first.id).SB, 0);
assert.ok(running.table.find(row => row.id === weak.id).SB > 100);
const count = process.argv.includes("--full") ? 2000 : 1000;
const progress = [];
const result = runRankedSeasons(entrants, source, { count, progress: (done, total) => progress.push([done, total]) });
assert.deepEqual(progress.at(-1), [count, count]);
assert.ok(progress.every(([done, total], i) => total === count && (i === 0 || done > progress[i - 1][0])));
for (const row of result.table) {
  const i = row.index;
  assert.equal(result.matchups[i][i], 0);
  const played = result.matchups[i].reduce((total, wins, j) => total + wins + result.matchups[j][i], 0);
  assert.equal(played, count * RANKED_GAMES);
  for (const key of ["points", "OPS", "SB", "ERA", "FIP", "DRS", "RS", "RA"]) assert.ok(Number.isFinite(row[key]), key);
  assert.ok(row.SB > 0 && Math.abs(row.SB * count - Math.round(row.SB * count)) < 1e-6);
  assert.ok(row.ERA > 0 && row.ERA <= row.RA / RANKED_GAMES);
}
assert.ok(Math.abs(result.table.reduce((sum, row) => sum + row.RS - row.RA, 0)) < 1e-8);
const a = result.table.find(row => row.id === first.id), b = result.table.find(row => row.id === mirror.id);
const w = result.table.at(-1);
assert.equal(w.id, weak.id);
assert.ok(a.points > w.points && a.OPS > w.OPS && a.ERA < w.ERA && a.DRS > w.DRS);
assert.ok(a.FIP < w.FIP);
const aBeatsB = result.matchups[a.index][b.index] / (result.matchups[a.index][b.index] + result.matchups[b.index][a.index]);
assert.ok(Math.abs(aBeatsB - 0.5) < 0.02);
const view = { cards: entrants, ready: true, result: { ...result, date: "2026-12-06T09:00:00Z" }, rosterKey: result.rosterKey };
const markup = rankedView(view);
assert.match(markup, /aria-sort="descending"><button[^>]+data-sort="points">排位分<\/button>/);
assert.ok(markup.includes("<td>" + a.SB.toFixed(1) + "</td><td>" + a.ERA.toFixed(2) + "</td>"));
assert.ok(markup.includes("<td>" + a.ERA.toFixed(2) + "</td><td>" + a.FIP.toFixed(2) + "</td>"));
const sortCases = [
  { key: "points", label: "排位分", values: [1700, 1500, 1300], order: [0, 1, 2] },
  { key: "winRate", label: "勝率", values: [0.61, 0.54, 0.47], order: [0, 1, 2] },
  { key: "RS", label: "得分", values: [625, 702, 594], order: [1, 0, 2] },
  { key: "RA", label: "失分", values: [630, 703, 592], order: [2, 0, 1], ascending: true },
  { key: "OPS", label: "OPS", values: [0.7197, 0.7197, 0.7201], order: [2, 0, 1] },
  { key: "SB", label: "盜壘 SB", values: [undefined, 0, 38], order: [2, 1, 0] },
  { key: "ERA", label: "ERA", values: [3.9, 3.05, 4.1], order: [1, 0, 2], ascending: true },
  { key: "FIP", label: "FIP", values: [null, 4.1, 3.9], order: [2, 1, 0], ascending: true },
  { key: "DRS", label: "DRS", values: [-5, 2, -13], order: [1, 0, 2] },
];
const sortingTable = result.table.map((row, index) => ({ ...row,
  ...Object.fromEntries(sortCases.map(({ key, values }) => [key, values[index]])) }));
for (const { key, label, order, ascending } of sortCases) {
  const sorted = rankedView({ ...view, result: { ...view.result, table: sortingTable }, sort: key });
  const direction = ascending ? "ascending" : "descending";
  assert.match(sorted, new RegExp(`aria-sort="${direction}"><button[^>]+data-sort="${key}">${label}</button>`));
  const names = [...sorted.matchAll(/<tr><td>\d+<\/td><td><b>([^<]+)<\/b>/g)].map(match => match[1]);
  assert.deepEqual(names, order.map(index => result.table[index].name), label);
  assert.deepEqual(sortingTable.map(row => row.id), result.table.map(row => row.id));
}
const legacyTable = result.table.map(({ FIP, SB, ...row }) => row);
const legacy = rankedView({ ...view, result: { ...view.result, table: legacyTable } });
assert.ok(legacy.includes("<td>—</td><td>" + a.ERA.toFixed(2) + "</td>"));
assert.ok(legacy.includes("<td>" + a.ERA.toFixed(2) + "</td><td>—</td>"));
assert.match(legacy, /重新模擬即可取得 FIP、盜壘 SB/);
const zip = exportRanked(view.result, new Date(view.result.date));
const contents = new TextDecoder().decode(await zip.blob.arrayBuffer());
assert.match(contents, /"OPS","盜壘 SB","ERA"/);
assert.match(contents, /scope="col">盜壘 SB<\/th>/);
assert.match(rankedPair(result, a.id, b.id), /交手勝率/);
console.log("Ranked schedule, neutral mirrored matchups, 162 games per season, independent results and ranking stats verified.");
console.table(result.table.map(({ name, points, RS, RA, OPS, SB, ERA, FIP, DRS }) => ({ name, points, RS, RA, OPS, SB, ERA, FIP, DRS })));
