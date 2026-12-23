import { callupInfo } from "./callups.js";
import { POSITIONS, clamp } from "./model.js";
import { battingValue, eligibleLineup, pitchingValue, positionValue, starterDepth } from "./draft.js";
import { canField, fieldingValue, positionFit } from "./fielding.js?v=36";
import { canStart, pitcherUsage, pitchingRoom } from "./pitching-roles.js";
import { RATING_POINTS } from "./rating.js";

export function recentLoad(usage, day) {
  return (usage?.pitches ?? []).reduce((load, [date, pitches]) => {
    const age = day - date;
    return load + pitches * ([0, 0.68, 0.33, 0.14][age] ?? 0);
  }, 0);
}

export function pitcherFatigue(usage, day, pitches, starter) {
  return clamp(Math.max(0, pitches - (starter ? 67 : 15)) / 90 + recentLoad(usage, day) / 135, 0, 0.65);
}

const byAbility = (players, ability) => [...players].sort((a, b) => ability(b) - ability(a) || a.id - b.id);
const well = (usage, day, id) => (usage[id]?.until ?? -1) <= day;

function orderPitchers(players, preferred) {
  if (!preferred?.length) return players;
  const rank = new Map([...new Set(preferred)].map((id, index) => [id, index]));
  return [...players].sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
}

function pitchingPreference(config, club) {
  const callups = club.opening?.length ? config.pitcherCallups ?? [] : [];
  const active = config.openingRoster?.pitchers ?? (callups.length ? club.opening : []);
  return [...active, ...callups];
}

export function restingReliever(row, day) {
  const yesterday = row?.pitches?.find(([date]) => date === day - 1);
  return Boolean(yesterday && (yesterday[1] > 25 || row.pitches.some(([date]) => date === day - 2)));
}

export function catcherLimits(player) {
  const tier = player.draftRating?.risk ?? player.durability?.tier ?? 2;
  const games = [0, 125, 115, 105][tier];
  return { games, outs: games * 27, inRow: tier === 1 ? 4 : 3 };
}

export function catcherRest(player, row, day, postseason) {
  const limits = catcherLimits(player);
  const days = (row?.catchDays ?? []).filter(date => day - date <= 14);
  const heavy = !postseason && ((row?.caught ?? 0) >= limits.games || (row?.catcherOuts ?? 0) >= limits.outs);
  const consecutive = limits.inRow - Number(heavy);
  return days.length >= 11 || days.filter(date => day - date <= 7).length >= 6
    || (days.length >= consecutive && days.at(-consecutive) === day - consecutive);
}

export function leagueStarter(ids, config, pool, usage, scheduled, side) {
  const club = scheduled.clubs[side];
  const rotation = config.rotation.slice(0, scheduled.postseason ? 4 : 5);
  const offset = config.chosen || scheduled.postseason ? 0 : club.games % rotation.length;
  const rotated = rotation.slice(offset).concat(rotation.slice(0, offset));
  const arms = orderPitchers(starterDepth(ids.filter(id => !config.openingRoster?.hitters.includes(id)).map(id => pool.players[id])),
    pitchingPreference(config, club));
  const rested = player => (!config.depth || ['auto','SW','SP',undefined].includes(config.depth.role[player.id])) && well(usage, scheduled.day, player.id) && scheduled.day - (usage[player.id]?.lastStart ?? -10) >= (config.shortRest ? 4 : 5)
    && !restingReliever(usage[player.id], scheduled.day)
    && pitchingRoom(player, usage[player.id], { starter: true, postseason: scheduled.postseason }) >= 3;
  const starter = [...new Set([...rotated, ...arms.map(player => player.id)])]
    .find(id => canStart(pool.players[id]) && rested(pool.players[id]))
    ?? scheduled.callUp?.(side, "SP", rested)?.id
    ?? (config.emergencyStarter != null && well(usage, scheduled.day, config.emergencyStarter) ? config.emergencyStarter : null);
  if (starter == null) throw new Error(club.name + "沒有可用先發投手，且已用盡合資格的新秀");
  const expected = rotated[0] ?? starter;
  return { starter, expected, rotation: rotation.filter(id => canStart(pool.players[id])) };
}

function rankedCallup(pool, scheduled, side, role, reasons, ready) {
  const player = scheduled.callUp?.(side, role, ready);
  if (player) reasons[player.id] = "40 人名單外新秀遞補 · " + callupInfo(pool, player.id, role);
  return player;
}

function fillRoster(pool, scheduled, side, active, pitchers, limit, pitchingLimit, usage, reasons) {
  while (active.size < limit) {
    const player = (pitchers.size < pitchingLimit
      ? rankedCallup(pool, scheduled, side, "RP", reasons, player => well(usage, scheduled.day, player.id)
        && pitchingRoom(player, usage[player.id], { starter: false, postseason: scheduled.postseason }) >= 2)
      : null) ?? rankedCallup(pool, scheduled, side, "DH", reasons, player => well(usage, scheduled.day, player.id));
    if (!player) break;
    if (player.roles.includes("pitching") && player.position !== "TWP") pitchers.add(player.id);
    active.add(player.id);
  }
}

