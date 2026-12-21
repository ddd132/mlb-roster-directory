import { restingReliever } from '../draft/lineup.js?v=33';
export const roles = {
  auto: '教練安排',
  SP: '固定先發',
  SW: '機動投手',
  RP: '固定後援',
  CL: '終結者',
  SU: '佈局投手',
  FIRE: '救火投手',
  MR: '中繼',
  LR: '長中繼',
  LRP: '左打對戰',
  MOP: '低張力',
  OFF: '暫停使用',
};
export const starter = (p) => p.pos === 'SP/DH' || p.career.units[0].mu[4] >= 49;
export const bull = (r) => r && !['SP', 'SW', 'auto'].includes(r);
export function planFor(w) {
  const plan = w.teams[w.me].arms || {},
    list = w.ps.filter((p) => p.r === 'P' && p.t === w.me && ['A', 'I', 'M', 'R'].includes(p.s));
  const rank = new Map((plan.order || []).map((id, i) => [id, i]));
  list.sort(
    (a, b) =>
      (rank.get(a.id) ?? 1e5) - (rank.get(b.id) ?? 1e5) ||
      Number(starter(b)) - Number(starter(a)) ||
      Number(b.s === 'A') - Number(a.s === 'A') ||
      b.level - a.level ||
      b.grade - a.grade,
  );
  const order = list.map((p) => p.id),
    role = { ...plan.role };
  return { order, role, back: structuredClone(plan.back || {}), mode: plan.mode || 'auto', list };
}
export function savePlan(w, plan) {
  const { order } = planFor(w),
    ids = new Set(order);
  if (!plan) {
    delete w.teams[w.me].arms;
    return;
  }
  if (
    plan.order.length !== ids.size ||
    new Set(plan.order).size !== ids.size ||
    plan.order.some((id) => !ids.has(id) || !Object.hasOwn(roles, plan.role[id] || 'auto'))
  )
    throw Error('投手名單已變更，請重新排序');
  for (const list of Object.values(plan.back))
    if (list.some((id) => !ids.has(id)) || list.length !== new Set(list).size) throw Error('替補名單重複或已離隊');
  w.teams[w.me].arms = { order: plan.order, role: plan.role, back: plan.back, mode: plan.mode };
}
export function slots(w, plan, day = w.day, usage = w.season.usage) {
  const candidates = plan.list.filter(
    (q) => !bull(plan.role[q.id]) && (starter(q) || ['SP', 'SW'].includes(plan.role[q.id])),
  );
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
  const ids = pen.filter((p) => !restingReliever(w.season.usage[p.id], w.day)).map((p) => p.id);
  const used = new Set(),
    rank = {};
  for (const key of ['CL', 'SU', 'FIRE', 'MR', 'LR', 'LRP', 'MOP']) {
    const list = [...plan.order.filter((id) => plan.role[id] === key), ...(plan.back[key] || [])];
    for (const id of list)
      if (ids.includes(id) && !used.has(id)) {
        rank[key] = id;
        used.add(id);
        break;
      }
  }
  config.assignment = rank;
  config.closer = rank.CL || ids.find((id) => !used.has(id)) || config.closer;
}
