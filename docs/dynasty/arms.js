import { restingReliever } from '../draft/lineup.js?v=33';
export const roles = { CL: '終結者', SU: '佈局投手' };
const onRoster = (p) => ['A', 'R'].includes(p.s) || (p.s === 'I' && p.ilType !== 60);
export const starter = (p) => p.pos === 'SP/DH' || p.career.units[0].mu[4] >= 49;
export const bull = (r) => r && !['SP', 'SW', 'auto'].includes(r);
export function planFor(w) {
  const plan = w.teams[w.me].arms || {},
    list = w.ps.filter((p) => p.r === 'P' && p.t === w.me && onRoster(p));
  const rank = new Map((plan.order || []).map((id, i) => [id, i]));
  list.sort(
    (a, b) =>
      (rank.get(a.id) ?? 1e5) - (rank.get(b.id) ?? 1e5) ||
      Number(starter(b)) - Number(starter(a)) ||
      Number(b.s === 'A') - Number(a.s === 'A') ||
      b.level - a.level ||
      b.grade - a.grade,
  );
  const order = list.map((q) => q.id),
    role = {};
  // Retain the first designation in depth order from old, multi-role saves.
  for (const q of list) {
    const r = plan.role?.[q.id];
    if (['SP', 'SW'].includes(r)) role[q.id] = 'SW';
    else if (bull(r)) role[q.id] = 'RP';
  }
  for (const key of Object.keys(roles)) {
    const q = list.find((q) => plan.role?.[q.id] === key);
    if (q) role[q.id] = key;
  }
  return { order, role, mode: plan.mode || 'auto', list };
}
export function rotationPool(plan) {
  return plan.list.filter((q) => !bull(plan.role[q.id]) && (starter(q) || ['SP', 'SW'].includes(plan.role[q.id])));
}
export function savePlan(w, plan) {
  const team = w.teams[w.me];
  if (!plan) {
    delete team.arms;
    return;
  }
  const ids = new Set(planFor(w).order);
  if (
    plan.order.length !== ids.size ||
    new Set(plan.order).size !== ids.size ||
    plan.order.some((id) => !ids.has(id) || !['auto', 'SP', 'SW', 'RP', 'CL', 'SU'].includes(plan.role[id] || 'auto'))
  )
    throw Error('投手名單已變更，請重新排序');
  const role = {};
  for (const id of plan.order) {
    const r = plan.role[id];
    if (!r || r === 'auto') continue;
    if ((r === 'CL' || r === 'SU') && Object.values(role).includes(r)) throw Error(roles[r] + '只能指定一人');
    role[id] = r === 'SP' ? 'SW' : r;
  }
  team.arms = { order: plan.order, role, mode: plan.mode, cover: team.arms?.cover || {}, version: 34 };
}
export function migrateArms(w) {
  const team = w.teams[w.me];
  if (team?.arms && team.arms.version !== 34) savePlan(w, planFor(w));
}
export function slots(w, plan, day = w.day, usage = w.season.usage) {
  const candidates = rotationPool(plan);
  // Preserve an injured starter's slot even if a 60-day IL move freed a 40-man spot.
  const old = w.teams[w.me].arms;
  if (old && !w.season.october && old.order.some((id) => !plan.order.includes(id))) {
    const missing = w.ps.filter(
      (q) =>
        q.t === w.me &&
        q.s === 'I' &&
        q.ilType === 60 &&
        q.r === 'P' &&
        old.order.includes(q.id) &&
        !bull(old.role[q.id]) &&
        (starter(q) || old.role[q.id] === 'SW'),
    );
    for (const q of missing.sort((a, b) => old.order.indexOf(a.id) - old.order.indexOf(b.id))) {
      const at = candidates.findIndex((p) => old.order.indexOf(p.id) > old.order.indexOf(q.id));
      candidates.splice(at < 0 ? candidates.length : at, 0, q);
    }
  }
  const ready = (q) => q && q.s === 'A' && (usage[q.id]?.until ?? 0) <= day;
  const reserved = candidates.slice(0, 5),
    rest = candidates.slice(5).filter(ready);
  return reserved.map((q) => (ready(q) ? q : rest.shift())).map((q) => q?.id || null);
}
export function manage(w, arms, config, club, plan) {
  const s = w.season,
    po = s.october,
    off = po ? 0 : club.games % 5,
    ids = arms.map((p) => p.id);
  const eligible = (id) => ids.includes(id) && !bull(plan.role[id]);
  const all = plan.order.filter(eligible),
    rotation = slots(w, plan),
    n = po ? w.teams[w.me].strategyPO?.size || 4 : 5;
  let top = po
    ? all.filter((id) => starter(plan.list.find((q) => q.id === id)) || plan.role[id] === 'SP').slice(0, n)
    : rotation;
  let turn = po ? club.games % n : off;
  const due = top[turn],
    back = all.filter((id) => !top.includes(id));
  const candidates = [w.chosenStarter, due, ...back, ...top.slice(turn + 1), ...top.slice(0, turn)].filter(eligible);
  const ok = (id) =>
    w.day - (s.usage[id]?.lastStart ?? -10) >= (po && n === 3 ? 4 : 5) && !restingReliever(s.usage[id], w.day);
  const pick = candidates.find(
    (id) =>
      ok(id) &&
      (top.includes(id) ||
        plan.role[id] === 'SP' ||
        plan.role[id] === 'SW' ||
        starter(plan.list.find((q) => q.id === id))),
  );
  if (pick) {
    top = top.filter((id) => id !== pick && eligible(id));
    config.rotation = [pick, ...top].slice(0, n);
    config.chosen = pick;
  }
  config.limit = po ? w.teams[w.me].strategyPO?.pitches : undefined;
  config.depth = plan;
  config.shortRest = po && n === 3;
  config.pitcherCallups = all;
  if (po) config.strategy = w.teams[w.me].strategyPO?.style || config.strategy;
}
export function bullpen(w, config, pen) {
  const plan = config.depth;
  if (!plan) return;
  const ids = pen
    .filter(
      (p) =>
        !config.rotation?.includes(p.id) &&
        (w.season.usage[p.id]?.until ?? 0) <= w.day &&
        !restingReliever(w.season.usage[p.id], w.day),
    )
    .map((p) => p.id);
  const rank = {};
  // Reserve both available primaries before filling either vacancy.
  for (const key of Object.keys(roles)) {
    const id = ids.find((id) => plan.role[id] === key);
    if (id) rank[key] = id;
  }
  const spare = ids.filter((id) => !Object.values(rank).includes(id));
  for (const key of Object.keys(roles)) if (!rank[key] && spare.length) rank[key] = spare.shift();
  config.assignment = rank;
  config.closer = rank.CL;
}
