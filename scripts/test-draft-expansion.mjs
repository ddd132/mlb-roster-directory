import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { callupSelector, isLegacyReserve } from "../docs/draft/callups.js";
import { simulateGame } from "../docs/draft/game.js";
import { arenaPlayerId, arenaRivalConfig, exportRosterCard, importRosterCard, rosterCard } from "../docs/draft/arena.js";
import { blankStats } from "../docs/draft/box-score.js";
import { draftRound, eligibleLineup, leagueLineup, newSave, pickRound, replaySeason, validateLineup } from "../docs/draft/draft.js";
import { canField, fieldingPlay, fieldingSkill, fieldingValue, fieldingZone, positionFit, withFielding } from "../docs/draft/fielding.js";
import { playerWar, warEnvironment, warText } from "../docs/draft/war.js";
import { advanceLeague, createLeague, standings, startLeague } from "../docs/draft/expansion.js";
import { gameInjuryChance, leagueInjuryRisk } from "../docs/draft/forecast-talent.js";
import { runLeagueForecast } from "../docs/draft/league-forecast.js";
import { leagueLeaderResults, newLeaderFilters } from "../docs/draft/league-leaders.js";
import { DIVISIONS, leagueOptions, makeLeagueSchedule } from "../docs/draft/league-schedule.js";
import { playoffSeeds, postseasonGames } from "../docs/draft/league-playoffs.js";
import { clubPlayerStats, clubReportStats, leagueBatchComplete, leagueBatchGoal, leagueWeeks } from "../docs/draft/league-progress.js";
import { leaguePlayerRanks, leagueStatKeys, leaderMinimum, prepareLeagueStats } from "../docs/draft/league-stats.js";
import { leagueDashboard, leagueReport } from "../docs/draft/league-view.js";
import { chooseReliever, fieldTeam, injuryReplacement, leagueStarter } from "../docs/draft/lineup.js";
import { makePool } from "../docs/draft/model.js";
import { canStart, pitcherUsageProfile, pitchingRoom, reliefOutLimit, starterWorkload } from "../docs/draft/pitching-roles.js";
import { withRatings } from "../docs/draft/rating.js";
import { seasonReview, seasonReviewData } from "../docs/draft/season-review.js";
import { playerTable, seasonPlayer } from "../docs/draft/season-view.js";

const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const compressed = name => JSON.parse(gunzipSync(read(name + ".json.gz")));
const archive = compressed("draft-forecast");
archive.minor = compressed("draft-expansion");
const snapshot = JSON.parse(read("rosters.json"));
const fieldingArchive = compressed("draft-fielding");
const pool = withFielding(withRatings(makePool(snapshot, compressed("draft-stats"), archive.minor), archive), fieldingArchive, archive);
const neutralFielder = { range: 0, neutralError: 0.02 };
const neutralPlays = Array.from({ length: 1000 }, (_, i) => fieldingPlay(0.30, false, neutralFielder, (i + 0.5) / 1000));
assert.ok(Math.abs(neutralPlays.reduce((sum, row) => sum + row.hit, 0) / neutralPlays.length - 0.30) < 1e-6);
assert.ok(neutralPlays.some(row => row.outExpected > 0.95) && neutralPlays.some(row => row.outExpected < 0.07));
const challenging = fieldingPlay(0.30, false, neutralFielder, 0.30);
const elite = fieldingPlay(0.30, false, { ...neutralFielder, range: 0.03 }, 0.30);
assert.equal(elite.outExpected, challenging.outExpected);
assert.ok(elite.hit < challenging.hit);
const wellPositioned = fieldingPlay(0.30, false, { ...neutralFielder, positioning: 0.035 }, 0.20);
assert.equal(wellPositioned.neutralHit, fieldingPlay(0.30, false, neutralFielder, 0.20).neutralHit);
assert.ok(wellPositioned.outExpected > 0.50 && wellPositioned.hit < wellPositioned.neutralHit);
assert.equal(fieldingZone(true, false, "L", 0.17), "1B");
assert.equal(fieldingZone(true, false, "R", 0.17), "2B");

const players = Object.values(pool.players);
const hicks = players.find(player => player.name === "Liam Hicks");
assert.ok(canField(hicks, "C") && canField(hicks, "1B"));
assert.ok(!canField(hicks, "SS") && !canField(hicks, "RF"));
const witt = pool.players[677951];
assert.deepEqual(["2B", "3B", "SS", "1B"].map(pos => canField(witt, pos)), [true, true, true, true]);
for (const position of ["2B", "3B", "SS"]) {
  const infielder = players.find(player => player.position === position && player.fieldPositions.includes(position)
    && !player.fieldPositions.includes("1B"));
  assert.equal(positionFit(infielder, "1B"), "infield-to-first");
  assert.ok(fieldingSkill(infielder, "1B").range < fieldingSkill(infielder, position).range);
  assert.deepEqual(eligibleLineup([infielder], [{ id: null, position: "1B" }]), [{ id: infielder.id, position: "1B" }]);
}
const firstBaseman = players.find(player => player.position === "1B" && player.fieldPositions.length === 1);
assert.equal(positionFit(firstBaseman, "1B"), "recorded");
assert.ok(!canField(firstBaseman, "SS"));
const vacantFirst = { position: "1B", id: hicks.id };
const backup = { lineup: [vacantFirst], bench: [witt.id], active: new Set([witt.id]), used: new Set(), injured: new Set() };
assert.equal(injuryReplacement(backup, pool, vacantFirst, {}, { day: 0 }).player, witt);
const legacyWitt = { ...witt, fielding: { SS: witt.fielding.SS } };
const legacyPool = { ...pool, players: { ...pool.players, [witt.id]: legacyWitt }, fieldingVersion: fieldingArchive.capturedAt + "|2" };
const refreshedWitt = withFielding(legacyPool, fieldingArchive, archive).players[witt.id];
assert.deepEqual(refreshedWitt.fielding["1B"], witt.fielding["1B"]);
const corner = players.find(player => player.fieldPositions.length === 1 && player.fieldPositions[0] === "RF" && canField(player, "RF"));
assert.ok(canField(corner, "CF") && fieldingSkill(corner, "CF").range < fieldingSkill(corner, "RF").range);
assert.ok(!canField(corner, "1B"));
assert.ok(["DH", "2B", "1B"].every(pos => !canField(pool.players[671922], pos)));
const [abreu, mesa] = [677800, 683748].map(id => pool.players[id]);
const abreuSample = fieldingArchive.years[2026][abreu.id].RF;
const mesaSample = fieldingArchive.years[2026][mesa.id].RF;
assert.ok(abreuSample[2] > mesaSample[2] && abreuSample[1] < mesaSample[1], "Fixture has conflicting DRS and OAA signals");
assert.ok(fieldingValue(abreu, "RF") > fieldingValue(mesa, "RF"), "Abreu's 2026 DRS advantage matters more than the smaller OAA sample");
for (const [tier, expected] of [[1, 0.075], [2, 0.16], [3, 0.325]]) {
  for (const pitcher of [false, true]) {
    const { short, long, hazard } = leagueInjuryRisk(tier, pitcher);
    const days = (1 - long) * (short + 2) + long * 62;
    assert.ok(Math.abs(hazard * days / (1 + hazard * days) - expected) < 1e-12);
    for (const played of [true, false]) {
      const regular = gameInjuryChance(hazard, 1, played, false);
      assert.equal(gameInjuryChance(hazard, 1, played, true), 0.70 * regular);
      assert.equal(gameInjuryChance(hazard, 7, played, true), 0.70 * regular);
      assert.equal(gameInjuryChance(hazard, 4, played, false), 1 - (1 - hazard) ** (played ? 4 : 2));
    }
  }
}

