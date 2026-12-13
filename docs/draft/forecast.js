import { makeSchedule } from "./draft.js";
import { BASELINE, FORECAST_VERSION, prepareTalent } from "./forecast-talent.js";
import { RUN_ENV, activeRoster, catcherValue, chooseStarter, planHitting, planPitching, rosterBlueprint, trialRoster, workload } from "./forecast-roster.js";
import { clamp, seeded, shuffle } from "./model.js";

export const FORECAST_TRIALS = 1000;
const SHAPE = 5;
const postseasonDays = [0, 1, 3, 4, 5, 7, 8];
const HOME_WIN = 0.54;
const sum = (x, y) => x + y;

export function pythagenpat(rs, ra, games = BASELINE.games) {
  if (rs <= 0 && ra <= 0) return 0.5;
  const exponent = ((rs + ra) / games) ** 0.287;
  const scored = rs ** exponent, allowed = ra ** exponent;
  return scored / (scored + allowed);
}

export function log5(a, b) {
  const left = clamp(a, 0.000001, 0.999999), right = clamp(b, 0.000001, 0.999999);
  return (left - left * right) / (left + right - 2 * left * right);
}

export function drawScore(random, mean) {
  let intensity = 0;
  for (let i = 0; i < SHAPE; i++) intensity -= Math.log(Math.max(1e-12, random()));
  const bound = Math.exp(-intensity * mean / SHAPE);
  let product = random(), value = 0;
  while (product > bound) {
    value++;
    product *= random();
  }
  return value;
}

function nbWin(runs, allowed) {
  const p = SHAPE / (SHAPE + runs), q = SHAPE / (SHAPE + allowed);
  let a = p ** SHAPE, b = q ** SHAPE, cumulative = 0, win = 0;
  for (let n = 0; n < 70; n++) {
    win += a * (cumulative + b * 0.5);
    cumulative += b;
    if (n > 12 && cumulative >= 0.999999 && a < 0.000001) break;
    a *= (n + SHAPE) * (1 - p) / (n + 1);
    b *= (n + SHAPE) * (1 - q) / (n + 1);
  }
  return win;
}

function meansFor(rs, ra, tilt) {
  const ratio = rs * Math.exp(tilt) / ra;
  const against = (rs + ra) / (1 + ratio);
  return [against * ratio, against];
}

function scoringBias(rs, ra, target) {
  let lo = -2.0, hi = 2.0;
  for (let i = 0; i < 17; i++) {
    const middle = (lo + hi) / 2;
    if (nbWin(...meansFor(rs, ra, middle)) < target) lo = middle;
    else hi = middle;
  }
  return (lo + hi) / 2;
}

function teamTotal() {
  return {
    base: 0, wraa: 0, bs: 0, order: 0, rs: 0, arm: 0, def: 0, defLoss: 0, framing: 0, blocking: 0,
    throwing: 0, ra: 0, ip: 0, pa: [0, 0],
  };
}

function summarize(hitting, pitching) {
  const catcher = catcherValue(hitting.catcher);
  const ra = Math.max(1, pitching.allowed - hitting.defense - catcher);
  return { rs: hitting.rs, ra, arm: pitching.allowed, def: hitting.defense,
    defLoss: hitting.defenseLoss, ...hitting.catcher };
}

