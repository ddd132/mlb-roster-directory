import { canField } from "./fielding.js";
import { BASELINE } from "./forecast-talent.js";
import { POSITIONS, clamp } from "./model.js";

export const GM_QUOTAS = { SP: [13, 16], RP: [4, 6], C: [2, 3], INF: [8, 10], OF: [7, 9] };
const scarce = new Set(["C", "SS", "CF"]);
const infield = new Set(["1B", "2B", "3B", "SS"]);
const positionRuns = { C: 12.5, "1B": -12.5, "2B": 2.5, "3B": 2.5, SS: 7.5, LF: -7.5, CF: 2.5, RF: -7.5, DH: -17.5 };
const runsPerPA = BASELINE.runs * BASELINE.games / BASELINE.pa;
const cache = new WeakMap();

function pitchRoles(card) {
  const { pitcher, risk, recentInjuryDays } = card.draftRating;
  const seasons = pitcher.seasons;
  const judgedStuff = seasons.filter(row => row.stuffObserved && row.sample >= 60);
  const stuffWeight = judgedStuff.reduce((sum, row) => sum + row.weight, 0);
  const stuff = stuffWeight ? judgedStuff.reduce((sum, row) => sum + row.weight * row.stuff, 0) / stuffWeight : null;
  const healthy = risk < 3 || !recentInjuryDays.some(row => row.days > 0);
  const durable = pitcher.starter && healthy && pitcher.inningsCap == null
    && seasons.slice(0, 2).some(row => row.outs >= 450 && row.starts >= 24);
  const projection = pitcher.projection;
  const previous = Math.max(0, ...seasons.slice(0, 2).map(row => row.outs + row.minor.reduce((n, level) => n + level.outs * 0.73, 0))) / 3;
  const startIP = Math.min(pitcher.inningsCap != null ? pitcher.inningsCap / 3 : 205,
    clamp(112 + previous * 0.42 + (durable ? 9 : 0), 85, 205));
  const reliefIP = Math.min(pitcher.inningsCap != null ? pitcher.inningsCap / 3 : 72, risk === 3 && !healthy ? 65 : 70);
  const established = seasons.find(row => row.games >= 10);
  const starterShare = established ? established.starts / established.games : pitcher.starter ? 1 : 0;
  const conversion = pitcher.conversion * starterShare;
  const converting = pitcher.starter && conversion > 0;
  const highStuff = converting && stuff != null && stuff >= 108;
  const careerRelief = seasons.some(row => row.games - row.starts >= 8) || !pitcher.starter;
  const reliefFIP = projection - conversion;
  const leverage = (1 + (reliefFIP <= 3.10 ? 1.8 : 1)) / 2;
  const rotationWAR = (BASELINE.replacementFIP - projection) * startIP / 90;
  const reliefWAR = (BASELINE.replacementFIP - reliefFIP) * reliefIP / 90 * leverage;
  const protectsRotation = starterShare >= 0.7 && rotationWAR >= 3.1 && rotationWAR - reliefWAR >= 1;
  const options = [];
  if (pitcher.starter || card.position === "SP") options.push({
    role: "SP", group: "SP", kind: "pitching", value: rotationWAR,
    fip: projection, ip: startIP, durable, conversion: false, mayConvert: highStuff, capped: pitcher.inningsCap != null,
  });
  if (careerRelief || converting && !protectsRotation) options.push({
    role: "RP", group: reliefFIP <= 3.10 ? "RP" : "MR", kind: "pitching",
    value: reliefWAR * (reliefFIP < 3 ? 1.4 : 1),
    fip: reliefFIP, ip: reliefIP, durable: false, conversion: converting, mayConvert: highStuff, capped: pitcher.inningsCap != null,
  });
  return options;
}