// An elite second baseman can also be the best shortstop, yet the whole defense may be better if he stays at second.
const positions = ["SS", "2B", "CF", "LF", "RF", "3B", "1B", "C", "DH"];
const plannedDefense = positions.map((position, index) => ({ id: 8000000 + index, position }));
const fielder = (id, position, ranges) => ({ ...witt, id, position, fieldPositions: Object.keys(ranges),
  fielding: Object.fromEntries(Object.entries(ranges).map(([pos, range]) => [pos, { range, errorRate: 0.02,
    neutralError: 0.02, arm: 0, dp: 0, framing: 0, throwing: 0, blocking: 0 }])) });
const [short, second, center, left] = plannedDefense.map(row => row.id);
const swing = fielder(second, "2B", { SS: 0.060, "2B": 0.065 });
const shortReserve = fielder(8000010, "SS", { SS: 0.034, "2B": -0.038 });
const secondReserve = fielder(8000011, "2B", { "2B": 0.066 });
const centerCover = fielder(left, "LF", { LF: 0.03, CF: 0.06 });
const cornerReserve = fielder(8000012, "LF", { LF: 0.05 });
const catchOrFirst = fielder(8000013, "C", { C: 0, "1B": 0.08 });
const firstProspect = fielder(8000014, "1B", { "1B": 0.02 });
const freshRightFielder = fielder(8000015, "RF", { RF: 0.059 });
const defensePool = { ...pool, players: { ...pool.players, ...Object.fromEntries([
  ...plannedDefense.map(({ id, position }) => fielder(id, position, { [position]: 0.06 })),
  swing, shortReserve, secondReserve, centerCover, cornerReserve, catchOrFirst, firstProspect, freshRightFielder,
].map(player => [player.id, player])) } };
const opening = plannedDefense.map(row => row.id);
const starter = players.find(canStart).id;
const scheduled = { day: 1, number: 1, date: "2026-04-01", clubs: [{ opening, games: 0 }] };
const damaged = { [short]: { until: 8 }, [center]: { until: 10 } };
const teamLineup = (bench, usage, game = scheduled, manualHands = ["right"]) => fieldTeam([...opening, starter, ...bench],
  { lineup: plannedDefense, rotation: [starter], bench, manualHands }, defensePool, usage, game,
  0, { starter, expected: starter, rotation: [starter] }, "R").lineup;
const defenseOf = lineup => Object.fromEntries(lineup.map(row => [row.position, row.id]));
const firstBench = [shortReserve.id, cornerReserve.id];
assert.ok(fieldingValue(swing, "SS") > fieldingValue(shortReserve, "SS"));
const bestWithShallowBench = teamLineup(firstBench, damaged);
assert.deepEqual(defenseOf(bestWithShallowBench), { ...defenseOf(plannedDefense), SS: shortReserve.id, CF: cornerReserve.id });
const fullBench = [...firstBench, secondReserve.id];
const bestWithDepth = teamLineup(fullBench, damaged);
assert.deepEqual(bestWithDepth, bestWithShallowBench);
assert.deepEqual(bestWithDepth[1], plannedDefense[1]);
const injuredWithManualRoster = fieldTeam([...opening, starter, ...fullBench],
  { lineup: plannedDefense, rotation: [starter], bench: fullBench, manualHands: ["right"],
    openingRoster: { pitchers: [starter], hitters: [...opening, ...firstBench] } },
  defensePool, damaged, scheduled, 0, { starter, expected: starter, rotation: [starter] }, "R");
assert.deepEqual(defenseOf(injuredWithManualRoster.lineup), defenseOf(bestWithDepth));
assert.deepEqual(teamLineup(fullBench, {}), plannedDefense);
const right = plannedDefense.find(row => row.position === "RF").id;
const heavyUsage = { [right]: { starts: Array.from({ length: 11 }, (_, index) => index + 1) } };
const nextGame = { ...scheduled, day: 12 };
assert.equal(defenseOf(teamLineup([freshRightFielder.id], {}, nextGame, [])).RF, right);
assert.equal(defenseOf(teamLineup([freshRightFielder.id], heavyUsage, nextGame, [])).RF, freshRightFielder.id);
assert.equal(defenseOf(teamLineup([freshRightFielder.id], heavyUsage, nextGame)).RF, right);
// Non-league games retain the existing full defensive reassignment.
assert.deepEqual(defenseOf(teamLineup(fullBench, damaged, { ...scheduled, clubs: undefined })),
  { ...defenseOf(plannedDefense), SS: second, "2B": secondReserve.id, CF: left, LF: cornerReserve.id });
const [startingFirst, startingCatcher] = ["1B", "C"].map(position => plannedDefense.find(row => row.position === position).id);
const withProspect = teamLineup([catchOrFirst.id], { [startingFirst]: { until: 9 }, [startingCatcher]: { until: 9 } },
  { ...scheduled, callUp: (side, role, eligible) => role === "1B" && eligible(firstProspect) ? firstProspect : null });
assert.deepEqual(defenseOf(withProspect), { ...defenseOf(plannedDefense), C: catchOrFirst.id, "1B": firstProspect.id });
const activeTeam = { lineup: plannedDefense, bench: fullBench, active: new Set([...opening, ...fullBench]),
  used: new Set(opening), injured: new Set(), pitcher: starter };
const duringGame = injuryReplacement(activeTeam, defensePool, plannedDefense[0], {}, scheduled);
assert.equal(duringGame.player.id, secondReserve.id);
assert.deepEqual(defenseOf(duringGame.lineup), { ...defenseOf(plannedDefense), SS: second, "2B": secondReserve.id });
assert.deepEqual(activeTeam.lineup, plannedDefense);

const [olson, winn] = [621566, 691026].map(id => pool.players[id]);
const withPlatoonBat = (player, right, left) => ({ ...player, draftRating: {
  ...player.draftRating, hitter: { ...player.draftRating.hitter, right, left },
} });
const leftyMatchup = withPlatoonBat(fielder(8000016, "DH", {}), 60, 150);
const extraShortstop = withPlatoonBat(fielder(8000017, "SS", { SS: 0.056 }), 70, 70);
const dhPool = { ...defensePool, players: { ...defensePool.players, [leftyMatchup.id]: leftyMatchup,
  [extraShortstop.id]: extraShortstop } };
