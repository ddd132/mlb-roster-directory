import { callupInfo, isLegacyReserve } from "./callups.js";
import { playerUsage, seasonAnalysis, streaks } from "./analysis.js";
import { BAT_KEYS, PITCH_KEYS, STAT_LABELS, blankStats, compareStatistic, fieldTotals, innings, rates, statisticValue } from "./box-score.js";
import { matchesPlayer } from "./draft.js";
import { canField } from "./fielding.js";
import { playerWar, warEnvironment, warText } from "./war.js";
import { OUTCOMES } from "./game.js";
import { PITCH_NAMES, PITCH_RESULTS } from "./model.js";
import { seasonReview } from "./season-review.js";
import { button, decimal, halfName, html, labelFor, names, panel, pct, playerAbility, positionDisplay,
  positionName, scoreLine, shortDate, sideName, table } from "./view.js";

const status = { starter: "先發", substitute: "替補上場", bench: "列入板凳，未上場", reserve: "未列入當場出賽名單", unavailable: "傷病缺陣" };
const playReport = number => button("第 " + number + " 場", "report", { cls: "btn-small", data: "data-game=" + number });
const numberOpt = (value, title, selected = false) => '<option value="' + value + '"' + (selected ? " selected" : "") + ">" + title + "</option>";
const recordText = (w, l) => w + " 勝 " + l + " 敗";
const points = value => (value > 0 ? "+" : "") + (value * 100).toFixed(2) + " 個百分點";
const teamColor = side => side === 0 ? "color-player" : "color-ai";

function scoreboard(save, eyebrow, numbers, titles, progress, bottom = "") {
  return '<section class="scoreboard"><h1>' + eyebrow + '</h1><div class="score-main">'
    + [0, 1].map(side => (side === 1 ? '<span class="score-separator">' + progress + '</span>' : "")
      + '<div class="score-team"><span>' + sideName(save, side) + '</span><strong>' + numbers[side]
      + '</strong><small class="meta">' + titles[side] + '</small></div>').join("")
    + "</div>" + bottom + "</section>";
}

function monthSelector(schedule, month) {
  const months = [...new Set(schedule.map(game => game.date.slice(5, 7)))];
  return '<label>月份<select id="schedule-month">' + numberOpt("all", "整季", month === "all")
    + months.map(key => numberOpt(key, Number(key) + " 月", month === key)).join("") + "</select></label>";
}

function scheduleMarkup(save, schedule, month) {
  const played = save.played;
  const chosen = schedule.filter(game => month === "all" || game.date.slice(5, 7) === month);
  return '<div class="game-list">' + chosen.map(game => {
    const result = played[game.number - 1];
    const win = result?.winner === 0;
    const text = '<span>第 ' + game.number + ' 場</span><strong>' + (result ? (win ? "勝 " : "敗 ") + result.score.join("–") : "未開打")
      + '</strong><small>' + shortDate(game.date) + " · " + (game.home === 0 ? "主場" : "客場")
      + (result?.inning > 9 ? " · 延長" : "") + "</small>";
    return button(text, "report", { data: "data-game=" + game.number, disabled: !result,
      cls: result ? win ? "won" : "lost" : "pending" });
  }).join("") + "</div>";
}

function runTotals(save, side) {
  const rec = save.records[side];
  const trend = streaks(save.played, side);
  return [rec.r, rec.ra, rec.r - rec.ra,
    save.played.filter(game => game.inning > 9).length, trend.wins, trend.losses];
}

