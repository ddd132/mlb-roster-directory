import { arenaStandings, exportRosterCard, isDraftedRoster } from "./arena.js";
import { ARENA_RIVAL, EXPANSION_TEAM } from "./league-schedule.js";
import { gameId } from "./league-progress.js";
import { button, decimal, html, labelFor, panel, pct, shortDate, table } from "./view.js";

export function arenaHome(cards, saves, results, ready) {
  const complete = saves.filter(isDraftedRoster);
  const savedIds = new Set(complete.map(save => save.cardId ?? save.id));
  const archived = cards.filter(card => !savedIds.has(card.id));
  const option = (roster, source, status = "") => '<option value="' + source + ':' + html(roster.id)
    + '" data-roster="' + html(roster.cardId ?? roster.id) + '">'
    + html(roster.name) + ' · ' + roster.year + status + ' · #' + html(roster.id.slice(0, 6)) + '</option>';
  const choices = (complete.length ? '<optgroup label="現有存檔">'
    + complete.map(save => option(save, "save", save.replayOf ? ' · 重跑' : '')).join("") + '</optgroup>' : '')
    + (archived.length ? '<optgroup label="陣容庫">' + archived.map(card => option(card, "card")).join("") + '</optgroup>' : '');
  const empty = saves.length ? '在「繼續遊戲」接著選秀，選滿 40 人後即可在這裡匯入。'
    : '請用原本玩遊戲的瀏覽器開啟此頁，即可讀取該瀏覽器的存檔。';
  const canUseTwo = savedIds.size + archived.length >= 2;
  const start = '<form id="new-arena" class="stack" data-ready="' + ready + '">'
    + '<fieldset class="arena-modes"><legend>對戰方式</legend><div class="arena-mode-options">'
    + '<label><input type="radio" name="arenaMode" value="draft" checked>舊隊迎戰新選秀隊</label>'
    + '<label><input type="radio" name="arenaMode" value="saved"' + (canUseTwo ? '' : ' disabled')
    + '>兩支已選隊伍對戰' + (canUseTwo ? '' : '（需兩份陣容）') + '</label></div></fieldset>'
    + '<label>從現有存檔匯入第 31 隊<select id="arena-rival" name="rival" required'
    + (choices ? '' : ' disabled') + '><option value="">' + (choices ? '選擇已選滿 40 人的隊伍' : '目前沒有可匯入的 40 人陣容')
    + '</option>' + choices + '</select></label>'
    + (choices ? '' : '<p class="help">' + empty + '</p>')
    + '<label>第 32 隊名稱<input name="name" value="我的挑戰者" maxlength="24" required autocomplete="off"></label>'
    + '<label hidden>選擇第 32 隊（你的操作隊伍）<select id="arena-challenger" name="challenger" disabled required>'
    + '<option value="">選擇另一支已選滿 40 人的隊伍</option>' + choices + '</select></label>'
    + '<div class="buttons"><button type="submit" class="btn btn-primary" disabled>開始第 32 隊選秀</button></div></form>';
  const archive = cards.length ? '<details class="subpanel"><summary>陣容庫 · ' + cards.length + ' 隊</summary><ul class="list">'
    + cards.map(card => '<li class="record-line"><span><strong>' + html(card.name) + '</strong> · ' + card.year + ' · 40 人</span>'
      + button("查看陣容", "arena-card", { cls: "btn-small", data: 'data-id="' + html(card.id) + '"' }) + '</li>').join("") + '</ul></details>' : "";
  const ladder = arenaStandings(results);
  const board = '<details class="subpanel"><summary>擂台積分榜</summary>' + (ladder.length
    ? table(["陣容", "Elo", "交手勝率", "球季", "冠軍", "每場得分", "每場失分"], ladder.map(row => [
      html(row.name), Math.round(row.rating), pct(row.wins / Math.max(1, row.wins + row.losses)), row.seasons,
      row.titles, decimal(row.r / (162 * row.seasons), 2), decimal(row.ra / (162 * row.seasons), 2),
    ]), "32 隊擂台積分榜")
    : '<p class="meta">完成第一個擂台球季後會產生積分。</p>')
    + '<p class="meta">起始 1500。例行賽交手 K＝8、整季比較 K＝24、季後賽交手 K＝32，冠軍加 20。</p></details>';
  const importCard = '<details class="subpanel"><summary>從其他裝置匯入陣容卡</summary><form id="import-arena-card" class="stack">'
    + '<label>貼上陣容卡<textarea name="card" rows="4" required spellcheck="false"></textarea></label>'
    + '<button type="submit" class="btn btn-small"' + (ready ? "" : ' disabled') + '>匯入到陣容庫</button></form></details>';
  return panel("32 隊擂台", '<p class="meta">平行宇宙 · 162 場例行賽 · 自建隊交手 12 場</p>' + start + archive + importCard + board, "pick-panel");
}