const dhPlan = plannedDefense.map(slot => slot.position === "DH" ? { ...slot, id: winn.id } : slot);
const dhBench = [leftyMatchup.id, extraShortstop.id, olson.id];
const dhIds = [...dhPlan.map(slot => slot.id), ...dhBench, starter];
const dhGame = { ...scheduled, clubs: [{ ...scheduled.clubs[0], opening: dhPlan.map(slot => slot.id) }] };
const dhStart = { starter, expected: starter, rotation: [starter] };
const dhConfig = { lineup: dhPlan, rotation: [starter], bench: dhBench,
  platoon: { right: dhPlan, left: dhPlan } };
const playDh = (config, usage = {}, opposingHand = "R", game = dhGame) => {
  const plan = leagueLineup(dhIds.map(id => dhPool.players[id]), config);
  return fieldTeam(dhIds, { ...plan, manualHands: Object.keys(plan.platoon ?? {}) }, dhPool, usage, game, 0, dhStart, opposingHand);
};
const dhId = lineup => lineup.find(slot => slot.position === "DH").id;
const startingDh = playDh(dhConfig);
assert.equal(dhId(startingDh.lineup), olson.id, "Changing the batting order in a legacy save does not lock its default DH");
assert.deepEqual(defenseOf(startingDh.lineup), { ...defenseOf(dhPlan), DH: olson.id });
assert.equal(dhId(playDh({ ...dhConfig, platoon: undefined }).lineup), olson.id);
assert.equal(dhId(playDh(dhConfig, {}, "L").lineup), leftyMatchup.id);
assert.equal(dhId(playDh(dhConfig, { [olson.id]: { until: 10 } }).lineup), winn.id);
const injuredShort = { [short]: { until: 10 } };
const afterInjury = playDh(dhConfig, injuredShort);
assert.deepEqual(defenseOf(afterInjury.lineup), { ...defenseOf(dhPlan), SS: extraShortstop.id, DH: olson.id });
assert.equal(dhId(playDh(dhConfig, injuredShort, "R", { ...dhGame, clubs: undefined }).lineup), olson.id);
const fixedDh = { ...dhConfig, manualDH: { right: true } };
assert.equal(dhId(playDh(fixedDh).lineup), winn.id);
assert.equal(dhId(playDh(fixedDh, { [winn.id]: { until: 10 } }).lineup), olson.id);
const dhInGame = { ...startingDh, lineup: dhPlan, bench: dhBench,
  used: new Set([starter, ...dhPlan.map(slot => slot.id)]) };
for (const [opposingHand, expected] of [["R", olson], ["L", leftyMatchup]]) {
  const replacement = injuryReplacement(dhInGame, dhPool, dhPlan.at(-1), {}, dhGame, { opposingHand });
  assert.equal(replacement.player, expected);
  assert.deepEqual(defenseOf(replacement.lineup), { ...defenseOf(dhPlan), DH: expected.id });
}

const [judge, smith, ohtani] = [592450, 671922, 660271];
const playerReports = { [judge]: blankStats(), [smith]: blankStats(), [ohtani]: blankStats() };
Object.assign(playerReports[judge].bat, { G: 29, PA: 125, AB: 110, H: 34, "2B": 6, HR: 10, BB: 15 });
Object.assign(playerReports[smith].pitch, { G: 16, O: 62, HR: 1, BB: 4, SO: 33 });
Object.assign(playerReports[ohtani].bat, { G: 29, PA: 125, AB: 110, H: 49, "2B": 11, HR: 12, BB: 15 });
Object.assign(playerReports[ohtani].pitch, { G: 6, GS: 6, O: 86, HR: 12, BB: 18, SO: 16 });
const roleSave = { name: "WAR 測試隊", year: 2026, expansion: true, rosters: [[judge, smith, ohtani], []],
  records: [{ r: 40 }, { r: 0 }], played: Array(30).fill({}), totals: playerReports };
const roleEnv = warEnvironment(roleSave, pool);
for (const [type, order] of [["bat", [ohtani, judge]], ["pitch", [smith, ohtani]]]) {
  const markup = playerTable(roleSave, pool, { type, sort: "WAR", search: "" });
  const rows = [...markup.matchAll(/data-player=(\d+)[^>]*>[\s\S]*?<td>([^<]+)<\/td><\/tr>/g)];
  assert.deepEqual(rows.map(([, id]) => +id), order);
  assert.deepEqual(rows.map(([, , value]) => value),
    order.map(id => warText(playerWar(playerReports[id], pool.players[id], roleEnv, 0)[type])));
}
assert.ok(!seasonPlayer(roleSave, pool, smith).includes('scope="col">野手 WAR'));
assert.ok(!seasonPlayer(roleSave, pool, judge).includes('scope="col">投手 WAR'));
const twoWayStats = seasonPlayer(roleSave, pool, ohtani);
assert.ok(twoWayStats.includes('scope="col">野手 WAR') && twoWayStats.includes('scope="col">投手 WAR'));

