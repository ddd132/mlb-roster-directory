import { rates } from "./box-score.js";
import { callupBoard } from "./callups.js";
import { prepareClubLineup } from "./expansion.js";
import { fieldingSkill } from "./fielding.js";
import { BASELINE } from "./forecast-talent.js";
import { drawStrength, projectedTeam } from "./league-forecast.js";
import { calibrateLeaguePlayer } from "./league-talent.js";
import { baserunningProfile, clamp, seeded, sourceRates, stealChances, stealScoreFactor } from "./model.js";
import { fipComponent } from "./war.js";

export const RANKED_COUNTS = [1000, 2000];
export const RANKED_GAMES = BASELINE.games;
const BLOCKS = RANKED_GAMES / 2;
const BALLS_IN_PLAY = 25;
const SAVED_RUNS_PER_OUT = 0.80;
const BASE_BITS = [0, 1, 1, 2, 1, 2, 2, 3];
const BATTING = ["k", "bb", "hbp", "hr", "hit", "double", "triple"];
const PITCHING = BATTING.slice(0, 5);
const sum = (rows, value) => rows.reduce((total, row, i) => total + value(row, i), 0);

export function rankedRosterKey(cards) {
  return JSON.stringify([...cards].sort((a, b) => a.id.localeCompare(b.id))
    .map(({ id, ids, config }) => [id, ids, config]));
}

function average(rows, keys, reference) {
  const total = sum(rows, row => row.weight);
  return Object.fromEntries(keys.map(key => [key, total
    ? sum(rows, row => row.weight * (row.rates[key] ?? reference[key])) / total
    : reference[key]]));
}

function reachFirst(rates) {
  const contact = Math.max(0, 1 - rates.k - rates.bb - rates.hbp);
  const singles = contact * (1 - rates.hr) * rates.hit * Math.max(0, 1 - rates.double - rates.triple);
  return singles + rates.bb + rates.hbp;
}

function prepareRankedTeam(card, pool, board) {
  if (card.ids.length !== 40 || card.ids.some(id => !pool.players[id])) {
    throw new Error("「" + card.name + "」的 40 人名單有缺漏，無法加入排位賽。");
  }
  const { ids, id, name } = card;
  const openingDay = { day: 0, number: 1, date: card.year + "-03-26" };
  const ready = prepareClubLineup(ids, pool, card.config, openingDay, { id, name }, board, {});
  const projection = projectedTeam({ ...ready, reserves: ids.filter(id => !ready.opening.includes(id)) }, pool, true);
  const batting = ["right", "left"].map((hand, index) => {
    const lineup = ready.config.platoon[hand];
    const throws = index === 0 ? "R" : "L";
    const rows = lineup.map(({ id }, spot) => {
      const player = pool.players[id];
      return { weight: 1.10 - spot * 0.025, rates: sourceRates(player.hitting, throws), running: baserunningProfile(player),
        batsLeft: player.bats === "L" || player.bats === "S" && throws === "R" };
    });
    const catcher = lineup.find(slot => slot.position === "C");
    return { rates: average(rows, BATTING, pool.league),
      left: sum(rows, row => row.batsLeft ? row.weight : 0) / sum(rows, row => row.weight),
      runners: rows.map(row => ({ weight: row.weight * reachFirst(row.rates), running: row.running })),
      catcher: fieldingSkill(pool.players[catcher.id], "C") };
  });
  const arms = projection.rows.filter(row => row.outs > 0);
  const pitching = ["R", "L"].map(hand => {
    const available = arms.filter(({ player }) => (player.throws === "L" ? "L" : "R") === hand);
    const rates = stance => average(available.map(({ player, outs }) =>
      ({ weight: outs, rates: sourceRates(player.pitching, stance) })), PITCHING, pool.league);
    const weight = sum(available, row => row.outs);
    const pitcherFactor = weight ? sum(available, ({ player, outs }) => outs * baserunningProfile(player).pitcherFactor) / weight : 1;
    return { weight, right: rates("R"), left: rates("L"), pitcherFactor };
  });
  const errors = ([["right", BASELINE.righthand], ["left", 1 - BASELINE.righthand]])
    .reduce((total, [hand, share]) => total + share * sum(ready.config.platoon[hand].filter(slot => slot.position !== "DH"),
      ({ id, position }) => fieldingSkill(pool.players[id], position).errorRate) / 8, 0);
  const attack = sum(projection.rows, row => row.offense) / RANKED_GAMES;
  const allow = sum(projection.rows, row => row.against) * BASELINE.runsPerEarned / (27 * RANKED_GAMES) + projection.tax;
  return { id, name, projection, batting, pitching, errors, attack, allow };
}