export function seasonView(save, pool, schedule, state) {
  const completed = save.played.length === 162;
  const next = schedule[save.played.length];
  const controls = completed ? button("用同一陣容再模擬", "replay-season", { cls: "btn-primary" }) : state.running
    ? button("本場結束後暫停", "pause", { disabled: state.pausing })
    : button("模擬下一場", "simulate", { cls: "btn-primary", data: "data-mode=one" })
      + button("模擬到月底", "simulate", { data: "data-mode=month" })
      + button("跑完整季", "simulate", { data: "data-mode=all" });
  const major = save.records[0].w - save.records[1].w;
  const title = completed ? major ? sideName(save, major > 0 ? 0 : 1) + "贏得球季" : "球季平手" : "球季記分板";
  const used = save.played.length;
  const plan = gameProgress(save, next, state);
  const analysis = seasonAnalysis(save.played, 0);
  const monthRows = analysis.months.map(row => [row.label, row.ids.length, recordText(row.w, row.l), row.r + "–" + row.ra,
    button("查看該月", "month", { cls: "btn-small", data: "data-month=" + row.key })]);
  const notes = ["得分", "失分", "得失分差", "延長場次", "最長連勝", "最長連敗"];
  const injuryList = save.played.flatMap(row => row.injuries.map(injury =>
    '<li class="record-line"><span>' + labelFor(pool, injury.id) + " · " + html(injury.reason) + " · 休 " + injury.days + " 天</span>"
    + playReport(row.number) + "</li>"));
  return scoreboard(save, title, save.records.map(r => r.w + "–" + r.l), ["勝–敗", "勝–敗"],
    used + " / 162 場", '<progress id="season-progress" max="162" value="' + used + '" aria-label="球季進度"></progress><p class="score-note" id="season-status">' + plan + "</p>")
    + '<div class="buttons season-controls">' + controls + (used && !state.running ? playReport(used)
      + button("下載球季結果", "download-season") : "") + "</div>"
    + seasonReview(save)
    + '<div class="cols cols-equal"><div class="stack">'
    + panel("累計勝場", '<div class="legends"><span>' + sideName(save, 0) + "</span><span>" + sideName(save, 1)
      + '</span></div><canvas class="chart" id="wins-chart" aria-label="兩隊每場累計勝場折線圖" role="img"></canvas>')
    + panel("逐月戰況", monthRows.length ? table(["月份", "場數", "戰績", "得–失分", "賽程"], monthRows, "逐月戰況")
      : '<p class="help">完成第一場後可查月戰績。</p>') + "</div><div class=\"stack\">"
    + panel("兩隊整季數字", [0, 1].map(side => '<h3 class="section-heading ' + teamColor(side) + '">' + sideName(save, side) + "</h3>"
      + '<div class="numbers-grid">' + runTotals(save, side).map((value, i) => "<div>" + notes[i] + "<b>" + value + "</b></div>").join("") + "</div>").join(""))
    + panel("傷退紀錄", injuryList.length ? '<ul class="list">' + injuryList.join("") + "</ul>" : '<p class="help">目前沒有傷退。</p>') + "</div></div>"
    + '<div class="section-heading" id="schedule">' + panel("162 場賽程", monthSelector(schedule, state.month)
      + '<div id="schedule-games">' + scheduleMarkup(save, schedule, state.month) + "</div>"
      + '<p class="help">雙方各 81 場主場、81 場客場。每三場為一個系列賽，每兩個系列賽之間安排一天休息。</p>') + "</div>";
}

export function gameProgress(save, next, state) {
  if (!next) return "162 場已結束";
  if (state.pausing) return "本場完成後暫停";
  const prefix = state.running ? "正在模擬第 " : "下一場　 第 ";
  return prefix + next.number + " 場 · " + shortDate(next.date) + " · " + (next.home === 0 ? "主場" : "客場");
}

export function updateSchedule(save, schedule, month) {
  const target = document.getElementById("schedule-games");
  if (target) target.innerHTML = scheduleMarkup(save, schedule, month);
}

export function drawWins(games) {
  const chart = document.getElementById("wins-chart");
  if (!chart) return;
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (width < 50 || height < 50) return;
  const dpr = window.devicePixelRatio || 1;
  chart.width = Math.round(width * dpr);
  chart.height = Math.round(height * dpr);
  const ctx = chart.getContext("2d");
  ctx.scale(dpr, dpr);
  const lead = [0, 1].map(side => games.filter(game => game.winner === side).length);
  const upper = Math.max(20, Math.ceil(Math.max(...lead) / 20) * 20);
  const x = n => 33 + n * (width - 49) / 162;
  const y = n => height - 31 - n * (height - 44) / upper;
  ctx.font = "12px Inter, sans-serif";
  ctx.fillStyle = "#52657c";
  ctx.strokeStyle = "#dce4ed";
  for (let line = 0; line <= 4; line++) {
    const value = upper * line / 4;
    ctx.beginPath(); ctx.moveTo(x(0), y(value)); ctx.lineTo(x(162), y(value)); ctx.stroke();
    ctx.fillText(String(value), 4, y(value) + 4);
  }
  for (const n of [0, 40, 80, 120, 162]) ctx.fillText(String(n), x(n) - 10, height - 8);
  for (const side of [0, 1]) {
    let count = 0;
    ctx.strokeStyle = side === 0 ? "#14539e" : "#a33b35";
    ctx.lineWidth = 2.5;
    ctx.setLineDash(side === 0 ? [] : [6, 4]);
    ctx.beginPath(); ctx.moveTo(x(0), y(0));
    games.forEach((game, i) => {
      if (game.winner === side) count++;
      ctx.lineTo(x(i + 1), y(count));
    });
    ctx.stroke();
  }
  chart.setAttribute("aria-label", games.length + " 場後，兩隊各有 " + lead[0] + " 勝和 " + lead[1] + " 勝");
}

