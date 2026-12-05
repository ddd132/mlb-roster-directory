import { seeded } from "./model.js";

export const CONTINUATIONS = 400;
const bitCount = mask => Boolean(mask & 1) + Boolean(mask & 2) + Boolean(mask & 4);
const maskFor = bases => bases.reduce((mask, runner, index) => mask | (runner == null ? 0 : 1 << index), 0);

// The continuation model holds league matchup quality constant.
function finish(view, home, year, league, random) {
  let inning = view.inning, bottom = view.side === home, outs = view.outs;
  let lead = view.score[home] - view.score[1 - home], mask = maskFor(view.bases);
  const fair = 1 - league.k - league.bb - league.hbp;
  const walk = league.bb + league.hbp;
  const homer = walk + fair * league.hr;
  const hit = homer + fair * (1 - league.hr) * league.hit;
  const strike = hit + league.k;

  for (;;) {
    if (inning >= 9 && ((bottom && lead > 0) || (outs === 3 && lead !== 0 && (bottom || lead > 0)))) return lead > 0;
    if (outs >= 3) {
      if (bottom) inning++;
      bottom = !bottom;
      outs = 0;
      mask = inning >= 10 && year >= 2020 ? 2 : 0;
      continue;
    }
    const t = random();
    let runs = 0;
    if (t < walk) {
      runs = mask === 7 ? 1 : 0;
      mask = mask & 1 ? (mask & 2 ? 7 : mask | 3) : mask | 1;
    } else if (t < homer) {
      runs = 1 + bitCount(mask);
      mask = 0;
    } else if (t < hit) {
      const length = random();
      const advance = length < league.triple ? 3 : length < league.triple + league.double ? 2 : 1;
      const shifted = mask << advance;
      runs = bitCount(mask) - bitCount(shifted & 7);
      mask = (shifted & 7) | (1 << (advance - 1));
    } else if (t < strike) outs++;
    else if ((mask & 1) && outs < 2 && random() < 0.15) {
      outs += 2;
      if (outs < 3 && (mask & 4)) runs++;
      mask &= 2;
    } else {
      if (outs < 2 && (mask & 4) && random() < 0.22) {
        mask &= 3;
        runs++;
      }
      outs++;
    }
    lead += bottom ? runs : -runs;
  }
}

export function keyPlays(game, league, seed) {
  const cache = new Map();
  const estimate = (view, done = false) => {
    if (done) return view.score[game.home] > view.score[1 - game.home] ? 1 : 0;
    const key = [view.inning, view.side, view.outs, maskFor(view.bases), view.score[0] - view.score[1]].join("/");
    if (cache.has(key)) return cache.get(key);
    let wins = 0;
    for (let run = 0; run < CONTINUATIONS; run++) {
      if (finish(view, game.home, game.year, league, seeded(seed + "|analysis|" + game.number + "|" + run))) wins++;
    }
    const probability = wins / CONTINUATIONS;
    cache.set(key, probability);
    return probability;
  };
  const changes = game.events.filter(event => event.type === "pa" || event.type === "run" && event.outcome !== "AUTO")
    .map(event => {
      const before = estimate(event.before);
      const after = estimate(event.after, event.final);
      return { id: event.id, before, after, difference: after - before, benefited: after >= before ? game.home : 1 - game.home };
    });
  return {
    number: game.number, samples: CONTINUATIONS, home: game.home,
    terminal: game.score[game.home] > game.score[1 - game.home] ? 1 : 0,
    plays: changes.sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || a.id - b.id).slice(0, 3),
  };
}

export function groupStats(games, label, perspective = 0) {
  return {
    label, ids: games.map(game => game.number), w: games.filter(game => game.winner === perspective).length,
    l: games.filter(game => game.winner !== perspective).length,
    r: games.reduce((runs, game) => runs + game.score[perspective], 0),
    ra: games.reduce((runs, game) => runs + game.score[1 - perspective], 0),
  };
}

export function streaks(games, side) {
  let current = 0, wins = 0, losses = 0;
  for (const game of games) {
    current = game.winner === side ? Math.max(0, current) + 1 : Math.min(0, current) - 1;
    wins = Math.max(wins, current);
    losses = Math.max(losses, -current);
  }
  return { current, wins, losses };
}

export function seasonAnalysis(games, side) {
  const groups = (by, label = value => value) => {
    const sets = new Map();
    for (const game of games) {
      const key = by(game);
      if (!sets.has(key)) sets.set(key, []);
      sets.get(key).push(game);
    }
    return [...sets].map(([key, rows]) => ({ key, ...groupStats(rows, label(key), side) }));
  };
  const months = groups(game => game.date.slice(5, 7), key => Number(key) + " 月");
  const venue = groups(game => game.home === side ? "主場" : "客場");
  const margins = groups(game => Math.abs(game.score[0] - game.score[1]) === 1 ? "一分差" : "兩分以上");
  const rotation = groups(game => game.starters[side]);
  const injuries = groups(game => game.statuses?.[side].some(row => row[1] === "unavailable") ? "有球員因傷缺陣" : "名單無球員因傷缺陣");
  const pitching = [side, 1 - side].flatMap(team => [0, 1].map(role => {
    const lines = games.map(game => game.pitching[team][role]);
    const counts = Object.fromEntries(["O", "R", "SO", "BB", "BF"].map(key => [key, lines.reduce((sum, row) => sum + row[key], 0)]));
    const KBB = counts.BF ? (counts.SO - counts.BB) / counts.BF : null;
    const RA9 = counts.O ? counts.R * 27 / counts.O : null;
    return { ...counts, team, role, KBB, RA9 };
  }));
  return { months, venue, margins, rotation, injuries, pitching };
}

export function playerUsage(games, side, id) {
  const reasons = new Map();
  for (const game of games) {
    const status = game.statuses?.[side].find(row => row[0] === id)?.[1];
    if (!status) continue;
    if (!reasons.has(status)) reasons.set(status, []);
    reasons.get(status).push(game.number);
  }
  return [...reasons].map(([status, numbers]) => ({ status, numbers }));
}