function completeLineup(lineup, pool, scheduled, side, eligible, reasons) {
  for (const slot of lineup) {
    if (slot.id != null) continue;
    const player = rankedCallup(pool, scheduled, side, slot.position, reasons, player => eligible(player, slot.position));
    if (!player) throw new Error((scheduled.clubs?.[side].name ?? "本隊") + "缺少可用的 " + slot.position + "，且已用盡合資格的新秀");
    slot.id = player.id;
  }
  return lineup;
}

function bestLineup(players, preferred, eligible, { required = new Set(), dynastyBats, dynastyPositions, designatedHitter = battingValue, value = fieldingValue } = {}) {
  const slots = preferred.length;
  const states = 1 << slots;
  const filled = new Uint8Array(states);
  const retained = new Uint16Array(states);
  const projected = new Float64Array(states).fill(-Infinity);
  const hitting = new Float64Array(states);
  const continuity = new Uint8Array(states);
  const assignments = new Uint16Array(states * slots);
  const incumbent = new Set(preferred.map(row => row.id));
  projected[0] = 0;
  for (let mask = 1; mask < states; mask++) filled[mask] = filled[mask >> 1] + (mask & 1);
  const better = (mask, keep, runs, bat, same) => {
    if (keep !== retained[mask]) return keep > retained[mask];
    if (Math.abs(runs - projected[mask]) > 1e-9) return runs > projected[mask];
    if (bat !== hitting[mask]) return bat > hitting[mask];
    return same > continuity[mask];
  };

  let best = 0;
  for (const [index, player] of players.entries()) {
    const keep = dynastyBats?.get(player.id) ?? Number(required.has(player.id));
    const starter = incumbent.has(player.id) ? slots + 1 : 0;
    const options = preferred.flatMap(({ position, id }, slot) => eligible(player, position) ? [{
      // Maximize legal assignments before development priorities (at most 9 x 20).
      fixed: dynastyPositions?.[player.id] === position ? 200 : 0,
      bit: 1 << slot, slot, runs: position === "DH" ? 0 : value(player, position), same: starter + Number(id === player.id),
      bat: position === "DH" ? designatedHitter(player) : 0,
    }] : []);
    // Visit larger masks first so this player can only be added once to each lineup.
    for (let mask = states - 2; mask >= 0; mask--) {
      if (projected[mask] === -Infinity) continue;
      for (const option of options) {
        if (mask & option.bit) continue;
        const next = mask | option.bit;
        const nextKeep = retained[mask] + keep + option.fixed;
        const nextRuns = projected[mask] + option.runs;
        const nextBat = hitting[mask] + option.bat;
        const nextSame = continuity[mask] + option.same;
        if (!better(next, nextKeep, nextRuns, nextBat, nextSame)) continue;
        if (filled[next] > filled[best] || (filled[next] === filled[best] && better(best, nextKeep, nextRuns, nextBat, nextSame))) best = next;
        retained[next] = nextKeep;
        projected[next] = nextRuns;
        hitting[next] = nextBat;
        continuity[next] = nextSame;
        assignments.copyWithin(next * slots, mask * slots, (mask + 1) * slots);
        assignments[next * slots + option.slot] = index;
      }
    }
  }
  return preferred.map(({ position }, slot) => ({ position,
    id: best & (1 << slot) ? players[assignments[best * slots + slot]].id : null }));
}

const defenseInjuryReason = "傷病遞補，依全隊預估 DRS 排陣";
const dhReason = "依對位打擊能力安排 DH";

function recruitForGap(lineup, pool, scheduled, side, eligible, reasons, available = () => true) {
  const gaps = lineup.filter(row => row.id == null);
  for (const { position } of gaps) {
    const recruit = rankedCallup(pool, scheduled, side, position, reasons,
      player => available(player) && eligible(player, position));
    if (recruit) return recruit;
    // Moving someone into this opening can make their former position the one a prospect fills.
    for (const row of lineup) {
      if (!gaps.includes(row) && eligible(pool.players[row.id], position)) gaps.push(row);
    }
  }
  return null;
}

function lineupWithCallups(players, preferred, pool, scheduled, side, eligible, reasons, scoring, registered = players) {
  let lineup = bestLineup(registered, preferred, eligible, scoring);
  if (registered !== players && lineup.some(row => row.id == null)) lineup = bestLineup(players, preferred, eligible, scoring);
  let gap = lineup.find(row => row.id == null);
  while (gap) {
    const recruit = recruitForGap(lineup, pool, scheduled, side, eligible, reasons,
      player => !players.some(row => row.id === player.id));
    if (!recruit && scoring.emergency) return scoring.emergency(lineup);
    if (!recruit) throw new Error((scheduled.clubs?.[side].name ?? "本隊") + "缺少可用的 " + gap.position + "，且已用盡合資格的新秀");
    players = players.concat(recruit);
    lineup = bestLineup(players, preferred, eligible, scoring);
    gap = lineup.find(row => row.id == null);
  }
  return lineup;
}