function episodeRow(row) {
  return [html(row.label), row.ids.length, recordText(row.w, row.l), row.r + "–" + row.ra,
    '<details><summary>查看 ' + row.ids.length + ' 場</summary><div class="buttons">' + row.ids.map(playReport).join("") + "</div></details>"];
}

export function analysisView(save, pool, side) {
  if (!save.played.length) return panel("球季分析", '<p class="help">先完成一場比賽，即可查看各項分組及場次。</p>');
  const stats = seasonAnalysis(save.played, side);
  const opponent = save.records[1 - side], current = save.records[side];
  const lead = current.w - opponent.w;
  const close = stats.margins.find(row => row.key === "一分差");
  const all = [
    ["月份", stats.months], ["主客場", stats.venue], ["分差", stats.margins],
    ["先發輪值", stats.rotation.map(row => ({ ...row, label: labelFor(pool, row.key) }))], ["傷病期間", stats.injuries],
  ];
  return '<div class="stack">' + panel("整季勝差", '<label>分析球隊<select id="analysis-side">'
    + [0, 1].map(i => numberOpt(i, sideName(save, i), side === i)).join("") + "</select></label>"
    + '<p class="section-heading">' + sideName(save, side) + "在 " + save.played.length + " 場中拿下 " + current.w
    + " 勝，" + (lead === 0 ? "兩隊勝場相同" : (lead > 0 ? "領先 " + lead : "落後 " + -lead) + " 勝")
    + "。兩隊得分分別為 " + current.r + " 和 " + opponent.r + "。"
    + (close ? "一分差比賽有 " + close.ids.length + " 場，戰績為 " + recordText(close.w, close.l) + "。" : "") + '</p>'
    + '<p class="help">這是本局模擬的觀察。各分組有重疊，請各自解讀。</p>')
    + panel("先發與牛棚", table(["球隊", "角色", "投球局數", "面對打者", "三振減保送率", "每九局失分"],
      stats.pitching.map(row => [sideName(save, row.team), row.role ? "後援" : "先發", innings(row.O), row.BF,
        pct(row.KBB), decimal(row.RA9, 2)]), "先發與牛棚比較"))
    + all.map(([title, rows]) => panel(title, table(["分組", "場數", "戰績", "得–失分", "比賽證據"],
      rows.map(episodeRow), title))).join("") + "</div>";
}

const STAT_COLUMNS = {
  bat: [...BAT_KEYS.flatMap(key => key === "AB" ? [key, "AVG", "OBP", "SLG", "OPS"] : [key]), "WAR"],
  pitch: [
    ...PITCH_KEYS.filter(key => key !== "O").flatMap(key => key === "GS" ? [key, "IP", "ERA", "WHIP"] : [key]),
    "RA9", "WAR",
  ],
};
const WAR_HEADING = { bat: "野手 WAR", pitch: "投手 WAR", field: "總 WAR" };
const columnHeading = (type, key) => key === "WAR" ? WAR_HEADING[type] : key;
export const DEFAULT_PLAYER_SORT = { bat: "PA", pitch: "IP", field: "GS" };
export const formatStat = (key, value) => ["AVG", "OBP", "SLG", "OPS"].includes(key) ? decimal(value)
  : ["ERA", "WHIP", "RA9"].includes(key) ? decimal(value, 2)
    : ["WAR", "OAA", "DRS"].includes(key) ? value == null ? "—" : warText(value) : value ?? "—";

function statRow(col, raw, type) {
  const line = rates(raw, type);
  return col.map(key => formatStat(key, line[key]));
}

