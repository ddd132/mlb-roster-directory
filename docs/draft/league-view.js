import { callupInfo, isLegacyReserve } from "./callups.js";
import { arenaRivalBrief, arenaRivalReports, arenaSummary } from "./arena-view.js";
import { innings, rates } from "./box-score.js";
import { manualDesignatedHitter, rosterCanBat } from "./draft.js";
import { LEAGUE_VERSION, standings } from "./expansion.js";
import { leagueLeadersView } from "./league-leaders.js";
import { ROUNDS, postseasonGames } from "./league-playoffs.js";
import { clubInPlayoffs, clubPlayerStats, gameId, leagueBatchGoal } from "./league-progress.js";
import { canField, positionFit } from "./fielding.js";
import { positionNotes } from "./lineup.js";
import { playerWar, warEnvironment, warText } from "./war.js";
import { seasonReview } from "./season-review.js";
import { eventName, halfEvents, inningSelect, playersView } from "./season-view.js";
import { canStart } from "./pitching-roles.js";
import { ARENA_RIVAL } from "./league-schedule.js";
import { button, decimal, draftStatsButton, halfName, html, labelFor, names, panel, pct, positionName, shortDate, table } from "./view.js";

const recordText = record => record.w + " 勝 " + record.l + " 敗";
const clubName = (plan, id) => html(plan.teams[id]?.shortNameZh ?? "—");
const recent = row => row.recent.reduce((total, won) => total + won, 0) + "–" + row.recent.filter(won => !won).length;
const streak = row => row.streak ? (row.streak > 0 ? "連勝 " : "連敗 ") + Math.abs(row.streak) : "—";
const format = n => n == null ? "—" : n.toFixed(2);
const reportLink = game => button(gameId(game) + " 戰報", "report", { data: "data-game=" + game.number, cls: "btn-small" });
const byName = (ids, pool) => [...ids].sort((a, b) => pool.players[a].name.localeCompare(pool.players[b].name));

function standingsTable(ranked, plan) {
  const first = ranked[0];
  return table(["名次", "球隊", "勝", "敗", "勝率", "勝差", "L10", "近況", "得–失分"], ranked.map((row, index) => [
    index + 1, row.id === 0 ? "<b>" + clubName(plan, row.id) + "</b>" : clubName(plan, row.id), row.w, row.l,
    row.w + row.l ? pct(row.w / (row.w + row.l)) : "—", (first.w - row.w + row.l - first.l) / 2,
    recent(row), streak(row), row.r + "–" + row.ra,
  ]), "31 隊戰績");
}

function manualLineup(save, pool, plan, hand) {
  const data = save.configs[0];
  const { rotation, closer } = plan.teams[0].config;
  const lineup = data.platoon?.[hand] ?? data.lineup;
  const ids = save.rosters[0];
  const choose = (selected, candidate, attributes, emptyLabel = "") => '<select ' + attributes + '>'
    + (emptyLabel ? '<option value=""' + (selected == null ? " selected" : "") + '>' + emptyLabel + '</option>' : '')
    + byName(candidate, pool).map(id =>
    '<option value="' + id + '"' + (id === selected ? ' selected' : '') + '>' + labelFor(pool, id) + '</option>').join("") + '</select>';
  const opening = save.phase === "lineup" ? data.openingRoster : null;
  const starters = ids.filter(id => canStart(pool.players[id]) && (!opening || opening.pitchers.includes(id)));
  const bullpen = (data.openingRoster?.pitchers ?? ids).filter(id => pool.players[id].roles.includes("pitching") && !rotation.includes(id));
  const columns = lineup.map((row, i) => {
    const note = positionNotes[positionFit(pool.players[row.id], row.position)];
    const dh = row.position === "DH";
    return '<div class="lineup-row"><label>' + (i + 1) + " 棒 · " + positionName(row.position) + '</label>'
      + choose(dh ? manualDesignatedHitter(data, hand) : row.id,
        ids.filter(id => canField(pool.players[id], row.position) && rosterCanBat(opening, id, row.position)),
        'data-league-slot="' + i + '" data-hand="' + hand + '" aria-label="第 ' + (i + 1) + ' 棒 ' + positionName(row.position) + '"',
        dh ? "依對位打擊能力自動安排" : "依守位自動調度")
      + '<div class="lineup-moves">' + button("上移", "league-order", { cls: "btn-small", data: 'data-hand="' + hand + '" data-index=' + i + ' data-step=-1', disabled: i === 0 })
      + button("下移", "league-order", { cls: "btn-small", data: 'data-hand="' + hand + '" data-index=' + i + ' data-step=1', disabled: i === 8 })
      + '</div>' + (note ? '<small class="meta row-note">' + html(note) + '</small>' : '') + '</div>';
  }).join("");
  const form = '<label>打序對位<select id="league-lineup-hand"><option value="right"' + (hand === "right" ? ' selected' : '')
    + '>對右投</option><option value="left"' + (hand === "left" ? ' selected' : '') + '>對左投</option></select></label>';
  return '<div class="stack">' + panel("先發打序", form + columns)
    + panel("輪值與調度", '<div class="form-grid">' + rotation.map((id, index) => '<label>第 ' + (index + 1) + ' 號先發'
      + choose(id, starters, "data-rotation=" + index, "由備用先發補位") + '</label>').join("")
      + '<label>終結者' + choose(closer, bullpen, "data-closer", "由牛棚調度") + '</label>'
      + '<label>牛棚策略<select id="league-bullpen">'
      + [["balanced", "依比賽情境"], ["leverage", "勝利組優先"], ["rest", "分散後援負荷"]].map(([value, label]) =>
        '<option value="' + value + '"' + ((data.strategy ?? "balanced") === value ? " selected" : "") + ">" + label + '</option>').join("")
      + '</select></label></div>' + pitcherCallupControls(save, pool, plan.teams[0])) + '</div>';
}

