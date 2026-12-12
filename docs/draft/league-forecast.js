import { FORECAST_TRIALS, drawScore, log5, pythagenpat, quantile } from "./forecast.js";
import { BASELINE, leagueInjuryRisk } from "./forecast-talent.js";
import { clamp, seeded } from "./model.js";
import { playoffSeeds, rankClubs, recordMeeting } from "./league-playoffs.js";
import { canField, fieldingValue } from "./fielding.js";
import { canStart, reliefOutLimit, starterWorkload } from "./pitching-roles.js";

const BASE_RUNS = BASELINE.runs * BASELINE.games;
const RUN_PER_PA = BASE_RUNS / BASELINE.pa;
const sum = (rows, value) => rows.reduce((total, row) => total + value(row), 0);

export function projectedTeam(team, pool, trackDefense = false) {
  const people = ids => ids.map(id => pool.players[id]);
  const reserve = people(team.reserves);
  const depth = trackDefense ? people([...new Set([...team.opening, ...team.reserves])]) : reserve;
  const left = team.config.platoon.left;
  const right = team.config.platoon.right;
  const weights = new Map();
  let defense = 0;
  for (const [lineup, share] of [[right, BASELINE.righthand], [left, 1 - BASELINE.righthand]]) {
    for (const [spot, slot] of lineup.entries()) {
      const player = pool.players[slot.id];
      const pa = (BASELINE.pa / 9) * share * (1.10 - spot * 0.025);
      const score = share === BASELINE.righthand ? player.draftRating.hitter.right : player.draftRating.hitter.left;
      const row = weights.get(player.id) ?? { player, pa: 0, offense: 0, outs: 0, against: 0, hitBack: 75, armBack: 4.90 };
      row.pa += pa;
      row.offense += pa * (RUN_PER_PA * score / 100 + (player.draftRating.hitter.baserun ?? 0));
      const substitutes = trackDefense ? depth.filter(player => !lineup.some(slot => slot.id === player.id)) : reserve;
      const help = substitutes.filter(player => canField(player, slot.position)).sort((a, b) =>
        (trackDefense ? fieldingValue(b, slot.position) - fieldingValue(a, slot.position) : 0)
        || b.draftRating.hitter.projection - a.draftRating.hitter.projection)[0];
      if (help) row.hitBack = help.draftRating.hitter.projection;
      const field = fieldingValue(player, slot.position);
      defense += share * field;
      if (trackDefense) row.defenseChange = (row.defenseChange ?? 0)
        + share * ((help ? fieldingValue(help, slot.position) : 0) - field) / BASELINE.games;
      weights.set(player.id, row);
    }
  }
  const starters = new Set(team.starting);
  const start = people(team.openingPitch).filter(player => starters.has(player.id));
  const bullpen = people(team.openingPitch).filter(player => !starters.has(player.id));
  const arms = reserve.filter(player => player.roles.includes("pitching")).sort((a, b) =>
    a.draftRating.pitcher.projection - b.draftRating.pitcher.projection);
  const priorities = trackDefense ? (team.config.pitcherCallups ?? []).map(id => arms.find(player => player.id === id)).filter(Boolean) : [];
  const spare = priorities[0] ?? arms[0];
  const spareArm = spare?.draftRating.pitcher.projection ?? 4.90;
  const averageDuration = start.length ? sum(start, p => p.draftRating.pitcher.initial) / start.length : 4.3;
  const startingShare = clamp(averageDuration * 162 / (BASELINE.outs / 3), 0.45, 0.70);
  const leverage = new Set(team.highLeverage);
  const reliefFip = player => player.draftRating.pitcher.projection
    - (canStart(player) ? player.draftRating.pitcher.conversion : 0);
  const split = (list, share, rotation) => {
    for (const player of list) {
      const row = weights.get(player.id) ?? { player, pa: 0, offense: 0, outs: 0, against: 0, hitBack: 75, armBack: spareArm };
      if (trackDefense) row.armBack = rotation
        ? ([...priorities, ...arms].find(canStart)?.draftRating.pitcher.projection ?? BASELINE.replacementFIP)
        : spareArm;
      const outs = BASELINE.outs * share / list.length;
      const arm = player.draftRating.pitcher;
      const value = rotation ? arm.projection : reliefFip(player);
      const cap = rotation ? starterWorkload(player).outs : Math.min(arm.inningsCap ?? Infinity, reliefOutLimit(player, leverage.has(player.id)));
      row.outs += outs;
      row.against += Math.min(outs, cap) * value + Math.max(0, outs - cap) * spareArm;
      weights.set(player.id, row);
    }
  };
  split(start, startingShare, true);
  split(trackDefense && !bullpen.length && spare ? [spare] : bullpen, 1 - startingShare, false);
  const bestRelief = bullpen.map(reliefFip).sort((a, b) => a - b).slice(0, 3);
  const high = clamp((BASELINE.fip - sum(bestRelief, value => value) / Math.max(1, bestRelief.length)) * 1.45, -2.5, 3.0);
  const tax = BASELINE.outs * (1 - startingShare) > 1800 && averageDuration < 5.2 ? 0.33 * (1 - startingShare) : 0;
  return { rows: [...weights.values()], defense, high, tax, trackDefense };
}

const normal = random => Math.sqrt(-2 * Math.log(Math.max(1e-9, random()))) * Math.cos(2 * Math.PI * random());