function keepBattingOrder(lineup, plan) {
  const byId = new Map(lineup.map(row => [row.id, row]));
  const planned = new Set(plan.map(row => row.id));
  const replacements = lineup.filter(row => !planned.has(row.id)).values();
  return plan.map(row => byId.get(row.id) ?? replacements.next().value);
}

const matchupBatting = (player, hand) => player.draftRating?.hitter[hand] ?? battingValue(player);
const matchupRuns = (player, hand) => player.draftRating ? (matchupBatting(player, hand) - 100) * RATING_POINTS.battingWrc
  : matchupBatting(player, hand) - 50;

function manualLeagueLineup(hitters, battingPlan, eligible, opening, hand) {
  const reserved = new Set(battingPlan.filter(slot => hitters.some(player =>
    player.id === slot.id && eligible(player, slot.position))).map(slot => slot.id));
  const assigned = new Set();
  const initial = [];
  for (const position of ["C", "SS", "CF", "2B", "3B", "RF", "LF", "1B", "DH"]) {
    const planned = battingPlan.find(slot => slot.position === position);
    if (position === "DH") {
      initial.push({ position, id: reserved.has(planned?.id) ? planned.id : null });
      continue;
    }
    const options = hitters.filter(player => !assigned.has(player.id) && !reserved.has(player.id) && eligible(player, position));
    const valueFor = player => {
      const score = matchupRuns(player, hand);
      const defense = fieldingValue(player, position);
      return score + defense * 1.25 + (planned?.id === player.id ? 8 : 0) + (opening.includes(player.id) ? 3 : 0)
        + (position === "C" && (player.draftRating?.field.includes(position) || player.position === "C") ? 22 : 0);
    };
    const id = reserved.has(planned?.id) ? planned.id : byAbility(options, valueFor)[0]?.id ?? null;
    if (id != null) assigned.add(id);
    initial.push({ position, id });
  }
  return eligibleLineup(hitters, initial, eligible, player => matchupBatting(player, hand));
}

function automaticLineupValue(hitters, usage, day, hand) {
  const batting = new Map(hitters.map(player => {
    const recentStarts = (usage[player.id]?.starts ?? []).filter(start => day - start < 12).length;
    return [player.id, matchupRuns(player, hand) - Math.max(0, recentStarts - 7) * 3];
  }));
  return (player, position) => (batting.get(player.id) ?? matchupRuns(player, hand)) + fieldingValue(player, position) * 0.85;
}

const atReliefCap = (row, scheduled) => !scheduled.postseason && (row?.reliefGames ?? 0) >= 75;

// Keep yesterday's pure-relief slots between games. Rotation, closer, injured
// replacements and two-way players stay under the normal roster rules.
function shuttleRelievers(active, club, pool, usage, day, closer, ready, reasons) {
  const pure = id => {
    const p = pool.players[id];
    return id !== closer && p.roles.length === 1 && p.roles.includes("pitching") && !canStart(p);
  };
  const slots = [...active].filter(id => club.roster.includes(id) && pure(id));
  const previous = club.previousActive.filter(id => club.roster.includes(id) && pure(id) && ready(id));
  const retained = [...new Set([...previous, ...slots])].slice(0, slots.length);
  for (const id of slots) active.delete(id);
  for (const id of retained) active.add(id);

  const load = id => recentLoad(usage[id], day) + (restingReliever(usage[id], day) ? 30 : 0);
  const tired = retained.filter(id => load(id) >= 10).sort((a,b) => load(b) - load(a));
  if (!tired.length) return;
  const fresh = club.roster.filter(id => pure(id) && !active.has(id) && ready(id) && load(id) === 0)
    .sort((a,b) => (usage[a]?.reliefGames ?? 0) - (usage[b]?.reliefGames ?? 0)
      || pitchingValue(pool.players[b]) - pitchingValue(pool.players[a]));
  for (let i = 0; i < Math.min(2, tired.length, fresh.length); i++) {
    active.delete(tired[i]);
    active.add(fresh[i]);
    reasons[tired[i]] = "牛棚輪調休養";
    reasons[fresh[i]] = "牛棚輪調升上一軍";
  }
}

function leagueFieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand) {
  const { starter, expected, rotation } = start;
  const club = scheduled.clubs[side];
  const players = ids.map(id => pool.players[id]);
  const healthy = players.filter(p => well(usage, scheduled.day, p.id));
  const { openingRoster } = config;
  const pitchingLimit = openingRoster?.pitchers.length ?? 13;
  const hasCallupOrder = config.pitcherCallups?.length && club.opening.length;
  const registeredPitch = openingRoster?.pitchers ?? club.opening;
  const automaticPitch = byAbility(healthy.filter(p => p.roles.includes("pitching")
    && (!openingRoster?.hitters.includes(p.id) || rotation.includes(p.id))), p =>
    pitchingValue(p) + (rotation.includes(p.id) ? 28 : 0) + (club.opening.includes(p.id) ? 6 : 0)
      + (config.priority === p.id ? 26 : 0));
  const pitch = orderPitchers(automaticPitch, pitchingPreference(config, club));
  const rankedRelief = byAbility((club.roster ?? ids).map(id => pool.players[id])
    .filter(p => p.roles.includes("pitching") && !rotation.includes(p.id)
      && (!openingRoster || openingRoster.pitchers.includes(p.id))), p =>
    (p.id === config.closer ? 1000 : 0) + pitchingValue(p));
  const high = new Set(rankedRelief.slice(0, 3).map(p => p.id));
  const ready = (id, asStarter) => well(usage, scheduled.day, id) && pitchingRoom(pool.players[id], usage[id],
    { starter: asStarter, high: high.has(id), postseason: scheduled.postseason }) >= 2;
  const activePitch = new Set([starter]);
  const relay = config.strategy === "bullpen";
  const availableArm = id => ready(id, false) && (!relay || !atReliefCap(usage[id], scheduled))
    && (!hasCallupOrder || registeredPitch.includes(id) || !restingReliever(usage[id], scheduled.day));
  const layout = [...rotation.filter(id => ready(id, true)), ...pitch.map(p => p.id).filter(availableArm)];
  for (const id of layout) {
    if (activePitch.size === pitchingLimit) break;
    activePitch.add(id);
  }

  const reasons = expected === starter ? {} : { [expected]: "先發輪值休息、傷兵或達局數上限" };
  if (relay && !scheduled.postseason && club.games && club.previousActive) {
    shuttleRelievers(activePitch, club, pool, usage, scheduled.day, config.closer, availableArm, reasons);
  }
  const hand = opposingHand === "L" ? "left" : "right";
  const battingPlan = config.platoon?.[hand] ?? config.lineup;
  const hitters = healthy.filter(p => p.roles.includes("hitting")
    && (!activePitch.has(p.id) || p.position === "TWP" || p.id === starter && p.roles.length === 2));
  const canBatAt = (player, position) => canField(player, position) && (position === "DH" || !activePitch.has(player.id));
  const restedCatcher = player => !catcherRest(player, usage[player.id], scheduled.day, scheduled.postseason);
  const haveBackup = hitters.some(player => canBatAt(player, "C") && restedCatcher(player));
  const canCatch = player => !haveBackup || restedCatcher(player);
  const eligible = (player, position) => canBatAt(player, position) && (position !== "C" || canCatch(player));
  const manual = config.manualHands?.includes(hand);
  const preferred = manual ? battingPlan : club.platoon?.[hand] ?? battingPlan;
  const injured = id => id != null && !well(usage, scheduled.day, id);
  const injuredStarter = preferred.some(slot => injured(slot.id)) || (club.lastDay != null
    && players.some(({ id }) => injured(id) && usage[id]?.starts?.at(-1) === club.lastDay));
  const registered = openingRoster && !injuredStarter
    ? new Set([...openingRoster.hitters, ...openingRoster.pitchers, ...(manual && club.games ? battingPlan.map(row => row.id) : [])])
    : null;
  const available = registered ? hitters.filter(player => registered.has(player.id)) : hitters;
  const hitting = player => matchupBatting(player, hand);
  if (!ids.includes(starter)) reasons[starter] = "40 人名單外先發新秀遞補 · " + callupInfo(pool, starter, "SP");
  const manualDH = manual ? battingPlan.find(slot => slot.position === "DH")?.id : null;
  const scoring = {
    dynastyBats: config.dynastyBats,
    dynastyPositions: config.dynastyPositions,
    designatedHitter: player => player.id === manualDH ? Infinity : hitting(player),
    value: manual && injuredStarter ? fieldingValue : automaticLineupValue(hitters, usage, scheduled.day, hand),
  };
  let lineup;
  if (manual && injuredStarter) {
    // Lock both the player and the slot, including DH. Solve only the empty positions.
    const locked = new Set(battingPlan.filter(slot => hitters.some(player =>
      player.id === slot.id && canBatAt(player, slot.position))).map(slot => slot.id));
    const gaps = battingPlan.filter(slot => !locked.has(slot.id));
    const choices = hitters.filter(player => !locked.has(player.id));
    const availableForGap = player => !locked.has(player.id) && well(usage, scheduled.day, player.id);
    const emergency = partial => {
      const taken = new Set(partial.map(slot => slot.id));
      const unused = player => availableForGap(player) && !taken.has(player.id) && !activePitch.has(player.id);
      for (const slot of partial) {
        if (slot.id != null) continue;
        // Exhaust natural fits before an emergency position change.
        const fits = player => unused(player) && canBatAt(player, slot.position);
        const sub = choices.find(fits) ?? rankedCallup(pool, scheduled, side, slot.position, reasons, fits)
          ?? choices.find(unused) ?? rankedCallup(pool, scheduled, side, "DH", reasons, unused)
          ?? healthy.find(unused);
        if (!sub) throw new Error("可出賽球員與可徵召新秀合計不足九人");
        taken.add(sub.id);
        slot.id = sub.id;
        reasons[sub.id] = "傷兵緊急補位 · " + slot.position;
      }
      return partial;
    };
    const replacements = gaps.length ? lineupWithCallups(choices, gaps, pool, scheduled, side,
      (player, position) => availableForGap(player) && eligible(player, position), reasons, { ...scoring, emergency }) : [];
    lineup = battingPlan.map(slot => locked.has(slot.id) ? { ...slot }
      : replacements.find(row => row.position === slot.position));
  } else if (manual) {
    const order = candidates => manualLeagueLineup(candidates, battingPlan, eligible, club.opening, hand);
    const chosen = order(available);
    lineup = completeLineup(available !== hitters && chosen.some(row => row.id == null) ? order(hitters) : chosen,
      pool, scheduled, side, eligible, reasons);
  } else {
    lineup = lineupWithCallups(hitters, preferred, pool, scheduled, side, eligible, reasons, scoring, available);
  }
  const assigned = new Set();
  for (const { id, position } of lineup) {
    assigned.add(id);
    const planned = battingPlan.find(slot => slot.position === position)?.id;
    if (planned != null && planned !== id) reasons[planned] = position === "C" && well(usage, scheduled.day, planned)
      && !canCatch(pool.players[planned]) ? "捕手近期蹲捕負荷"
      : position === "DH" ? dhReason : manual ? "手動打線傷病補位" : "左右投對位、守位搭配或近期出賽負荷";
  }
  const active = new Set([...activePitch, ...assigned]);
  const reserves = byAbility(hitters.filter(player => !active.has(player.id)), hitting);
  const backupCatcher = byAbility(reserves.filter(player => eligible(player, "C")), player => fieldingValue(player, "C") + matchupRuns(player, hand))[0];
  const reserveIds = new Set(reserves.map(player => player.id));
  const benchOrder = openingRoster?.hitters ?? [];
  for (const id of [...benchOrder, backupCatcher?.id, config.priority, ...reserves.map(player => player.id)]) {
    if (active.size >= 26) break;
    if (reserveIds.has(id)) active.add(id);
  }
  fillRoster(pool, scheduled, side, active, activePitch, 26, pitchingLimit, usage, reasons);
  const powerOrder = byAbility(lineup.map(row => pool.players[row.id]), hitting);
  const same = lineup.every(row => battingPlan.find(slot => slot.position === row.position)?.id === row.id);
  const order = same || manual ? battingPlan.map(row => lineup.find(slot => slot.position === row.position))
      : [1, 0, 3, 2, 4, 5, 6, 7, 8].map(i => lineup.find(row => row.id === powerOrder[i].id));
  if(config.batOrder?.length){
    const pos=id=>config.batOrder.includes(id)?config.batOrder.indexOf(id):99;
    order.sort((a,b)=>pos(a.id)-pos(b.id))
  }
  const used = new Set([starter, ...assigned]);
  const appearances = [...new Set([...ids, ...active])].map(id => ({ id,
    status: !well(usage, scheduled.day, id) ? "unavailable" : used.has(id) ? "starter" : active.has(id) ? "bench" : "reserve",
    reason: reasons[id] ?? (active.has(id) ? "當日 26 人名單" : "小聯盟待命"),
  }));
  return { side, ids, active, lineup: order, original: order.map(slot => ({ ...slot })), expected, starter, pitcher: starter, used,
    appearances, reasons, order: 0, bench: [...new Set([...config.bench, ...active])], closer: config.closer, rotation,
    limit: 26, pitchingLimit: 13, platoon: opposingHand, high, activePitch, strategy: config.strategy,
    assign: config.assignment, locked: config.depth?.role, pitchLimit:config.limit, dynastyPen: config.dynastyPen, manualPitching: Boolean(openingRoster), pitcherCallups: config.pitcherCallups,
    pitching: [{ id: starter, pitches: 0, outs: 0, bf: 0, entry: null }], injured: new Set(), removed: new Set(),
    hitters: new Set(assigned), abs: 2, reviews: 1 };
}

