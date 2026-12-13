import { catcherLimits, catcherRest } from "./lineup.js";
import { POSITIONS, clamp } from "./model.js";
import { BASELINE, gameInjuryChance, injuryRecovery, leagueInjuryRisk, replacement } from "./forecast-talent.js";

// Local to forecasts. Do not change the talent priors used in live games.
export const RUN_ENV = { runs: 4.45, era: 4.15 };
const FIELD_ORDER = ["C", "SS", "CF", "2B", "3B", "RF", "LF", "1B", "DH"];
const BAT_ORDER = [1, 0, 3, 2, 4, 5, 6, 7, 8];
const PLAYER_TEAM = 13;
const PITCH_TEAM = 13;
const rotationCount = 5;
const pickRank = (ranked, limit) => ranked.slice(0, limit);
const distinct = (values) => [...new Set(values)];
const positionReady = (card, position) => card.defense[position]?.penalty <= 3;

function sortWith(players, compare) {
  return [...players].sort((first, second) => compare(first, second) || first.id - second.id);
}

function fieldScore(player, position, hand, planned) {
  const field = player.defense[position];
  return player.bat.vs[hand] * 100 + field.runs * 550
    - (field.penalty >= 12 ? 4 : 0) + (planned === player.id ? 0.95 : 0);
}

function chooseFielders(candidates, hand, plan, allowed = () => true) {
  const chosen = [];
  const seen = new Set();
  for (const position of FIELD_ORDER) {
    const order = candidates[position];
    const player = order.find(card => !seen.has(card.id) && allowed(card, position));
    const card = player ?? replacement(-20 - POSITIONS.indexOf(position), "hitting", position);
    chosen.push({ card, position });
    seen.add(card.id);
  }
  const rank = chosen.toSorted((a, b) => b.card.bat.vs[hand] - a.card.bat.vs[hand] || a.card.id - b.card.id);
  if (plan && plan.length === 9) {
    const chosenMap = new Map(chosen.map(slot => [slot.position, slot]));
    const planned = plan.map(slot => chosenMap.get(slot.position));
    // Keep manual order when it contains the actual players picked against this hand.
    if (planned.every((slot, i) => slot.card.id === plan[i].id)) return planned;
  }
  return BAT_ORDER.map(index => rank[index]);
}

function likelyLineup(batters, config, hand) {
  return Object.fromEntries(FIELD_ORDER.map(position => {
    const planned = config.lineup.find(slot => slot.position === position)?.id;
    return [position, sortWith(batters.filter(card => card.fieldable.includes(position)), (a, b) => fieldScore(b, position, hand, planned) - fieldScore(a, position, hand, planned))];
  }));
}

export function rosterBlueprint(ids, config, models) {
  const cards = ids.map(id => models[id]);
  const arms = cards.filter(card => card.roles.includes("pitching"));
  const bats = cards.filter(card => card.roles.includes("hitting"));
  const rankArm = (a, b) => a.pitch.fip - b.pitch.fip;
  const starting = sortWith(arms.filter(card => card.pitch.starter), (a, b) => {
    const plannedA = config.rotation.includes(a.id) ? 0.32 : 0;
    const plannedB = config.rotation.includes(b.id) ? 0.32 : 0;
    return a.pitch.ra9 - b.pitch.ra9 - plannedA + plannedB
      - (a.pitch.starter ? 0.54 : 0) + (b.pitch.starter ? 0.54 : 0);
  });
  const rotation = pickRank(starting, rotationCount);
  const rotationIds = new Set(rotation.map(player => player.id));
  const relief = sortWith(arms.filter(card => !rotationIds.has(card.id)), (a, b) =>
    rankArm(a, b) - (config.closer === a.id ? 0.15 : 0) + (config.closer === b.id ? 0.15 : 0));
  const bullpen = pickRank(relief, PITCH_TEAM - rotation.length);
  const activePitch = rotation.concat(bullpen);
  const assigned = new Set(activePitch.map(player => player.id));
  const eligibleBat = bats.filter(card => !assigned.has(card.id));
  const ranked = sortWith(eligibleBat, (a, b) => b.bat.woba - a.bat.woba);
  const twoWayInPitch = activePitch.filter(card => card.roles.length === 2);
  const candidates = eligibleBat.concat(twoWayInPitch);
  const handLineups = [0, 1].map(hand => chooseFielders(likelyLineup(candidates, config, hand), hand, config.lineup));
  const selected = distinct(handLineups.flatMap(slots => slots.map(slot => slot.card))).filter(card => card.id > 0 && !assigned.has(card.id));
  const activeBat = [];
  // Balance two platoon lineups before assigning the last bench slots.
  for (let i = 0; i < 9; i++) {
    for (const slots of handLineups) {
      const card = slots[i].card;
      if (selected.includes(card) && !activeBat.includes(card) && activeBat.length < 11) activeBat.push(card);
    }
  }
  for (const position of ["C", "SS"]) {
    if (activeBat.filter(card => positionReady(card, position)).length < 2) {
      const help = ranked.find(card => !activeBat.includes(card) && positionReady(card, position));
      if (help && activeBat.length < PLAYER_TEAM) activeBat.push(help);
    }
  }
  for (const card of ranked) if (activeBat.length < PLAYER_TEAM && !activeBat.includes(card)) activeBat.push(card);
  const opening = new Set([...activeBat, ...activePitch].map(card => card.id));
  const deepBats = ranked.filter(player => !opening.has(player.id));
  const deepArms = starting.filter(player => !opening.has(player.id));
  const openingReplacement = [PLAYER_TEAM - activeBat.length, PITCH_TEAM - activePitch.length];
  return { cards, config, bats, arms, starting, rotation, relief, bullpen, activePitch, activeBat, opening,
    deepBats, deepArms, openingReplacement,
    highLeverage: new Set(bullpen.slice(0, 3).map(card => card.id)),
    next: [...new Map([...starting, ...relief].map(card => [card.id, card])).values()],
  };
}