function statTable(type, rows, label) {
  const col = STAT_COLUMNS[type];
  return table(["球員", ...col.map(key => columnHeading(type, key))], rows.map(([name, data]) => [name, ...statRow(col, data, type)]), label);
}

function playedRoster(save, side) {
  const all = new Set(save.rosters[side]);
  for (const game of save.played) for (const [id] of game.statuses?.[side] ?? []) {
    if (save.totals[id]?.bat.G || save.totals[id]?.pitch.G) all.add(id);
  }
  return [...all];
}

export function playerTable(save, pool, filters, period = "整季") {
  const sides = save.expansion ? [0] : filters.team === "all" || filters.team == null ? [0, 1] : [Number(filters.team)];
  const env = save.warEnv ?? warEnvironment(save, pool, null);
  const type = filters.type;
  const sort = filters.sort ?? DEFAULT_PLAYER_SORT[type];
  const list = sides.flatMap(side => playedRoster(save, side).map(id => {
    const player = pool.players[id];
    if (!player || isLegacyReserve(id) || !matchesPlayer(player, filters.search)) return null;
    if (type === "bat" && !canField(player, "DH")) return null;
    if (type === "pitch" && !player.roles.includes("pitching")) return null;
    const report = save.totals[id] ?? blankStats();
    const war = playerWar(report, player, env, save.clubId ?? side);
    const line = type === "field" ? fieldTotals(report.field) : rates(report[type], type);
    return { player, side, report, line: { ...line, WAR: type === "field" ? war.total : war[type] } };
  })).filter(Boolean);
  list.sort((a, b) => compareStatistic(sort, statisticValue(a.line, sort), statisticValue(b.line, sort))
    || a.player.name.localeCompare(b.player.name));
  const overview = '<p class="meta">' + list.length + ' 位球員 · 共 ' + save.played.length + ' 場模擬紀錄'
    + '</p>';
  if (!list.length) return overview + '<p class="empty-panel">沒有符合條件的球員。</p>';
  const name = ({ player, side, report }) => button(html(player.name), "player", { cls: "btn-small", data: "data-player=" + player.id })
    + '<span class="stats-inline">' + sideName(save, side) + " · " + html(player.position)
    + (((save.expansion ? save.league?.callups : save.callups)?.[player.id]) === (save.clubId ?? side) ? " · 名單外新秀遞補" : "")
    + (!report.bat.G && !report.pitch.G ? " · 未出賽" : "") + "</span>";
  if (type === "field") return overview + table(["球員", "守位與先發場次", "守備機會", "失誤", "OAA", "DRS", WAR_HEADING.field],
    list.map(row => {
      const states = Object.entries(row.report.field).filter(([pos]) => pos !== "DH");
      return [name(row), states.map(([pos, line]) => html(pos) + " " + line.GS + " 場").join(" · ") || "—",
        ...["Plays", "E", "OAA", "DRS", "WAR"].map(key => formatStat(key, row.line[key]))];
    }), period + "守備成績")
    + '<p class="meta">OAA、DRS 為模擬估計。舊戰報的這兩項從新版比賽起開始累計。</p>';
  const columns = STAT_COLUMNS[type];
  return overview + table(["球員", ...columns.map(key => columnHeading(type, key))], list.map(row =>
    [name(row), ...columns.map(key => formatStat(key, row.line[key]))]), period + "球員成績");
}

export function playersView(save, pool, filters, period = "整季") {
  const sortKeys = filters.type === "field" ? ["GS", "OAA", "DRS", "WAR"] : STAT_COLUMNS[filters.type];
  return panel(period + "球員數據", '<div class="form-grid"><label>姓名搜尋<input id="season-player-search" type="search" value="'
    + html(filters.search) + '"></label>' + (save.expansion ? "" : '<label>球隊<select id="season-player-team">'
    + numberOpt("all", "兩隊（80 人）", filters.team === "all")
    + [0, 1].map(side => numberOpt(side, sideName(save, side), String(side) === filters.team)).join("") + "</select></label>")
    + '<label>統計類型<select id="season-player-type">' + [["bat", "打擊"], ["pitch", "投球"], ["field", "守備"]]
      .map(([key, label]) => numberOpt(key, label, key === filters.type)).join("") + "</select></label>"
    + '<label>排序<select id="season-player-sort">'
    + sortKeys.map(key => numberOpt(key, columnHeading(filters.type, key) + " · " + STAT_LABELS[key], key === (filters.sort ?? DEFAULT_PLAYER_SORT[filters.type]))).join("")
    + '</select></label></div><div id="season-player-results" class="section-heading">' + playerTable(save, pool, filters, period) + "</div>");
}

