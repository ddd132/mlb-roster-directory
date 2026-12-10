import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { arenaPlayerId, arenaResult, arenaSave, arenaStandings, exportRosterCard, importRosterCard,
  parseRosterCards, rosterCard, rosterHistory, rosterReplaySource } from "../docs/draft/arena.js";
import { arenaHome, rosterDownloadButton } from "../docs/draft/arena-view.js";
import { draftRound, newSave, pickRound, replaySeason } from "../docs/draft/draft.js";
import { advanceLeague, createLeague, startLeague } from "../docs/draft/expansion.js";
import { withFielding } from "../docs/draft/fielding.js";
import { runLeagueForecast } from "../docs/draft/league-forecast.js";
import { beginPlayoffs } from "../docs/draft/league-playoffs.js";
import { clubInPlayoffs } from "../docs/draft/league-progress.js";
import { ARENA_RIVAL, EXPANSION_TEAM, leagueOptions } from "../docs/draft/league-schedule.js";
import { leaguePlayerRanks } from "../docs/draft/league-stats.js";
import { makePool } from "../docs/draft/model.js";
import { canStart } from "../docs/draft/pitching-roles.js";
import { withRatings } from "../docs/draft/rating.js";

const data = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const packed = name => JSON.parse(gunzipSync(data("draft-" + name + ".json.gz")));
const models = { ...packed("forecast"), minor: packed("expansion") };
const pool = withFielding(withRatings(makePool(JSON.parse(data("rosters.json")), packed("stats"), models.minor), models),
  packed("fielding"), models);
pool.key = "arena-test";
const options = leagueOptions({ ownership: "parallel" });

function draft(name) {
  let save = { ...newSave(pool, name, "ARENA-TEST", 2026), expansion: options };
  while (save.phase === "draft") {
    const round = draftRound(save, pool);
    save = pickRound(save, pool, round.number, round.recommendations.slice(0, round.limits.max).map(player => player.id));
  }
  return save;
}

const priorSave = draft("舊存檔");
const oldCard = rosterCard(priorSave);
const restored = importRosterCard(exportRosterCard(oldCard), pool);
assert.deepEqual(restored.ids, oldCard.ids);
assert.deepEqual(restored.config.lineup, oldCard.config.lineup);
assert.equal(restored.id, oldCard.id);
assert.match(rosterDownloadButton(oldCard.id), /data-action="download-roster-card"/);
assert.deepEqual(parseRosterCards(exportRosterCard(oldCard)).map(card => importRosterCard(card, pool)), [restored]);
assert.match(arenaHome([oldCard], false, [], true), /type="file" name="cardFile" accept="\.json,application\/json"/);
assert.throws(() => parseRosterCards("不是陣容卡"), /完整陣容卡/);
const otherCard = { ...oldCard, id: "test-other-card", name: "另一隊" };
const bundle = { format: 1, type: "mlb-roster-cards", cards: [oldCard, otherCard].map(card => JSON.parse(exportRosterCard(card))) };
assert.deepEqual(parseRosterCards(JSON.stringify(bundle)).map(card => importRosterCard(card, pool)),
  [restored, importRosterCard(exportRosterCard(otherCard), pool)]);
assert.throws(() => parseRosterCards(JSON.stringify({ ...bundle, cards: [bundle.cards[0], bundle.cards[0]] })), /重複/);
const reliever = oldCard.ids.find(id => pool.players[id].roles.includes("pitching") && !canStart(pool.players[id]));
assert.ok(reliever);
const oldRotation = { ...oldCard, config: { ...oldCard.config, rotation: [reliever, ...oldCard.config.rotation.slice(1)] } };
const adjusted = importRosterCard(exportRosterCard(oldRotation), pool, { refreshLineup: true });
assert.ok(adjusted.lineupAdjusted);
assert.deepEqual(adjusted.ids, oldCard.ids);
assert.ok(adjusted.config.rotation.every(id => id == null || canStart(pool.players[id])));
assert.throws(() => importRosterCard(exportRosterCard({ ...oldCard, ids: Array(40).fill(oldCard.ids[0]) }), pool));
const replay = replaySeason(priorSave, pool);
assert.equal(replay.cardId, priorSave.id);
const legacyReplay = { ...replay, cardId: undefined };
const legacyReplay2 = { ...replaySeason(legacyReplay, pool), cardId: undefined };
const unfinished = newSave(pool, "選秀中", "EMPTY", 2026);
const sameName = { ...priorSave, id: crypto.randomUUID() };
const legacy = rosterHistory([legacyReplay2, legacyReplay, priorSave, sameName, unfinished], [oldCard, rosterCard(legacyReplay)]);
assert.equal(legacy.groups.length, 2);
assert.deepEqual(legacy.drafts, [unfinished]);
assert.equal(legacy.idFor(legacyReplay2.id), priorSave.id);
assert.deepEqual(new Set(legacy.groups.find(group => group.card.id === priorSave.id).records.map(row => row.save.id)),
  new Set([priorSave.id, legacyReplay.id, legacyReplay2.id]));
