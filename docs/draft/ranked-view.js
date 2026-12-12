import { taipeiTime } from "../mlb.js";
import { RANKED_COUNTS, RANKED_GAMES } from "./ranked.js";
import { button, decimal, html, panel, pct, table, tableRows } from "./view.js";

const integer = new Intl.NumberFormat("zh-TW");
const number = n => integer.format(n);
const rankedColumns = [
  { key: "points", label: "排位分", display: value => number(Math.round(value)) },
  { key: "winRate", label: "勝率", display: value => pct(value, 2) },
  { key: "RS", label: "得分", display: value => value.toFixed(1) },
  { key: "RA", label: "失分", display: value => value.toFixed(1), lowerIsBetter: true },
  { key: "OPS", label: "OPS", display: decimal },
  { key: "SB", label: "盜壘 SB", display: value => value.toFixed(1) },
  { key: "ERA", label: "ERA", display: value => value.toFixed(2), lowerIsBetter: true },
  { key: "FIP", label: "FIP", display: value => value.toFixed(2), lowerIsBetter: true },
  { key: "DRS", label: "DRS", display: value => (value >= 0.05 ? "+" : "") + value.toFixed(1) },
];

const sortDirection = column => column.lowerIsBetter ? "ascending" : "descending";

function teamLabel(row, teams) {
  return row.name + (teams.filter(team => team.name === row.name).length > 1 ? " · #" + row.id.slice(0, 6) : "");
}

function rankedRows(result, { key, lowerIsBetter }) {
  const sorted = [...result.table].sort((a, b) => {
    const aHasValue = Number.isFinite(a[key]);
    const bHasValue = Number.isFinite(b[key]);
    if (!aHasValue || !bHasValue) return Number(bHasValue) - Number(aHasValue);
    return lowerIsBetter ? a[key] - b[key] : b[key] - a[key];
  });
  return sorted.map((row, index) => [index + 1, '<b>' + html(teamLabel(row, result.table)) + '</b>',
    ...rankedColumns.map(({ key, display }) => Number.isFinite(row[key]) ? display(row[key]) : "—")]);
}

export function updateRankedSort(control, result) {
  const column = rankedColumns.find(({ key }) => key === control.dataset.sort);
  const leaderboard = control.closest("table");
  leaderboard.tHead.querySelector("[aria-sort]")?.removeAttribute("aria-sort");
  control.parentElement.setAttribute("aria-sort", sortDirection(column));
  leaderboard.tBodies[0].innerHTML = tableRows(rankedRows(result, column));
}

export function rankedPair(result, first, second) {
  const a = result.table.find(row => row.id === first);
  const b = result.table.find(row => row.id === second);
  if (!a || !b || a === b) return '<p class="meta">請選擇兩套不同的陣容。</p>';
  const wins = result.matchups[a.index][b.index];
  const losses = result.matchups[b.index][a.index];
  if (!wins && !losses) return '<p class="meta">這兩隊在本批次尚未交手。</p>';
  const games = wins + losses;
  return table(["指標", teamLabel(a, result.table), teamLabel(b, result.table)], [
    ["排位分", number(Math.round(a.points)), number(Math.round(b.points))],
    ["交手勝敗", number(wins) + "–<wbr>" + number(losses), number(losses) + "–<wbr>" + number(wins)],
    ["交手勝率", pct(wins / games, 2), pct(losses / games, 2)],
  ], "兩隊交手結果");
}