function odds(value) {
  const p = clamp(value, 0.0001, 0.9999);
  return p / (1 - p);
}
const fromOdds = x => x / (1 + x);

function matchupRates(batter, pitcher, reference) {
  const workload = sum(pitcher.pitching, group => group.weight);
  const blend = (key, versus) => sum(pitcher.pitching, (group, hand) => {
    const { rates, left } = batter.batting[hand];
    const weight = workload ? group.weight / workload : hand === 0 ? 1 : 0;
    if (!versus) return weight * rates[key];
    const allowed = group.right[key] * (1 - left) + group.left[key] * left;
    return weight * fromOdds(odds(rates[key]) * odds(allowed) / odds(reference[key]));
  });
  return BATTING.map(key => blend(key, PITCHING.includes(key)));
}

function matchupRunning(batter, pitcher) {
  const workload = sum(pitcher.pitching, group => group.weight);
  const runners = pitcher.pitching.flatMap((group, hand) => {
    const share = workload ? group.weight / workload : Number(hand === 0);
    return batter.batting[hand].runners.map(row => ({ ...row, weight: row.weight * share, pitcherFactor: group.pitcherFactor }));
  });
  const opportunities = sum(runners, runner => runner.weight) || 1;
  // Apply selectivity to each platoon catcher before averaging attempts and successful steals.
  const opponentWorkload = sum(batter.pitching, group => group.weight);
  const rightShare = opponentWorkload ? batter.pitching[0].weight / opponentWorkload : BASELINE.righthand;
  return [0, 1].map(base => {
    let attempt = 0, stolen = 0;
    for (const [hand, { catcher }] of pitcher.batting.entries()) {
      const share = hand === 0 ? rightShare : 1 - rightShare;
      for (const runner of runners) {
        const chance = stealChances(runner.running, { base, inning: 1, outs: 0, lead: 0,
          throwing: catcher.throwing, stealDefense: catcher.stealDefense, pitcherFactor: runner.pitcherFactor });
        if (!chance) continue;
        const tries = runner.weight * share * chance.attempt;
        attempt += tries;
        stolen += tries * chance.success;
      }
    }
    return { attempt: attempt / opportunities, stolen: stolen / opportunities };
  });
}

function thresholds(base, form, field, errors) {
  const [kRate, bbRate, hbpRate, hr, hit, doubles, triples] = base;
  const bb = fromOdds(odds(bbRate) * form);
  const hbp = bb + hbpRate;
  const contact = Math.min(0.95, hbp + fromOdds(odds(kRate) / form));
  const homeRun = (1 - contact) * fromOdds(odds(hr) * form);
  const inPlay = 1 - contact - homeRun;
  const hitRate = clamp(fromOdds(odds(hit) * form) - field / (BALLS_IN_PLAY * SAVED_RUNS_PER_OUT), 0.08, 0.65);
  const safe = inPlay * hitRate;
  const batted = contact + homeRun;
  return [bb, hbp, contact, batted, batted + safe * (1 - doubles - triples),
    batted + safe * (1 - triples), batted + safe, batted + safe + inPlay * (1 - hitRate) * errors];
}

