import { baserunningProfile, clamp, countAfterCall, matchup, samplePitch, seeded, stealChances } from "./model.js";
import { battingValue } from "./draft.js";
import { canRemovePitcher, chooseReliever, defenseSlots, eligibleSlot, fieldTeam, leagueStarter, pitcherFatigue, recentLoad,
  injuryReplacement, restingReliever } from "./lineup.js?v=50-shortage-fix";
import { callupBoard, callupSelector, teamCallups } from "./callups.js";
import { boxScore } from "./box-score.js";
import { fieldingPlay, fieldingSkill, fieldingValue, fieldingZone, isOutfield, positionFit } from "./fielding.js?v=36";
import { gameInjuryChance, injuryRecovery, leagueInjuryRisk } from "./forecast-talent.js";
import { canStart, pitchingRoom, pitcherUsage, starterWorkload } from "./pitching-roles.js";

export const OUTCOMES = {
  "1B": "一壘安打", "2B": "二壘安打", "3B": "三壘安打", HR: "全壘打",
  SO: "三振", D3K: "不死三振上壘", BB: "四壞保送", IBB: "故意四壞", HBP: "觸身球",
  GO: "滾地出局", FO: "飛球出局", E: "守備失誤上壘", FC: "野手選擇", GDP: "擊成雙殺",
  SF: "高飛犧牲打", SH: "犧牲觸擊", BUNT: "觸擊出局",
  SB: "盜壘成功", CS: "盜壘失敗", PK: "牽制出局", WP: "暴投", PB: "捕逸", BK: "投手犯規",
  AUTO: "延長局二壘跑者", PITCH: "換投", PH: "代打", PR: "代跑", DEF: "守備替換",
  INJ: "傷退", RAIN: "雨延", LINEUP: "開賽陣容調整", MOVE: "換守位", PARTIAL: "打席途中達用球上限",
};
const ids = bases => bases.map(runner => runner?.id ?? null);
const onBase = bases => bases.filter(Boolean).length;
const other = side => 1 - side;
const isLate = state => state.inning >= 9 && state.side === state.home;
const view = state => ({
  inning: state.inning, side: state.side, outs: state.outs, bases: ids(state.bases), score: [...state.score],
  balls: state.balls, strikes: state.strikes,
});
const teamLabel = side => side === 0 ? "你的球隊" : "電腦隊";

export function timingRuns(runners, { forceThird = false, walkOff = null, homeRun = false } = {}) {
  if (forceThird) return [];
  return walkOff !== null && !homeRun ? runners.slice(0, Math.max(0, walkOff)) : runners;
}

export function replaceRunner(runner, id) {
  return { ...runner, id };
}

function gameIsOver(state) {
  if (state.inning < 9) return false;
  const homeLead = state.score[state.home] - state.score[other(state.home)];
  return state.side === state.home
    ? homeLead > 0 || (state.outs >= 3 && homeLead < 0)
    : state.outs >= 3 && homeLead > 0;
}

function append(context, event) {
  const { state, events } = context;
  const before = event.before;
  const needed = isLate(state) ? state.score[other(state.home)] - state.score[state.home] + 1 : null;
  event.scored = timingRuns(event.scored ?? [], {
    forceThird: event.forceThird, walkOff: needed, homeRun: event.outcome === "HR",
  });
  state.score[state.side] += event.scored.length;
  if (event.scored.length) context.lines[state.side][state.inning - 1] += event.scored.length;
  event.after = view(state);
  event.before = before;
  event.id = events.length + 1;
  event.side = state.side;
  event.final = gameIsOver(state);
  events.push(event);
  if (event.pitcher != null) {
    const row = context.teams[other(state.side)].pitching.at(-1);
    const outs = event.after.outs - before.outs;
    if (row.id === event.pitcher) row.outs += outs;
    if (context.schedule.clubs && outs > 0) {
      const fielding = context.teams[other(state.side)];
      const catcher = fielding.lineup.find(slot => slot.position === "C").id;
      fielding.caughtOuts[catcher] = (fielding.caughtOuts[catcher] ?? 0) + outs;
    }
  }
  return event;
}

function sample(context, detail, key, limit) {
  const roll = context.random();
  detail.push({ key, limit, roll });
  return roll < limit;
}

function runnerFor(id, pitcher) {
  return { id, pitcher };
}

function advanceAll(state, destination) {
  for (let index = 2; index >= 0; index--) {
    const runner = state.bases[index];
    if (!runner) continue;
    state.bases[index] = null;
    if (index === 2) destination.push(runner);
    else state.bases[index + 1] = runner;
  }
}

function firstBase(state, newRunner, destination) {
  if (state.bases[0] && state.bases[1] && state.bases[2]) destination.push(state.bases[2]);
  if (state.bases[0] && state.bases[1]) state.bases[2] = state.bases[1];
  if (state.bases[0]) state.bases[1] = state.bases[0];
  state.bases[0] = newRunner;
}

function entryLeverage(state) {
  const runners = onBase(state.bases);
  const lead = Math.abs(state.score[0] - state.score[1]);
  const remaining = Math.max(0.7, 9.4 - state.inning - state.outs / 5);
  return clamp(2.45 * Math.exp(-(lead ** 2) / (2 * (remaining + runners * 0.7)))
    * (1 + 0.25 * runners) / Math.sqrt(remaining + 1), 0.05, 4.5);
}

function inheritedWalk(balls, strikes) {
  return balls === 3 || (balls === 2 && strikes < 2);
}

function switchPitcher(context, team, player, reason) {
  const previous = team.pitcher;
  const { inning, balls, strikes } = context.state;
  const walkPitcher = inheritedWalk(balls, strikes) ? team.pitching.at(-1).entry?.walkPitcher ?? previous : null;
  team.pitcher = player.id;
  team.used.add(player.id);
  team.pitching.push({ id: player.id, pitches: 0, outs: 0, bf: 0, entry: {
    inning, walkPitcher, event: context.events.length + 1, score: [...context.state.score], onBase: onBase(context.state.bases),
    leverage: entryLeverage(context.state),
  } });
  append(context, { type: "change", outcome: "PITCH", before: view(context.state), team: team.side,
    from: previous, to: player.id, reason, emergency: !player.roles.includes("pitching") });
}