function normal(random) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, random()))) * Math.cos(2 * Math.PI * random());
}

function injuryCalendar(card, random, regularEnd, pitcher, playoffDates) {
  const risk = leagueInjuryRisk(card.durability.tier, pitcher, random());
  const share = risk.unavailable;
  const end = playoffDates.at(-1) ?? regularEnd;
  const calendar = new Uint8Array(end + 1);
  const stints = [];
  for (let day = 0; day <= end; day++) {
    if (day > regularEnd && !playoffDates.includes(day)) continue;
    const chance = gameInjuryChance(risk.hazard, 1, true, day > regularEnd);
    if (random() >= chance && (day !== 0 || random() >= share)) continue;
    const { days: length, il: minimum } = injuryRecovery(risk, random);
    const until = day + length;
    calendar.fill(1, day, Math.min(calendar.length, until));
    stints.push({ id: card.id, from: day, to: until, il: minimum });
    day = until - 1;
  }
  return { calendar, stints };
}

export function trialRoster(blueprint, random, regularEnd, playoffDates = []) {
  const states = new Map();
  const stints = [];
  for (const model of blueprint.cards) {
    const field = model.durability.tier;
    const truePitcher = model.roles.includes("pitching") && (!model.roles.includes("hitting") || blueprint.opening.has(model.id));
    const illness = injuryCalendar(model, random, regularEnd, truePitcher, playoffDates);
    stints.push(...illness.stints);
    const batDelta = clamp(normal(random), -2.75, 2.75) * model.bat.sigma;
    const pitchDelta = clamp(normal(random), -2.75, 2.75) * model.pitch.sigma;
    const cap = model.pitch.youngCap;
    const isHigh = blueprint.highLeverage.has(model.id);
    const reliefLimit = !isHigh ? 270 : (field === 1 ? 72 : field === 2 ? 70 : 65) * 3;
    const seasonLimit = model.pitch.starter ? model.pitch.seasonLimit : Math.min(cap ?? 270, reliefLimit);
    const { games: catcherGames, outs: catcherLimit } = catcherLimits(model);
    const state = {
      ...model,
      bat: { ...model.bat, vs: model.bat.vs.map(x => clamp(x + batDelta, 0.21, 0.48)) },
      pitch: { ...model.pitch, fip: clamp(model.pitch.fip + pitchDelta, 1.85, 7.15),
        ra9: clamp(model.pitch.ra9 + pitchDelta * BASELINE.runsPerEarned, 1.95, 7.75) },
      illness: illness.calendar, seasonLimit, reliefLimit,
      catcherLimit: Math.min(3000, catcherLimit), catcherGames: Math.min(115, catcherGames),
      recentPitch: -20, priorPitch: -20, lastStart: -20, recentOuts: 0, consecutive: 0,
      pitched: 0, reliefOuts: 0, catching: 0, caughtGames: 0, lastBat: -20, startsInRow: 0,
      starts: 0, relief: 0, pa: [0, 0], defenseOuts: {}, ilGames: 0,
    };
    states.set(state.id, state);
  }
  const get = rows => rows.map(card => states.get(card.id));
  const batters = get(blueprint.bats);
  const arms = get(blueprint.arms);
  const bench = sortWith(batters, (a, b) => b.bat.woba - a.bat.woba);
  const reliefRank = sortWith(arms, (a, b) => (a.pitch.fip - (a.pitch.starter ? a.pitch.conversion : 0))
    - (b.pitch.fip - (b.pitch.starter ? b.pitch.conversion : 0))
    - (blueprint.config.closer === a.id ? 0.07 : 0) + (blueprint.config.closer === b.id ? 0.07 : 0));
  return {
    blueprint, states, batters, arms, stints, bench, reliefRank,
    rotation: get(blueprint.rotation), starting: get(blueprint.starting),
    pitcherOrder: distinct([...get(blueprint.activePitch), ...get(blueprint.deepArms), ...arms]),
    hitterOrder: distinct([...get(blueprint.activeBat), ...get(blueprint.deepBats), ...bench]),
    lists: [0, 1].map(hand => likelyLineup(batters, blueprint.config, hand)),
    opening: blueprint.opening, lastActive: blueprint.opening,
    games: 0, startingOuts: 0, bullpenOuts: 0, extraTaxOuts: 0, highOuts: 0, highFipSum: 0,
    activated: new Set(), promotion: 0, replacementPA: 0, replacementOuts: 0,
  };
}

