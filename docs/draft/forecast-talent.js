import { POSITIONS, SEASON_WEIGHTS, clamp } from "./model.js";
import { minorEvidence, wobaCounts } from "./minor-talent.js";
import { canField, fieldingValue } from "./fielding.js";
import { pitcherUsageProfile, starterWorkload } from "./pitching-roles.js";

export const FORECAST_VERSION = "3.3.1";
export const POSTSEASON_INJURY_FACTOR = 0.70;
export const BASELINE = {
  games: 162, park: 100, runs: 4.40, pa: 6150, outs: 4335, woba: 0.315, scale: 1.20,
  righthand: 0.72, runsPerEarned: 1.085, replacementRC: 75, replacementFIP: 4.90,
  fip: 4.40 / 1.085, hittingPrior: 180, pitchingPrior: 150,
};
const runPerPA = BASELINE.games * BASELINE.runs / BASELINE.pa;
const injuryAbsence = [[0.05, 0.10, 0.05], [0.12, 0.20, 0.16], [0.25, 0.40, 0.49]];
const fieldPositions = POSITIONS.slice(0, -1);
const lf = ["LF", "CF", "RF"];
const inner = ["2B", "SS", "3B"];
const fin = val => typeof val === "number" && Number.isFinite(val);
const neutral = (value, fallback) => fin(value) ? value : fallback;
export const toWoba = wrc => BASELINE.woba + BASELINE.scale * runPerPA * (wrc / 100 - 1);
export const toWrc = woba => 100 * (1 + (woba - BASELINE.woba) / (BASELINE.scale * runPerPA));

export function leagueInjuryRisk(tier, pitcher, draw = 0.5) {
  const [low, high, long] = injuryAbsence[tier - 1] ?? injuryAbsence[1];
  const unavailable = low + (high - low) * draw;
  const short = pitcher ? 15 : 10;
  // Keep the baseline incident rate per active day. Longer recovery already
  // removes exposure days, so do not reduce the hazard a second time.
  const averageDays = (1 - long) * (short + 2) + long * 62;
  return { short, long, unavailable, hazard: unavailable / ((1 - unavailable) * averageDays) };
}

export function injuryRecovery({ short, long }, random) {
  const draw = random();
  const [min, max] = draw < long ? [60, 90] : draw < long + 0.38 ? [20, 59] : [short, 19];
  const days = min + Math.floor(random() * (max - min + 1));
  return { days, il: days >= 60 ? 60 : short };
}

export function gameInjuryChance(hazard, days, played, postseason) {
  // A bye or travel day should not raise the risk of a new injury in the playoff opener.
  const exposure = (postseason ? 1 : days) * (played ? 1 : 0.5);
  return (1 - (1 - hazard) ** exposure) * (postseason ? POSTSEASON_INJURY_FACTOR : 1);
}

function weightedMean(rows, metric, size, fallback) {
  let total = 0, samples = 0;
  for (const row of rows) {
    if (!fin(row[metric]) || !(row[size] > 0)) continue;
    total += row[metric] * row[size];
    samples += row[size];
  }
  return samples ? total / samples : fallback;
}

function smallSample(value, count, average, size) {
  return count > 0 && fin(value) ? average + (value - average) * count / (count + size) : average;
}

const baseballOuts = value => {
  if (!fin(value)) return 0;
  const whole = Math.floor(value);
  return whole * 3 + Math.round((value - whole) * 10);
};

function splitLeague(splits) {
  const sums = { vl: [0, 0], vr: [0, 0] };
  for (const player of Object.values(splits ?? {})) {
    for (const side of ["vl", "vr"]) {
      const [n, d] = wobaCounts(player[side]);
      sums[side][0] += n;
      sums[side][1] += d;
    }
  }
  const [left, right] = ["vl", "vr"].map(key => sums[key][1] ? sums[key][0] / sums[key][1] : BASELINE.woba);
  return left - right;
}

