import { starter, bull } from './arms.js?v=34';
import { canField } from '../draft/fielding.js';
export function positionsFor(q) {
  const profile = {
    roles: ['hitting'],
    position: q.pos,
    fieldPositions:
      q.pos === 'IF' ? ['2B', '3B', '1B'] : q.pos === 'OF' ? ['LF', 'RF'] : q.pos === 'SP/DH' ? [] : [q.pos],
  };
  return ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'].filter((k) => canField(profile, k));
}
export const quota = (y) => (y < 2020 ? 25 : y === 2020 ? 28 : 26);
export function eligible(w, t, day) {
  const p = w.season.post,
    roster = w.season.cutoff?.[t],
    round = p.rounds.length;
  const ids = roster ? new Set(roster) : null;
  return w.ps.filter(
    (q) =>
      q.t === t &&
      ['A', 'R', 'I'].includes(q.s) &&
      (!ids || ids.has(q.id)) &&
      (p.banned?.[q.id] || 0) < round &&
      (p.usage[q.id]?.until || 0) <= day &&
      w.teams[t].arms?.role[q.id] !== 'OFF',
  );
}
export function autoRoster(w, t, day, choice) {
  const plan = w.teams[t].arms,
    order = plan?.order || [],
    n = quota(w.year),
    a = eligible(w, t, day);
  const quality = (q) =>
    q.grade +
    (q.s === 'A' ? 2 : 0) +
    (plan?.role[q.id] && plan.role[q.id] !== 'auto' ? 14 : 0) +
    (q.id === choice ? 500 : 0);
  a.sort((x, y) => quality(y) - quality(x) || x.id - y.id);
  const chosen = new Set(),
    pick = (filter, num = 1, source = a) => {
      for (const q of source)
        if (!chosen.has(q.id) && filter(q)) {
          chosen.add(q.id);
          if (!--num) break;
        }
    };
  const pitching = a.filter((q) => q.r === 'P'),
    bats = a.filter((q) => q.r === 'B');
  const sp = pitching.filter((q) => starter(q) && !bull(plan?.role[q.id]));
  if (plan) sp.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  pick((q) => q.id === choice);
  pick(() => true, 4, sp);
  pick((q) => !starter(q) || bull(plan?.role[q.id]), Math.max(1, Math.floor(n / 2) - chosen.size), pitching);
  if (chosen.size < Math.floor(n / 2)) pick(() => true, Math.floor(n / 2) - chosen.size, pitching);
  for (const pos of ['C', 'SS', 'CF', '2B', '3B', 'RF', 'LF', '1B'])
    pick((q) => q.pos === pos, pos === 'C' ? 2 : 1, bats);
  if (chosen.size < n) pick(() => true, n - chosen.size, bats);
  if (chosen.size < n && w.year < 2022) pick(() => true, n - chosen.size, pitching);
  return [...chosen];
}
export function registerPO(w, x, game) {
  if (!game) throw Error('本隊尚無系列賽');
  const p = w.season.post,
    r = p.rounds.at(-1),
    a = eligible(w, w.me, game.day),
    ids = x.ids;
  const old = r.rosters?.[w.me];
  const players = ids.map((id) => a.find((q) => q.id === id));
  if (
    new Set(ids).size !== ids.length ||
    players.some((q) => !q) ||
    ids.length > quota(w.year) ||
    players.filter((q) => q.r === 'B').length < 9 ||
    players.filter((q) => q.r === 'P').length < 4 ||
    (w.year >= 2022 && players.filter((q) => q.r === 'P' && q.pos !== 'SP/DH').length > 13) ||
    !players.some((q) => q.pos === 'C') ||
    !players.some((q) => q.r === 'P' && starter(q))
  )
    throw Error('請確認資格、人數、捕手與投手配置');
  if (game.series.games.length && old) {
    const lost = old.filter((id) => !ids.includes(id)),
      added = players.filter((q) => !old.includes(q.id));
    if (
      lost.length !== added.length ||
      lost.some((id) => !(p.usage[id]?.until > game.day)) ||
      lost
        .map((id) => w.ps.find((q) => q.id === id).r)
        .sort()
        .join() !==
        added
          .map((q) => q.r)
          .sort()
          .join()
    )
      throw Error('系列賽中只可同類型替換傷員');
    for (const id of lost) (p.banned ??= {})[id] = p.rounds.length + 1;
  }
  (r.rosters ??= {})[w.me] = ids;
  const positions = x.positions || {},
    entries = Object.entries(positions);
  if (
    entries.some(
      ([id, k]) =>
        !players.some((q) => q.id === +id && (q.r === 'B' || q.pos === 'SP/DH') && positionsFor(q).includes(k)),
    ) ||
    new Set(Object.values(positions)).size !== entries.length
  )
    throw Error('守位重複或球員無法擔任該守位');
  w.teams[w.me].strategyPO = {
    positions,
    size: x.size === 3 ? 3 : 4,
    pitches: Math.max(40, Math.min(120, x.pitches || 105)),
    style: ['rest', 'bullpen', 'leverage'].includes(x.style) ? x.style : 'leverage',
    order: x.order || [],
  };
}
export function rosterDay(w, p, fixtures, day, choice) {
  const r = p.rounds.at(-1),
    out = [];
  r.rosters ??= {};
  for (const t of fixtures.flatMap((g) => g.pair)) {
    const a = eligible(w, t, day),
      ids = (r.rosters[t] ??= autoRoster(w, t, day, t === w.me ? choice : null));
    const team = ids.map((id) => a.find((q) => q.id === id)).filter(Boolean);
    for (const id of ids.slice())
      if (!team.some((q) => q.id === id)) {
        const old = w.ps.find((q) => q.id === id),
          sub = a
            .filter((q) => !ids.includes(q.id) && q.r === old.r)
            .sort((x, y) => Number(y.pos === old.pos) - Number(x.pos === old.pos) || y.grade - x.grade)[0];
        if (sub) {
          (p.banned ??= {})[id] = p.rounds.length + 1;
          ids[ids.indexOf(id)] = sub.id;
          team.push(sub);
          (r.replacements ??= []).push({ day, t, id, to: sub.id });
        }
      }
    out.push(...team.map((q) => ({ ...q, s: 'A' })));
  }
  return out;
}
