import { STAT_LABELS, innings, rates } from "./box-score.js";
import { FIELDING_YEAR_FACTORS } from "./fielding.js";
import { toWrc } from "./forecast-talent.js";
import { MINOR_LEVELS, wobaCounts } from "./minor-talent.js";
import { PITCH_NAMES, POSITIONS } from "./model.js";
import { formatStat } from "./season-view.js";
import { button, decimal, html, pct, playerAbility, positionDisplay, scoreParts, table } from "./view.js";

const COMMON_STATS = { G: "gamesPlayed", GS: "gamesStarted", R: "runs", H: "hits", HR: "homeRuns",
  BB: "baseOnBalls", IBB: "intentionalWalks", SO: "strikeOuts", WAR: "WAR" };
const ROLES = {
  hitting: { type: "bat", rating: "hitter", label: "打擊", sample: "PA",
    fields: { ...COMMON_STATS, PA: "plateAppearances", AB: "atBats", "2B": "doubles", "3B": "triples", RBI: "rbi",
      HBP: "hitByPitch", SB: "stolenBases", CS: "caughtStealing", SF: "sacFlies", SH: "sacBunts", GDP: "groundIntoDoublePlay" },
    keyStats: ["AVG", "OBP", "SLG", "WAR"],
    groups: [
      ["出賽與產出", ["G", "GS", "PA", "AB", "R", "RBI"]],
      ["安打與長打", ["H", "2B", "3B", "HR", "OPS", "GDP"]],
      ["三振與選球", ["SO", "BB", "HBP", "IBB"]],
      ["跑壘與犧牲", ["SB", "CS", "SF", "SH"]],
    ],
    minorStats: ["PA", "AB", "H", "2B", "3B", "HR", "BB", "IBB", "HBP", "SO", "SF", "OPS"],
  },
  pitching: { type: "pitch", rating: "pitcher", label: "投球", sample: "BF",
    fields: { ...COMMON_STATS, G: "gamesPitched", W: "wins", L: "losses", HLD: "holds", SV: "saves", BS: "blownSaves",
      O: "outs", BF: "battersFaced", P: "numberOfPitches", ER: "earnedRuns", HBP: "hitBatsmen" },
    keyStats: ["ERA", "WHIP", "IP", "WAR"],
    groups: [
      ["出賽與勝敗", ["G", "GS", "W-L", "RA9"]],
      ["中繼與救援", ["HLD", "SV", "BS"]],
      ["三振與控球", ["SO", "BB", "HR", "HBP"]],
      ["負荷與壓制", ["BF", "P", "H", "R/ER"]],
    ],
    minorStats: ["IP", "G", "GS", "BF", "H", "HR", "BB", "HBP", "SO", "WHIP"],
  },
};
const fieldingPositions = POSITIONS.filter(pos => pos !== "DH");
const labels = { ...STAT_LABELS, R: "得分", IBB: "故意保送", WAR: "FanGraphs 勝場貢獻" };
const kpiCaptions = { ...STAT_LABELS, WHIP: "被上壘率", IP: "局數", WAR: "勝利貢獻" };
const chevron = '<svg class="draft-detail-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">'
  + '<path d="M6 3.5 10.5 8 6 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const toneLabels = { good: "優於聯盟平均", average: "接近聯盟平均", poor: "低於聯盟平均" };
const fixed = (value, precision = 1) => Number.isFinite(value) ? value.toFixed(precision) : "—";
const asInnings = outs => Number.isFinite(outs) ? innings(outs) : "—";
const sumStats = values => values.some(Number.isFinite) ? values.reduce((sum, value) => sum + (value ?? 0), 0) : null;

export function draftStatYears(archive, forecast) {
  return Object.keys(forecast?.years ?? archive.models).map(Number).sort((a, b) => b - a).slice(0, 3);
}

function metricGrid(entries, style = "draft-stat-grid") {
  return '<dl class="' + style + '">' + entries.map(([label, value, fullLabel, caption]) =>
    '<div><dt' + (fullLabel ? ' title="' + html(fullLabel) + '"' : '') + '>' + html(label) + '</dt><dd>' + html(value)
    + '</dd>' + (caption ? '<dd class="draft-kpi-caption">' + html(caption) + '</dd>' : "") + '</div>').join("") + '</dl>';
}