export function activeRoster(team, day, postseason = false) {
  const isAllowed = player => !player.illness[day];
  const arms = [];
  for (const card of team.pitcherOrder) {
    if (arms.length >= PITCH_TEAM) break;
    if (isAllowed(card) && (postseason ? card.pitch.youngCap === null || card.pitched < card.seasonLimit
      : card.pitched < card.seasonLimit && (card.pitch.starter || card.reliefOuts < card.reliefLimit))) arms.push(card);
  }
  const used = new Set(arms.map(card => card.id));
  const bats = [];
  for (const card of team.hitterOrder) {
    if (bats.length >= PLAYER_TEAM) break;
    if (isAllowed(card) && !used.has(card.id)) bats.push(card);
  }
  const active = new Set([...bats, ...arms].map(card => card.id));
  const moves = [];
  for (const id of active) {
    if (!team.lastActive.has(id) && !team.opening.has(id)) {
      team.activated.add(id);
      team.promotion++;
      moves.push(id);
    }
  }
  team.lastActive = active;
  return { arms, bats, active, moves, depth: [...active].filter(id => !team.opening.has(id)).length,
    replacements: [PLAYER_TEAM - bats.length, PITCH_TEAM - arms.length] };
}

export function chooseStarter(team, active, day, number, postseason = false) {
  const slots = postseason ? 4 : rotationCount;
  const rotation = team.rotation.slice(0, slots);
  const offset = postseason ? 0 : (number - 1) % slots;
  const preferred = rotation[offset];
  const available = new Set(active.arms.map(card => card.id));
  const allowed = card => available.has(card.id) && day - card.lastStart >= (postseason ? 5 : 4)
    && day - card.recentPitch >= 2
    && (postseason || card.seasonLimit - card.pitched >= 9);
  const starters = distinct(rotation.slice(offset).concat(rotation.slice(0, offset), team.starting));
  const card = starters.find(allowed)
    ?? active.arms.find(card => card.pitch.starter && day - card.lastStart >= (postseason ? 5 : 3) && day - card.recentPitch >= 1
      && (postseason || card.seasonLimit - card.pitched >= 6))
    ?? replacement(-1, "pitching", "SP");
  return { card, preferred, changed: card.id !== preferred?.id };
}

