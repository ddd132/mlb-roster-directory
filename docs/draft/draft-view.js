import { callupBoard, callupSelector, teamCallups } from "./callups.js";
import { arenaHome, publicArenaView, rosterArenaForm, rosterDownloadButton } from "./arena-view.js";
import { pendingLineup, rosterReplaySource } from "./arena.js";
import { canField } from "./fielding.js";
import { canStart } from "./pitching-roles.js";
import { positionBadge } from "./report-ui.js";
import { matchesPlayer, roleLabel } from "./draft.js";
import { taipeiTime } from "../mlb.js";
import { GM_QUOTAS } from "./gm.js";
import { ARENA_RIVAL } from "./league-schedule.js";
import { fieldTeam, positionWarnings } from "./lineup.js";
import { button, draftStatsButton, html, labelFor, names, panel, positionDisplay, positionName, sectionTabs, sideName, table } from "./view.js";

const phaseNames = { draft: "選秀中", lineup: "排陣中", season: "球季中", postseason: "季後賽", complete: "已完成球季" };
const intOption = (value, label, selected) => '<option value="' + value + '"' + (selected ? " selected" : "") + ">" + label + "</option>";

function saveStatus(save) {
  const time = taipeiTime(save.updatedAt);
  const progress = save.phase === "draft" ? save.rounds.length + " / 30 輪"
    : save.phase === "season" ? save.played.length + " / 162 場" : "";
  return [phaseNames[save.phase], progress, "更新 " + time.date + " " + time.clock].filter(Boolean).join(" · ");
}

export function saveDescription(save) {
  const mode = save.arena ? "32 隊擂台 · 對 " + save.arena.rival.name : save.expansion ? "擴編聯賽" : "雙隊對戰";
  return [save.replayOf ? "重跑" : "", mode, saveStatus(save)].filter(Boolean).join(" · ");
}

function savedGameRow(save, side = null) {
  const id = 'data-id="' + html(save.id) + '"';
  const title = side == null ? save.name : save.arena ? "對 " + (side === ARENA_RIVAL ? save.name : save.arena.rival.name)
    : save.expansion ? "31 隊聯賽" : "雙隊對戰";
  const meetings = side != null && save.arena ? save.played.filter(game => game.opponent === ARENA_RIVAL) : [];
  const wins = meetings.filter(game => game.winner === side).length;
  const detail = [save.arena && save.replayOf ? "重跑" : "",
    meetings.length ? "例行賽交手 " + wins + "–" + (meetings.length - wins) : "", saveStatus(save)].filter(Boolean).join(" · ");
  const label = save.phase === "complete" ? "查看戰報" : "繼續";
  return '<li>' + button('<span><strong>' + html(title) + '</strong><br><small class="meta">' + html(detail)
    + '</small></span><span class="save-continue">' + label + '</span>', "continue", {
    data: id + (side === ARENA_RIVAL && save.league ? ' data-view="#rival"' : ''), cls: "save-open",
  }) + button("刪除", "delete-save", { data: id + ' aria-label="刪除 ' + html(title + " · " + detail) + '"', cls: "save-delete" })
    + '</li>';
}

function deleteRosterButton(card, compact = false) {
  return button(compact ? "刪除" : "刪除陣容", "delete-roster", {
    cls: compact ? "save-delete" : "btn-small btn-danger",
    data: 'data-id="' + html(card.id) + '" aria-haspopup="dialog" aria-label="刪除陣容 ' + html(card.name) + '"',
  });
}