function considerPitcher(context, team, opening = false, forced = "") {
  const { state, usage, schedule, pool } = context;
  const current = team.pitching.at(-1);
  if (!canRemovePitcher(current, state.inning)) return;
  const isStarter = current.id === team.starter;
  const workload = recentLoad(usage[team.side][current.id], schedule.day);
  const lead = state.score[team.side] - state.score[other(team.side)];
  const pitcher = pool.players[current.id];
  const workloadPlan = isStarter ? starterWorkload(pitcher) : null;
  const runners = onBase(state.bases);
  const runs = state.score[other(team.side)];
  const traffic = current.bf - current.outs;
  const dominant = isStarter && current.outs >= 14 && runs <= 2 && traffic <= 5 && runners < 2;
  const bulk = !isStarter && !team.high?.has(current.id) && current.id !== team.closer
    && (current.entry.inning <= 5 || current.entry.inning <= 7 && Math.abs(lead) >= 4 && pitcherUsage(pitcher).longRelief);
  // A clean outing earns extra runway. Use pitches, not a fixed inning boundary.
  // Substitutions happen between hitters. Reserve one average PA below the ceiling.
  const startLimit = isStarter ? Math.min(pitcher.opener?42:125,team.pitchLimit||125,workloadPlan.maxPitches) - 4 : 0;
  const limit = isStarter ? Math.min(startLimit, dominant ? startLimit :
    workloadPlan.pitches + clamp(15 - current.outs, 0, 2) + clamp(workloadPlan.target - 16, -2, 1))
    : bulk ? 42 : schedule.postseason ? 32 : 27;
  const room = pitchingRoom(pitcher, usage[team.side][current.id], {
    starter: isStarter, high: team.high?.has(current.id), postseason: schedule.postseason,
  });
  const seasonalLimitReached = current.outs + Math.min(2, 3 - state.outs) > room;
  if (seasonalLimitReached) forced ||= "已到單季投球局數上限";
  if (current.pitches >= limit) forced ||= isStarter ? "先發已到用球上限" : "後援已到單場用球警戒";
  if (isStarter && (runs >= 6 || context.lines[other(team.side)][state.inning - 1] >= 5
      || state.inning <= 5 && runs >= 5 && traffic >= 9)) forced ||= "先發大量失分或持續被上壘";
  const crisis = state.inning === 8 && lead > 0 && lead <= 2 && runners >= 2 && entryLeverage(state) >= 1.6;
  if (!isStarter) {
    const extend = schedule.postseason && Math.abs(lead) <= 2 && current.pitches < 18;
    const lowPressure = state.inning <= 6 || lead < 0 || Math.abs(lead) >= 4;
    const bridge = current.outs <= 2 && current.pitches < 16
      || lowPressure && current.outs <= 3 && current.pitches <= 14;
    // Let an efficient reliever finish the next inning, but not start a third.
    const crossed = state.inning > current.entry.inning;
    const outLimit = bulk ? 8 : crossed ? (lowPressure ? 6 : 5) : 4;
    if (current.outs >= outLimit || opening && !bulk && state.inning > current.entry.inning + 1
        || opening && !bulk && !extend && !bridge && current.id !== team.closer
        || opening && bulk && (current.outs >= 6 || state.inning >= 7 && Math.abs(lead) <= 3)) {
      forced ||= "後援完成分工，交棒下一任投手";
    }
  }
  // A tactical hook never overrides minimum batters or forces a tired arm.
  let relay = "";
  if (team.strategy === "bullpen") {
    if (isStarter) {
      const cruise = lead >= 6 && current.pitches < 72 && workload < 10;
      if (current.outs >= (cruise ? 15 : 13) || current.pitches >= 72 || (!cruise && current.bf >= 18))
        relay = "牛棚車輪戰，先發完成短局數任務";
    } else if (current.outs >= 4 || (opening && current.outs >= 3) || current.pitches >= 23) {
      relay = "牛棚車輪戰，短局數接力";
    }
  }
  const homeTie = state.home === team.side && lead === 0;
  const preserve = (crisis || opening && state.inning >= 9 && (homeTie || lead > 0 && lead <= 3))
    && !(dominant && runs === 0 && current.pitches < limit - 8)
    && current.id !== team.closer && team.active.has(team.closer) && !team.used.has(team.closer);
  if (!forced && !relay && !preserve && current.pitches + workload * 0.30 < limit) return;
  const opp = context.teams?.[other(team.side)];
  const nextId = opp?.lineup?.[opp.order % 9]?.id;
  const choice = chooseReliever(team, pool, usage[team.side], schedule,
    { inning: state.inning, lead, outs: state.outs, runners, crisis, homeTie, left: pool.players[nextId]?.bats === 'L' }, Boolean(forced));
  if (!choice && schedule.dynasty && forced) {
    // No mid-game call-ups. Only unused, healthy members of the game-day bench.
    const blowout = context.year >= 2023 ? lead <= -8 || (state.inning >= 9 && lead >= 10) : Math.abs(lead) >= 6;
    if (seasonalLimitReached || ((blowout || state.inning > 9) && current.pitches >= (isStarter ? startLimit : 42))) {
      const backup = team.bench.filter(id => team.active.has(id) && !team.used.has(id) && !team.injured.has(id))
        .map(id => pool.players[id]).filter(p => p.roles.includes("hitting") && !p.roles.includes("pitching")
          && !p.emergencyBat && pitchingRoom(p, usage[team.side][p.id], { starter: false }) >= 3)
        .sort((a, b) => Number(a.position === "C") - Number(b.position === "C") || battingValue(a) - battingValue(b))[0];
      if (backup) return switchPitcher(context, team, backup, "牛棚已用盡，替補野手緊急登板");
    }
  }
  if (!choice && seasonalLimitReached) throw Object.assign(new Error("投球局數上限已到，球隊可用投手與遞補皆已耗盡"),
    { code: "PITCHING_EXHAUSTED", side: team.side, inning: state.inning });
  if (!choice) return;
  const reason = forced || relay || (preserve ? "高張力局面，安排終結者" :
    isStarter ? "先發接近用球上限" : "後援用球與近期負荷偏高");
  const taxed = schedule.clubs && restingReliever(usage[team.side][choice.id], schedule.day);
  switchPitcher(context, team, choice, taxed ? reason + "，休兵後援緊急登板（FIP +0.50）" : reason);
}

function swapHitter(context, team, slot, player, outcome, reason, base = null) {
  const before = view(context.state);
  const old = slot.id;
  team.used.add(player.id);
  team.hitters.add(player.id);
  team.fielded.push({ id: player.id, position: slot.position });
  team.removed.add(old);
  slot.id = player.id;
  if (base !== null) context.state.bases[base] = replaceRunner(context.state.bases[base], player.id);
  append(context, { type: "change", outcome, before, team: team.side, from: old, to: player.id, reason, position: slot.position });
}

