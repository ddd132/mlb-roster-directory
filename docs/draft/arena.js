import { ARENA_RIVAL, EXPANSION_TEAM, leagueOptions } from "./league-schedule.js";
import { postseasonGames } from "./league-playoffs.js";
import { leagueLineup, validateLineup } from "./draft.js";

export const MAX_ROSTER_NAME_LENGTH = 24;

function rosterConfig(save) {
  return save?.rosters?.[0]?.length === 40 ? save.configs?.[0] : null;
}

export function rosterCard(save) {
  const config = rosterConfig(save);
  if (!config) return null;
  const opening = save.league?.openingReport;
  const ids = [...save.rosters[0]];
  return {
    id: save.cardId ?? save.id,
    name: save.name,
    year: save.year,
    poolKey: save.poolKey,
    createdAt: save.createdAt,
    config: structuredClone(config),
    ids,
    ...(save.draftClubs ? { draftClubs: save.draftClubs } : {}),
    ...(save.editRevision ? { editRevision: save.editRevision } : {}),
    ...(opening ? { opening: [...opening.opening], reserves: ids.filter(id => !opening.opening.includes(id)) } : {}),
  };
}

export function arenaSave(save, rival, challenger) {
  if (rival.id === challenger?.id) throw new Error("請選擇兩支不同的陣容加入擂台。");
  const game = { ...save, expansion: leagueOptions({ ownership: "parallel" }), arena: { rival } };
  if (!challenger) return game;
  return { ...game, name: challenger.name, cardId: challenger.id, phase: "lineup",
    rosters: [[...challenger.ids], []], configs: [structuredClone(challenger.config)] };
}

export function rosterHistory(saves, archived, results = []) {
  const parents = new Map();
  for (const card of archived) {
    if (card.rosterId) parents.set(card.id, card.rosterId);
  }
  for (const save of saves) {
    const parent = save.cardId ?? save.replayOf;
    if (parent && parent !== save.id) parents.set(save.id, parent);
  }
  // Older reruns only recorded the save they were started from.
  const idFor = start => {
    const visited = new Set();
    let id = start;
    while (parents.has(id) && !visited.has(id)) {
      visited.add(id);
      id = parents.get(id);
    }
    return id;
  };
  const displayNames = new Map();
  for (const entry of archived) {
    if (!Array.isArray(entry.id) || entry.id[1] !== "name") continue;
    const rosterId = entry.id[0];
    const id = idFor(rosterId);
    if (rosterId === id || !displayNames.has(id)) displayNames.set(id, entry.name);
  }
  const nameFor = (id, fallback) => displayNames.get(idFor(id)) ?? fallback;
  function namedSave(save) {
    const name = nameFor(save.cardId ?? save.replayOf ?? save.id, save.name);
    const named = name === save.name ? save : { ...save, name };
    const rival = save.arena?.rival;
    if (!rival || rival.published) return named;
    const rivalName = nameFor(rival.id, rival.name);
    return rivalName === rival.name ? named : { ...named, arena: { ...save.arena, rival: { ...rival, name: rivalName } } };
  }
  // A shared arena season can still contain a snapshot of a deleted opponent.
  const deleted = new Set(archived.filter(row => row.deleted).map(row => row.id[0]));
  const byId = new Map();
  function add(card, prefer = false) {
    const id = idFor(card.id);
    if (deleted.has(id)) return null;
    const named = { ...card, id, name: nameFor(id, card.name) };
    if (!byId.has(id)) byId.set(id, { card: named, records: [] });
    else if (prefer && (card.editRevision ?? 0) >= (byId.get(id).card.editRevision ?? 0)) byId.get(id).card = named;
    return byId.get(id);
  }
  for (const card of archived) {
    if (card.ids) add(card, idFor(card.id) === card.id);
  }
  const drafts = [];
  for (const saved of [...saves].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const save = namedSave(saved);
    const card = rosterCard(save);
    if (!card) {
      drafts.push(save);
      continue;
    }
    const owner = add(card, idFor(save.id) === save.id);
    owner?.records.push({ save, side: EXPANSION_TEAM });
    if (save.arena && !save.arena.rival.published) {
      const rival = add(save.arena.rival);
      if (rival && rival !== owner) rival.records.push({ save, side: ARENA_RIVAL });
    }
  }
  const groups = [...byId.values()].sort((a, b) => {
    const latest = ({ records, card }) => records[0]?.save.updatedAt ?? card.createdAt;
    return latest(b).localeCompare(latest(a)) || a.card.id.localeCompare(b.card.id);
  });
  const standings = results.map(row => ({ ...row, cards: row.cards.map(idFor),
    names: row.cards.map((id, side) => nameFor(id, row.names[side])) }))
    .filter(row => row.cards[0] !== row.cards[1] && !row.cards.some(id => deleted.has(id)));
  return { groups, drafts, results: standings, idFor, nameFor, namedSave };
}