function resultsView(result, rosterKey, run, sort) {
  const date = taipeiTime(result.date);
  const [a, b] = result.table;
  const options = defaultId => result.table.map(row => '<option value="' + html(row.id) + '"'
    + (row.id === defaultId ? ' selected' : '') + '>' + html(teamLabel(row, result.table)) + '</option>').join("");
  const picker = '<div class="form-grid ranked-pickers"><label>第一隊<select id="ranked-first">' + options(a.id)
    + '</select></label><label>第二隊<select id="ranked-second">' + options(b.id) + '</select></label></div>';
  const column = rankedColumns.find(({ key }) => key === sort) ?? rankedColumns[0];
  const leaderboard = table([{ label: "名次" }, { label: "陣容" }, ...rankedColumns], rankedRows(result, column), "排位排行榜", "", header => {
    if (!header.key) return '<th scope="col">' + header.label + '</th>';
    const active = header === column ? ' aria-sort="' + sortDirection(header) + '"' : '';
    return '<th scope="col" class="ranked-sort-column"' + active + '><button type="button" data-action="sort-ranked" data-sort="'
      + header.key + '">' + header.label + '</button></th>';
  });
  const missing = [["FIP", "FIP"], ["SB", "盜壘 SB"]].filter(([key]) => result.table.some(row => !Number.isFinite(row[key])));
  return panel("排位排行榜", '<div class="stack"><p class="meta">' + number(result.count) + ' 個球季 · '
    + result.table.length + ' 支陣容 · ' + html(date.date + " " + date.clock) + '</p>'
    + '<div class="buttons">' + button("下載排位結果", "download-ranked", { disabled: Boolean(run) }) + '</div>'
    + (rosterKey !== result.rosterKey ? '<p class="status-note">已存陣容或排陣有更新。重新模擬可取得本輪排名。</p>' : '')
    + '<p class="meta">點數據欄名可從最佳排到最差。<span class="ranked-scroll-tip">左右滑動可查看其他欄位。</span></p>'
    + leaderboard
    + (missing.length ? '<p class="meta">重新模擬即可取得 ' + missing.map(([, label]) => label).join("、") + '。</p>' : '')
    + '<p class="meta">得分、失分、成功盜壘與 DRS 為每季平均。OPS 依全批次打擊數據結算，ERA 與 FIP 依全批次投球數據結算。</p></div>')
    + panel("兩隊交手比較", '<div class="stack ranked-comparison">' + picker
      + '<div id="ranked-pair-result">' + rankedPair(result, a.id, b.id) + '</div></div>');
}

export function rankedView({ cards, ready, result, run, rosterKey, sort }) {
  const setup = '<div class="buttons">' + RANKED_COUNTS.map((count, index) => button("模擬 " + number(count) + " 個球季", "run-ranked", {
    cls: index === 0 ? "btn-primary" : "", data: 'data-count="' + count + '"', disabled: !ready || cards.length < 2 || Boolean(run),
  })).join("") + '</div>';
  const progress = run ? '<div class="ranked-progress"><progress id="ranked-progress" max="' + run.total + '" value="' + run.done
    + '" aria-label="排位賽模擬進度"></progress><p class="meta" id="ranked-progress-label" role="status">正在整理參賽陣容…</p></div>' : "";
  const notes = '<details class="subpanel"><summary>排位規則</summary>'
    + '<p class="meta">採中立球場。排位分依各對手的交手勝率等權計算，50% 對應 1,500 分。'
    + '快速模擬使用已存排陣與同一套球員資料，納入投打對位、傷病與守備。DRS 依守備能力和實際擊球機會估計。'
    + '盜壘依打線的上壘機會、歷史盜壘能力、投捕對位與當下賽況模擬。</p></details>';
  return '<div class="stack"><section class="scoreboard"><h1>排位賽</h1>'
    + '<p class="meta">全部已完成的陣容自動參賽，每隊每季打 ' + RANKED_GAMES + ' 場。</p></section>'
    + panel("開始模擬", '<div class="stack"><p class="meta">已選完的陣容 ' + cards.length + ' 隊'
      + (cards.length < 2 ? ' · 至少需要兩隊' : '') + '</p>' + setup + progress
      + (!ready && cards.length >= 2 ? '<p class="meta">載入球員資料後即可開始模擬。</p>' : '') + '</div>' + notes)
    + (result ? resultsView(result, rosterKey, run, sort) : '') + '</div>';
}
