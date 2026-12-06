import { STAT_LABELS, innings } from "./box-score.js";
import { matchesPlayer } from "./draft.js";
import { gameId } from "./league-progress.js";
import { isRateStat, leaguePlayerRanks, leagueStatCoverage, leagueStatKeys } from "./league-stats.js";
import { warEnvironment } from "./war.js";
import { formatStat } from "./season-view.js";
import { button, html, panel, shortDate, table } from "./view.js";

const pageSize = 30;
export const DEFAULT_LEADER_METRIC = { bat: "HR", pitch: "SO", field: "OAA" };
export const newLeaderFilters = () => ({ type: "bat", metric: DEFAULT_LEADER_METRIC.bat, search: "", index: 0 });
const roleName = { bat: "打者", pitch: "投手", field: "守備" };
const mainColumns = { bat: ["PA", "AVG", "HR", "RBI", "OPS", "WAR"], pitch: ["IP", "ERA", "SO", "W", "SV", "WAR"],
  field: ["OAA", "DRS"] };

function leaderMetrics(league, type) {
  if (type === "field") return mainColumns.field;
  const keys = leagueStatKeys(league)[type].filter(key => key === "O" || Object.hasOwn(STAT_LABELS, key));
  if (type === "bat") return [...mainColumns.bat, "OBP", "SLG", ...keys.filter(key => !mainColumns.bat.includes(key))];
  const pitchRates = keys.includes("H") ? ["WHIP", "RA9"] : [];
  return [...mainColumns.pitch, ...pitchRates, ...keys.filter(key => key !== "O" && !mainColumns.pitch.includes(key))];
}

export function leagueLeaderResults(save, plan, filters, running = false) {
  const { type, metric, search } = filters;
  const rate = isRateStat(type, metric);
  const fielding = type === "field";
  const columns = [metric, ...mainColumns[type].filter(key => key !== metric)];
  const env = fielding ? null : warEnvironment(save, plan.pool, plan);
  const rows = leaguePlayerRanks(save.league, plan, type, metric, env);
  const query = search.trim().toLowerCase();
  const matching = query ? rows.filter(({ player, team }) => matchesPlayer(player, query)
    || [team.name, team.shortNameZh].some(name => name?.toLowerCase().includes(query)))
    : rows.filter(row => rate || fielding ? row.rank != null : row.line != null);
  const lastGame = save.played.at(-1);
  const date = plan.days[save.league.cursor - 1]?.date ?? lastGame?.date;
  const updated = lastGame ? "例行賽累計 · 截至 " + shortDate(date) + "（我方 " + gameId(lastGame) + "）" : "完成第一場例行賽後會產生名次";
  const count = '<p class="meta" role="status">' + updated + ' · ' + matching.length + ' 位' + (fielding ? "野手" : roleName[type])
    + (query ? '符合搜尋' : rate ? '達標' : '出賽') + '</p>';
  const fieldingNote = fielding ? "依例行賽模擬成績累計。捕手守位列入 DRS。"
    + (leagueStatCoverage(save.league) === "full" ? "" : "較早的存檔從有守備紀錄的場次起算。") : "";
  const rule = fielding ? '<p class="meta">' + fieldingNote + '</p>'
    : metric === "WAR" ? '<p class="meta">依所選投打類別計算的模擬 WAR。</p>' : rate ? '<p class="meta leader-qualification">' + (type === "bat"
    ? "每場需 3.1 打席，162 場需 502 PA。"
    : "每場需 1 局，162 場需 162 IP。") + '依各隊賽程進度計算。可搜尋未達標球員。'
    + ' <a href="https://www.mlb.com/glossary/standard-stats/rate-stats-qualifiers" target="_blank" rel="noopener">MLB 規則</a></p>' : '';
  if (!matching.length) return count + rule + '<p class="empty-panel">'
    + (!query && fielding ? "目前沒有可排行的守備數據。" : rate && !query ? "目前沒有球員達標。" : "沒有符合條件的球員。") + '</p>';

  const pages = Math.ceil(matching.length / pageSize);
  const index = Math.max(0, Math.min(filters.index, pages - 1));
  const pager = pages > 1 ? '<nav class="buttons league-leader-pager" aria-label="排行榜分頁">'
    + button("上一頁", "leader-page", { cls: "btn-small", data: "data-step=-1", disabled: running || index === 0 })
    + '<span class="meta">第 ' + (index + 1) + '／' + pages + ' 頁</span>'
    + button("下一頁", "leader-page", { cls: "btn-small", data: "data-step=1", disabled: running || index === pages - 1 })
    + '</nav>' : '';
  const records = matching.slice(index * pageSize, (index + 1) * pageSize).map(({ team, player, line, rank, games, minimum, titleException }) => {
    const threshold = type === "bat" ? minimum + " PA" : innings(minimum) + " IP";
    const status = titleException ? "9.22(a) 例外"
      : line && rate && rank == null ? "未達標（需 " + threshold + "）" : "";
    return [
      rank ?? "—",
      '<span class="leader-player">' + html(player.name) + '</span><span class="leader-team'
        + (team.id === 0 ? " color-player" : "") + '">' + html(team.shortNameZh ?? team.name) + ' · ' + games + ' 場</span>'
        + (status ? '<span class="leader-team">' + status + '</span>' : ''),
      ...columns.map(key => formatStat(key, line?.[key])),
    ];
  });
  return '<div class="form-controls league-leader-status">' + count + pager + '</div>'
    + rule + table(["名次", "球員／球隊", ...columns], records, "全聯盟" + roleName[type] + "排行 · " + metric);
}

export function leagueLeadersView(save, plan, filters, running) {
  const disabled = running ? " disabled" : "";
  const option = (value, label, selected) => '<option value="' + value + '"' + (selected ? " selected" : "") + '>' + label + '</option>';
  const controls = '<div class="form-grid league-leader-controls">'
    + '<label>類型<select id="league-leader-type"' + disabled + '>'
    + Object.entries(roleName).map(([key, label]) => option(key, label, key === filters.type)).join("") + '</select></label>'
    + '<label>排行指標<select id="league-leader-metric"' + disabled + '>'
    + leaderMetrics(save.league, filters.type).map(key => option(key, key + " · " + STAT_LABELS[key], key === filters.metric)).join("") + '</select></label>'
    + '<label class="league-leader-search">搜尋球員或球隊<input id="league-leader-search" type="search" value="' + html(filters.search) + '"' + disabled + '></label>'
    + '</div>';
  return panel("全聯盟球員排行榜", controls + '<div id="league-leader-results">'
    + leagueLeaderResults(save, plan, filters, running) + '</div>', "league-leaders");
}