function replaceInjuredHitter(context, team, slot, { lineup, player }, outcome, base = null) {
  const positionById = new Map(lineup.map(row => [row.id, row.position]));
  const reason = slot.position === "DH" ? "DH 傷退，依對位打擊能力遞補" : "傷退遞補，依全隊預估 DRS 調整守位";
  slot.position = positionById.get(player.id);
  swapHitter(context, team, slot, player, outcome, reason, base);
  for (const entry of team.lineup) {
    const position = positionById.get(entry.id);
    if (position === entry.position) continue;
    const fromPosition = entry.position;
    entry.position = position;
    team.fielded.push({ id: entry.id, position });
    append(context, { type: "change", outcome: "MOVE", before: view(context.state), team: team.side,
      to: entry.id, fromPosition, position, reason });
  }
}

function tactics(context, batting, pitching) {
  const { state, pool, random } = context;
  const margin = state.score[batting.side] - state.score[pitching.side];
  if (state.inning >= 8 && margin >= -1 && margin <= 1) {
    const base = state.bases.findIndex(runner => runner && pool.players[runner.id].speed < 25.3);
    if (base >= 0 && random() < 0.18) {
      const slot = batting.lineup.find(slot => slot.id === state.bases[base].id);
      const faster = slot && eligibleSlot(batting, pool, slot, "runner");
      if (faster && faster.speed >= pool.players[slot.id].speed + 2) {
        swapHitter(context, batting, slot, faster, "PR", "比分接近，換上較快的跑者", base);
      }
    }
    const slot = batting.lineup[batting.order % 9];
    const hitter = eligibleSlot(batting, pool, slot, "hit");
    if (hitter && battingValue(hitter) - battingValue(pool.players[slot.id]) >= 15 && random() < 0.15) {
      swapHitter(context, batting, slot, hitter, "PH", "後段比分接近，替補的估計打擊能力較高");
    }
  }
}

function considerDefense(context, team) {
  const { state, pool } = context;
  if (state.inning < 8 || state.score[team.side] <= state.score[other(team.side)] || context.random() >= 0.21) return;
  for (const slot of team.lineup) {
    if (slot.position === "DH" || slot.id === team.pitcher) continue;
    const defender = eligibleSlot(team, pool, slot, "field");
    if (defender && fieldingValue(defender, slot.position) - fieldingValue(pool.players[slot.id], slot.position) >= 9) {
      swapHitter(context, team, slot, defender, "DEF", "後段領先，換上較熟悉這個守位的球員");
      return;
    }
  }
}

function injury(context, team, player, severity, reason) {
  const { usage, schedule, state, injuries } = context;
  const entry = usage[team.side][player.id] ??= {};
  entry.until = schedule.day + severity + 1;
  team.injured.add(player.id);
  injuries.push({ id: player.id, side: team.side, days: severity, until: entry.until, reason });
  append(context, { type: "injury", outcome: "INJ", before: view(state), team: team.side, player: player.id, days: severity, reason });
}

function checkInjury(context, batting, pitching) {
  const { state, pool, random } = context;
  const current = pitching.pitching.at(-1);
  if (current.pitches > 12 && !pool.players[current.id].replacement && !pitching.injured.has(current.id)
      && random() < (current.pitches > 85 ? 0.0018 : 0.00026)) {
    const choice = chooseReliever(pitching, pool, context.usage[pitching.side], context.schedule,
      { injury: true, inning: state.inning, lead: state.score[pitching.side] - state.score[batting.side], outs: state.outs }, true);
    const slot = pitching.lineup.find(slot => slot.id === current.id);
    const replacement = slot && choice ? injuryReplacement(pitching, pool, slot, context.usage[pitching.side], context.schedule,
      { enteringPitcher: choice.id, opposingHand: pool.players[batting.pitcher].throws }) : null;
    if (choice && (!slot || replacement)) {
      injury(context, pitching, pool.players[current.id], 2 + Math.floor(random() * 11), "手臂不適");
      switchPitcher(context, pitching, choice, "先前投手傷退");
      if (replacement) replaceInjuredHitter(context, pitching, slot, replacement, "DEF");
    }
  }
  const battingSlot = batting.lineup[batting.order % 9];
  if (battingSlot.id !== batting.pitcher && !pool.players[battingSlot.id].replacement && random() < 0.00042) {
    const player = pool.players[battingSlot.id];
    const replacement = injuryReplacement(batting, pool, battingSlot, context.usage[batting.side], context.schedule,
      { opposingHand: pool.players[pitching.pitcher].throws });
    if (replacement) {
      const base = state.bases.findIndex(runner => runner?.id === player.id);
      injury(context, batting, player, 1 + Math.floor(random() * 9), "跑動時拉傷");
      replaceInjuredHitter(context, batting, battingSlot, replacement, base >= 0 ? "PR" : "PH", base >= 0 ? base : null);
    }
  }
}

function runEvent(context, batting, pitching) {
  const { state, pool } = context;
  if (!state.bases.some(Boolean)) return;
  const event = { type: "run", before: view(state), pitcher: pitching.pitcher, scored: [], detail: [] };
  const catcher = pool.players[pitching.lineup.find(slot => slot.position === "C").id];
  const catchSkill = fieldingSkill(catcher, "C");
  const neutralPassedBall = 0.0011;
  const passedBall = clamp(neutralPassedBall - catchSkill.blocking * 0.7, 0.00022, 0.003);
  const options = [["BK", 0.0007], ["PB", passedBall]];
  pitching.blockingRuns[catcher.id] = (pitching.blockingRuns[catcher.id] ?? 0) + (neutralPassedBall - passedBall) * 0.28;
  for (const [outcome, chance] of options) {
    if (!sample(context, event.detail, OUTCOMES[outcome], chance)) continue;
    advanceAll(state, event.scored);
    if (outcome !== "BK") {
      event.pitches = [{ type: "FF", balls: state.balls, strikes: state.strikes,
        afterBalls: state.balls + 1, afterStrikes: state.strikes, result: 0, special: OUTCOMES[outcome] }];
      state.balls++;
      pitching.pitching.at(-1).pitches++;
    }
    append(context, { ...event, outcome });
    return;
  }
  const base = state.bases[1] && !state.bases[2] ? 1 : state.bases[0] && !state.bases[1] ? 0 : -1;
  if (base < 0) return;
  const runner = state.bases[base];
  event.runner = runner.id;
  if (sample(context, event.detail, "牽制出局", 0.0012)) {
    state.outs++;
    state.bases[base] = null;
    append(context, { ...event, outcome: "PK" });
    return;
  }
  const profile = baserunningProfile(pool.players[runner.id]);
  const pitcher = baserunningProfile(pool.players[pitching.pitcher]);
  const lead = state.score[batting.side] - state.score[pitching.side];
  const chances = stealChances(profile, { base, inning: state.inning, outs: state.outs, lead,
    pitcherFactor: pitcher.pitcherFactor, throwing: catchSkill.throwing, stealDefense: catchSkill.stealDefense });
  if (!chances || context.command!=="steal" && !sample(context, event.detail, "嘗試盜壘", chances.attempt)) return;
  state.bases[base] = null;
  const stole = sample(context, event.detail, "盜壘成功", chances.success);
  const neutralStole = event.detail.at(-1).roll < chances.neutral;
  event.catchRuns = { id: catcher.id, runs: (Number(neutralStole) - Number(stole)) * 0.62 };
  if (stole) {
    state.bases[base + 1] = runner;
    append(context, { ...event, outcome: "SB" });
  } else {
    state.outs++;
    append(context, { ...event, outcome: "CS" });
  }
}