function halfInning(random, line, limits, running, inning, lead) {
  const [walk, hitByPitch, strikeout, homer, single, double, triple, error] = limits;
  let bases = inning > 9 ? 2 : 0, errorRunners = bases;
  let outs = 0, errors = 0, runs = 0, earned = 0;
  while (outs < 3) {
    // Bits 1, 2 and 4 stand for first, second and third base.
    const from = (bases & 3) === 1 ? 1 : (bases & 6) === 2 && outs < 2 ? 2 : 0;
    if (from) {
      const odds = running[from - 1];
      const factor = stealScoreFactor(inning, lead + runs);
      const roll = random();
      if (roll < odds.attempt * factor) {
        const marker = errorRunners & from;
        bases &= ~from;
        errorRunners &= ~from;
        if (roll < odds.stolen * factor) {
          bases |= from << 1;
          errorRunners |= marker << 1;
          line.SB++;
        } else if (++outs === 3) break;
      }
    }
    const roll = random();
    const reachedOnError = roll >= triple && roll < error;
    let scored = 0, unearned = 0;
    if (roll < hitByPitch || reachedOnError) {
      if (reachedOnError) {
        errors++;
        line.AB++;
        line.contact++;
      } else if (roll < walk) line.BB++;
      else line.HBP++;
      const forced = !(bases & 1) ? 1 : bases & 2 ? 7 : 3;
      const moved = (bases & forced) << 1;
      const marked = (errorRunners & forced) << 1;
      scored = moved >> 3;
      unearned = marked >> 3;
      bases = (bases & ~forced) | (moved & 7) | 1;
      errorRunners = (errorRunners & ~forced) | (marked & 7) | Number(reachedOnError);
    } else if (roll >= strikeout && roll < triple) {
      const bags = roll < homer ? 4 : roll < single ? 1 : roll < double ? 2 : 3;
      line.AB++;
      line.H++;
      if (bags === 2) line["2B"]++;
      if (bags === 3) line["3B"]++;
      if (bags === 4) line.HR++;
      else line.contact++;
      if (bags === 4) {
        scored = 1 + BASE_BITS[bases];
        unearned = BASE_BITS[errorRunners];
        bases = errorRunners = 0;
      } else {
        let moved = bases << bags, marked = errorRunners << bags;
        scored = BASE_BITS[moved >> 3];
        unearned = BASE_BITS[marked >> 3];
        if (bags < 3 && (moved & 4) && random() < (bags === 1 ? 0.58 : 0.46)) {
          scored++;
          unearned += Number(Boolean(marked & 4));
          moved &= ~4;
          marked &= ~4;
        }
        bases = (moved & 7) | (1 << (bags - 1));
        errorRunners = marked & 7;
      }
    } else {
      if (roll < strikeout) line.SO++;
      else line.contact++;
      if (roll >= error && (bases & 4) && outs < 2 && random() < 0.14) {
        line.SF++;
        scored = 1;
        unearned = Number(Boolean(errorRunners & 4));
        bases &= 3;
        errorRunners &= 3;
      } else line.AB++;
      if (outs + errors < 3) earned += scored - unearned;
      runs += scored;
      outs++;
      continue;
    }
    runs += scored;
    if (outs + errors < 3) earned += scored - unearned;
  }
  line.R += runs;
  line.earned += earned;
}

function playGame(random, teams, state, totals, lineRates, a, b, day) {
  const home = totals[a], away = totals[b];
  const form = (bat, arm) => Math.sqrt(clamp((state[bat].attack[day] / teams[bat].attack) *
    ((state[arm].allow[day] + state[arm].field[day]) / teams[arm].allow), 0.55, 1.65));
  const homeField = state[a].field[day], awayField = state[b].field[day];
  const homeMatch = lineRates[a][b], awayMatch = lineRates[b][a];
  const homeLimits = thresholds(homeMatch.batting, form(a, b), awayField, teams[b].errors);
  const awayLimits = thresholds(awayMatch.batting, form(b, a), homeField, teams[a].errors);
  const aRuns = home.bat.R, bRuns = away.bat.R, aEarned = home.bat.earned, bEarned = away.bat.earned;
  const aContact = home.bat.contact, bContact = away.bat.contact;
  const aFipNumerator = fipComponent(home.bat), bFipNumerator = fipComponent(away.bat);
  let innings = 0;
  do {
    innings++;
    halfInning(random, home.bat, homeLimits, homeMatch.running, innings, (home.bat.R - aRuns) - (away.bat.R - bRuns));
    halfInning(random, away.bat, awayLimits, awayMatch.running, innings, (away.bat.R - bRuns) - (home.bat.R - aRuns));
  } while (innings < 9 || home.bat.R - aRuns === away.bat.R - bRuns);
  home.O += 3 * innings;
  away.O += 3 * innings;
  home.ER += away.bat.earned - bEarned;
  away.ER += home.bat.earned - aEarned;
  home.RA += away.bat.R - bRuns;
  away.RA += home.bat.R - aRuns;
  home.fipNumerator += fipComponent(away.bat) - bFipNumerator;
  away.fipNumerator += fipComponent(home.bat) - aFipNumerator;
  home.DRS += homeField * (away.bat.contact - bContact) / BALLS_IN_PLAY;
  away.DRS += awayField * (home.bat.contact - aContact) / BALLS_IN_PLAY;
  return home.bat.R - aRuns > away.bat.R - bRuns ? a : b;
}

