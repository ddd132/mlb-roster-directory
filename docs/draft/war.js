import { START_KEYS } from "./box-score.js";
import { fieldingRuns } from "./fielding.js";
import { clamp } from "./model.js";

// FanGraphs Guts seasonal constants. The league's simulated wOBA and scoring replace the real totals once play begins.
const weights = {
  2025: { woba: 0.313, scale: 1.232, bb: 0.691, hbp: 0.722, hits: [0.882, 1.252, 1.584, 2.037], cs: -0.410, rpa: 0.118 },
  2026: { woba: 0.316, scale: 1.238, bb: 0.698, hbp: 0.729, hits: [0.890, 1.261, 1.596, 2.049], cs: -0.412, rpa: 0.118 },
};
const positionRuns = { C: 12.5, "1B": -12.5, "2B": 2.5, "3B": 2.5, SS: 7.5, LF: -7.5, CF: 2.5, RF: -7.5, DH: -17.5 };
const emptyField = {};
const sum = (items, get) => items.reduce((result, item) => result + get(item), 0);
const ones = line => (line.H ?? 0) - (line["2B"] ?? 0) - (line["3B"] ?? 0) - (line.HR ?? 0);
const baseTimes = line => ones(line) + (line.BB ?? 0) + (line.HBP ?? 0) - (line.IBB ?? 0);

function battingWeight(line, constants) {
  const bases = [ones(line), line["2B"] ?? 0, line["3B"] ?? 0, line.HR ?? 0];
  const walks = (line.BB ?? 0) - (line.IBB ?? 0);
  const hbp = line.HBP ?? 0;
  return [walks * constants.bb + hbp * constants.hbp
    + bases.reduce((runs, hits, i) => runs + hits * constants.hits[i], 0),
  (line.AB ?? 0) + walks + hbp + (line.SF ?? 0)];
}

export const fipComponent = line => 13 * (line.HR ?? 0) + 3 * ((line.BB ?? 0) + (line.HBP ?? 0))
  - 2 * ((line.SO ?? 0) + (line.IFFB ?? 0));

function fieldComponents(field, bat, player) {
  let fielding = 0, position = 0, appearances = 0;
  for (const [pos, line] of Object.entries(field)) {
    fielding += fieldingRuns(line, pos, player);
    // Pitcher fielding records carry DRS, but pitching is not a position-player
    // appearance or a substitute for a two-way player's DH starts.
    if (pos === "P") continue;
    const games = line.GS + 0.29 * (line.G - line.GS);
    const outs = (line.O ?? 0) + 26.76 * games * (1 - (line.Tracked ?? 0) / Math.max(1, line.G));
    position += positionRuns[pos] * outs / 4374;
    appearances += line.G;
  }
  // Early saves recorded fielding appearances and batting starts, but no DH row or defensive innings.
  if (!field.DH) position += positionRuns.DH * Math.max(0, (bat.GS ?? 0) - appearances) / 162;
  return { fielding, position };
}

function offense(line, club, env) {
  const [runs, chances] = battingWeight(line, env.weights);
  const pa = line.PA ?? 0;
  const woba = chances ? runs / chances : env.woba;
  const batting = ((woba - env.woba) / env.weights.scale + env.rpa * (1 - club.park)
    + env.rpa - club.wrcPA) * pa;
  const baserunning = (line.SB ?? 0) * 0.20 + (line.CS ?? 0) * env.weights.cs
    - env.steal * baseTimes(line) + (line.XBR ?? 0);
  return { batting, baserunning };
}

function armWar(line, club, env, games, replacement, leverage) {
  if (!line.O) return 0;
  const innings = line.O / 3;
  const fip = (fipComponent(line) / innings + env.fipConstant) / club.fipPark;
  const share = innings / Math.max(1, games) / 18;
  const runsPerWin = Math.max(6, (club.fipRA9 * (1 - share) + fip * share + 2) * 1.5);
  return ((club.fipRA9 - fip) / runsPerWin + replacement) * (innings / 9) * leverage;
}

function pitchingWar(line, club, env) {
  if (!line?.O) return 0;
  const games = line.G || Math.max(1, Math.round(line.O / 12));
  const starts = clamp(line.GS ?? Math.round(games * (line.O / games > 9 ? 1 : 0)), 0, games);
  const gmLI = line.LIG ? (line.LI + Math.max(0, games - starts - line.LIG)) / Math.max(1, games - starts) : 1;
  const leverage = (1 + gmLI) / 2;
  if (line.Tracked === games && starts > 0 && starts < games) {
    const starter = Object.fromEntries(START_KEYS.map(key => [key, line["SP_" + key] ?? 0]));
    const relief = Object.fromEntries(START_KEYS.map(key => [key, (line[key] ?? 0) - starter[key]]));
    return armWar(starter, club, env, starts, 0.12, 1) + armWar(relief, club, env, games - starts, 0.03, leverage);
  }
  const share = starts / games;
  return armWar(line, club, env, games, 0.03 * (1 - share) + 0.12 * share, share + (1 - share) * leverage);
}