function logAdvance(context, event, runner, neutral, speed, arm, value) {
  const outfield = isOutfield(event.fielder.position);
  const deterrence = outfield ? 1.9 * arm : 0;
  const attempt = clamp(neutral + speed - deterrence, 0.05, 0.97);
  const go = sample(context, event.detail, "跑者多推進一個壘包", attempt);
  const neutralGo = event.detail.at(-1).roll < clamp(neutral + speed, 0.05, 0.97);
  const risk = outfield ? clamp(0.070 - speed * 0.2, 0.025, 0.14) : 0;
  const actual = outfield ? clamp(risk + 3.6 * arm, 0.005, 0.29) : 0;
  const out = go && outfield && sample(context, event.detail, "外野傳殺", actual);
  const cost = 0.69 + value;
  if (out) {
    context.state.outs++;
    event.armOut = runner.id;
  }
  if (outfield) {
    event.armRuns = (Number(neutralGo) - Number(go)) * value + (event.armRuns ?? 0);
  }
  if (go && outfield) {
    const neutralOut = event.detail.at(-1).roll < risk;
    event.armRuns = (event.armRuns ?? 0) + (Number(out) - Number(neutralOut)) * cost;
  }
  // Credit runners against a typical runner facing the same arm.
  const expected = clamp(neutral + 0.022 - deterrence, 0.05, 0.97) * (value - cost *
    (outfield ? clamp(0.066 + 3.6 * arm, 0.005, 0.29) : 0));
  (event.advances ??= []).push({ id: runner.id, runs: Number(go) * value - Number(out) * cost - expected });
  return out ? -1 : Number(go);
}

function groundHome(context, event, zone) {
  const { state, pool } = context;
  const runner = state.bases[2];
  const infieldIn = state.inning >= 7 && Math.abs(state.score[0] - state.score[1]) <= 1;
  const middle = zone === "SS" || zone === "2B";
  const speed = baserunningProfile(pool.players[runner.id]).speedFactor;
  const chance = (middle ? 0.69 : 0.37) + 0.12 * speed + 0.08 * state.outs - (infieldIn ? 0.24 : 0);
  if (!sample(context, event.detail, "滾地球搶攻本壘", clamp(chance, 0.08, 0.94))) return;
  state.bases[2] = null;
  if (sample(context, event.detail, "本壘傳殺", clamp((infieldIn ? 0.32 : 0.105) - speed * 0.05, 0.04, 0.45))) {
    event.homeOut = runner.id;
    state.bases[2] = state.bases[1];
    state.bases[1] = state.bases[0];
    state.bases[0] = runnerFor(event.batter, event.pitcher);
    event.outcome = "FC";
  } else event.scored.push(runner);
}

function fieldedHit(context, event, batter, bases, arm, measure = true) {
  const { state, pool } = context;
  const next = [null, null, null];
  const runners = [...state.bases];
  for (let index = 2; index >= 0; index--) {
    const runner = runners[index];
    if (!runner) continue;
    let target = index + bases;
    if (target < 3 && !next[target + 1]) {
      const neutral = bases === 2 ? 0.42 : index === 0 ? 0.28 : 0.58;
      const { speedFactor } = baserunningProfile(pool.players[runner.id]);
      const speed = speedFactor * (bases === 2 ? 0.18 : 0.16);
      const advanced = measure ? logAdvance(context, event, runner, neutral, speed, arm, target === 2 ? 0.36 : 0.26)
        : Number(sample(context, event.detail, "失誤多進壘", neutral + speed));
      if (advanced < 0) {
        if (state.outs === 3) break;
        continue;
      }
      target += advanced;
    }
    while (target < 3 && next[target]) target++;
    if (target >= 3) {
      event.scored.push(runner);
      if (isLate(state) && state.score[state.side] + event.scored.length > state.score[other(state.side)]) break;
    }
    else next[target] = runner;
  }
  next[bases - 1] = runnerFor(batter.id, event.pitcher);
  state.bases = next;
}

