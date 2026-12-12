import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { blankStats } from "../docs/draft/box-score.js";
import { matchup } from "../docs/draft/model.js";

registerHooks({ load(url, context, next) {
  const result = next(url, context);
  if (url.endsWith("/draft/game.js")) result.source += "\nexport { adjustLeagueMatchup };";
  if (url.endsWith("/draft/expansion.js")) {
    // Feed a deterministic box to the real aggregation loop, independent of lineup selection.
    result.source = String(result.source).replace("simulateGame(request, plan.pool, info)", "plan.fixture")
      + "\nexport { runMatch };";
  }
  return result;
}});
const { adjustLeagueMatchup } = await import("../docs/draft/game.js");
const { runMatch } = await import("../docs/draft/expansion.js");
const league = { k: .225, bb: .085, hbp: .011, hr: .045, hit: .29, double: .22, triple: .02 };
const profile = (right, left = right) => ({
  rates: league, splits: { R: { rates: { ...league, ...right } }, L: { rates: { ...league, ...left } } },
});
const bat = { id: 1, roles: ["hitting"], bats: "L", hitting: profile({ k: .14, bb: .16, hr: .09, hit: .33 }) };
const arm = { id: 2, roles: ["pitching"], throws: "R", pitching: profile({ k: .34, bb: .055, hr: .03, hit: .26 }) };
function rates(batter, pitcher, home = 0) {
  const match = matchup(batter, pitcher, league, 0);
  const context = { pool: { league }, schedule: { clubs: [{}, {}] }, state: { home } };
  adjustLeagueMatchup(match, context, batter, pitcher, { side: 0 }, { side: 1, starter: 2 }, { pitches: 0 });
  const [k, bb, hbp, fair] = match.target;
  assert.ok(Math.abs(k + bb + hbp + fair - 1) < 1e-12 && Math.min(...match.target) > 0);
  return { k, bb, hr: match.baseline.hr, hit: match.baseline.hit };
}
const neutralBat = { ...bat, hitting: profile({}) };
const neutralArm = { ...arm, pitching: profile({}) };
const neutral = rates(neutralBat, neutralArm);
const slugger = rates(bat, neutralArm);
const ace = rates(neutralBat, arm);
assert.deepEqual(rates({ ...bat, draftRating: { hitter: { left: 165, right: 180 } } }, neutralArm), slugger);
assert.ok(slugger.hr > neutral.hr && slugger.bb > neutral.bb && slugger.k < neutral.k && slugger.hit < .35);
console.log("PASS #08 elite hitter retains power without a second rating boost");
assert.deepEqual(rates(neutralBat, { ...arm, draftRating: { pitcher: { projection: 2.1, left: 2, right: 2.4 } } }), ace);
assert.ok(ace.k > neutral.k && ace.bb < neutral.bb && ace.hr < neutral.hr && ace.hit > .26 && ace.hit < neutral.hit);
console.log("PASS #08 elite pitcher retains suppression without a second rating boost");

const splitBat = { ...bat, hitting: profile({ hr: .08 }, { hr: .03 }) };
const splitArm = { ...arm, pitching: profile({ k: .28 }, { k: .19 }) };
assert.ok(rates(splitBat, arm).hr > rates(splitBat, { ...arm, throws: "L" }).hr);
assert.ok(rates({ ...bat, bats: "R" }, splitArm).k > rates(bat, splitArm).k);
assert.deepEqual(rates({ ...bat, bats: "S" }, splitArm), rates(bat, splitArm));
console.log("PASS #08 batter and pitcher splits and switch stance");
const away = rates(neutralBat, neutralArm, 1);
for (const key of ["k", "bb"]) assert.ok((neutral[key] + away[key]) / 2 < league[key]);
assert.ok(neutral.k < away.k && neutral.bb > away.bb && neutral.hit > away.hit);
console.log("PASS #07 normalized targets, lower neutral K/BB rates and home edge");

const club = { ids: [], config: {} };
const record = () => ({ regular: { w: 0, l: 0, r: 0, ra: 0, recent: [], streak: 0 }, games: 0,
  active: [], opening: [], usage: {}, pitching: {}, startingOuts: 0, bullpenOuts: 0 });
const leagueState = { records: { 1: record(), 2: record() }, statCoverage: "full", callups: {} };
const team = (...ids) => ({ appearances: [], hitters: [ids[0]], pitching: ids.map(id => ({ id })) });
const box = { 11: blankStats(), 12: blankStats(), 21: blankStats() };
box[11].field.P = { Plays: 3, E: 1 };
box[12].field.P = { Plays: 2, E: 1 };
const game = { teams: [team(11, 12), team(21)], box, score: [3, 1] };
const plan = { teams: { 1: club, 2: club }, fixture: { game, usage: [{}, {}], callups: {} } };
runMatch({ seed: "B3B", year: 2026 }, plan, leagueState, { home: 2, away: 1 }, { day: 1 });
const { field, bat: batting } = leagueState.records[1];
assert.equal(field[12].P.E, 1);
assert.equal(field[12].P.Plays, 2);
assert.ok(!batting[12]);
console.log("PASS P relief fielding recorded without a batting line");
assert.equal(field[11].P.E, 1);
assert.equal(field[11].P.Plays, 3);
assert.ok(batting[11]);
console.log("PASS P two-way starter fielding counted once");