const alias = { id: legacyReplay.id, rosterId: priorSave.id };
assert.equal(rosterHistory([legacyReplay2], [oldCard, alias]).groups[0].card.id, priorSave.id);
assert.equal(rosterHistory([legacyReplay], []).groups[0].card.id, priorSave.id);

const fresh = newSave(pool, "新挑戰者", "ARENA-TEST", 2026);
assert.equal(arenaSave(fresh, oldCard).phase, "draft");
assert.throws(() => arenaSave(fresh, oldCard, restored), /兩支不同的陣容/);
let save = arenaSave(draft("新挑戰者"), oldCard);
const plan = createLeague(save, pool);
assert.equal(Object.keys(plan.teams).length, 32);
assert.equal(plan.days.length, 162);
for (const { games } of plan.days) {
  assert.equal(games.length, 16);
  assert.equal(new Set(games.flatMap(game => [game.home, game.away])).size, 32);
}
for (const club of Object.values(plan.teams)) {
  assert.equal(plan.days.flatMap(day => day.games).filter(game => game.home === club.id).length, 81);
  assert.equal(plan.days.flatMap(day => day.games).filter(game => game.away === club.id).length, 81);
}
const homeMeetings = plan.playerSchedule.filter(game => game.opponent === ARENA_RIVAL);
assert.equal(homeMeetings.length, 12);
assert.equal(homeMeetings.filter(game => game.home === 0).length, 6);
const twice = (slate, rivalId) => {
  const clubs = new Map();
  for (const game of slate.filter(row => row.opponent !== rivalId)) clubs.set(game.opponent, (clubs.get(game.opponent) ?? 0) + 1);
  assert.equal([...clubs.values()].filter(count => count === 3).length, 10);
  assert.ok([...clubs.values()].every(count => count === 3 || count === 6));
  return [...clubs.keys()].filter(id => clubs.get(id) === 6).sort();
};
assert.equal(twice(plan.playerSchedule, ARENA_RIVAL).length, 20);
assert.deepEqual(twice(plan.playerSchedule, ARENA_RIVAL), twice(plan.rivalSchedule, EXPANSION_TEAM));

const ace = plan.teams[EXPANSION_TEAM].starting[0];
const twin = arenaPlayerId(ace);
assert.equal(plan.pool.players[twin].originalId, ace);
assert.equal(plan.pool.players[twin].name, plan.pool.players[ace].name);
assert.equal(plan.teams[ARENA_RIVAL].starting[0], twin);
const forecast = runLeagueForecast(save, plan, { count: 5 });
assert.equal(forecast.table.length, 32);

save = startLeague(save, plan);
save.league.records[ARENA_RIVAL].usage[twin] = { until: plan.days[0].day + 3 };
const first = advanceLeague(save, plan);
assert.equal(first.game.teams[0].pitching[0].id, ace);
assert.ok(first.rivalGame.teams[0].pitching.every(pitcher => pitcher.id !== twin));
assert.equal(first.save.league.records[EXPANSION_TEAM].usage[ace].until, undefined);
save = first.save;

let reports = 2, seriesPlayed = 0;
while (save.phase === "season") {
  const next = advanceLeague(save, plan);
  save = next.save;
  reports += Number(Boolean(next.game)) + Number(Boolean(next.rivalGame));
  if (next.game.league.ids.includes(ARENA_RIVAL)) {
    seriesPlayed++;
    assert.equal(next.rivalGame, null);
    assert.equal(save.league.rival.played.at(-1).reportKey, next.game.number);
  }
}
assert.equal(reports, 312);
assert.equal(seriesPlayed, 12);
assert.equal(save.played.length, 162);
assert.equal(save.league.rival.played.length, 162);
assert.equal(Object.values(save.league.records).reduce((n, club) => n + club.regular.w, 0), 2592);
assert.equal(Object.values(save.league.records).reduce((n, club) => n + club.regular.l, 0), 2592);
assert.equal(new Set(leaguePlayerRanks(save.league, plan, "field", "DRS").map(row => row.team.id)).size, 32);

const rivalOnly = structuredClone(save);
rivalOnly.league.post = beginPlayoffs([[ARENA_RIVAL, ...pool.teams.slice(0, 11).map(team => team.id)]], plan.days.at(-1).day + 4);
rivalOnly.league.qualified = false;
assert.ok(clubInPlayoffs(rivalOnly.league));
const next = advanceLeague(rivalOnly, plan);
assert.equal(next.game, null);
assert.equal(next.rivalGame.league.ids[0], ARENA_RIVAL);
assert.equal(next.save.league.rival.postGames[0].reportKey, "r163");

