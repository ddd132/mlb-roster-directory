export const BAT_KEYS = ["G", "GS", "PA", "AB", "R", "H", "2B", "3B", "HR", "RBI", "BB", "HBP", "SO", "SB", "CS", "SF", "SH", "GDP"];
export const PITCH_KEYS = ["G", "GS", "W", "L", "HLD", "SV", "BS", "O", "BF", "P", "H", "R", "ER", "HR", "BB", "HBP", "SO"];
export const BAT_WAR_KEYS = ["IBB", "XBR"];
export const START_KEYS = ["O", "HR", "BB", "HBP", "SO", "IFFB"];
export const PITCH_WAR_KEYS = ["IFFB", "LI", "LIG", "Tracked", ...START_KEYS.map(key => "SP_" + key)];
export const STAT_LABELS = {
  G: "出賽", GS: "先發", PA: "打席", AB: "打數", R: "得分／失分", H: "安打", "2B": "二壘安打",
  "3B": "三壘安打", HR: "全壘打", RBI: "打點", BB: "保送", HBP: "觸身球", SO: "三振", SB: "盜壘",
  CS: "盜壘失敗", SF: "高飛犧牲打", SH: "犧牲觸擊", GDP: "擊成雙殺", AVG: "打擊率",
  OBP: "上壘率", SLG: "長打率", OPS: "攻擊指數", W: "勝投", L: "敗投", SV: "救援成功", IP: "投球局數",
  O: "投球出局數", BF: "面對打者", P: "用球", WHIP: "每局被安打與保送", RA9: "每九局總失分",
  ER: "自責分", ERA: "防禦率", HLD: "中繼成功", BS: "救援失敗", WAR: "模擬勝場貢獻", OAA: "高於平均出局數", DRS: "守備節省分數",
};
const zeros = keys => Object.fromEntries(keys.map(key => [key, 0]));
export const blankStats = () => ({ bat: zeros([...BAT_KEYS, ...BAT_WAR_KEYS]), pitch: zeros([...PITCH_KEYS, ...PITCH_WAR_KEYS]), field: {} });

export function innings(outs) {
  return Math.floor(outs / 3) + "." + outs % 3;
}

export function rates(summary, role) {
  const ratio = (a, b) => b > 0 ? a / b : null;
  if (role === "pitch") return { ...summary, IP: innings(summary.O),
    WHIP: ratio((summary.H + summary.BB) * 3, summary.O), RA9: ratio(summary.R * 27, summary.O),
    ERA: summary.ER == null ? null : ratio(summary.ER * 27, summary.O) };
  const avg = ratio(summary.H, summary.AB);
  const obp = ratio(summary.H + summary.BB + summary.HBP, summary.AB + summary.BB + summary.HBP + summary.SF);
  const slg = ratio(summary.H + summary["2B"] + 2 * summary["3B"] + 3 * summary.HR, summary.AB);
  return { ...summary, AVG: avg, OBP: obp, SLG: slg, OPS: obp != null && slg != null ? obp + slg : null };
}

export function statisticValue(line, key) {
  const value = line?.[key === "IP" ? "O" : key];
  return Number.isFinite(value) ? value : null;
}

export function compareStatistic(key, a, b) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return ["ERA", "WHIP", "RA9"].includes(key) ? a - b : b - a;
}

export function fieldTotals(positions) {
  const combined = { GS: 0, Plays: 0, E: 0, OAA: null, DRS: null };
  for (const [pos, line] of Object.entries(positions)) {
    if (pos === "DH") continue;
    for (const key of ["GS", "Plays", "E"]) combined[key] += line[key] ?? 0;
    if (!line.Tracked) continue;
    if (pos !== "C" && Number.isFinite(line.OAA)) combined.OAA = (combined.OAA ?? 0) + line.OAA;
    if (Number.isFinite(line.DRS)) combined.DRS = (combined.DRS ?? 0) + line.DRS;
  }
  return combined;
}

function fieldLine(stat, position) {
  return stat.field[position] ??= { G: 0, GS: 0, E: 0, Plays: 0, O: 0, Tracked: 0, OAA: 0, DRS: 0, ARM: 0, DP: 0, CAT: 0 };
}