export function pendingLineup({ card, records }) {
  return records.find(({ save, side }) => side === EXPANSION_TEAM && save.phase === "lineup"
    && save.poolKey === card.poolKey && save.rosters[0].every((id, i) => id === card.ids[i]))?.save;
}

export function rosterReplaySource(group) {
  return group.records.find(({ save, side }) => side === EXPANSION_TEAM && save.phase === "complete")?.save;
}

export function exportRosterCard(card) {
  const { id, name, year, createdAt, ids, config, opening } = card;
  return JSON.stringify({ format: 1, id, name, year, createdAt, ids, config, opening });
}

function readCardJSON(text) {
  try { return JSON.parse(text); }
  catch { throw new Error("請選擇或貼上由遊戲匯出的完整陣容卡。"); }
}

function parseRosterCard(card) {
  const name = typeof card?.name === "string" ? card.name.trim() : "";
  if (card?.format !== 1 || typeof card.id !== "string" || !/^[\w-]{1,80}$/.test(card.id) || !name || name.length > MAX_ROSTER_NAME_LENGTH
      || ![2025, 2026].includes(card.year) || !Array.isArray(card.ids) || card.ids.length !== 40
      || new Set(card.ids).size !== 40 || card.ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error("陣容卡需要有效的隊名、球季與 40 位不同球員。");
  }
  return { ...card, name };
}

export function parseRosterCards(text) {
  const data = readCardJSON(text);
  if (data?.type !== "mlb-roster-cards") return [parseRosterCard(data)];
  if (data.format !== 1 || !Array.isArray(data.cards) || !data.cards.length) {
    throw new Error("找不到可匯入的陣容卡。請選擇完整的陣容檔。");
  }
  const cards = data.cards.map(parseRosterCard);
  if (new Set(cards.map(card => card.id)).size !== cards.length) {
    throw new Error("這份檔案含有重複的陣容卡。");
  }
  return cards;
}

export function importRosterCard(input, pool, { refreshLineup = false } = {}) {
  const card = parseRosterCard(typeof input === "string" ? readCardJSON(input) : input);
  const missing = card.ids.filter(id => !pool.players[id]);
  if (missing.length) throw new Error("目前的球員資料缺少 " + missing.length + " 位球員，無法匯入這張卡。");
  const order = rows => {
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row.position !== "string")) throw new Error("陣容卡的打序有誤。");
    return rows.map(({ position, id }) => ({ position, id: id ?? null }));
  };
  const raw = card.config ?? {};
  let config = { lineup: order(raw.lineup), rotation: raw.rotation, bench: raw.bench, closer: raw.closer ?? null };
  if (raw.openingRoster != null) config.openingRoster = raw.openingRoster;
  if (raw.pitcherCallups != null) config.pitcherCallups = raw.pitcherCallups;
  if (raw.platoon) {
    config.platoon = {};
    for (const hand of ["left", "right"]) {
      if (!raw.platoon[hand]) continue;
      config.platoon[hand] = order(raw.platoon[hand]);
      if (typeof raw.manualDH?.[hand] === "boolean") {
        config.manualDH ??= {};
        config.manualDH[hand] = raw.manualDH[hand];
      }
    }
  }
  if (card.ids.includes(raw.priority)) config.priority = raw.priority;
  if (["balanced", "leverage", "rest", "bullpen"].includes(raw.strategy)) config.strategy = raw.strategy;
  const validate = source => {
    validateLineup(config, card.ids, source);
    for (const lineup of Object.values(config.platoon ?? {})) validateLineup({ ...config, lineup }, card.ids, source);
  };
  let lineupAdjusted = false;
  try { validate(pool); }
  catch (error) {
    if (!refreshLineup) throw error;
    validate();
    config = leagueLineup(card.ids.map(id => pool.players[id]), config);
    validate(pool);
    lineupAdjusted = true;
  }
  const opening = Array.isArray(card.opening) && card.opening.length === 26 && new Set(card.opening).size === 26
    && card.opening.every(id => card.ids.includes(id)) ? card.opening : null;
  const createdAt = Date.parse(card.createdAt);
  return { id: card.id, name: card.name, year: card.year, ids: card.ids, config, poolKey: pool.key,
    createdAt: new Date(Number.isFinite(createdAt) ? createdAt : Date.now()).toISOString(),
    ...(lineupAdjusted ? { lineupAdjusted } : {}),
    ...(opening ? { opening, reserves: card.ids.filter(id => !opening.includes(id)) } : {}) };
}

