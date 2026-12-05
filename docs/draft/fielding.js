import { POSITIONS, clamp } from "./model.js";

const fieldPositions = POSITIONS.slice(0, -1);
const outfield = ["LF", "CF", "RF"];
const infield = ["2B", "3B", "SS"];
const FIELDING_RULES_VERSION = 2;
export const isOutfield = position => outfield.includes(position);
export const rangeRunValue = position => isOutfield(position) ? 0.90 : 0.75;
export const neutralErrorRate = 0.02;

export function positionFit(player, position) {
  if (!player?.roles.includes("hitting")) return null;
  if (["P", "SP", "RP"].includes(player.position)) return null;
  if (position === "DH") return "recorded";
  const known = player.fieldPositions ?? fieldPositions.filter(pos =>
    pos === player.position || player.defense[pos]?.recorded || player.defense[pos]?.games > 0);
  if (known.includes(position)) return "recorded";
  if (position === "1B" && (player.position === "IF" || known.some(pos => infield.includes(pos)))) return "infield-to-first";
  if (isOutfield(position) && known.some(isOutfield)) return position === "CF" ? "corner-to-center" : "outfield";
  if (infield.includes(position) && known.includes("SS")) return "shortstop";
  return null;
}

export const canField = (player, position) => positionFit(player, position) !== null;

const weights = [1, 0.65, 0.4];
const shift = { "corner-to-center": 0.029, outfield: 0.012, shortstop: 0.018, "infield-to-first": 0.015 };

function skillFor(player, pos, years) {
  let range = 0, rangeSample = 0, arm = 0, armSample = 0, doublePlay = 0, dpSample = 0;
  const fit = positionFit(player, pos);
  for (const { weight, field, catcher, outs: knownOuts } of years) {
    const [outs, oaa, saved, rangeRuns, armRuns, dpRuns] = field?.[pos] ?? [];
    const totalOuts = outs || knownOuts?.[pos] || 0;
    const nonRange = (armRuns ?? 0) + (dpRuns ?? 0);
    const drsRange = pos === "C" || saved == null ? rangeRuns
      : rangeRuns == null ? saved - nonRange : 0.80 * rangeRuns + 0.20 * (saved - nonRange);
    const rangeSignal = Number.isFinite(oaa) && Number.isFinite(drsRange)
      ? 0.70 * oaa + 0.30 * drsRange / rangeRunValue(pos) : oaa ?? (drsRange == null ? null : drsRange / rangeRunValue(pos));
    if (Number.isFinite(rangeSignal)) {
      range += weight * rangeSignal;
      rangeSample += weight * totalOuts;
    }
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
  const errorRate = fit === "recorded" ? player.defense[pos].errorRate : neutralErrorRate + (shift[fit] ?? 0) * 0.23;
  if (pos === "C") return { errorRate, range: 0, arm: 0, dp: 0, framing: clamp(range / (rangeSample + 1050), -0.008, 0.008),
    throwing: clamp(arm / (armSample + 1050), -0.004, 0.004),
    blocking: clamp(doublePlay / (armSample + 1050), -0.003, 0.003) };
  return {
    errorRate, range: clamp((rangeSample ? range * 7.5 / (rangeSample + 1050) : 0) - (shift[fit] ?? 0), -0.068, 0.068),
    arm: clamp(arm * 25 / (armSample + 1050), -0.085, 0.085),
    dp: clamp(doublePlay * 27 / (dpSample + 1050), -0.055, 0.055),
  };
}

export function withFielding(pool, data, forecast) {
  const version = data?.capturedAt ? `${data.capturedAt}|${FIELDING_RULES_VERSION}` : null;
  if (version && pool.fieldingVersion === version) return pool;
  const seasons = Object.keys(forecast?.years ?? data?.years ?? {}).sort().reverse();
  const players = Object.fromEntries(Object.entries(pool.players).map(([id, player]) => {
    const years = seasons.slice(0, weights.length).map((year, index) => ({
      weight: weights[index], field: data?.years[year]?.[id], outs: forecast?.years[year]?.field[id],
      catcher: forecast?.years[year]?.catcher[id],
    }));
    const observed = Object.keys(player.defense).filter(pos => pos !== "DH" && (
      positionFit(player, pos) === "recorded" || (data?.minors[id]?.[pos] ?? 0) > 0
      || years.some(row => row.outs?.[pos] > 0 || row.field?.[pos]?.[0] > 0)));
    const updated = { ...player, fieldPositions: observed };
    updated.fielding = Object.fromEntries(fieldPositions.filter(pos => canField(updated, pos)).map(pos => [pos, skillFor(updated, pos, years)]));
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
        if (isOutfield(pos)) skill.arm = actual.arm * 0.75;
      }
    }
    return [id, updated];
  }));
  return { ...pool, players, warParks: data?.parks, fieldingVersion: version };
}

export function fieldingSkill(player, position) {
  const stats = player?.fielding?.[position];
  if (stats) return stats;
  const fit = positionFit(player, position);
  const profile = player?.defense[position];
  const rating = profile?.rating ?? 0;
  return { range: fit === "recorded" ? 0.00115 * rating : -(shift[fit] ?? 0),
    errorRate: fit === "recorded" ? profile?.errorRate ?? neutralErrorRate : neutralErrorRate + (shift[fit] ?? 0) * 0.23,
    arm: 0, dp: 0, framing: 0, throwing: position === "C" ? rating * 0.00005 : 0, blocking: 0 };
}

export function fieldingValue(player, position) {
  if (position === "DH") return 0;
  const skill = fieldingSkill(player, position);
  if (position === "C") return (skill.framing + skill.throwing + skill.blocking) * 3600;
  return 580 * (skill.range * rangeRunValue(position) + (neutralErrorRate - skill.errorRate) * 0.50)
    + 35 * skill.arm + 22 * skill.dp;
}

export function fieldingRuns(line, position, player) {
  if (position === "DH") return 0;
  if (line.O == null) return fieldingValue(player, position) * ((line.GS ?? 0) + 0.29 * ((line.G ?? 0) - (line.GS ?? 0))) / 162;
  return (line.OAA ?? 0) * rangeRunValue(position) + (line.ARM ?? 0) + (line.DP ?? 0) + (line.CAT ?? 0)
    + fieldingValue(player, position) * Math.max(0, (line.G ?? 0) - (line.Tracked ?? 0)) / 162;
}
