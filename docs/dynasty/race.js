import { league, groups } from './history.js';
import { qualify } from './playoffs.js?v=33';
const pct = (a) => (a.length ? a.reduce((v, g) => v + Number(g.won), 0) / a.length : 0.5);
function standings(s, order) {
  const logs = {},
    division = {};
  for (const [k, group] of Object.entries(groups(s)))
    for (const t of group.split(' ')) {
      logs[t] = [];
      division[t] = k;
    }
  for (const g of s.results)
    g.pair.forEach((t, i) => logs[t].push({ opp: g.pair[1 - i], won: g.score[i] > g.score[1 - i] }));
  const tied = (t, u) => s.byTeam[t].w === s.byTeam[u].w && s.byTeam[t].l === s.byTeam[u].l;
  const marks = {};
  for (const t of order) {
    const a = logs[t],
      lg = a.filter((x) => league(t, s) === league(x.opp, s));
    marks[t] = [
      pct(lg.filter((x) => tied(x.opp, t))),
      pct(a.filter((x) => division[x.opp] === division[t])),
      pct(lg),
      pct(lg.slice(Math.floor(lg.length / 2))),
    ];
    for (let i = Math.floor(lg.length / 2) - 1; i >= 0; i--) marks[t].push(pct(lg.slice(i)));
  }
  const ranked = order.slice().sort((a, b) => {
    if (!tied(a, b) || league(a, s) !== league(b, s)) return 0;
    for (let i = 0; i < Math.min(marks[a].length, marks[b].length); i++)
      if (marks[b][i] !== marks[a][i]) return marks[b][i] - marks[a][i];
    return 0;
  });
  return { ranked, tied, division, marks };
}
export function seeds(s, order) {
  const { ranked, tied, division, marks } = standings(s, order);
  // Reorder only the slots held by each league, even when equal records are interleaved.
  for (const lg of ['AL', 'NL']) {
    const list = order
      .filter((t) => league(t, s) === lg)
      .sort((a, b) => {
        if (!tied(a, b)) return 0;
        for (let i = 0; i < Math.min(marks[a].length, marks[b].length); i++)
          if (marks[b][i] !== marks[a][i]) return marks[b][i] - marks[a][i];
        return 0;
      });
    ranked.forEach((t, i) => {
      if (league(t, s) === lg) ranked[i] = list.shift();
    });
  }
  const result = qualify(s.year, ranked, groups(s), (t) => league(t, s));
  const ties = [];
  for (const lg of ['AL', 'NL']) {
    const field = result.field[lg],
      out = ranked.filter((t) => league(t, s) === lg && !field.includes(t));
    for (const a of field)
      for (const b of out)
        if (tied(a, b) && ((division[a] === division[b] && field.indexOf(a) < 3) || a === field.at(-1)))
          ties.push([b, a]);
  }
  return { ...result, ties, ranked };
}