function rosterList(groups, drafts) {
  const rosterRows = groups.map(({ card, records }) => {
    const matches = records.filter(({ save }) => save.arena).length;
    const reruns = records.filter(({ save }) => save.replayOf).length;
    const detail = [card.year + " 年", matches ? "對戰 " + matches + " 季" : "", reruns ? "重跑 " + reruns + " 次" : ""];
    return '<li>' + button('<span><strong>' + html(card.name) + '</strong><br><small class="meta">'
      + html(detail.filter(Boolean).join(" · ")) + '</small></span><span class="save-continue">開啟</span>', "open-roster",
    { cls: "save-open roster-open", data: 'data-id="' + html(card.id) + '"' }) + deleteRosterButton(card, true) + '</li>';
  });
  return (groups.length ? '<ul class="save-list" aria-label="已存陣容">' + rosterRows.join("") + '</ul>' : "")
    + (drafts.length ? '<h3 class="section-heading">未完成選秀</h3><ul class="save-list">'
      + drafts.map(save => savedGameRow(save)).join("") + '</ul>' : "")
    + (!groups.length && !drafts.length ? '<p class="help">這台裝置還沒有存檔。</p>' : "");
}

export function rosterView(group, cards, selected, ready, publicCards = []) {
  const { card, records } = group;
  const tabs = [
    ["seasons", "球季紀錄", records.filter(({ save }) => !save.arena && !save.replayOf)],
    ["matches", "對戰紀錄", records.filter(({ save }) => save.arena)],
    ["reruns", "重跑紀錄", records.filter(({ save }) => save.replayOf)],
  ];
  const [tab, label, items] = tabs.find(([key]) => key === selected) ?? tabs.find(([, , rows]) => rows.length) ?? tabs[0];
  const nav = '<nav aria-label="陣容紀錄"><ul class="views roster-tabs">' + tabs.map(([key, name, rows]) =>
    '<li><button type="button" data-action="roster-tab" data-tab="' + key + '"'
    + (key === tab ? ' aria-current="page"' : '') + '>' + name + ' <span>(' + rows.length + ')</span></button></li>').join("") + '</ul></nav>';
  const opponents = cards.filter(other => other.id !== card.id);
  return '<div class="stack"><div class="buttons">' + button("返回繼續遊戲", "home", { cls: "btn-small" })
    + '</div><section class="panel"><div class="panel-head"><h1 id="roster-title" tabindex="-1">' + html(card.name) + '</h1>'
    + button("改名", "rename-roster", { cls: "btn-small", data: 'aria-haspopup="dialog"' }) + '</div>'
    + '<div class="buttons">' + button(pendingLineup(group) ? "繼續排陣" : rosterReplaySource(group) ? "重跑球季" : "開始球季", "roster-replay", { cls: "btn-primary" })
    + button("微調 40 人名單", "edit-roster", { data: 'aria-haspopup="dialog"' })
    + button("查看 40 人名單", "arena-card", { data: 'data-id="' + html(card.id) + '" aria-haspopup="dialog"' })
    + rosterDownloadButton(card.id) + deleteRosterButton(card) + '</div>'
    + (card.lineupAdjusted ? '<p class="help roster-lineup-note">匯入時已依目前的守位與投手資格調整舊排陣。</p>' : '')
    + rosterArenaForm(card, opponents, ready, publicCards) + '</section><section class="panel">' + nav
    + (items.length ? '<ul class="save-list" aria-label="' + label + '">' + items.map(({ save, side }) => savedGameRow(save, side)).join("") + '</ul>'
      : '<p class="meta">目前沒有' + label + '。</p>') + '</section></div>';
}