function statDisplay(raw, role, sparse = false) {
  const { fields, type } = role;
  const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, raw[field] ?? (sparse ? 0 : null)]));
  // Missing values in older archives are unknown. Counts in the compact MiLB source omit zeroes.
  const line = rates(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? undefined])), type);
  const display = key => formatStat(key, Number.isFinite(line[key]) ? line[key] : null);
  return key => {
    if (key === "W-L") return [key, display("W") + "-" + display("L"), "勝投／敗投"];
    if (key === "R/ER") return [key, display("R") + "/" + display("ER"), "失分／自責分"];
    const label = type === "pitch" && ["R", "H", "HR"].includes(key) ? { R: "失分", H: "被安打", HR: "被全壘打" }[key] : labels[key];
    return [key === "WAR" ? "fWAR" : key, key === "IP" ? asInnings(values.O) : display(key), label];
  };
}

function standardStats(raw, role) {
  const display = statDisplay(raw, role);
  const kpis = role.keyStats.map(key => [...display(key), kpiCaptions[key]]);
  const groups = role.groups.map(([name, keys]) => '<section class="draft-stat-module"><h5>' + name + '</h5>'
    + metricGrid(keys.map(display), "draft-module-metrics" + (keys.length === 3 ? " draft-module-metrics--three" : "")) + '</section>');
  return metricGrid(kpis, "draft-kpis") + '<div class="draft-stat-modules">' + groups.join("") + '</div>';
}

function weightGrid(season, role) {
  if (!season) return "";
  const minor = season.minor ?? [];
  const equivalent = season.sample + minor.reduce((total, row) => total + row.effective, 0);
  const estimate = role.type === "bat" ? "當年換算 wRC+" : "當年換算 FIP";
  const projection = equivalent > 0 ? fixed(season.projected ?? season.regressed, role.type === "pitch" ? 2 : 1) : "—";
  return metricGrid([[estimate, projection]], "draft-rating-banner") + metricGrid([["原始權重", pct(season.weight, 0)],
    ["實際比重", pct(season.usedWeight), "依當年 MLB 與換算後的小聯盟樣本調整"],
    ["採樣 " + role.sample, season.sample, "MLB 採樣 " + role.sample], ["等效 " + role.sample, fixed(equivalent)]], "draft-weight-pills");
}

// Seasonal comparisons only decorate the displayed values. They never feed back into player ratings.
function visualAverage(rows, sample, metric) {
  let total = 0, count = 0;
  for (const row of Object.values(rows ?? {})) {
    const value = metric(row);
    if (!Number.isFinite(value) || !(row[sample] > 0)) continue;
    total += value * row[sample];
    count += row[sample];
  }
  return count ? total / count : null;
}

const fastball = stats => stats.pfxvFA ?? stats.pfxvSI ?? stats.vFA ?? stats.vSI;
const pitcherRate = (raw, count) => Number.isFinite(raw?.[count]) && raw.battersFaced > 0 ? raw[count] / raw.battersFaced : null;

function leagueComparisons(inputs, pitching) {
  const bat = inputs?.bat;
  const pitch = inputs?.pit;
  const contact = Object.entries(inputs?.contact ?? {}).map(([id, row]) => ({ ...row, PA: bat?.[id]?.PA }));
  const average = (rows, sample, keys) => Object.fromEntries(keys.map(key => [key, visualAverage(rows, sample, row => row[key])]));
  return {
    bat: { ...average(bat, "PA", ["wOBA", "BB%", "K%"]),
      ...average(contact, "PA", ["xwoba", "barrel_batted_rate", "oz_swing_percent"]) },
    pitch: { ...average(pitch, "TBF", ["SIERA", "K-BB%", "HardHit%", "GB%"]),
      velocity: visualAverage(pitch, "TBF", fastball),
      k: visualAverage(pitching, "battersFaced", row => pitcherRate(row, "strikeOuts")),
      bb: visualAverage(pitching, "battersFaced", row => pitcherRate(row, "baseOnBalls")) },
  };
}

function tone(value, average, band, higherIsBetter = true) {
  if (!Number.isFinite(value) || !Number.isFinite(average)) return "";
  const difference = (value - average) * (higherIsBetter ? 1 : -1);
  return Math.abs(difference) < band ? "average" : difference > 0 ? "good" : "poor";
}

function toneDot(state) {
  return '<span class="draft-tone draft-tone--' + state + '" role="img" aria-label="' + toneLabels[state]
    + '" title="' + toneLabels[state] + '"></span>';
}

