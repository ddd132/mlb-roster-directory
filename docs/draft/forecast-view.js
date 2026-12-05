import { innings } from "./box-score.js";
import { FORECAST_TRIALS } from "./forecast.js";
import { BASELINE } from "./forecast-talent.js";
import { button, html, labelFor, panel, pct, sideName, table } from "./view.js";

const short = (x, digits = 1) => x == null ? "—" : Number(x).toFixed(digits);
const signed = x => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(1);
const choose = (value, name, selected) => '<option value="' + value + '"' + (selected ? " selected" : "") + ">" + name + "</option>";
const sidePicker = (id, save, value) => '<label>球隊<select id="' + id + '">'
  + [0, 1].map(i => choose(i, sideName(save, i), value === i)).join("") + "</select></label>";
const playerName = (pool, id) => id < 0 ? "聯盟替補水準" : labelFor(pool, id);
const badge = (number, title) => '<div><span>' + title + '</span><strong>' + number + "</strong></div>";
const teamHead = (save, index) => '<span class="' + (index === 0 ? "color-player" : "color-ai") + '">' + sideName(save, index) + "</span>";

function titleBar(save, result, running) {
  const text = !result ? "用 40 人名單推演整季消耗和直接交手。" : result.count.toLocaleString("zh-TW")
    + " 次例行賽與系列賽 · 名單 " + html(result.rosterDate) + " · 種子 " + html(result.seed);
  return '<section class="scoreboard forecast-header"><h1>球季與系列賽推演</h1><p class="meta">' + text + "</p></section>"
    + '<div class="buttons season-controls">' + button(running ? "正在推演…" : result ? "以相同設定重跑" : "開始 1,000 次推演",
      "run-forecast", { cls: "btn-primary", disabled: running })
      + button(save.phase === "lineup" ? "回到陣容" : "回到逐球球季", "view",
      { data: 'data-view="' + (save.phase === "lineup" ? "lineup" : "season") + '"' }) + "</div>"
    + (running ? '<section class="panel forecast-progress"><p id="forecast-progress-text" role="status">準備球員資料…</p>'
      + '<progress id="forecast-progress" max="' + FORECAST_TRIALS + '" value="0" aria-label="推演進度"></progress></section>' : "");
}

function selectedPanels(section) {
  const views = [["regular", "162 場例行賽"], ["series", "七戰四勝"], ["usage", "出賽與遞補"]];
  return '<nav aria-label="推演結果"><ul class="views">' + views.map(([key, label]) =>
    '<li><button type="button" data-action="forecast-section" data-tab="' + key + '"'
      + (section === key ? ' aria-current="page"' : "") + ">" + label + "</button></li>").join("") + "</ul></nav>";
}

