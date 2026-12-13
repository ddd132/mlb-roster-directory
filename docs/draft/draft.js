import { POSITION_NAMES, POSITIONS, SETTINGS, VERSION, seeded, shuffle } from "./model.js";
import { canField, fieldingValue } from "./fielding.js";
import { chooseGm, configureGm } from "./gm.js";
import { RATING_VERSION, SECOND_PICK_V2, ratingParts } from "./rating.js";
import { canStart, pitcherUsage } from "./pitching-roles.js";

const lineupPriority = ["C", "SS", "CF", "2B", "3B", "RF", "LF", "1B", "DH"];
const count = ids => ids.length;
const roster = (save, side, pool) => save.rosters[side].map(id => pool.players[id]);
export const makeSeed = () => crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();

function scoreFor(player, role) {
  const projected = player.draftRating?.[role === "hitting" ? "hitter" : "pitcher"];
  if (projected && player.roles.includes(role)) return projected.score;
  return player[role].ability ?? (role === "hitting" ? 4 : 1);
}

export function draftLimits(selected, turn) {
  const rounds = 30 - turn;
  const spots = 40 - selected;
  return { min: Math.max(1, spots - 2 * (rounds - 1)),
    max: Math.min(2, spots - (rounds - 1)), doubles: spots - rounds };
}

function pickRoles(player) {
  const roles = [];
  if (player.roles.includes("hitting")) {
    const defense = POSITIONS.slice(0, -1).filter(pos => canField(player, pos));
    roles.push(...(defense.length ? defense : ["DH"]));
  }
  if (player.roles.includes("pitching")) {
    const { gamesStarted = 0, gamesPitched = 0 } = player.pitching.stat ?? {};
    if (gamesStarted >= 3 || !gamesPitched) roles.push("SP");
    if (gamesPitched - gamesStarted >= 5 || !roles.includes("SP")) roles.push("RP");
  }
  return roles;
}

function filledRoles(current) {
  const assignments = {};
  const candidates = current.map(player => ({ player, roles: pickRoles(player) }))
    .sort((a, b) => a.roles.length - b.roles.length || a.player.id - b.player.id);
  for (const { roles } of candidates) {
    const finish = role => (assignments[role] ?? 0) / SETTINGS.requirements[role];
    const chosen = [...roles].sort((a, b) => finish(a) - finish(b))[0];
    if (chosen) assignments[chosen] = (assignments[chosen] ?? 0) + 1;
  }
  return assignments;
}

function ratePicks(candidates, current) {
  const assignments = filledRoles(current);
  return candidates.map(player => {
    const roles = pickRoles(player);
    const flexibility = Math.min(100, (roles.length - 1) * 50);
    const candidates = roles.map(role => {
      const type = role === "SP" || role === "RP" ? "pitching" : "hitting";
      const vacancies = Math.max(0, SETTINGS.requirements[role] - (assignments[role] ?? 0));
      if (player.draftRating) return { id: player.id, role, type, vacancies,
        ...ratingParts(player, role, vacancies, SETTINGS.requirements[role], roles) };
      const ability = scoreFor(player, type);
      const need = 100 * vacancies / SETTINGS.requirements[role];
      const score = ability * 0.65 + need * 0.25 + flexibility * 0.10;
      return { id: player.id, role, type, score, ability, need, flexibility, vacancies };
    });
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0];
  }).filter(Boolean).sort((a, b) => b.score - a.score || a.id - b.id);
}

function aiPicks(candidates, current, limits, pool) {
  const first = ratePicks(candidates, current)[0];
  const choices = [first];
  if (limits.max === 2) {
    const second = ratePicks(candidates.filter(player => player.id !== first.id), [...current, pool.players[first.id]])[0];
    if (limits.min === 2 || second.score >= (second.ratingVersion ? SECOND_PICK_V2 : SETTINGS.secondPick)) choices.push(second);
  }
  return choices;
}

function computerTurn(save, pool, candidates) {
  const aiLimits = draftLimits(count(save.rosters[1]), save.rounds.length);
  const gm = pool.ratingVersion === RATING_VERSION ? chooseGm(save, pool, candidates, aiLimits) : null;
  const ai = gm?.choices ?? aiPicks(candidates, roster(save, 1, pool), aiLimits, pool);
  return { ai, gm: gm?.audit };
}