export function drawStrength(team, random, end) {
  const attack = new Float32Array(end + 2), allow = new Float32Array(end + 2);
  const { rows, defense, high, tax } = team;
  const field = team.trackDefense ? new Float32Array(end + 2) : null;
  let bat = 0, pitch = 0;
  for (const row of rows) {
    const sample = row.player.draftRating;
    const batNoise = clamp(normal(random), -2.6, 2.6) * (0.06 + 0.08 * 180 / (180 + sample.hitter.sample));
    const armNoise = clamp(normal(random), -2.6, 2.6) * (sample.pitcher.starter ? 0.29 : 0.42);
    const rs = (row.offense + batNoise * row.pa * RUN_PER_PA) / 162;
    const ra = (row.against + armNoise * row.outs) * BASELINE.runsPerEarned / (27 * 162);
    bat += rs;
    pitch += ra;
    if (row.player.replacement) continue;
    const { short, long, hazard } = leagueInjuryRisk(sample.risk, row.outs > 0, random());
    const hitReplacement = row.hitBack * RUN_PER_PA * row.pa / (100 * 162) - rs;
    const armReplacement = row.armBack * row.outs * BASELINE.runsPerEarned / (27 * 162) - ra;
    for (let day = 0; day <= end;) {
      day += Math.floor(Math.log(Math.max(1e-9, random())) / Math.log1p(-hazard));
      if (day > end) break;
      const until = Math.min(end + 1, day + (random() < long ? 60 : short) + Math.floor(random() * 5));
      attack[day] += hitReplacement;
      attack[until] -= hitReplacement;
      allow[day] += armReplacement;
      allow[until] -= armReplacement;
      if (field && row.defenseChange) {
        field[day] += row.defenseChange;
        field[until] -= row.defenseChange;
      }
      day = until;
    }
  }
  let changedBat = 0, changedArm = 0, changedField = 0;
  for (let day = 0; day <= end; day++) {
    changedBat += attack[day];
    changedArm += allow[day];
    attack[day] = clamp(bat + changedBat, 2.6, 7.5);
    if (field) {
      changedField += field[day];
      field[day] = defense / BASELINE.games + changedField;
    }
    allow[day] = clamp(pitch + changedArm + tax - (field ? field[day] : defense / 162), 2.6, 7.5);
  }
  return { attack, allow, high, field };
}

export function runLeagueForecast(save, plan, { count = FORECAST_TRIALS, progress = () => {} } = {}) {
  const { teams, pool, days } = plan;
  const solid = Object.values(teams);
  const index = new Map(solid.map((team, i) => [team.id, i]));
  const inputs = solid.map(team => projectedTeam(team, pool));
  const schedule = days.flatMap(day => day.games.map(row => [day.day, index.get(row.home), index.get(row.away), teams[row.home].park.runs / 100]));
  const result = solid.map(team => ({ id: team.id, wins: [], postseason: 0, bye: 0, runs: 0, allowed: 0 }));
  const end = days.at(-1).day;
  for (let trial = 0; trial < count; trial++) {
    const random = seeded(save.seed + "|" + solid.length + "-team-forecast|" + trial);
    const state = inputs.map(input => drawStrength(input, random, end));
    const meetings = Object.fromEntries(solid.map(team => [team.id, {}]));
    const games = new Uint16Array(solid.length);
    const wins = new Uint16Array(solid.length), runs = new Uint16Array(solid.length), allowed = new Uint16Array(solid.length);
    for (const [day, host, visitor, park] of schedule) {
      const a = state[host], b = state[visitor];
      const strength = team => clamp(pythagenpat(team.attack[day] * park, team.allow[day] * park, 1) + team.high / 162, 0.22, 0.78);
      const chance = clamp(log5(strength(a), strength(b)) + 0.0375, 0.12, 0.88);
      const homeWins = random() < chance;
      const mean = park * (a.attack[day] + b.allow[day]) / 2;
      const opponent = park * (b.attack[day] + a.allow[day]) / 2;
      let rs, ra;
      do {
        rs = drawScore(random, mean);
        ra = drawScore(random, opponent);
      } while (rs === ra || (rs > ra) !== homeWins);
      games[host]++;
      games[visitor]++;
      recordMeeting(meetings[solid[host].id], solid[visitor].id, homeWins);
      recordMeeting(meetings[solid[visitor].id], solid[host].id, !homeWins);
      wins[homeWins ? host : visitor]++;
      runs[host] += rs;
      runs[visitor] += ra;
      allowed[host] += ra;
      allowed[visitor] += rs;
    }
    const ranked = rankClubs(solid.map((team, i) => ({ id: team.id, w: wins[i], l: games[i] - wins[i],
      r: runs[i], ra: allowed[i] })), meetings);
    for (const group of playoffSeeds(ranked, teams, save.expansion, meetings)) {
      group.forEach((id, seed) => {
        result[index.get(id)].postseason++;
        if (seed < (group.length === 12 ? 4 : 2)) result[index.get(id)].bye++;
      });
    }
    result.forEach((row, i) => { row.wins.push(wins[i]); row.runs += runs[i]; row.allowed += allowed[i]; });
    if ((trial + 1) % 20 === 0 || trial + 1 === count) progress(trial + 1, count);
  }
  const table = result.map(({ wins, ...row }) => {
    wins.sort((a, b) => a - b);
    return { ...row, low: quantile(wins, 0.1), median: quantile(wins, 0.5), high: quantile(wins, 0.9),
      postseason: row.postseason / count, bye: row.bye / count, runs: row.runs / count, allowed: row.allowed / count };
  }).sort((a, b) => b.median - a.median || b.postseason - a.postseason || a.id - b.id);
  return { count, table };
}
