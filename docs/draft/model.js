export const VERSION = "1.0.0";
export const POSITIONS = ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "DH"];
export const POSITION_NAMES = {
  P: "投手", SP: "先發投手", RP: "後援投手", C: "捕手", "1B": "一壘手", "2B": "二壘手",
  "3B": "三壘手", SS: "游擊手", LF: "左外野手", CF: "中外野手", RF: "右外野手",
  OF: "外野手", IF: "內野手", DH: "指定打擊", TWP: "二刀流", UT: "工具人",
};
export const PITCH_NAMES = {
  FF: "四縫線", SI: "伸卡球", FC: "卡特球", CH: "變速球", SL: "滑球", ST: "橫掃滑球",
  CU: "曲球", KC: "彈指曲球", FS: "指叉球", SV: "滑曲球", FO: "叉指球", KN: "蝴蝶球", EP: "超慢球",
};
export const SETTINGS = {
  prior: 100,
  requirements: { C: 3, "1B": 3, "2B": 3, "3B": 3, SS: 3, LF: 3, CF: 3, RF: 3, DH: 3, SP: 5, RP: 8 },
  secondPick: 75,
};
export const SEASON_WEIGHTS = [0.50, 0.30, 0.20];
export const clamp = (x, low, high) => Math.max(low, Math.min(high, x));
const value = (obj, key) => Number.isFinite(obj?.[key]) ? obj[key] : null;
const odds = p => clamp(p, 0.0001, 0.9999) / (1 - clamp(p, 0.0001, 0.9999));
export const shrink = (count, sample, reference, prior = SETTINGS.prior) =>
  sample > 0 && count >= 0 && count <= sample ? (count + prior * reference) / (sample + prior) : reference;

export function seeded(seed) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let word = Math.imul(state ^ state >>> 15, state | 1);
    word ^= word + Math.imul(word ^ word >>> 7, word | 61);
    return ((word ^ word >>> 14) >>> 0) / 4294967296;
  };
}

export function shuffle(items, random) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

export function weighted(weights, roll) {
  let remaining = roll * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < weights.length - 1; index++) {
    remaining -= weights[index];
    if (remaining < 0) return index;
  }
  return weights.length - 1;
}

export function validateSnapshot(snapshot) {
  if (snapshot?.rosterType !== "40Man" || !/^\d{4}-\d{2}-\d{2}$/.test(snapshot.rosterDate)
      || snapshot.teams?.length !== 30 || new Set(snapshot.teams.map(team => team.id)).size !== 30) {
    throw new Error("需要一份完整的 MLB 30 隊 40 人名單");
  }
  const seen = new Set();
  for (const team of snapshot.teams) {
    if (!Array.isArray(team.players) || team.players.length < 4) {
      throw new Error(team.nameZh + "的球員人數不符合選秀條件");
    }
    if (team.apiRosterCount != null && team.apiRosterCount !== team.players.length + (team.exemptPlayers?.length ?? 0)) {
      throw new Error(team.nameZh + "的名單筆數與 MLB 回傳不符");
    }
    for (const player of team.players) {
      if (!Number.isInteger(player.id) || !player.name || !player.position || seen.has(player.id)) {
        throw new Error("名單球員缺少欄位，或出現在兩支球隊");
      }
      seen.add(player.id);
    }
  }
  if (snapshot.playerCount != null && snapshot.playerCount !== seen.size) throw new Error("全聯盟名單筆數不完整");
  return snapshot;
}

export function eventCounts(stat, role) {
  if (!stat) return {};
  const sample = value(stat, role === "hitting" ? "plateAppearances" : "battersFaced");
  const iBB = value(stat, "intentionalWalks");
  const sh = value(stat, "sacBunts");
  const ci = value(stat, "catchersInterference");
  const ko = value(stat, "strikeOuts"), bb = value(stat, "baseOnBalls");
  const hbp = value(stat, "hitBatsmen") ?? value(stat, "hitByPitch");
  const hr = value(stat, "homeRuns"), h = value(stat, "hits");
  const ab = value(stat, "atBats"), sf = value(stat, "sacFlies");
  const regular = [sample, iBB, sh, ci].every(Number.isFinite) ? sample - iBB - sh - ci : null;
  const fair = [ab, ko, sf].every(Number.isFinite) ? ab - ko + sf : null;
  const fairNonHR = Number.isFinite(fair) && Number.isFinite(hr) ? fair - hr : null;
  const nonHR = Number.isFinite(h) && Number.isFinite(hr) ? h - hr : null;
  return {
    k: [ko, regular], bb: [bb != null && iBB != null ? bb - iBB : null, regular], hbp: [hbp, regular],
    hr: [hr, fair], hit: [nonHR, fairNonHR],
    double: [value(stat, "doubles"), nonHR], triple: [value(stat, "triples"), nonHR],
  };
}