export function seasonPlayer(save, pool, id, period = "整季") {
  const card = pool.players[id];
  const side = playedRoster(save, 0).includes(id) ? 0 : 1;
  const numbers = playerUsage(save.played, side, id).sort((a, b) => b.numbers.length - a.numbers.length);
  const info = save.totals[id] ?? blankStats();
  const clubId = save.clubId ?? side;
  const war = playerWar(info, card, save.warEnv ?? warEnvironment(save, pool), clubId);
  const batting = canField(card, "DH") || info.bat.PA > 0;
  const pitching = card.roles.includes("pitching") || info.pitch.G > 0;
  const called = (save.expansion ? save.league?.callups : save.callups)?.[id] === clubId;
  const positions = Object.entries(info.field).filter(([pos]) => pos !== "DH");
  const appearances = new Set(numbers.filter(row => ["starter", "substitute"].includes(row.status)).flatMap(row => row.numbers));
  const reason = !appearances.size && save.played.length
    ? '<p class="status-note">他目前出賽 0 場。最常見的安排是「' + status[numbers[0]?.status] + "」，共 "
      + (numbers[0]?.numbers.length ?? 0) + " 場。下方可查當場紀錄。</p>" : "";
  const gameKeys = new Map(save.played.map(game => [game.number, game.reportKey ?? game.number]));
  const group = numbers.map(row => '<details class="subpanel"><summary>' + status[row.status] + " · " + row.numbers.length + ' 場</summary><div class="buttons">'
    + row.numbers.map(number => button("第 " + number + " 場", "player-game", { cls: "btn-small",
      data: "data-player=" + id + " data-game=" + gameKeys.get(number) })).join("") + "</div></details>").join("");
  return '<div class="stack"><p class="meta">' + sideName(save, side) + " · " + positionDisplay(card) + " · 模擬出賽 "
    + appearances.size + " 場／已賽 " + save.played.length + ' 場</p>' + reason
    + (called ? '<p class="meta">40 人名單外新秀遞補 · ' + html(callupInfo(pool, id, positions[0]?.[0] ?? card.position)) + '</p>' : '')
    + (batting && pitching ? '<p><strong>總 WAR ' + warText(war.total) + '</strong> · 野手 ' + warText(war.bat)
      + ' · 投手 ' + warText(war.pitch) + '</p>' : "")
    + '<h3>' + period + '模擬數據</h3>'
    + (batting ? statTable("bat", [[labelFor(pool, id), { ...info.bat, WAR: war.bat }]], period + "打擊") : "")
    + (pitching ? statTable("pitch", [[labelFor(pool, id), { ...info.pitch, WAR: war.pitch }]], period + "投球") : "")
    + (positions.length ? table(["守位", "先發", "出賽", "守備局數", "守備事件", "失誤", "OAA", "DRS"],
      positions.map(([pos, line]) => [positionName(pos), line.GS, line.G, line.Tracked ? innings(line.O) : "—", line.Plays, line.E,
        formatStat("OAA", line.Tracked && pos !== "C" ? line.OAA : null), formatStat("DRS", line.Tracked ? line.DRS : null)]), "球員守備") : "")
    + '<div id="player-game-detail"></div><h3>各場出賽安排與數據</h3>' + (group || '<p class="help">完成比賽後可查看。</p>')
    + '<details class="subpanel"><summary>真實數據與能力估計</summary>' + playerAbility(card) + '</details></div>';
}

export function individualGame(game, save, pool, id) {
  const team = game.teams.find(team => team.appearances.some(row => row.id === id));
  const usage = team.appearances.find(row => row.id === id);
  const stat = game.box[id];
  return '<div class="source-box"><strong>第 ' + game.number + ' 場 · ' + shortDate(game.date) + '</strong><p>'
    + status[usage.status] + (usage.reason ? " · " + html(usage.reason) : "") + "</p>"
    + '<p>' + stat.bat.PA + " 打席 · " + stat.bat.H + " 安打 · " + stat.bat.R + " 得分"
    + (stat.pitch.G ? " · " + innings(stat.pitch.O) + " 局 · " + stat.pitch.R + " 失分" : "")
    + "</p>" + button("查看完整戰報", "report", { cls: "btn-small", data: "data-game=" + game.number }) + "</div>";
}