function battingRoles(card) {
  const report = card.draftRating.hitter;
  const candidates = new Set(card.draftRating.field);
  if (candidates.has("SS")) { candidates.add("2B"); candidates.add("3B"); }
  candidates.add("DH");
  const observedPA = report.seasons.reduce((sum, row) =>
    sum + row.usedWeight * (row.sample + row.minor.reduce((n, part) => n + part.sample * 0.80, 0)), 0);
  const playingTime = report.sample > 0 ? clamp(230 + 0.69 * observedPA, 235, 655) : 220;
  const aboveAverage = (report.projection / 100 - 1) * runsPerPA + (report.baserun ?? 0);
  const positiveUtility = card.draftRating.field.filter(pos => card.draftRating.defense[pos] > 0).length >= 2;
  return POSITIONS.filter(pos => candidates.has(pos)).map(role => {
    const pa = role === "C" ? Math.min(playingTime, 478) : playingTime;
    const defense = clamp(card.draftRating.defense[role] ?? 0, -20, 20) * pa / 615
      + (role === "C" ? card.draftRating.catcher * Math.min(1, pa / 470) : 0);
    const group = role === "C" ? "C" : infield.has(role) ? "INF" : "OF";
    return { role, group, kind: "hitting", pa, positiveUtility,
      value: ((aboveAverage + 0.029) * pa + defense + positionRuns[role] * pa / 600) / 10 };
  });
}

function getModel(card) {
  const options = [];
  if (card.roles.includes("hitting")) options.push(...battingRoles(card));
  if (card.roles.includes("pitching")) options.push(...pitchRoles(card));
  const hip = card.draftRating.recentInjuryDays.some(row => row.days > 0) && card.draftRating.risk === 3;
  return { card, options, highInjury: hip, handed: card.bats === "L" ? "L" : card.bats === "S" ? "S" : "R" };
}

function draftData(pool) {
  if (cache.has(pool)) return cache.get(pool);
  const models = new Map();
  const teams = pool.teams.map(team => {
    const ranks = team.players.map(id => {
      const model = getModel(pool.players[id]);
      models.set(id, model);
      return Math.max(...model.options.map(row => row.value));
    }).sort((a, b) => b - a);
    return { id: team.id, second: ranks[1] };
  });
  const premium = new Set(teams.sort((a, b) => b.second - a.second || a.id - b.id).slice(0, 8).map(row => row.id));
  const data = { models, premium };
  cache.set(pool, data);
  return data;
}

function depthStatus(picks) {
  const totals = { SP: 0, RP: 0, MR: 0, C: 0, INF: 0, OF: 0 };
  const positions = {};
  const batting = picks.filter(pick => pick.kind === "hitting").sort((a, b) => b.value - a.value).slice(0, 9);
  for (const pick of picks) {
    totals[pick.group]++;
    positions[pick.role] = (positions[pick.role] ?? 0) + 1;
  }
  const durable = picks.filter(pick => pick.role === "SP" && pick.durable).length;
  const injuries = picks.filter(pick => pick.highInjury).length;
  const caps = picks.filter(pick => pick.role === "SP" && pick.capped).length;
  const left = batting.filter(pick => pick.handed === "L").length;
  const right = batting.filter(pick => pick.handed === "R").length;
  return { totals, positions, durable, injuries, caps, left, right };
}

function needFor(option, depth) {
  const { role, group, durable } = option;
  const have = depth.totals[group];
  const quota = GM_QUOTAS[group];
  if (quota && have >= quota[1]) return 0.40;
  if (role === "SP") {
    if (durable && depth.durable < 2 && have < GM_QUOTAS.SP[0]) return 1.25;
    if (have < 5) return 1.15;
  }
  if (role === "RP") {
    if (group === "RP" && have < quota[0]) return 1.25;
    return group === "MR" ? have < 2 ? 1.00 : have < 4 ? 0.70 : 0.40 : have < quota[0] ? 1.00 : 0.70;
  }
  if (option.kind === "hitting" && !depth.positions[role] && have < quota[0]) return scarce.has(role) ? 1.25 : 1.15;
  if (quota && have < quota[0]) return 1.00;
  return 0.70;
}

