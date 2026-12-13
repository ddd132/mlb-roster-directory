import { withHomePark } from "./league-schedule.js";
import { taipeiTime } from "../mlb.js";
import { addGameTotals, BAT_KEYS, blankStats, fieldTotals, PITCH_KEYS, rates } from "./box-score.js";
import { isLegacyReserve } from "./callups.js";
import { standings } from "./expansion.js";
import { ROUNDS, postseasonGames } from "./league-playoffs.js";
import { gameId } from "./league-progress.js";
import { ARENA_RIVAL } from "./league-schedule.js";
import { seasonReview } from "./season-review.js";
import { decodeGameRecord, loadAnalysis, loadGameRecord } from "./storage.js";
import { html, panel, pct, table } from "./view.js";
import { playerWar, warEnvironment } from "./war.js";
import { makeZip } from "./zip.js";

const battingColumns = [...BAT_KEYS.slice(0, 4), "AVG", "OBP", "SLG", "OPS", ...BAT_KEYS.slice(4), "野手 WAR"];
const pitchingColumns = ["G", "GS", "IP", "ERA", "WHIP", "RA9", ...PITCH_KEYS.filter(key => !["G", "GS", "O"].includes(key)), "投手 WAR"];
const regular = "例行賽";
const postseason = "季後賽";
const clock = value => {
  const time = taipeiTime(value);
  return time.date + " " + time.clock;
};
const day = value => taipeiTime(value).date.replaceAll(".", "-");
const round = (value, digits) => Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
const display = value => html(value ?? "—");
const dataTable = (title, headers, rows) => ({ title, headers, rows });

function csv({ headers, rows }) {
  const field = value => {
    const text = typeof value === "string" && /^(?:\s*[=+@-]|[\t\r\n])/.test(value) ? "'" + value : String(value ?? "");
    return '"' + text.replaceAll('"', '""') + '"';
  };
  return "\ufeff" + [headers, ...rows].map(row => row.map(field).join(",")).join("\r\n") + "\r\n";
}

const reportTable = ({ title, headers, rows }) => rows.length ? panel(title, table(headers, rows.map(row => row.map(display)), title)) : "";

function reportPage(title, subtitle, body) {
  return '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
    + '<title>' + html(title) + '</title><style>'
    + 'body{margin:0;background:#edf2f7;color:#172b40;font:16px/1.55 system-ui,sans-serif}'
    + 'main{width:min(1100px,calc(100% - 24px));margin:1rem auto 2rem;overflow-wrap:anywhere}'
    + 'header,.panel{box-sizing:border-box;margin-bottom:1rem;padding:1rem;background:white;border:1px solid #d6e0ea;border-radius:.7rem}'
    + 'header{background:#142942;color:white}header p{margin-bottom:0}h1,h2,h3{line-height:1.3;margin:0 0 .65rem}'
    + 'h1{font-size:1.65rem}h2{font-size:1.25rem}h3{font-size:1rem}.meta{color:#465e73}'
    + '.table-wrap{width:100%;overflow-x:auto}table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}'
    + 'th,td{text-align:left;padding:.42rem .55rem;white-space:nowrap;border-bottom:1px solid #dae4ed}'
    + 'th{background:#eaf1f8}tbody tr:nth-child(even){background:#f5f8fb}ul{padding-left:1.35rem}'
    + 'thead{--layer:3}thead th{position:sticky;top:0;z-index:2}tbody tr{background:white}'
    + 'tr>:first-child,[aria-label^="球員"] tr>:nth-child(-n+3){position:sticky;left:0;z-index:var(--layer,1);box-shadow:inset -1px 0 rgba(0,0,0,.09),4px 0 8px -4px rgba(0,0,0,.12)}'
    + 'tbody td:first-child,[aria-label^="球員"] tbody td:nth-child(-n+3){background:inherit}'
    + '[aria-label^="球員"]{--stage:76px;--club:150px}'
    + '[aria-label^="球員"] tr>:nth-child(-n+2){box-sizing:border-box;width:var(--stage);min-width:var(--stage);box-shadow:none;white-space:normal}'
    + '[aria-label^="球員"] tr>:nth-child(2){left:var(--stage);width:var(--club);min-width:var(--club)}'
    + '[aria-label^="球員"] tr>:nth-child(3){left:calc(var(--stage) + var(--club))}'
    + '@media screen and (max-width:640px){tr>:first-child{box-sizing:border-box;max-width:140px;padding-inline:5px;white-space:normal;word-break:keep-all;overflow-wrap:break-word}'
    + '[aria-label^="球員"]{--stage:44px;--club:64px}'
    + '[aria-label^="球員"] tr>:nth-child(-n+2){padding-inline:3px;font-size:12px;word-break:normal;overflow-wrap:anywhere}'
    + '[aria-label^="球員"] tr>:nth-child(3){box-sizing:border-box;width:132px;min-width:132px;padding-inline:5px;white-space:normal}}'
    + '@media print{body{background:white}main{width:100%}header{color:#172b40;background:white}table{font-size:9pt}}'
    + '</style></head><body><main><header><h1>' + html(title) + '</h1><p>' + html(subtitle) + '</p></header>' + body + '</main></body></html>';
}