function pitcherCallupControls(save, pool, team) {
  const config = save.configs[0];
  const opening = config.openingRoster?.pitchers ?? save.league?.openingReport?.openingPitch ?? team.openingPitch;
  const order = config.pitcherCallups ?? [];
  const reserves = byName(save.rosters[0].filter(id => pool.players[id].roles.includes("pitching")
    && !opening.includes(id) && !config.openingRoster?.hitters.includes(id) && !order.includes(id)), pool);
  const rows = order.map((id, index) => {
    const data = 'data-id="' + id + '"';
    return '<li class="player-line"><span>' + (index + 1) + '. ' + labelFor(pool, id) + '</span><div class="buttons">'
      + button("上移", "move-pitcher-callup", { cls: "btn-small", data: data + " data-step=-1", disabled: index === 0 })
      + button("下移", "move-pitcher-callup", { cls: "btn-small", data: data + " data-step=1", disabled: index === order.length - 1 })
      + button("移除", "remove-pitcher-callup", { cls: "btn-small", data }) + '</div></li>';
  }).join("");
  return '<details class="subpanel" id="pitcher-callup-order"><summary>投手升大聯盟順位'
    + (order.length ? '（' + order.length + ' 人）' : '') + '</summary>'
    + '<p class="meta">輪值或牛棚有缺額時，依序挑選健康、有足夠休息且符合角色的投手。其餘由球隊調度。</p>'
    + (rows ? '<ol class="list">' + rows + '</ol>' : '')
    + (reserves.length ? '<form id="add-pitcher-callup" class="stack"><label>加入順位<select name="pitcher" required>'
      + '<option value="">選擇待命投手</option>' + reserves.map(id => '<option value="' + id + '">'
        + labelFor(pool, id) + (canStart(pool.players[id]) ? ' · 可先發' : ' · 後援') + '</option>').join("")
      + '</select></label><div class="buttons"><button class="btn btn-small" type="submit">加入順位</button></div></form>'
      : !rows ? '<p class="meta">40 人名單內目前沒有待命投手。</p>' : '') + '</details>';
}

export function openingRosterEditor(save, pool, team) {
  const ids = save.rosters[0];
  const rotation = new Set(team.config.rotation);
  const current = save.configs[0].openingRoster;
  const pitching = new Set([...(current?.pitchers ?? team.openingPitch), ...rotation]);
  const hitting = new Set(current?.hitters ?? team.opening.filter(id => !pitching.has(id)));
  const people = byName(ids, pool);
  const choices = (role, title, selected) => '<fieldset class="roster-choices"><legend>' + title + '</legend>'
    + people.filter(id => pool.players[id].roles.includes(role) && (role === "pitching" || !rotation.has(id))).map(id => {
      const pitcher = role === "pitching";
      const locked = pitcher && rotation.has(id);
      const note = locked ? "先發輪值" : pitcher ? "牛棚" : positionName(pool.players[id].position);
      return '<label class="roster-choice"><input type="checkbox" name="' + role + '" value="' + id + '"'
        + (selected.has(id) ? " checked" : "") + (locked ? " disabled" : "")
        + (pitcher && canStart(pool.players[id]) ? ' data-can-start="true"' : '') + '>'
        + '<span>' + labelFor(pool, id) + ' <small class="meta">' + note + '</small></span></label>';
    }).join("") + '</fieldset>';
  return '<form id="opening-roster-form" class="stack">'
    + '<p class="meta">輪值投手已登錄。在「投手」勾選其他要放進牛棚的人，在「野手」選擇打線與板凳。若守位缺人，球隊會依資格遞補。</p>'
    + '<div class="roster-edit-controls"><p class="meta" id="opening-roster-count" aria-live="polite"></p><div class="buttons">'
    + '<button class="btn btn-primary" type="submit" disabled>套用 26 人名單</button>'
    + (current ? button("恢復自動選人", "reset-opening-roster", { cls: "btn-small" }) : '') + '</div>'
    + '<p id="opening-roster-error" role="alert"></p></div>'
    + '<div class="form-grid roster-choice-grid">' + choices("pitching", "投手", pitching) + choices("hitting", "野手", hitting)
    + '</div></form>';
}