export function inningSelect(game, half) {
  const choices = [...new Set(game.events.map(e => e.before.inning + "-" + e.side))];
  return '<label>半局<select id="report-half">'
    + choices.map(key => {
      const [inning, side] = key.split("-").map(Number);
      return numberOpt(key, halfName({ inning, side }, game.home), key === half);
    }).join("") + "</select></label>";
}

export function eventName(event, pool) {
  if (event.outcome === "MOVE") return labelFor(pool, event.to) + " · " + positionName(event.fromPosition) + " → " + positionName(event.position);
  if (event.type === "change") return OUTCOMES[event.outcome] + (event.position ? " · " + positionName(event.position) : "")
    + " · " + labelFor(pool, event.from) + " 換成 " + labelFor(pool, event.to);
  if (event.type === "weather") return "雨延 " + event.minutes + " 分鐘";
  if (event.type === "injury") return labelFor(pool, event.player) + " 傷退";
  const actor = event.batter ?? event.runner;
  return (actor ? labelFor(pool, actor) + " · " : "") + OUTCOMES[event.outcome];
}

const baseLabels = ["一壘", "二壘", "三壘"];
function baseText(bases, pool) {
  const list = bases.flatMap((id, index) => id == null ? [] : baseLabels[index] + " " + labelFor(pool, id));
  return list.length ? list.join("／") : "壘上無人";
}

function scoreEvents(game, pool) {
  const events = game.events.filter(event => event.scored?.length);
  return '<ol class="score-events">' + events.map(event => '<li><div class="record-line"><div><b>'
    + halfName(event.before, game.home) + " · " + eventName(event, pool) + "</b><p class=\"meta\">"
    + (event.pitcher ? "對 " + labelFor(pool, event.pitcher) + " · " : "") + names(pool, event.scored.map(runner => runner.id))
    + " 回本壘 · " + scoreLine(event.before.score, event.after.score) + "</p></div>"
    + button("查看事件", "event", { cls: "btn-small", data: "data-event=" + event.id }) + "</div></li>").join("") + "</ol>";
}

function pitchSequence(event, save) {
  return event.pitches?.length ? '<ol class="pitches">' + event.pitches.map((pitch, i) => '<li><strong>第 ' + (i + 1) + " 球 · "
    + html(pitch.automatic ? pitch.special : PITCH_NAMES[pitch.type] ?? pitch.type ?? "投球") + " · " + PITCH_RESULTS[pitch.result]
    + '</strong><p class="meta">' + pitch.balls + " 壞 " + pitch.strikes + " 好 → " + pitch.afterBalls + " 壞 " + pitch.afterStrikes + " 好"
    + (pitch.interval ? " · 擲值 " + pct(pitch.roll, 3) + "，落在 " + pct(pitch.interval[0], 3) + "–" + pct(pitch.interval[1], 3) : "")
    + (pitch.special && !pitch.automatic ? " · " + html(pitch.special) : "") + "</p>"
    + (pitch.review ? '<p class="meta">' + sideName(save, pitch.review.team) + " ABS 挑戰 "
      + PITCH_RESULTS[pitch.review.called] + " → " + PITCH_RESULTS[pitch.review.result] + " · "
      + (pitch.review.overturned ? "改判" : "維持原判") + " · 剩 " + pitch.review.remaining + " 次</p>" : "") + "</li>").join("") + "</ol>" : "";
}

