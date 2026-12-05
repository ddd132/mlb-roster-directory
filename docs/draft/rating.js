import { BASELINE, prepareTalent, toWrc } from "./forecast-talent.js";
import { POSITIONS, clamp } from "./model.js";

export const RATING_VERSION = "3.2.0";
export const SECOND_PICK_V2 = 66;
export const RATING_POINTS = { average: 50, battingWrc: 0.58, pitchingFip: 21 };
const projectedScore = (delta, weight) => clamp(RATING_POINTS.average + delta * weight, 0, 100);

function evaluate(card, prospect) {
  const { bat, pitch, durability } = card;
  const hitter = {
    score: bat.sample > 0 ? projectedScore(bat.wrc - 100, RATING_POINTS.battingWrc) : RATING_POINTS.average,
    sample: bat.sample, unit: "PA", projection: bat.wrc,
    right: toWrc(bat.vs[0]), left: toWrc(bat.vs[1]), roles: card.roles,
    baserun: bat.bs,
    seasons: bat.rows.map(row => ({
      year: row.year, weight: row.weight, usedWeight: row.usedWeight, sample: row.pa, raw: row.actual,
      minor: row.minor, woba: row.raw, expected: row.expected, projected: toWrc(row.signal),
    })),
    ageAdjustment: bat.ageAdjustment,
    age: bat.age,
  };
  const pitcher = {
    score: pitch.sample > 0 ? projectedScore(BASELINE.fip - pitch.fip, RATING_POINTS.pitchingFip) : RATING_POINTS.average,
    sample: pitch.sample, unit: "BF", projection: pitch.fip,
    right: pitch.ra9 + pitch.vs[0], left: pitch.ra9 + pitch.vs[1], roles: card.roles,
    seasons: pitch.rows.map(row => ({
      year: row.year, weight: row.weight, usedWeight: row.usedWeight, sample: row.bf, raw: row.fip,
      outs: row.ipOuts, starts: row.start, games: row.g, stuffObserved: row.stuffObserved,
      minor: row.minor, siera: row.siera, xfip: row.xfip, projected: row.signal,
    })),
    ageAdjustment: pitch.ageAdjustment,
    age: pitch.age,
    conversion: pitch.starter && pitch.sample > 0 ? pitch.conversion : 0,
    starter: pitch.starter,
    role: pitch.role,
    longRelief: pitch.longRelief,
    inningsCap: pitch.youngCap,
    initial: pitch.initial,
  };
  const field = POSITIONS.filter(position => position !== "DH"
    && (card.defense[position].primary || card.defense[position].sample >= 90));
  const defense = Object.fromEntries(Object.entries(card.defense).map(([pos, value]) => [pos, value.runs * 4335]));
  const catcher = clamp(Object.values(card.catcher).reduce((sum, value) => sum + value * 3000, 0), -20, 20);
  return { hitter, pitcher, field, defense, catcher, risk: durability.tier, prospect, recentInjuryDays: durability.history
    .map(row => ({ year: row.year, days: row.days ?? 0 })) };
}

export function withRatings(pool, archive) {
  if (pool.ratingVersion === RATING_VERSION) return pool;
  const models = prepareTalent(pool, archive);
  const players = Object.fromEntries(Object.entries(pool.players).map(([id, player]) =>
    [id, { ...player, draftRating: evaluate(models[id], archive.minor?.prospects?.[id]) }]));
  return {
    ...pool, players, ratingVersion: RATING_VERSION,
    key: [pool.key, RATING_VERSION, archive.capturedAt, archive.minor?.capturedAt ?? "mlb"].join("|"),
  };
}

export function ratingParts(player, role, vacancies, target, eligibleRoles) {
  const kind = role === "SP" || role === "RP" ? "pitcher" : "hitter";
  const report = player.draftRating[kind];
  const conversion = kind === "pitcher" && role === "RP" ? Math.min(7, report.conversion * 16) : 0;
  const hasInjury = player.draftRating.recentInjuryDays.some(row => row.days > 0);
  const durabilityPenalty = hasInjury ? [0, 0, 1.5, 4][player.draftRating.risk] : 0;
  const needPoints = 5 * vacancies / target;
  const rosterPositions = eligibleRoles.filter(pos => pos !== "DH");
  const flexibilityPoints = Math.min(3, Math.max(0, rosterPositions.length - 1) * 1.5);
  const score = clamp(report.score + conversion - durabilityPenalty + needPoints + flexibilityPoints, 0, 100);
  return {
    score, ability: report.score, sample: report.sample, unit: report.unit, projection: report.projection, risk: player.draftRating.risk,
    ratingVersion: RATING_VERSION, needPoints, flexibilityPoints, conversion, durabilityPenalty,
    need: 100 * vacancies / target, flexibility: rosterPositions.length,
  };
}
