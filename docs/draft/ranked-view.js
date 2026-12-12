import { taipeiTime } from "../mlb.js";
import { RANKED_COUNTS, RANKED_GAMES } from "./ranked.js";
import { button, decimal, html, panel, pct, table } from "./view.js";

const integer = new Intl.NumberFormat("zh-TW");
const number = n => integer.format(n);

function teamLabel(row, teams) {
  return row.name + (teams.filter(team => team.name === row.name).length > 1 ? " · #" + row.id.slice(0, 6) : "");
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

function resultsView(result, rosterKey, run) {
  const date = taipeiTime(result.date);
  const [a, b] = result.table;
  const options = defaultId => result.table.map(row => '<option value="' + html(row.id) + '"'
    + (row.id === defaultId ? ' selected' : '') + '>' + html(teamLabel(row, result.table)) + '</option>').join("");
  const picker = '<div class="form-grid ranked-pickers"><label>第一隊<select id="ranked-first">' + options(a.id)
    + '</select></label><label>第二隊<select id="ranked-second">' + options(b.id) + '</select></label></div>';
  const rows = result.table.map((row, i) => [i + 1, '<b>' + html(teamLabel(row, result.table)) + '</b>',
    number(Math.round(row.points)), pct(row.winRate, 2), row.RS.toFixed(1), row.RA.toFixed(1),
    decimal(row.OPS), Number.isFinite(row.SB) ? row.SB.toFixed(1) : "—",
    row.ERA.toFixed(2), Number.isFinite(row.FIP) ? row.FIP.toFixed(2) : "—",
    (row.DRS >= 0.05 ? "+" : "") + row.DRS.toFixed(1)]);
  const missing = [["FIP", "FIP"], ["SB", "盜壘 SB"]].filter(([key]) => result.table.some(row => !Number.isFinite(row[key])));
  return panel("排位排行榜", '<div class="stack"><p class="meta">' + number(result.count) + ' 個球季 · '
    + result.table.length + ' 支陣容 · ' + html(date.date + " " + date.clock) + '</p>'
    + '<div class="buttons">' + button("下載排位結果", "download-ranked", { disabled: Boolean(run) }) + '</div>'
    + (rosterKey !== result.rosterKey ? '<p class="status-note">已存陣容或排陣有更新。重新模擬可取得本輪排名。</p>' : '')
    + '<p class="meta ranked-scroll-tip">左右滑動表格可查看得失分、OPS、盜壘、ERA、FIP 和 DRS。</p>'
    + table(["名次", "陣容", "排位分", "勝率", "得分", "失分", "OPS", "盜壘 SB", "ERA", "FIP", "DRS"], rows, "排位排行榜")
    + (missing.length ? '<p class="meta">重新模擬即可取得 ' + missing.map(([, label]) => label).join("、") + '。</p>' : '')
    + '<p class="meta">得分、失分、成功盜壘與 DRS 為每季平均。OPS 依全批次打擊數據結算，ERA 與 FIP 依全批次投球數據結算。</p></div>')
    + panel("兩隊交手比較", '<div class="stack ranked-comparison">' + picker
      + '<div id="ranked-pair-result">' + rankedPair(result, a.id, b.id) + '</div></div>');
}

export function rankedView({ cards, ready, result, run, rosterKey }) {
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
    + (result ? resultsView(result, rosterKey, run) : '') + '</div>';
}