function contact(context, event, batter, pitcher, pitch) {
  const { pool, state, wind, random } = context;
  const defense = context.teams[other(state.side)];
  const shape = event.matchup;
  const observed = batter.pitchContact[pitch]?.[1] >= 35 ? batter.pitchContact[pitch][0] : null;
  const pitchEffect = Number.isFinite(observed) ? clamp((observed - 0.32) * 0.045, -0.018, 0.018) : 0;
  const weather = wind * 0.0014;
  const fatigue = shape.baseline.hr * 0.16 * shape.fatigue;
  const park = context.schedule.park;
  const parkEffect = shape.baseline.hr * ((park?.hr ?? 100) / 100 - 1);
  const homer = clamp(shape.baseline.hr + pitchEffect + weather + fatigue + parkEffect, 0.0005, 0.39);
  event.contact = { pitchEffect, weather, fatigue, hr: homer, park: parkEffect };
  if (sample(context, event.detail, "全壘打", homer)) {
    event.scored.push(...state.bases.filter(Boolean).reverse(), runnerFor(batter.id, pitcher.id));
    state.bases = [null, null, null];
    event.outcome = "HR";
    return;
  }
  const groundChance = clamp((batter.hitting.ground + pitcher.pitching.ground) / 2, 0.24, 0.72);
  const ground = sample(context, event.detail, "滾地球", groundChance);
  const popup = !ground && sample(context, event.detail, "內野高飛球", 0.095);
  const zone = fieldingZone(ground, popup, shape.stance, random());
  const fielder = zone === "P" ? pitcher : pool.players[defenseSlots(defense)[zone]];
  const fielding = { ...fieldingSkill(fielder, zone), zone };
  const baseline = shape.baseline.hit * ((park?.hits ?? 100) / 100);
  const meanHit = popup ? 0.014 : clamp(ground ? baseline : (baseline - 0.095 * 0.014) / 0.905, 0.10, 0.65);
  const play = fieldingPlay(meanHit, popup, fielding, random());
  const source = zone === "1B" && positionFit(fielder, zone) === "infield-to-first"
    ? "內野轉守一壘，套用守備折減" : "同守位 OAA、DRS 與失誤率";
  Object.assign(event.contact, { zone, rating: fielding.range * 100, popup, source, ...play });
  event.fielder = { id: fielder.id, position: zone };
  const hit = sample(context, event.detail, "非全壘打安打", play.hit);
  const errorRoll = random();
  event.contact.neutralOut = Number(event.detail.at(-1).roll >= play.neutralHit && errorRoll >= play.neutralError);
  if (hit) {
    const length = random();
    const triple = clamp(shape.triple * (0.9 + (batter.speed - 27) * 0.08), 0.002, 0.10);
    const double = clamp(shape.double * (ground ? 0.45 : 1.40), 0.035, 0.57);
    const bases = length < triple ? 3 : length < triple + double ? 2 : 1;
    event.contact.length = { roll: length, triple, double };
    fieldedHit(context, event, batter, bases, play.arm);
    event.outcome = bases + "B";
    if (isLate(state) && state.score[state.side] + event.scored.length > state.score[other(state.side)]) {
      const tiebreak = event.scored[state.score[other(state.side)] - state.score[state.side]];
      const from = event.before.bases.indexOf(tiebreak?.id);
      if (from >= 0) {
        const awarded = Math.min(bases, 3 - from);
        if (awarded !== bases) {
          state.bases[bases - 1] = null;
          state.bases[awarded - 1] = runnerFor(batter.id, pitcher.id);
        }
        event.outcome = awarded + "B";
      }
    }
    maybeReview(context, event, defense, true);
    return;
  }
  event.detail.push({ key: "守備失誤", limit: play.errorRate, roll: errorRoll });
  if (errorRoll < play.errorRate) {
    event.errorKind = zone === "P" || zone === "C" ? "handling" : errorRoll < play.receive ? "catch" : "throw";
    fieldedHit(context, event, batter, 1, fielding.arm, false);
    event.outcome = "E";
    return;
  }
  const canTurnTwo = ground && state.bases[0] && state.outs < 2;
  const neutralDoublePlay = 0.452 * (1 - 0.25 * baserunningProfile(batter).speedFactor);
  const turnedTwo = canTurnTwo && sample(context, event.detail, "雙殺", clamp(neutralDoublePlay + 2.8 * fielding.dp, 0.07, 0.75));
  if (canTurnTwo) event.dpRuns = (Number(turnedTwo) - Number(event.detail.at(-1).roll < neutralDoublePlay)) * 0.62;
  if (turnedTwo) {
    state.outs += 2;
    state.bases[0] = null;
    if (state.outs < 3 && state.bases[2]) {
      event.scored.push(state.bases[2]);
      state.bases[2] = state.bases[1];
      state.bases[1] = null;
    }
    event.forceThird = state.outs === 3;
    event.outcome = "GDP";
    return;
  }
  if (ground && state.outs < 2 && state.bases[2] && !(state.bases[0] && state.bases[1])) {
    groundHome(context, event, zone);
    state.outs++;
    event.outcome ??= "GO";
    return;
  }
  const oldOuts = state.outs;
  state.outs++;
  if (ground && state.bases[0] && sample(context, event.detail, "封殺前位跑者", 0.38)) {
    const loaded = state.bases[1] && state.bases[2];
    if (loaded) {
      state.bases[2] = state.bases[1];
      state.bases[1] = state.bases[0];
    } else if (state.bases[1]) state.bases[1] = state.bases[0];
    state.bases[0] = runnerFor(batter.id, pitcher.id);
    event.forceThird = state.outs === 3;
    event.outcome = "FC";
  } else {
    const runner = !ground && !popup && oldOuts < 2 ? state.bases[2] : null;
    const tagged = runner && logAdvance(context, event, runner, 0.885,
      baserunningProfile(pool.players[runner.id]).speedFactor * 0.10, play.arm, 0.42);
    if (tagged === -1) state.bases[2] = null;
    if (tagged === 1) {
      event.scored.push(runner);
      state.bases[2] = null;
      event.outcome = "SF";
    } else {
      event.forceThird = ground && state.outs === 3;
      event.outcome = ground ? "GO" : "FO";
      if (ground) maybeReview(context, event, context.teams[state.side], false);
    }
  }
}

function maybeReview(context, event, team, safe) {
  if (team.reviews < 1 || event.outcome !== (safe ? "1B" : "GO") || context.random() >= 0.016) return;
  const overturned = context.random() < 0.48;
  if (!overturned) team.reviews--;
  event.review = { type: "重播挑戰", team: team.side, overturned, safe, remaining: team.reviews };
}

