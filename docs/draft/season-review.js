import { rates } from "./box-score.js";
import { leagueStatCoverage } from "./league-stats.js";
import { decimal, panel, table } from "./view.js";
import { fipComponent } from "./war.js";

const batKeys = ["AB", "H", "2B", "3B", "HR", "BB", "HBP", "SF"];
const pitchKeys = ["O", "ER", "HR", "BB", "HBP", "SO"];
const indicators = [
  ["R/G", "每場得分", 1, 0.25, 2],
  ["RA/G", "每場失分", -1, 0.25, 2],
  ["OPS", "打擊 OPS", 1, 0.020, 3],
  ["SB", "盜壘 SB", 1, 10, 0],
  ["ERA", "防禦率 ERA", -1, 0.20, 2],
  ["FIP", "投手 FIP", -1, 0.20, 2],
  ["OAA", "守備 OAA", 1, 10, 1],
  ["DRS", "守備 DRS", 1, 10, 1],
];

function total(lines, keys) {
  return Object.fromEntries(keys.map(key => [key, lines.reduce((sum, line) => sum + (line[key] ?? 0), 0)]));
}

function teamFielding(fields) {
  const lines = fields.flatMap(positions => Object.entries(positions).filter(([position]) => position !== "DH"));
  if (!lines.some(([, row]) => row.Tracked > 0)
    || lines.some(([, row]) => (row.G ?? 0) > (row.Tracked ?? 0))) return null;
  return {
    OAA: lines.reduce((sum, [position, row]) => sum + (position === "C" ? 0 : row.OAA ?? 0), 0),
    DRS: lines.reduce((sum, [, row]) => sum + (row.DRS ?? 0), 0),
  };
}

function savedSideStats(save, side) {
  const ids = new Set(save.rosters?.[side]);
  for (const game of save.played) for (const [id] of game?.statuses?.[side] ?? []) ids.add(id);
  return [...ids].map(id => save.totals?.[id]).filter(Boolean);
}

function teamSteals(lines) {
  if (!lines.length || lines.some(line => !Number.isFinite(line?.SB))) return null;
  return lines.reduce((sum, line) => sum + line.SB, 0);
}

function seasonTeams(save) {
  const league = save.league;
  if (league) {
    const full = leagueStatCoverage(league) === "full";
    return Object.entries(league.records).map(([id, club]) => {
      const bat = Object.values(club.bat ?? {});
      // Early leagues kept SB in the user's game totals before tracking it for every club.
      const steals = teamSteals(bat) ?? (id === "0" ? teamSteals(savedSideStats(save, 0).map(row => row.bat)) : null);
      return { record: club.regular, bat, steals, pitch: Object.values(club.awardPitch ?? {}),
        field: full ? teamFielding(Object.values(club.field ?? {})) : null };
    });
  }
  return save.records.map((record, side) => {
    const stats = savedSideStats(save, side);
    const bat = stats.map(row => row.bat);
    return { record, bat, steals: teamSteals(bat), pitch: stats.map(row => row.pitch),
      field: teamFielding(stats.map(row => row.field ?? {})) };
  });
}

function groupMetrics(teams, fipConstant) {
  const records = total(teams.map(team => team.record), ["w", "l", "r", "ra"]);
  const bat = total(teams.flatMap(team => team.bat), batKeys);
  const pitch = total(teams.flatMap(team => team.pitch), pitchKeys);
  const games = records.w + records.l;
  const field = teams.every(team => team.field) ? total(teams.map(team => team.field), ["OAA", "DRS"]) : null;
  const steals = teams.every(team => team.steals != null)
    ? teams.reduce((sum, team) => sum + team.steals, 0) / teams.length : null;
  return {
    "R/G": games ? records.r / games : null, "RA/G": games ? records.ra / games : null,
    OPS: rates(bat, "bat").OPS, SB: steals, ERA: pitch.O ? pitch.ER * 27 / pitch.O : null,
    FIP: pitch.O && fipConstant != null ? fipConstant + fipComponent(pitch) * 3 / pitch.O : null,
    OAA: field ? field.OAA / teams.length : null, DRS: field ? field.DRS / teams.length : null,
  };
}

function display(key, value, digits) {
  if (value == null) return "—";
  if (key === "OPS") return decimal(value);
  if (key === "OAA" || key === "DRS") return (value >= 0.05 ? "+" : "") + (Math.abs(value) < 0.05 ? 0 : value).toFixed(digits);
  return value.toFixed(digits);
}

const directionText = metric => !metric.level ? "接近" : metric.level * metric.direction > 0 ? "高於" : "低於";
const evidence = (metric, reference, label = metric.key) => label + " " + metric.text + "，"
  + directionText(metric) + reference + " " + metric.benchmarkText + "。";