export function draftRound(save, pool) {
  const turn = save.rounds.length;
  if (turn === 30) return null;
  const team = pool.teams.find(team => team.id === save.order[turn]);
  const candidates = team.players.map(id => pool.players[id]);
  const solo = Boolean(save.expansion);
  const first = solo || turn === 0 ? 0 : 1 - (save.rounds.at(-1).first ?? 1);
  const owned = new Map(save.rosters[0].map(id => [id, 0]));
  if (!solo) for (const id of save.rosters[1]) owned.set(id, 1);
  const unclaimed = candidates.filter(player => !owned.has(player.id));
  const { ai, gm } = first === 1 ? computerTurn(save, pool, unclaimed) : { ai: [] };
  for (const pick of ai) owned.set(pick.id, 1);
  const available = unclaimed.filter(player => !owned.has(player.id));
  const limits = draftLimits(count(save.rosters[0]), turn);
  return { number: turn + 1, team, solo, first, candidates, owned, ai, limits, available, gm,
    recommendations: ratePicks(available, roster(save, 0, pool)) };
}

export const normalizeName = name => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
  .replace(/[^\p{L}\p{N}]/gu, "");

export function matchesPlayer(player, search) {
  const input = normalizeName(search);
  return [player.name, ...(player.aliases ?? [])].some(name => normalizeName(name).includes(input));
}

export function matchText(input, candidates) {
  const terms = input.replace(/^(?:我(?:要|想)?選(?:擇)?|選擇|pick)\s*/iu, "")
    .split(/\s+(?:and|&)\s+|[、,，；;&＆]|和|與|跟/u).map(part => part.trim()).filter(part => normalizeName(part));
  return terms.map(term => {
    const exact = candidates.filter(player => [player.name, ...player.aliases]
      .some(name => normalizeName(name) === normalizeName(term)));
    return { term, matches: exact.length ? exact : candidates.filter(player => matchesPlayer(player, term)) };
  });
}

export function pickRound(save, pool, number, ids) {
  const round = draftRound(save, pool);
  if (!round || number !== round.number) throw new Error("這一輪已完成");
  if (new Set(ids).size !== ids.length || ids.length < round.limits.min || ids.length > round.limits.max
      || ids.some(id => !round.available.some(player => player.id === id))) {
    throw new Error("請依這一輪的名額，從尚未選走的球員中確認選擇");
  }
  const { ai, gm } = !round.solo && round.first === 0
    ? computerTurn(save, pool, round.available.filter(player => !ids.includes(player.id))) : round;
  const rosters = [save.rosters[0].concat(ids), round.solo ? [] : save.rosters[1].concat(ai.map(pick => pick.id))];
  const rounds = save.rounds.concat({ number, team: round.team.id, player: ids, first: round.first, ai, gm });
  const updated = { ...save, rounds, rosters };
  if (number === 30) {
    const teams = round.solo ? rosters.slice(0, 1) : rosters;
    if (teams.some(list => list.length !== 40) || new Set(teams.flat()).size !== 40 * teams.length) {
      throw new Error("每支參加選秀的球隊必須選滿 40 位不同球員");
    }
    updated.configs = teams.map(ids => {
      const players = ids.map(id => pool.players[id]);
      return round.solo ? leagueLineup(players) : automaticLineup(players);
    });
    if (updated.expansion?.draftStrategy) {
      updated.configs[0].strategy = updated.expansion.draftStrategy;
      updated.expansion = { ...updated.expansion };
      delete updated.expansion.draftStrategy;
    }
    if (gm) updated.configs[1] = configureGm(updated, pool, updated.configs[1]);
    updated.phase = "lineup";
  }
  return updated;
}

export function newSave(pool, name, seed, year, aiName = "電腦隊") {
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(), version: VERSION, name, aiName, seed, year,
    order: shuffle(pool.teams.map(team => team.id), seeded(seed + "|draft")),
    poolKey: pool.key, createdAt: now, updatedAt: now, phase: "draft", rounds: [], rosters: [[], []],
    configs: [], played: [], records: [{ w: 0, l: 0, r: 0, ra: 0 }, { w: 0, l: 0, r: 0, ra: 0 }],
    usage: [{}, {}], totals: {},
  };
}

export function replaySeason(original, pool, cardId = original.cardId ?? original.replayOf ?? original.id) {
  return { ...newSave(pool, original.name, original.seed, original.year, original.aiName),
    order: original.order, rounds: original.rounds, rosters: original.rosters, configs: original.configs,
    expansion: original.expansion && { ...original.expansion, homePF: 100,
      homePark: { name: original.name + "主場", runs: 100, hr: 100, hits: 100 } }, phase: "lineup", cardId, replayOf: original.id, simulationSeed: makeSeed(),
    ...(original.arena ? { arena: original.arena } : {}) };
}