function decisions(game, box) {
  const winner = game.score[0] > game.score[1] ? 0 : 1;
  const loser = 1 - winner;
  const lead = game.events.findLast(event => event.side === winner && event.scored?.length
    && event.before.score[winner] <= event.before.score[loser] && event.after.score[winner] > event.after.score[loser]);
  const loss = lead?.scored[lead.before.score[loser] - lead.before.score[winner]]?.pitcher;
  if (loss != null) box[loss].pitch.L++;
  const list = game.teams[winner].pitching;
  const active = list.filter(row => row.entry == null || row.entry.event < lead?.id).at(-1);
  let win = active?.id ?? list[0].id;
  if (win === list[0].id && box[win].pitch.O < 15) {
    win = list.slice(1).filter(row => box[row.id].pitch.O > 0)
      .sort((a, b) => (box[b.id].pitch.O - 3 * box[b.id].pitch.R) - (box[a.id].pitch.O - 3 * box[a.id].pitch.R))[0]?.id ?? win;
  }
  box[win].pitch.W++;
  const finish = list.at(-1);
  for (const [side, team] of game.teams.entries()) {
    for (const [index, arm] of team.pitching.entries()) {
      if (!arm.entry) continue;
      const margin = arm.entry.score[side] - arm.entry.score[1 - side];
      if (margin <= 0 || (margin > 3 && margin > arm.entry.onBase + 2)) continue;
      const nextEvent = team.pitching[index + 1]?.entry.event ?? Infinity;
      const lost = game.events.some(event => event.id >= arm.entry.event && event.id < nextEvent
        && event.after.score[side] <= event.after.score[1 - side]);
      if (lost) box[arm.id].pitch.BS++;
      else if (index < team.pitching.length - 1 && arm.id !== win && box[arm.id].pitch.O > 0) box[arm.id].pitch.HLD++;
    }
  }
  if (finish.id === win || !finish.entry) return { win, loss, save: null };
  const margin = finish.entry.score[winner] - finish.entry.score[loser];
  const outs = box[finish.id].pitch.O;
  const keepsLead = game.events.every(event => event.id < finish.entry.event
    || event.after.score[winner] > event.after.score[loser]);
  const qualifies = margin > 0 && (outs >= 9 || (margin <= 3 && outs >= 3) || margin <= finish.entry.onBase + 2);
  const saved = keepsLead && outs > 0 && qualifies ? finish.id : null;
  if (saved) box[saved].pitch.SV++;
  return { win, loss, save: saved };
}

export function addFieldStats(field, event) {
  for (const [pos, line] of Object.entries(event)) {
    const sum = field[pos] ??= {};
    for (const [key, value] of Object.entries(line)) sum[key] = (sum[key] ?? 0) + value;
  }
  return field;
}