function trialSeason(blueprint, schedule, seed, playoffDates, threshold, trace) {
  const random = seeded(seed);
  const finalDay = schedule.at(-1).day;
  const team = trialRoster(blueprint, random, finalDay, playoffDates);
  const hands = shuffle(Array.from({ length: BASELINE.games }, (_, i) =>
    i < Math.round(BASELINE.games * BASELINE.righthand) ? 0 : 1), random);
  const total = teamTotal();
  const ledger = [];
  for (const scheduled of schedule) {
    const { day, number, date } = scheduled;
    const current = activeRoster(team, day);
    const starter = chooseStarter(team, current, day, number);
    const pa = Math.floor(number * BASELINE.pa / BASELINE.games) - Math.floor((number - 1) * BASELINE.pa / BASELINE.games);
    const outs = Math.floor(number * BASELINE.outs / BASELINE.games) - Math.floor((number - 1) * BASELINE.outs / BASELINE.games);
    const hand = hands[number - 1];
    const close = Math.abs(drawScore(random, 3.1) - drawScore(random, 3.1)) <= 2;
    const offense = planHitting(team, current, hand, pa, outs, day, close);
    const pitch = planPitching(team, current, starter, outs, day, random() < 0.42 ? 1 : 0, close, random);
    const score = summarize(offense, pitch);
    for (const key of ["base", "wraa", "bs", "order"]) total[key] += offense[key];
    for (const [key, value] of Object.entries(score)) total[key] += value;
    const pinch = offense.evidence.filter(slot => slot.pinch).length;
    total.pa[hand] += pa - pinch;
    total.pa[1 - hand] += pinch;
    total.ip += outs;
    for (const player of team.states.values()) if (player.illness[day]) player.ilGames++;
    ledger.push({ number, rs: score.rs, ra: score.ra, ...(trace ? {
      date, day, hand, pa, outs, starter: starter.card.id, planned: starter.preferred?.id ?? null,
      load: pitch, offense, moves: current.moves, depth: current.depth, replacements: current.replacements,
      affected: [...team.states.values()].filter(player => player.illness[day]).map(player => player.id),
      active: [...current.active],
    } : {}) });
  }
  const base = pythagenpat(total.rs, total.ra);
  const leverageFip = team.highOuts ? team.highFipSum / team.highOuts : null;
  const leverage = leverageFip === null ? 0 : clamp((RUN_ENV.era - leverageFip) * 1.65 * Math.min(1, team.highOuts / 270), -2.5, 3);
  const pythWins = base * BASELINE.games;
  const adjustedWins = clamp(pythWins + leverage, 1.62, 160.38);
  const bias = scoringBias(total.rs / BASELINE.games, total.ra / BASELINE.games, adjustedWins / BASELINE.games);
  let wins = 0;
  for (const row of ledger) {
    const [scored, allowed] = meansFor(row.rs, row.ra, bias);
    let rs = drawScore(random, scored), ra = drawScore(random, allowed);
    if (rs === ra) {
      if (random() < 0.5) rs++;
      else ra++;
    }
    if (rs > ra) wins++;
    if (trace) {
      row.score = [rs, ra];
      row.rsDraw = scored;
      row.raDraw = allowed;
    }
  }
  return {
    ...total, wins, pythWins, leverage, leverageFip, adjustedWins, base,
    il: [...team.states.values()].reduce((sum, card) => sum + card.ilGames, 0),
    injuryStints: team.stints.filter(stint => stint.from <= finalDay && stint.to > 0).length,
    replacementPA: team.replacementPA, replacementOuts: team.replacementOuts, penTaxOuts: team.extraTaxOuts,
    highOuts: team.highOuts, startingOuts: team.startingOuts, bullpenOuts: team.bullpenOuts, calls: team.activated.size,
    moves: team.promotion, title: wins >= threshold.title, playoff: wins >= Math.min(threshold.title, threshold.wild),
    threshold, team,
    ...(trace ? { ledger, workloads: workload(team), stints: team.stints.filter(stint => stint.from <= finalDay) } : {}),
  };
}

function trialSeries(teams, seed, playoffDates, wins, trace) {
  const random = seeded(seed);
  const home = wins[0] === wins[1] ? (random() < 0.5 ? 0 : 1) : wins[0] > wins[1] ? 0 : 1;
  const series = [0, 0];
  const rows = [];
  const homeOdds = HOME_WIN / (1 - HOME_WIN);
  for (const [index, day] of playoffDates.entries()) {
    const game = index + 1;
    const parkTeam = index < 2 || index >= 5 ? home : 1 - home;
    const active = teams.map(team => activeRoster(team, day, true));
    const starts = teams.map((team, i) => chooseStarter(team, active[i], day, game, true));
    const hands = [starts[1].card.throws === "L" ? 1 : 0, starts[0].card.throws === "L" ? 1 : 0];
    const offenses = teams.map((team, i) => planHitting(team, active[i], hands[i], 38, 27, day, true, true));
    const pitches = teams.map((team, i) => {
      const opponent = teams[1 - i];
      const left = offenses[1 - i].evidence.filter(slot => {
        const bat = opponent.states.get(slot.id)?.bats;
        return bat === "L" || bat === "S" && starts[i].card.throws !== "L";
      }).length;
      return planPitching(team, active[i], starts[i], 27, day, left >= 5 ? 1 : 0, true, random, true);
    });
    const neutral = offenses.map((offense, i) => {
      const result = summarize(offense, pitches[i]);
      return { ...result, p: pythagenpat(result.rs, result.ra, 1) };
    });
    const base = log5(neutral[0].p, neutral[1].p);
    const odds = base / (1 - base) * (parkTeam === 0 ? homeOdds : 1 / homeOdds);
    const probability = odds / (1 + odds);
    const roll = random();
    const winner = roll < probability ? 0 : 1;
    series[winner]++;
    if (trace) rows.push({ game, day: day - playoffDates[0], home: parkTeam, winner, probability, roll, neutral,
      lineups: offenses.map(row => row.evidence), arms: pitches.map(row => row.evidence),
      starters: starts.map(start => start.card.id), hands, series: [...series] });
    if (series[winner] === 4) return { winner, home, score: series, count: game, games: rows };
  }
  throw new Error("七戰四勝推演沒有產生勝方。");
}