function filename(value, date) {
  const label = value.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").trim().slice(0, 64);
  return (label || "MLB 模擬結果") + " " + day(date) + ".zip";
}

function getClubs(save, plan) {
  if (!save.league) return save.rosters.map((ids, id) => ({ ids, id, name: id === 0 ? save.name : save.aiName }));
  const clubs = [{ ...plan.teams[0], name: plan.teams[0].shortNameZh }];
  if (save.league.rival) clubs.push({ ...plan.teams[ARENA_RIVAL], name: plan.teams[ARENA_RIVAL].shortNameZh });
  return clubs;
}

function collectGames(save, clubs, name) {
  const reports = new Map();
  const matches = [];
  for (const club of clubs) {
    if (!save.league && club.id !== 0) continue;
    const rival = club.id === ARENA_RIVAL && save.league?.rival;
    for (const [isPost, games] of [[false, rival ? rival.played : save.played],
      [true, rival ? rival.postGames : save.league?.postGames ?? []]]) {
      for (const row of games) {
        const key = row.reportKey ?? row.number;
        const label = gameId({ ...row, postseason: isPost });
        if (!reports.has(key)) {
          const prefix = club.id === ARENA_RIVAL ? "第31隊-" : "";
          reports.set(key, { path: "逐場戰報/" + prefix + label + ".json", isPost });
        }
        matches.push({ key, club, stage: isPost ? ROUNDS[row.round] ?? postseason : regular, label, row,
          opponent: name(save.league ? row.opponent : 1) });
      }
    }
  }
  return { reports, matches };
}

function playerTables(save, pool, plan, clubs, postTotals) {
  const prefix = ["階段", "球隊", "球員", "球員 ID"];
  const bat = dataTable("球員打擊成績", [...prefix, ...battingColumns], []);
  const pitch = dataTable("球員投球成績", [...prefix, ...pitchingColumns], []);
  const field = dataTable("球員守備成績", [...prefix, "守位", "GS", "守備機會", "失誤", "OAA", "DRS", "總 WAR"], []);
  const team = dataTable("球隊投打守成績", ["階段", "球隊", "得分", "失分", "PA", "AVG", "OBP", "SLG", "OPS", "HR",
    "IP", "ERA", "WHIP", "失誤", "OAA", "DRS"], []);
  const env = warEnvironment(save, pool, plan);
  for (const club of clubs) {
    const rival = club.id === ARENA_RIVAL && save.league?.rival;
    const played = rival ? rival.played : save.played;
    const totals = rival ? rival.totals : save.totals;
    const ids = new Set(club.ids);
    const side = save.league ? 0 : club.id;
    for (const row of played) for (const [id] of row.statuses?.[side] ?? []) ids.add(id);
    const post = postTotals.get(club.id) ?? {};
    for (const [period, group, players] of [[regular, totals, ids], [postseason, post, Object.keys(post).map(Number)]]) {
      const teamStats = blankStats();
      for (const id of players) {
        const player = pool.players[id];
        if (!player || isLegacyReserve(id)) continue;
        const stats = group[id] ?? blankStats();
        const { bat: batting, pitch: pitching } = stats;
        for (const key of BAT_KEYS) teamStats.bat[key] += batting[key] ?? 0;
        for (const key of PITCH_KEYS) teamStats.pitch[key] += pitching[key] ?? 0;
        const war = period === regular ? playerWar(stats, player, env, club.id) : null;
        const base = [period, club.name, player.name, id];
        if (player.roles.includes("hitting") || batting.PA > 0) {
          const line = rates(batting, "bat");
          bat.rows.push([...base, ...battingColumns.map(key => key === "野手 WAR" ? round(war?.bat, 1)
            : ["AVG", "OBP", "SLG", "OPS"].includes(key) ? round(line[key], 3) : line[key])]);
        }
        if (player.roles.includes("pitching") || pitching.G > 0) {
          const line = rates(pitching, "pitch");
          pitch.rows.push([...base, ...pitchingColumns.map(key => key === "投手 WAR" ? round(war?.pitch, 1)
            : ["ERA", "WHIP", "RA9"].includes(key) ? round(line[key], 2) : line[key])]);
        }
        const positions = Object.keys(stats.field).filter(pos => pos !== "DH");
        if (positions.length) {
          const line = fieldTotals(stats.field);
          teamStats.field[id] = line;
          field.rows.push([...base, positions.join("／"), line.GS, line.Plays, line.E, round(line.OAA, 1), round(line.DRS, 1), round(war?.total, 1)]);
        }
      }
      if (period === regular || players.length) {
        const offense = rates(teamStats.bat, "bat"), defense = rates(teamStats.pitch, "pitch");
        const fielders = Object.values(teamStats.field);
        const sum = key => fielders.some(line => line[key] != null) ? fielders.reduce((total, line) => total + (line[key] ?? 0), 0) : null;
        team.rows.push([period, club.name, offense.R, defense.R, offense.PA,
          ...["AVG", "OBP", "SLG", "OPS"].map(key => round(offense[key], 3)), offense.HR, defense.IP,
          round(defense.ERA, 2), round(defense.WHIP, 2), sum("E") ?? 0, round(sum("OAA"), 1), round(sum("DRS"), 1)]);
      }
    }
  }
  return { team, players: [bat, pitch, field] };
}