function validPair([n, d]) {
  return Number.isFinite(n) && Number.isFinite(d) && d > 0 && n >= 0 && n <= d;
}

function stealCounts(stat) {
  if (!stat) return null;
  const counts = ["hits", "doubles", "triples", "homeRuns", "baseOnBalls", "stolenBases", "caughtStealing"]
    .map(key => value(stat, key));
  const hitByPitch = value(stat, "hitBatsmen") ?? value(stat, "hitByPitch");
  if (![...counts, hitByPitch].every(count => count != null && count >= 0)) return null;
  const [h, doubles, triples, hr, bb, sb, cs] = counts;
  const singles = h - doubles - triples - hr;
  const opportunities = singles + bb + hitByPitch;
  return singles >= 0 && (opportunities || sb || cs) ? { opportunities, sb, cs } : null;
}

function stealHistory(player, role, archive, years) {
  const id = player.originalId ?? player.id;
  let weight = 0, opportunities = 0, sb = 0, cs = 0;
  for (const [index, year] of years.entries()) {
    const counts = stealCounts(archive.models[year]?.season?.[role]?.[id]);
    if (!counts) continue;
    const share = SEASON_WEIGHTS[index];
    weight += share;
    opportunities += share * counts.opportunities;
    sb += share * counts.sb;
    cs += share * counts.cs;
  }
  if (weight) return { opportunities: opportunities / weight, sb: sb / weight, cs: cs / weight };
  const profile = player[role];
  return (profile?.source !== "MiLB" && stealCounts(profile?.stat)) || { opportunities: 0, sb: 0, cs: 0 };
}

function runningYears(archive) {
  return Object.keys(archive?.models ?? {}).sort((a, b) => b - a).slice(0, SEASON_WEIGHTS.length);
}

// Use a common scale on both sides of the mean. Clipping outliers separately would shift the mean again.
export function centeredAdjustment(samples, limit) {
  const total = samples.reduce((sum, row) => sum + row.weight, 0);
  const mean = total ? samples.reduce((sum, row) => sum + row.weight * row.value, 0) / total : 0;
  const span = samples.reduce((max, row) => Math.max(max, Math.abs(row.value - mean)), limit);
  return value => (value - mean) * (limit / span);
}

function eliteSpeedCutoff(archive) {
  const speeds = Object.values(archive?.speed ?? {}).filter(Number.isFinite).sort((a, b) => a - b);
  return speeds.length >= 10 ? Math.min(29, speeds[Math.floor(speeds.length * 0.9)]) : 29;
}

function runningProfile(player, archive, years, cutoff, pitchers) {
  const { opportunities, sb, cs } = stealHistory(player, "hitting", archive, years);
  const sbaRate = (sb + cs + 18 * 0.085) / (opportunities + 18);
  const speed = player.speedObserved !== false && Number.isFinite(player.speed) ? player.speed : null;
  const eliteSpeed = (speed != null && speed >= cutoff) || player.speedPercentile >= 90;
  const estimate = (sb + 18 * (eliteSpeed ? 0.81 : 0.79)) / (sb + cs + 18);
  const sbSuccess = eliteSpeed ? Math.max(0.76, estimate) : estimate;
  const speedFactor = clamp(speed == null ? (sbaRate - 0.085) / 0.20 : (speed - 27) / 3, -1, 1);
  const allowed = stealHistory(player, "pitching", archive, years);
  const allowedRate = (allowed.sb + allowed.cs + 120 * 0.10) / (allowed.opportunities + 120);
  const value = clamp((allowedRate - 0.10) * 1.2, -0.08, 0.08);
  const profile = { sbaRate, sbSuccess, eliteSpeed, speedFactor, pitcherFactor: 1 + value };
  if (allowed.opportunities > 0) pitchers?.push({ profile, value, weight: allowed.opportunities });
  return profile;
}

