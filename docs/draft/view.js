import { isLegacyReserve } from "./callups.js";
import { escape } from "../mlb.js";
import { POSITION_NAMES } from "./model.js";
import { MINOR_LEVELS } from "./minor-talent.js";

export { escape as html };
export const sideName = (save, side) => escape(side === 0 ? save.name : save.aiName);
export const positionName = key => escape(POSITION_NAMES[key] ?? key);
export const pct = (value, digits = 1) => value == null ? "—" : (value * 100).toFixed(digits) + "%";
export const decimal = (value, digits = 3) => value == null ? "—" : value.toFixed(digits).replace(/^0[.]/, ".");
export const labelFor = (pool, id) => escape(isLegacyReserve(id) ? "舊版模擬替補" : pool.players[id]?.name ?? "—");
export const positionDisplay = player => escape(player.positionZh || POSITION_NAMES[player.position] || player.position);
export const names = (pool, ids) => ids.map(id => labelFor(pool, id)).join("、");
export const shortDate = date => Number(date.slice(5, 7)) + "/" + Number(date.slice(8, 10));
export const statYear = profile => profile.year ? profile.year + " 年" : "聯盟平均估計";
export const scoreLine = (before, after) => before.join("–") + " → " + after.join("–");
export const halfName = (state, home) => state.inning + " 局" + (state.side === home ? "下" : "上");
export const button = (label, action, options = {}) => {
  const { cls = "", data = "", disabled = false } = options;
  return '<button type="button" class="btn ' + cls + '" data-action="' + action + '" ' + data
    + (disabled ? " disabled" : "") + ">" + label + "</button>";
};

export function draftStatsButton(player) {
  if (!player || isLegacyReserve(player.id)) return "—";
  return button("查看數據", "draft-stats", { cls: "btn-small draft-stats-button",
    data: 'data-player="' + player.id + '" aria-haspopup="dialog" aria-label="查看 ' + escape(player.name) + ' 的逐年數據"' });
}

export function tableRows(rows) {
  return rows.map(row => "<tr>" + row.map(cell => "<td>" + cell + "</td>").join("") + "</tr>").join("");
}

export function table(headers, rows, label, classes = "",
  renderHeader = header => '<th scope="col">' + escape(header) + '</th>') {
  return '<div class="table-wrap' + (classes ? ' ' + classes : '') + '" tabindex="0" role="region" aria-label="'
    + escape(label) + '"><table><thead><tr>'
    + headers.map(renderHeader).join("")
    + "</tr></thead><tbody>" + tableRows(rows)
    + "</tbody></table></div>";
}

export function activeTabs(save, current) {
  const labels = { draft: "選秀", lineup: "陣容", forecast: "球季推演", season: save.arena ? "32 隊擂台" : save.expansion ? "31 隊聯賽" : "逐球球季",
    analysis: "球季分析", players: "球員數據" };
  const tabs = save.phase === "draft" ? ["draft"] : save.phase === "lineup" ? ["draft", "lineup", "forecast"]
    : save.expansion ? ["season", "lineup", "forecast", "draft"] : Object.keys(labels);
  const available = tabs.filter(view => view !== "draft" || save.phase === "draft" || save.rounds.length);
  return '<nav aria-label="遊戲進度"><ul class="views">' + available.map(view => '<li><button type="button" data-action="view" data-view="' + view + '"'
    + (view === current ? ' aria-current="page"' : "") + ">" + labels[view] + "</button></li>").join("") + "</ul></nav>";
}

export function panel(title, content, classes = "") {
  return '<section class="panel ' + classes + '"><div class="panel-head"><h2>' + title + "</h2></div>" + content + "</section>";
}

export function sectionTabs(key, entries, selected = entries[0][0]) {
  const active = entries.some(([id]) => id === selected) ? selected : entries[0][0];
  return '<div class="screen-sections" data-screen-group="' + key + '"><div class="segmented screen-tabs" style="--tab-count:'
    + entries.length + '" role="tablist" aria-label="查看頁面內容">' + entries.map(([id, label]) =>
      '<button type="button" role="tab" id="' + key + '-tab-' + id + '" data-action="screen-tab" data-section="' + id
      + '" aria-controls="' + key + '-panel-' + id + '" aria-selected="' + (id === active) + '" tabindex="'
      + (id === active ? 0 : -1) + '">' + label + '</button>').join("") + '</div>'
    + entries.map(([id, , content]) => '<section class="stack screen-tabpanel" role="tabpanel" id="' + key + '-panel-' + id
      + '" aria-labelledby="' + key + '-tab-' + id + '"' + (id === active ? "" : " hidden") + '>' + content + '</section>').join("") + '</div>';
}