export async function exportSeason(save, pool, plan, { forecast = null, progress = () => true,
  readGame = loadGameRecord, readAnalysis = loadAnalysis, date = new Date() } = {}) {
  save = withHomePark(save);
  const park = save.expansion?.homePark;
  const clubs = getClubs(save, plan);
  const teamNames = plan ? Object.fromEntries(Object.values(plan.teams).map(team => [team.id, team.shortNameZh]))
    : Object.fromEntries(clubs.map(team => [team.id, team.name]));
  const name = id => teamNames[id] ?? "—";
  const { reports, matches } = collectGames(save, clubs, name);
  const zip = makeZip(date);
  const savedReports = new Map(), analyses = {}, missing = [], postTotals = new Map();
  const clubIds = new Set(clubs.map(club => club.id));
  let imported = 0;
  if (progress(imported, reports.size) === false) return null;
  for (const [key, { path, isPost }] of reports) {
    const [stored, analysis] = await Promise.all([readGame(save.id, key), readAnalysis(save.id, key)]);
    if (stored) {
      zip.add(path, stored.content ?? stored);
      savedReports.set(key, path);
      if (analysis != null) analyses[key] = analysis;
      if (isPost) {
        const game = await decodeGameRecord(stored);
        game.league?.ids.forEach((id, side) => {
          if (!clubIds.has(id)) return;
          postTotals.set(id, addGameTotals(postTotals.get(id) ?? {}, game, game.teams[side].appearances.map(row => row.id)));
        });
      }
    } else missing.push(key);
    if (progress(++imported, reports.size) === false) return null;
  }

  const ranking = save.league ? standings(save.league.records) : save.records.map((row, id) => ({ ...row, id })).sort((a, b) => b.w - a.w);
  const league = dataTable("球隊例行賽戰績", ["名次", "球隊", "勝", "敗", "勝率", "得分", "失分", "得失分差"], ranking.map((row, i) =>
    [i + 1, name(row.id), row.w, row.l, pct(row.w / Math.max(1, row.w + row.l), 2), row.r, row.ra, row.r - row.ra]));
  const bracket = dataTable("季後賽系列賽", ["輪次", "球隊一", "球隊二", "球隊一勝", "球隊二勝", "晉級或奪冠"],
    (save.league?.post ? postseasonGames(save.league.post) : []).map(series =>
      [ROUNDS[series.round], ...series.clubs.map(name), ...series.wins, series.winner == null ? "進行中" : name(series.winner)]));
  const calendar = dataTable("逐場戰績", ["球隊", "階段", "場次", "日期", "對手", "主客", "得分", "失分", "勝敗", "局數", "戰報檔案"],
    matches.map(({ key, club, stage, label, row, opponent }) =>
      [club.name, stage, label, row.date, opponent, row.home === 0 ? "主場" : "客場", ...row.score, row.winner === 0 ? "勝" : "敗",
        row.inning, savedReports.get(key)]));
  const stats = playerTables(save, pool, plan, clubs, postTotals);
  for (const data of [league, stats.team, bracket, calendar, ...stats.players]) {
    if (data.rows.length) zip.add(data.title + ".csv", csv(data));
  }
  const champion = save.league?.post?.champion;
  const title = "球季報告 · " + clubs.map(club => club.name).join("／");
  const subtitle = save.year + " 年球季 · 例行賽 " + save.played.length + " / 162 場"
    + " · " + (save.phase === "complete" ? "已完成" : "進行中") + " · 存檔 " + clock(save.updatedAt);
  const notes = (park ? '<p>主場 · ' + html(park.name) + ' · 得分 PF ' + park.runs + ' · 全壘打 PF ' + park.hr + ' · 安打 PF ' + park.hits + '</p>' : "")
    + (champion != null ? '<p><strong>冠軍</strong> ' + html(name(champion)) + '</p>' : "")
    + '<p>已打包 ' + savedReports.size + ' 場逐球戰報。' + (save.arena ? "擂台交手共用同一份戰報檔。" : "")
    + (missing.length ? '有 ' + missing.length + ' 場舊戰報未留存，比分保留於逐場戰績。' : "") + '</p>';
  const collapsed = data => data.rows.length ? '<details class="panel"><summary>' + html(data.title)
    + '</summary>' + table(data.headers, data.rows.map(row => row.map(display)), data.title) + '</details>' : "";
  zip.add("球季報告.html", reportPage(title, subtitle, panel("戰報", notes) + reportTable(league) + reportTable(stats.team)
    + seasonReview(save) + reportTable(bracket) + [...stats.players, calendar].map(collapsed).join("")));
  const players = Object.fromEntries(Object.values(pool.players).map(({ id, name, position, originalId }) =>
    [id, { name, position, originalId }]));
  zip.add("球季原始資料.json", JSON.stringify({ format: 1, exportedAt: date.toISOString(), teams: teamNames, players, save, forecast,
    reports: Object.fromEntries(savedReports), missingReports: missing, analyses }));
  return { blob: zip.blob(), name: filename(save.year + " " + clubs.map(club => club.name).join(" 對 ") + " 球季結果", date),
    reportCount: savedReports.size, missing: missing.length };
}