const reviewPitch = { O: 4320, ER: 680, HR: 171, BB: 515, HBP: 55, SO: 1300 };
const reviewBat = { AB: 5400, H: 1310, "2B": 251, "3B": 20, HR: 167, BB: 440, HBP: 37, SF: 35, SB: 105 };
const reviewClub = (er, runs, drs, oaa, bat = reviewBat) => ({
  regular: { w: 81, l: 81, r: runs, ra: er + 32 },
  bat: { 1: bat }, awardPitch: { 1: { ...reviewPitch, ER: er } },
  field: { 1: { SS: { G: 162, Tracked: 162, DRS: drs, OAA: oaa } } },
});
const recapFixture = { played: Array(162), league: { statCoverage: "full", records: {
  0: reviewClub(495, 600, 42, 39, { ...reviewBat, H: 1190, HR: 120, SB: 176 }),
  1: reviewClub(760, 725, -5, -8),
  2: reviewClub(760, 725, 3, 2),
} } };
const recap = seasonReviewData(recapFixture);
assert.ok(recap.metrics.ERA.value < recap.metrics.ERA.benchmark);
assert.equal(recap.metrics.ERA.rank, 1);
assert.equal(recap.metrics.SB.value, 176);
assert.equal(recap.metrics.SB.benchmark, (176 + 2 * 105) / 3);
assert.equal(recap.metrics.SB.rank, 1);
assert.match(seasonReview(recapFixture), /盜壘 SB<\/td><td>176<\/td><td>128\.7<\/td><td>1<\/td>/);
assert.ok(Math.abs(recap.metrics.FIP.value - recap.metrics.FIP.benchmark) < 1e-9);
assert.match(recap.explanation, /守備可能是壓低 ERA 的重要因素/);
assert.deepEqual(recap.findings.filter(row => row.level > 0).map(row => row.label), ["守備"]);
assert.ok(recap.findings.some(row => row.label === "打線" && row.level < 0));
const pitchingAndDefense = structuredClone(recapFixture);
pitchingAndDefense.league.records[0].awardPitch[1].HR = 109;
assert.match(seasonReviewData(pitchingAndDefense).explanation, /投手與守備都有貢獻/);
pitchingAndDefense.league.records[0].field[1].SS.DRS = -25;
assert.match(seasonReviewData(pitchingAndDefense).explanation, /FIP 同樣偏低/);
const legacyReview = structuredClone(recapFixture);
legacyReview.league.statCoverage = "original";
for (const record of Object.values(legacyReview.league.records)) {
  delete record.awardPitch[1].HBP;
  delete record.bat[1].SB;
}
assert.equal(seasonReviewData(legacyReview).metrics.FIP.value, null);
assert.equal(seasonReviewData(legacyReview).metrics.DRS.value, null);
assert.match(seasonReview(legacyReview), /球季總結/);
assert.equal(seasonReviewData(legacyReview).metrics.SB.value, null);
legacyReview.rosters = [[1], []];
legacyReview.totals = { 1: { bat: { SB: 96 } }, 2: { bat: { SB: 3 } }, 3: { bat: { SB: 115 } } };
legacyReview.played[0] = { statuses: [[[2, "substitute"]], [[3, "starter"]]] };
assert.match(seasonReview(legacyReview), /盜壘 SB<\/td><td>99<\/td><td>—<\/td><td>—<\/td>/);
assert.equal(seasonReview({ ...recapFixture, played: Array(161) }), "");

const seed = process.env.DRAFT_TEST_SEED ?? "2026-TEST";
const base = leagueOptions();
assert.equal(leaderMinimum("bat", 5), 16);
assert.equal(leaderMinimum("bat", 162), 502);
assert.equal(leaderMinimum("pitch", 162), 486);

const rankingPlayers = Object.fromEntries([1, 2, 3, 4, 5].map(id =>
  [id, { id, name: "Player " + id, roles: ["hitting", "pitching"] }]));
const rankingPlan = { teams: { 0: { id: 0, ids: [1, 2, 3, 4, 5] } },
  pool: { players: rankingPlayers }, playerSchedule: Array(162) };
const rankingLeague = { statCoverage: "full", records: { 0: {
  regular: { w: 82, l: 80 },
  bat: {
    1: { ...blankStats().bat, PA: 502, AB: 502, H: 166, HR: 30 },
    2: { ...blankStats().bat, PA: 500, AB: 500, H: 170, HR: 31 },
    3: { ...blankStats().bat, PA: 1, AB: 1, H: 1, HR: 1 },
  },
  awardPitch: {
    4: { ...blankStats().pitch, O: 486, ER: 45 },
    5: { ...blankStats().pitch, O: 485, ER: 0, SV: 30 },
  },
} } };
const rankBy = (role, metric) => leaguePlayerRanks(rankingLeague, rankingPlan, role, metric);
assert.deepEqual(rankBy("bat", "AVG").slice(0, 2).map(row => [row.player.id, row.rank, Boolean(row.titleException)]),
  [[2, 1, true], [1, 2, false]]);
assert.equal(rankBy("bat", "OPS").find(row => row.player.id === 3).rank, null);
assert.equal(rankBy("bat", "OPS").find(row => row.player.id === 2).rank, null);
assert.equal(rankBy("bat", "HR")[0].player.id, 2);
assert.equal(rankBy("pitch", "ERA")[0].player.id, 4);
assert.equal(rankBy("pitch", "WHIP").find(row => row.player.id === 5).rank, null);
assert.equal(rankBy("pitch", "SV")[0].player.id, 5);
const defensePlan = { ...rankingPlan, teams: { 0: rankingPlan.teams[0], 111: { id: 111, ids: [5] } },
  pool: { players: { ...rankingPlayers, 6: { id: 6, name: "Called Up", roles: ["hitting"] } } } };
const defenseLeague = { ...rankingLeague, records: {
  0: { ...rankingLeague.records[0], field: {
    1: { SS: { Tracked: 10, OAA: 9, DRS: 2 }, "2B": { Tracked: 3, OAA: -0.5, DRS: 1 } },
    2: { C: { Tracked: 20, OAA: 99, DRS: 11.5 } },
    3: { DH: { Tracked: 80, OAA: 80, DRS: 80 } },
    4: { SS: { G: 30, OAA: 30, DRS: 30 } },
  } },
  111: { regular: { w: 78, l: 84 }, field: {
    5: { CF: { Tracked: 9, OAA: 5.5, DRS: 7.5 } },
    6: { LF: { Tracked: 1, OAA: -1, DRS: -2 } },
    "-100005": { RF: { Tracked: 200, OAA: 40, DRS: 40 } },
  } },
} };
const fieldRanks = key => leaguePlayerRanks(defenseLeague, defensePlan, "field", key).map(row =>
  [row.player.id, row.rank, row.value]);
assert.deepEqual(fieldRanks("OAA"), [[1, 1, 8.5], [5, 2, 5.5], [6, 3, -1], [2, null, null]]);
assert.deepEqual(fieldRanks("DRS"), [[2, 1, 11.5], [5, 2, 7.5], [1, 3, 3], [6, 4, -2]]);
assert.deepEqual(leaguePlayerRanks({ records: { 0: { regular: { w: 82, l: 80 } } } }, defensePlan, "field", "DRS"), []);
const shortRelievers = [671922, 686973];
for (const id of shortRelievers) {
  const player = pool.players[id];
  assert.equal(canStart(player), false, player.name);
  const legacy = { ...player, draftRating: { ...player.draftRating,
    pitcher: { ...player.draftRating.pitcher, starter: true, role: undefined } } };
  assert.equal(canStart(legacy), false, player.name + " saved rating");
  const highLimit = reliefOutLimit(player, true);
  assert.equal(pitchingRoom(player, { outs: highLimit }, { starter: false, high: true }), 0);
  assert.equal(pitchingRoom(player, {}, { starter: true }), 0);
}
assert.equal(pitcherUsageProfile("P", [{ games: 25, starts: 8, outs: 240 }]).role, "swing");
assert.equal(pitcherUsageProfile("P", [{ minor: [{ games: 20, starts: 16, outs: 225 }] }]).role, "starter");
for (const options of [base, ...DIVISIONS.map(division => leagueOptions({ division, schedule: "division" }))]) {
  const { days, playerSchedule } = makeLeagueSchedule(pool.teams, seed, 2026, options);
  assert.equal(playerSchedule.length, 162);
  assert.equal(playerSchedule.filter(game => game.home === 0).length, 81);
  const matches = Map.groupBy(playerSchedule, item => item.opponent);
  const expected = options.schedule === "balanced" ? { 3: 6, 6: 24 } : { 3: 14, 6: 10, 12: 5 };
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy([...matches.values()], games => games.length))
    .map(([length, sets]) => [length, sets.length])), expected);
  const counts = new Map(pool.teams.map(team => [team.id, [0, 0]]));
  counts.set(0, [0, 0]);
  for (const { games } of days) {
    assert.equal(new Set(games.flatMap(game => [game.home, game.away])).size, games.length * 2);
    for (const game of games) { counts.get(game.home)[0]++; counts.get(game.away)[1]++; }
  }
  for (const tally of counts.values()) assert.deepEqual(tally, [81, 81]);
}

