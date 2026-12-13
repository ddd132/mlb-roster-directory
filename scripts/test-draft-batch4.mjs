import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fieldingPlay, fieldingRuns, withFielding } from "../docs/draft/fielding.js";
import { addFieldStats, fieldTotals } from "../docs/draft/box-score.js";
import { leagueOptions, makeLeagueSchedule, makeArenaSchedule } from "../docs/draft/league-schedule.js";
import { fieldTeam } from "../docs/draft/lineup.js";
import { makePool } from "../docs/draft/model.js";
import { withRatings } from "../docs/draft/rating.js";
import { canStart } from "../docs/draft/pitching-roles.js";
import { playerWar, warEnvironment } from "../docs/draft/war.js";

const read = name => readFileSync(new URL("../docs/data/" + name, import.meta.url));
const packed = name => JSON.parse(gunzipSync(read("draft-" + name + ".json.gz")));
const models = { ...packed("forecast"), minor: packed("expansion") };
const pool = withFielding(withRatings(makePool(JSON.parse(read("rosters.json")), packed("stats"), models.minor), models),
  packed("fielding"), models);

for (const [zone, chances] of Object.entries({ "1B": 370, "2B": 520, "3B": 470, SS: 565, CF: 760, LF: 570, RF: 600 })) {
  let saved = 0;
  for (let i = 0; i < 1000; i++) {
    const play = fieldingPlay(0.30, false, { zone, range: 0.068, positioning: 0.047 }, (i + 0.5) / 1000);
    saved += (play.neutralHit - play.hit) * chances / 1000;
  }
  assert.ok(saved > 0 && saved <= (zone === "1B" ? 16 : 24), zone);
}
const centered = fieldingPlay(0.30, false, { zone: "SS", range: 0.012, positioning: -0.008 }, 0.31);
assert.equal(centered.hit, centered.neutralHit);
console.log("PASS centered range + positioning and expected full-season limits including 1B");

const field = {};
for (const [pos, DRS] of [["SS", 0.71], ["SS", 1.09], ["C", -0.23]]) {
  addFieldStats(field, { [pos]: { DRS, OAA: 1, G: 1, GS: 1, O: 27, Tracked: 1 } });
}
const id = 677951, player = pool.players[id], bat = { PA: 12, AB: 12, H: 3, GS: 3 };
const env = warEnvironment({ year: 2026, played: [], rosters: [[id]], totals: { [id]: { field, bat, pitch: {} } },
  records: [{ w: 2, l: 1, r: 12 }] }, pool);
const zero = Object.fromEntries(Object.entries(field).map(([pos, row]) => [pos, { ...row, DRS: 0 }]));
const war = defense => playerWar({ bat, field: defense }, player, env, 0).bat;
assert.ok(Math.abs((war(field) - war(zero)) * env.rpw - fieldTotals(field).DRS) < 1e-9);
assert.equal(fieldingRuns({ O: 27, OAA: 1, ARM: 0.25 }, "SS", player), 1);
assert.ok(Number.isFinite(fieldingRuns({ G: 1, GS: 1 }, "SS", player)));
console.log("PASS #19 recorded DRS equals WAR fielding runs, legacy rows fall back");

const lineup = ["C", "SS", "2B", "3B", "1B", "CF", "LF", "RF", "DH"].map((position, i) => ({ position, id: i + 1 }));
const starter = Object.values(pool.players).find(canStart).id;
const bench = [10, 11, 12];
const players = { ...pool.players };
for (const { id, position } of [...lineup, ...bench.map(id => ({ id, position: "LF" }))]) {
  players[id] = { ...player, id, position, fieldPositions: [position] };
}
const opening = [...lineup.map(slot => slot.id), ...bench, starter];
const rotation = [starter];
for (const missing of [...lineup.map(slot => [slot.id]), [1, 2, 9]]) {
  const usage = Object.fromEntries(missing.map(id => [id, { until: 90 }]));
  const team = fieldTeam(opening, { lineup, rotation, bench, manualHands: ["right"] }, { ...pool, players },
    usage, { day: 1, clubs: [{ opening, games: 1 }], callUp: () => null }, 0, { starter, expected: starter, rotation }, "R");
  assert.equal(team.lineup.length, 9);
  assert.equal(new Set(team.lineup.map(row => row.id)).size, 9);
  for (const [i, slot] of team.lineup.entries()) {
    assert.ok(players[slot.id] && !usage[slot.id]);
    assert.equal(slot.position, lineup[i].position);
    if (!usage[lineup[i].id]) assert.equal(slot.id, lineup[i].id);
  }
}
console.log("PASS #18 exhausted positional depth and callups, healthy slots including DH stay locked");

for (const mode of ["balanced", "division", "arena"]) {
  for (const seed of ["B4-1", "B4-2", "B4-3"]) {
    const { days } = mode === "arena" ? makeArenaSchedule(pool.teams, seed, 2026)
      : makeLeagueSchedule(pool.teams, seed, 2026, leagueOptions({ schedule: mode }));
    const span = days.at(-1).day - days[0].day + 1;
    const arena = mode === "arena";
    assert.equal(span, arena ? 187 : 188);
    assert.equal(days[0].date, "2026-03-26");
    assert.equal(days.at(-1).date, arena ? "2026-09-28" : "2026-09-29");
    if (!arena) {
      assert.equal(days.length, 58 * 3);
      days.forEach(({ day, games }, i) => {
        assert.equal(day, i + Math.floor(i / 12));
        assert.ok(games.length === 14 || games.length === 15);
      });
    }
    const series = new Map();
    const clubs = new Map();
    for (const { games, day } of days) {
      for (const game of games) {
        const set = series.get(game.series) ?? [];
        set.push([day, game.game, game.home, game.away]);
        series.set(game.series, set);
      }
      for (const game of games) for (const side of ["home", "away"]) {
        const id = game[side];
        const club = clubs.get(id) ?? { home: 0, away: 0, last: -1, streak: 0 };
        const gap = day - club.last - 1;
        assert.ok(gap >= 0 && gap <= (arena ? 2 : 4));
        club.streak = gap ? 1 : club.streak + 1;
        assert.ok(club.streak <= (arena ? 9 : 12));
        club[side]++;
        club.last = day;
        clubs.set(id, club);
      }
    }
    assert.equal(series.size, arena ? 864 : 837);
    for (const [id, games] of series) {
      const [[start, , home, away]] = games;
      assert.deepEqual(games, [0, 1, 2].map(i => [start + i, i + 1, home, away]),
        `${mode} ${seed} series ${id}`);
    }
    assert.equal(clubs.size, arena ? 32 : 31);
    for (const club of clubs.values()) assert.deepEqual([club.home, club.away], [81, 81]);
  }
  console.log("PASS", mode, "continuous 3-game series, exact span, rest, streaks and 81/81 venues");
}