function runPrevention(metrics, reference) {
  const { ERA, FIP, DRS } = metrics;
  if (ERA.value == null || ERA.benchmark == null) return "這份存檔能比較的指標列在下方。";
  const start = "全隊 " + evidence(ERA, reference);
  if (!ERA.level) return start;
  const fipGap = FIP.benchmark == null ? null : (FIP.value - ERA.value) - (FIP.benchmark - ERA.benchmark);
  const wideGap = fipGap != null && fipGap * ERA.level >= 0.20;

  if (ERA.level > 0) {
    if (FIP.level > 0 && DRS.level > 0) return start + "FIP 同樣偏低，守備也比基準多省下分數，投手與守備都有貢獻。";
    if (FIP.level > 0) return start + "FIP 同樣偏低，投手在三振、保送、觸身球與被全壘打的整體表現也支持低 ERA。";
    if (DRS.level > 0 && wideGap) return start + evidence(FIP, reference) + "守備的 DRS 較高，守備可能是壓低 ERA 的重要因素。";
  }
  if (ERA.level < 0) {
    if (FIP.level < 0 && DRS.level < 0) return start + "投手 FIP 偏高，守備 DRS 也落後，兩個環節都出現失分壓力。";
    if (FIP.level < 0) return start + "FIP 同樣偏高，投手在三振、保送、觸身球與被全壘打的整體表現落後。";
    if (DRS.level < 0 && wideGap) return start + evidence(FIP, reference) + "守備的 DRS 較低，守備可能讓投手多掉了一些分。";
  }
  return start + (FIP.benchmark == null || DRS.benchmark == null ? "這份存檔的投手與守備比較資料有限。"
    : "球場、擊球品質和安打與保送出現的先後也會影響 ERA。");
}

export function seasonReviewData(save) {
  if (save.played.length !== 162) return null;
  const teams = seasonTeams(save);
  const league = Boolean(save.league);
  const reference = league ? "聯盟平均" : "對手";
  const pitchers = teams.flatMap(team => team.pitch);
  const pitch = total(pitchers, pitchKeys);
  // Use the standard FIP components and align them with this save's overall ERA.
  const fipConstant = pitch.O && pitchers.every(row => pitchKeys.every(key => Number.isFinite(row[key])))
    ? (27 * pitch.ER - 3 * fipComponent(pitch)) / pitch.O : null;
  const results = teams.map(team => groupMetrics([team], fipConstant));
  const benchmark = league ? groupMetrics(teams, fipConstant) : results[1];
  const metrics = Object.fromEntries(indicators.map(([key, label, direction, threshold, digits]) => {
    const value = results[0][key], average = benchmark[key];
    const gap = value == null || average == null ? 0 : direction * (value - average);
    const level = Math.abs(gap) < threshold ? 0 : Math.sign(gap);
    const rank = league && value != null && average != null
      ? 1 + results.filter(row => direction * (row[key] - value) > 1e-9).length : null;
    return [key, { key, label, direction, level, value, benchmark: average, rank,
      text: display(key, value, digits), benchmarkText: display(key, average, key === "SB" && league ? 1 : digits) }];
  }));
  const { OPS, FIP, ERA, DRS } = metrics;
  const runs = metrics["R/G"], allowed = metrics["RA/G"];
  const findings = [
    ["打線", OPS],
    ["得分", runs.level !== OPS.level ? runs : null],
    [FIP.benchmark == null ? "防禦率" : "投手表現", FIP.benchmark == null ? ERA : FIP],
    ["守備", DRS],
    ["整體失分", allowed.level !== ERA.level ? allowed : null],
  ].filter(([, metric]) => metric?.level).map(([label, metric]) => ({
    label, level: metric.level, text: evidence(metric, reference, metric.label),
  }));
  return { league, reference, metrics, findings, explanation: runPrevention(metrics, reference) };
}

export function seasonReview(save) {
  const review = seasonReviewData(save);
  if (!review) return "";
  const { league, reference, metrics, findings, explanation } = review;
  const list = (title, level, empty) => {
    const items = findings.filter(row => row.level === level);
    return "<div><h3>" + title + "</h3>" + (items.length ? '<ul class="list">' + items.map(row =>
      "<li><strong>" + row.label + "</strong><p>" + row.text + "</p></li>").join("") + "</ul>"
      : '<p class="meta">' + empty + "</p>") + "</div>";
  };
  const columns = ["指標", "我的球隊", reference, ...(league ? ["聯盟排名"] : [])];
  const rows = Object.values(metrics).map(metric => [metric.label, metric.text, metric.benchmarkText,
    ...(league ? [metric.rank ?? "—"] : [])]);
  const incomplete = Object.values(metrics).some(metric => metric.value == null || metric.benchmark == null);
  return panel("球季總結", '<div class="stack"><p class="meta">162 場例行賽 · ' + (league ? "對照聯盟平均" : "與對手比較") + '</p>'
    + '<div><h3>失分解讀</h3><p>' + explanation + '</p></div>'
    + '<div class="cols cols-equal season-review-columns">'
    + list("球隊優點", 1, "可比較的主要指標接近基準或落後。")
    + list("可以改善", -1, "可比較的主要指標接近基準或領先。") + '</div>'
    + table(columns, rows, "球季投打守比較")
    + '<p class="meta">FIP 依三振、保送、觸身球與被全壘打估算。DRS 是模擬估計的守備省分，OAA 是超出平均的出局數。'
    + (incomplete ? '「—」代表這份存檔缺少完整統計。' : '') + '</p></div>', "season-review");
}
