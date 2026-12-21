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
export function savePositions(w, positions) {
  const team = w.teams[w.me];
  if (!positions) { delete team.fieldPlan; return; }
  const players = w.ps.filter(q => readyBat(w, q));
  validatePositions(players, positions);
  // Editing another slot while someone is on the IL should not cancel his return.
  const next = { ...positions };
  for (const q of w.ps) {
    const k = team.fieldPlan?.[q.id];
    if (k && q.t === w.me && ['I','R','A'].includes(q.s) && !readyBat(w,q) && !Object.values(next).includes(k))
      next[q.id] = k;
  }
  team.fieldPlan = next;
}