function buildEnvironment(teams, players, year) {
  const constants = weights[year] ?? weights[2026];
  const clubs = new Map();
  const allBat = teams.flatMap(team => Object.values(team.bat));
  const allPitch = teams.flatMap(team => Object.values(team.pitch));
  const batWeight = allBat.map(row => battingWeight(row, constants));
  const weightedPA = sum(batWeight, row => row[1]);
  const pa = sum(allBat, row => row.PA ?? 0);
  const pitchingOuts = sum(allPitch, row => row.O ?? 0);
  const teamGames = sum(teams, team => team.games);
  const runs = sum(teams, team => team.runs);
  const rpa = pa ? runs / pa : constants.rpa;
  const rpw = Math.max(6, (runs / Math.max(1, teamGames) + 2) * 1.5);
  const steals = sum(allBat, row => row.SB ?? 0);
  const caught = sum(allBat, row => row.CS ?? 0);
  const onBase = sum(allBat, baseTimes);
  const env = {
    clubs, weights: constants, rpa, rpw,
    woba: weightedPA ? sum(batWeight, row => row[0]) / weightedPA : constants.woba,
    steal: onBase ? (steals * 0.20 + caught * constants.cs) / onBase : 0,
    replacement: pa ? (570 * teamGames / 4860) * rpw / pa : 0,
    fipConstant: pitchingOuts ? (runs * 27 - 3 * sum(allPitch, fipComponent)) / pitchingOuts : 4.4,
    pitchCorrection: 0,
  };
  const groups = new Map();
  for (const team of teams) {
    if (!groups.has(team.league)) groups.set(team.league, []);
    groups.get(team.league).push(team);
  }
  for (const group of groups.values()) {
    const bats = group.flatMap(team => Object.values(team.bat));
    const pitches = group.flatMap(team => Object.values(team.pitch));
    const samples = bats.map(line => battingWeight(line, constants));
    const chances = sum(samples, row => row[1]);
    const leagueWoba = chances ? sum(samples, row => row[0]) / chances : env.woba;
    const outs = sum(pitches, row => row.O ?? 0);
    const leaguePa = sum(bats, line => line.PA ?? 0);
    const wrcPA = rpa + (leagueWoba - env.woba) / constants.scale;
    const fipRA9 = outs ? sum(pitches, fipComponent) * 3 / outs + env.fipConstant : 4.4;
    let runAdjustment = 0;
    for (const team of group) {
      const club = { wrcPA, fipRA9, field: team.field, park: team.park?.batWAR ? team.park.batWAR / 100 : 1 + ((team.park?.runs ?? 100) / 100 - 1) / 2,
        fipPark: team.park?.fip ? team.park.fip / 100 : 1 + ((team.park?.runs ?? 100) / 100 - 1) / 2 };
      clubs.set(team.id, club);
      for (const [id, line] of Object.entries(team.bat)) {
        if (!line.PA) continue;
        const { batting, baserunning } = offense(line, club, env);
        const { fielding, position } = fieldComponents(team.field[id] ?? emptyField, line, players[id]);
        runAdjustment += batting + baserunning + fielding + position;
      }
    }
    for (const team of group) clubs.get(team.id).adjustment = leaguePa ? -runAdjustment / leaguePa : 0;
  }
  const pitcherWAR = sum(teams, team => sum(Object.values(team.pitch), line => pitchingWar(line, clubs.get(team.id), env)));
  env.pitchCorrection = pitchingOuts ? (430 * teamGames / 4860 - pitcherWAR) / pitchingOuts : 0;
  return env;
}

const environments = new WeakMap();

export function warEnvironment(save, pool, plan) {
  const key = plan ? save.league : save;
  if (environments.has(key)) return environments.get(key);
  const teams = plan ? Object.values(plan.teams).map(team => {
    const row = save.league.records[team.id];
    const totals = team.id === 0 ? save.totals : null;
    const field = totals ? Object.fromEntries(Object.keys(row.bat ?? {}).map(id => [id, totals[id]?.field ?? row.field?.[id]])) : row.field;
    return { ...team, games: row.regular.w + row.regular.l, runs: row.regular.r ?? 0,
      bat: row.bat ?? {}, pitch: row.awardPitch ?? {}, field: field ?? {} };
  }) : save.rosters.map((ids, id) => {
    const appeared = new Set(ids);
    for (const game of save.played) for (const [player] of game.statuses?.[id] ?? []) appeared.add(player);
    const reports = [...appeared].filter(player => save.totals[player]).map(player => [player, save.totals[player]]);
    return { id, league: "MLB", games: save.played.length, runs: save.records[id].r,
      ...Object.fromEntries(["bat", "pitch", "field"].map(role => [role, Object.fromEntries(reports.map(([player, stat]) => [player, stat[role]]))])) };
  });
  const env = buildEnvironment(teams, pool.players, save.year);
  environments.set(key, env);
  return env;
}

export function playerWar(report, player, env, team) {
  const club = env.clubs.get(team);
  if (!report || !club) return { bat: 0, pitch: 0, total: 0 };
  const bat = report.bat;
  const pitch = report.pitch;
  let positionWar = 0;
  if (bat?.PA || Object.keys(report.field ?? {}).length) {
    const { batting, baserunning } = offense(bat ?? {}, club, env);
    const { fielding, position } = fieldComponents(report.field ?? emptyField, bat ?? {}, player);
    positionWar = (batting + baserunning + fielding + position + (bat?.PA ?? 0) * (club.adjustment + env.replacement)) / env.rpw;
  }
  const moundWar = pitchingWar(pitch, club, env) + (pitch?.O ?? 0) * env.pitchCorrection;
  return { bat: positionWar, pitch: moundWar, total: positionWar + moundWar };
}

export const warText = value => (Math.abs(value) < 0.05 ? 0 : value).toFixed(1);