function advancedGrid(rows) {
  return '<div class="draft-advanced-stats">' + rows.map(row => '<dl class="draft-advanced-row">' + row.map(([label, value, state, reference]) =>
    '<div><dt>' + html(label) + '</dt><dd><span class="draft-advanced-value">' + html(value) + '</span>'
    + (state ? toneDot(state) : "") + '</dd>'
    + (reference ? '<dd class="draft-advanced-original">' + html(reference) + '</dd>' : "") + '</div>').join("") + '</dl>').join("")
    + (rows.some(row => row.some(([, , state]) => state)) ? '<p class="draft-tone-legend">'
      + Object.entries(toneLabels).map(([state, label]) => '<span><i class="draft-tone draft-tone--' + state
        + '" aria-hidden="true"></i>' + label + '</span>').join("") + '</p>' : "") + '</div>';
}

function battingInputs(stats, contact, league) {
  const baserunning = stats.wBsR ?? stats.BsR;
  const running = baserunning == null
    ? [["wSB", fixed(stats.wSB ?? stats.WSB, 2)], ["UBR", fixed(stats.UBR, 2)], ["wGDP", fixed(stats.wGDP, 2)]]
    : [[stats.wBsR == null ? "跑壘分 BsR" : "跑壘分 wBsR", fixed(baserunning, 2)]];
  const [first, ...other] = running;
  const barrel = contact?.barrel_batted_rate;
  const chase = contact?.oz_swing_percent;
  return [
    [["wRC+", fixed(stats["wRC+"]), tone(stats["wRC+"], 100, 5)],
      ["wOBA", decimal(stats.wOBA), tone(stats.wOBA, league.wOBA, .01)],
      ["xwOBA", decimal(contact?.xwoba), tone(contact?.xwoba, league.xwoba, .01)]],
    [["Barrel%", pct(Number.isFinite(barrel) ? barrel / 100 : null), tone(barrel, league.barrel_batted_rate, 1.5)],
      ["Chase%", pct(Number.isFinite(chase) ? chase / 100 : null), tone(chase, league.oz_swing_percent, 1.5, false)],
      ["BB%", pct(stats["BB%"]), tone(stats["BB%"], league["BB%"], .01)]],
    [["K%", pct(stats["K%"]), tone(stats["K%"], league["K%"], .015, false)], first],
    ...(other.length ? [other] : []),
  ];
}

function pitchingInputs(stats, raw, league) {
  const k = pitcherRate(raw, "strikeOuts");
  const bb = pitcherRate(raw, "baseOnBalls");
  const velocity = fastball(stats);
  return [
    [["FIP−", fixed(stats["FIP-"]), tone(stats["FIP-"], 100, 5, false), "FIP " + fixed(stats.FIP, 2)],
      ["xFIP−", fixed(stats["xFIP-"]), tone(stats["xFIP-"], 100, 5, false), "xFIP " + fixed(stats.xFIP, 2)],
      ["SIERA", fixed(stats.SIERA, 2), tone(stats.SIERA, league.SIERA, .15, false)]],
    [["K%", pct(k), tone(k, league.k, .015)], ["BB%", pct(bb), tone(bb, league.bb, .01, false)],
      ["K−BB%", pct(stats["K-BB%"]), tone(stats["K-BB%"], league["K-BB%"], .015)]],
    [["Stuff+", fixed(stats.sp_stuff), tone(stats.sp_stuff, 100, 4)],
      ["Location+", fixed(stats.sp_location), tone(stats.sp_location, 100, 5)],
      ["快速球", Number.isFinite(velocity) ? fixed(velocity) + " mph" : "—", tone(velocity, league.velocity, 1)]],
    [["被強擊率", pct(stats["HardHit%"]), tone(stats["HardHit%"], league["HardHit%"], .02, false)],
      ["滾地球率", pct(stats["GB%"]), tone(stats["GB%"], league["GB%"], .025)]],
  ];
}

function splitList(splits, role) {
  if (!splits) return "";
  const vs = role.type === "bat" ? "投" : "打";
  const rows = [["左", splits.vl], ["右", splits.vr]].map(([hand, raw]) => {
    const [sum, count] = wobaCounts(raw);
    return ["對" + hand + vs, raw?.[role.fields[role.sample]] ?? "—", count > 0 ? sum / count : null];
  });
  const barMax = Math.max(.6, ...rows.map(([, , value]) => value ?? 0));
  return '<section class="draft-year-section"><h4>左右對位 <span class="draft-section-aside">Platoon Splits</span></h4>'
    + '<ul class="draft-splits" aria-label="' + role.label + '左右對位">' + rows.map(([label, sample, value]) =>
      '<li><strong>' + label + '</strong><span class="draft-split-number"><b>' + sample + '</b> ' + role.sample + '</span>'
      + '<span class="draft-split-number"><b>' + decimal(value) + '</b> ' + (role.type === "bat" ? "wOBA" : "被 wOBA") + '</span>'
      + (value == null ? '<span></span>' : '<span class="draft-split-bar" aria-hidden="true"><i style="--draft-woba-share:'
        + pct(value / barMax) + '"></i></span>') + '</li>').join("") + '</ul></section>';
}