export function baserunningProfile(player, archive, years) {
  if (player.baserunning?.eliteSpeed != null) return player.baserunning;
  return runningProfile(player, archive, years ?? runningYears(archive), eliteSpeedCutoff(archive));
}

export function withBaserunning(pool, archive) {
  const entries = Object.entries(pool.players);
  if (entries.every(([, player]) => player.baserunning?.eliteSpeed != null)) return pool;
  const years = runningYears(archive);
  const cutoff = eliteSpeedCutoff(archive);
  const pitchers = [];
  const players = Object.fromEntries(entries.map(([id, player]) => [id,
    { ...player, baserunning: runningProfile(player, archive, years, cutoff, pitchers) }]));
  const adjust = centeredAdjustment(pitchers, 0.08);
  for (const { profile, value } of pitchers) profile.pitcherFactor = 1 + adjust(value);
  return { ...pool, players };
}

export function stealScoreFactor(inning, lead) {
  if (lead <= -3) return 0.20;
  if (lead >= 5) return 0.30;
  return inning >= 7 && Math.abs(lead) <= 2 ? 1.15 : 1;
}

export function stealChances(runner, { pitcherFactor = 1, throwing = 0, stealDefense, base, inning, outs, lead }) {
  const stealingThird = base === 1;
  const frequent = runner.sbaRate >= 0.14;
  if (stealingThird && (outs >= 2 || !frequent)) return null;
  const baseline = clamp(runner.sbSuccess, runner.eliteSpeed ? 0.76 : 0.45, 0.94);
  const catcher = stealDefense?.adjustment ?? clamp(-throwing * 30, -0.05, 0.05);
  const selectivity = stealDefense?.attempt ?? 1 + catcher * (catcher < 0 ? 8 : 5);
  // Preserve the pitcher's contribution when comparing the catcher with a league-average receiver for DRS.
  const pitcher = clamp((pitcherFactor - 1) * 0.125, -0.01, 0.01);
  const range = Math.min(0.05, baseline - (runner.eliteSpeed ? 0.70 : 0.45), 0.94 - baseline);
  const neutral = baseline + pitcher * (range / 0.05);
  const adjustment = catcher + pitcher * (1 - Math.abs(catcher) / 0.05);
  const success = baseline + adjustment * (range / 0.05);
  // History counts all trips to first. Convert to eligible windows after base, score and matchup restrictions.
  const availableShare = runner.eliteSpeed && frequent ? 0.75 : 0.85;
  const attempt = Math.min(0.55, runner.sbaRate / availableShare) * (stealingThird ? 0.15 : 1)
    * stealScoreFactor(inning, lead) * selectivity * pitcherFactor * (success < 0.68 ? 0.4 : 1);
  return { attempt, success, neutral };
}

function leagueRates(season) {
  const totals = {};
  for (const stat of Object.values(season.season.hitting)) {
    for (const [key, pair] of Object.entries(eventCounts(stat, "hitting"))) {
      if (!validPair(pair)) continue;
      const total = totals[key] ??= [0, 0];
      total[0] += pair[0];
      total[1] += pair[1];
    }
  }
  return Object.fromEntries(Object.entries(totals).map(([key, [n, d]]) => [key, n / d]));
}

function estimate(stat, role, refs) {
  const numbers = eventCounts(stat, role);
  const details = {};
  const rates = {};
  for (const [key, reference] of Object.entries(refs)) {
    const pair = numbers[key];
    const [n, d] = pair && validPair(pair) ? pair : [null, 0];
    rates[key] = d ? shrink(n, d, reference) : reference;
    details[key] = { n, d, reference, rate: rates[key] };
  }
  return { rates, details };
}