export function home({ snapshot, archive, history, seed, ready, refreshing, publicCards = [], mode = "league" }) {
  const { groups, drafts, results } = history;
  const cards = groups.map(group => group.card);
  const modeTabs = '<div class="segmented home-mode-tabs" role="tablist" aria-label="選擇遊戲模式">'
    + [["league", "31 隊擴編"], ["arena", "32 隊擂台"], ["ranked", "排位賽"]].map(([key, label]) =>
      '<button type="button" role="tab" id="mode-tab-' + key + '" data-action="home-mode" data-mode="' + key
      + '" aria-selected="' + (key === mode) + '" aria-controls="mode-panel-' + key + '" tabindex="' + (key === mode ? 0 : -1) + '">' + label + '</button>').join("") + '</div>';
  const modePanel = (key, markup) => '<section role="tabpanel" id="mode-panel-' + key
    + '" aria-labelledby="mode-tab-' + key + '"' + (key === mode ? '' : ' hidden') + '>' + markup + '</section>';
  return '<section class="hero"><h1>MLB 文字選秀對戰</h1><p>從 30 支 MLB 球團選出 40 人，帶隊進入擴編聯賽。</p>'
    + '<div class="hero-totals"><span><strong>30</strong> 輪選秀</span><span><strong>40</strong> 人名單</span>'
    + '<span><strong>162</strong> 場逐球模擬</span></div></section>' + publicArenaView(publicCards, ready && !refreshing) + modeTabs + '<div class="home-layout"><div class="home-mode-content">'
    + modePanel("league", panel("開始新球季", '<form id="new-game"><div class="form-grid">'
      + '<label class="wide">你的球隊名稱<input name="name" required maxlength="24" value="我的球隊" autocomplete="off"></label>'
      + '<label>玩法規則球季<select name="year"><option value="2026">2026 年</option><option value="2025">2025 年</option></select></label>'
      + '<label>亂數種子<input id="start-seed" name="seed" maxlength="60" required value="' + html(seed) + '" autocomplete="off"></label>'
      + '</div><details class="subpanel"><summary>進階開局設定</summary><div class="stack">'
      + '<label>比賽模式<select name="mode" id="game-mode"><option value="league">31 隊擴編聯賽</option><option value="duel">雙隊對戰</option></select></label>'
      + '<div id="league-options" class="form-grid">'
      + '<label>球員歸屬<select name="ownership"><option value="expansion">擴編抽血</option><option value="parallel">平行宇宙</option></select></label>'
      + '<p class="meta wide">採擴編抽血時，選中的球員會從原隊移出。</p>'
      + '</div>' + button("換一個種子", "seed", { cls: "btn-small" }) + '</div></details>'
      + '<div id="basic-preview"></div><button class="btn btn-primary home-start" type="submit"' + (!ready || refreshing ? " disabled" : "") + '>進入選秀大廳</button>'
      + '</form><p class="help">相同名單快照、種子、陣容與選擇可重現賽季。進度儲存在這台裝置。</p>', "pick-panel"))
    + modePanel("arena", arenaHome(cards, drafts.length > 0, results, ready && !refreshing, publicCards))
    + modePanel("ranked", panel("排位賽", '<p class="meta">讓所有已存陣容一鍵模擬 1,000 或 2,000 個球季。</p><div class="buttons">'
      + button("進入排位賽", "open-ranked", { cls: "btn-primary" }) + '</div>'))
    + '</div><aside class="stack home-saves"><div id="saved-rosters">' + panel("繼續遊戲", rosterList(groups, drafts)) + '</div>'
    + panel("開局資料", snapshot
      ? '<div class="source-box">MLB 40 人名單 · ' + html(snapshot.rosterDate) + '<br>30 隊 · ' + snapshot.teams.reduce((n, team) => n + team.players.length, 0)
        + ' 位球員<br>能力資料使用 ' + Object.keys(archive.models).join("、") + ' 年例行賽</div>'
        + '<div class="form-controls">' + button(refreshing ? "正在驗證 30 隊…" : "向 MLB 查詢最新名單", "refresh-pool", { cls: "btn-small", disabled: refreshing })
        + '<a class="meta" href="https://www.mlb.com/team" target="_blank" rel="noopener">MLB 球團資料</a></div>'
      : '<p class="help">正在讀取經驗證的 30 隊名單。</p>'
        + button("重試", "reload", { cls: "btn-small" })) + "</aside></div>";
}