export function boxScore(game) {
  const box = Object.fromEntries(game.teams.flatMap(team => team.appearances.map(row => [row.id, blankStats()])));
  const defense = game.teams.map(team => Object.fromEntries(team.starting.map(row => [row.position, row.id])));
  for (const team of game.teams) {
    for (const { id, position } of team.starting) {
      box[id].bat.GS = 1;
      fieldLine(box[id], position).GS = 1;
    }
    for (const { id, position } of team.fielded) {
      const line = fieldLine(box[id], position);
      line.G = 1;
      line.Tracked = 1;
    }
    for (const id of team.hitters) box[id].bat.G = 1;
    for (const { id, entry } of team.pitching) {
      box[id].pitch.G = 1;
      if (entry?.leverage != null) {
        box[id].pitch.LI = entry.leverage;
        box[id].pitch.LIG = 1;
      }
    }
    for (const [id, runs] of Object.entries(team.blockingRuns ?? {})) {
      const line = fieldLine(box[id], "C");
      line.CAT += runs;
      line.DRS += runs;
    }
    box[team.pitching[0].id].pitch.GS = 1;
  }
  let half, errorOuts = 0;
  const unearned = new Set();
  for (const event of game.events) {
    const key = event.before.inning + "-" + event.side;
    if (key !== half) { half = key; errorOuts = 0; unearned.clear(); }
    if (event.outcome === "E") { errorOuts++; unearned.add(event.batter); }
    if (event.outcome === "AUTO") unearned.add(event.runner);
    if (event.outcome === "PR" && unearned.has(event.from)) unearned.add(event.to);
    if (event.position && ["PH", "PR", "DEF", "MOVE"].includes(event.outcome)) defense[event.team][event.position] = event.to;
    const outs = event.after.outs - event.before.outs;
    if (outs > 0) {
      for (const [pos, id] of Object.entries(defense[1 - event.side])) fieldLine(box[id], pos).O += outs;
    }
    for (const advance of event.advances ?? []) box[advance.id].bat.XBR += advance.runs;
    for (const credit of [event.catchRuns, ...(event.pitches ?? []).map(pitch => pitch.framing)].filter(Boolean)) {
      const line = fieldLine(box[credit.id], "C");
      line.CAT += credit.runs;
      line.DRS += credit.runs;
    }
    const pitcher = box[event.pitcher]?.pitch;
    if (pitcher) {
      pitcher.P += event.pitches?.filter(pitch => !pitch.automatic).length ?? 0;
      pitcher.O += event.after.outs - event.before.outs;
    }
    for (const runner of event.scored ?? []) {
      box[runner.id].bat.R++;
      box[runner.pitcher].pitch.R++;
      if (!unearned.has(runner.id) && event.before.outs + errorOuts < 3 && event.outcome !== "PB") box[runner.pitcher].pitch.ER++;
    }
    if (event.fielder) {
      const line = fieldLine(box[event.fielder.id], event.fielder.position);
      line.Plays++;
      if (event.outcome === "E") line.E++;
      if (event.contact?.outExpected != null) {
        const madeOut = Number(outs > 0);
        const oaa = madeOut - event.contact.outExpected;
        line.OAA += oaa;
        line.ARM += event.armRuns ?? 0;
        line.DP += event.dpRuns ?? 0;
        const saveValue = event.contact.popup ? 0.71 : ["LF", "CF", "RF"].includes(event.fielder.position) ? 0.93 : 0.79;
        // New reports compare against an average defender on this exact play. Older reports retain their original calculation.
        const rangeSaved = madeOut - (event.contact.neutralOut ?? event.contact.outExpected);
        line.DRS += rangeSaved * saveValue + (event.armRuns ?? 0) + (event.dpRuns ?? 0);
      }
    }
    if (event.type === "run" && ["SB", "CS"].includes(event.outcome)) box[event.runner].bat[event.outcome]++;
    if (event.type !== "pa") continue;
    const batter = box[event.batter].bat;
    const { outcome } = event;
    batter.PA++;
    batter.RBI += event.rbi ?? 0;
    const charged = outcome === "BB" && event.walkPitcher != null ? box[event.walkPitcher].pitch : pitcher;
    charged.BF++;
    if (!["BB", "IBB", "HBP", "SF", "SH"].includes(outcome)) batter.AB++;
    if (["1B", "2B", "3B", "HR"].includes(outcome)) {
      batter.H++;
      pitcher.H++;
      if (outcome !== "1B") batter[outcome]++;
      if (outcome === "HR") pitcher.HR++;
    }
    if (outcome === "IBB") batter.IBB++;
    if (event.contact?.popup && outcome === "FO") pitcher.IFFB++;
    if (["BB", "IBB"].includes(outcome)) {
      batter.BB++;
      charged.BB++;
    }
    if (["SO", "D3K"].includes(outcome)) {
      batter.SO++;
      pitcher.SO++;
    }
    if (["HBP", "SF", "SH", "GDP"].includes(outcome)) batter[outcome]++;
    if (outcome === "HBP") pitcher.HBP++;
  }
  for (const team of game.teams) {
    for (const { id } of team.pitching) box[id].pitch.Tracked = 1;
    const starter = box[team.pitching[0].id].pitch;
    for (const key of START_KEYS) starter["SP_" + key] = starter[key];
  }
  return { box, decisions: decisions(game, box) };
}

export function advanceSeason(save, game, usage) {
  const winner = game.score[0] > game.score[1] ? 0 : 1;
  const records = save.records.map((row, side) => ({
    w: row.w + (side === winner ? 1 : 0), l: row.l + (side !== winner ? 1 : 0),
    r: row.r + game.score[side], ra: row.ra + game.score[1 - side],
  }));
  const batting = (side, start) => game.teams[side].pitching.reduce((acc, row, index) => {
    if ((index === 0) !== start) return acc;
    const stat = game.box[row.id].pitch;
    for (const key of ["O", "R", "SO", "BB", "BF"]) acc[key] += stat[key];
    return acc;
  }, { O: 0, R: 0, SO: 0, BB: 0, BF: 0 });
  const summary = {
    number: game.number, date: game.date, home: game.home, score: game.score, winner,
    inning: game.inning, starters: game.teams.map(team => team.pitching[0].id), injuries: game.injuries,
    statuses: game.teams.map(team => team.appearances.map(row => [row.id, row.status])),
    pitching: [0, 1].map(side => [batting(side, true), batting(side, false)]),
  };
  const totals = addGameTotals(save.totals, game);
  const played = save.played.concat(summary);
  const callups = !save.expansion && game.callups?.length
    ? { callups: { ...save.callups, ...Object.fromEntries(game.callups.map(({ id, side }) => [id, side])) } } : {};
  return { ...save, ...callups, played, totals, records, usage, phase: played.length === 162 ? "complete" : "season" };
}

export function addGameTotals(totals, game, ids = Object.keys(game.box)) {
  const combined = { ...totals };
  for (const id of ids) {
    const next = game.box[id];
    const previous = totals[id] ?? blankStats();
    const sum = role => Object.fromEntries(Object.keys(next[role]).map(key => [key, (previous[role][key] ?? 0) + next[role][key]]));
    const field = Object.fromEntries(Object.entries(previous.field).map(([pos, line]) => [pos, { ...line }]));
    addFieldStats(field, next.field);
    combined[id] = { bat: sum("bat"), pitch: sum("pitch"), field };
  }
  return combined;
}