let save = { ...newSave(pool, "擴編測試隊", seed, 2026), expansion: base };
while (save.phase === "draft") {
  const round = draftRound(save, pool);
  assert.equal(round.ai.length, 0);
  assert.equal(round.gm, undefined);
  let picks = round.recommendations.filter(row => !shortRelievers.includes(row.id)).slice(0, round.limits.max).map(row => row.id);
  if (round.team.id === 135) {
    const legacy = { ...save, rosters: [save.rosters[0], [650633]] };
    assert.ok(draftRound(legacy, pool).available.some(player => player.id === 650633));
    picks = [650633, ...picks.filter(id => id !== 650633)].slice(0, round.limits.max);
  }
  if (round.team.id === 146) assert.equal(round.candidates.length, snapshot.teams.find(team => team.id === 146).players.length);
  save = pickRound(save, pool, round.number, picks);
}
assert.equal(save.rosters[0].length, 40);
assert.ok(save.rosters[0].includes(650633));
assert.deepEqual(save.rosters[1], []);
assert.equal(save.configs.length, 1);
assert.ok(save.rounds.every(round => round.ai.length === 0));
const clonePlan = createLeague({ ...save, expansion: leagueOptions({ ownership: "parallel" }) }, pool);
assert.equal(Object.values(clonePlan.teams).flatMap(team => team.ids).filter(id => clonePlan.pool.players[id].originalId).length, 40);
const plan = createLeague(save, pool);
const prospect = 801194;
const veteran = 592450;
assert.equal(pool.players[prospect].hitting.source, "MiLB");
assert.ok(plan.pool.players[prospect].hitting.rates.hr < pool.players[prospect].hitting.rates.hr);
assert.equal(plan.pool.players[veteran].hitting.rates.hr, pool.players[veteran].hitting.rates.hr);
assert.equal(Object.keys(plan.teams).length, 31);
assert.equal(Object.values(plan.teams).reduce((n, team) => n + team.gone.length, 0), 40);
assert.ok(Object.values(plan.teams).some(team => team.promoted.length > 0));
assert.equal(plan.teams[115].park.runs, 125);
assert.ok(Object.values(plan.teams).every(team => team.opening.length === 26 && team.openingPitch.length === 13));
assert.ok(Object.values(plan.teams).every(team => team.starting.length === 5
  && team.starting.every(id => canStart(plan.pool.players[id]))));
const own = plan.teams[0];
const depthArms = own.reserves.filter(id => plan.pool.players[id].roles.includes("pitching"));
const removeArm = own.openingPitch.find(id => !own.starting.includes(id) && !plan.pool.players[id].roles.includes("hitting"));
const addedArm = depthArms.pop();
const secondaryArm = depthArms[0];
const firstCall = depthArms.at(-1);
assert.ok(addedArm && removeArm && firstCall && secondaryArm);
const extraHitter = own.reserves.find(id => plan.pool.players[id].roles.includes("hitting") && !plan.pool.players[id].roles.includes("pitching"));
assert.ok(extraHitter);
const customRoster = { pitchers: own.openingPitch.filter(id => id !== removeArm),
  hitters: [...own.opening.filter(id => !own.openingPitch.includes(id)), extraHitter] };
const customConfig = { ...save.configs[0], openingRoster: customRoster, pitcherCallups: [firstCall, addedArm] };
const customSave = { ...save, configs: [customConfig] };
validateLineup(customConfig, own.ids, plan.pool);
assert.throws(() => validateLineup({ ...customConfig, openingRoster: { ...customRoster, hitters: customRoster.hitters.slice(1) } }, own.ids, plan.pool), /26/);
assert.throws(() => validateLineup({ ...customConfig, pitcherCallups: [extraHitter] }, own.ids, plan.pool), /順位/);
const customPlan = createLeague(customSave, pool);
const customClub = customPlan.teams[0];
assert.deepEqual(new Set(customClub.opening), new Set([...customRoster.pitchers, ...customRoster.hitters]));
assert.deepEqual(new Set(customClub.openingPitch), new Set(customRoster.pitchers));
const customSeason = startLeague(customSave, customPlan);
assert.deepEqual(customSeason.league.openingReport.opening, customClub.opening);
assert.deepEqual(replaySeason(customSeason, pool).configs[0].openingRoster, customRoster);
const imported = importRosterCard(exportRosterCard(rosterCard(customSeason)), pool);
assert.deepEqual(imported.config.openingRoster, customRoster);
assert.deepEqual(imported.config.pitcherCallups, [firstCall, addedArm]);
const explicitDhCard = { ...imported, config: { ...imported.config, platoon: { right: imported.config.lineup },
  manualDH: { right: true } } };
