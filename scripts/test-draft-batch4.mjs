import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { arenaSave, rosterCard } from "../docs/draft/arena.js";
import { draftRound, newSave, pickRound } from "../docs/draft/draft.js";
import { advanceLeague, createLeague, startLeague } from "../docs/draft/expansion.js";
import { exportSeason } from "../docs/draft/season-export.js";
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

// Pitcher appearances must neither erase recorded DRS nor displace legacy DH starts.
assert.ok(Math.abs((war({ P: { G: 10, O: 90, Tracked: 10, DRS: 2 } }) - war({})) * env.rpw - 2) < 1e-9);

function draft(name) {
  let save = { ...newSave(pool, name, "B4-1", 2026), expansion: leagueOptions({ ownership: "parallel" }) };
  while (save.phase === "draft") {
    const round = draftRound(save, pool);
    save = pickRound(save, pool, round.number, round.recommendations.slice(0, round.limits.max).map(p => p.id));
  }
  return save;
}

// The exporter stores its CSV and HTML entries uncompressed in the ZIP.
async function reportFiles(blob) {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const files = new Map();
  for (let i = 0; bytes.readUInt32LE(i) === 0x04034b50;) {
    const endName = i + 30 + bytes.readUInt16LE(i + 26);
    const name = bytes.toString("utf8", i + 30, endName);
    const start = endName + bytes.readUInt16LE(i + 28);
    const end = start + bytes.readUInt32LE(i + 18);
    if (/\.(csv|html)$/.test(name)) {
      assert.equal(bytes.readUInt16LE(i + 8), 0);
      files.set(name, bytes.toString("utf8", start, end));
    }
    i = end;
  }
  return files;
}

for (const count of [31, 32]) {
  let save = draft("Home");
  if (count === 32) save = arenaSave(save, rosterCard(draft("Rival")));
  const plan = createLeague(save, pool);
  save = startLeague(save, plan);
  while (save.phase !== "complete") save = advanceLeague(save, plan).save;
  const environment = warEnvironment(save, plan.pool, plan);
  let hitters = 0, dh = 0, twoWay = 0, purePitchers = 0, clones = 0;
  for (const team of Object.values(plan.teams)) {
    const record = save.league.records[team.id];
    assert.equal(record.regular.w + record.regular.l, 162);
    assert.ok(Number.isFinite(environment.clubs.get(team.id).adjustment));
    for (const key of new Set([...Object.keys(record.bat), ...Object.keys(record.field)])) {
      const report = { bat: record.bat[key], pitch: record.awardPitch[key], field: record.field[key] };
      const value = playerWar(report, plan.pool.players[key], environment, team.id);
      assert.ok(Number.isFinite(value.total) && Number.isFinite(value.pitch), key);
      if (report.bat?.PA > 0) {
        assert.ok(Number.isFinite(value.bat), key);
        hitters++;
        if (Number(key) < 0) clones++;
        if (report.field?.P && report.pitch?.O) twoWay++;
        if (report.field?.DH && Object.keys(report.field).length === 1) dh++;
      } else if (report.field?.P && report.pitch?.O) purePitchers++;
    }
  }
  assert.ok(hitters && clones && dh && twoWay && purePitchers);
  // Skip optional per-game attachments. Use the real completed season and export path.
  const { blob } = await exportSeason(save, plan.pool, plan, { readGame: () => null, readAnalysis: () => null });
  const files = await reportFiles(blob);
  const html = files.get("球季報告.html");
  for (const [title, metric] of [["球員打擊成績", "bat"], ["球員守備成績", "total"], ["球員投球成績", "pitch"]]) {
    const rows = files.get(title + ".csv").trim().split("\r\n").slice(1);
    const table = html.split("<summary>" + title + "</summary>")[1].split("</table>")[0];
    const cells = [...table.matchAll(/<td>([^<]*)<\/td><\/tr>/g)];
    assert.ok(rows.length > 0);
    assert.equal(cells.length, rows.length);
    for (const [i, row] of rows.entries()) {
      const columns = row.slice(1, -1).split('","');
      assert.equal(columns[0], "例行賽");
      const rival = columns[1] === plan.teams[1]?.shortNameZh;
      const key = columns[3];
      const stats = (rival ? save.league.rival.totals : save.totals)[key];
      const value = playerWar(stats, plan.pool.players[key], environment, rival ? 1 : 0)[metric];
      assert.ok(Number.isFinite(value), key);
      const expected = String(Number(value.toFixed(1)));
      assert.equal(columns.at(-1), expected, "CSV " + title + key);
      assert.equal(cells[i][1], expected, "HTML " + title + key);
    }
    console.log("PASS", count, title, rows.length, "HTML/CSV WAR");
  }
  console.log("PASS", count, "teams, finite WAR for", hitters, "hitters", { clones, dh, twoWay, purePitchers });
}
