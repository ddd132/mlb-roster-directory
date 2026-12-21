import { POSITIONS, centeredAdjustment, clamp, shrink } from "./model.js";

const fieldPositions = POSITIONS.slice(0, -1);
const outfield = ["LF", "CF", "RF"];
const infield = ["2B", "3B", "SS"];
const FIELDING_RULES_VERSION = 7;
export const isOutfield = position => outfield.includes(position);
export const rangeRunValue = position => isOutfield(position) ? 0.90 : 0.75;
const defaultErrorRate = 0.02;
const regularFieldingOuts = 120 * 27;
const seasonChances = { "1B": 300, "2B": 460, "3B": 440, SS: 530, LF: 550, CF: 690, RF: 550 };
const groundPositions = ["1B", "2B", "SS", "3B"];
const groundZones = { L: [0.25, 0.57, 0.82, 1], R: [0.12, 0.34, 0.69, 1] };
const flyZones = { L: [0.24, 0.64, 1], R: [0.35, 0.74, 1] };
const contestedShare = 0.30;

export function fieldingZone(ground, popup, stance, roll) {
  if (ground && roll >= 0.910) return roll < 0.974 ? "P" : "C";
  if (ground) roll = roll / 0.910;
  if (popup) return groundPositions[Math.floor(roll * groundPositions.length)];
  const zones = ground ? groundZones : flyZones;
  const index = zones[stance].findIndex(band => roll < band);
  return (ground ? groundPositions : outfield)[index];
}

function contactDifficulty(meanHit, roll) {
  const hardShare = (1 - contestedShare) * meanHit;
  if (roll < hardShare) return { hit: 0.94 + 0.06 * meanHit, difficulty: "難以攔截的擊球", contest: false };
  if (roll < hardShare + contestedShare) {
    const location = (roll - hardShare) / contestedShare;
    const spread = Math.min(meanHit, 1 - meanHit) * 0.35;
    return { hit: meanHit + spread * (1 - 2 * location), difficulty: "有挑戰的守備機會", contest: true };
  }
  return { hit: 0.06 * meanHit, difficulty: "例行守備", contest: false };
}

// Per ball in play, before the contested-play multiplier. Reference is the
// opportunity mix of the 30 packaged clubs, excluding the expansion roster.
const reference = {
  // [combined center, slope, receiving error, outfield arm, per-BIP limit]
  "1B": [0.00250, 1.10, 0.0057, 0, 0.032],
  "2B": [0.00500, 1.95, 0.0135, 0, 0.038],
  "3B": [0.00640, 1.85, 0.0352, 0, 0.044],
  SS:   [0.00400, 1.95, 0.0256, 0, 0.034],
  LF:   [0.00345, 1.45, 0.0105, 0.0042, 0.032],
  CF:   [0.00485, 1.90, 0.0072, 0.0009, 0.026],
  RF:   [0.00335, 1.45, 0.0124, 0.0036, 0.032],
};

export function fieldingSignal(skill) {
  const [center, width, , , limit] = reference[skill.zone] ?? [0, 1, 0, 0, 0.044];
  const signal = ((skill.range ?? 0) + (skill.positioning ?? 0) - center) * width;
  return clamp(signal, -limit, limit);
}

export function fieldingPlay(meanHit, popup, skill, roll) {
  const [, , averageError, averageArm = 0] = reference[skill.zone] ?? [0, 1];
  const infield = groundPositions.includes(skill.zone);
  const throwRate = infield && !popup ? 0.024 : 0;
  const handling = skill.zone === "P" || skill.zone === "C";
  const receive = handling ? (skill.zone === "P" ? 0.095 : 0.118) : skill.errorRate ?? defaultErrorRate;
  const neutralReceive = handling ? receive : averageError ?? skill.neutralError ?? defaultErrorRate;
  const neutralError = neutralReceive + (1 - neutralReceive) * throwRate;
  const errorRate = receive + (1 - receive) * throwRate;
  const neutral = popup ? { hit: meanHit, difficulty: "內野高飛球", contest: false } : contactDifficulty(meanHit, roll);
  const signal = fieldingSignal(skill);
  // Legacy profiles without a zone describe positioning as a difficulty shift.
  const position = !skill.zone && skill.positioning && !popup
    ? contactDifficulty(clamp(meanHit - signal, 0.06, 0.74), roll) : neutral;
  const range = position !== neutral ? 0 : popup ? signal * 0.12 : neutral.contest ? signal / contestedShare : 0;
  return { difficulty: neutral.difficulty, neutralHit: neutral.hit, neutralError, errorRate, receive,
    arm: (skill.arm ?? 0) - averageArm,
    hit: clamp(position.hit - range, 0.001, 0.999), outExpected: (1 - position.hit) * (1 - neutralError) };
}