function regularView(save, result) {
  const cards = result.regular.map((team, i) => '<section class="panel forecast-card ' + (i ? "ai-panel" : "pick-panel")
    + '"><h2>' + teamHead(save, i) + '</h2><div class="forecast-median"><strong>' + short(team.median, Number.isInteger(team.median) ? 0 : 1)
    + '</strong><span>勝 · 中位數</span></div><p class="meta">' + short(team.low) + "–" + short(team.high) + " 勝（第 10–90 百分位）</p>"
    + '<div class="forecast-scale" role="img" aria-label="' + short(team.low) + " 到 " + short(team.high) + ' 勝"><span style="--start:'
    + team.low / 162 * 100 + "%;--range:" + (team.high - team.low) / 162 * 100 + '%"></span><i style="--middle:'
    + team.median / 162 * 100 + '%"></i></div><div class="forecast-ticks"><span>0 勝</span><span>81 勝</span><span>162 勝</span></div>'
    + '<div class="forecast-metrics">' + badge(short(team.rs, 0), "預期得分") + badge(short(team.ra, 0), "預期失分")
    + badge(pct(team.title), "達分區榜首門檻") + badge(pct(team.playoff), "達季後賽門檻") + "</div></section>");
  const rows = [
    ["聯盟得分基準", "base"], ["打擊相對聯盟（wRAA）", "wraa"], ["跑壘（BsR）", "bs"], ["打序增減", "order"],
    ["預期得分", "rs"], ["投手換算總失分", "arm"], ["守備減失分", "def"], ["捕手偷好球", "framing"],
    ["捕手擋球", "blocking"], ["捕手阻殺", "throwing"], ["預期失分", "ra"],
    ["Pythagenpat 預期勝場", "pythWins"], ["高張力勝場修正", "leverage"],
    ["先發局數", "startingOuts", 3], ["牛棚局數", "bullpenOuts", 3],
    ["牛棚過勞登板局數", "penTaxOuts", 3], ["平均遞補球員數", "calls"],
  ];
  return '<p class="help forecast-caption">兩隊各自面對中立聯盟平均對手。季後賽機率以 '
    + result.benchmarkYears[0] + "–" + result.benchmarkYears.at(-1)
    + " 年分區第一及第三外卡的勝場做抽樣門檻。</p><div class=\"cols cols-equal forecast-cards\">" + cards.join("") + "</div>"
    + '<div class="section-heading">' + panel("得失分與勝場拆解", table(["項目", save.name, save.aiName],
      rows.map(([label, field, denominator]) => [label, ...result.regular.map(team =>
        field === "leverage" ? signed(team[field]) : short(team[field] / (denominator ?? 1)))]), "得失分與勝場拆解"))
    + "</div>";
}

function seriesView(save, pool, result) {
  const { series } = result;
  const top = series.outcome[0];
  const lists = series.sample.games.map(game => [
    "第 " + game.game + " 場", game.day + 1, sideName(save, game.home),
    ...game.starters.map(id => playerName(pool, id)),
    pct(game.neutral[0].p), pct(game.neutral[1].p), pct(game.probability), sideName(save, game.winner), game.series.join("–"),
  ]);
  return '<div class="cols cols-equal forecast-cards">' + [0, 1].map(i => panel(teamHead(save, i),
    '<div class="forecast-median"><strong>' + pct(series.wins[i] / result.count)
    + '</strong><span>系列賽勝率</span></div><p class="meta">' + series.wins[i] + " / " + result.count + " 次奪冠</p>",
    i ? "ai-panel" : "pick-panel")).join("") + "</div><div class=\"stack section-heading\">"
    + panel("系列賽比數分布", "<p>最常見結果為 " + sideName(save, top.score[0] === 4 ? 0 : 1) + " 以 4 比 "
      + Math.min(...top.score) + " 獲勝，占 " + pct(top.probability) + "。</p>"
      + table(["系列比分", "勝方", "次數", "機率"], series.outcome.map(row => [
        row.score.join("–"), sideName(save, row.score[0] === 4 ? 0 : 1), row.count, pct(row.probability),
      ]), "系列賽比數分布"))
    + panel("以一組實際抽樣追蹤 2–3–2", '<p class="help">樣本 ' + series.trial + " · 各隊原始 p 是對聯盟平均的日勝率，"
      + "直接對戰再套 Log5 與固定主場優勢。例行賽較佳戰績取得主場序。</p>"
      + table(["比賽", "第幾天", "主隊", save.name + "先發", save.aiName + "先發", "pA", "pB", save.name + "交手勝率", "勝方", "系列比數"], lists, "逐場先發及對戰勝率")
      + series.sample.games.map(game => '<details class="subpanel"><summary>第 ' + game.game + " 場左右對位與牛棚</summary>"
        + table(["球隊", "投手", "角色", "實際局數", "本場 FIP", "疲勞加成"], game.arms.flatMap((arms, side) => arms.map(arm => [
          sideName(save, side), playerName(pool, arm.id), arm.start ? "先發" : "牛棚", innings(arm.outs), short(arm.fip, 2),
          arm.penalty ? "+" + short(arm.penalty, 2) : "—",
        ])), "當場用掉的投球局數")
        + table(["球隊", "打序", "球員", "守位", "先發對位"], game.lineups.flatMap((line, i) => line.map((player, n) => [
          sideName(save, i), n + 1, playerName(pool, player.id), html(player.position), game.hands[i] === 0 ? "右投" : "左投",
        ])), "當場左右投打序") + "</details>").join(""))
    + "</div>";
}