function applicantLine(player, selected, blocked, status = "") {
  return '<li class="draft-player-row' + (selected ? ' is-selected' : '') + '">'
    + button('<span class="draft-check" aria-hidden="true">' + (selected ? "✓" : "") + '</span>'
    + '<img class="draft-avatar" src="assets/player-silhouette.webp" alt="" width="36" height="36">'
    + '<b>' + html(player.name) + (status ? '<small class="draft-lock">' + html(status) + '</small>' : '')
    + '</b>' + positionBadge(player.position), "pick", {
    cls: "draft-candidate", data: 'title="' + html(player.name) + '" data-player="' + player.id + '" aria-pressed="' + selected
      + '" aria-label="' + (status ? html(player.name + " · " + status) : (selected ? "取消 " : "選入 ") + html(player.name)) + '"',
    disabled: Boolean(status) || blocked && !selected,
  }) + draftStatsButton(player) + '</li>';
}

export function availableList(round, state) {
  const filter = state.position;
  const matches = player => matchesPlayer(player, state.search) && (!filter || (filter === "P"
    ? player.roles?.includes("pitching") || ["P", "SP", "RP", "TWP"].includes(player.position)
    : filter === "OF" ? ["LF", "CF", "RF", "OF"].includes(player.position) : player.position === filter));
  const roster = round.candidates.filter(matches).map(player => applicantLine(player, state.selected.has(player.id),
    state.selected.size >= round.limits.max, ["你已選", "電腦已選"][round.owned.get(player.id)]));
  const exemptions = (round.team.exemptPlayers ?? []).map(player => ({ ...player, aliases: player.searchAliases ?? [] })).filter(matches)
    .map(player => applicantLine(player, false, true, "40 人名額外"));
  const rows = roster.concat(exemptions);
  return rows.length ? '<ul class="draft-candidate-list">' + rows.join("") + '</ul>'
    : '<p class="empty-panel">沒有符合條件的球員。</p>';
}

function depthRows(save, pool, side) {
  const ids = save.rosters[side];
  return ["C", "1B", "2B", "3B", "SS", "LF", "CF", "RF", "P", "DH"].map(position => {
    const matches = ids.filter(id => {
      const p = pool.players[id];
      if (position === "P") return p.roles.includes("pitching");
      if (position === "DH") return p.position === "DH" || p.position === "TWP";
      return p.roles.includes("hitting") && (p.draftRating?.field.includes(position) ?? p.defense[position]?.familiar);
    });
    return [positionName(position), String(matches.length), names(pool, matches) || "—"];
  });
}

export function depthTable(save, pool, side = 0) {
  return table(["守位", "人數", "球員"], depthRows(save, pool, side), "守位深度");
}