export function battingValue(player) {
  return scoreFor(player, "hitting") + player.hitting.metrics[0] * 18;
}

export function pitchingValue(player, start = false) {
  return scoreFor(player, "pitching") + (start ? Math.min(20, (player.pitching.stat?.gamesStarted ?? 0)) : 0);
}

export function starterDepth(players) {
  return players.filter(canStart).sort((a, b) => (pitcherUsage(a).role === "swing") - (pitcherUsage(b).role === "swing")
    || pitchingValue(b, true) - pitchingValue(a, true) || a.id - b.id);
}

export function rosterCanBat(roster, id, position) {
  return !roster || roster.hitters.includes(id) || position === "DH" && roster.pitchers.includes(id);
}

export function manualDesignatedHitter(config, hand) {
  const id = config.platoon?.[hand]?.find(slot => slot.position === "DH")?.id ?? null;
  // Older saves copied the default DH when any slot or batting order was edited.
  const defaultId = config.lineup.find(slot => slot.position === "DH")?.id;
  return (config.manualDH?.[hand] ?? (id !== defaultId)) ? id : null;
}

export function leagueLineup(players, requested = automaticLineup(players)) {
  const { openingRoster } = requested;
  const normalize = (order, dh) => eligibleLineup(players, order, (player, position) => canField(player, position)
    && (position !== "DH" || dh === undefined || player.id === dh)
    && (rosterCanBat(openingRoster, player.id, position) || order.some(row => row.id === player.id)));
  const lineup = normalize(requested.lineup);
  const manualDH = {};
  const platoon = requested.platoon && Object.fromEntries(Object.entries(requested.platoon).map(([hand, order]) => {
    const rows = normalize(order, manualDesignatedHitter(requested, hand));
    manualDH[hand] = rows.some(slot => slot.position === "DH" && slot.id != null);
    return [hand, rows];
  }));
  const config = { ...requested, lineup, ...(platoon ? { platoon, manualDH } : {}) };
  if (config.pitcherCallups == null && players.some(player => player.id === config.priority && player.roles.includes("pitching"))) {
    config.pitcherCallups = [config.priority];
    delete config.priority;
  }
  const depth = starterDepth(players).map(player => player.id);
  const preferred = new Set(config.rotation.filter(id => depth.includes(id)));
  const backup = depth.filter(id => !preferred.has(id) && (!openingRoster || openingRoster.pitchers.includes(id)));
  const rotation = config.rotation.map(id => preferred.delete(id) ? id : backup.shift() ?? null);
  const relievers = players.filter(player => player.roles.includes("pitching") && !rotation.includes(player.id)
    && (!openingRoster || openingRoster.pitchers.includes(player.id)))
    .sort((a, b) => pitchingValue(b) - pitchingValue(a) || a.id - b.id);
  const closer = relievers.find(player => player.id === config.closer)?.id ?? relievers[0]?.id ?? null;
  return { ...config, rotation, closer };
}

export function positionValue(player, position) {
  return battingValue(player) * 0.55 + fieldingValue(player, position) * 1.3;
}

export function eligibleLineup(players, preferred = lineupPriority.map(position => ({ position })), eligible = canField,
  designatedHitter = battingValue) {
  const byId = new Map(players.map(player => [player.id, player]));
  const occupied = new Set();
  const lineup = preferred.map(({ position, id }) => {
    const keep = byId.has(id) && !occupied.has(id) && eligible(byId.get(id), position);
    if (keep) occupied.add(id);
    return { position, id: keep ? id : null };
  });
  const vacancies = lineup.filter(slot => slot.id == null);
  if (!vacancies.length) return lineup;
  const options = Object.fromEntries(lineup.map(({ position }) => [position,
    players.filter(player => eligible(player, position))
      .sort((a, b) => (position === "DH" ? designatedHitter(b) - designatedHitter(a)
        : Number(occupied.has(a.id)) - Number(occupied.has(b.id))
          || positionValue(b, position) - positionValue(a, position)) || a.id - b.id)]));
  const locations = new Map(lineup.filter(slot => slot.id != null).map(slot => [slot.id, slot]));
  const fill = (slot, tried) => {
    for (const { id } of options[slot.position]) {
      if (tried.has(id)) continue;
      tried.add(id);
      const former = locations.get(id);
      if (former && !fill(former, tried)) continue;
      locations.set(id, slot);
      slot.id = id;
      return true;
    }
    return false;
  };
  vacancies.sort((a, b) => Number(a.position === "DH") - Number(b.position === "DH")
    || options[a.position].length - options[b.position].length);
  for (const slot of vacancies) {
    // Fill DH after the field is set, using an unassigned hitter when possible.
    if (slot.position === "DH") {
      const unused = options.DH.find(player => !locations.has(player.id));
      if (unused) {
        slot.id = unused.id;
        continue;
      }
    }
    fill(slot, new Set());
  }
  return lineup;
}