function profile(id, role, archive, refs, years, minor) {
  const sampleKey = role === "hitting" ? "plateAppearances" : "battersFaced";
  const seasons = years.map(year => [year, archive.models[year].season[role][id]])
    .filter(([, stat]) => stat?.[sampleKey] > 0);
  const affiliated = years.flatMap(year => (minor?.years?.[year]?.[role]?.[id] ?? []).map(row => ({ ...row, year })))
    .find(row => row.stat[sampleKey] >= 120);
  const established = seasons.find(([, row]) => row[sampleKey] >= 100);
  const useMinor = !established && affiliated;
  const [year, stat] = established ?? (useMinor ? [affiliated.year, affiliated.stat] : seasons[0] ?? [null, null]);
  const overall = estimate(stat, role, refs[year ?? archive.season]);
  const splits = {};
  const splitRows = useMinor ? null : archive.models[year]?.statSplits?.[role]?.[id];
  for (const [side, row] of Object.entries(splitRows ?? {})) {
    if (row[sampleKey] > 0) splits[side.at(-1).toUpperCase()] = estimate(row, role, overall.rates);
  }
  const { k, bb, hbp, hr, hit, double, triple } = overall.rates;
  const fair = Math.max(0.05, 1 - k - bb - hbp);
  const reach = bb + hbp + fair * (hr + (1 - hr) * hit);
  const slug = fair * (4 * hr + (1 - hr) * hit * (1 + double + 2 * triple)) / Math.max(0.1, 1 - bb - hbp);
  const ground = stat?.groundOuts + stat?.airOuts > 0
    ? shrink(stat.groundOuts, stat.groundOuts + stat.airOuts, 0.46) : 0.46;
  return {
    ...overall, year, stat, splits, source: useMinor ? "MiLB" : "MLB", minorLevel: useMinor ? affiliated.level : null, sample: stat?.[sampleKey] ?? 0,
    metrics: role === "hitting" ? [reach, slug] : [k - bb, -hr],
    ground,
  };
}

const infield = ["2B", "3B", "SS"];
const outfield = ["LF", "CF", "RF"];
function estimateDefense(player, archive, years) {
  const positions = {};
  const sprint = archive.speed?.[player.id];
  const athletic = Number.isFinite(sprint) ? clamp((sprint - 27) * 5, -16, 16) : 0;
  for (const position of POSITIONS.slice(0, -1)) {
    const recent = years.map(year => [year, archive.models[year].season.fielding[player.id]?.[position]])
      .find(([, row]) => row?.games >= 5 || row?.chances >= 12);
    const familiar = Boolean(recent) || player.position === position
      || (player.position === "OF" && outfield.includes(position))
      || (player.position === "IF" && infield.includes(position));
    const cross = (infield.includes(position) && infield.includes(player.position))
      || (outfield.includes(position) && outfield.includes(player.position))
      || (position === "1B" && infield.includes(player.position));
    const [year, sample] = recent ?? [null, null];
    const regionalOaa = year == null ? null : archive.models[year].oaa[player.id]?.[0];
    const rating = sample
      ? clamp(athletic + (Number.isFinite(regionalOaa) ? regionalOaa * 1.5 : 0)
        + (0.02 - shrink(sample.errors, sample.chances, 0.02)) * 320, -36, 38)
      : familiar ? athletic * 0.65 : cross ? -17 + athletic * 0.45 : position === "C" ? -52 : -36;
    positions[position] = {
      rating, familiar, cross, year,
      recorded: years.some(year => (archive.models[year].season.fielding[player.id]?.[position]?.games ?? 0) > 0),
      games: sample?.games ?? 0, chances: sample?.chances ?? 0, errors: sample?.errors ?? null,
      errorRate: sample ? clamp(shrink(sample.errors, sample.chances, 0.02), 0.003, 0.12)
        : familiar ? 0.02 : cross ? 0.037 : 0.064,
      source: sample ? "MLB 守位樣本與收縮估計" : familiar ? "名單主要守位估計" : cross ? "相關守位估計" : "緊急客串估計",
    };
  }
  positions.DH = { rating: 0, familiar: true, cross: false, source: "指定打擊" };
  return positions;
}

function rankProfiles(players, role, weights) {
  const eligible = players.filter(player => player.roles.includes(role));
  const metrics = weights.map((_, index) => eligible.map(player => player[role].metrics[index]).sort((a, b) => a - b));
  for (const player of eligible) {
    const pr = metrics.map((board, index) => {
      const score = player[role].metrics[index];
      const below = board.filter(value => value < score).length;
      return 100 * (below + board.filter(value => value === score).length / 2) / board.length;
    });
    player[role].pr = pr;
    player[role].ability = pr.reduce((sum, value, index) => sum + value * weights[index], 0);
  }
}

