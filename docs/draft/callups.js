import { canField, isOutfield } from "./fielding.js";
import { POSITIONS } from "./model.js";
import { canStart } from "./pitching-roles.js";

const rank = value => value ?? Infinity;
const boardKey = position => isOutfield(position) ? "OF" : position;
const isPitching = role => role === "SP" || role === "RP";

export function callupBoard(pool, rosters) {
  const occupied = new Set(pool.teams.flatMap(team => team.players.concat(team.exemptPlayers?.map(row => row.id ?? row) ?? [])));
  for (const id of rosters.flat()) occupied.add(pool.players[id]?.originalId ?? id);
  const available = Object.values(pool.callupRankings ?? {}).filter(row => !occupied.has(row.id) && pool.players[row.id]);
  return Object.fromEntries([...POSITIONS, "SP", "RP"].map(role => {
    const eligible = available.filter(({ id }) => {
      const player = pool.players[id];
      if (role === "SP") return canStart(player);
      if (role === "RP") return player.roles.includes("pitching");
      return canField(player, role);
    });
    const positional = player => rank(player.positionRanks?.[boardKey(role)]);
    const handed = player => Math.min(rank(player.positionRanks?.LHP), rank(player.positionRanks?.RHP));
    eligible.sort((a, b) => positional(a) - positional(b) || rank(a.overall) - rank(b.overall)
      || (isPitching(role) ? handed(a) - handed(b) : 0) || rank(a.teamRank) - rank(b.teamRank)
      || rank(Number(a.eta) || undefined) - rank(Number(b.eta) || undefined)
      || rank(Number(a.level) || undefined) - rank(Number(b.level) || undefined) || a.id - b.id);
    return [role, eligible.map(row => row.id)];
  }));
}

export function teamCallups(claims, club) {
  return Object.entries(claims ?? {}).filter(([, owner]) => owner === club).map(([id]) => +id);
}

export function callupSelector(pool, board, claims, clubs) {
  return (side, role, ready = () => true) => {
    const id = board[role]?.find(id => claims[id] == null && ready(pool.players[id]));
    if (id != null) claims[id] = clubs[side];
    return id == null ? null : pool.players[id];
  };
}

export function callupInfo(pool, id, role) {
  const row = pool.callupRankings?.[id];
  if (!row) return null;
  const pos = boardKey(role);
  const source = row.positionRanks?.[pos] != null ? pos + " 第 " + row.positionRanks[pos] + " 名"
    : row.overall != null ? "全聯盟第 " + row.overall + " 名"
      : row.teamRank != null ? "球團第 " + row.teamRank + " 名" : "守位新秀榜";
  return "MLB Pipeline " + source;
}

// Versions 1.3 and earlier used these ID ranges for generated reserves.
// The historical box scores keep the original IDs. Real parallel-league copies use a separate range.
export function isLegacyReserve(value) {
  const id = -Number(value);
  return id >= 100_000 && id < 107_000 || id >= 4_000_000 && id < 4_000_096;
}
