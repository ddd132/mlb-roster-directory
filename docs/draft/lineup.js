import { POSITIONS, clamp } from "./model.js";
import { battingValue, eligibleLineup, pitchingValue, positionValue, starterDepth } from "./draft.js";
import { canField, fieldingValue, positionFit } from "./fielding.js";
import { canStart, pitchingRoom } from "./pitching-roles.js";

export function replacementPlayer(id, position, team, league, index, starts = index < 5) {
  const pitching = position === "P";
  const starter = pitching && starts;
  const report = value => ({ score: value, projection: pitching ? 4.90 : 75, right: pitching ? 5.32 : 75,
    left: pitching ? 5.32 : 75, sample: 0, conversion: 0, starter, role: starter ? "starter" : "relief",
    longRelief: starter, initial: 4.2, inningsCap: null });
  const defense = Object.fromEntries(POSITIONS.map(pos => [pos, { rating: pos === position ? 0 : -25,
    familiar: pos === position, errorRate: pos === position ? 0.022 : 0.056, source: "替補水準" }]));
  const profile = { rates: league, ground: 0.44, metrics: [0, 0], splits: {}, ability: 34, sample: 0, stat: null };
  return { id, team, position, name: "替補" + (pitching ? "投手 " + (index + 1) : position),
    replacement: true, roles: [pitching ? "pitching" : "hitting"], bats: "R", throws: "R", speed: 26,
    pitching: profile, hitting: profile, defense, pitchMix: { FF: 49, SI: 10, SL: 20, CH: 13, CU: 8 }, pitchContact: {},
    draftRating: { pitcher: report(32), hitter: report(35.5), field: [position], risk: 2, catcher: 0,
      defense: Object.fromEntries(POSITIONS.map(pos => [pos, pos === position ? 0 : -16])) } };
}

export function withClassicReserves(pool) {
  if (pool.classicReserves) return pool;
  const players = { ...pool.players };
  const classicReserves = [0, 1].map(side => {
    const hitters = [], pitchers = [];
    const positions = [...Array(23).fill("P"), ...POSITIONS, "C", "DH"];
    for (const [index, position] of positions.entries()) {
      const id = -4_000_000 - 48 * side - index;
      players[id] = replacementPlayer(id, position, side, pool.league, index, index < 10);
      (position === "P" ? pitchers : hitters).push(id);
    }
    return { hitters, pitchers: [...pitchers.slice(10), ...pitchers.slice(0, 10)] };
  });
  return { ...pool, players, classicReserves };
}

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

export function restingReliever(row, day) {
  const yesterday = row?.pitches?.find(([date]) => date === day - 1);
  return Boolean(yesterday && (yesterday[1] > 25 || row.pitches.some(([date]) => date === day - 2)));
}

export function catcherLimits(player) {
  const tier = player.draftRating?.risk ?? 2;
  return { games: [0, 115, 110, 105][tier], outs: [0, 3000, 2925, 2850][tier], inRow: tier === 1 ? 4 : 3 };
}

export function leagueStarter(ids, config, pool, usage, scheduled, side) {
  const club = scheduled.clubs[side];
  const reserves = club.reservePitch.filter(id => canStart(pool.players[id]));
  const openSlots = [...reserves];
  const rotation = config.rotation.slice(0, scheduled.postseason ? 4 : 5)
    .map(id => canStart(pool.players[id]) ? id : openSlots.shift());
  const offset = club.games % rotation.length;
  const rotated = rotation.slice(offset).concat(rotation.slice(0, offset));
  const arms = starterDepth(ids.map(id => pool.players[id]));
  const rested = id => well(usage, scheduled.day, id) && scheduled.day - (usage[id]?.lastStart ?? -10) >= 5
    && !restingReliever(usage[id], scheduled.day)
    && pitchingRoom(pool.players[id], usage[id], { starter: true, postseason: scheduled.postseason }) >= 3;
  const starter = [...new Set([...rotated, ...arms.map(player => player.id), ...reserves])]
    .find(id => canStart(pool.players[id]) && rested(id));
  if (starter == null) throw new Error("可用先發及緊急遞補投手皆已用完");
  return { starter, expected: rotated[0] ?? starter, rotation: rotation.filter(id => id != null) };
}

function leagueFieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand) {
  const { starter, expected, rotation } = start;
  const club = scheduled.clubs[side];
  const players = ids.map(id => pool.players[id]);
  const healthy = players.filter(p => well(usage, scheduled.day, p.id));
  const pitch = byAbility(healthy.filter(p => p.roles.includes("pitching")), p =>
    pitchingValue(p) + (rotation.includes(p.id) ? 28 : 0) + (club.opening.includes(p.id) ? 6 : 0)
      + (config.priority === p.id ? 26 : 0));
  const rankedRelief = byAbility(players.filter(p => p.roles.includes("pitching") && !rotation.includes(p.id)), p =>
    (p.id === config.closer ? 1000 : 0) + pitchingValue(p));
  const high = new Set(rankedRelief.slice(0, 3).map(p => p.id));
  const ready = (id, asStarter) => well(usage, scheduled.day, id) && pitchingRoom(pool.players[id], usage[id],
    { starter: asStarter, high: high.has(id), postseason: scheduled.postseason }) >= 2;
  const activePitch = new Set([starter]);
  const layout = [...rotation.filter(id => ready(id, true)), ...pitch.map(p => p.id).filter(id => ready(id, false)),
    ...club.reservePitch.filter(id => ready(id, false))];
  for (const id of layout) {
    if (activePitch.size === 13) break;
    activePitch.add(id);
  }

  const hand = opposingHand === "L" ? "left" : "right";
  const battingPlan = config.platoon?.[hand] ?? config.lineup;
  const hitters = healthy.filter(p => p.roles.includes("hitting")
    && (!activePitch.has(p.id) || p.position === "TWP" || p.id === starter && p.roles.length === 2));
  const canBatAt = (player, position) => canField(player, position) && (position === "DH" || !activePitch.has(player.id));
  const canCatch = player => {
    const row = usage[player.id], limits = catcherLimits(player);
    return (row?.caught ?? 0) < limits.games && (row?.catcherOuts ?? 0) < limits.outs - 27
      && (row?.lastCaught !== club.games - 1 || (row?.caughtInRow ?? 0) < limits.inRow);
  };
  const manual = config.manualHands?.includes(hand);
  const reserved = new Set(manual ? battingPlan.filter(slot => hitters.some(player =>
    player.id === slot.id && canBatAt(player, slot.position) && (slot.position !== "C" || canCatch(player)))).map(slot => slot.id) : []);
  const assigned = new Set();
  const reasons = expected === starter ? {} : { [expected]: "先發輪值休息、傷兵或達局數上限" };
  const lineup = [];
  for (const position of ["C", "SS", "CF", "2B", "3B", "RF", "LF", "1B", "DH"]) {
    const planned = battingPlan.find(slot => slot.position === position);
    const options = hitters.filter(player => !assigned.has(player.id) && !reserved.has(player.id) && canBatAt(player, position)
      && (position !== "C" || canCatch(player)));
    const valueFor = player => {
      const score = player.draftRating ? (player.draftRating.hitter[hand] - 100) * 0.58 : battingValue(player) - 50;
      const defense = fieldingValue(player, position);
      return score + defense * 1.25 + (planned?.id === player.id ? 8 : 0) + (club.opening.includes(player.id) ? 3 : 0)
        + (position === "C" && (player.draftRating?.field.includes(position) || player.position === "C") ? 22 : 0);
    };
    const id = (reserved.has(planned?.id) ? planned.id : byAbility(options, valueFor)[0]?.id)
      ?? club.reserveHit.find(id => !assigned.has(id) && pool.players[id].position === position
        && (position !== "C" || canCatch(pool.players[id])));
    if (id == null) throw new Error("可用野手及緊急遞補野手皆已用完");
    if (planned?.id != null && planned.id !== id) reasons[planned.id] = position === "C" && well(usage, scheduled.day, planned.id)
      && !options.some(player => player.id === planned.id) ? "捕手連蹲或整季局數限制" : "左右投對位、傷兵或守位調度";
    assigned.add(id);
    lineup.push({ position, id });
  }
  const active = new Set([...activePitch, ...assigned]);
  for (const id of [config.priority, ...config.bench, ...hitters.map(p => p.id), ...club.reserveHit]) {
    if (active.size >= 26) break;
    if ((!hitters.some(p => p.id === id) && !club.reserveHit.includes(id)) || active.has(id)) continue;
    active.add(id);
  }
  const powerOrder = byAbility(lineup.map(row => pool.players[row.id]), p =>
    p.draftRating?.hitter[hand] ?? battingValue(p));
  const same = lineup.every(row => battingPlan.find(slot => slot.position === row.position)?.id === row.id);
  const order = same || manual ? battingPlan.map(row => lineup.find(slot => slot.position === row.position)) : [1, 0, 3, 2, 4, 5, 6, 7, 8]
    .map(i => lineup.find(row => row.id === powerOrder[i].id));
  const used = new Set([starter, ...assigned]);
  const appearances = [...new Set([...ids, ...active])].map(id => ({ id,
    status: !well(usage, scheduled.day, id) ? "unavailable" : used.has(id) ? "starter" : active.has(id) ? "bench" : "reserve",
    reason: reasons[id] ?? (pool.players[id].replacement ? "替補水準遞補" : active.has(id) ? "當日 26 人名單" : "3A 待命"),
  }));
  return { side, ids, active, lineup: order, original: order.map(slot => ({ ...slot })), expected, starter, pitcher: starter, used,
    appearances, reasons, order: 0, bench: [...new Set([...config.bench, ...active])], closer: config.closer, rotation,
    limit: 26, platoon: opposingHand, high, activePitch, strategy: config.strategy,
    pitching: [{ id: starter, pitches: 0, outs: 0, bf: 0, entry: null }], injured: new Set(), removed: new Set(),
    hitters: new Set(assigned), abs: 2, reviews: 1 };
}