const emptyTeam = () => ({ bat: { AB: 0, H: 0, "2B": 0, "3B": 0, HR: 0, BB: 0, HBP: 0, SO: 0, SF: 0, R: 0, SB: 0, earned: 0, contact: 0 },
  O: 0, ER: 0, RA: 0, DRS: 0, fipNumerator: 0 });

export function runRankedSeasons(cards, source, { count = RANKED_COUNTS[0], progress = () => {} } = {}) {
  const entrants = [...cards].sort((a, b) => a.id.localeCompare(b.id));
  const size = entrants.length;
  if (size < 2 || new Set(entrants.map(card => card.id)).size !== size) throw new Error("排位賽需要至少兩套不同的完整陣容。");
  if (!Number.isSafeInteger(count) || count < 1 || count > RANKED_COUNTS.at(-1)) throw new Error("排位賽的模擬次數有誤。");
  const pool = { ...source, players: Object.fromEntries(Object.entries(source.players)
    .map(([id, player]) => [id, calibrateLeaguePlayer(player, source.league)])) };
  const board = callupBoard(pool, entrants.map(card => card.ids));
  const teams = entrants.map(card => prepareRankedTeam(card, pool, board));
  const lineRates = teams.map(batter => teams.map(pitcher => ({
    batting: matchupRates(batter, pitcher, pool.league),
    running: matchupRunning(batter, pitcher),
  })));
  const totals = teams.map(emptyTeam);
  const wins = teams.map(() => new Uint32Array(size));
  const seed = "roster-ranking-v1|" + source.statsCapturedAt;
  const end = (BLOCKS - 1) * 2 + 1;
  for (let trial = 0; trial < count; trial++) {
    const random = seeded(seed + "|games|" + trial);
    const state = teams.map(team => drawStrength(team.projection, seeded(seed + "|" + team.id + "|" + trial), end));
    for (let block = 0; block < BLOCKS; block++) {
      // Every offset is a cycle where each roster plays twice. Cycling offsets across trials balances every pairing.
      const offset = (trial * BLOCKS + block) % (size - 1) + 1;
      for (let a = 0; a < size; a++) {
        const b = (a + offset) % size;
        const winner = playGame(random, teams, state, totals, lineRates, a, b, block * 2);
        wins[winner][winner === a ? b : a]++;
      }
    }
    if ((trial + 1) % 20 === 0 || trial + 1 === count) progress(trial + 1, count);
  }
  const matchups = wins.map(row => [...row]);
  const leagueOuts = sum(totals, row => row.O);
  // Align the pooled FIP with the ERA of the same batch of games.
  const fipConstant = (27 * sum(totals, row => row.ER) - 3 * sum(totals, row => row.fipNumerator)) / leagueOuts;
  const table = teams.map(({ id, name }, i) => {
    const won = sum(matchups[i], value => value);
    const games = count * RANKED_GAMES;
    const perOpponent = matchups[i].flatMap((w, j) => {
      const paired = w + matchups[j][i];
      return paired ? [w / paired] : [];
    });
    const winRate = sum(perOpponent, value => value) / perOpponent.length;
    const points = 1500 + 400 * Math.log10(odds(winRate));
    const { bat, RA, O, ER, DRS, fipNumerator } = totals[i];
    return { id, name, index: i, wins: won, games, winRate, points, RS: bat.R / count, RA: RA / count,
      OPS: rates(bat, "bat").OPS, SB: bat.SB / count, ERA: ER * 27 / O, FIP: fipConstant + fipNumerator * 3 / O, DRS: DRS / count };
  }).sort((a, b) => b.points - a.points || (b.RS - b.RA) - (a.RS - a.RA) || a.id.localeCompare(b.id));
  return { count, table, matchups, rosterKey: rankedRosterKey(entrants) };
}