function statDetails(title, content) {
  return '<details class="draft-stat-details"><summary><span>' + title + '</span>' + chevron + '</summary>'
    + '<div class="stack">' + content + '</div></details>';
}

function minorStats(rows, season, role) {
  const levels = rows.filter(row => MINOR_LEVELS[row.level] && row.stat?.[role.fields[role.sample]] > 0);
  if (!levels.length) return "";
  return statDetails("小聯盟" + role.label + "與換算", levels.map(({ level, stat }) => {
    const adjusted = season?.minor?.find(row => row.level === level);
    const projected = role.type === "bat" ? "換算 wRC+" : "換算 FIP";
    const value = adjusted ? fixed(role.type === "bat" ? toWrc(adjusted.value) : adjusted.value, role.type === "bat" ? 1 : 2) : "—";
    return '<section><h4>' + MINOR_LEVELS[level] + '</h4>'
      + metricGrid(role.minorStats.map(statDisplay(stat, role, true)))
      + '<p class="meta">採用等效 ' + role.sample + ' ' + fixed(adjusted?.effective) + ' · ' + projected + ' ' + value + '</p></section>';
  }).join(""));
}

function roleStats(raw, advanced, contact, splits, season, role, league) {
  const recorded = raw?.[role.fields[role.sample]] > 0 || raw?.[role.fields.G] > 0;
  const evidence = role.type === "bat" ? (advanced || contact ? battingInputs(advanced ?? {}, contact, league.bat) : [])
    : advanced ? pitchingInputs(advanced, raw, league.pitch) : [];
  return '<section class="draft-year-section"><h4>MLB ' + role.label + '成績</h4>'
    + (recorded ? standardStats(raw, role) : '<p class="meta">這一季沒有 MLB ' + role.label + '紀錄。</p>') + '</section>'
    + (season || evidence.length ? '<section class="draft-year-section"><h4>' + role.label + '評分依據</h4>'
      + weightGrid(season, role) + (evidence.length ? advancedGrid(evidence) : "") + '</section>' : "")
    + splitList(splits, role);
}

function fieldingStats(box, original, saved, catchData, overall, factor) {
  const positions = fieldingPositions.filter(pos => box?.[pos] || original?.[pos] || saved?.[pos]);
  if (!positions.length) return "";
  const oaa = overall?.[2] ?? sumStats(positions.map(pos => saved?.[pos]?.[1]));
  const drs = sumStats(positions.map(pos => saved?.[pos]?.[2]));
  const rows = positions.map(pos => {
    const [outs, range, runs, rPM, rARM, rGDP] = saved?.[pos] ?? [];
    const base = box?.[pos];
    return [pos, asInnings(outs ?? original?.[pos]), base?.gamesStarted ?? "—", base?.chances ?? "—", base?.errors ?? "—",
      formatStat("OAA", range), formatStat("DRS", runs), fixed(rPM, 0), fixed(rARM, 0), fixed(rGDP, 0)];
  });
  return '<section class="draft-year-section"><h4>MLB 守備成績</h4>'
    + metricGrid([["OAA", formatStat("OAA", oaa), "Statcast 全守位合計"], ["DRS", formatStat("DRS", drs), "各守位守備節省分數合計"],
      ["守備資料係數", factor == null ? "—" : "×" + fixed(factor, 2)]])
    + table(["守位", "守備局數", "GS", "機會", "失誤", "OAA", "DRS", "rPM", "rARM", "rGDP"], rows, "分守位守備數據")
    + (catchData ? metricGrid([["接捕好球分", fixed(catchData.framing, 2)], ["阻殺分", fixed(catchData.throwing, 2)],
      ["擋球分", fixed(catchData.blocking, 2)]]) : "") + '</section>';
}

