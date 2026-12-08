import { BAT_KEYS, PITCH_KEYS, STAT_LABELS, innings, rates } from "./box-score.js";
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
    keyStats: ["PA", "AVG", "OBP", "SLG", "OPS", "HR", "RBI", "WAR"],
    minorStats: ["PA", "AB", "H", "2B", "3B", "HR", "BB", "IBB", "HBP", "SO", "SF", "OPS"],
    boardStats: [...BAT_KEYS, "IBB"],
  },
  pitching: { type: "pitch", rating: "pitcher", label: "投球", sample: "BF",
    fields: { ...COMMON_STATS, G: "gamesPitched", W: "wins", L: "losses", HLD: "holds", SV: "saves", BS: "blownSaves",
      O: "outs", BF: "battersFaced", P: "numberOfPitches", ER: "earnedRuns", HBP: "hitBatsmen" },
    keyStats: ["IP", "ERA", "WHIP", "RA9", "SO", "W", "SV", "WAR"],
    minorStats: ["IP", "G", "GS", "BF", "H", "HR", "BB", "HBP", "SO", "WHIP"],
    boardStats: PITCH_KEYS.filter(key => key !== "O"),
  },
};
const fieldingPositions = POSITIONS.filter(pos => pos !== "DH");
const labels = { ...STAT_LABELS, R: "得分", IBB: "故意保送", WAR: "FanGraphs 勝場貢獻" };
const fixed = (value, precision = 1) => Number.isFinite(value) ? value.toFixed(precision) : "—";
const asInnings = outs => Number.isFinite(outs) ? innings(outs) : "—";
const sumStats = values => values.some(Number.isFinite) ? values.reduce((sum, value) => sum + (value ?? 0), 0) : null;

export function draftStatYears(archive, forecast) {
  return Object.keys(forecast?.years ?? archive.models).map(Number).sort((a, b) => b - a).slice(0, 3);
}

function metricGrid(entries) {
  return '<dl class="draft-stat-grid">' + entries.map(([label, value, fullLabel]) =>
    '<div><dt' + (fullLabel ? ' title="' + html(fullLabel) + '"' : '') + '>' + html(label) + '</dt><dd>' + html(value)
    + '</dd></div>').join("") + '</dl>';
}

function statGrid(raw, role, columns, sparse = false) {
  const { fields, type } = role;
  const values = Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, raw[field] ?? (sparse ? 0 : null)]));
  // Missing values in older archives are unknown. Counts in the compact MiLB source omit zeroes.
  const line = rates(Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value ?? undefined])), type);
  return metricGrid(columns.map(key => {
    const value = line[key];
    const display = key === "IP" ? asInnings(values.O) : formatStat(key, Number.isFinite(value) ? value : null);
    const label = type === "pitch" && ["R", "H", "HR"].includes(key) ? { R: "失分", H: "被安打", HR: "被全壘打" }[key] : labels[key];
    return [key === "WAR" ? "fWAR" : key, display, label];
  }));
}

function weightGrid(season, role) {
  if (!season) return "";
  const minor = season.minor ?? [];
  const equivalent = season.sample + minor.reduce((total, row) => total + row.effective, 0);
  const estimate = role.type === "bat" ? "當年換算 wRC+" : "當年換算 FIP";
  return metricGrid([["原始權重", pct(season.weight, 0)],
    ["實際比重", pct(season.usedWeight), "依當年 MLB 與換算後的小聯盟樣本調整"],
    ["MLB 採樣 " + role.sample, season.sample], ["等效 " + role.sample, fixed(equivalent)],
    [estimate, equivalent > 0 ? fixed(season.projected ?? season.regressed, role.type === "pitch" ? 2 : 1) : "—"]]);
}

function battingInputs(stats, contact) {
  const baserunning = stats.wBsR ?? stats.BsR;
  const running = baserunning == null
    ? [["wSB", fixed(stats.wSB ?? stats.WSB, 2)], ["UBR", fixed(stats.UBR, 2)], ["wGDP", fixed(stats.wGDP, 2)]]
    : [[stats.wBsR == null ? "跑壘分 BsR" : "跑壘分 wBsR", fixed(baserunning, 2)]];
  return [
    ["wRC+", fixed(stats["wRC+"])], ["wOBA", decimal(stats.wOBA)], ["xwOBA", decimal(contact?.xwoba)],
    ["Barrel%", pct(Number.isFinite(contact?.barrel_batted_rate) ? contact.barrel_batted_rate / 100 : null)],
    ["Chase%", pct(Number.isFinite(contact?.oz_swing_percent) ? contact.oz_swing_percent / 100 : null)],
    ["BB%", pct(stats["BB%"])], ["K%", pct(stats["K%"])], ...running,
  ];
}