function explainPlay(event, pool, save) {
  const before = event.before, after = event.after;
  const context = '<p class="meta">' + before.outs + " 出局 → " + after.outs + " 出局 · 比分 "
    + scoreLine(before.score, after.score) + "</p><p class=\"meta\">壘況 " + baseText(before.bases, pool)
    + " → " + baseText(after.bases, pool) + "</p>";
  const run = event.scored.length ? '<p>得分與責任投手 · ' + event.scored.map(row =>
    labelFor(pool, row.id) + "（由 " + labelFor(pool, row.pitcher) + " 負責）").join("、") + "</p>" : "";
  const review = event.review ? '<p class="meta">' + sideName(save, event.review.team) + " 重播挑戰 · "
    + (event.review.overturned ? "改判為" : "維持") + (event.review.safe ? "安全上壘" : "出局") + " · 剩 "
    + event.review.remaining + " 次</p>" : "";
  const match = event.matchup;
  const structure = match ? '<div class="explain-grid">'
    + [["對戰條件", (match.stance === "L" ? "左打" : "右打") + " 對 " + (match.hand === "L" ? "左投" : "右投")
        + " · 打者" + (match.hitSplit ? "有拆分樣本" : "用整體估計") + " · 投手" + (match.pitchSplit ? "有拆分樣本" : "用整體估計")],
      ["投手負荷", event.load.pitches + " 球 · 近日負荷 " + event.load.recent.toFixed(1) + " · 疲勞 " + pct(match.fatigue)],
      ["對戰基準", "三振 " + pct(match.baseline.k, 2) + "／保送 " + pct(match.baseline.bb, 2)],
      ["最終目標機率", ["三振", "四壞", "觸身", "公平擊球"].map((label, i) => label + " " + pct(match.target[i], 2)).join(" · ")]]
      .map(([label, value]) => '<div class="mini-row"><strong>' + label + "</strong>" + value + "</div>").join("") + "</div>"
      + (match.emergency || match.emergencyHit ? '<p class="status-note">有球員緊急客串，投打能力採保守估計。</p>' : "") : "";
  const contact = event.contact ? '<p class="meta">全壘打率基準 ' + pct(match.baseline.hr, 3)
    + " · 球種 " + points(event.contact.pitchEffect) + " · 風 " + points(event.contact.weather)
    + " · 疲勞 " + points(event.contact.fatigue) + " · 球場 " + points(event.contact.park ?? 0) + "</p>"
    + (event.contact.zone ? '<p class="meta">擊向 ' + positionName(event.contact.zone) + " · " + labelFor(pool, event.fielder.id)
      + (event.contact.difficulty ? " · " + html(event.contact.difficulty) : "")
      + (event.contact.neutralHit == null ? " · 守位評級 " + event.contact.rating.toFixed(1)
        : " · 守備影響 " + points(event.contact.hit - event.contact.neutralHit))
      + "（" + html(event.contact.source) + "） · 非全壘打安打率 "
      + pct(event.contact.neutralHit ?? match.baseline.hit, 3) + " → " + pct(event.contact.hit, 3) + "</p>" : "") : "";
  const details = event.detail?.length ? '<div class="explain-grid">' + event.detail.map(row => '<div class="mini-row">'
    + '<strong>' + html(row.key) + '</strong><span class="event-value">擲值 ' + pct(row.roll, 3)
    + (row.roll < row.limit ? " &lt; " : " ≥ ") + "門檻 " + pct(row.limit, 3)
    + '</span></div>').join("") + "</div>" : "";
  return context + run + (event.reason ? '<p class="meta">' + html(event.reason) + "</p>" : "") + review
    + structure + pitchSequence(event, save) + contact + details;
}

export function halfEvents(game, save, pool, half, selected) {
  const events = game.events.filter(event => event.before.inning + "-" + event.side === half);
  return events.map(event => '<details class="event" id="ev-' + event.id + '"' + (event.id === selected ? " open" : "") + '><summary>'
    + eventName(event, pool) + (event.type === "pa" ? " · 對 " + labelFor(pool, event.pitcher) : "")
    + (event.scored.length ? " · " + event.scored.length + " 分" : "") + (event.final ? " · 終場" : "")
    + '</summary><div>' + explainPlay(event, pool, save) + "</div></details>").join("");
}

function lineScore(game, save) {
  const header = ["球隊", ...Array.from({ length: game.inning }, (_, i) => String(i + 1)), "R"];
  const rows = [1 - game.home, game.home].map(side =>
    [sideName(save, side), ...header.slice(1, -1).map((_, i) => game.lines[side][i] ?? "×"), game.score[side]]);
  return table(header, rows, "逐局比分");
}