export function planHitting(team, active, hand, pa, fieldOuts, day, close, postseason = false) {
  const rested = card => !catcherRest(card, { catchDays: card.catchDays, caught: card.caughtGames,
    catcherOuts: card.catching }, day, postseason);
  const room = card => postseason || (card.caughtGames < card.catcherGames && card.catching + fieldOuts <= card.catcherLimit);
  const haveBackup = team.lists[hand].C.some(card => active.active.has(card.id) && positionReady(card, "C") && room(card) && rested(card));
  const rawLine = chooseFielders(team.lists[hand], hand, team.blueprint.config.lineup, (card, position) =>
    active.active.has(card.id) && (position !== "C" || (room(card) && (!haveBackup || rested(card)))));
  const occupied = new Set(rawLine.map(slot => slot.card.id));
  const other = team.bench.filter(card => active.active.has(card.id) && !occupied.has(card.id));
  let wraa = 0, bs = 0, defense = 0, defenseLoss = 0, pinch = 0, replacementPA = 0;
  const catcher = { framing: 0, blocking: 0, throwing: 0 };
  const evidence = [];
  for (const [index, slot] of rawLine.entries()) {
    const { card, position } = slot;
    const turns = Math.floor(pa / 9) + (index < pa % 9 ? 1 : 0);
    const tired = day - card.lastBat === 1 && card.startsInRow >= 6 ? Math.min(0.012, (card.startsInRow - 5) * 0.0018) : 0;
    const reserve = close && !postseason && index >= 5
      ? other.find(candidate => candidate.fieldable.includes(position) && candidate.bat.vs[1 - hand] - card.bat.vs[1 - hand] >= 0.033) : null;
    const touch = reserve && pinch < 2 ? 1 : 0;
    const realPA = turns - touch;
    const rate = card.bat.vs[hand] - tired;
    wraa += (rate - BASELINE.woba) * realPA / BASELINE.scale;
    bs += card.bat.bs * realPA;
    if (card.replacement) replacementPA += realPA;
    else {
      card.pa[hand] += realPA;
      card.defenseOuts[position] = (card.defenseOuts[position] ?? 0) + fieldOuts;
      card.startsInRow = day - card.lastBat === 1 ? card.startsInRow + 1 : 1;
      card.lastBat = day;
      if (position === "C") {
        card.catchDays = (card.catchDays ?? []).filter(date => day - date < 14).concat(day);
        card.caughtGames++;
        card.catching += fieldOuts;
      }
    }
    if (touch) {
      pinch++;
      wraa += (reserve.bat.vs[1 - hand] - BASELINE.woba) / BASELINE.scale;
      bs += reserve.bat.bs;
      reserve.pa[1 - hand]++;
    }
    if (position !== "DH") {
      defense += card.defense[position].runs * fieldOuts;
      defenseLoss += card.defense[position].penalty * fieldOuts / BASELINE.outs;
    }
    if (position === "C") for (const skill of Object.keys(catcher)) catcher[skill] = card.catcher[skill] * fieldOuts;
    evidence.push({ id: card.id, position, pa: realPA, penalty: card.defense[position].penalty,
      ...(touch ? { pinch: reserve.id } : {}) });
  }
  const top = rawLine.slice(0, 3).reduce((sum, { card }) => sum + card.bat.vs[hand], 0) / 3;
  const next = rawLine.slice(3, 6).reduce((sum, { card }) => sum + card.bat.woba, 0) / 3;
  const order = clamp((top - 0.315) * 0.60 + (next - 0.315) * 0.43, -0.057, 0.057);
  const base = RUN_ENV.runs * BASELINE.games * pa / BASELINE.pa;
  team.replacementPA += replacementPA;
  return { base, wraa, bs, order, rs: Math.max(1.0, base + wraa + bs + order),
    defense, defenseLoss, catcher, evidence, replacementPA };
}

function pitchUse(card, used, day, starter) {
  if (card.replacement) return;
  card.consecutive = card.recentPitch === day - 1 ? card.consecutive + 1 : 1;
  card.priorPitch = card.recentPitch;
  card.recentPitch = day;
  card.recentOuts = used;
  card.pitched += used;
  if (starter) {
    card.lastStart = day;
    card.starts++;
  } else {
    card.relief++;
    card.reliefOuts += used;
  }
}