function makeYears(data) {
  const years = Object.keys(data.years).sort((a, b) => b - a).slice(0, 3);
  return years.map((year, index) => {
    const info = data.years[year];
    const bats = Object.values(info.bat);
    const pitches = Object.values(info.pit);
    const contact = Object.entries(info.contact).map(([id, contact]) => ({ ...contact, PA: info.bat[id]?.PA ?? 0 }));
    return {
      year: Number(year), weight: SEASON_WEIGHTS[index], info, minor: data.minor?.years?.[year],
      context: {
        woba: weightedMean(bats, "wOBA", "PA", BASELINE.woba),
        xwoba: weightedMean(contact, "xwoba", "PA", BASELINE.woba),
        barrel: weightedMean(contact, "barrel_batted_rate", "PA", 8.2),
        chase: weightedMean(contact, "oz_swing_percent", "PA", 28),
        bb: weightedMean(bats, "BB%", "PA", 0.08), k: weightedMean(bats, "K%", "PA", 0.22),
        fip: weightedMean(pitches, "FIP", "TBF", BASELINE.fip),
        xfip: weightedMean(pitches, "xFIP", "TBF", BASELINE.fip),
        siera: weightedMean(pitches, "SIERA", "TBF", BASELINE.fip),
        kbb: weightedMean(pitches, "K-BB%", "TBF", 0.142),
        hard: weightedMean(pitches, "HardHit%", "TBF", 0.40),
        ground: weightedMean(pitches, "GB%", "TBF", 0.43),
        hitSplit: splitLeague(info.splits?.hitting), pitSplit: splitLeague(info.splits?.pitching),
      },
    };
  });
}

function splitDelta(data, defaultDelta, prior) {
  if (!data) return { value: defaultDelta, left: 0, right: 0 };
  const [ln, ld] = wobaCounts(data.vl), [rn, rd] = wobaCounts(data.vr);
  const observed = ld > 0 && rd > 0 ? ln / ld - rn / rd : defaultDelta;
  const sample = ld > 0 && rd > 0 ? 2 * ld * rd / (ld + rd) : 0;
  return { value: smallSample(observed, sample, defaultDelta, prior), left: ld, right: rd };
}

function seasonSignal(value, sample, minor, average) {
  const effective = sample + minor.reduce((total, level) => total + level.effective, 0);
  const sum = minor.reduce((total, level) => total + level.value * level.effective, value * sample);
  return { effective, signal: effective > 0 ? sum / effective : average, minor };
}

function combineSeasons(rows, average, prior) {
  // Every observed season gets its recency weight. A handful of PA/BF can only supply partial evidence.
  const contributions = rows.map(row => row.weight * Math.min(1, row.effective / 100));
  const total = contributions.reduce((sum, weight) => sum + weight, 0);
  let sample = 0, value = 0;
  rows.forEach((row, index) => {
    row.usedWeight = total > 0 ? contributions[index] / total : 0;
    sample += row.usedWeight * row.effective;
    value += row.usedWeight * row.signal;
  });
  return { sample, value: smallSample(value, sample, average, prior) };
}