assert.deepEqual(importRosterCard(exportRosterCard(explicitDhCard), pool).config.manualDH, { right: true });
const mirrored = arenaRivalConfig(imported.config);
assert.deepEqual(mirrored.openingRoster.pitchers, customRoster.pitchers.map(arenaPlayerId));
assert.deepEqual(mirrored.openingRoster.hitters, customRoster.hitters.map(arenaPlayerId));
assert.deepEqual(mirrored.pitcherCallups, [firstCall, addedArm].map(arenaPlayerId));
const opener = { ...customPlan.playerSchedule[0], clubs: [{ ...customClub, games: 0 }] };
const pitchDay = (usage = {}) => {
  const starting = leagueStarter(customClub.ids, customClub.gameConfig, customPlan.pool, usage, opener, 0);
  return fieldTeam(customClub.ids, customClub.gameConfig, customPlan.pool, usage, opener, 0, starting, "R");
};
const scratched = customRoster.pitchers.find(id => !own.starting.includes(id));
const restedRoster = pitchDay();
assert.deepEqual(restedRoster.activePitch, new Set(customRoster.pitchers));
const relief = chooseReliever(restedRoster, customPlan.pool, {}, opener, { inning: 7, lead: 1, outs: 0 }, true);
assert.ok(customRoster.pitchers.includes(relief.id) && !own.starting.includes(relief.id));
const sidelined = { [scratched]: { until: opener.day + 20 } };
const withPromotion = pitchDay(sidelined);
assert.ok(withPromotion.activePitch.has(firstCall) && !withPromotion.activePitch.has(addedArm) && !withPromotion.activePitch.has(scratched));
const withRest = pitchDay({ ...sidelined, [firstCall]: { pitches: [[opener.day - 1, 29]] } });
assert.ok(!withRest.activePitch.has(firstCall) && withRest.activePitch.has(addedArm));
const autoCallup = createLeague({ ...save, configs: [{ ...save.configs[0], pitcherCallups: [firstCall] }] }, pool);
assert.deepEqual(autoCallup.teams[0].openingPitch, own.openingPitch);
const legacyCallup = createLeague({ ...save, configs: [{ ...save.configs[0], priority: firstCall }] }, pool);
assert.deepEqual(legacyCallup.teams[0].config.pitcherCallups, [firstCall]);
assert.deepEqual(legacyCallup.teams[0].openingPitch, own.openingPitch);
console.log("Manual opening roster, bullpen, pitcher promotion order, defense-first injuries and saved roster cards verified.");
const team = plan.teams[114];
const allowed = Object.values(plan.callupBoard).flat();
const active40 = new Set(snapshot.teams.flatMap(club => club.players.concat(club.exemptPlayers ?? []).map(player => player.id)));
const occupied = new Set(Object.values(plan.teams).flatMap(club => club.ids));
assert.ok(allowed.length > 100);
assert.ok(allowed.every(id => id > 0 && !active40.has(id) && !occupied.has(id)));
const claims = {};
const callUp = callupSelector(plan.pool, plan.callupBoard, claims, [0, 114]);
const [firstCatcher, secondCatcher] = plan.callupBoard.C;
assert.equal(callUp(0, "C").id, firstCatcher);
assert.equal(callUp(1, "C").id, secondCatcher);
assert.deepEqual(claims, { [firstCatcher]: 0, [secondCatcher]: 114 });
assert.equal(plan.pool.players[firstCatcher].name, "Rainiel Rodriguez");
const catcherOnly = { ...hicks, id: 1, fieldPositions: ["C"] };
assert.deepEqual(eligibleLineup([hicks, catcherOnly], [{ id: hicks.id, position: "C" }, { id: null, position: "1B" }]),
  [{ id: 1, position: "C" }, { id: hicks.id, position: "1B" }]);
const fallback = leagueStarter(shortRelievers, { rotation: [...shortRelievers, null, null, null] }, plan.pool, {},
  { ...plan.playerSchedule[0], clubs: [{ ...team, games: 0 }], callUp }, 0).starter;
assert.equal(fallback, plan.callupBoard.SP.find(id => id !== firstCatcher && id !== secondCatcher));
assert.ok(canStart(plan.pool.players[fallback]));
const sides = [plan.teams[0], team];
const injuredCatchers = sides.map(club => Object.fromEntries(club.ids.filter(id => canField(plan.pool.players[id], "C"))
  .map(id => [id, { until: 200 }])));
const shortage = simulateGame({ ...save, clubIds: sides.map(club => club.id), callupBoard: plan.callupBoard,
  rosters: sides.map(club => club.ids), configs: sides.map(club => club.gameConfig), usage: injuredCatchers }, plan.pool,
{ ...plan.playerSchedule[0], clubs: sides.map(club => ({ name: club.name, opening: club.opening, games: 0 })) });
assert.deepEqual(shortage.game.callups.filter(row => row.role === "C").map(row => row.id), [firstCatcher, secondCatcher]);
for (const [side, id] of [firstCatcher, secondCatcher].entries()) {
  assert.equal(shortage.game.teams[side].starting.find(row => row.position === "C").id, id);
  assert.ok(shortage.game.box[id].bat.PA > 0 && shortage.game.box[id].field.C.GS === 1);
  assert.equal(shortage.callups[id], sides[side].id);
}
console.log("Forced catcher shortages verified", [firstCatcher, secondCatcher].map(id => plan.pool.players[id].name));
const full = process.argv.includes("--full");
const forecast = runLeagueForecast(save, plan, { count: full ? 1000 : 6 });
assert.equal(forecast.table.length, 31);
assert.ok(Math.abs(forecast.table.reduce((n, team) => n + team.postseason, 0) - 12) < 0.00001);
assert.ok(Math.abs(forecast.table.reduce((n, team) => n + team.bye, 0) - 4) < 0.00001);
assert.ok(forecast.table.every(row => row.low <= row.median && row.median <= row.high));
console.log("Forecast verified:", forecast.count, "league seasons", forecast.table.find(row => row.id === 0));