while (save.phase !== "complete") save = advanceLeague(save, plan).save;
const result = arenaResult(save);
const ladder = arenaStandings([result]);
assert.equal(ladder.length, 2);
assert.equal(result.headToHead.length, 12);
assert.equal(result.champion, save.league.post.champion);
assert.ok(Math.abs(ladder.reduce((n, row) => n + row.rating, 0) - (result.champion <= ARENA_RIVAL ? 3020 : 3000)) < 1e-8);
const challengerCard = rosterCard(save);
let rematch = arenaSave(fresh, challengerCard, oldCard);
assert.equal(rematch.phase, "lineup");
assert.equal(rematch.cardId, oldCard.id);
assert.equal(rematch.name, oldCard.name);
assert.deepEqual(rematch.rounds, []);
assert.deepEqual(rematch.rosters[0], oldCard.ids);
assert.deepEqual(rematch.configs[0], oldCard.config);
assert.notEqual(rematch.configs[0], oldCard.config);
const publicMatch = { ...rematch, arena: { rival: { ...challengerCard, id: "public-rival", published: true } } };
const publicHistory = rosterHistory([publicMatch], [oldCard]);
assert.deepEqual(publicHistory.groups.map(group => group.card.id), [oldCard.id]);
assert.equal(publicHistory.groups[0].records[0].save.arena.rival.id, "public-rival");
assert.equal(replaySeason(rematch, pool).cardId, oldCard.id);
const arenaRerun = replaySeason(save, pool);
const savedMatches = rosterHistory([priorSave, save, rematch, arenaRerun], [oldCard, challengerCard]);
assert.equal(savedMatches.groups.length, 2);
for (const group of savedMatches.groups) {
  assert.equal(group.records.find(record => record.save.id === save.id).save, save);
  assert.ok(group.records.some(record => record.save.id === rematch.id));
  assert.ok(group.records.some(record => record.save.id === arenaRerun.id));
}
const host = savedMatches.groups.find(group => group.card.id === challengerCard.id);
const visitor = savedMatches.groups.find(group => group.card.id === oldCard.id);
assert.equal(host.records.find(record => record.save.id === save.id).side, EXPANSION_TEAM);
assert.equal(visitor.records.find(record => record.save.id === save.id).side, ARENA_RIVAL);
assert.equal(rosterReplaySource(host), save);
assert.equal(rosterReplaySource(visitor), undefined);
const olderFixture = { ...save, arena: { rival: rosterCard(legacyReplay) } };
const olderHistory = rosterHistory([olderFixture, legacyReplay, priorSave], [oldCard, challengerCard], [arenaResult(olderFixture)]);
assert.deepEqual(olderHistory.results[0].cards, [challengerCard.id, priorSave.id]);
assert.ok(olderHistory.groups.find(group => group.card.id === oldCard.id).records.some(record => record.save === olderFixture));
const displayName = "重新命名的球隊";
const renamedHistory = rosterHistory([olderFixture, legacyReplay, priorSave, sameName],
  [oldCard, challengerCard, { id: [oldCard.id, "name"], name: displayName }], [arenaResult(olderFixture)]);
const renamed = renamedHistory.groups.find(group => group.card.id === oldCard.id);
assert.equal(renamed.card.name, displayName);
assert.equal(renamedHistory.groups.find(group => group.card.id === sameName.id).card.name, sameName.name);
assert.deepEqual(renamed.card.ids, oldCard.ids);
assert.equal(renamed.records.find(row => row.save.id === legacyReplay.id).save.name, displayName);
assert.equal(renamed.records.find(row => row.save.id === olderFixture.id).save.arena.rival.name, displayName);
assert.deepEqual(renamedHistory.results[0], { ...olderHistory.results[0], names: [challengerCard.name, displayName] });
assert.equal(JSON.parse(exportRosterCard(renamed.card)).name, displayName);
const rematchPlan = createLeague(rematch, pool);
rematch = startLeague(rematch, rematchPlan);
while (rematch.phase !== "complete") rematch = advanceLeague(rematch, rematchPlan).save;
assert.equal(rematch.played.length, 162);
assert.equal(rematch.league.rival.played.length, 162);
const rematchResult = arenaResult(rematch);
assert.deepEqual(rematchResult.cards, [...result.cards].reverse());
const rematchLadder = arenaStandings([result, rematchResult]);
assert.equal(rematchLadder.length, 2);
assert.ok(rematchLadder.every(row => row.seasons === 2 && row.wins + row.losses === 24));
assert.equal(rematchLadder.reduce((n, row) => n + row.titles, 0),
  [result, rematchResult].filter(row => row.champion <= ARENA_RIVAL).length);
console.log("Arena verified: new draft and saved-roster starts, independent players, 162 games per club, playoffs, and cumulative Elo after swapping seats.");