function battingProjection(player, years) {
  const handPrior = player.bats === "S" ? 0.001 : player.bats === "L" ? -0.014 : 0.010;
  const rows = years.map(({ year, info, context, weight, minor }) => {
    const p = info.bat[player.id], c = info.contact[player.id];
    const pa = p?.PA ?? 0;
    const real = fin(p?.["wRC+"]) ? toWoba(p["wRC+"]) : BASELINE.woba + neutral(p?.wOBA, context.woba) - context.woba;
    const expected = fin(c?.xwoba) ? BASELINE.woba + c.xwoba - context.xwoba : null;
    const skill = clamp(
      0.00032 * (neutral(c?.barrel_batted_rate, context.barrel) - context.barrel)
      - 0.00012 * (neutral(c?.oz_swing_percent, context.chase) - context.chase)
      + 0.020 * (neutral(p?.["BB%"], context.bb) - context.bb) - 0.013 * (neutral(p?.["K%"], context.k) - context.k),
      -0.011, 0.011,
    );
    const blend = expected === null ? real : 0.65 * real + 0.35 * expected;
    const signal = seasonSignal(clamp(blend + skill, 0.205, 0.49), pa,
      minorEvidence(minor, player.id, "hitting", BASELINE.woba), BASELINE.woba);
    const baserunning = p?.wBsR ?? p?.BsR;
    const fallback = ["wSB", "WSB", "UBR", "wGDP"].reduce((sum, key) =>
      sum + ((key === "WSB" && fin(p?.wSB)) ? 0 : neutral(p?.[key], 0)), 0);
    const bs = pa > 0 ? (baserunning ?? fallback) / (pa + 220) : 0;
    const difference = splitDelta(info.splits?.hitting?.[player.id], handPrior + context.hitSplit * 0.20, 135);
    return { year, weight, pa, age: p?.Age, actual: p?.["wRC+"] ?? null, expected: c?.xwoba ?? null,
      raw: p?.wOBA ?? null, ...signal, bs, split: difference };
  });
  const combined = combineSeasons(rows, BASELINE.woba, BASELINE.hittingPrior);
  const age = player.age ?? rows.find(row => fin(row.age))?.age ?? null;
  const adjustment = !combined.sample || !fin(age) ? 0 : age <= 26 ? Math.min(0.006, (27 - age) * 0.0012)
    : -Math.min(0.027, Math.max(0, age - 30) * 0.0018 + Math.max(0, age - 34) * 0.0012);
  const woba = clamp(combined.value + adjustment, 0.23, 0.45);
  const sample = combined.sample;
  const delta = clamp(rows.reduce((sum, row) => sum + row.weight * row.split.value, 0), -0.065, 0.065);
  const splitSample = rows.reduce((sum, row) => sum + row.split.left + row.split.right, 0);
  const vs = [woba - 0.28 * delta, woba + 0.72 * delta];
  return { woba, wrc: toWrc(woba), vs, rows, sample, age, ageAdjustment: adjustment, splitSample,
    bs: rows.reduce((sum, row) => sum + row.usedWeight * row.bs, 0),
    sigma: 0.012 + 0.017 * (400 / (sample + 400)) + (age && age < 26 ? 0.006 : 0),
  };
}