function pitchCall(context, batting, pitching, match, pitcher) {
  const { state, random } = context;
  const pre = { balls: state.balls, strikes: state.strikes };
  const clock = context.year >= 2023 && random() < 0.00072;
  let pitch;
  if (clock) {
    const result = random() < 0.74 ? 0 : 1;
    pitch = { result, automatic: true, special: "投球計時違規" };
  } else {
    pitch = samplePitch(pre.balls, pre.strikes, match.target, pitcher.pitchMix, random);
    pitching.pitching.at(-1).pitches++;
    const catcher = context.pool.players[pitching.lineup.find(slot => slot.position === "C").id];
    const catchSkill = fieldingSkill(catcher, "C");
    const framing = (catchSkill.framing ?? 0) - (catchSkill.stealDefense ? 0.00030 : 0);
    if (pitch.result === 0 || pitch.result === 1) {
      const trueCall = pitch.result;
      const miss = context.year >= 2026 ? (trueCall ? 0.045 : 0.017) : 0;
      const roll = random();
      const neutral = roll < miss ? 1 - trueCall : trueCall;
      const threshold = miss + (trueCall ? -1 : 1) * framing * 3;
      const called = roll < threshold ? 1 - trueCall : trueCall;
      const wrong = called !== trueCall;
      const challenger = called ? batting : pitching;
      const challenge = context.year >= 2026 && challenger.abs > 0 &&
        random() < (called ? (wrong ? 0.81 : 0.037) : (wrong ? 0.86 : 0.0104));
      if (challenge && !wrong) challenger.abs--;
      const result = challenge ? trueCall : called;
      const review = challenge ? { type: "ABS 挑戰", called, result, overturned: wrong,
        team: challenger.side, remaining: challenger.abs } : null;
      const credit = called !== neutral && !(challenge && wrong)
        ? { id: catcher.id, runs: (called - neutral) * (0.11 + pre.balls * 0.027 + pre.strikes * 0.019) } : undefined;
      pitch = { ...pitch, result, trueCall, called, sampled: trueCall, review, framing: credit };
    }
  }
  // Discard the sampled transition, including a possible strikeout or walk.
  const step = countAfterCall(pre.balls, pre.strikes, pitch.result);
  pitch.end = step.end;
  pitch.afterBalls = step.balls ?? (step.end === 1 ? 4 : pre.balls);
  pitch.afterStrikes = step.strikes ?? (step.end === 0 ? 3 : pre.strikes);
  pitch.balls = pre.balls;
  pitch.strikes = pre.strikes;
  return pitch;
}

function plateAppearance(context, batting, pitching) {
  const { state, pool, usage, schedule, random } = context;
  const batter = pool.players[batting.lineup[batting.order % 9].id];
  const pitcher = pool.players[pitching.pitcher];
  const current = pitching.pitching.at(-1);
  const fatigue = pitcherFatigue(usage[pitching.side][pitcher.id], schedule.day, current.pitches, pitcher.id === pitching.starter);
  const match = matchup(batter, pitcher, pool.league, fatigue, !pitcher.roles.includes("pitching"));
  if (schedule.clubs) adjustLeagueMatchup(match, context, batter, pitcher, batting, pitching, current);
  const event = { type: "pa", before: view(state), batter: batter.id, pitcher: pitcher.id, pitches: [],
    matchup: match, load: { pitches: current.pitches, recent: recentLoad(usage[pitching.side][pitcher.id], schedule.day) },
    scored: [], detail: [] };
  const newRunner = runnerFor(batter.id, pitcher.id);
  const margin = Math.abs(state.score[batting.side] - state.score[pitching.side]);
  const first = !state.balls && !state.strikes;
  if (context.command==="ibb"||first && state.inning >= 4 && margin <= 3 && !state.bases[0] && (state.bases[1] || state.bases[2])
      && batter.hitting.ability >= 75 && sample(context, event.detail, "故意四壞", 0.215)) {
    firstBase(state, newRunner, event.scored);
    event.outcome = "IBB";
  } else if (first && (context.command==="bunt"||state.inning >= 6 && margin <= 1 && state.outs < 2 && state.bases[0] && !state.bases[2])
      && (context.command==="bunt"||sample(context, event.detail, "嘗試觸擊", 0.15))) {
    event.pitches.push({ type: "FF", result: 4, balls: state.balls, strikes: state.strikes, afterBalls: 0, afterStrikes: 0 });
    current.pitches++;
    state.outs++;
    if (sample(context, event.detail, "觸擊推進成功", 0.77)) {
      advanceAll(state, event.scored);
      event.outcome = "SH";
    } else event.outcome = "BUNT";
  } else {
    let pitch;
    do {
      pitch = pitchCall(context, batting, pitching, match, pitcher);
      event.pitches.push(pitch);
      state.balls = pitch.afterBalls;
      state.strikes = pitch.afterStrikes;
      if (!pitch.automatic && pitch.result === 0 && pitch.end == null && state.bases.some(Boolean)
          && random() < 0.015) {
        const loose = { type: "run", outcome: "WP", before: event.before, pitcher: pitcher.id,
          pitches: event.pitches, scored: [], detail: [] };
        advanceAll(state, loose.scored);
        append(context, loose);
        if (loose.final) return loose;
        event.before = view(state);
        event.pitches = [];
      }
    } while (pitch.end == null);
    if (pitch.end === 0) {
      if ((!state.bases[0] || state.outs === 2) && !pitch.automatic && pitch.result === 2
          && sample(context, event.detail, "不死三振", 0.0055)) {
        firstBase(state, newRunner, event.scored);
        event.outcome = "D3K";
      } else {
        state.outs++;
        event.outcome = "SO";
      }
    } else if (pitch.end === 1 || pitch.end === 2) {
      if (pitch.end === 1 && !first && current.entry?.walkPitcher != null) {
        event.walkPitcher = newRunner.pitcher = current.entry.walkPitcher;
      }
      firstBase(state, newRunner, event.scored);
      event.outcome = pitch.end === 1 ? "BB" : "HBP";
    } else contact(context, event, batter, pitcher, pitch.type);
  }

  state.balls = 0;
  state.strikes = 0;
  batting.order++;
  current.bf++;
  append(context, event);
  event.rbi = ["GDP", "E", "D3K", "FC", "BUNT"].includes(event.outcome) ? 0 : event.scored.length;
  return event;
}

