import { restingReliever } from '../draft/lineup.js?v=36';
import { starter, bull } from './arms.js?v=34';
import { coverBats, positionsFor, validatePositions } from './positions.js?v=37';
export { positionsFor };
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
  const { assigned } = coverBats(bats);
  for (const id of assigned.keys()) chosen.add(id);
  if (chosen.size < n && [...assigned.keys()].filter(id => positionsFor(bats.find(q => q.id === id)).includes('C')).length < 2)
    pick(q => positionsFor(q).includes('C'), 1, bats);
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
    !players.some((q) => positionsFor(q).includes('C')) ||
    !players.some((q) => q.r === 'P' && starter(q))
  )
    throw Error('請確認資格、人數、捕手與投手配置');
  const positions = x.positions || {};
  validatePositions(players, positions);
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
  w.teams[w.me].strategyPO = {
    positions,
    size: x.size === 3 ? 3 : 4,
    pitches: Math.max(40, Math.min(120, x.pitches || 105)),
    style: ['rest', 'bullpen', 'leverage'].includes(x.style) ? x.style : 'leverage',
    order: x.order || [],
  };
}
// Repair only the AI's game-day copies. Keep series registrations, options
// and the user's manual plan intact, including when replaying a live game.
function repairDepth(w, t, team, eligiblePlayers, day) {
  const p = w.season.post, limit = quota(w.year);
  const regular = new Set(eligiblePlayers.map(q => q.id));
  const reserves = eligiblePlayers.concat(w.ps.filter(q =>
    q.t === t && !regular.has(q.id) && ['A','R'].includes(q.s) &&
    !(p.usage[q.id]?.until > day) && !(q.recall > day) &&
    (p.banned?.[q.id] || 0) < p.rounds.length && w.teams[t].arms?.role[q.id] !== 'OFF'
  )).filter(q => !team.includes(q)).sort((a,b) =>
    Number(regular.has(b.id)) - Number(regular.has(a.id)) ||
    b.grade - a.grade || a.id - b.id);
  const pitcher = q => q.r === 'P';
  const fresh = q => pitcher(q) && day - (p.usage[q.id]?.lastStart ?? -10) >= 5 &&
    !restingReliever(p.usage[q.id], day);
  const start = q => fresh(q) && starter(q);
  const relief = q => fresh(q) && !starter(q);
  function insert(q, keep) {
    const atCap = pitcher(q) && team.filter(x => pitcher(x) && x.pos !== 'SP/DH').length >= 13;
    if (team.length >= limit || atCap) {
      const drop = team.filter(x => !keep.has(x.id) && (!atCap || (pitcher(x) && x.pos !== 'SP/DH')))
        .sort((a,b) => Number(pitcher(b) === pitcher(q)) - Number(pitcher(a) === pitcher(q)) ||
          Number(fresh(a)) - Number(fresh(b)) || a.grade - b.grade)[0];
      if (!drop) return false;
      team.splice(team.indexOf(drop), 1);
    }
    team.push(q);
    reserves.splice(reserves.indexOf(q), 1);
    return true;
  }
  // Re-solve all positions: one addition can free a utility player for another base.
  const defense = a => coverBats(a.filter(q => !pitcher(q)));
  let fit = defense(team);
  while (fit.gaps.length) {
    const sub = reserves.find(q => !pitcher(q) && defense([...team,q]).gaps.length < fit.gaps.length);
    if (!sub) break;
    const keep = new Set(fit.assigned.keys());
    const ace = team.find(start);
    if (ace) keep.add(ace.id);
    if (!insert(sub, keep)) break;
    fit = defense(team);
  }
  // Even if there is no natural defender, supply nine distinct bats.
  const keep = new Set(fit.assigned.keys());
  for (const q of [...team,...reserves]) {
    if (keep.size >= 9) break;
    if (!pitcher(q) && (team.includes(q) || insert(q, keep))) keep.add(q.id);
  }
  const ace = team.find(start) || reserves.find(start);
  if (ace && (team.includes(ace) || insert(ace, keep))) keep.add(ace.id);
  const pen = team.filter(relief);
  for (const q of pen) keep.add(q.id);
  for (const q of reserves.filter(relief)) {
    if (!regular.has(q.id) && pen.length >= 4) break;
    if (pen.length >= 5 || !insert(q, keep)) break;
    pen.push(q);
    keep.add(q.id);
  }
  if (pen.length < 2) {
    for (const q of team.filter(fresh)) keep.add(q.id);
    let depth = team.filter(fresh).length;
    for (const q of reserves.filter(start)) {
      if (depth >= 4 || !insert(q, keep)) break;
      keep.add(q.id);
      depth++;
    }
  }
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
        const need = coverBats(team).gaps;
        const old = w.ps.find((q) => q.id === id),
          sub = a
            .filter((q) => !ids.includes(q.id) && q.r === old.r)
            .sort((x, y) => (need.length && old.r === 'B' ? coverBats([...team,x]).gaps.length - coverBats([...team,y]).gaps.length : 0)
              || Number(y.pos === old.pos) - Number(x.pos === old.pos) || y.grade - x.grade)[0];
        if (sub) {
          (p.banned ??= {})[id] = p.rounds.length + 1;
          ids[ids.indexOf(id)] = sub.id;
          team.push(sub);
          (r.replacements ??= []).push({ day, t, id, to: sub.id });
        }
      }
    if (t !== w.me) repairDepth(w, t, team, a, day);
    out.push(...team.map((q) => ({ ...q, s: 'A' })));
  }
  return out;
}
