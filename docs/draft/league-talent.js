import { BASELINE } from "./forecast-talent.js";
import { clamp, eventCounts, shrink } from "./model.js";
import { RATING_POINTS } from "./rating.js";

// Approximate AAA-to-MLB changes from hitters and pitchers who appeared at both levels
// in the bundled three seasons. Lower levels get a larger adjustment and less weight.
const translation = {
  hitting: { hr: [0.78, -0.07], hit: [0.91, -0.02], k: [1.21, 0.05], bb: [0.72, -0.03] },
  pitching: { hr: [1.28, 0.18], hit: [1.05, 0.02], k: [0.85, -0.05], bb: [0.96, 0.07] },
};
const callup = {
  hitting: { hr: 0.72, hit: 0.94, k: 1.15, bb: 0.85 },
  pitching: { hr: 1.13, hit: 1.035, k: 0.90, bb: 1.08 },
};

function battingOrPitchingRates(profile, report, league, role, trust) {
  const minor = profile.source === "MiLB";
  const line = profile.stat;
  const season = report.seasons?.find(row => row.year === profile.year);
  const evidence = season?.minor?.find(row => row.sample === profile.sample);
  const lower = Math.max(0, (profile.minorLevel ?? evidence?.level ?? 11) - 11);
  const quality = evidence ? evidence.effective / evidence.sample : Math.max(0.30, 0.70 - 0.13 * lower);
  const minorCounts = minor && line ? eventCounts({ ...line, catchersInterference: line.catchersInterference ?? 0 }, role) : {};
  const adjust = (rates, withMinorData = false) => {
    const corrected = { ...rates };
    for (const [key, [factor, step]] of Object.entries(translation[role])) {
      const prior = league[key] * callup[role][key];
      if (withMinorData) {
        const [n, d] = minorCounts[key] ?? [];
        if (Number.isFinite(n) && d > 0 && n >= 0 && n <= d) {
          const converted = clamp(n / d * (factor + step * lower), 0, 0.95);
          const sample = d * quality;
          corrected[key] = shrink(converted * sample, sample, prior, 150);
        } else corrected[key] = prior;
      } else {
        const weight = profile.sample ? (1 - trust) * 0.60 : 1;
        corrected[key] = rates[key] + (prior - rates[key]) * weight;
      }
    }
    return corrected;
  };
  const rates = adjust(profile.rates, minor);
  const splits = Object.fromEntries(Object.entries(profile.splits).map(([side, split]) =>
    [side, { ...split, rates: adjust(split.rates) }]));
  const details = Object.fromEntries(Object.entries(profile.details).map(([key, detail]) =>
    [key, { ...detail, rate: rates[key] }]));
  return { ...profile, rates, splits, details };
}

function leagueAbility(profile, report, league, role) {
  const hitting = role === "hitting";
  const major = Math.max(profile.source === "MLB" ? profile.sample : 0,
    report.seasons?.reduce((sum, row) => sum + (row.sample ?? 0), 0) ?? 0);
  const trust = Math.min(1, major / (hitting ? 450 : 375));
  if (profile.source !== "MiLB" && trust === 1) return { profile, report };
  const adjust = (value, prior) => value + (prior - value) * (1 - trust) * 0.36;
  const prior = hitting ? 85 : 4.90;
  const projection = adjust(report.projection, prior);
  const handPrior = hitting ? prior : prior * BASELINE.runsPerEarned;
  const delta = hitting ? (projection - 100) * RATING_POINTS.battingWrc : (BASELINE.fip - projection) * RATING_POINTS.pitchingFip;
  return {
    profile: battingOrPitchingRates(profile, report, league, role, trust),
    report: { ...report, projection, right: adjust(report.right, handPrior), left: adjust(report.left, handPrior),
      score: clamp(RATING_POINTS.average + delta, 0, 100) },
  };
}

export function calibrateLeaguePlayer(player, league) {
  if (!player.draftRating || player.replacement) return player;
  const draftRating = { ...player.draftRating };
  const calibrated = { ...player, draftRating };
  for (const role of player.roles) {
    const key = role === "hitting" ? "hitter" : "pitcher";
    const { profile, report } = leagueAbility(player[role], draftRating[key], league, role);
    calibrated[role] = profile;
    draftRating[key] = report;
  }
  return calibrated;
}