export function leagueOpening(save, pool, plan, hand) {
  const team = plan.teams[0];
  const opening = save.league?.openingReport ?? { ...team, platoon: team.config.platoon };
  const pitch = new Set(opening.openingPitch);
  const roster = opening.opening.filter(id => pool.players[id] && !isLegacyReserve(id)).map(id => {
    const role = pitch.has(id) ? opening.starting.includes(id) ? "先發輪值" : "牛棚" : "野手";
    return [labelFor(pool, id), positionName(pool.players[id].position),
      role + ((opening.callups ?? []).includes(id) ? " · 名單外新秀遞補" : ""), draftStatsButton(pool.players[id])];
  });
  const reserves = opening.reserves.map(id => [labelFor(pool, id), positionName(pool.players[id].position),
    draftStatsButton(pool.players[id])]);
  const draftLoss = Object.values(plan.teams).filter(club => club.id !== 0 && (club.gone.length || club.outsideLimit.length)).map(club => [
    clubName(plan, club.id), save.expansion.ownership === "expansion" ? names(pool, club.gone) : "原隊保留",
    names(pool, club.promoted) || "—", names(pool, club.outsideLimit) || "—"]);
  const converted = opening.openingPitch.filter(id => !opening.starting.includes(id) && pool.players[id]?.draftRating?.pitcher.conversion > 0);
  const startLabel = save.arena ? save.rounds.length ? "儲存第 32 隊並開打" : "開始 32 隊擂台球季" : "確認陣容，開始聯賽";
  const controls = save.phase === "lineup" ? button(startLabel, "start-season", { cls: "btn-primary" })
    : button("回到聯賽", "view", { data: 'data-view="season"', cls: "btn-primary" });
  const platoon = opening.platoon.right.map((slot, i) => [i + 1, positionName(slot.position), labelFor(pool, slot.id),
    positionName(opening.platoon.left[i].position), labelFor(pool, opening.platoon.left[i].id)]);
  return '<section class="scoreboard"><h1>' + (save.arena ? "第 32 隊陣容" : save.phase === "lineup" ? "開季陣容" : "球隊陣容")
    + '</h1><p class="meta">' + html(save.name) + ' · 26 名現役 · 40 人名單'
    + (save.arena ? ' · 第 31 隊 ' + html(save.arena.rival.name) : '') + '</p></section>'
    + '<div class="buttons season-controls">' + controls
    + (save.phase === "lineup" ? button("編輯開季 26 人", "edit-opening-roster") : "")
    + button("全聯盟推演", "view", { data: 'data-view="forecast"' }) + '</div>'
    + '<div class="stack">' + (save.phase !== "complete" ? manualLineup(save, pool, plan, hand) : "")
    + panel("開季雙套打序", table(["棒次", "守位", "對右投", "守位", "對左投"], platoon, "開季雙套打序"))
    + panel("開季 26 人", '<p class="meta">' + pitch.size + ' 名投手 · ' + (opening.opening.length - pitch.size) + ' 名野手</p>'
      + table(["球員", "守位", "角色", "數據"], roster, "開季 26 人", "roster-stats-table"))
    + panel("開季 3A 深度", table(["球員", "守位", "數據"], reserves, "3A 深度", "roster-stats-table")
      + '<p class="meta">先發轉牛棚 · ' + (names(pool, converted) || "—") + '</p>')
    + (save.arena ? "" : panel("擴編後各隊名單", table(["球隊", "選走的球員", "3A 遞補", "模擬登錄限額外"], draftLoss, "擴編名單影響"))) + '</div>';
}

export function leagueForecastView(save, plan, state) {
  const { forecast, forecasting } = state;
  const own = forecast?.table.find(team => team.id === 0);
  const size = Object.keys(plan.teams).length;
  return '<section class="scoreboard"><h1>全聯盟推演</h1><p class="meta">' + size + ' 隊共用同一份賽程，每次推演同步計算 '
    + (size * 81).toLocaleString("zh-TW") + ' 場例行賽。</p></section>'
    + '<div class="buttons season-controls">' + button(forecasting ? "正在推演…" : "推演 1,000 次球季", "run-forecast",
      { cls: "btn-primary", disabled: forecasting }) + '</div>'
    + (forecasting ? '<section class="panel"><progress id="forecast-progress" max="1000" value="0"></progress><p id="forecast-progress-text">準備球員與球場資料…</p></section>' : '')
    + (!forecast ? "" : '<div class="stack">' + panel(html(save.name),
      '<div class="forecast-metrics"><div><span>勝場中位數</span><strong>' + own.median + '</strong></div><div><span>10%–90% 勝場</span><strong>'
      + own.low + '–' + own.high + '</strong></div><div><span>季後賽機率</span><strong>' + pct(own.postseason) + '</strong></div></div>')
    + panel(size + " 隊推演結果", table(["球隊", "勝場中位數", "10%–90%", "季後賽", "首輪輪空", "預期得分", "預期失分"],
      forecast.table.map(row => [clubName(plan, row.id), row.median, row.low + "–" + row.high, pct(row.postseason), pct(row.bye),
        row.runs.toFixed(1), row.allowed.toFixed(1)]), "全聯盟 1,000 次推演"))
    + '</div>');
}

function scheduleList(games, plan) {
  return '<div class="game-list league-games">' + games.map(row => {
    const result = row.score ? (row.winner === 0 ? "勝 " : "敗 ") + row.score.join("–") : "未開打";
    return button('<span>' + gameId(row) + ' · ' + shortDate(row.date) + '</span><strong>' + result
      + '</strong><small>' + (row.home === 0 ? "主場 · " : "客場 · ") + clubName(plan, row.opponent)
      + (row.inning > 9 ? ' · 延長' : '') + '</small>', "report",
      { cls: row.score ? row.winner === 0 ? "won" : "lost" : "pending", disabled: !row.score, data: "data-game=" + row.number });
  }).join("") + '</div>';
}