export function makePool(snapshot, archive, minor = null, archivedPlayers = []) {
  validateSnapshot(snapshot);
  if (archive?.schema !== 1 || !archive.models?.[archive.season]) throw new Error("無法讀取球季能力資料");
  const years = Object.keys(archive.models).map(Number).sort((a, b) => b - a);
  const refs = Object.fromEntries(years.map(year => [year, leagueRates(archive.models[year])]));
  if (Object.keys(refs[archive.season]).length !== 7) throw new Error("聯盟先驗缺少統計欄位");
  const teams = snapshot.teams.map(({ players, ...team }) => ({ ...team, players: players.map(player => player.id) }));
  const entries = snapshot.teams.flatMap(team => team.players.map(card => [team.id, card]));
  const seen = new Set(entries.map(([, card]) => card.id));
  const affiliates = {};
  for (const affiliate of minor?.affiliates ?? []) {
    const ids = affiliates[affiliate.orgId] ??= [];
    for (const card of affiliate.players) {
      if (seen.has(card.id)) continue;
      entries.push([affiliate.orgId, { ...minor.people[card.id], ...card, affiliate: affiliate.name }]);
      ids.push(card.id);
      seen.add(card.id);
    }
  }
  const callupRankings = Object.fromEntries((minor?.callups ?? []).map(player => [player.id, player]));
  for (const card of minor?.callups ?? []) {
    if (seen.has(card.id)) continue;
    const positions = card.position?.split("/") ?? [];
    const primary = card.listedPosition ?? positions[0];
    const position = ["LHP", "RHP"].includes(primary) ? "P" : primary === "INF" ? "IF" : primary;
    const fieldPositions = [...new Set([card.listedPosition, ...positions])].filter(pos => POSITIONS.includes(pos) && pos !== "DH");
    entries.push([card.orgId, { ...minor.people[card.id], ...card, position: position || "UT", fieldPositions,
      affiliate: card.affiliate ?? "小聯盟新秀",
      throws: minor.people[card.id]?.throws ?? (positions.includes("LHP") ? "L" : "R") }]);
    seen.add(card.id);
  }
  // Imported rosters can contain former players outside the current draft pool.
  for (const card of archivedPlayers) {
    if (seen.has(card.id)) continue;
    entries.push([card.team, card]);
    seen.add(card.id);
  }
  const players = entries.map(([team, card]) => {
    const { id, name, position, positionZh, bats, throws, searchAliases, age } = card;
    const hitting = profile(id, "hitting", archive, refs, years, minor);
    const pitching = profile(id, "pitching", archive, refs, years, minor);
    const hasPitching = ["P", "SP", "RP", "TWP"].includes(position) || pitching.stat?.outs >= 30;
    const hasHitting = !["P", "SP", "RP"].includes(position) || hitting.sample >= 50;
    const roles = [hasHitting ? "hitting" : null, hasPitching ? "pitching" : null].filter(Boolean);
    return {
      id, name, position, positionZh, bats, throws, age, aliases: searchAliases ?? [],
      team, affiliate: card.affiliate, fieldPositions: card.fieldPositions, roles, hitting, pitching, defense: estimateDefense(card, archive, years),
      speed: archive.speed?.[id] ?? (hasHitting ? 27 : 25),
      speedObserved: Number.isFinite(archive.speed?.[id]),
      pitchMix: archive.mix[id] ?? { FF: 48, SI: 9, SL: 21, CH: 13, CU: 9 },
      pitchObserved: Boolean(archive.mix[id]),
      pitchContact: archive.batted[id] ?? {},
    };
  });
  rankProfiles(players.filter(player => !player.affiliate), "hitting", [0.55, 0.45]);
  rankProfiles(players.filter(player => !player.affiliate), "pitching", [0.70, 0.30]);
  return withBaserunning({ teams, players: Object.fromEntries(players.map(player => [player.id, player])),
    rosterDate: snapshot.rosterDate, rosterCapturedAt: snapshot.capturedAt, sourceSeason: archive.season,
    rosterSource: snapshot.rosterSource,
    statsCapturedAt: archive.capturedAt, league: refs[archive.season],
    ...(minor ? { affiliates, parks: minor.parks, aaaDate: minor.aaaDate,
      ...(minor.callups ? { callupRankings } : {}) } : {}) }, archive);
}

export function sourceRates(profile, side) {
  return profile.splits[side]?.rates ?? profile.rates;
}