export function fieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand) {
  if (scheduled.clubs) return leagueFieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand);
  const healthy = ids.map(id => pool.players[id]).filter(player => well(usage, scheduled.day, player.id));
  const rotation = [...config.rotation.slice((scheduled.number - 1) % 5), ...config.rotation.slice(0, (scheduled.number - 1) % 5)];
  const expected = rotation[0];
  const healthyIds = new Set(healthy.map(player => player.id));
  const rested = id => scheduled.day - (usage[id]?.lastStart ?? -99) >= 5;
  const starterRoom = id => rested(id) && canStart(pool.players[id]) && well(usage, scheduled.day, id)
    && pitchingRoom(pool.players[id], usage[id], { starter: true }) >= 3;
  const pitcherList = byAbility(healthy.filter(player => player.roles.includes("pitching")), p => pitchingValue(p, true));
  const candidates = [...rotation, ...pitcherList.map(player => player.id)];
  const reasons = {};
  const starter = candidates.find(id => starterRoom(id) && recentLoad(usage[id], scheduled.day) < 48) ?? candidates.find(starterRoom)
    ?? rankedCallup(pool, scheduled, side, "SP", reasons, player => starterRoom(player.id))?.id;
  if (starter == null) throw new Error("沒有可用先發投手，且已用盡合資格的新秀");
  if (expected != null && expected !== starter) reasons[expected] = healthyIds.has(expected) ? "先發輪值休息或近期用球限制" : "傷病";
  const battingPool = healthy.filter(player => player.id !== starter || player.position === "TWP");
  const plan = config.lineup.map(slot => {
    if (slot.id == null || !healthyIds.has(slot.id)) return slot;
    const workload = (usage[slot.id]?.starts ?? []).filter(day => scheduled.day - day <= 11).length;
    const canRest = scheduled.number % 3 === 0 && workload >= 10 && pool.players[slot.id].hitting.ability < 90
      && battingPool.some(player => canField(player, slot.position) && !config.lineup.some(row => row.id === player.id));
    return { ...slot, id: canRest || slot.id === starter && slot.position !== "DH" ? null : slot.id };
  });
  const injuredStarter = config.lineup.some(slot => slot.id != null && !healthyIds.has(slot.id));
  const eligible = (player, position) => canField(player, position) && (position === "DH" || player.id !== starter);
  const hand = opposingHand === "L" ? "left" : opposingHand === "R" ? "right" : "projection";
  const hitting = player => matchupBatting(player, hand);
  const lineup = injuredStarter
    ? keepBattingOrder(lineupWithCallups(battingPool, plan, pool, scheduled, side, eligible, reasons, { designatedHitter: hitting }), config.lineup)
    : completeLineup(eligibleLineup(battingPool, plan, eligible, hitting), pool, scheduled, side, eligible, reasons);
  for (const planned of config.lineup) {
    if (planned.id != null && !lineup.some(slot => slot.position === planned.position && slot.id === planned.id)) {
      reasons[planned.id] = planned.position === "DH" ? dhReason : injuredStarter ? defenseInjuryReason : "輪休或守位調度";
    }
  }

  const september = scheduled.date.slice(5, 7) >= "09";
  const limit = september ? 28 : 26;
  const pitchingLimit = september ? 14 : 13;
  const active = new Set([starter, ...lineup.map(slot => slot.id)]);
  const activePitch = new Set([starter]);
  const reliefRank = byAbility(pitcherList, p => pitchingValue(p) - recentLoad(usage[p.id], scheduled.day) * 0.65);
  for (const id of [...new Set([...rotation, config.closer, ...reliefRank.map(player => player.id)])]) {
    if (activePitch.size >= pitchingLimit || active.size >= limit) break;
    if (!healthyIds.has(id) || !pool.players[id].roles.includes("pitching")) continue;
    if (pitchingRoom(pool.players[id], usage[id], { starter: false }) < 2 && !rotation.includes(id)) continue;
    active.add(id);
    activePitch.add(id);
  }
  for (const id of [...config.bench, ...healthy.map(player => player.id)]) {
    if (active.size >= limit) break;
    if (!healthyIds.has(id) || active.has(id)) continue;
    const player = pool.players[id];
    if (player.roles.includes("pitching") && player.position !== "TWP") continue;
    active.add(id);
  }
  fillRoster(pool, scheduled, side, active, activePitch, limit, pitchingLimit, usage, reasons);

  const used = new Set([starter, ...lineup.map(slot => slot.id)]);
  const appearances = [...new Set([...ids, ...active])].map(id => ({
    id, status: !well(usage, scheduled.day, id) ? "unavailable" : used.has(id) ? "starter" : active.has(id) ? "bench" : "reserve",
    reason: reasons[id] ?? (!well(usage, scheduled.day, id) ? "傷病，預計第 " + (usage[id].until + 1) + " 天可用" :
      used.has(id) ? "" : active.has(id) ? "列入當場替補" : "開賽名單名額／角色安排"),
  }));
  return {
    side, ids, active, lineup, original: lineup.map(slot => ({ ...slot })), expected, starter, pitcher: starter, used,
    appearances, reasons, order: 0, bench: [...new Set([...config.bench, ...active])],
    closer: config.closer, rotation: config.rotation, limit, pitchingLimit, activePitch,
    pitching: [{ id: starter, pitches: 0, outs: 0, bf: 0, entry: null }],
    injured: new Set(), removed: new Set(), hitters: new Set(lineup.map(slot => slot.id)), abs: 2, reviews: 1,
  };
}