export function fieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand) {
  if (scheduled.clubs) return leagueFieldTeam(ids, config, pool, usage, scheduled, side, start, opposingHand);
  pool = withClassicReserves(pool);
  const reserves = pool.classicReserves[side];
  const healthy = ids.map(id => pool.players[id]).filter(player => well(usage, scheduled.day, player.id));
  const rotation = [...config.rotation.slice((scheduled.number - 1) % 5), ...config.rotation.slice(0, (scheduled.number - 1) % 5)];
  const expected = rotation[0];
  const healthyIds = new Set(healthy.map(player => player.id));
  const rested = id => scheduled.day - (usage[id]?.lastStart ?? -99) >= 5;
  const starterRoom = id => rested(id) && canStart(pool.players[id]) && well(usage, scheduled.day, id)
    && pitchingRoom(pool.players[id], usage[id], { starter: true }) >= 3;
  const pitcherList = byAbility(healthy.filter(player => player.roles.includes("pitching")), p => pitchingValue(p, true));
  const candidates = [...rotation, ...pitcherList.map(player => player.id), ...reserves.pitchers];
  const starter = candidates.find(id => starterRoom(id) && recentLoad(usage[id], scheduled.day) < 48) ?? candidates.find(starterRoom);
  if (starter == null) throw new Error("先發及遞補投手皆已用完");

  const reasons = {};
  if (expected != null && expected !== starter) reasons[expected] = healthyIds.has(expected) ? "先發輪值休息或近期用球限制" : "傷病";
  const battingPool = healthy.filter(player => player.id !== starter || player.position === "TWP");
  const plan = config.lineup.map(slot => {
    if (slot.id == null || !healthyIds.has(slot.id)) return slot;
    const workload = (usage[slot.id]?.starts ?? []).filter(day => scheduled.day - day <= 11).length;
    const canRest = scheduled.number % 3 === 0 && workload >= 10 && pool.players[slot.id].hitting.ability < 90
      && battingPool.some(player => canField(player, slot.position) && !config.lineup.some(row => row.id === player.id));
    return { ...slot, id: canRest || slot.id === starter && slot.position !== "DH" ? null : slot.id };
  });
  const lineup = eligibleLineup(battingPool, plan).map((slot, index) => {
    const id = slot.id ?? reserves.hitters.find(id => pool.players[id].position === slot.position && well(usage, scheduled.day, id));
    const planned = config.lineup[index].id;
    if (planned != null && id !== planned) reasons[planned] = healthyIds.has(planned) ? "輪休或守位調度" : "傷病";
    return { ...slot, id };
  });

  const september = scheduled.date.slice(5, 7) >= "09";
  const limit = september ? 28 : 26;
  const pitchingLimit = september ? 14 : 13;
  const active = new Set([starter, ...lineup.map(slot => slot.id)]);
  for (const id of rotation) if (healthyIds.has(id) && active.size < limit && canStart(pool.players[id])) active.add(id);
  if (healthyIds.has(config.closer) && active.size < limit && pool.players[config.closer].roles.includes("pitching")) active.add(config.closer);
  const reliefRank = byAbility(pitcherList, p => pitchingValue(p) - recentLoad(usage[p.id], scheduled.day) * 0.65);
  let pitchers = [...active].filter(id => pool.players[id].roles.includes("pitching") && pool.players[id].position !== "TWP").length;
  for (const player of reliefRank) {
    if (pitchers >= pitchingLimit || active.size >= limit) break;
    if (!active.has(player.id)) {
      active.add(player.id);
      pitchers += player.position !== "TWP" ? 1 : 0;
    }
  }
  for (const id of [...config.bench, ...healthy.map(player => player.id)]) {
    if (active.size >= limit) break;
    if (!healthyIds.has(id) || active.has(id)) continue;
    const player = pool.players[id];
    if (player.roles.includes("pitching") && !player.roles.includes("hitting") && pitchers >= pitchingLimit) continue;
    active.add(id);
    if (player.roles.includes("pitching") && player.position !== "TWP") pitchers++;
  }
  for (const id of [...reserves.pitchers, ...reserves.hitters]) {
    if (active.size >= limit) break;
    if (active.has(id) || !well(usage, scheduled.day, id)) continue;
    const isPitcher = pool.players[id].roles.includes("pitching");
    if (isPitcher && (pitchers >= pitchingLimit || pitchingRoom(pool.players[id], usage[id], { starter: false }) < 2)) continue;
    active.add(id);
    if (isPitcher) pitchers++;
  }

  const used = new Set([starter, ...lineup.map(slot => slot.id)]);
  const appearances = [...new Set([...ids, ...active])].map(id => ({
    id, status: !well(usage, scheduled.day, id) ? "unavailable" : used.has(id) ? "starter" : active.has(id) ? "bench" : "reserve",
    reason: reasons[id] ?? (!well(usage, scheduled.day, id) ? "傷病，預計第 " + (usage[id].until + 1) + " 天可用" :
      used.has(id) ? "" : active.has(id) ? "列入當場替補" : "開賽名單名額／角色安排"),
  }));
  return {
    side, ids, active, lineup, original: lineup.map(slot => ({ ...slot })), expected, starter, pitcher: starter, used,
    appearances, reasons, order: 0, bench: [...new Set([...config.bench, ...active])],
    closer: config.closer, rotation: config.rotation, limit,
    pitching: [{ id: starter, pitches: 0, outs: 0, bf: 0, entry: null }],
    injured: new Set(), removed: new Set(), hitters: new Set(lineup.map(slot => slot.id)), abs: 2, reviews: 1,
  };
}