export function planPitching(team, active, start, outs, day, hitterHand, high, random, postseason = false) {
  const { card: starter } = start;
  const penTax = !postseason && team.games >= 12 && team.startingOuts / 3 / team.games < 5.2
    && team.bullpenOuts / 3 / team.games * BASELINE.games > 600;
  const recent = starter.replacement ? 0 : day - starter.recentPitch === 3 ? 2 : 0;
  const limit = postseason || starter.replacement ? outs : starter.seasonLimit - starter.pitched;
  const planned = Math.round(starter.pitch.initial * 3 + (random() - 0.5) * 7 - recent - (starter.pitch.ra9 > 5.2 ? 1 : 0));
  const startOuts = clamp(planned, 6, Math.min(22, limit, outs));
  const startRA = (starter.pitch.ra9 + starter.pitch.vs[hitterHand] * 0.75 + recent * 0.04) * startOuts / 27;
  const evidence = [{ id: starter.id, outs: startOuts, start: true, fip: starter.pitch.fip, penalty: recent * 0.04 }];
  pitchUse(starter, startOuts, day, true);
  let allowed = startRA, remaining = outs - startOuts;
  const order = team.reliefRank.filter(candidate => active.active.has(candidate.id)
    && candidate.id !== starter.id && active.arms.includes(candidate));
  const used = new Set();
  for (let pass = 0; remaining > 0 && pass < order.length + 1; pass++) {
    let choice, best = -Infinity, use = 0, penalty = 0, leverage = false;
    for (const candidate of order) {
      if (used.has(candidate.id)) continue;
      const untilStart = team.rotation.includes(candidate);
      const daysOff = day - candidate.recentPitch;
      const cap = postseason ? outs : Math.min(candidate.seasonLimit - candidate.pitched, candidate.reliefLimit - candidate.reliefOuts);
      if (cap < 1 || daysOff <= 0 || daysOff === 1 && candidate.consecutive >= 2) continue;
      if (untilStart && !postseason && day - candidate.lastStart < 2) continue;
      const clutch = team.blueprint.highLeverage.has(candidate.id);
      if (!postseason && daysOff === 1 && candidate.recentOuts > 6 && !penTax) continue;
      const overworked = daysOff === 1 && penTax;
      const tired = overworked ? 0.25 + Math.min(0.15, candidate.recentOuts * 0.018)
        : daysOff === 1 ? postseason && candidate.priorPitch === day - 2 ? 0.42 : 0.16
          : daysOff === 2 && candidate.recentOuts >= 6 ? 0.10 : 0;
      const conversion = candidate.pitch.starter ? candidate.pitch.conversion : 0;
      const reserve = !team.opening.has(candidate.id);
      const rating = 6 - candidate.pitch.fip + conversion - tired * (penTax ? 0.45 : 1.35)
        + (high && clutch ? 0.45 : !high && clutch ? -0.28 : 0) + (high && penTax && reserve ? 0.35 : 0)
        - (untilStart && !postseason ? 0.77 : 0);
      if (rating <= best) continue;
      best = rating;
      choice = candidate;
      penalty = tired;
      use = Math.min(cap, remaining, candidate.pitch.starter && remaining > 4 && !high ? 7 : daysOff === 1 ? 3 : 4);
      leverage = high && clutch;
    }
    if (!choice) break;
    used.add(choice.id);
    const conversion = choice.pitch.starter ? choice.pitch.conversion : 0;
    const fip = choice.pitch.fip + penalty - conversion;
    const ra9 = choice.pitch.ra9 + (penalty - conversion) * BASELINE.runsPerEarned + choice.pitch.vs[hitterHand] * 0.45;
    const li = high ? 1.65 : 0.92;
    allowed += ra9 * use / 27;
    if (leverage) {
      team.highOuts += use;
      team.highFipSum += fip * use;
    }
    if (penTax && penalty >= 0.25) team.extraTaxOuts += use;
    evidence.push({ id: choice.id, outs: use, start: false, fip, penalty, conversion, li, depth: !team.opening.has(choice.id) });
    pitchUse(choice, use, day, false);
    remaining -= use;
  }
  const replacementOuts = remaining + (starter.replacement ? startOuts : 0);
  if (remaining > 0) {
    const fallback = replacement(-2, "pitching", "RP");
    evidence.push({ id: fallback.id, outs: remaining, start: false, fip: BASELINE.replacementFIP, penalty: 0 });
    allowed += fallback.pitch.ra9 * remaining / 27;
  }
  team.games++;
  team.startingOuts += startOuts;
  team.bullpenOuts += outs - startOuts;
  team.replacementOuts += replacementOuts;
  allowed += (RUN_ENV.runs - BASELINE.runs) * outs / 27;
  return { allowed, startOuts, pitchOuts: outs, bullpenOuts: outs - startOuts, penTax, evidence, replacementOuts };
}

export function catcherValue(catcher) {
  return catcher.framing + catcher.blocking + catcher.throwing;
}

export function workload(team) {
  return [...team.states.values()].map(card => ({
    id: card.id, pa: [...card.pa], defense: { ...card.defenseOuts }, ip: card.pitched,
    starts: card.starts, relief: card.relief, reliefOuts: card.reliefOuts,
    catcherGames: card.caughtGames, catcherOuts: card.catching, il: card.ilGames,
    opening: team.opening.has(card.id), risk: card.durability.tier,
    pitchingCap: card.pitch.youngCap, inningsLimit: card.seasonLimit, catcherCap: card.catcherGames,
    ranAs: card.roles,
  }));
}