function grade(model, option, depth) {
  const m = needFor(option, depth);
  const synergy = {
    stuff: option.mayConvert && depth.totals.RP < GM_QUOTAS.RP[0] ? 0.5 : 0,
    handed: option.kind === "hitting" && ((depth.left >= 5 && depth.left >= depth.right + 2 && model.handed !== "L")
      || (depth.right >= 5 && depth.right >= depth.left + 2 && model.handed !== "R")) ? 0.4 : 0,
    durable: option.role === "SP" && option.durable && depth.durable < 2 ? 0.3 : 0,
    utility: option.positiveUtility ? 0.3 : 0,
  };
  const risk = {
    injury: model.highInjury && depth.injuries >= 4 ? 0.6 : 0,
    cap: option.role === "SP" && option.capped && depth.caps >= 3 ? 0.5 : 0,
  };
  const score = option.value * m + Object.values(synergy).reduce((n, points) => n + points, 0) - risk.injury - risk.cap;
  return { id: model.card.id, ...option, score, m, synergy, risk, highInjury: model.highInjury, handed: model.handed };
}

function eligibleBoard(models, picks, number) {
  const depth = depthStatus(picks);
  const all = models.flatMap(model => model.options.map(option => {
    const pick = grade(model, option, depth);
    return number <= 24 && pick.role === "RP" && pick.fip > 3.10 ? { ...pick, blocked: "牛棚紅線" } : pick;
  }));
  const overflow = pick => Boolean(GM_QUOTAS[pick.group] && depth.totals[pick.group] >= GM_QUOTAS[pick.group][1]);
  const best = new Map();
  for (const pick of all) {
    if (!pick.blocked) best.set(pick.id, Math.max(best.get(pick.id) ?? -Infinity, pick.value));
  }
  const max = Math.max(...best.values());
  const band = all.map(pick => {
    const bpaBase = best.get(pick.id);
    return { ...pick, bpaBase, blocked: pick.blocked ?? (max - bpaBase >= 1.5 ? "BPA 差距" : undefined) };
  });
  const hasRoom = band.some(pick => !pick.blocked && !overflow(pick));
  const ranked = band.map(pick => !pick.blocked && hasRoom && overflow(pick) ? { ...pick, blocked: "守位配額已滿" } : pick)
    .sort((a, b) => Number(Boolean(a.blocked)) - Number(Boolean(b.blocked)) || b.score - a.score || b.value - a.value
      || a.id - b.id || POSITIONS.indexOf(a.role) - POSITIONS.indexOf(b.role));
  const unique = new Map();
  for (const pick of ranked) if (!unique.has(pick.id)) unique.set(pick.id, pick);
  return { board: [...unique.values()], max, depth };
}

function previousPicks(save, models, pool) {
  return save.rounds.flatMap(round => round.ai.map(pick => {
    if (pick.kind) return pick;
    const model = models.get(pick.id) ?? getModel(pool.players[pick.id]);
    const option = model.options.find(option => option.role === pick.role) ?? model.options[0];
    return { ...option, highInjury: model.highInjury, handed: model.handed };
  }));
}

export function doubleThreshold(number, reserve, remaining) {
  if (number <= 10) return 4.2;
  if (number <= 20) return reserve / remaining >= 0.45 ? 3.0 : 3.5;
  return reserve / remaining >= 0.60 ? 2.2 : 2.8;
}