export function availableBench(team, pool) {
  return team.bench.filter(id => team.active.has(id) && !team.used.has(id) && !team.injured.has(id))
    .map(id => pool.players[id]);
}

export function chooseReliever(team, pool, usage, scheduled, situation, forced) {
  const last = team.pitching.at(-1);
  if (!forced && last.bf < 3 && situation.outs > 0) return null;
  const rested = player => recentLoad(usage[player.id], scheduled.day);
  const bench = availableBench(team, pool);
  const room = player => pitchingRoom(player, usage[player.id], {
    starter: false, high: team.high?.has(player.id), postseason: scheduled.postseason,
  }) >= Math.min(2, 3 - situation.outs);
  const natural = bench.filter(player => player.roles.includes("pitching") && room(player));
  const protect = scheduled.clubs ? situation.inning >= 7 && situation.lead >= 0 && situation.lead <= 3
    : situation.inning >= 8 && situation.lead > 0 && situation.lead <= 3;
  const long = situation.inning < 6;
  const priority = player => pitchingValue(player) - rested(player) * (team.strategy === "rest" ? 1.5 : protect ? 0.8 : 1)
    + (protect && player.id === team.closer ? 24 : 0)
    + (scheduled.clubs && team.high.has(player.id) ? (protect ? team.strategy === "leverage" ? 25 : 14 : Math.abs(situation.lead) > 4 ? -18 : 0) : 0)
    + (long && (player.pitching.stat?.outs ?? 0) > 180 ? 11 : 0)
    - (team.rotation.includes(player.id) ? 19 : 0);
  const candidates = byAbility(natural, priority);
  if (scheduled.clubs) {
    const restedArm = player => !restingReliever(usage[player.id], scheduled.day);
    const fresh = candidates.find(restedArm);
    if (fresh) return fresh;
    if (!forced) return null;
    const pitcherSlot = [...team.activePitch].find(id => !team.used.has(id));
    const open = pitcherSlot ?? (team.activePitch.size < 13 ? bench[0]?.id : undefined);
    if (open != null || team.activePitch.size < 13 && team.active.size < 26) {
      const depth = team.ids.concat(scheduled.clubs[team.side].reservePitch).map(id => pool.players[id])
        .filter(player => player.roles.includes("pitching") && !team.active.has(player.id) && !team.used.has(player.id)
          && !team.injured.has(player.id) && well(usage, scheduled.day, player.id) && room(player) && restedArm(player));
      const replacement = byAbility(depth, priority)[0];
      if (replacement) {
        if (open != null) {
          team.active.delete(open);
          team.activePitch.delete(open);
        }
        team.active.add(replacement.id);
        team.activePitch.add(replacement.id);
        const row = team.appearances.find(row => row.id === replacement.id);
        const placement = { id: replacement.id, status: "bench", reason: "牛棚用量達上限，遞補登板" };
        if (row) Object.assign(row, placement);
        else team.appearances.push(placement);
        return replacement;
      }
    }
    return candidates[0] ?? bench.find(player => !player.roles.includes("pitching") && room(player)) ?? null;
  }
  if (candidates.length) return candidates[0];
  if (!forced) return null;
  const reserve = pool.classicReserves[team.side].pitchers.find(id => !team.used.has(id) && well(usage, scheduled.day, id) && room(pool.players[id]));
  if (reserve == null) return null;
  const open = bench.find(player => player.roles.includes("pitching"))?.id ?? bench[0]?.id;
  if (team.active.size >= team.limit && open == null) return null;
  if (open != null) team.active.delete(open);
  team.active.add(reserve);
  if (!team.appearances.some(row => row.id === reserve)) team.appearances.push({ id: reserve, status: "bench", reason: "投手用量達上限，遞補登板" });
  return pool.players[reserve];
}

export function eligibleSlot(team, pool, slot, strategy) {
  const players = availableBench(team, pool).filter(player => canField(player, slot.position));
  const ranked = strategy === "runner" ? players.sort((a, b) => b.speed - a.speed)
    : strategy === "field" ? players.sort((a, b) => positionValue(b, slot.position) - positionValue(a, slot.position))
    : players;
  return ranked[0] ?? null;
}

export function positionWarnings(lineup, pool) {
  return lineup.flatMap(({ id, position }) => {
    if (id == null) return [{ id, position, source: "由合資格替補遞補" }];
    const fit = positionFit(pool.players[id], position);
    if (fit === "recorded") return [];
    return [{ id, position, source: fit === "corner-to-center" ? "角落外野轉中外野，範圍下修" : "相近守位，套用轉換折減" }];
  });
}

export function defenseSlots(team) {
  return Object.fromEntries(POSITIONS.slice(0, -1).map(position => [
    position, team.lineup.find(slot => slot.position === position)?.id,
  ]));
}