const indicators = [
  ["k", "三振率"], ["bb", "一般保送率"], ["hbp", "觸身率"], ["hr", "公平擊球成為全壘打"],
  ["hit", "非全壘打公平擊球成為安打"],
];

const showNumber = (value, digits = 0) => Number.isFinite(value) ? value.toFixed(digits) : "—";
function projectedRole(report, pitch) {
  const role = pitch ? "投球" : "打擊";
  const visible = pitch ? showNumber(report.projection, 2) + " FIP" : showNumber(report.projection, 1) + " wRC+";
  const sample = report.seasons.reduce((sum, row) => sum + row.sample, 0);
  const minor = row => (row.minor ?? []).map(part => MINOR_LEVELS[part.level] + " " + part.sample).join("／") || "—";
  const actualWeight = row => row.usedWeight == null ? "—" : pct(row.usedWeight, 1);
  const rows = report.seasons.map(row => [row.year, pct(row.weight, 0), actualWeight(row), row.sample, minor(row),
    showNumber(row.raw, pitch ? 2 : 0), showNumber(row.projected ?? row.regressed, pitch ? 2 : 1)]);
  return '<section class="stack"><h3>' + role + '預測</h3><p class="stats-inline"><span>預測表現 <b>' + visible + '</b></span></p>'
    + '<p class="meta">三季 MLB 共 ' + sample + " " + report.unit + " · 合併層級後等效樣本 " + report.sample.toFixed(1) + " " + report.unit + '</p>'
    + (report.sample === 0 ? '<p class="meta">零樣本時以聯盟平均估計。</p>' : "")
    + '<p class="meta">最新季 50%、前一季 30%、再前一季 20%。沒有觀測的球季分攤給有資料的球季。小樣本降低實際比重，小聯盟成績按層級換算。</p>'
    + '<p class="stats-inline"><span>' + (pitch ? "對右打 RA9 " : "對右投 wRC+ ") + showNumber(report.right, pitch ? 2 : 0)
    + '</span><span>' + (pitch ? "對左打 RA9 " : "對左投 wRC+ ") + showNumber(report.left, pitch ? 2 : 0)
    + '</span></p>' + table(["球季", "原始權重", "實際比重", "MLB " + report.unit, "MiLB " + report.unit,
      pitch ? "MLB FIP" : "MLB wRC+", "換算後"], rows, "三季" + role + "樣本")
    + '</section>';
}

function projectedAbility(player) {
  const rating = player.draftRating;
  return '<div class="stack">' + (rating.prospect ? '<p class="meta">MLB Pipeline 百大新秀第 ' + rating.prospect + ' 名</p>' : '')
    + (player.roles.includes("hitting") ? projectedRole(rating.hitter, false) : "")
    + (player.roles.includes("pitching") ? projectedRole(rating.pitcher, true) : "")
    + '<p class="meta">耐久度 Tier ' + rating.risk + ' · 近三季 MLB 傷兵紀錄 '
    + rating.recentInjuryDays.map(row => row.year + " 年 " + row.days + " 天").join("／") + '</p></div>';
}
export function abilityTable(player, role) {
  const profile = player[role];
  const labels = role === "hitting" ? ["估計上壘率", "估計長打率"] : ["三振率減保送率", "被全壘打率"];
  const metrics = profile.metrics.map((metric, index) => role === "hitting" ? decimal(metric) : pct(index ? -metric : metric));
  const title = role === "hitting" ? "打擊能力" : "投球能力";
  const lines = indicators.map(([key, label]) => {
    const detail = profile.details[key];
    return [label, detail.d ? String(detail.n) + " / " + detail.d : "聯盟先驗", pct(detail.reference), pct(detail.rate)];
  });
  const sample = role === "hitting" ? "打席" : "面對打者";
  return '<section class="stack"><h3>' + title + " · " + statYear(profile) + "</h3><p class=\"meta\">"
    + profile.sample + " " + sample + (profile.sample && profile.sample < 100 ? " · 小樣本估計" : "") + "</p>"
    + '<p class="stats-inline">' + labels.map((label, i) => "<span>" + label + " <b>" + metrics[i] + "</b></span>").join("") + "</p>"
    + (profile.stat ? '<p class="stats-inline">' + (profile.source ?? "MLB") + ' 原始數據 · ' + (role === "hitting"
      ? "OPS " + escape(profile.stat.ops ?? "—") + "／全壘打 " + escape(profile.stat.homeRuns ?? "—")
      : inningsText(profile.stat.outs) + " 局／三振 " + escape(profile.stat.strikeOuts ?? "—") + "／保送 " + escape(profile.stat.baseOnBalls ?? "—")) + "</p>" : "")
    + table(["事件", "次數／樣本", "參考率", "估計率"], lines, title)
    + (Object.keys(profile.splits).length ? '<details class="subpanel"><summary>左右對戰樣本</summary>'
      + table(["對手", "指標", "次數／樣本", "估計率"], Object.entries(profile.splits).flatMap(([side, split]) =>
        indicators.map(([key, label]) => {
          const data = split.details[key];
          return [side === "L" ? "左" : "右", label, data.d ? data.n + " / " + data.d : "整體估計", pct(data.rate)];
        })), "左右對戰樣本") + "</details>" : "")
    + "</section>";
}