export function chooseGm(save, pool, candidates, limits) {
  const number = save.rounds.length + 1;
  const { models, premium } = draftData(pool);
  const current = previousPicks(save, models, pool);
  const available = candidates.map(card => models.get(card.id));
  const initial = eligibleBoard(available, current, number);
  const first = initial.board[0];
  if (!first || first.blocked) throw new Error("本輪缺乏符合牛棚與 BPA 規則的候選人");
  const remaining = 31 - number, doubles = limits.doubles;
  const premiumLeft = save.order.slice(number).filter(id => premium.has(id)).length;
  const reserved = premiumLeft >= 3 ? 3 : premiumLeft >= 2 ? 2 : 0;
  const threshold = doubleThreshold(number, doubles, remaining);
  const forced = limits.min === 2;
  const secondGroup = initial.board[1]?.group;
  const cap = GM_QUOTAS[secondGroup]?.[1];
  const fillsSame = secondGroup === first.group && cap != null && initial.depth.totals[secondGroup] + 1 >= cap;
  const alternate = fillsSame || (forced && (initial.board[1]?.blocked ?? true))
    ? eligibleBoard(available.filter(model => model.card.id !== first.id), current.concat(first), number) : null;
  const second = alternate?.board[0] ?? initial.board[1];
  const double = limits.max === 2 && (forced || (doubles > reserved && second && !second.blocked && second.score >= threshold));
  if (double && (!second || second.blocked)) throw new Error("本輪必須雙選，但剩餘候選人不符合鐵律");
  const choices = double ? [first, second] : [first];
  const displayed = initial.board.slice(0, 3);
  return { choices, audit: { candidates: displayed, threshold, doubles, remaining, reserved, firstBpa: initial.max, secondBpa: alternate?.max ?? initial.max,
    revisedSecond: alternate && choices[1]?.id !== initial.board[1]?.id ? choices[1] : undefined,
    reason: forced ? "額度等於剩餘輪數" : !doubles ? "雙選額度已用完" : double ? "第二人達門檻"
      : doubles <= reserved ? "為剩餘高戰力球隊保留雙選" : "第二人低於門檻",
    depth: depthStatus(current.concat(choices)), } };
}

export function configureGm(save, pool, config) {
  const players = save.rosters[1].map(id => pool.players[id]);
  const picks = previousPicks(save, draftData(pool).models, pool);
  const replaced = { ...config, lineup: config.lineup.map(row => ({ ...row })), rotation: [...config.rotation] };
  const byId = new Map(players.map(player => [player.id, player]));
  const arms = picks.filter(pick => pick.role === "SP").sort((a, b) => b.value - a.value);
  const durable = arms.filter(pick => pick.durable).slice(0, 2).map(pick => pick.id);
  const other = arms.filter(pick => !durable.includes(pick.id)).map(pick => pick.id);
  replaced.rotation = [...new Set([...durable, ...other.slice(0, 5 - durable.length), ...config.rotation.filter(id => id != null)])].slice(0, 5)
    .sort((a, b) => (arms.find(row => row.id === b)?.value ?? -Infinity) - (arms.find(row => row.id === a)?.value ?? -Infinity) || a - b);
  while (replaced.rotation.length < 5) replaced.rotation.push(null);
  const late = picks.filter(row => row.role === "RP" && !replaced.rotation.includes(row.id)).sort((a, b) => a.fip - b.fip);
  if (late.length) replaced.closer = late[0].id;
  const handedness = player => player?.bats === "L" ? "L" : player?.bats === "S" ? "S" : "R";
  for (const hand of ["L", "R"]) {
    let team = replaced.lineup.filter(row => row.id != null && handedness(byId.get(row.id)) === hand);
    while (team.length > 6) {
      const used = new Set(replaced.lineup.map(row => row.id));
      const replacements = team.flatMap(row => players.filter(player => canField(player, row.position) && !used.has(player.id)
        && handedness(player) !== hand).map(player => {
        const defense = player.draftRating.defense[row.position] ?? 0;
        const original = byId.get(row.id);
        const loss = original.draftRating.hitter.score + (original.draftRating.defense[row.position] ?? 0)
          - player.draftRating.hitter.score - defense;
        return { row, player, loss };
      })).sort((a, b) => a.loss - b.loss || a.player.id - b.player.id);
      if (!replacements.length) break;
      replacements[0].row.id = replacements[0].player.id;
      team = replaced.lineup.filter(row => row.id != null && handedness(byId.get(row.id)) === hand);
    }
  }
  replaced.bench = players.map(row => row.id).filter(id => !replaced.lineup.some(slot => slot.id === id));
  return replaced;
}