export function quantile(values, q) {
  const array = [...values].sort((a, b) => a - b);
  const index = (array.length - 1) * q;
  const lo = Math.floor(index), hi = Math.ceil(index);
  return array[lo] + (array[hi] - array[lo]) * (index - lo);
}

function averages(rows) {
  const outcome = {};
  for (const key of ["wins", "pythWins", "rs", "ra", "base", "wraa", "bs", "order", "arm", "def", "defLoss", "framing",
    "blocking", "throwing", "ip", "leverage", "title", "playoff", "il", "injuryStints", "replacementPA",
    "replacementOuts", "penTaxOuts", "startingOuts", "bullpenOuts", "highOuts", "calls", "moves"]) {
    outcome[key] = rows.reduce((sum, row) => sum + Number(row[key]), 0) / rows.length;
  }
  const wins = rows.map(row => row.wins);
  outcome.low = quantile(wins, 0.10);
  outcome.median = quantile(wins, 0.50);
  outcome.high = quantile(wins, 0.90);
  outcome.histogram = Array(163).fill(0);
  for (const n of wins) outcome.histogram[n]++;
  return outcome;
}

function traceSelected(trials, averages) {
  return trials.reduce((best, row, index) => {
    const gap = [0, 1].map(i => (row.season[i].wins - averages[i].median) ** 2).reduce(sum, 0);
    return best.gap <= gap ? best : { index, gap };
  }, { index: 0, gap: Infinity }).index;
}

export function runForecast(save, pool, archive, { count = FORECAST_TRIALS, progress = () => {} } = {}) {
  if (!Number.isInteger(count) || count < 1 || count > 5000) throw new Error("模擬次數超出範圍。");
  const cards = save.rosters.flat();
  if (save.rosters.some(ids => ids.length !== 40) || new Set(cards).size !== 80 || save.configs.length !== 2) {
    throw new Error("請先完成兩隊 40 人選秀和陣容。");
  }
  const models = prepareTalent(pool, archive, cards);
  const blueprints = save.rosters.map((ids, i) => rosterBlueprint(ids, save.configs[i], models));
  const schedule = makeSchedule(save.year, save.seed);
  const playoffDates = postseasonDays.map(offset => schedule.at(-1).day + 4 + offset);
  const thresholds = archive.thresholds;
  const trials = [];
  const seriesByScore = new Map();
  const winSeries = [0, 0];
  const positions = Array.from({ length: 7 }, () => ({ played: 0, teamA: 0, p: 0 }));

  function one(index, trace = false) {
    const base = save.seed + "|forecast|" + FORECAST_VERSION + "|" + index;
    const threshold = thresholds[Math.floor(seeded(base + "|standings")() * thresholds.length)];
    const outcome = blueprints.map((blueprint, i) => trialSeason(blueprint, schedule, base + "|team|" + i, playoffDates, threshold, trace));
    // Snapshot seasonal workloads before postseason usage starts.
    const season = outcome.map(({ team, ...stats }) => stats);
    const series = trialSeries(outcome.map(row => row.team), base + "|series", playoffDates, season.map(row => row.wins), true);
    return { season, series };
  }

  for (let index = 0; index < count; index++) {
    const { season, series } = one(index);
    winSeries[series.winner]++;
    const key = series.score.join("-");
    seriesByScore.set(key, (seriesByScore.get(key) ?? 0) + 1);
    for (const game of series.games) {
      const row = positions[game.game - 1];
      row.played++;
      row.teamA += game.winner === 0 ? 1 : 0;
      row.p += game.probability;
    }
    trials.push({ season, series: { score: key } });
    if ((index + 1) % 50 === 0 || index + 1 === count) progress(index + 1, count);
  }
  const regular = [0, 1].map(side => averages(trials.map(row => row.season[side])));
  const traceIndex = traceSelected(trials, regular);
  const sample = one(traceIndex, true);
  const mode = [...seriesByScore].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key, n]) =>
    ({ score: key.split("-").map(Number), count: n, probability: n / count }));
  const seriesIndex = trials.findIndex(row => row.series.score === mode[0].score.join("-"));
  const seriesSample = traceIndex === seriesIndex ? sample.series : one(seriesIndex, true).series;
  const rosters = blueprints.map(row => ({
    starter: row.rotation.map(card => card.id), bullpen: row.bullpen.map(card => card.id), batters: row.activeBat.map(card => card.id),
    depth: row.cards.filter(card => !row.opening.has(card.id)).map(card => card.id),
    missing: row.openingReplacement,
  }));
  return {
    version: FORECAST_VERSION, count, rosterDate: pool.rosterDate, sourceCapturedAt: archive.capturedAt, seed: save.seed,
    benchmarkYears: [...new Set(thresholds.map(row => row.year))], rosters, regular,
    sample: { index: traceIndex + 1, season: sample.season },
    series: { wins: winSeries, outcome: mode, byGame: positions, sample: seriesSample, trial: seriesIndex + 1 },
  };
}