export function availableBench(team, pool) {
  return team.bench.filter(id => team.active.has(id) && !team.used.has(id) && !team.injured.has(id))
    .map(id => pool.players[id]);
}

export function canRemovePitcher(arm, inning) {
  return arm.bf >= 3 || inning > (arm.entry?.inning ?? 1);
}

export function chooseReliever(team, pool, usage, scheduled, situation, forced) {
  const last = team.pitching.at(-1);
  if (!situation.injury && !canRemovePitcher(last, situation.inning)) return null;
  const rested = player => recentLoad(usage[player.id], scheduled.day);
  const bench = availableBench(team, pool);
  const relay = team.strategy === "bullpen";
  const room = player => (!relay || !atReliefCap(usage[player.id], scheduled)) && pitchingRoom(player, usage[player.id], {
    starter: false, high: team.high?.has(player.id), postseason: scheduled.postseason,
  }) >= Math.min(2, 3 - situation.outs);
  const natural = bench.filter(player => player.roles.includes("pitching")
    && ((!team.manualPitching && !relay) || team.activePitch.has(player.id)) && room(player));
  const { inning, lead, runners = 0 } = situation;
  const save = inning >= 9 && lead > 0 && (lead <= 3 || lead <= runners + 2);
  const finish = save || inning === 8 && situation.crisis;
  const homeTie = inning >= 9 && lead === 0 && situation.homeTie === true;
  const setup = inning >= 7 && lead >= 0 && lead <= 3;
  const rotation = new Set(team.rotation.slice(0, 5));
  const eligible = player => {
    if (team.locked?.[player.id]==='SP'||rotation.has(player.id)) return false;
    const lastStart = usage[player.id]?.lastStart;
    if (lastStart != null && scheduled.day - lastStart < 5) return false;
    // Rotation membership and actual starts determine relief eligibility.
    if (scheduled.postseason || !scheduled.clubs) return true;
    return !!team.locked?.[player.id] || (usage[player.id]?.seasonStarts ?? 0) < 3;
  };
  const bullpen = natural.filter(eligible);
  // If the designated closer is unavailable, give the next high-leverage arm the save.
  const closer = bullpen.find(p => p.id === team.closer && !restingReliever(usage[p.id], scheduled.day)) ??
    bullpen.find(p => team.high?.has(p.id) && !restingReliever(usage[p.id], scheduled.day));
  const priority = player => {
    const high = team.high?.has(player.id);
    const recent = rested(player);
    const usageCost = recent * (team.strategy === "rest" ? 1.5 : setup ? 0.8 : 1);
    const duty=team.assign;
    const desired=finish||homeTie?'CL':situation.crisis?'FIRE':setup?'SU':Math.abs(lead)>=5?'MOP':inning<=5?'LR':situation.left?'LRP':'MR';
    if(duty?.[desired]===player.id)return 5000;
    if(duty?.CL===player.id||duty?.SU===player.id)return -1000;
    const role = player.id === closer?.id ? (finish ? 100 : homeTie ? 55 : -65)
      : high ? (setup ? (team.strategy === "leverage" ? 32 : 24) : -14)
      : inning < 6 && pitcherUsage(player).longRelief ? 18 : 0;
    // Spread routine work across the pen before anyone reaches the annual cap.
    const games = scheduled.clubs?.[team.side]?.games ?? 0;
    const line = usage[player.id];
    const pace = Math.max(0, (line?.reliefOuts ?? 0) - 1.30 * games);
    const appearances = line?.reliefGames ?? 0;
    const frequent = Math.max(0, appearances - 0.43 * games - 3);
    const penalty = scheduled.postseason ? 0 : 2.5 * frequent + 12 * Math.max(0, appearances - 74);
    const reserveStarter = scheduled.clubs && !scheduled.postseason && !team.manualPitching && canStart(player);
    if (relay) {
      const loadPenalty = scheduled.postseason ? 0 : 4 * Math.max(0, appearances - games * 0.4);
      return pitchingValue(player) + role - recent * 1.8 - loadPenalty - (canStart(player) ? 20 : 0);
    }
    // Dynasty development affects selection only, after checking role, rest and available innings.
    const develop = team.dynastyPen?.has(player.id) && !restingReliever(line, scheduled.day)
      && recent === 0 && !finish && !homeTie && !setup && appearances < 0.42 * games + 2;
    return pitchingValue(player) + (develop ? 110 : 0) + role - usageCost - pace * 0.8 - penalty - (reserveStarter ? 14 : 0);
  };
  const candidates = byAbility(bullpen, priority);
  const restedArm = player => !restingReliever(usage[player.id], scheduled.day);
  const fresh = scheduled.clubs ? candidates.find(restedArm) : candidates[0];
  if (fresh || !forced) return fresh ?? null;
  const unused = player => eligible(player) && !team.active.has(player.id) && !team.used.has(player.id) && !team.injured.has(player.id)
    && well(usage, scheduled.day, player.id);
  const open = availableBench(team, pool).find(player => team.activePitch.has(player.id))?.id
    ?? (team.activePitch.size < team.pitchingLimit ? bench[0]?.id : undefined);
  if (open != null || team.activePitch.size < team.pitchingLimit && team.active.size < team.limit) {
    const depth = team.ids.map(id => pool.players[id])
      .filter(player => player.roles.includes("pitching") && unused(player) && room(player) && restedArm(player));
    const replacement = orderPitchers(byAbility(depth, priority), team.pitcherCallups)[0] ?? (candidates.length ? null
      : rankedCallup(pool, scheduled, team.side, "RP", team.reasons, player => unused(player) && room(player) && restedArm(player)));
    if (replacement) {
      activateReplacement(team, replacement, open, "牛棚用量達上限，遞補登板");
      team.activePitch.add(replacement.id);
      return replacement;
    }
  }
  if (candidates.length) return candidates[0];
  return inning > 9 && (scheduled.postseason || !scheduled.clubs) ? natural.find(player => restedArm(player)
    && scheduled.day - (usage[player.id]?.lastStart ?? -10) >= 3) ?? null : null;
}