const edited = structuredClone(save.configs[0]);
edited.platoon = { left: structuredClone(edited.lineup) };
[edited.platoon.left[0], edited.platoon.left[1]] = [edited.platoon.left[1], edited.platoon.left[0]];
const legacy = { ...save, configs: [edited, undefined] };
const editedPlan = createLeague(legacy, pool);
const legacyStarted = startLeague(legacy, editedPlan);
assert.deepEqual(legacyStarted.configs, [edited]);
assert.deepEqual(legacyStarted.league.openingReport.platoon.left.map(row => row.position), edited.platoon.left.map(row => row.position));
assert.ok(legacyStarted.league.openingReport.platoon.left.every(({ id, position }) => canField(editedPlan.pool.players[id], position)));
assert.throws(() => startLeague({ ...legacy, configs: [{ ...edited, platoon: { left: [] } }] }, editedPlan), /對左投打序有誤/);
save = startLeague({ ...save, configs: [save.configs[0], undefined] }, plan);
assert.equal(save.phase, "season");
assert.equal(save.configs.length, 1);
const firstBatch = leagueBatchGoal(save, "week");
assert.equal(firstBatch.regular, 6);
let postseason = 0;
const goal = full ? 200 : 12;
const weekGames = [];
let secondBatch, twoWayDH = false;
let number = 0;
while (save.phase !== "complete" && number < goal) {
  const next = advanceLeague(save, plan);
  save = next.save;
  const game = next.game;
  if (!game) break;
  number++;
  if (game.postseason) postseason++;
  assert.equal(game.number, number);
  assert.equal(game.league.ids[0], 0);
  assert.ok(game.events.length > 20);
  assert.ok(game.teams.every(team => team.appearances.filter(row => ["starter", "bench", "substitute"].includes(row.status)).length === 26));
  assert.ok(game.teams.every(team => team.appearances.every(({ id }) => !isLegacyReserve(id))));
  assert.ok((game.callups ?? []).every(row => save.league.callups[row.id] === game.league.ids[row.side]));
  assert.ok(game.teams.every(team => team.starting.length === 9 && team.pitching.length >= 1));
  assert.ok(game.teams.every(team => team.pitching.every(row => game.box[row.id].pitch.R >= game.box[row.id].pitch.ER)));
  for (const team of game.teams) {
    const starter = team.pitching[0];
    assert.ok(canStart(plan.pool.players[starter.id]), plan.pool.players[starter.id].name + " in a starting role");
    // The starter can finish a long PA, but cannot start another at the limit.
    const { maxPitches } = starterWorkload(plan.pool.players[starter.id]);
    const faced = game.events.filter(event => event.type === "pa" && event.pitcher === starter.id);
    assert.ok(faced.length > 0, "Missing starter plate appearances");
    for (const event of faced) {
      assert.ok(event.load.pitches < maxPitches,
        `${plan.pool.players[starter.id].name} started a PA at ${event.load.pitches} pitches (limit ${maxPitches})`);
    }
    assert.ok(team.fielded.every(({ id, position }) => canField(plan.pool.players[id], position)));
    for (const { id, position } of team.fielded) {
      const row = game.box[id].field[position];
      assert.ok(Number.isFinite(row.DRS) && Number.isFinite(row.OAA) && row.Tracked === 1);
    }
  }
  assert.equal(game.lines[0].reduce((n, run) => n + run, 0), game.score[0]);
  assert.equal(game.lines[1].reduce((n, run) => n + run, 0), game.score[1]);
  if (game.postseason) assert.ok(game.events.every(event => event.outcome !== "AUTO"));
  if (number <= 12) weekGames.push(game);
  if (game.teams.some(team => team.pitching[0].id !== 660271
    && team.starting.some(row => row.id === 660271 && row.position === "DH"))) twoWayDH = true;
  if (number === 1) {
    assert.equal(leagueBatchComplete(save, firstBatch), false);
    assert.equal(leagueBatchGoal(save, "week").regular, 6);
    const report = leagueReport(game, save, plan.pool, plan, { half: "1-" + game.events[0].side });
    for (const label of ["G001", "賽前近況與對位", "逐局計分板", "比賽進程與關鍵轉折", "投打焦點數據", "賽後狀態與名單異動"]) {
      assert.ok(report.includes(label));
    }
    assert.ok(report.includes(game.teams[1].name + "投手群"));
  }
  if (number === 6) {
    assert.equal(leagueBatchComplete(save, firstBatch), true);
    const weeks = leagueWeeks(save, plan.playerSchedule);
    assert.deepEqual(weeks[0].results.map(row => row.number), [1, 2, 3, 4, 5, 6]);
    const state = { month: "all", leagueSection: "games" };
    const html = leagueDashboard(save, plan.pool, plan, state, weeks, weeks[0], null);
    assert.ok(html.includes("模擬下一週") && html.includes("第 1 週戰報") && html.includes("G006"));
    const batRanks = leaguePlayerRanks(save.league, plan, "bat", "HR");
    const pitchRanks = leaguePlayerRanks(save.league, plan, "pitch", "ERA");
    const playedClubs = standings(save.league.records).filter(row => row.w + row.l).map(row => row.id).sort();
    for (const ranks of [batRanks, pitchRanks]) {
      assert.equal(new Set(ranks.map(row => row.team.id)).size, 31);
      assert.ok(ranks.some(row => row.rank == null && row.line == null));
    }
    assert.deepEqual([...new Set(batRanks.filter(row => row.rank != null).map(row => row.team.id))].sort(), playedClubs);
    assert.ok(pitchRanks.some(row => row.rank != null));
    assert.ok(pitchRanks.filter(row => row.rank != null).every(row => row.sample >= row.minimum));
    assert.ok(pitchRanks.some(row => row.line && row.sample < row.minimum && row.rank == null));
    assert.equal(batRanks[0].value, Math.max(...batRanks.map(row => row.value ?? 0)));
    assert.equal(pitchRanks[0].value, Math.min(...pitchRanks.flatMap(row => row.rank == null ? [] : [row.value])));
    assert.ok(batRanks.filter(row => row.value === batRanks[0].value).every(row => row.rank === 1));
    const visitingLeader = batRanks.find(row => row.team.id !== 0);
    const search = { ...newLeaderFilters(), search: visitingLeader.player.name };
    const results = leagueLeaderResults(save, plan, search);
    assert.ok(results.includes("G006") && results.includes("<td>" + visitingLeader.rank + "</td>"));
    assert.ok(leagueDashboard(save, plan.pool, plan, { ...state, leagueSection: "leaders", leaders: newLeaderFilters() },
      weeks, weeks[0], null).includes("全聯盟球員排行榜"));
    const env = warEnvironment(save, plan.pool, plan);
    const teamStats = { ...clubPlayerStats(save), warEnv: env };
    const ownStats = playerTable(teamStats, plan.pool, { type: "bat", search: "" });
    assert.ok(ownStats.includes('scope="col">野手 WAR'));
    const defense = playerTable(teamStats, plan.pool, { type: "field", search: "" });
    assert.ok(defense.includes('scope="col">OAA') && defense.includes('scope="col">DRS'));
    for (const role of ["bat", "pitch"]) {
      const board = leaguePlayerRanks(save.league, plan, role, "WAR", env);
      assert.ok(board[0].rank === 1 && Number.isFinite(board[0].value));
    }
    const own = save.rosters[0].filter(id => save.totals[id]?.bat.PA || save.totals[id]?.pitch.O);
    assert.ok(own.some(id => playerWar(save.totals[id], plan.pool.players[id], env, 0).total !== 0));
    const replay = replaySeason(save, pool);
    assert.deepEqual(replay.rosters, save.rosters);
    assert.deepEqual(replay.configs, save.configs);
    const replayPlan = createLeague(replay, pool);
    assert.deepEqual(replayPlan.playerSchedule, plan.playerSchedule);
    const restarted = advanceLeague(startLeague(replay, replayPlan), replayPlan).game;
    assert.notDeepEqual(restarted.events, weekGames[0].events);
    const teamView = leagueDashboard(save, plan.pool, plan, { ...state, leagueSection: "stats", statScope: "regular",
      filters: { type: "bat", search: "" } }, weeks, weeks[0], clubPlayerStats(save));
    assert.ok(teamView.includes("我的球隊 · 例行賽累計") && teamView.includes("例行賽累計球員數據"));
    assert.ok(!teamView.includes('id="league-week"'));
    assert.deepEqual([...ownStats.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map(row => row[1]).slice(4, 9),
      ["AB", "AVG", "OBP", "SLG", "OPS"]);
    const ownPitching = playerTable(clubPlayerStats(save), plan.pool, { type: "pitch", search: "" });
    assert.deepEqual([...ownPitching.matchAll(/<th scope="col">([^<]*)<\/th>/g)].map(row => row[1]).slice(0, 7),
      ["球員", "G", "GS", "IP", "ERA", "WHIP", "W"]);

    const previous = structuredClone(save.league);
    delete previous.statCoverage;
    previous.version = "1.0.0";
    const { bat, pitch } = leagueStatKeys({ ...previous, statCoverage: "original" });
    const originalTotals = (group, keys) => Object.fromEntries(Object.entries(group).map(([id, row]) =>
      [id, Object.fromEntries(keys.map(key => [key, row[key]]))]));
    for (const record of Object.values(previous.records)) {
      record.bat = originalTotals(record.bat, bat);
      record.awardPitch = originalTotals(record.awardPitch, pitch);
    }
    assert.ok(!leagueStatKeys(previous).pitch.includes("GS"));
    const previousWhip = leaguePlayerRanks(previous, plan, "pitch", "WHIP").map(row => row.value);
    assert.deepEqual(previousWhip, leaguePlayerRanks(save.league, plan, "pitch", "WHIP").map(row => row.value));
    prepareLeagueStats(previous);
    assert.deepEqual(leaguePlayerRanks(previous, plan, "pitch", "WHIP").map(row => row.value), previousWhip);
    const nextLegacy = advanceLeague({ ...save, league: previous }, plan).save;
    assert.ok(leaguePlayerRanks(nextLegacy.league, plan, "pitch", "WHIP").some(row => row.value != null));
    secondBatch = leagueBatchGoal(save, "week");
    assert.equal(secondBatch.regular, 12);
  }
  if (number === 12) {
    assert.equal(leagueBatchComplete(save, secondBatch), true);
    const weeks = leagueWeeks(save, plan.playerSchedule);
    assert.deepEqual(weeks[1].results.map(row => row.number), [7, 8, 9, 10, 11, 12]);
    const stat = clubReportStats(weekGames.slice(6));
    assert.equal(stat.played.length, 6);
    assert.equal(Object.values(stat.totals).reduce((n, row) => n + row.bat.R, 0),
      weeks[1].results.reduce((n, row) => n + row.score[0], 0));
    assert.equal(Object.values(stat.totals).reduce((n, row) => n + row.pitch.R, 0),
      weeks[1].results.reduce((n, row) => n + row.score[1], 0));
    assert.ok(clubPlayerStats(save, stat).rosters[0].length >= 40);
  }
  if (number % 27 === 0) console.log("Verified independent report", number);
}
if (full) {
  if (save.rosters[0].includes(660271)) assert.ok(twoWayDH, "Two-way player may DH when not starting on the mound");
  const rank = standings(save.league.records);
  for (const [type, metric] of [["bat", "HR"], ["pitch", "SO"]]) {
    const ranks = leaguePlayerRanks(save.league, plan, type, metric);
    assert.equal(new Set(ranks.filter(row => row.rank != null).map(row => row.team.id)).size, 31);
  }
  for (const metric of ["OAA", "DRS"]) {
    const ranks = leaguePlayerRanks(save.league, plan, "field", metric).filter(row => row.rank != null);
    assert.equal(new Set(ranks.map(row => row.team.id)).size, 31);
    assert.ok(ranks.every((row, index) => !index || ranks[index - 1].value >= row.value));
    const player = ranks.find(row => row.team.id !== 0);
    const results = leagueLeaderResults(save, plan, { ...newLeaderFilters(), type: "field", metric, search: player.player.name });
    assert.match(results, /scope="col">OAA/);
    assert.match(results, /scope="col">DRS/);
    assert.ok(results.includes("<td>" + player.rank + "</td>"));
  }
  assert.ok(rank.every(row => row.w + row.l === 162));
  assert.equal(rank.reduce((n, row) => n + row.w, 0), 2511);
  const hitters = Object.values(save.league.records).flatMap(record => Object.values(record.bat));
  const stolen = hitters.reduce((sum, line) => sum + line.SB, 0);
  const caught = hitters.reduce((sum, line) => sum + line.CS, 0);
  const perTeam = stolen / rank.length, success = stolen / (stolen + caught);
  console.log("Regular season steals per team and success rate", perTeam, success);
  // Check calibration on the reference season. Exploratory seeds can fall outside the target interval.
  if (seed === "2026-TEST") {
    assert.ok(perTeam >= 105 && perTeam <= 125);
    assert.ok(success >= 0.77 && success <= 0.80);
  }
  const review = seasonReviewData(save);
  assert.ok(Object.values(review.metrics).every(row => Number.isFinite(row.value) && Number.isFinite(row.benchmark)));
  assert.equal(review.metrics.SB.value, Object.values(save.league.records[0].bat).reduce((n, row) => n + row.SB, 0));
  assert.ok(Math.abs(review.metrics.SB.benchmark - perTeam) < 1e-9);
  assert.ok(Math.abs(review.metrics.ERA.benchmark - review.metrics.FIP.benchmark) < 1e-9);
  assert.equal(review.metrics["R/G"].value, save.league.records[0].regular.r / 162);
  assert.match(seasonReview(save), /球隊優點.*可以改善.*球季投打守比較/);
  console.log("Season review verified", review.explanation);
  assert.equal(rank.reduce((n, row) => n + row.r, 0), rank.reduce((n, row) => n + row.ra, 0));
  assert.equal(save.played.length, 162);
  assert.equal(save.played.filter(row => row.home === 0).length, 81);
  assert.equal(playoffSeeds(rank, plan.teams, base).flat().length, 12);
  assert.ok(save.league.post.champion != null);
  assert.equal(postseasonGames(save.league.post).length, 11);
  assert.ok(save.league.months.length >= 6);
  const workhorses = [];
  for (const club of Object.values(plan.teams)) {
    const record = save.league.records[club.id];
    assert.equal(Object.values(record.bat).reduce((sum, row) => sum + row.R, 0), record.regular.r);
    assert.equal(Object.values(record.awardPitch).reduce((sum, row) => sum + row.R, 0), record.regular.ra);
    for (const [id, row] of Object.entries(record.awardPitch)) {
      const card = plan.pool.players[id];
      const high = club.highLeverage.includes(+id);
      if (canStart(card)) assert.ok(row.O <= starterWorkload(card).outs, card.name + " exceeded starter workload cap");
      if (row.O >= 600) {
        assert.ok(starterWorkload(card).workhorse);
        workhorses.push({ name: card.name, outs: row.O });
      }
      if (!canStart(card)) {
        assert.equal(row.GS, 0, card.name);
        assert.ok(row.O <= reliefOutLimit(card, high), card.name + " exceeded relief cap with " + row.O + " outs");
      }
    }
  }
  assert.ok(workhorses.length <= 8);
  console.log("200+ IP starters", workhorses);
  for (const id of shortRelievers) {
    const card = pool.players[id];
    const stats = save.league.records[card.team].awardPitch[id];
    assert.ok(stats?.G > 0 && stats.O > 0);
    assert.equal(stats.GS, 0);
    console.log(card.name, "0 starts,", stats.O, "outs in", stats.G, "relief appearances",
      "(cap", reliefOutLimit(card, plan.teams[card.team].highLeverage.includes(id)), ")");
  }
  assert.equal(leagueWeeks(save, plan.playerSchedule).filter(week => week.key.startsWith("regular")).length, 27);
}
console.log("Verified:", save.played.length, "regular reports,", postseason, "postseason reports, stage", save.phase);