function weeklyGames(week, plan) {
  const wins = week.results.filter(game => game.winner === 0).length;
  return panel(week.label + "戰報", '<p class="meta">' + week.results.length + ' 場已完成 · '
    + wins + ' 勝 ' + (week.results.length - wins) + ' 敗 · 比分為我方–對手</p>' + scheduleList(week.games, plan));
}

function teamTotals(stats) {
  const players = stats.rosters[0].flatMap(id => stats.totals[id] ? [stats.totals[id]] : []);
  const totals = (group, fields) => Object.fromEntries(fields.map(key =>
    [key, players.reduce((sum, player) => sum + player[group][key], 0)]));
  const offense = rates(totals("bat", ["PA", "AB", "H", "2B", "3B", "HR", "R", "BB", "HBP", "SF"]), "bat");
  const defense = rates(totals("pitch", ["O", "H", "BB", "R", "ER", "SO"]), "pitch");
  const errors = players.reduce((sum, row) => sum + Object.values(row.field).reduce((n, field) => n + field.E, 0), 0);
  return table(["得–失分", "PA", "AVG", "OBP", "SLG", "OPS", "HR", "IP", "ERA", "WHIP", "K", "BB", "失誤"], [
    [offense.R + "–" + defense.R, offense.PA, decimal(offense.AVG), decimal(offense.OBP), decimal(offense.SLG),
      decimal(offense.OPS), offense.HR, defense.IP, format(defense.ERA), format(defense.WHIP), defense.SO, defense.BB, errors],
  ], "球隊投打守數據");
}

function teamStats(save, pool, page, week, stats) {
  const periods = [["regular", "例行賽累計"], ["week", "單週數據"]];
  const rival = stats.clubId === ARENA_RIVAL;
  if ((rival ? save.league.rival.postGames : save.league.postGames).length) periods.push(["post", "季後賽累計"]);
  const period = page.statScope === "week" ? week.label : periods.find(([id]) => id === page.statScope)[1];
  const controls = '<nav class="buttons team-stat-scopes" aria-label="球隊數據範圍">' + periods.map(([id, label]) =>
    button(label, "team-stat-scope", { cls: "btn-small" + (id === page.statScope ? " btn-primary" : ""),
      data: 'data-scope="' + id + '" aria-pressed="' + (id === page.statScope) + '"', disabled: page.running })).join("") + '</nav>';
  const arenaClubs = save.arena ? '<nav class="buttons team-stat-scopes" aria-label="擂台數據球隊">'
    + [[0, "第 32 隊"], [ARENA_RIVAL, "第 31 隊"]].map(([id, label]) => button(label, "arena-stat-club", {
      cls: "btn-small" + (stats.clubId === id ? " btn-primary" : ""),
      data: 'data-club="' + id + '" aria-pressed="' + (stats.clubId === id) + '"', disabled: page.running,
    })).join("") + '</nav>' : "";
  return panel((save.arena ? html(stats.name) : "我的球隊") + " · " + period, arenaClubs + controls + teamTotals(stats))
    + playersView(stats, pool, page.filters, period);
}