function pitchingInputs(stats, raw) {
  const percentage = count => pct(Number.isFinite(count) && raw?.battersFaced > 0 ? count / raw.battersFaced : null);
  return [
    ["FIP", fixed(stats.FIP, 2)], ["FIP−", fixed(stats["FIP-"])], ["xFIP", fixed(stats.xFIP, 2)],
    ["xFIP−", fixed(stats["xFIP-"])], ["SIERA", fixed(stats.SIERA, 2)], ["K−BB%", pct(stats["K-BB%"])],
    ["K%", percentage(raw?.strikeOuts)], ["BB%", percentage(raw?.baseOnBalls)],
    ["Stuff+", fixed(stats.sp_stuff)], ["Location+", fixed(stats.sp_location)], ["被強擊率", pct(stats["HardHit%"])],
    ["滾地球率", pct(stats["GB%"])], ["快速球 mph", fixed(stats.pfxvFA ?? stats.pfxvSI ?? stats.vFA ?? stats.vSI)],
  ];
}

function splitTable(splits, role) {
  if (!splits) return "";
  const vs = role.type === "bat" ? "投" : "打";
  const rows = [["左", splits.vl], ["右", splits.vr]].map(([hand, raw]) => {
    const [sum, count] = wobaCounts(raw);
    return ["對" + hand + vs, raw?.[role.fields[role.sample]] ?? "—", count > 0 ? decimal(sum / count) : "—"];
  });
  return table(["左右對位", role.sample, role.type === "bat" ? "wOBA" : "被 wOBA"], rows, role.label + "左右對位");
}

function minorStats(rows, season, role) {
  const levels = rows.filter(row => MINOR_LEVELS[row.level] && row.stat?.[role.fields[role.sample]] > 0);
  if (!levels.length) return "";
  return '<details class="subpanel draft-stat-details"><summary>小聯盟' + role.label + '與換算</summary><div class="stack">'
    + levels.map(({ level, stat }) => {
      const adjusted = season?.minor?.find(row => row.level === level);
      const projected = role.type === "bat" ? "換算 wRC+" : "換算 FIP";
      const value = adjusted ? fixed(role.type === "bat" ? toWrc(adjusted.value) : adjusted.value, role.type === "bat" ? 1 : 2) : "—";
      return '<section><h4>' + MINOR_LEVELS[level] + '</h4>'
        + statGrid(stat, role, role.minorStats, true)
        + '<p class="meta">採用等效 ' + role.sample + ' ' + fixed(adjusted?.effective) + ' · ' + projected + ' ' + value + '</p></section>';
    }).join("") + '</div></details>';
}