export function matchup(batter, pitcher, league, fatigue, emergency = false) {
  const hand = pitcher.throws === "L" ? "L" : "R";
  const stance = batter.bats === "S" ? hand === "L" ? "R" : "L" : batter.bats === "L" ? "L" : "R";
  const emergencyHit = !batter.roles.includes("hitting");
  const hitting = emergencyHit ? { ...league, k: league.k * 1.5, bb: league.bb * 0.75,
    hr: league.hr * 0.44, hit: league.hit * 0.78 } : sourceRates(batter.hitting, hand);
  const pitching = sourceRates(pitcher.pitching, stance);
  const adjustedPitching = emergency
    ? { ...league, k: league.k * 0.44, bb: league.bb * 1.62, hr: league.hr * 1.22, hit: league.hit * 1.12 }
    : pitching;
  const baseline = {};
  for (const key of ["k", "bb", "hbp", "hr", "hit"]) {
    const combined = odds(hitting[key]) * odds(adjustedPitching[key]) / odds(league[key]);
    baseline[key] = combined / (1 + combined);
  }
  let k = baseline.k * (1 - 0.17 * fatigue);
  let bb = baseline.bb * (1 + 0.30 * fatigue);
  let hbp = baseline.hbp;
  const scale = Math.min(1, 0.95 / (k + bb + hbp));
  k *= scale;
  bb *= scale;
  hbp *= scale;
  return {
    baseline, target: [k, bb, hbp, 1 - (k + bb + hbp)], fatigue, hand, stance, emergency, emergencyHit,
    hitSplit: Boolean(batter.hitting.splits[hand]), pitchSplit: Boolean(pitcher.pitching.splits[stance]),
    batterHit: hitting.hit, double: hitting.double, triple: hitting.triple,
  };
}

export const PITCH_RESULTS = ["壞球", "看好球", "揮空", "界外", "公平擊球", "觸身球"];
// The absorption table and pitchTransitions must use the same foul/repeat prior.
const pitchBase = [0.370, 0.143, 0.093, 0.286, 0.105, 0.003];

function nextCount(balls, strikes, index) {
  if (index === 0) return balls === 3 ? { end: 1 } : { balls: balls + 1, strikes };
  if (index <= 2) return strikes === 2 ? { end: 0 } : { balls, strikes: strikes + 1 };
  if (index === 3) return { balls, strikes: Math.min(2, strikes + 1) };
  return { end: index === 4 ? 3 : 2 };
}

// Absorption probabilities for three terminal non-contact results and fair contact.
const absorption = Array.from({ length: 4 }, () => Array(3));
for (let balls = 3; balls >= 0; balls--) {
  for (let strikes = 2; strikes >= 0; strikes--) {
    const total = [0, 0, 0, 0];
    let repeat = 0;
    pitchBase.forEach((base, index) => {
      const next = nextCount(balls, strikes, index);
      if (next.end != null) total[next.end] += base;
      else if (next.balls === balls && next.strikes === strikes) repeat += base;
      else absorption[next.balls][next.strikes].forEach((p, i) => { total[i] += base * p; });
    });
    absorption[balls][strikes] = total.map(p => p / (1 - repeat));
  }
}

export function pitchTransitions(balls, strikes, target) {
  const resultWeights = target.map((p, index) => p / absorption[0][0][index]);
  return pitchBase.map((base, index) => {
    const next = nextCount(balls, strikes, index);
    const expected = next.end == null
      ? absorption[next.balls][next.strikes].reduce((sum, p, i) => sum + p * resultWeights[i], 0)
      : resultWeights[next.end];
    return base * expected;
  });
}

export function samplePitch(balls, strikes, target, mix, random) {
  const kinds = Object.keys(mix);
  const typeRoll = random();
  const pitchType = kinds[weighted(Object.values(mix), typeRoll)];
  const weights = pitchTransitions(balls, strikes, target);
  const roll = random();
  const index = weighted(weights, roll);
  const total = weights.reduce((sum, p) => sum + p, 0);
  const low = weights.slice(0, index).reduce((sum, p) => sum + p, 0) / total;
  return { type: pitchType, typeRoll, result: index, roll, interval: [low, low + weights[index] / total],
    ...nextCount(balls, strikes, index) };
}

export function countAfterCall(balls, strikes, call) {
  return nextCount(balls, strikes, call);
}