export function draftYearStats(player, year, archive, forecast, history, loading = false) {
  const id = player.id;
  const historical = history?.years?.[year];
  const season = archive.models[year]?.season;
  const inputs = forecast?.years?.[year];
  const minors = forecast?.minor?.years?.[year];
  const comparisons = leagueComparisons(inputs, historical?.pitching ?? season?.pitching);
  const knownRoles = player.roles ?? (player.position === "TWP" ? ["hitting", "pitching"]
    : ["P", "SP", "RP"].includes(player.position) ? ["pitching"] : ["hitting"]);
  const roles = Object.entries(ROLES).flatMap(([key, role]) => {
    const raw = historical?.[key]?.[id] ?? season?.[key]?.[id];
    const mlb = inputs?.[role.type === "bat" ? "bat" : "pit"]?.[id];
    const annual = player.draftRating?.[role.rating]?.seasons?.find(row => row.year === year);
    const minor = minors?.[key]?.[id] ?? [];
    if (!knownRoles.includes(key) && !raw?.[role.fields[role.sample]] && !minor.length) return [];
    const rating = knownRoles.includes(key) ? annual : null;
    return [{ stats: roleStats(raw, mlb, inputs?.contact?.[id], inputs?.splits?.[key]?.[id], rating, role, comparisons),
      minor: minorStats(minor, rating, role) }];
  });
  const il = inputs?.il?.[id];
  const age = inputs?.bat?.[id]?.Age ?? inputs?.pit?.[id]?.Age;
  const factor = FIELDING_YEAR_FACTORS[draftStatYears(archive, forecast).indexOf(year)];
  const tracking = year === archive.season && player.roles ? [
    ...(player.speedObserved ? [["跑速 ft/s", fixed(player.speed)]] : []),
    ...(player.roles.includes("pitching") && player.pitchObserved ? Object.entries(player.pitchMix)
      .sort(([, a], [, b]) => b - a).map(([pitch, share]) => [PITCH_NAMES[pitch] ?? pitch, pct(share / 100)]) : []),
  ] : [];
  return '<div class="draft-year-header"><h3 id="draft-year-heading">' + year + ' 年 MLB 例行賽</h3></div>'
    + (loading ? '<p class="meta" role="status">正在載入完整例行賽數據…</p>'
      : !historical ? '<p class="meta">完整排行榜欄位暫無法載入。</p>' : "")
    + roles.map(role => role.stats).join("") + fieldingStats(season?.fielding?.[id], inputs?.field?.[id], forecast?.fielding?.years?.[year]?.[id],
      inputs?.catcher?.[id], inputs?.defense?.[id], factor)
    + (tracking.length ? '<section class="draft-year-section"><h4>Statcast 跑速與球種</h4>' + metricGrid(tracking) + '</section>' : "")
    + '<section class="draft-year-section"><h4>年齡與傷病</h4>'
    + metricGrid([["當年年齡", age ?? "—"], ["傷兵天數", inputs?.il ? il?.days ?? 0 : "—"],
      ["傷兵次數", inputs?.il ? il?.stints ?? 0 : "—"], ["長期傷兵", inputs?.il ? il?.long ?? 0 : "—", "長期傷兵次數"]],
    "draft-injury-cards") + '</section>' + roles.map(role => role.minor).join("");
}

export function draftPlayerHistory(player, pick, year, archive, forecast, history, loading) {
  const code = html(player.position);
  const position = positionDisplay(player);
  const badge = code && code !== position ? code + " · " + position : position;
  return '<div class="draft-player-history" data-player="' + player.id + '" data-year="' + year + '">'
    + '<span class="draft-position-badge">' + badge + '</span>'
    + '<div class="draft-history-sticky"><div class="draft-history-years" role="group" aria-label="球季">' + draftStatYears(archive, forecast).map(season =>
      button(season + " 年", "draft-history-year", { cls: "btn-small",
        data: 'data-year="' + season + '" aria-pressed="' + (season === year) + '" aria-controls="draft-season-stats"' })).join("") + '</div></div>'
    + '<div id="draft-season-stats" class="draft-season-stats" role="region" aria-labelledby="draft-year-heading">'
    + draftYearStats(player, year, archive, forecast, history, loading) + '</div>'
    + (player.defense ? statDetails("三季加權與本輪評分", (pick ? scoreParts(pick) : "") + playerAbility(player)) : "")
    + '<p class="meta">例行賽數據來自 MLB Stats API、FanGraphs 與 Baseball Savant。fWAR 為歷史成績，— 代表資料缺值。</p></div>';
}