function workloadView(save, pool, result, side, gameNumber) {
  const opening = result.rosters[side];
  const season = result.sample.season[side];
  const rows = season.workloads.toSorted((a, b) => (b.pa[0] + b.pa[1]) - (a.pa[0] + a.pa[1]) || b.ip - a.ip);
  const game = season.ledger[gameNumber - 1];
  const stints = season.stints;
  const roster = (ids) => ids.map(id => playerName(pool, id)).join("、") || "—";
  const rosterRows = [
    ["先發輪值", roster(opening.starter)], ["牛棚", roster(opening.bullpen)], ["野手", roster(opening.batters)], ["深度池", roster(opening.depth)],
  ];
  const dates = day => new Date(Date.UTC(save.year, 2, 26) + day * 86400000).toISOString().slice(5, 10);
  const total = season.pa.reduce((x, y) => x + y);
  return '<div class="stack">' + panel("開季 26 人與第 27–40 人", sidePicker("forecast-side", save, side)
    + '<p class="help">同一球員只占一個登錄名額。名單用盡時才補入聯盟替補水準。</p>'
    + table(["角色", "球員"], rosterRows, "開季名單及深度池")
    + (opening.missing.some(Boolean) ? '<p class="status-note">開季缺 ' + opening.missing[0] + " 位野手、"
      + opening.missing[1] + " 位投手。缺額使用聯盟替補水準。</p>" : ""))
    + panel("樣本球季的 40 人消耗", '<p class="help">第 ' + result.sample.index + " 組 · " + season.wins + " 勝 " + (162 - season.wins)
      + " 敗 · " + total.toLocaleString("zh-TW") + " 打席（右投 " + season.pa[0] + "／左投 " + season.pa[1] + "）· "
      + innings(season.ip) + " 局。聯盟替補吃掉 " + season.replacementPA + " 打席、" + innings(season.replacementOuts) + ' 局。</p>'
      + table(["球員", "來源", "對右 PA", "對左 PA", "先發", "後援", "投球局數", "年輕投手上限",
        "蹲捕場", "蹲捕局", "IL 缺賽", "耐久度"], rows.map(row => [
        playerName(pool, row.id), row.opening ? "開季名單" : "深度池", ...row.pa, row.starts, row.relief, innings(row.ip),
        row.pitchingCap === null || !row.ranAs.includes("pitching") ? "—" : innings(row.pitchingCap),
        row.catcherGames, innings(row.catcherOuts), row.il, "Tier " + row.risk,
      ]), "80 人估計出賽名單（可切換球隊）"))
    + panel("傷兵日程", stints.length ? table(["球員", "傷兵類型", "離開名單", "預計恢復"],
      stints.toSorted((a, b) => a.from - b.from).map(row => [playerName(pool, row.id), row.il + " 天 IL", dates(row.from), dates(row.to)]), "傷兵分布")
      : '<p class="help">這個樣本球季無模擬傷兵事件。</p>')
    + panel("按場追蹤遞補與局數", '<label>場次<select id="forecast-game">'
      + season.ledger.map(row => choose(row.number, "第 " + row.number + " 場 · " + html(row.date), row.number === gameNumber)).join("")
      + '</select></label><p class="section-heading"><strong>比分 ' + game.score.join("–") + '</strong> · 對'
      + (game.hand ? "左" : "右") + "投 · 當日遞補 " + (game.moves.length ? roster(game.moves) : "—") + "</p>"
      + '<p class="meta">傷病缺陣 ' + roster(game.affected) + " · 替補池在 26 人中占 " + game.depth + " 人"
      + (game.load.penTax ? " · 觸發牛棚過勞" : "") + "</p>"
      + '<p class="meta">預期得失分 ' + short(game.rs, 2) + "–" + short(game.ra, 2)
      + " · 校準後抽樣均值 " + short(game.rsDraw, 2) + "–" + short(game.raDraw, 2) + "</p>"
      + table(["打序", "球員", "守位", "打席", "守位負擔（分／季）", "代打"], game.offense.evidence.map((row, i) => [
        i + 1, playerName(pool, row.id), html(row.position), row.pa, row.penalty, row.pinch ? playerName(pool, row.pinch) : "—",
      ]), "實際出賽打序") + table(["投手", "角色", "局數", "FIP", "疲勞增量", "從先發轉牛棚折減"],
      game.load.evidence.map(row => [playerName(pool, row.id), row.start ? "先發" : row.depth ? "深度池牛棚" : "牛棚",
        innings(row.outs), short(row.fip, 2), row.penalty ? "+" + short(row.penalty, 2) : "—",
        row.conversion ? "−" + short(row.conversion, 2) : "—"]), "逐場投球分配")) + "</div>";
}

