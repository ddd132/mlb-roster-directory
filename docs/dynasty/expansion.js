import { league } from './history.js';
export const expansionDue = (w) => w.phase === 'winter' && w.year >= 1997 && !w.teams.ARI;
export function expansionPool(w, t) {
  return w.ps
    .filter(
      (p) =>
        p.t === t &&
        ['A', 'M', 'R', 'I'].includes(p.s) &&
        (p.sv > 0 || w.year - p.start + 1 >= (p.firstAge >= 19 ? 3 : 4)),
    )
    .sort(
      (a, b) =>
        Number(b.sv >= 1720 && b.tenure >= 5) - Number(a.sv >= 1720 && a.tenure >= 5) ||
        b.grade -
          b.age * 0.52 -
          b.pay / 4e6 +
          Math.min(6, b.level) -
          (a.grade - a.age * 0.52 - a.pay / 4e6 + Math.min(6, a.level)) ||
        a.id - b.id,
    );
}
export function expand(w, selection, stamp) {
  if (!expansionDue(w)) throw Error('目前沒有待辦擴編');
  const draft = (w.expansion ??= { year: w.year, protected: {}, picks: [], round: 0 });
  const r = draft.round,
    teams = Object.keys(w.teams),
    count = r ? 3 : 15;
  const pool = {};
  for (const t of teams) {
    const protectedIds = (draft.protected[t] ??= []);
    const a = expansionPool(w, t).filter(
      (p) => !protectedIds.includes(p.id) && !draft.picks.some((x) => x.id === p.id),
    );
    const list = t === w.me && selection ? selection : a.slice(0, count).map((p) => p.id);
    if (
      list.length !== Math.min(count, a.length) ||
      new Set(list).size !== list.length ||
      list.some((id) => !a.some((q) => q.id === id)) ||
      a.some((q) => q.sv >= 1720 && q.tenure >= 5 && !list.includes(q.id))
    )
      throw Error('請依規定指定保護名單，包含不得交易球員');
    protectedIds.push(...list);
    pool[t] = a.filter((p) => !list.includes(p.id));
  }
  const lost = new Set(),
    quota = { AL: r === 2 ? 7 : 14, NL: r === 2 ? 7 : 14 };
  for (let i = 0; i < (r === 2 ? 14 : 28); i++) {
    const k = draft.picks.length,
      dest = (k === 0 || k === 3 ? 0 : k === 1 || k === 2 ? 1 : k % 2) ^ (w.seed & 1) ? 'ARI' : 'TBA';
    const roster = draft.picks.filter((x) => x.to === dest);
    const merit = (p) =>
      p.grade +
      Math.min(6, p.level) -
      p.age * 0.4 -
      p.pay / 5e6 +
      (roster.filter((x) => x.pos === p.pos).length < (p.r === 'P' ? 15 : p.pos === 'C' ? 3 : 2) ? 9 : 0);
    const pick = teams
      .filter((t) => !lost.has(t) && quota[league(t, w.season)])
      .flatMap((t) => pool[t])
      .sort((a, b) => merit(b) - merit(a) || a.id - b.id)[0];
    if (!pick) throw Error('擴編候選人不足，請檢查名單');
    lost.add(pick.t);
    quota[league(pick.t, w.season)]--;
    draft.picks.push({ id: pick.id, name: pick.name, from: pick.t, to: dest, pos: pick.pos, round: r + 1 });
  }
  if (++draft.round < 3) return;
  for (const [t, name] of [
    ['ARI', 'Arizona Diamondbacks'],
    ['TBA', 'Tampa Bay Devil Rays'],
  ]) {
    w.teams[t] = {
      name,
      dead: Array(10).fill(0),
      dev: 0,
      fees: 0,
      budget: Math.round(Object.values(w.teams).reduce((s, q) => s + q.budget, 0) / Object.keys(w.teams).length),
      policy: 'build',
    };
    stamp(w, t);
  }
  const byId = new Map(w.ps.map((q) => [q.id, q]));
  for (const row of draft.picks) {
    const p = byId.get(row.id);
    if (p.t !== row.from) throw Error('擴編期間球員已異動');
    p.t = row.to;
    p.tenure = 0;
    p.priorTeam = row.from;
    p.s = p.s === 'M' && p.level < 5 ? 'M' : 'R';
    p.recall = 0;
  }
}
