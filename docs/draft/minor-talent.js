export const MINOR_LEVELS = { 11: "3A", 12: "2A", 13: "高階 1A", 14: "1A" };
const LEVEL = {
  11: { quality: 0.70, batting: 0.015, pitching: 0.32 },
  12: { quality: 0.55, batting: 0.026, pitching: 0.55 },
  13: { quality: 0.40, batting: 0.040, pitching: 0.79 },
  14: { quality: 0.30, batting: 0.050, pitching: 1.03 },
};

export function wobaCounts(stat) {
  if (!stat) return [0, 0];
  const { hits = 0, doubles = 0, triples = 0, homeRuns = 0, baseOnBalls = 0, intentionalWalks = 0,
    atBats = 0, sacFlies = 0 } = stat;
  const bb = baseOnBalls - intentionalWalks;
  const hbp = stat.hitByPitch ?? stat.hitBatsmen ?? 0;
  const singles = hits - doubles - triples - homeRuns;
  return [0.69 * bb + 0.72 * hbp + 0.88 * singles + 1.24 * doubles + 1.56 * triples + 2 * homeRuns,
    atBats + bb + hbp + sacFlies];
}

function independentRuns(stat) {
  if (!stat?.outs) return null;
  const { homeRuns = 0, baseOnBalls = 0, hitBatsmen = 0, strikeOuts = 0 } = stat;
  return 3 * (13 * homeRuns + 3 * (baseOnBalls + hitBatsmen) - 2 * strikeOuts) / stat.outs;
}

export function minorEvidence(season, id, role, neutral) {
  const hitting = role === "hitting";
  return (season?.[role]?.[id] ?? []).flatMap(({ level, stat }) => {
    const rules = LEVEL[level];
    const peers = season.context[level]?.[role];
    const sample = hitting ? stat.plateAppearances : stat.battersFaced;
    if (!rules || !peers || !sample) return [];
    let value;
    if (hitting) {
      const [n, d] = wobaCounts(stat), [ref, total] = wobaCounts(peers);
      if (!d || !total) return [];
      value = neutral - rules.batting + 0.87 * (n / d - ref / total);
      value = Math.max(0.205, Math.min(0.49, value));
    } else {
      const rate = independentRuns(stat), reference = independentRuns(peers);
      if (rate == null || reference == null) return [];
      value = Math.max(1.8, Math.min(7.4, neutral + rules.pitching + 0.83 * (rate - reference)));
    }
    return [{ level, sample, effective: sample * rules.quality, value, outs: stat.outs ?? 0,
      starts: stat.gamesStarted ?? 0, games: stat.gamesPitched }];
  });
}