function gameLineups(game, save, pool) {
  return [0, 1].map(side => {
    const field = game.teams[side];
    const lineup = field.starting.map((row, index) => [index + 1, labelFor(pool, row.id), html(row.position)]);
    const pitch = field.pitching.map((row, index) => [index + 1, labelFor(pool, row.id), innings(game.box[row.id].pitch.O), row.pitches]);
    return '<details class="subpanel"><summary>' + sideName(save, side)
      + ' · 先發、換投與全隊出賽狀態</summary><h3>先發打線</h3>' + table(["打序", "球員", "守位"], lineup, "先發打線")
      + '<h3>投手使用順序</h3>' + table(["登板順序", "球員", "局數", "用球"], pitch, "投手使用順序")
      + table(["球員", "出賽安排", "理由"], field.appearances.map(row => [labelFor(pool, row.id), status[row.status], html(row.reason || "—")]), "當場出賽狀態")
      + '</details><details class="subpanel"><summary>' + sideName(save, side) + ' · 單場投打成績</summary>'
      + statTable("bat", field.hitters.map(id => [labelFor(pool, id), game.box[id].bat]), "單場打擊成績")
      + statTable("pitch", field.pitching.map(({ id }) => [labelFor(pool, id), game.box[id].pitch]), "單場投球成績") + "</details>";
  }).join("");
}

export function reportAnalysis(game, save, pool, analysis, loading) {
  if (loading) return '<p role="status">正在估算每個事件前後的勝率…</p>';
  if (!analysis) return button("分析這場為什麼贏或輸", "why-game", { cls: "btn-primary" });
  const result = game.score[0] > game.score[1] ? 0 : 1;
  const relevant = analysis.plays.find(row => row.benefited === result) ?? analysis.plays[0];
  const decide = game.events.find(event => event.id === relevant?.id);
  const answer = sideName(save, result) + "以 " + game.score[result] + " 比 " + game.score[1 - result] + " 獲勝。"
    + (decide ? halfName(decide.before, game.home) + "的「" + eventName(decide, pool) + "」帶來 "
      + Math.abs(relevant.difference * 100).toFixed(2) + " 個百分點的局勢變化。" : "");
  return '<p>' + answer + '</p><p class="help">用同一聯盟平均對戰背景，從事件前、後各續跑 '
    + analysis.samples + " 次。下列勝率是主隊的局勢估計，終場為 " + pct(analysis.terminal, 0) + '。</p><div class="evidence section-heading">'
    + analysis.plays.map(row => {
      const event = game.events.find(event => event.id === row.id);
      return '<article><strong>' + halfName(event.before, game.home) + " · " + eventName(event, pool) + "</strong><p>"
        + '主隊勝率 ' + pct(row.before, 2) + " → " + pct(row.after, 2) + "（" + points(row.difference) + "）</p>"
        + '<p class="meta">' + sideName(save, row.benefited) + "受益 · " + scoreLine(event.before.score, event.after.score)
        + " · 事件 " + row.id + '</p><div class="buttons">' + button("回到這筆紀錄", "event", { cls: "btn-small", data: "data-event=" + row.id }) + "</div></article>";
    }).join("") + "</div>";
}

export function reportView(game, save, pool, state) {
  const sides = [0, 1].map(side => (side === game.home ? "主場" : "客場")
    + (game.score[side] > game.score[1 - side] ? " · 勝" : " · 敗"));
  return scoreboard(save, "第 " + game.number + " 場戰報", game.score, sides, html(game.date))
    + '<div class="buttons season-controls">' + button("回球季賽程", "view", { data: "data-view=season" })
    + button("上一場", "report", { disabled: game.number < 2, data: "data-game=" + (game.number - 1) })
    + button("下一場", "report", { disabled: game.number >= save.played.length, data: "data-game=" + (game.number + 1) }) + '</div>'
    + '<div class="stack">' + panel("逐局比分", lineScore(game, save)
      + '<p class="meta">勝投 ' + labelFor(pool, game.decisions.win) + " · 敗投 " + labelFor(pool, game.decisions.loss)
      + " · 救援 " + labelFor(pool, game.decisions.save) + "</p>")
    + panel("這場為什麼贏或輸", '<div id="why-result">' + reportAnalysis(game, save, pool, state.why, state.calculating) + "</div>")
    + panel("每一分怎麼取得", scoreEvents(game, pool))
    + '<div id="report-events">' + panel("完整打席與逐球", inningSelect(game, state.half)
      + '<div id="half-events">' + halfEvents(game, save, pool, state.half, state.event) + "</div>") + "</div>"
    + panel("打線、調度與單場數據", gameLineups(game, save, pool)) + "</div>";
}