export function leagueDashboard(save, pool, plan, page, weeks, week, stats) {
  const schedule = plan.playerSchedule, next = schedule[save.played.length], league = save.league;
  const ranked = standings(league.records), own = ranked.find(row => row.id === 0);
  const inPost = save.phase === "postseason";
  const nextTitle = inPost ? ROUNDS[league.post.round] : next ? gameId(next) + " · " + shortDate(next.date) + " · 對 " + clubName(plan, next.opponent) : "例行賽結束";
  const canPlayPost = inPost && clubInPlayoffs(league);
  const regularRemaining = next ? leagueBatchGoal(save, "week").regular - save.played.length : 0;
  const partial = next && weeks.at(-1).results.length > 0 && weeks.at(-1).results.length < weeks.at(-1).games.length;
  const playText = inPost && !canPlayPost ? "完成聯盟季後賽" : !save.played.length ? "模擬第一週" : partial ? "繼續本週" : "模擬下一週";
  const controls = page.running ? button("本場結束後暫停", "pause", { disabled: page.pausing })
    : save.phase === "complete" ? "" : button(playText, "simulate", { cls: "btn-primary", data: "data-mode=week" });
  const shortPlay = !page.running && (next || canPlayPost) ? '<details class="league-pace"><summary>其他推進方式</summary><div class="buttons">'
    + button("模擬一個系列賽", "simulate", { cls: "btn-small", data: "data-mode=series" })
    + button(save.arena ? "只推進一天" : "只打一場", "simulate", { cls: "btn-small", data: "data-mode=one" }) + '</div></details>' : '';
  const showWeek = page.leagueSection !== "leaders" && (page.leagueSection !== "stats" || page.statScope === "week");
  const picker = !showWeek ? "" : '<label>查看週次<select id="league-week"' + (page.running ? ' disabled' : '') + '>' + weeks.map(row =>
    '<option value="' + row.key + '"' + (row.key === week.key ? " selected" : "") + '>' + row.label + '</option>').join("") + '</select></label>';
  const tabs = [["games", save.arena ? "第 32 隊戰報" : "逐場戰報"], ...(save.arena ? [["rival", "第 31 隊戰報"]] : []),
    ["stats", save.arena ? "自建隊數據" : "我的球隊數據"], ["standings", ranked.length + " 隊排名"], ["leaders", "球員排行榜"]];
  const nav = '<nav aria-label="聯賽數據與戰報"><ul class="views league-week-tabs">' + tabs.map(([id, label]) =>
    '<li><button type="button" data-action="league-section" data-section="' + id + '"'
    + (page.leagueSection === id ? ' aria-current="page"' : '') + (page.running ? ' disabled' : '') + '>' + label + '</button></li>').join("") + '</ul></nav>';
  const last = week.results.at(-1);
  const body = stats ? teamStats(save, pool, page, week, stats)
    : page.leagueSection === "leaders" ? leagueLeadersView(save, plan, page.leaders, page.running)
    : page.leagueSection === "rival" && save.arena ? arenaRivalReports(save, plan, week)
    : page.leagueSection === "standings" ? panel(ranked.length + " 隊戰績", '<p class="meta">' + (last ? week.label + ' · 截至 ' + gameId(last) : "開季戰績")
      + '</p>' + standingsTable(page.weekRanks ?? ranked, plan)) : weeklyGames(week, plan) + (save.arena ? arenaRivalBrief(save, plan, week) : "");
  const calendar = schedule.filter(row => page.month === "all" || row.date.slice(5, 7) === page.month)
    .map(row => save.played[row.number - 1] ?? row);
  const replay = (save.played.length === 162 || league.cursor > 0 && league.version !== LEAGUE_VERSION) ? panel("重跑球季",
    '<p>沿用 40 人名單、排陣及原賽程。重跑前可調整開季 26 人與牛棚。</p><div class="buttons">'
    + button("用同一陣容再模擬", "replay-season", { cls: "btn-primary", disabled: page.running }) + '</div>') : '';
  return '<section class="scoreboard league-scoreboard"><h1>' + html(save.name) + (save.arena ? ' · 32 隊擂台' : ' · 擴編聯賽') + '</h1><div class="forecast-metrics">'
    + '<div><span>例行賽戰績</span><strong>' + recordText(own) + '</strong></div>'
    + '<div><span>全聯盟排名</span><strong>' + (ranked.indexOf(own) + 1) + ' / ' + ranked.length + '</strong></div>'
    + '<div><span>下一場</span><strong id="league-next">' + nextTitle + '</strong></div></div>'
    + '<progress id="season-progress" value="' + save.played.length + '" max="162" aria-label="例行賽進度"></progress>'
    + '<p class="meta" id="season-status" role="status">' + (page.running ? page.pausing ? '等本場存檔後暫停' : '準備比賽…' : save.played.length + ' / 162 場戰報已儲存'
      + (league.postGames.length ? ' · ' + league.postGames.length + ' 場季後賽戰報' : '')) + '</p></section>'
    + '<div class="buttons season-controls">' + controls
    + button("調整陣容", "view", { data: 'data-view="lineup"', disabled: page.running })
    + (save.played.length && !page.running ? button("下載球季結果", "download-season") : "")
    + (regularRemaining && !page.running ? '<p class="meta">本次推進 ' + regularRemaining + ' 場</p>' : '') + '</div>' + shortPlay
    + '<div class="stack">' + (save.arena ? arenaSummary(save, plan, ranked) : "") + seasonReview(save) + replay
    + '<div class="league-week-bar">' + picker + nav + '</div>' + body
    + (league.post ? panel("季後賽對戰", postseasonView(save, pool, plan)) : "")
    + (league.months.length ? panel("月底報表", league.months.map(row => button(row.month + ' · ' + row.wins + '–' + row.losses,
      "league-month-report", { cls: "btn-small", data: "data-month=" + row.month })).join(" ")) : "")
    + (save.played.length === 162 ? leagueSummary(save, pool, plan, page.forecast) : "")
    + '<details class="panel" id="league-archive"><summary>162 場賽程與戰報</summary><label>月份<select id="league-month"><option value="all">整季</option>'
      + [...new Set(schedule.map(row => row.date.slice(5, 7)))].map(key => '<option value="' + key + '"' + (key === page.month ? " selected" : "")
        + '>' + Number(key) + ' 月</option>').join("") + '</select></label>' + scheduleList(calendar, plan) + '</details>'
    + '</div>';
}

