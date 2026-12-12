function rotationRole({ games, starts, outs }) {
  const share = starts / Math.max(games, starts, 1);
  // Estimate start length with a discount for the games pitched in relief.
  const perStart = outs / Math.max(1, starts + 0.25 * (Math.max(games, starts) - starts));
  if (starts >= 5 && share >= 0.50 && perStart >= 10.5) return "starter";
  if (starts >= 4 && share >= 0.20 && perStart >= 9) return "swing";
  return "relief";
}

export function pitcherUsageProfile(position, seasons, currentStats) {
  const lastMlb = seasons.find(row => row.games >= 8 || row.starts >= 4);
  if (lastMlb) {
    const role = rotationRole(lastMlb);
    const longRelief = role !== "relief" || (lastMlb.games >= 12 && lastMlb.starts === 0
      && lastMlb.outs / lastMlb.games >= 4.5);
    return { role, longRelief };
  }

  // Older saves may have only the MLB Stats API line and no projection rows.
  if (currentStats) {
    const games = currentStats.gamesPitched ?? currentStats.gamesPlayed ?? 0;
    const starts = currentStats.gamesStarted ?? 0;
    if (games >= 8 || starts >= 4) return pitcherUsageProfile(position, [{ games, starts, outs: currentStats.outs ?? 0 }]);
  }
  for (const season of seasons) {
    const starts = (season.minor ?? []).reduce((total, row) => total + row.starts, 0);
    const outs = (season.minor ?? []).reduce((total, row) => total + row.outs, 0);
    if (starts >= 5 && outs >= 60) {
      const appearances = season.minor.reduce((total, row) => total + (row.games ?? row.starts), 0);
      const role = rotationRole({ games: appearances, starts, outs });
      return { role, longRelief: role !== "relief" };
    }
  }
  return { role: position === "SP" ? "starter" : "relief", longRelief: position === "SP" };
}

export function pitcherUsage(player) {
  const rating = player.draftRating?.pitcher;
  if (rating?.role) return rating;
  return pitcherUsageProfile(player.position, rating?.seasons ?? [], player.pitching?.stat);
}

export const canStart = player => player?.roles.includes("pitching") && pitcherUsage(player).role !== "relief";

export function reliefOutLimit(player, highLeverage = false) {
  const role = pitcherUsage(player);
  const limit = highLeverage ? [0, 237, 231, 225][player.draftRating?.risk ?? 2]
    : role.longRelief ? 300 : 255;
  return limit;
}

const workloads = new WeakMap();
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function starterWorkload(player) {
  if (workloads.has(player)) return workloads.get(player);
  const pitch = player.draftRating?.pitcher;
  const stats = player.pitching?.stat;
  const recent = pitch?.seasons?.length ? pitch.seasons : stats ? [
    { outs: stats.outs, starts: stats.gamesStarted, games: stats.gamesPitched },
  ] : [];
  const mlb = recent.filter(row => row.starts >= 8 && row.outs >= 105);
  const minor = recent.map(season => (season.minor ?? []).reduce((total, row) => ({
    outs: total.outs + row.outs, starts: total.starts + row.starts, games: total.games + row.games,
  }), { outs: 0, starts: 0, games: 0 })).filter(row => row.starts >= 8 && row.outs >= 90);
  const top = Math.max(0, ...mlb.map(row => row.outs));
  const recentHigh = recent.slice(0, 2).some(row => row.starts >= 29 && row.outs >= 588);
  const workhorse = recentHigh || mlb.filter(row => row.starts >= 28 && row.outs >= 570).length >= 2;
  const rows = (mlb.length ? mlb : minor).slice(0, 3);
  const peak = Math.max(0, ...rows.map(row => row.outs));
  const perStart = rows.reduce((total, row, index) =>
    total + (1 / (index + 1)) * row.outs / Math.max(row.starts + Math.max(0, (row.games ?? row.starts) - row.starts) * 0.25, 1), 0)
    / Math.max(1, rows.reduce((n, _, i) => n + 1 / (i + 1), 0));
  const role = pitcherUsage(player).role;
  const growth = mlb.length ? (recent.find(row => row.starts >= 8)?.outs ?? peak) * 0.32 + peak * 0.68 + 33 : peak + 102;
  const season = workhorse ? clamp(top + 21, 606, 648)
    : role === "swing" ? clamp(Math.round(growth), 306, 492) : clamp(Math.round(growth), 405, 588);
  const result = {
    outs: Math.min(season, pitch?.inningsCap ?? Infinity), workhorse,
    target: Math.round(clamp(perStart ? 0.68 * perStart + 0.32 * 15.6 : 14.8, 12.5, workhorse ? 19.1 : 17.1)),
    pitches: pitch?.inningsCap != null ? 81 : workhorse ? 94 : role === "swing" ? 82 : 87,
    maxPitches: pitch?.inningsCap != null ? 88 : workhorse ? 110 : role === "swing" ? 95 : 104,
  };
  workloads.set(player, result);
  return result;
}

export function pitchingRoom(player, usage, { starter, high = false, postseason = false }) {
  if (starter && !canStart(player)) return 0;
  const ageCap = player.draftRating?.pitcher.inningsCap;
  const outs = usage?.outs ?? 0;
  if (postseason) return ageCap == null ? Infinity : ageCap - outs;
  const seasonRoom = (canStart(player) ? starterWorkload(player).outs : ageCap ?? Infinity) - outs;
  if (starter) return seasonRoom;
  const usedInRelief = canStart(player) ? usage?.reliefOuts ?? (usage?.lastStart == null ? outs : 0) : outs;
  return Math.min(seasonRoom, reliefOutLimit(player, high) - usedInRelief);
}