export function depthSheet(save, pool, pending = []) {
  const ids = [...new Set([...save.rosters[0], ...pending])];
  const players = ids.map(id => pool.players[id]).filter(Boolean);
  const coords = { CF: [50, 14], LF: [19, 26], RF: [81, 26], SS: [36, 43], "2B": [64, 43],
    "3B": [22, 62], "1B": [78, 62], P: [50, 65], C: [50, 88], DH: [84, 88] };
  const matches = position => players.filter(player => position === "P" ? player.roles.includes("pitching") : canField(player, position));
  const gaps = Object.keys(coords).filter(position => !matches(position).length);
  const field = '<div class="depth-ballpark"><svg viewBox="0 0 400 380" aria-hidden="true" focusable="false">'
    + '<path d="M200 365 L14 180 A190 190 0 0 1 386 180 Z" fill="#5b9067"/>'
    + '<path d="M200 338 L84 222 Q200 98 316 222 Z" fill="#C87A56"/>'
    + '<path d="M200 308 L122 230 L200 152 L278 230 Z" fill="#699975"/>'
    + '<path d="M200 338 L30 168 M200 338 L370 168" fill="none" stroke="#f7f1df" stroke-width="2"/>'
    + '<circle cx="200" cy="242" r="12" fill="#C87A56"/><circle cx="200" cy="332" r="22" fill="#C87A56"/>'
    + '<path d="M195 332 h10 v5 l-5 4 -5-4z" fill="#fff8e7"/>'
    + '<path d="M118 226 l5 5 -5 5 -5-5z M200 148 l5 5 -5 5 -5-5z M282 226 l5 5 -5 5 -5-5z" fill="#fff8e7"/>'
    + '</svg>' + Object.entries(coords).map(([position, [x, y]]) => {
      const list = matches(position);
      return '<div class="depth-position' + (list.length ? '' : ' is-missing') + '" data-position="' + position + '" style="--field-x:' + x + '%;--field-y:' + y + '%">'
        + '<div class="depth-circle"><b>' + position + '</b><span>' + list.length + '</span></div>'
        + '<small title="' + html(list[0]?.name ?? "尚缺") + '">' + (list.length ? html(list[0].name) : '尚缺') + '</small></div>';
    }).join("") + '</div>';
  const hitters = players.filter(player => player.roles.includes("hitting")).length;
  const pitchers = players.filter(player => player.roles.includes("pitching")).length;
  return '<div class="depth-sheet-content stack"><p class="depth-selected">已選 ' + players.length + ' / 40 人'
    + (pending.length ? ' · 含本輪勾選' : '') + '</p>' + field
    + '<div class="depth-summary"><b>野手 ' + hitters + ' 人 · 投手 ' + pitchers + ' 人</b><span class="'
    + (gaps.length ? 'depth-gaps' : 'depth-complete') + '">' + (gaps.length ? '尚缺：' + gaps.join('、') : '守位已齊備') + '</span></div>'
    + '<p class="meta">守位人數包含可支援的合法守位，同一位球員可能列在多個位置。</p>'
    + (players.length ? '<ul class="depth-roster">' + players.map(player => '<li>' + positionBadge(player.position)
      + '<span>' + html(player.name) + '</span></li>').join("") + '</ul>' : '<p class="empty-panel">勾選球員後，就能在這裡查看守位分布。</p>')
    + '<form method="dialog"><button class="btn btn-primary depth-return">回到選秀繼續挑選</button></form></div>';
}

function depth(save, pool, side) {
  return '<details class="subpanel"><summary>' + sideName(save, side) + " · " + save.rosters[side].length + " / 40 人</summary>"
    + depthTable(save, pool, side) + '</details>';
}

function pickedNames(ids, pool, assignments = []) {
  return '<ul class="draft-pick-names">' + ids.map(id => {
    const pick = assignments.find(row => row.id === id);
    return '<li><b>' + labelFor(pool, id) + '</b><span>' + (pick?.kind ? positionName(pick.role) : positionDisplay(pool.players[id])) + '</span></li>';
  }).join("") + '</ul>';
}

function gmRoster(audit) {
  if (!audit) return "";
  const labels = { SP: "先發投手", RP: "勝利組後援", C: "捕手", INF: "內野手", OF: "外野手／指定打擊" };
  const rows = Object.entries(GM_QUOTAS).map(([role, [min, max]]) => {
    const count = audit.depth.totals[role];
    return [labels[role], min + "–" + max, count, count < min ? "缺 " + (min - count) : count > max ? "超出 " + (count - max) : "符合"];
  });
  return '<details class="subpanel"><summary>GM 建隊配額檢核</summary>' + table(["角色", "目標", "實選", "差異"], rows, "GM 建隊配額")
    + '<p class="meta">當球團候選人無法兼顧配額時，BPA 差距與牛棚紅線優先。</p></details>';
}