export function automaticLineup(players) {
  const lineup = eligibleLineup(players);
  const batters = new Set(lineup.map(slot => slot.id));
  const rotation = starterDepth(players).slice(0, 5).map(player => player.id);
  const relievers = players.filter(player => player.roles.includes("pitching") && !rotation.includes(player.id))
    .sort((a, b) => pitchingValue(b) - pitchingValue(a) || a.id - b.id);
  const bench = players.filter(player => !batters.has(player.id)).sort((a, b) => battingValue(b) - battingValue(a) || a.id - b.id);
  const scores = new Map(players.map(player => [player.id, battingValue(player)]));
  const ranked = lineup.sort((a, b) => (scores.get(b.id) ?? -Infinity) - (scores.get(a.id) ?? -Infinity) || a.id - b.id);
  return { lineup: [1, 0, 3, 2, 4, 5, 6, 7, 8].map(index => ranked[index]),
    rotation: [...rotation, ...Array(5 - rotation.length).fill(null)], closer: relievers[0]?.id ?? null,
    bench: bench.map(player => player.id) };
}

export function validateLineup(config, ids, pool) {
  const rotation = config?.rotation;
  const assigned = Array.isArray(rotation) ? rotation.filter(id => id != null) : [];
  const hitters = config?.lineup?.filter(row => row.id != null) ?? [];
  if (!Array.isArray(config?.lineup) || !Array.isArray(rotation) || !Array.isArray(config.bench)
      || config.lineup.length !== 9 || new Set(hitters.map(row => row.id)).size !== hitters.length
      || new Set(config.lineup.map(row => row.position)).size !== 9
      || config.lineup.some(row => !POSITIONS.includes(row.position))
      || hitters.some(row => !ids.includes(row.id) || pool?.players && !canField(pool.players[row.id], row.position))
      || rotation.length !== 5 || new Set(assigned).size !== assigned.length
      || assigned.some(id => !ids.includes(id) || pool?.players && !canStart(pool.players[id]))
      || config.closer != null && (!ids.includes(config.closer) || pool?.players && !pool.players[config.closer].roles.includes("pitching"))
      || new Set(config.bench).size !== config.bench.length || config.bench.some(id => !ids.includes(id))) {
    throw new Error("請確認打序守位、先發投手和替補順序。沒有合資格球員的守位可交由替補遞補。");
  }
  const pitchEligible = id => ids.includes(id) && (!pool?.players || pool.players[id]?.roles.includes("pitching"));
  if (config.openingRoster) {
    const { pitchers, hitters } = config.openingRoster;
    if (!Array.isArray(pitchers) || !Array.isArray(hitters) || pitchers.length > 13
        || pitchers.length + hitters.length !== 26 || new Set([...pitchers, ...hitters]).size !== 26
        || !pitchers.every(pitchEligible) || !pitchers.some(id => !pool?.players || canStart(pool.players[id]))
        || hitters.some(id => !ids.includes(id) || pool?.players && !pool.players[id]?.roles.includes("hitting"))) {
      throw new Error("開季名單須選 26 位不同球員，投手最多 13 位，並包含至少一位能先發的投手。");
    }
  }
  const callups = config.pitcherCallups;
  if (callups != null && (!Array.isArray(callups) || new Set(callups).size !== callups.length || !callups.every(pitchEligible))) {
    throw new Error("投手遞補順位只能使用 40 人名單內的投手，每人限排一次。");
  }
}

export function roleLabel(role) {
  return POSITION_NAMES[role] ?? role;
}

export function makeSchedule(year, seed) {
  const start = Date.UTC(year, 2, 26);
  const homeFirst = seeded(seed + "|schedule")() < 0.5 ? 0 : 1;
  return Array.from({ length: 162 }, (_, index) => {
    const series = Math.floor(index / 3);
    const day = index + Math.floor(series / 2);
    const date = new Date(start + day * 86400000).toISOString().slice(0, 10);
    return { number: index + 1, date, day, home: (homeFirst + series) % 2 };
  });
}