export function arenaCardView(card, pool) {
  const opening = new Set(card.opening ?? []);
  const groups = card.opening ? [["開季登錄", card.opening], ["深度名單", card.ids.filter(id => !opening.has(id))]]
    : [["40 人名單", card.ids]];
  return groups.map(([title, ids]) => '<h3 class="section-heading">' + title + '</h3>'
    + table(["球員", "主要守位"], ids.map(id => [
      labelFor(pool, id), html(pool.players[id]?.positionZh ?? pool.players[id]?.position ?? "—"),
    ]), title)).join("")
    + '<details class="subpanel"><summary>複製陣容卡</summary><label>陣容卡<textarea rows="4" readonly>'
    + html(exportRosterCard(card)) + '</textarea></label></details>';
}

export function arenaSummary(save, plan, ranked) {
  const meetings = save.played.filter(row => row.opponent === ARENA_RIVAL);
  const mainWins = meetings.filter(row => row.winner === 0).length;
  const pair = [ARENA_RIVAL, EXPANSION_TEAM].map(id => {
    const record = ranked.find(row => row.id === id);
    const status = save.league.post?.champion === id ? "冠軍"
      : save.league.post && save.league.post.groups.some(group => group.includes(id)) ? "晉級季後賽" : "—";
    return [html(plan.teams[id].shortNameZh), record.w + "–" + record.l, ranked.indexOf(record) + 1, record.r, record.ra,
      id === EXPANSION_TEAM ? mainWins : meetings.length - mainWins, status];
  });
  const calendar = plan.playerSchedule.filter(row => row.opponent === ARENA_RIVAL).map(row => {
    const result = save.played[row.number - 1];
    return [gameId(row), shortDate(row.date), row.home === 0 ? "第 32 隊" : "第 31 隊",
      result ? result.score.join("–") : "未開打",
      result ? button("開啟交手戰報", "report", { cls: "btn-small", data: "data-game=" + result.number }) : "—"];
  });
  return panel("擂台對戰 · " + meetings.length + " / 12 場", table(
    ["隊伍", "例行賽", "聯盟名次", "得分", "失分", "交手勝場", "季後賽"], pair, "擂台兩隊成績")
    + '<details class="subpanel"><summary>宿敵賽程與交手戰報</summary>'
    + table(["場次", "日期", "主隊", "比分（T32–T31）", "戰報"], calendar, "宿敵交手賽程") + '</details>');
}

function rivalSeries(save, week) {
  const regular = save.league.rival.played.filter(row => week.games.some(game => game.date === row.date && !game.postseason));
  return [...new Set(regular.map(row => row.series))].map(id => regular.filter(row => row.series === id));
}

export function arenaRivalBrief(save, plan, week) {
  const series = rivalSeries(save, week);
  if (!series.length) return "";
  return panel("宿敵快報 · 第 31 隊", table(["對手", "系列賽結果", "傷病"], series.map(rows => {
    const wins = rows.filter(row => row.winner === 0).length;
    const injuries = rows.flatMap(row => row.injuries).map(injury => labelFor(plan.pool, injury.id) + " · " + injury.days + " 天");
    return [html(plan.teams[rows[0].opponent].shortNameZh), wins + "–" + (rows.length - wins), injuries.join("、") || "—"];
  }), "第 31 隊系列賽快報"));
}

export function arenaRivalReports(save, plan, week) {
  const rival = save.league.rival;
  const record = rows => rows.map(row => [
    gameId(row), shortDate(row.date), html(plan.teams[row.opponent].shortNameZh),
    (row.winner === 0 ? "勝 " : "敗 ") + row.score.join("–"),
    row.injuries.map(injury => labelFor(plan.pool, injury.id) + " · " + injury.days + " 天").join("、") || "—",
    button("開啟戰報", "report", { cls: "btn-small", data: 'data-game="' + row.reportKey + '"' }),
  ]);
  const columns = ["場次", "日期", "對手", "結果", "傷病", "戰報"];
  const grouped = rivalSeries(save, week).map(rows => {
    const wins = rows.filter(row => row.winner === 0).length;
    return '<h3 class="section-heading">對 ' + html(plan.teams[rows[0].opponent].shortNameZh) + " · " + wins + "–"
      + (rows.length - wins) + '</h3>' + table(columns, record(rows), "第 31 隊系列賽");
  }).join("");
  return panel("第 31 隊戰報 · " + html(plan.teams[ARENA_RIVAL].name), (grouped || '<p class="meta">這個週次的例行賽戰報會在模擬後出現。</p>')
    + (rival.postGames.length ? '<details class="subpanel"><summary>第 31 隊季後賽戰報</summary>'
      + table(columns, record(rival.postGames), "第 31 隊季後賽") + '</details>' : ""));
}