export function positionFit(player, position) {
  if (!player?.roles.includes("hitting")) return null;
  if (["P", "SP", "RP"].includes(player.position)) return null;
  if (position === "DH") return "recorded";
  const known = player.fieldPositions ?? fieldPositions.filter(pos =>
    pos === player.position || player.defense[pos]?.recorded || player.defense[pos]?.games > 0);
  if (known.includes(position)) return "recorded";
  if (player.dynastyField) return null; // Dynasty profiles already list every permitted transfer.
  if (position === "1B" && (player.position === "IF" || known.some(pos => infield.includes(pos)))) return "infield-to-first";
  if (isOutfield(position) && known.some(isOutfield)) return position === "CF" ? "corner-to-center" : "outfield";
  if (infield.includes(position) && known.includes("SS")) return "shortstop";
  return null;
}

export const canField = (player, position) => positionFit(player, position) !== null;

export const FIELDING_YEAR_FACTORS = [1, 0.40, 0.20];
const shift = { "corner-to-center": 0.029, outfield: 0.012, shortstop: 0.018, "infield-to-first": 0.015 };

function errorRates(players) {
  return Object.fromEntries(fieldPositions.map(position => {
    let errors = 0, chances = 0;
    for (const player of players) {
      const sample = player.defense[position];
      if (!sample?.chances || sample.errors == null) continue;
      errors += sample.errors;
      chances += sample.chances;
    }
    return [position, shrink(errors, chances, defaultErrorRate)];
  }));
}

function skillFor(player, pos, years, neutralError) {
  let range = 0, rangeSample = 0, positioning = 0, arm = 0, armSample = 0, doublePlay = 0, dpSample = 0;
  const fit = positionFit(player, pos);
  for (const { weight, field, catcher, outs: knownOuts } of years) {
    const [outs, oaa, saved, rangeRuns, armRuns, dpRuns] = field?.[pos] ?? [];
    const totalOuts = outs || knownOuts?.[pos] || 0;
    const nonRange = (armRuns ?? 0) + (dpRuns ?? 0);
    const drsRange = pos === "C" || saved == null ? rangeRuns : saved - nonRange;
    const drsOuts = drsRange == null ? null : drsRange / rangeRunValue(pos);
    const both = Number.isFinite(oaa) && Number.isFinite(drsOuts);
    const rangeSignal = both ? 0.40 * drsOuts + 0.60 * oaa : drsOuts ?? oaa;
    if (Number.isFinite(rangeSignal)) {
      range += weight * rangeSignal;
      rangeSample += weight * totalOuts;
    }
    // Range plus positioning leaves 70% of the combined signal with DRS and 30% with OAA.
    if (both) positioning += weight * 0.30 * (drsOuts - oaa);
    if (Number.isFinite(armRuns)) { arm += weight * armRuns; armSample += weight * totalOuts; }
    if (Number.isFinite(dpRuns)) { doublePlay += weight * dpRuns; dpSample += weight * totalOuts; }
    if (pos === "C" && catcher) {
      // Catching run values are carried separately from range, arm and double plays.
      armSample += weight * totalOuts;
      arm += weight * (catcher.throwing ?? 0);
      doublePlay += weight * (catcher.blocking ?? 0);
      rangeSample += weight * totalOuts;
      range += weight * (catcher.framing ?? 0);
    }
  }
  const { errors, chances } = player.defense[pos];
  const errorRate = fit === "recorded" ? shrink(errors ?? NaN, chances, neutralError) : neutralError + (shift[fit] ?? 0) * 0.23;
  // ABS removes some favorable calls. Center on the observed catching opportunity mix.
  if (pos === "C") return { errorRate, neutralError, range: 0, arm: 0, dp: 0,
    framing: clamp(0.00045 + 1.85 * (range / (rangeSample + 1050) - 0.00026), -0.008, 0.008),
    throwing: clamp(arm / (armSample + 1050), -0.004, 0.004),
    blocking: clamp(doublePlay / (armSample + 1050), -0.003, 0.003) };
  // Keep a partial season at one position from projecting as a full season at the same rate.
  const perChance = 4320 / ((Math.max(rangeSample, regularFieldingOuts) + 700) * seasonChances[pos]);
  return {
    zone: pos, errorRate, neutralError,
    range: clamp(range * perChance - (shift[fit] ?? 0), -0.068, 0.068),
    // Use the run metric as a partial signal for context that ranged outs alone leave out.
    positioning: clamp(positioning * perChance, -0.047, 0.047),
    arm: clamp(arm * 25 / (armSample + 1050), -0.085, 0.085),
    dp: clamp(doublePlay * 27 / (dpSample + 1050), -0.055, 0.055),
  };
}

function calibrateThrowing(catchers) {
  if (!catchers.length) return;
  // Rank measured arms by the effect on runners, weighted by defensive outs for the league baseline.
  catchers.sort((a, b) => a.value - b.value);
  const strong = catchers[Math.ceil(catchers.length * 0.15) - 1].value;
  const weak = catchers[Math.floor(catchers.length * 0.75)].value;
  const adjust = centeredAdjustment(catchers, 0.05);
  for (const { skill, value } of catchers) {
    const adjustment = adjust(value);
    let attempt = 1;
    if (value <= strong && adjustment < 0) attempt = 0.60;
    if (value >= weak && adjustment > 0) attempt = 1.25;
    skill.stealDefense = { adjustment, attempt };
  }
}

