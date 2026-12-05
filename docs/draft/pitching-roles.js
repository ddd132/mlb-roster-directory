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
  const limit = highLeverage ? [0, 216, 210, 195][player.draftRating?.risk ?? 2]
    : role.longRelief ? 300 : 255;
  return limit;
}

export function pitchingRoom(player, usage, { starter, high = false, postseason = false }) {
  if (starter && !canStart(player)) return 0;
  const youngCap = player.draftRating?.pitcher.inningsCap;
  const outs = usage?.outs ?? 0;
  if (postseason) return youngCap == null ? Infinity : youngCap - outs;
  const seasonRoom = (youngCap ?? 750) - outs;
  if (starter) return seasonRoom;
  const usedInRelief = canStart(player) ? usage?.reliefOuts ?? (usage?.lastStart == null ? outs : 0) : outs;
  return Math.min(seasonRoom, reliefOutLimit(player, high) - usedInRelief);
}