export const arenaPlayerId = id => -10_000_000 - id;

export function arenaRivalConfig(config) {
  const remap = id => id == null ? id : arenaPlayerId(id);
  const lineup = rows => rows.map(row => ({ ...row, id: remap(row.id) }));
  return { ...config, lineup: lineup(config.lineup), rotation: config.rotation.map(remap), closer: remap(config.closer),
    bench: config.bench.map(remap), priority: remap(config.priority),
    ...(config.openingRoster ? { openingRoster: {
      pitchers: config.openingRoster.pitchers.map(remap), hitters: config.openingRoster.hitters.map(remap),
    } } : {}),
    ...(config.pitcherCallups ? { pitcherCallups: config.pitcherCallups.map(remap) } : {}),
    ...(config.platoon ? { platoon: Object.fromEntries(Object.entries(config.platoon).map(([hand, rows]) => [hand, lineup(rows)])) } : {}) };
}

export function arenaResult(save) {
  if (!save.arena || save.phase !== "complete") return null;
  const clubs = [EXPANSION_TEAM, ARENA_RIVAL];
  const postseason = postseasonGames(save.league.post).find(series => clubs.every(id => series.clubs.includes(id)));
  const records = clubs.map(id => save.league.records[id].regular);
  const [challenger, rival] = records;
  const lead = Math.sign(challenger.w - rival.w || (challenger.r - challenger.ra) - (rival.r - rival.ra));
  return { id: save.id, date: save.updatedAt, cards: [save.cardId ?? save.id, save.arena.rival.id],
    names: [save.name, save.arena.rival.name], records, headToHead: save.played.filter(game => game.opponent === ARENA_RIVAL).map(game => game.winner),
    regularWinner: lead > 0 ? 0 : lead < 0 ? 1 : null, playoffWinner: postseason?.winner ?? null,
    champion: save.league.post.champion };
}

export function arenaStandings(results) {
  const teams = new Map();
  for (const season of [...results].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    const [home, away] = season.cards.map((id, side) => {
      if (!teams.has(id)) teams.set(id, { id, name: season.names[side], rating: 1500, seasons: 0, wins: 0, losses: 0,
        titles: 0, r: 0, ra: 0 });
      const row = teams.get(id), record = season.records[side];
      row.seasons++;
      row.r += record.r;
      row.ra += record.ra;
      return row;
    });
    const adjust = (winner, k) => {
      const actual = winner == null ? 0.5 : Number(winner === EXPANSION_TEAM);
      const expected = 1 / (1 + 10 ** ((away.rating - home.rating) / 400));
      const change = k * (actual - expected);
      home.rating += change;
      away.rating -= change;
    };
    for (const winner of season.headToHead) {
      adjust(winner, 8);
      if (winner === EXPANSION_TEAM) { home.wins++; away.losses++; }
      else { away.wins++; home.losses++; }
    }
    adjust(season.regularWinner, 24);
    if (season.playoffWinner != null) adjust(season.playoffWinner, 32);
    const winner = [home, away][season.champion];
    if (winner) { winner.titles++; winner.rating += 20; }
  }
  return [...teams.values()].sort((a, b) => b.rating - a.rating || b.titles - a.titles || a.name.localeCompare(b.name));
}