function inningsText(outs) {
  return Number.isInteger(outs) ? Math.floor(outs / 3) + "." + outs % 3 : "—";
}

export function playerAbility(player) {
  const defense = Object.entries(player.defense).filter(([key]) => key !== "DH")
    .map(([key, state]) => [
      positionName(key), state.year ?? "—", state.games, state.chances, escape(state.source),
    ]);
  return '<div class="stack"><p class="meta">' + positionDisplay(player) + " · 打 " + escape(player.bats || "—")
    + "／投 " + escape(player.throws || "—") + " · 跑速 " + player.speed.toFixed(1) + " ft/s"
    + (player.speedObserved ? "（Statcast）" : "（估計）") + "</p>"
    + (player.draftRating ? projectedAbility(player) + '<details class="subpanel"><summary>逐球模型與原始數據</summary>' : "")
    + player.roles.map(role => abilityTable(player, role)).join("") + (player.draftRating ? "</details>" : "")
    + '<details class="subpanel"><summary>球員 × 守位估計</summary>'
    + table(["守位", "球季", "場數", "守備機會", "來源"], defense, "守位估計") + "</details>"
    + '<a href="player.html?id=' + player.id + '" target="_blank" rel="noopener">回圖鑑查看 MLB 原始成績</a></div>';
}

export function comparison(left, right) {
  if (left.draftRating && right.draftRating) {
    const items = [["預測 wRC+", "hitter", "projection", 0], ["打擊加權 PA", "hitter", "sample", 1],
      ["預測 FIP", "pitcher", "projection", 2], ["投球加權 BF", "pitcher", "sample", 1]];
    const display = (player, kind, key, digits) => player.roles.includes(kind === "hitter" ? "hitting" : "pitching")
      ? showNumber(player.draftRating[kind][key], digits) : "—";
    return table(["數據", left.name, right.name], items.map(([label, kind, key, digits]) =>
      [label, display(left, kind, key, digits), display(right, kind, key, digits)]), "球員三季推估比較");
  }
  const labels = ["估計上壘率", "估計長打率", "打擊三振率", "打擊一般保送率", "樣本打席",
    "投球三振率", "投球一般保送率", "投球被全壘打率", "樣本面對打者"];
  const cell = player => [
    decimal(player.hitting.metrics[0]), decimal(player.hitting.metrics[1]), pct(player.hitting.rates.k),
    pct(player.hitting.rates.bb), player.hitting.sample + " · " + statYear(player.hitting), pct(player.pitching.rates.k),
    pct(player.pitching.rates.bb), pct(player.pitching.rates.hr), player.pitching.sample + " · " + statYear(player.pitching),
  ];
  const a = cell(left), b = cell(right);
  return table(["數據", left.name, right.name], labels.map((label, index) => [label, a[index], b[index]]), "球員能力比較")
    + '<p class="help">零樣本的數值採聯盟平均。全壘打率以公平擊球作分母。</p>';
}