export function exportRanked(result, date = new Date()) {
  const zip = makeZip(date);
  const list = dataTable("排位排行榜", ["名次", "陣容", "陣容 ID", "排位分", "勝率", "得分", "失分", "OPS", "盜壘 SB", "ERA", "FIP", "DRS"],
    result.table.map((row, i) => [i + 1, row.name, row.id, Math.round(row.points), pct(row.winRate, 2),
      round(row.RS, 1), round(row.RA, 1), round(row.OPS, 3), round(row.SB, 1), round(row.ERA, 2), round(row.FIP, 2), round(row.DRS, 1)]));
  const pairs = dataTable("兩隊交手戰績", ["第一隊", "第一隊 ID", "第二隊", "第二隊 ID", "第一隊勝場", "第二隊勝場", "第一隊勝率"],
    result.table.flatMap((a, index) => result.table.slice(index + 1).map(b => {
      const wins = result.matchups[a.index][b.index], losses = result.matchups[b.index][a.index];
      return [a.name, a.id, b.name, b.id, wins, losses, wins + losses ? pct(wins / (wins + losses), 2) : null];
    })));
  for (const sheet of [list, pairs]) zip.add(sheet.title + ".csv", csv(sheet));
  zip.add("排位報告.html", reportPage("排位賽結果", result.count.toLocaleString("zh-TW") + " 個球季 · "
    + result.table.length + " 支陣容 · " + clock(result.date), reportTable(list) + reportTable(pairs)));
  zip.add("排位原始資料.json", JSON.stringify(result));
  return { blob: zip.blob(), name: filename("排位賽 " + result.count + " 季結果", date) };
}