export function withFielding(pool, data, forecast) {
  const version = data?.capturedAt ? `${data.capturedAt}|${FIELDING_RULES_VERSION}` : null;
  if (version && pool.fieldingVersion === version) return pool;
  const seasons = Object.keys(forecast?.years ?? data?.years ?? {}).sort().reverse();
  const neutralErrors = errorRates(Object.values(pool.players));
  const catchers = [];
  const players = Object.fromEntries(Object.entries(pool.players).map(([id, player]) => {
    const years = seasons.slice(0, FIELDING_YEAR_FACTORS.length).map((year, index) => ({
      weight: FIELDING_YEAR_FACTORS[index], field: data?.years[year]?.[id], outs: forecast?.years[year]?.field[id],
      catcher: forecast?.years[year]?.catcher[id],
    }));
    const observed = Object.keys(player.defense).filter(pos => pos !== "DH" && (
      positionFit(player, pos) === "recorded" || (data?.minors[id]?.[pos] ?? 0) > 0
      || years.some(row => row.outs?.[pos] > 0 || row.field?.[pos]?.[0] > 0)));
    const updated = { ...player, fieldPositions: observed };
    updated.fielding = Object.fromEntries(fieldPositions.filter(pos => canField(updated, pos))
      .map(pos => [pos, skillFor(updated, pos, years, neutralErrors[pos])]));
    const catcher = updated.fielding.C;
    if (catcher) {
      const weight = years.reduce((sum, row) => Number.isFinite(row.catcher?.throwing)
        ? sum + row.weight * (row.field?.C?.[0] || row.outs?.C || 0) : sum, 0);
      if (weight) catchers.push({ skill: catcher, value: -30 * catcher.throwing, weight });
    }
    const primary = observed.includes(player.position) ? player.position : null;
    for (const [pos, skill] of Object.entries(updated.fielding)) {
      const fit = positionFit(updated, pos);
      if (fit === "recorded") continue;
      let origin = primary && isOutfield(pos) === isOutfield(primary) ? primary
        : isOutfield(pos) ? observed.find(isOutfield) : "SS";
      if (fit === "infield-to-first") {
        origin = infield.includes(primary) ? primary : observed.find(position => infield.includes(position));
      }
      const actual = updated.fielding[origin];
      if (actual) {
        skill.range = clamp(actual.range - shift[fit], -0.097, 0.068);
        skill.positioning = actual.positioning * 0.5;
        if (isOutfield(pos)) skill.arm = actual.arm * 0.75;
      }
    }
    return [id, updated];
  }));
  calibrateThrowing(catchers);
  return { ...pool, players, warParks: data?.parks, fieldingVersion: version };
}

export function fieldingSkill(player, position) {
  const stats = player?.fielding?.[position];
  if (stats) return stats;
  const fit = positionFit(player, position);
  const profile = player?.defense[position];
  const rating = profile?.rating ?? 0;
  return { range: fit === "recorded" ? 0.00115 * rating : -(shift[fit] ?? 0),
    errorRate: fit === "recorded" ? profile?.errorRate ?? defaultErrorRate : defaultErrorRate + (shift[fit] ?? 0) * 0.23,
    neutralError: defaultErrorRate,
    arm: 0, dp: 0, framing: 0, throwing: position === "C" ? rating * 0.00005 : 0, blocking: 0 };
}

export function fieldingValue(player, position) {
  if (position === "DH") return 0;
  const skill = fieldingSkill(player, position);
  if (position === "C") return (skill.framing + skill.throwing + skill.blocking) * 3600;
  const range = skill.range + (skill.positioning ?? 0);
  return (seasonChances[position] ?? 0) * (range * rangeRunValue(position) + ((skill.neutralError ?? defaultErrorRate) - skill.errorRate) * 0.50)
    + 35 * skill.arm + 22 * skill.dp;
}

export function fieldingRuns(line, position, player) {
  if (position === "DH") return 0;
  // The scorer already priced each play, including popups, ARM, DP and CAT.
  // Preserve the projection only for appearances predating play tracking.
  if (Number.isFinite(line.DRS)) {
    const missing = Math.max(0, (line.G ?? 0) - (line.Tracked ?? line.G ?? 0));
    return line.DRS + (missing ? fieldingValue(player, position) * missing / 162 : 0);
  }
  if (line.O == null) return fieldingValue(player, position) * ((line.GS ?? 0) + 0.29 * ((line.G ?? 0) - (line.GS ?? 0))) / 162;
  return (line.OAA ?? 0) * rangeRunValue(position) + (line.ARM ?? 0) + (line.DP ?? 0) + (line.CAT ?? 0)
    + fieldingValue(player, position) * Math.max(0, (line.G ?? 0) - (line.Tracked ?? 0)) / 162;
}