export function roundReceipt(save, pool) {
  const round = save.rounds.at(-1);
  const solo = Boolean(save.expansion);
  return '<div class="stack"><div class="round-receipt' + (solo ? ' solo' : '') + '"><section><h3>你選了</h3>'
    + pickedNames(round.player, pool) + '</section>' + (solo ? '' : '<section><h3>電腦選了</h3>'
    + pickedNames(round.ai.map(pick => pick.id), pool, round.ai) + '</section>') + '</div>'
    + '<section><h3>目前守位深度 · ' + save.rosters[0].length + ' / 40 人</h3>'
    + depthTable(save, pool) + '</section>' + (!solo && save.rounds.length === 30 ? gmRoster(round.gm) : '') + '</div>';
}

export function draftHistory(save, pool) {
  const solo = Boolean(save.expansion);
  return panel("選秀紀錄", save.rounds.length
    ? table(["輪次", "球團", save.name, ...(solo ? [] : [save.aiName, "先選方"])], [...save.rounds].reverse().map(round => [
      round.number, html(pool.teams.find(team => round.team === team.id).shortNameZh),
      round.player.map(id => labelFor(pool, id) + "（" + html(pool.players[id].position) + "）").join("、"),
      ...(solo ? [] : [round.ai.map(pick => labelFor(pool, pick.id) + "（" + roleLabel(pick.role) + "）").join("、"),
        round.first === 0 ? "你" : "電腦"]),
    ]), "選秀歷程") : '<p class="help">確認第一輪後就會顯示選秀紀錄。</p>');
}

export function draftView(save, pool, round, state) {
  if (!round) {
    return '<div class="stack">' + panel("30 輪選秀完成", '<div class="buttons">' + button("查看球隊與陣容", "view",
      { cls: "btn-primary", data: 'data-view="lineup"' })
      + button("查看 40 人名單", "arena-card", { data: 'aria-haspopup="dialog"' }) + "</div>" + (save.expansion ? depth(save, pool, 0)
        : depth(save, pool, 0) + depth(save, pool, 1) + gmRoster(save.rounds.at(-1)?.gm)))
      + draftHistory(save, pool) + "</div>";
  }
  const { number, team, limits, ai, solo, first } = round;
  const selected = [...state.selected];
  const limit = limits.min === limits.max ? "須選 " + limits.min + " 人" : "可選 " + limits.min + "–" + limits.max + " 人";
  const playerOptions = selectedIndex => round.available.map((p, i) =>
    intOption(p.id, html(p.name), i === selectedIndex)).join("");
  const tools = '<details class="subpanel" id="draft-tools"><summary>選秀工具與紀錄</summary><div class="stack">'
    + '<form id="text-pick"><label>以姓名選人<input name="picktext" autocomplete="off"></label>'
    + '<button type="submit" class="btn btn-small">找球員</button></form><div id="name-matches" aria-live="polite"></div>'
    + '<form id="draft-detail"><label>球員數據<select name="player">' + playerOptions(0) + '</select></label>'
    + '<button type="submit" class="btn btn-small">看數據</button></form>'
    + '<form id="compare-form"><div class="form-grid">'
    + [0, 1].map(index => '<label>比較球員 ' + (index + 1) + '<select name="comparison">'
      + playerOptions(index) + '</select></label>').join("")
    + '</div><button type="submit" class="btn btn-small">查看對照</button></form>'
    + draftHistory(save, pool) + '</div></details>';
  const filters = [["", "全部"], ["P", "P"], ["C", "C"], ["1B", "1B"], ["2B", "2B"], ["SS", "SS"], ["3B", "3B"], ["OF", "OF"], ["DH", "DH"], ["TWP", "二刀流"]];
  return '<div class="draft-simple stack"><section class="draft-progress" aria-label="選秀進度"><strong>第 <b>' + number
    + '</b> / 30 輪</strong><div><progress max="30" value="' + number + '" aria-label="選秀輪次"></progress>'
    + '<small>' + (number === 1 ? '首輪選秀中' : '已完成 ' + save.rounds.length + ' 輪') + '</small></div></section>'
    + '<div class="draft-banner"><img src="assets/teams/' + team.id + '.png" alt="" width="60" height="60">'
    + '<div><h1>' + html(team.nameZh) + '</h1><p>本輪' + limit + '</p></div><span class="roster-count">名單 <b>'
    + (save.rosters[0].length + selected.length) + '</b> / 40</span></div>'
    + (save.arena ? '<p class="meta">第 32 隊 ' + html(save.name) + ' 選秀 · 第 31 隊 ' + html(save.arena.rival.name) + '</p>' : "")
    + (solo ? '' : first === 0 ? '<p class="draft-turn">本輪你先選 · 確認後由電腦接著選</p>'
      : panel("本輪電腦先選", pickedNames(ai.map(pick => pick.id), pool, ai), "draft-ai-top"))
    + '<section class="draft-candidate-panel"><label class="draft-search-label"><span class="visually-hidden">姓名搜尋</span>'
    + '<input id="draft-search" type="search" placeholder="搜尋球員姓名…" value="' + html(state.search) + '" autocomplete="off"></label>'
    + '<div class="position-filters" role="group" aria-label="篩選候選守位">' + filters.map(([key, label]) => button(label, "draft-filter", {
      data: 'data-position="' + key + '" aria-pressed="' + (state.position === key) + '"', cls: "position-filter",
    })).join("") + '</div><div class="panel-head"><h2>候選球員名單</h2><p>MLB 名單 ' + html(pool.rosterDate)
      + ' · ' + round.candidates.length + ' 人</p></div><div id="draft-candidates">' + availableList(round, state) + '</div></section>'
    + tools + '<section class="draft-confirm" aria-label="本輪選擇"><div class="draft-confirm-status" aria-live="polite">'
    + (selected.length ? '<strong>' + names(pool, selected) + '</strong>' : '<strong>選擇你的下一位球員</strong>')
    + '<small>' + limit + ' · 已選 ' + selected.length + '</small></div><div class="buttons">'
    + button('我的守位 (' + (save.rosters[0].length + selected.length) + ')', "draft-depth", { cls: "btn-depth", data: 'aria-haspopup="dialog"' })
    + button('確認選秀 (' + selected.length + '/' + limits.max + ')', "confirm-picks", { cls: "btn-primary", data: "data-round=" + number,
      disabled: selected.length < limits.min }) + '</div></section></div>';
}