function pitchingProjection(player, years, minorOuts) {
  const handPrior = player.throws === "L" ? -0.012 : 0.010;
  const rows = years.map(({ year, info, context, weight, minor }) => {
    const p = info.pit[player.id];
    const bf = p?.TBF ?? 0;
    const fip = fin(p?.["FIP-"]) && p["FIP-"] > 0 ? BASELINE.fip * p["FIP-"] / 100
      : BASELINE.fip + neutral(p?.FIP, context.fip) - context.fip;
    const parts = [];
    if (fin(p?.SIERA)) parts.push(BASELINE.fip + p.SIERA - context.siera);
    if (fin(p?.["xFIP-"]) && p["xFIP-"] > 0) parts.push(BASELINE.fip * p["xFIP-"] / 100);
    else if (fin(p?.xFIP)) parts.push(BASELINE.fip + p.xFIP - context.xfip);
    const forecast = parts.length ? parts.reduce((sum, x) => sum + x, 0) / parts.length : fip;
    const stuff = neutral(p?.sp_stuff, 100), loc = neutral(p?.sp_location, 100);
    const inputs = clamp((100 - stuff) * 0.011 + (100 - loc) * 0.009
      + (context.kbb - neutral(p?.["K-BB%"], context.kbb)) * 1.65, -0.48, 0.55);
    const signal = seasonSignal(clamp(0.60 * fip + 0.40 * forecast + inputs, 1.8, 7.4), bf,
      minorEvidence(minor, player.id, "pitching", BASELINE.fip), BASELINE.fip);
    const contact = smallSample((neutral(p?.["HardHit%"], context.hard) - context.hard) * 1.25
      - (neutral(p?.["GB%"], context.ground) - context.ground) * 0.78, bf, 0, 225);
    const split = splitDelta(info.splits?.pitching?.[player.id], handPrior + context.pitSplit * 0.20, 145);
    return { year, weight, bf, age: p?.Age, ipOuts: baseballOuts(p?.IP), start: p?.GS ?? 0, g: p?.G ?? 0,
      fip: p?.FIP ?? null, siera: p?.SIERA ?? null, xfip: p?.xFIP ?? null,
      stuff, loc, stuffObserved: fin(p?.sp_stuff), ...signal, contact, split,
      velocity: p?.pfxvFA ?? p?.pfxvSI ?? p?.vFA ?? p?.vSI ?? null };
  });
  const mostRecent = rows[0];
  const combined = combineSeasons(rows, BASELINE.fip, BASELINE.pitchingPrior);
  const age = player.age ?? rows.find(row => fin(row.age))?.age ?? null;
  const ageAdjustment = !combined.sample || !fin(age) ? 0 : age < 26 ? -Math.min(0.11, (26 - age) * 0.023)
    : Math.min(0.46, Math.max(0, age - 31) * 0.043);
  const fip = clamp(combined.value + ageAdjustment, 2.10, 6.35);
  const contact = rows.reduce((sum, row) => sum + row.usedWeight * row.contact, 0);
  const sample = combined.sample;
  const delta = rows.reduce((sum, row) => sum + row.weight * row.split.value, 0);
  const splitSample = rows.reduce((sum, row) => sum + row.split.left + row.split.right, 0);
  const platoon = clamp(delta * 22, -0.99, 0.99);
  const seenStarter = rows.find(row => row.start >= 4);
  const initial = seenStarter ? clamp(seenStarter.ipOuts / 3 / Math.max(1, seenStarter.start + (seenStarter.g - seenStarter.start) * 0.2), 3.65, 6.5) : 4.55;
  const previous = mostRecent.ipOuts + (minorOuts[player.id] ?? 0);
  const seasons = rows.map(row => ({ starts: row.start, games: row.g, outs: row.ipOuts, minor: row.minor }));
  const usage = pitcherUsageProfile(player.position, seasons, player.pitching?.stat);
  const starter = usage.role !== "relief";
  const sinker = player.pitchMix?.SI ?? 0;
  const breaking = ["SL", "ST", "CU", "KC", "FS", "SV"].reduce((sum, pitch) => sum + (player.pitchMix?.[pitch] ?? 0), 0);
  const velocity = rows.find(row => fin(row.velocity))?.velocity ?? 93;
  const stuff = rows.reduce((sum, row) => sum + row.weight * row.stuff, 0);
  const conversion = sinker > 56 || stuff < 93 && breaking < 29 ? clamp(0.20 + (velocity - 91) * 0.018, 0.20, 0.30)
    : clamp(0.40 + (velocity - 94) * 0.025 + (stuff - 100) * 0.004 + (breaking - 30) * 0.0012, 0.35, 0.55);
  const youngCap = age <= 26 && age > 0 && previous < 375 ? Math.min(450, Math.max(108, previous + (age <= 23 ? 96 : 114))) : null;
  const workload = starterWorkload({ ...player, draftRating: { pitcher: { ...usage, seasons, inningsCap: youngCap } } });
  return {
    seasonLimit: workload.outs, fip, ra9: fip * BASELINE.runsPerEarned + contact, vs: [platoon * -0.28, platoon * 0.72], rows, sample,
    age, ageAdjustment, splitSample, initial, ...usage, starter, conversion, previous, youngCap, velocity, stuff,
    sigma: (starter ? 0.24 : 0.36) + 0.28 * (300 / (sample + 300)) + (age && age < 26 ? 0.07 : 0),
  };
}

