import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { arenaPlayerId, arenaResult, arenaSave, arenaStandings, availableRosters, exportRosterCard, importRosterCard,
  isDraftedRoster, rosterCard } from "../docs/draft/arena.js";
import { draftRound, newSave, pickRound, replaySeason } from "../docs/draft/draft.js";
import { advanceLeague, createLeague, startLeague } from "../docs/draft/expansion.js";
import { withFielding } from "../docs/draft/fielding.js";
import { runLeagueForecast } from "../docs/draft/league-forecast.js";
import { beginPlayoffs } from "../docs/draft/league-playoffs.js";
import { clubInPlayoffs } from "../docs/draft/league-progress.js";
import { ARENA_RIVAL, EXPANSION_TEAM, leagueOptions } from "../docs/draft/league-schedule.js";
import { leaguePlayerRanks } from "../docs/draft/league-stats.js";
import { makePool } from "../docs/draft/model.js";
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
assert.throws(() => importRosterCard(exportRosterCard({ ...oldCard, ids: Array(40).fill(oldCard.ids[0]) }), pool));
assert.equal(availableRosters([priorSave], [oldCard]).length, 1);
const replay = replaySeason(priorSave, pool);
assert.deepEqual(availableRosters([replay], []).map(card => [card.id, card.ids]), [[replay.id, oldCard.ids]]);
assert.deepEqual(availableRosters([newSave(pool, "選秀中", "EMPTY", 2026)], []), []);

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
assert.equal(availableRosters([priorSave, save], [oldCard]).length, 2);

const challengerCard = rosterCard(save);
let rematch = arenaSave(fresh, challengerCard, oldCard);
assert.equal(rematch.phase, "lineup");
assert.equal(rematch.cardId, oldCard.id);
assert.equal(rematch.name, oldCard.name);
assert.deepEqual(rematch.rounds, []);
assert.deepEqual(rematch.rosters[0], oldCard.ids);
assert.deepEqual(rematch.configs[0], oldCard.config);
assert.notEqual(rematch.configs[0], oldCard.config);
assert.equal(isDraftedRoster(rematch), false);
assert.equal(replaySeason(rematch, pool).cardId, oldCard.id);
assert.equal(availableRosters([priorSave, save, rematch], [oldCard, challengerCard]).length, 2);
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