function postseasonView(save, pool, plan) {
  const post = save.league.post;
  const batting = Object.entries(save.league.postBat ?? {}).filter(([id]) => !isLegacyReserve(id)).sort((a, b) => b[1].RBI - a[1].RBI);
  const pitchers = Object.entries(save.league.postPitch ?? {}).filter(([id]) => !isLegacyReserve(id)).sort((a, b) => b[1].O - a[1].O);
  return (post.champion != null ? '<p><b>冠軍 · ' + clubName(plan, post.champion) + '</b></p>' : '')
    + table(["輪次", "對戰", "系列賽戰績", "勝隊"], postseasonGames(post).map(series => [ROUNDS[series.round],
      series.clubs.map(id => clubName(plan, id)).join(" 對 "), series.wins.join("–"), clubName(plan, series.winner)]), "季後賽對戰")
    + (save.league.postGames.length ? '<div class="buttons">' + save.league.postGames.map(reportLink).join("") + '</div>'
      + '<details class="subpanel"><summary>我方季後賽累計 ' + recordText(save.league.records[0].post) + '</summary>'
      + table(["打者", "PA", "H", "HR", "RBI"], batting.map(([id, stat]) => [labelFor(pool, id), stat.PA, stat.H, stat.HR, stat.RBI]), "季後賽打擊")
      + table(["投手", "IP", "ER", "K", "SV"], pitchers.map(([id, stat]) => [labelFor(pool, id), innings(stat.O), stat.ER, stat.SO, stat.SV]), "季後賽投球")
      + '</details>' : "");
}

export function leagueMonthReport(row, pool, plan) {
  const limits = row.pitching.filter(part => part[2] != null);
  return '<div class="stack"><p>' + row.wins + ' 勝 ' + row.losses + ' 敗 · 讀取至 G' + String(row.game).padStart(3, "0") + '</p>'
    + standingsTable(row.standings, plan)
    + '<h3>開季主力累計</h3>' + table(["球員", "PA", "IP"], (row.opening ?? []).map(([id, pa, outs]) => [labelFor(pool, id), pa, innings(outs)]), "開季主力累計")
    + '<h3>備用與遞補球員累計</h3>' + table(["球員", "PA", "IP"], row.depth.map(([id, pa, outs]) => [labelFor(pool, id), pa, innings(outs) ]), "備用與遞補球員累計")
    + '<h3>先發投手局數上限</h3>' + table(["投手", "已投", "上限"], limits.map(([id, outs, cap]) => [
      labelFor(pool, id), innings(outs), innings(cap)]), "局數上限進度")
    + (row.catchers?.length ? '<h3>捕手負荷</h3>' + table(["球員", "蹲捕場次", "蹲捕局數", "場次上限"], row.catchers.map(([id, games, outs, cap]) =>
      [labelFor(pool, id), games, innings(outs), cap]), "捕手負荷") : '') + '</div>';
}

function leagueSummary(save, pool, plan, forecast) {
  const stats = save.league.records[0], own = stats.regular;
  const env = warEnvironment(save, pool, plan);
  const contribution = clubPlayerStats(save).rosters[0].filter(id => !isLegacyReserve(id)).map(id => {
    const report = save.totals[id];
    return { id, report, war: playerWar(report, pool.players[id], env, 0) };
  }).sort((a, b) => b.war.total - a.war.total || a.id - b.id).map(({ id, report, war }) =>
    [labelFor(pool, id), report?.bat.PA ?? 0, innings(report?.pitch.O ?? 0), warText(war.bat), warText(war.pitch), warText(war.total)]);
  const all = Object.entries(save.league.records);
  const award = (key, minimum, sort, values) => all.flatMap(([team, record]) => Object.entries(record[key])
    .filter(([id, row]) => !isLegacyReserve(id) && minimum(row)).map(([id, row]) => ({ team, id, row })))
    .sort((a, b) => sort(b.row) - sort(a.row)).slice(0, 5).map(({ team, id, row }) => [labelFor(pool, id), clubName(plan, team), ...values(row)]);
  const batting = award("bat", row => row.PA >= 350, row => (rates(row, "bat").OPS ?? 0) * Math.sqrt(row.PA),
    row => [row.PA, row.HR, row.RBI, decimal(rates(row, "bat").OPS)]);
  const arms = award("awardPitch", row => row.O >= 330, row => row.SO - row.ER * 2.5 + row.O * 0.12,
    row => [row.GS ?? "—", innings(row.O), format(row.ER * 27 / row.O), row.SO, row.W]);
  const comparison = forecast?.table.find(row => row.id === 0);
  return panel("例行賽統計與獎項", '<p>' + recordText(own) + '</p>' + teamTotals(clubPlayerStats(save))
    + '<h3>全隊整季 WAR</h3>' + table(["球員", "PA", "IP", "野手 WAR", "投手 WAR", "總 WAR"], contribution, "全隊整季 WAR")
    + '<p class="meta">WAR 以 FanGraphs 公式用本局模擬數據估算。</p><h3>模擬 MVP 候選</h3>'
    + table(["球員", "球隊", "PA", "HR", "RBI", "OPS"], batting, "模擬 MVP 候選")
    + '<h3>模擬賽揚候選</h3>' + table(["球員", "球隊", "先發場次", "IP", "ERA", "K", "W"], arms, "模擬賽揚候選")
    + (comparison ? '<p>1,000 次推演中位數 ' + comparison.median + ' 勝（10%–90% 區間 ' + comparison.low + '–' + comparison.high
      + ' 勝），季後賽機率 ' + pct(comparison.postseason) + '。本局 ' + own.w + ' 勝，' + (save.league.qualified ? "晉級季後賽" : "未晉級") + '。</p>'
      : '<div class="buttons">' + button("對照 1,000 次推演", "view", { data: 'data-view="forecast"' }) + '</div>'));
}