function selectPlayers(ids, selected, pool, attr, label, id = "") {
  return '<select ' + (id ? 'id="' + id + '" ' : "") + attr + ' aria-label="' + label + '">'
    + intOption("", "依守位自動調度", selected == null)
    + [...ids].sort((a, b) => pool.players[a].name.localeCompare(pool.players[b].name))
      .map(id => intOption(id, labelFor(pool, id) + " · " + html(pool.players[id].position), id === selected)).join("") + "</select>";
}

export function lineupView(save, pool, schedule, section) {
  const config = save.configs[0], ids = save.rosters[0];
  const editable = save.phase === "lineup";
  const claims = { ...save.callups };
  const opening = { ...schedule[0], callUp: callupSelector(pool, callupBoard(pool, save.rosters), claims, [0, 1]) };
  const preview = fieldTeam(ids.concat(teamCallups(claims, 0)), config, pool, {}, opening, 0);
  const active = [];
  for (const [title, condition] of [
    ["先發與打線", row => row.status === "starter"],
    ["牛棚", row => row.status === "bench" && pool.players[row.id].roles.includes("pitching") && !config.rotation.includes(row.id)],
    ["待命輪值", row => row.status === "bench" && config.rotation.includes(row.id)],
    ["板凳", row => row.status === "bench" && !pool.players[row.id].roles.includes("pitching") && !config.rotation.includes(row.id)],
    ["備用", row => row.status === "reserve"],
  ]) {
    const people = preview.appearances.filter(condition).map(row => row.id);
    active.push([title, people.length, names(pool, people) || "—"]);
  }
  const lineup = config.lineup.map((row, index) => {
    const assign = positionWarnings([row], pool)[0];
    return '<div class="lineup-row"><label for="lineup-' + index + '">' + (index + 1) + " 棒<br>" + html(row.position) + '</label>'
      + (editable ? selectPlayers(ids.filter(id => canField(pool.players[id], row.position)), row.id, pool, "data-lineup-slot=" + index, "第 " + (index + 1) + " 棒 " + positionName(row.position), "lineup-" + index)
        : "<strong>" + labelFor(pool, row.id) + "</strong>") + (editable ? '<div class="lineup-moves">'
        + button("上移", "order-bat", { cls: "btn-small", disabled: index === 0, data: "data-index=" + index + " data-step=-1" })
        + button("下移", "order-bat", { cls: "btn-small", disabled: index === 8, data: "data-index=" + index + " data-step=1" })
        + "</div>" : "") + (assign ? '<p class="meta row-note">' + html(assign.source) + "</p>" : "") + "</div>";
  }).join("");
  const natural = ids.filter(id => pool.players[id].roles.includes("pitching"));
  const pitcherChoices = natural.filter(id => canStart(pool.players[id]));
  const rotations = config.rotation.map((id, index) => '<label>第 ' + (index + 1) + " 號先發"
    + (editable ? selectPlayers(pitcherChoices, id, pool, "data-rotation=" + index, "第 " + (index + 1) + " 號先發")
      : "<strong>" + labelFor(pool, id) + "</strong>") + "</label>").join("");
  const bench = editable ? '<details class="subpanel" data-bench><summary>手動調整替補順序</summary><ul class="list">'
    + config.bench.map((id, index) => '<li class="player-line"><span>' + (index + 1) + " · " + labelFor(pool, id) + '</span><div class="buttons">'
      + button("上移", "order-bench", { cls: "btn-small", disabled: index === 0, data: "data-index=" + index + " data-step=-1" })
      + button("下移", "order-bench", { cls: "btn-small", disabled: index === config.bench.length - 1,
        data: "data-index=" + index + " data-step=1" }) + "</div></li>").join("") + "</ul></details>" : "";
  return '<section class="scoreboard"><h1>球隊與陣容</h1><p class="meta">安排 ' + sideName(save, 0)
    + ' 的九人打序、五人輪值與替補。每場會依健康、負荷與比分調度。</p></section>'
    + (editable ? '<div class="buttons season-controls">' + button("確認陣容，進入球季", "start-season", { cls: "btn-primary" })
      + button("微調 40 人名單", "edit-roster", { data: 'aria-haspopup="dialog"' })
      + button("球季與系列賽推演", "view", { data: 'data-view="forecast"' })
      + button("自動排陣", "auto-lineup") + "</div>" : "")
    + sectionTabs("duel", [
      ["batting", "先發打線", panel(editable ? "九人打序 · 手動調整" : "開季九人打序", lineup, "pick-panel")],
      ["pitching", "輪值牛棚", panel("輪值與牛棚", '<div class="form-grid">' + rotations + '<label>終結者'
        + (editable ? selectPlayers(natural.filter(id => !config.rotation.includes(id)), config.closer, pool, "data-closer", "終結者")
          : "<strong>" + labelFor(pool, config.closer) + "</strong>") + '</label></div>' + bench)],
      ["active", "出賽名單", panel("開季預計出賽名單", '<p class="help">預計 ' + preview.appearances.filter(row => row.status === "starter" || row.status === "bench").length
        + " 人 · " + preview.limit + " 人上限。9 月使用 28 人名單。</p>" + table(["安排", "人數", "預計球員"], active, "預計開季出賽名單"))],
      ["depth", "40 人深度", panel("完整 40 人名單", button("查看 40 人名單", "arena-card", { data: 'aria-haspopup="dialog"' })
        + [0, 1].map(side => depth(save, pool, side)).join(""))],
    ], section);
}