function activateReplacement(team, player, open, reason) {
  if (open != null) {
    team.active.delete(open);
    team.activePitch.delete(open);
  }
  team.active.add(player.id);
  team.bench.push(player.id);
  const placement = { id: player.id, status: "bench", reason: team.reasons[player.id] ?? reason };
  const row = team.appearances.find(row => row.id === player.id);
  if (row) Object.assign(row, placement);
  else team.appearances.push(placement);
}

export function injuryReplacement(team, pool, slot, usage, scheduled, { enteringPitcher, opposingHand = team.platoon } = {}) {
  const preferred = team.lineup.map(row => row.id === slot.id ? { ...row, id: null } : row);
  const required = new Set(preferred.filter(row => row.id != null).map(row => row.id));
  const incumbents = [...required].map(id => pool.players[id]);
  const eligible = (player, position) => canField(player, position) && (position === "DH" || player.id !== team.pitcher);
  const available = player => player.id !== enteringPitcher && !team.used.has(player.id) && !team.injured.has(player.id)
    && well(usage, scheduled.day, player.id);
  const hand = opposingHand === "L" ? "left" : opposingHand === "R" ? "right" : "projection";
  const designatedHitter = player => matchupBatting(player, hand);
  const withReplacement = candidates => {
    if (!candidates.length) return null;
    if (slot.position === "DH") {
      const player = byAbility(candidates.filter(player => eligible(player, "DH")), designatedHitter)[0];
      return player ? { player, lineup: preferred.map(row => row.position === "DH" ? { ...row, id: player.id } : row) } : null;
    }
    const lineup = bestLineup(incumbents.concat(candidates), preferred, eligible, { required, designatedHitter });
    if (lineup.some(row => row.id == null) || [...required].some(id => !lineup.some(row => row.id === id))) return null;
    return { lineup, player: pool.players[lineup.find(row => !required.has(row.id)).id] };
  };
  const bench = availableBench(team, pool).filter(available);
  const active = withReplacement(bench);
  if (active) return active;
  const open = bench.find(player => !team.activePitch.has(player.id))?.id ?? bench[0]?.id
    ?? (team.active.has(slot.id) ? slot.id : null);
  if (open == null && team.active.size >= team.limit) return null;
  const depth = team.ids.map(id => pool.players[id]).filter(player => !team.active.has(player.id) && available(player));
  let replacement = withReplacement(depth);
  if (!replacement) {
    const recruit = recruitForGap(preferred, pool, scheduled, team.side, eligible, team.reasons, available);
    if (recruit) replacement = withReplacement([recruit]);
  }
  if (replacement) activateReplacement(team, replacement.player, open, slot.position === "DH" ? dhReason : defenseInjuryReason);
  return replacement;
}

export function eligibleSlot(team, pool, slot, strategy) {
  const players = availableBench(team, pool).filter(player => canField(player, slot.position));
  const ranked = strategy === "runner" ? players.sort((a, b) => b.speed - a.speed)
    : strategy === "field" ? players.sort((a, b) => positionValue(b, slot.position) - positionValue(a, slot.position))
    : players;
  return ranked[0] ?? null;
}

export const positionNotes = {
  "corner-to-center": "角落外野轉中外野，範圍下修",
  "infield-to-first": "內野轉守一壘，套用守備折減",
};

export function positionWarnings(lineup, pool) {
  return lineup.flatMap(({ id, position }) => {
    if (id == null) return [{ id, position, source: "缺位時由合資格新秀遞補" }];
    const fit = positionFit(pool.players[id], position);
    if (fit === "recorded") return [];
    return [{ id, position, source: positionNotes[fit] ?? "相近守位，套用轉換折減" }];
  });
}

export function defenseSlots(team) {
  return Object.fromEntries(POSITIONS.slice(0, -1).map(position => [
    position, team.lineup.find(slot => slot.position === position)?.id,
  ]));
}