function lines(game, plan) {
  const frames = Array.from({ length: game.inning }, (_, i) => String(i + 1));
  const rows = [1 - game.home, game.home].map(side => {
    const team = game.teams[side];
    const hits = team.hitters.reduce((n, id) => n + game.box[id].bat.H, 0);
    const errors = team.appearances.reduce((n, { id }) => n
      + Object.values(game.box[id].field).reduce((count, field) => count + field.E, 0), 0);
    return [clubName(plan, game.league.ids[side]), ...frames.map((_, i) => game.lines[side][i] ?? "×"), game.score[side], hits, errors];
  });
  return table(["球隊", ...frames, "R", "H", "E"], rows, "逐局計分板");
}

function gameFlow(game, pool) {
  const scoringHalves = new Set(game.events.filter(event => event.scored.length).map(event => event.before.inning + "-" + event.side));
  const important = game.events.filter(event => event.scored.length || event.outcome === "PITCH"
    || ["GDP", "SB", "CS", "PK", "PH", "PR", "DEF", "AUTO"].includes(event.outcome)
    || event.type === "pa" && ((event.before.bases[1] || event.before.bases[2]) && event.after.outs > event.before.outs
      || scoringHalves.has(event.before.inning + "-" + event.side) && ["1B", "2B", "3B", "BB", "IBB", "HBP", "E", "SF", "SH"].includes(event.outcome)));
  return [["前段 1–3 局", 1, 3], ["中段 4–6 局", 4, 6], ["後段 7 局以後", 7, game.inning]].map(([title, lo, hi]) => {
    const events = important.filter(event => event.before.inning >= lo && event.before.inning <= hi);
    return '<section class="league-flow"><h3>' + title + '</h3>' + (events.length ? '<ol>' + events.map(event =>
      '<li><b>' + halfName(event.before, game.home) + '</b> · ' + eventName(event, pool) + (event.scored.length
        ? ' · ' + names(pool, event.scored.map(row => row.id)) + ' 得分（' + event.after.score.join("–") + '）' : '')
      + (event.reason ? '<small>' + html(event.reason) + '</small>' : '')
      + (event.outcome === "PITCH" ? '<small>' + game.box[event.from].pitch.P + ' 球 · 面對 ' + game.box[event.from].pitch.BF + ' 位打者</small>' : '')
      + (event.fielder ? '<small>' + positionName(event.fielder.position) + ' · ' + labelFor(pool, event.fielder.id) + '</small>' : '')
      + button("查看事件", "event", { cls: "btn-small", data: "data-event=" + event.id }) + '</li>').join("") + '</ol>'
      : '<p class="meta">這段沒有得分或關鍵換人。</p>') + '</section>';
  }).join("");
}

function gameBox(game, pool, plan) {
  const val = bat => bat.RBI * 1.7 + bat.HR * 1.6 + bat.H + bat.BB + bat.SB * 0.6;
  const pitcherValue = row => row.O * 0.26 + row.SO * 0.21 - row.R * 1.38;
  const mvp = game.teams.flatMap(team => team.hitters.concat(team.pitching.map(row => row.id))).sort((a, b) =>
    Math.max(val(game.box[b].bat), pitcherValue(game.box[b].pitch)) - Math.max(val(game.box[a].bat), pitcherValue(game.box[a].pitch)))[0];
  return '<p><b>單場 MVP · ' + labelFor(pool, mvp) + '</b></p>'
    + game.teams.map((team, side) => {
      const arms = team.pitching.map(row => {
        const stat = game.box[row.id].pitch;
        const decisions = ["W", "L", "HLD", "SV", "BS"].filter(key => stat[key]).join("／") || "—";
        return [labelFor(pool, row.id), innings(stat.O), stat.H, stat.R, stat.ER, stat.BB, stat.SO, stat.P, decisions];
      });
      const hitters = team.hitters.map(id => [id, game.box[id].bat]).sort((a, b) => val(b[1]) - val(a[1]));
      return '<section class="league-box"><h3>' + (plan.rivalSchedule ? clubName(plan, game.league.ids[side]) : html(team.name)) + '</h3>'
        + table(["投手", "IP", "H", "R", "ER", "BB", "K", "球數", "紀錄"], arms, team.name + "投手群")
        + table(["打者", "PA", "AB–H", "HR", "RBI", "BB", "K", "SB"], hitters.map(([id, bat]) => [
          labelFor(pool, id), bat.PA, bat.AB + "–" + bat.H, bat.HR, bat.RBI, bat.BB, bat.SO, bat.SB]), team.name + "打線") + '</section>';
    }).join("");
}

function bullpenReport(rows, pool) {
  if (!rows?.length) return "";
  return '<h3>牛棚疲勞</h3>' + table(["後援", "下場狀態", "近期用球"], rows.map(row => {
    const signal = row.rest ? ["rest", "強制休兵"] : row.load > 0 ? ["loaded", "有近期負荷"] : ["rested", "已休息"];
    const recent = [row.yesterday ? '前一天 ' + row.yesterday + ' 球' : '', row.consecutive ? "已連投 2 天" : ''].filter(Boolean);
    return [labelFor(pool, row.id), '<span class="bullpen-status ' + signal[0] + '">' + signal[1] + '</span>',
      recent.length ? recent.join(" · ") : row.load > 0 ? '前三天加權 ' + row.load.toFixed(0) + ' 球' : '—'];
  }), "牛棚疲勞");
}

