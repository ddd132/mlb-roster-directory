import { POSITIONS } from '../draft/model.js';
import { fieldingSkill } from '../draft/fielding.js?v=36';
import { history } from './data/positions.js?v=36';

const fallback = { IF: ['2B', '3B', '1B'], OF: ['LF', 'CF', 'RF'] };
const outfield = ['LF', 'CF', 'RF'];
const corners = ['LF', 'RF'];
const middle = ['1B', '2B', '3B', 'SS', ...outfield];
const shifts = { C: ['1B'], '1B': corners, '3B': ['1B', ...corners], SS: middle, '2B': middle,
  LF: corners, RF: corners, CF: outfield };

export function originals(q) {
  if (q.r === 'P' || q.pos === 'SP/DH') return [];
  return history[q.id] || fallback[q.pos] || (shifts[q.pos] ? [q.pos] : []);
}
export function positionsFor(q) {
  if (q.pos === 'SP/DH') return ['DH'];
  if (q.r === 'P' || ['P', 'RP', 'SP'].includes(q.pos)) return [];
  const base = originals(q);
  // Only use original positions as sources. A corner conversion never unlocks CF.
  const allowed = new Set(['DH', ...base]);
  for (const pos of base) for (const k of shifts[pos]) allowed.add(k);
  if (outfield.includes(base[0])) allowed.add('CF');
  if (!base.length && q.pos === '?') for (const k of corners) allowed.add(k);
  return POSITIONS.filter(k => allowed.has(k));
}
export function configureDefense(player, q, rating) {
  const base = originals(q);
  player.dynastyField = true;
  player.fieldPositions = positionsFor(q);
  player.defense = Object.fromEntries(player.fieldPositions.map(k => [k, { rating }]));
  player.fielding = {};
  for (const k of player.fieldPositions) {
    if (k === 'DH' || base.includes(k)) continue;
    const cost = k === 'CF' ? .029 : corners.includes(k) ? .012 : k === '1B' ? .015 : .018;
    const skill = fieldingSkill(player, k);
    player.fielding[k] = { ...skill, range: skill.range - cost, errorRate: skill.errorRate + cost * .23 };
  }
}
export const isBat = q => q.r === 'B' || q.pos === 'SP/DH';
export const readyBat = (w, q) => q.t === w.me && q.s === 'A' && isBat(q) && !(w.season.usage[q.id]?.until > w.day);
// Find a complete defense while preserving requested starters. Move an
// unassigned utility player to another open slot if a specialist needs theirs.
export function coverBats(players, positions = {}) {
  const options = players.filter(isBat).map(q => [q, positionsFor(q)]);
  const taken = new Set(Object.values(positions));
  const assigned = new Map();
  function fill(k, seen) {
    for (const [q, allowed] of options) {
      if (positions[q.id] || seen.has(q.id) || !allowed.includes(k)) continue;
      seen.add(q.id);
      if (!assigned.has(q.id) || fill(assigned.get(q.id), seen)) {
        assigned.set(q.id, k);
        return true;
      }
    }
    return false;
  }
  const gaps = POSITIONS.filter(k => !taken.has(k) && !fill(k, new Set()));
  return { assigned, gaps };
}
export function validatePositions(players, positions) {
  const byId = new Map(players.map(p => [String(p.id), p]));
  const taken = new Set();
  for (const [id, k] of Object.entries(positions)) {
    const p = byId.get(id);
    if (!p || !isBat(p)) throw Error('球員不在可出賽名單，請重新安排');
    if (!positionsFor(p).includes(k)) throw Error(p.name + ' 無法擔任該守位');
    if (taken.has(k)) throw Error('守位重複，' + k + ' 只能指定一人');
    taken.add(k);
  }
  if (taken.size) {
    const { gaps } = coverBats(players, positions);
    if (gaps.length > coverBats(players).gaps.length)
      throw Error('指定後無人可守 ' + gaps.join('、') + '，請調整先發或先補足一軍名單');
  }
}
// fieldPlan remains the v36 id -> position map. Only deliberate overrides are saved.
// Computed lineups never become a new plan, including after a save/reload.
const ownedBat = (w,q) => q.t === w.me && isBat(q) && ['A','I','R'].includes(q.s);
export function baseBats(w) {
  const plan = w.teams[w.me].fieldPlan || {};
  return w.ps.filter(q => ownedBat(w,q) && (q.s !== 'R' || plan[q.id]));
}
const invert = plan => Object.fromEntries(Object.entries(plan || {}).map(([id,k])=>[k,+id]));
function overrides(w, byId) {
  const cur = w.teams[w.me].fieldChanges;
  if (!cur || cur.year !== w.year) return {auto:false, slots:{}};
  const slots = {};
  for (const [k, pick] of Object.entries(cur.slots)) {
    // The entire substitution chain expires when its missing starter is active again.
    if (pick.untilId && (!byId.has(pick.untilId) || readyBat(w,byId.get(pick.untilId)))) continue;
    if (pick.id && !byId.has(pick.id)) continue;
    slots[k] = pick;
  }
  return { auto:cur.auto, slots };
}
export function syncFields(w) {
  const team = w.teams[w.me];
  if (!team || !(team.fieldPlan || team.fieldChanges || team.fieldCover)) return;
  const byId = new Map(w.ps.filter(q => ownedBat(w,q)).map(q => [q.id,q]));
  for (const id in team.fieldPlan) if (!byId.has(+id)) delete team.fieldPlan[id];
  if (team.fieldChanges) {
    const {auto,slots} = overrides(w,byId);
    if (w.phase !== 'season' || (!auto && !Object.keys(slots).length)) delete team.fieldChanges;
    else team.fieldChanges = {year:w.year,auto,slots};
  }
  for (const id in team.fieldCover) if (byId.get(+id)?.s !== 'I') delete team.fieldCover[id];
}
export function fieldState(w) {
  const team = w.teams[w.me], base = invert(team.fieldPlan);
  const byId = new Map(w.ps.filter(q => ownedBat(w,q)).map(q => [q.id,q]));
  const {auto,slots} = overrides(w,byId), positions = {};
  for (const [k, {id}] of Object.entries(slots))
    if (id && readyBat(w,byId.get(id))) positions[id] = k;
  if (!auto) for (const [k,id] of Object.entries(base)) {
    const p = byId.get(id);
    // A sidelined temporary pick yields to a healthy regular. Zero explicitly delegates to the coach.
    const chosen = slots[k]?.id;
    if (chosen !== 0 && !positions[chosen] && !positions[id] && p && readyBat(w,p)) positions[id] = k;
  }
  return {base,auto,slots,positions};
}
export function savePositions(w, positions) {
  const team = w.teams[w.me], old = invert(team.fieldPlan), next = invert(positions);
  if (positions) validatePositions(baseBats(w),positions);
  if (positions && Object.keys(positions).length) team.fieldPlan = {...positions};
  else delete team.fieldPlan;
  // A permanent change takes precedence at its own slots only.
  const cur = team.fieldChanges;
  if (cur) {
    const changed = POSITIONS.filter(k => old[k] !== next[k]);
    for (const [k,pick] of Object.entries(cur.slots)) {
      if (changed.includes(k) || changed.some(pos => next[pos] === pick.id ||
          (pick.untilId && old[pos] === pick.untilId))) delete cur.slots[k];
    }
    if (changed.length) cur.auto = false;
  }
}
export function saveCurrent(w, action) {
  if (w.phase !== 'season') throw Error('當前出賽陣容只適用於例行賽');
  const team = w.teams[w.me];
  if (action.mode === 'restore') { delete team.fieldChanges; return; }
  const auto = action.mode === 'coach' || !!team.fieldChanges?.auto;
  const picks = action.mode === 'coach' ? {} : action.picks;
  const players = w.ps.filter(q => readyBat(w,q)), ready = new Set(players.map(q => q.id));
  const base = invert(team.fieldPlan), slots = {}, seen = new Set();
  const prior = fieldState(w).slots;
  for (const [k,id] of Object.entries(picks)) {
    const retained = prior[k]?.id === id && !ready.has(id);
    if (!POSITIONS.includes(k) || (id !== 0 && !retained && !players.some(q => q.id === id && positionsFor(q).includes(k))))
      throw Error('請選擇可出賽且符合守位的野手');
    if (id && seen.has(id)) throw Error('同一位野手不能同時守兩個位置');
    if (id) seen.add(id);
    // Follow the original occupant upstream. A -> B -> C all revert together
    // when A returns, independently of any other injury on the roster.
    let at = k;
    const visited = new Set();
    let untilId;
    while (base[at] && !visited.has(at)) {
      visited.add(at);
      const owner = base[at];
      if (!ready.has(owner)) { untilId = owner; break; }
      at = Object.keys(picks).find(pos => picks[pos] === owner);
    }
    slots[k] = untilId ? {id,untilId} : {id};
  }
  const candidate = {year:w.year,auto,slots};
  const view = {...w,teams:{...w.teams,[w.me]:{...team,fieldChanges:candidate}}};
  validatePositions(players,fieldState(view).positions);
  team.fieldChanges = candidate;
}