function roleStats(raw, advanced, contact, splits, minors, season, role) {
  const recorded = raw?.[role.fields[role.sample]] > 0 || raw?.[role.fields.G] > 0;
  const columns = [...new Set([...role.keyStats, ...role.boardStats])];
  const model = role.type === "bat" ? (advanced || contact ? battingInputs(advanced ?? {}, contact) : [])
    : advanced ? pitchingInputs(advanced, raw) : [];
  const evidence = weightGrid(season, role) + (model.length ? metricGrid(model) : "") + splitTable(splits, role);
  return '<section class="draft-year-section"><h4>MLB ' + role.label + '成績</h4>'
    + (recorded ? statGrid(raw, role, columns) : '<p class="meta">這一季沒有 MLB ' + role.label + '紀錄。</p>')
    + (evidence ? '<h4>' + role.label + '評分依據</h4>' + evidence : "")
    + minorStats(minors, season, role) + '</section>';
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
  const knownRoles = player.roles ?? (player.position === "TWP" ? ["hitting", "pitching"]
    : ["P", "SP", "RP"].includes(player.position) ? ["pitching"] : ["hitting"]);
  const metrics = Object.entries(ROLES).map(([key, role]) => {
    const raw = historical?.[key]?.[id] ?? season?.[key]?.[id];
    const mlb = inputs?.[role.type === "bat" ? "bat" : "pit"]?.[id];
    const annual = player.draftRating?.[role.rating]?.seasons?.find(row => row.year === year);
    const minor = minors?.[key]?.[id] ?? [];
    if (!knownRoles.includes(key) && !raw?.[role.fields[role.sample]] && !minor.length) return "";
    return roleStats(raw, mlb, inputs?.contact?.[id], inputs?.splits?.[key]?.[id], minor,
      knownRoles.includes(key) ? annual : null, role);
  }).join("");
  const il = inputs?.il?.[id];
  const age = inputs?.bat?.[id]?.Age ?? inputs?.pit?.[id]?.Age;
  const factor = FIELDING_YEAR_FACTORS[draftStatYears(archive, forecast).indexOf(year)];
  const tracking = year === archive.season && player.roles ? [
    ...(player.speedObserved ? [["跑速 ft/s", fixed(player.speed)]] : []),
    ...(player.roles.includes("pitching") && player.pitchObserved ? Object.entries(player.pitchMix)
      .sort(([, a], [, b]) => b - a).map(([pitch, share]) => [PITCH_NAMES[pitch] ?? pitch, pct(share / 100)]) : []),
  ] : [];
  return '<div class="draft-year-header"><h3 id="draft-year-heading">' + year + ' 年</h3>'
    + '<span class="meta">MLB 例行賽</span></div>'
    + (loading ? '<p class="meta" role="status">正在載入完整例行賽數據…</p>'
      : !historical ? '<p class="meta">完整排行榜欄位暫無法載入。</p>' : "")
    + metrics + fieldingStats(season?.fielding?.[id], inputs?.field?.[id], forecast?.fielding?.years?.[year]?.[id],
      inputs?.catcher?.[id], inputs?.defense?.[id], factor)
    + (tracking.length ? '<section class="draft-year-section"><h4>Statcast 跑速與球種</h4>' + metricGrid(tracking) + '</section>' : "")
    + '<section class="draft-year-section"><h4>年齡與傷病</h4>'
    + metricGrid([["當年年齡", age ?? "—"], ["傷兵天數", inputs?.il ? il?.days ?? 0 : "—"],
      ["傷兵次數", inputs?.il ? il?.stints ?? 0 : "—"], ["長期傷兵次數", inputs?.il ? il?.long ?? 0 : "—"]]) + '</section>';
}

export function draftPlayerHistory(player, pick, year, archive, forecast, history, loading) {
  const rating = player.draftRating;
  const battingScore = player.roles?.includes("hitting") ? rating?.hitter?.score : null;
  const pitchingScore = player.roles?.includes("pitching") ? rating?.pitcher?.score : null;
  const summary = [positionDisplay(player), Number.isFinite(battingScore) ? "打擊能力 " + fixed(battingScore) : "",
    Number.isFinite(pitchingScore) ? "投球能力 " + fixed(pitchingScore) : "",
    pick ? "本輪選秀 " + fixed(pick.score) : ""].filter(Boolean).join(" · ");
  return '<div class="draft-player-history" data-player="' + player.id + '" data-year="' + year + '">'
    + '<p class="meta">' + summary + '</p>'
    + '<div class="draft-history-years" role="group" aria-label="球季">' + draftStatYears(archive, forecast).map(season =>
      button(season + " 年", "draft-history-year", { cls: "btn-small",
        data: 'data-year="' + season + '" aria-pressed="' + (season === year) + '" aria-controls="draft-season-stats"' })).join("") + '</div>'
    + '<div id="draft-season-stats" class="draft-season-stats" role="region" aria-labelledby="draft-year-heading">'
    + draftYearStats(player, year, archive, forecast, history, loading) + '</div>'
    + (player.defense ? '<details class="subpanel draft-stat-details"><summary>三季加權與本輪評分</summary><div class="stack">'
      + (pick ? scoreParts(pick) : "") + playerAbility(player) + '</div></details>' : "")
    + '<p class="meta">例行賽數據來自 MLB Stats API、FanGraphs 與 Baseball Savant。fWAR 為歷史成績，— 代表資料缺值。</p></div>';
}