function postgame(game, pool, plan, side = 0) {
  const { ids, after, changes, ranks, seriesScore, seriesClubs } = game.league;
  const rank = ranks.find(row => row.id === ids[side]), first = ranks[0];
  const listed = changes[side];
  const next = side === 0 ? game.league.next : null;
  const bullpen = ids[side] === ARENA_RIVAL ? game.league.rivalBullpen : game.league.bullpen;
  const injury = game.injuries.filter(row => row.side === side).map(row => labelFor(pool, row.id) + " · "
    + (row.il ? row.il + ' 天 IL' : '預計缺陣 ' + row.days + ' 天'));
  const rested = bullpen?.filter(row => row.rest).map(row => row.id)
    ?? (listed.rested ?? []).filter(id => id !== game.teams[side].pitching[0].id);
  const rookies = (listed.rookies ?? []).map(({ id, role }) => labelFor(pool, id) + " · " + positionName(role)
    + " · " + html(callupInfo(pool, id, role) ?? "MLB Pipeline"));
  const score = seriesScore ? '<p>系列賽 · ' + seriesClubs.map((id, i) => clubName(plan, id) + " " + seriesScore[i]).join("–") + '</p>' : '';
  return '<p><b>' + recordText(after[side]) + '</b> · ' + (game.postseason ? "季後賽戰績" : "全聯盟第 " + (ranks.indexOf(rank) + 1)
    + ' 名 · 勝差 ' + (first.w - rank.w + rank.l - first.l) / 2) + '</p>' + score
    + table(["賽後通報", "球員"], [["下場強制休兵", names(pool, rested) || "—"], ["傷兵", injury.join("、") || "—"],
      ["復出", names(pool, listed.returned) || "—"], ["由隊內遞補", names(pool, listed.called.filter(id => !isLegacyReserve(id))) || "—"],
      ...(rookies.length ? [["40 人名單外新秀遞補", rookies.join("、")]] : []),
      ["退出本場登錄名單", names(pool, listed.optioned) || "—"],
      ["下一場預計先發", next ? labelFor(pool, next.starter) + " · 對 " + clubName(plan, next.opponent) : "—"]], "賽後狀態與名單異動")
    + bullpenReport(bullpen, pool);
}

export function leagueReport(game, save, pool, plan, page) {
  const { ids, before, previews, stage } = game.league;
  const front = game.teams[0];
  const spotlight = save.arena && ids[0] === 0 && ids[1] === ARENA_RIVAL;
  const lineup = side => table(["棒次", "守位", "球員"], game.teams[side].starting.map((row, index) =>
    [index + 1, positionName(row.position), labelFor(pool, row.id)]), side === 0 && !spotlight ? "我方先發打序" : plan.teams[ids[side]].shortNameZh);
  const gameSave = save.arena ? { ...save, name: plan.teams[ids[0]].shortNameZh, aiName: plan.teams[ids[1]].shortNameZh }
    : { ...save, aiName: plan.teams[ids[1]].name };
  const title = gameId(game) + " · " + clubName(plan, ids[0]) + " " + game.score.join("–") + " " + clubName(plan, ids[1]);
  const pre = table(["球隊", "賽前戰績", "L10", "近況", "先發投手", "ERA", "WHIP"], before.map((row, side) =>
    [clubName(plan, ids[side]), recordText(row), recent(row), streak(row), labelFor(pool, game.teams[side].pitching[0].id),
      format(previews[side].ERA), format(previews[side].WHIP)]), "賽前近況與先發對位");
  const catchChange = game.events.find(event => event.outcome === "LINEUP" && event.team === 0 && event.position === "C");
  return '<article class="league-report stack"><div class="buttons">' + button("返回本週戰報", "view", { data: 'data-view="season"' })
    + '</div><section class="scoreboard"><h1>' + title + '</h1><p class="meta">'
    + game.date + ' · ' + (stage ? html(stage) : "例行賽") + (spotlight ? ' · 宿敵對決' : '')
    + ' · 系列賽第 ' + game.seriesGame + ' 場 · ' + html(game.park.name)
    + ' · PF ' + game.park.runs + '</p></section>'
    + panel("賽前近況與對位", pre + '<p>啟用對' + (front.platoon === "L" ? "左" : "右") + '投打序'
      + (catchChange ? ' · 捕手 ' + labelFor(pool, catchChange.to) + '（' + html(catchChange.reason) + '）' : '') + '</p>'
      + lineup(0) + (spotlight ? '<h3 class="section-heading">' + clubName(plan, ids[1]) + ' 打序</h3>' + lineup(1) : ""))
    + panel("逐局計分板", lines(game, plan))
    + panel("比賽進程與關鍵轉折", gameFlow(game, pool))
    + panel("投打焦點數據", gameBox(game, pool, plan))
    + panel(spotlight ? clubName(plan, ids[0]) + " 賽後狀態" : "賽後狀態與名單異動", postgame(game, pool, plan))
    + (spotlight ? panel(clubName(plan, ids[1]) + " 賽後狀態", postgame(game, pool, plan, 1)) : "")
    + panel("逐球紀錄", inningSelect(game, page.half) + '<div id="half-events">'
      + halfEvents(game, gameSave, pool, page.half, page.event) + '</div>')
    + '</article>';
}