function defensiveProjection(player, years) {
  const latest = years[0].info.field[player.id] ?? {};
  const preceding = years[1].info.field[player.id] ?? {};
  const main = player.position === "OF"
    ? [...lf].sort((a, b) => (latest[b] ?? 0) - (latest[a] ?? 0))[0] : player.position;
  let runsPerOut = 0;
  const catcher = { framing: 0, blocking: 0, throwing: 0 };
  for (const { weight, info } of years) {
    const field = info.field[player.id];
    const entry = info.defense[player.id];
    if (entry && field) {
      const innings = Object.values(field).reduce((sum, outs) => sum + outs, 0);
      runsPerOut += weight * neutral(entry[1], 0) / (innings + 360);
    }
    const c = info.catcher[player.id];
    if (field?.C > 0) {
      for (const skill of Object.keys(catcher)) catcher[skill] += weight * neutral(c?.[skill], 0) / (field.C + 360);
    }
  }
  const defense = {};
  for (const pos of fieldPositions) {
    const secondary = (latest[pos] ?? 0) + (preceding[pos] ?? 0) >= 9;
    let penalty = 0;
    if (pos !== main) {
      if (secondary) penalty = 3;
      else if (main === "SS" && inner.includes(pos)) penalty = 5;
      else if ((inner.includes(main) && inner.includes(pos)) || lf.includes(main) && lf.includes(pos)) penalty = pos === "CF" ? 11 : 7;
      else if (pos === "C") penalty = 22;
      else if (pos === "SS" || pos === "CF") penalty = 17;
      else penalty = 10;
    }
    const oaaRate = pos === "C" || penalty >= 10 ? 0 : runsPerOut;
    defense[pos] = { penalty, runs: clamp(oaaRate, -0.022, 0.018) - penalty / 4335,
      sample: (latest[pos] ?? 0) + (preceding[pos] ?? 0), primary: pos === main };
  }
  defense.DH = { penalty: 0, runs: 0, sample: 0, primary: player.position === "DH" };
  return { defense, catcher, main };
}

export function injuryTier(player, years, bat, pit) {
  const injury = years.map(({ info, weight, year }) => ({ year, weight, ...(info.il[player.id] ?? {}) }));
  const burden = injury.reduce((sum, row) => sum + row.weight * (row.days ?? 0), 0);
  const long = injury.some(row => row.weight >= 0.30 && row.long);
  const age = bat.age ?? pit.age;
  const observed = bat.rows.filter((row, i) => row.pa >= 100 || pit.rows[i].bf >= 70).length;
  const tier = burden >= 41 || long && burden >= 27 ? 3
    : burden >= 14 || observed <= 1 || (age ?? 28) >= 34 || player.position === "C" && burden >= 8 ? 2 : 1;
  return { tier, history: injury, burden, observed };
}

export function prepareTalent(pool, archive, ids = Object.keys(pool.players)) {
  if (!archive?.years || Object.keys(archive.years).length !== 3 || !archive.thresholds?.length) {
    throw new Error("三季能力資料或季後賽比較基準載入失敗。");
  }
  const years = makeYears(archive);
  return Object.fromEntries(ids.map(id => {
    const player = pool.players[id];
    const bat = battingProjection(player, years);
    const pitch = pitchingProjection(player, years, archive.minorOuts ?? {});
    const observed = POSITIONS.filter(position => position !== "DH" && (
      player.fieldPositions?.includes(position) || player.position === position || player.defense?.[position]?.recorded
      || years.some(({ info }) => info.field[player.id]?.[position] > 0)));
    const fieldable = POSITIONS.filter(position => canField({ ...player, fieldPositions: observed }, position));
    const field = defensiveProjection(player, years);
    if (player.fielding) {
      for (const position of fieldable) {
        if (position !== "C") field.defense[position].runs = fieldingValue(player, position) / 4335;
      }
    }
    return [id, {
      id: player.id, name: player.name, position: player.position,
      bats: player.bats, throws: player.throws, roles: player.roles, bat, pitch,
      ...field, fieldable,
      durability: injuryTier(player, years, bat, pitch),
    }];
  }));
}

export function replacement(id, role, position = "DH") {
  const woba = toWoba(BASELINE.replacementRC);
  const defense = Object.fromEntries(POSITIONS.map(key => [key, { penalty: key === "DH" ? 0 : 7, runs: key === "DH" ? 0 : -7 / 4335 }]));
  return { id, replacement: true, roles: [role], position, main: position, bats: "R", throws: "R",
    bat: { woba, wrc: BASELINE.replacementRC, vs: [woba, woba], bs: 0, sigma: 0 },
    pitch: { fip: BASELINE.replacementFIP, ra9: BASELINE.replacementFIP * BASELINE.runsPerEarned,
      vs: [0, 0], initial: 4.2, starter: false, youngCap: null, conversion: 0, sigma: 0 },
    defense, catcher: { framing: 0, blocking: 0, throwing: 0 }, durability: { tier: 2 } };
}
