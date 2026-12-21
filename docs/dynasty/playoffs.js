// Seeding uses the same win percentage, run differential and club ordering as the standings.
export const roundNames = { WC: '外卡賽', DS: '分區系列賽', CS: '聯盟冠軍賽', WS: '世界大賽' };
export const fieldSize = (y) => (y === 2020 ? 8 : y >= 2022 ? 6 : y >= 2012 ? 5 : 4);
const leagues = ['AL', 'NL'];
export function qualify(year, ranked, divisions, league) {
  const field = {},
    division = {};
  for (const [key, list] of Object.entries(divisions)) for (const t of list.split(' ')) division[t] = key;
  for (const lg of leagues) {
    const seen = {},
      groups = [[], [], []];
    for (const t of ranked.filter((t) => league(t) === lg)) {
      const k = division[t],
        place = seen[k] || 0;
      seen[k] = place + 1;
      groups[Math.min(place, year === 2020 ? 2 : 1)].push(t);
    }
    field[lg] = groups.flat().slice(0, fieldSize(year));
  }
  return { field, division };
}
export function makeRound(p, key, start) {
  const count = fieldSize(p.year),
    prior = p.rounds.at(-1),
    series = [];
  const best = key === 'WC' ? (count === 5 ? 1 : 3) : key === 'DS' ? 5 : 7;
  function add(lg, a, b) {
    const seeds = lg === 'MLB' ? p.ranked : p.field[lg];
    if (!a || !b || a === b) throw Error('季後賽對戰資料不完整');
    const clubs = seeds.indexOf(a) < seeds.indexOf(b) ? [a, b] : [b, a];
    if (key === 'WS' && p.year <= 2016) {
      const first = p.year <= 2002 ? (p.year % 2 ? 'NL' : 'AL') : p.allStar;
      if (first && p.field[first].includes(clubs[1])) clubs.reverse();
    }
    series.push({ lg, clubs, wins: [0, 0], games: [], winner: null });
  }
  if (key === 'WS') add('MLB', ...prior.series.map((x) => x.winner));
  else
    for (const lg of leagues) {
      const [a, b, c, d, e, f, g, h] = p.field[lg],
        w = prior?.series.filter((x) => x.lg === lg).map((x) => x.winner);
      if (key === 'WC') {
        if (count === 8) add(lg, a, h);
        add(lg, d, e);
        if (count === 8) add(lg, b, g);
        if (count !== 5) add(lg, c, f);
      } else if (key === 'DS') {
        if (count === 4) {
          const swap = p.division[a] === p.division[d];
          add(lg, a, swap ? c : d);
          add(lg, b, swap ? d : c);
        } else if (count === 8) {
          add(lg, w[0], w[1]);
          add(lg, w[2], w[3]);
        } else {
          add(lg, a, w[0]);
          add(lg, b, count === 5 ? c : w[1]);
        }
      } else add(lg, w[0], w[1]);
    }
  p.rounds.push({ key, start, best, series });
}
export function nextGames(p) {
  if (p.winner) return [];
  const { key, start, series } = p.rounds.at(-1);
  const days =
    p.year === 2020 && ['DS', 'CS'].includes(key)
      ? [0, 1, 2, 3, 4, 5, 6]
      : key === 'WC'
        ? [0, 1, 2]
        : key === 'DS'
          ? [0, 1, 3, 4, 6]
          : [0, 1, 3, 4, 5, 7, 8];
  return series
    .filter((s) => !s.winner)
    .map((s) => {
      const i = s.games.length,
        home =
          key === 'DS' && (p.year <= 1997 || p.year === 2012)
            ? +(i < 2)
            : key === 'WC' || i < 2 || i >= (key === 'DS' ? 4 : 5)
              ? 0
              : 1;
      return { series: s, day: start + days[i], pair: [s.clubs[1 - home], s.clubs[home]] };
    });
}
export function recordDate(p, fixtures, first) {
  const round = p.rounds.at(-1);
  fixtures.forEach(({ series: s }, i) => {
    const g = p.results[first + i],
      winner = g.pair[Number(g.score[1] > g.score[0])];
    s.games.push(first + i);
    if (++s.wins[s.clubs.indexOf(winner)] > round.best / 2) s.winner = winner;
  });
  if (round.series.some((s) => !s.winner)) return;
  if (round.key === 'WS') p.winner = round.series[0].winner;
  else makeRound(p, { WC: 'DS', DS: 'CS', CS: 'WS' }[round.key], fixtures[0].day + 2);
}