function adjustLeagueMatchup(match, context, batter, pitcher, batting, pitching, current) {
  const { schedule, usage, pool, state } = context;
  const arm = pitcher.draftRating?.pitcher;
  const starter = pitcher.id === pitching.starter;
  let exposure = 0, previous = 0;
  if (starter) {
    const matchups = (context.matchups ??= new Map());
    if (!matchups.has(pitcher.id)) matchups.set(pitcher.id, new Map());
    const seen = matchups.get(pitcher.id);
    previous = seen.get(batter.id) ?? 0;
    seen.set(batter.id, previous + 1);
    const load = clamp(current.pitches / 100, 0, 1.1);
    exposure = 0.025 * load ** 2 + Math.min(previous, 3) * (0.009 + 0.018 * load);
  }
  const forcedRest = !starter && restingReliever(usage[pitching.side][pitcher.id], schedule.day);
  const club = schedule.clubs[pitching.side];
  const overuse = !starter && (schedule.postseason
    ? recentLoad(usage[pitching.side][pitcher.id], schedule.day) >= 20
    : club.bullpenOuts > 1800 && club.startingOuts / Math.max(1, club.games) < 15.6);
  const conversion = !starter && canStart(pitcher) ? arm?.conversion ?? 0 : 0;
  const reliefDelta = (forcedRest ? 0.50 : 0) + (overuse ? 0.33 : 0) - conversion;
  const pitcherFip = (arm?.projection ?? 4.90) + reliefDelta;
  const edge = schedule.neutral ? 0 : state.home === batting.side ? 0.035 : -0.035;
  // matchup already combines both handedness splits. Only game conditions move all four rates.
  const situation = exposure + edge + reliefDelta * 1.085 / 4.40;
  const { league } = pool;
  // Keep the batter's contact signal, regress half the pitcher's BABIP effect toward neutral.
  match.baseline.hit = 0.5 * (match.baseline.hit + match.batterHit) + 0.001 + league.hit * 0.65 * situation;
  match.baseline.hr = 0.94 * match.baseline.hr + league.hr * (0.06 + 0.18 * situation);
  // League calibration before pitch sampling. Intentional walks are handled separately.
  const k = clamp(match.target[0] * (0.975 - situation * 0.25), 0.045, 0.57);
  const bb = clamp(match.target[1] * (0.966 + situation * 0.34), 0.018, 0.28);
  const hbp = match.target[2];
  match.target = [k, bb, hbp, 1 - k - bb - hbp];
  match.context = { thirdTrip: previous >= 2, exposure, pitcherFip, forcedRest, overuse };
}

function beginHalf(context) {
  const { state, teams, lines, pool } = context;
  const batting = teams[state.side], pitching = teams[other(state.side)];
  state.outs = 0;
  state.bases = [null, null, null];
  state.balls = 0;
  state.strikes = 0;
  lines[state.side][state.inning - 1] = 0;
  if (state.inning > 9 && state.side !== state.home) {
    for (const team of teams) {
      if (!team.abs) team.abs = 1;
    }
  }
  if (state.inning === 8 && !teams[other(state.side)].reviews) pitching.reviews = 1;
  if (context.rain?.inning === state.inning && state.side !== state.home) {
    append(context, { type: "weather", outcome: "RAIN", before: view(state), minutes: context.rain.minutes });
    if (context.rain.minutes >= 38 && pitching.pitching.at(-1).pitches > 32) {
      considerPitcher(context, pitching, true, "雨延較久，換上已熱身的投手");
    }
  }
  considerPitcher(context, pitching, true);
  considerDefense(context, pitching);
  if (state.inning > 9 && context.year >= 2020 && !context.schedule.postseason) {
    const before = view(state);
    const id = batting.lineup[(batting.order + 8) % 9].id;
    state.bases[1] = runnerFor(id, pitching.pitcher);
    append(context, { type: "run", outcome: "AUTO", before, runner: id });
  }
  for (const slot of pitching.lineup) {
    if (!pool.players[slot.id]) throw new Error("守備球員未出現在本局快照");
  }
}

// Replay an immutable game seed up to the next requested decision. Never commit a partial box.
function dugout(context,bat,pit){
 const {schedule,state,pool}=context, control=schedule.control;
 if(!control)return;
 const i=context.turn=(context.turn??-1)+1,team=context.teams[control.side],off=team===bat;
 const slot=bat.lineup[bat.order%9],arm=pit.pitching.at(-1),bench=team.bench.filter(id=>team.active.has(id)&&!team.used.has(id)&&!team.injured.has(id));
 const key=state.inning*2+state.side;
 const canChange=context.year<2020 ? arm.bf>0||state.inning>(arm.entry?.inning??1) : canRemovePitcher(arm,state.inning);
 const critical=state.inning>9||state.inning>=7&&Math.abs(state.score[0]-state.score[1])<=1||state.bases.every(Boolean)||arm.pitches>=90;
 if(i>=control.from&&(control.mode==='start'||i>control.from&&(control.mode==='pa'||control.mode==='half'&&key!==control.half||control.mode==='key'&&critical))){
  const live={i,key,off,state,arm,slot,lineup:team.lineup,bench,canChange,lines:context.lines,
   events:context.events.filter(e=>e.type==='pa'||e.type==='run'||e.type==='change'&&e.from).slice(-5).map(e=>[e.batter||e.to||e.runner,e.outcome])};
  throw Object.assign(Error('戰術暫停'),{live:structuredClone(live)})
 }
 const x=control.actions[i];context.command=x?.op;
 if(!x||x.op==='auto')return;
 const p=pool.players[x.id];
 if(x.op==='bunt'&&(!state.bases.some(Boolean)||state.outs>=2))throw Error('犧牲觸擊需要壘上有人且不足兩出局');
 if(x.op==='steal'&&!(state.bases[1]&&!state.bases[2]||state.bases[0]&&!state.bases[1]))throw Error('目前沒有可盜二壘或三壘的跑者');
 if(x.id&&!bench.includes(x.id))throw Error('替補已出賽或不在名單');
 if(x.op==='pitch'){
  if(off||!p?.roles.includes('pitching')||!canChange||team.locked?.[x.id]==='SP'||restingReliever(context.usage[team.side][x.id],schedule.day)||schedule.day-(context.usage[team.side][x.id]?.lastStart??-10)<4)throw Error('請確認投手休息天數及最低打席限制');
  switchPitcher(context,team,p,'GM 指定換投')
 }
 if(['hit','run','def'].includes(x.op)){
  const at=x.op==='run'?state.bases.findIndex(r=>r?.id===x.out):null;
  const old=x.op==='hit'?slot:team.lineup.find(a=>a.id===x.out);
  if(!old||at===-1||!p?.roles.includes('hitting')||!(old.position==='DH'||p.fieldPositions.includes(old.position)))throw Error('請選可接替原守位的野手');
  swapHitter(context,team,old,p,x.op==='hit'?'PH':x.op==='run'?'PR':'DEF','GM 指定換人',at)
 }
}