function methods(result) {
  const years = result?.benchmarkYears ?? [2022, 2026];
  return '<details class="subpanel section-heading"><summary>模型、適用範圍與資料來源</summary><div class="stack">'
    + '<p>球場因子固定 ' + BASELINE.park + "。每隊 " + BASELINE.pa.toLocaleString("zh-TW") + " 打席、"
    + (BASELINE.outs / 3).toLocaleString("zh-TW") + " 局。先發對位用 72% 右投、28% 左投，代打依該打席實際對位分配。</p>"
    + '<p>近三季 50%、30%、20%。用 wRC+ 校正球場與聯盟環境，混入 Statcast 預期擊球表現。投球以 FIP 60%、SIERA／xFIP 40% 為骨架。'
    + '使用 Stuff+、Location+ 和 K–BB% 修正，並用速球速度、整體 Stuff+ 和實際變化球比例估計轉任牛棚收益。</p>'
    + '<p>預期得分由聯盟基準、wRAA、BsR 和打序組成。預期失分從投手中立失分扣掉守備與捕手貢獻。'
    + '守備用 Statcast 守備防止得分及近兩年守位樣本估計。缺乏樣本用先驗和跨守位扣分。</p>'
    + '<p>Pythagenpat 次方使用每場得失分總和的 0.287 次方。負二項分布使用形狀參數 5，調整得失分比以納入高張力勝場修正。'
    + "分區與季後賽依 " + years[0] + "–" + years.at(-1) + " 年歷史勝場門檻估計，達到門檻即計入。"
    + '系列賽用四人輪值、2–3–2 及 Log5，另納入 54% 中立強度時的主場勝率。</p>'
    + '<p>傷病機率、發揮波動及守位折損是遊戲參數。傷病風險參考 MLB 交易紀錄，年輕投手局數參考最近完整球季 MLB 與 MiLB。</p>'
    + '<p class="meta"><a href="https://www.fangraphs.com/leaders/major-league" target="_blank" rel="noopener">FanGraphs</a> · '
    + '<a href="https://baseballsavant.mlb.com/leaderboard/top" target="_blank" rel="noopener">Baseball Savant</a> · '
    + '<a href="https://www.mlb.com/standings" target="_blank" rel="noopener">MLB 戰績</a></p></div></details>';
}

export function forecastView(save, pool, state) {
  const { forecast, forecasting, forecastSection, forecastSide, forecastGame } = state;
  const top = titleBar(save, forecast, forecasting);
  if (!forecast) return top + panel("兩種賽制", '<p>例行賽比較深度，估算 162 場勝場與得失分。七戰四勝比較左右投打序、四人輪值和牛棚休息狀態。</p>')
    + methods(null);
  const body = forecastSection === "series" ? seriesView(save, pool, forecast)
    : forecastSection === "usage" ? workloadView(save, pool, forecast, forecastSide, forecastGame)
      : regularView(save, forecast);
  return top + selectedPanels(forecastSection) + body + methods(forecast);
}