export function simulateGame(save, pool, schedule) {
  const clubs = save.clubIds ?? [0, 1];
  const claims = { ...save.callups };
  const recruits = [];
  const board = save.callupBoard ?? callupBoard(pool, save.rosters);
  const recruit = callupSelector(pool, board, claims, clubs);
  schedule = { ...schedule, callUp: (side, role, ready) => {
    const player = recruit(side, role, ready);
    if (player) recruits.push({ side, role, id: player.id });
    return player;
  } };
  const rosters = save.rosters.map((ids, side) => [...ids, ...teamCallups(claims, clubs[side])]);
  const random = seeded((save.simulationSeed ?? save.seed) + "|game|" + schedule.number);
  const usage = structuredClone(save.usage);
  const starts = schedule.clubs ? rosters.map((ids, side) => leagueStarter(ids, save.configs[side], pool, usage[side], schedule, side)) : [];
  const teams = rosters.map((ids, side) => fieldTeam(ids, save.configs[side], pool, usage[side], schedule, side,
    starts[side], pool.players[starts[1 - side]?.starter]?.throws));
  for (const team of teams) {
    team.fielded = team.original.map(slot => ({ ...slot }));
    team.caughtOuts = {};
    team.blockingRuns = {};
  }
  const state = { home: schedule.home, side: other(schedule.home), inning: 1, outs: 0,
    bases: [null, null, null], score: [0, 0], balls: 0, strikes: 0 };
  const context = {
    state, teams, schedule, pool, usage, random, events: [], lines: [[], []], injuries: [], year: save.year,
    wind: Math.round((random() * 2 - 1) * 8) / 2,
    rain: random() < 0.035 ? { inning: 3 + Math.floor(random() * 4), minutes: 18 + Math.floor(random() * 52) } : null,
  };
  beginHalf(context);
  for (const team of teams) {
    if (team.expected !== team.starter) {
      append(context, { type: "change", outcome: "LINEUP", before: view(state), team: team.side,
        from: team.expected, to: team.starter, reason: team.reasons[team.expected] });
    }
    const plan = save.configs[team.side].platoon?.[team.platoon === "L" ? "left" : "right"] ?? save.configs[team.side].lineup;
    for (const slot of plan) {
      if (slot.position === "DH" && slot.id == null) continue;
      const actual = team.lineup.find(row => row.position === slot.position);
      if (slot.id !== actual.id) append(context, { type: "change", outcome: "LINEUP", before: view(state),
        team: team.side, from: slot.id, to: actual.id, reason: team.reasons[slot.id], position: slot.position });
    }
  }
  while (!gameIsOver(state)) {
    const batting = teams[state.side], pitching = teams[other(state.side)];
    if (state.outs >= 3) {
      if (state.side === state.home) state.inning++;
      state.side = other(state.side);
      if (state.inning > 80) throw new Error("延長賽超過可處理範圍，進度停在上一場");
      beginHalf(context);
      continue;
    }
    if (!schedule.clubs) checkInjury(context, batting, pitching);
    dugout(context,batting,pitching);
    if(!['pitch','hold','ibb'].includes(context.command))considerPitcher(context, pitching);
    if(!context.command||context.command==='auto')tactics(context, batting, pitching);
    const outsBeforeRunning = state.outs;
    runEvent(context, batting, pitching);
    if (state.outs < 3 && !gameIsOver(state)) {
      if (schedule.clubs && state.outs !== outsBeforeRunning) considerPitcher(context, pitching);
      plateAppearance(context, batting, pitching);
    }
  }
  for (const team of teams) {
    const sideUsage = usage[team.side];
    for (const slot of team.original) {
      const row = sideUsage[slot.id] ??= {};
      row.starts = (row.starts ?? []).filter(day => schedule.day - day < 12).concat(schedule.day);
    }
    for (const pitcher of team.pitching) {
      const row = sideUsage[pitcher.id] ??= {};
      row.pitches = (row.pitches ?? []).filter(([day]) => schedule.day - day < 4).concat([[schedule.day, pitcher.pitches]]);
      if (!schedule.postseason) {
        if (pitcher.id !== team.starter) {
          row.reliefGames = (row.reliefGames ?? 0) + 1;
          row.reliefOuts = (row.reliefOuts ?? (row.lastStart == null ? row.outs ?? 0 : 0)) + pitcher.outs;
        }
      }
      row.outs = (row.outs ?? 0) + pitcher.outs;
      if (pitcher.id === team.starter) {
        row.lastStart = schedule.day;
        if (!schedule.postseason) row.seasonStarts = (row.seasonStarts ?? 0) + 1;
      }
    }
    if (schedule.clubs) finishLeagueTeam(context, team, sideUsage);
  }
  const { clubs: scheduledClubs, callUp, ...clock } = schedule;
  const game = {
    ...clock, inning: state.inning, score: state.score, lines: context.lines, events: context.events,
    injuries: context.injuries, ...(recruits.length ? { callups: recruits } : {}), weather: { wind: context.wind, rain: context.rain }, year: save.year,
    teams: teams.map(team => ({
      name: scheduledClubs?.[team.side].name ?? teamLabel(team.side), starting: team.original, fielded: team.fielded, pitching: team.pitching,
      ...(scheduledClubs ? { platoon: team.platoon === "L" ? "L" : "R", expected: team.expected } : {}),
      hitters: [...team.hitters], blockingRuns: team.blockingRuns, limit: team.limit, appearances: team.appearances.map(row => {
        if (row.status === "bench" && !team.active.has(row.id)) return { ...row, status: "reserve", reason: "應急遞補調整" };
        if (row.status === "bench" && team.used.has(row.id)) return { ...row, status: "substitute", reason: "替補上場" };
        return row;
      }),
    })),
  };
  const scored = boxScore(game);
  return { game: { ...game, ...scored }, usage, callups: claims };
}

function finishLeagueTeam(context, team, sideUsage) {
  const { schedule, pool, random, injuries } = context;
  const club = schedule.clubs[team.side];
  const gameIndex = club.games;
  const days = Math.max(1, schedule.day - (club.lastDay ?? schedule.day));
  for (const [id, outs] of Object.entries(team.caughtOuts)) {
    if (!outs) continue;
    const row = sideUsage[id] ??= {};
    row.catchDays = (row.catchDays ?? []).filter(day => schedule.day - day < 14).concat(schedule.day);
    row.caught = (row.caught ?? 0) + 1;
    row.catcherOuts = (row.catcherOuts ?? 0) + outs;
    row.caughtInRow = row.lastCaught === gameIndex - 1 ? row.caughtInRow + 1 : 1;
    row.lastCaught = gameIndex;
  }
  for (const id of team.active) {
    const player = pool.players[id];
    if (player.replacement) continue;
    const risk = leagueInjuryRisk(player.draftRating?.risk, player.roles.includes("pitching"));
    const chance = gameInjuryChance(risk.hazard, days, team.used.has(id), schedule.postseason);
    if (random() >= chance) continue;
    const recovery = injuryRecovery(risk, random);
    const row = sideUsage[id] ??= {};
    row.until = schedule.day + 1 + recovery.days;
    injuries.push({ id, side: team.side, ...recovery, until: row.until,
      reason: "模擬傷兵名單" });
  }
}
