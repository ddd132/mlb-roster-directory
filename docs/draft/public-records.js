import { loadArchive } from "../history-data.js";
import { taipeiTime } from "../mlb.js";
import { OUTCOMES } from "./game.js";
import { button, html, panel, table } from "./view.js";

const folder = new URL("../data/public-records/", import.meta.url);
const content = document.getElementById("public-records");
const dialog = document.getElementById("public-game-dialog");
const query = new URL(location.href).searchParams;
const id = query.get("record");
const labels = { season: "31 隊擴編聯賽", arena: "32 隊擂台", duel: "雙隊對戰", ranked: "排位賽" };
const value = cell => html(cell == null || cell === "" ? "—" : cell);
const dateText = date => date ? taipeiTime(date).date : "";
const byline = record => record.publisher ? " · " + html(record.publisher) + "發布" : "";
let gameReports;

function recordList(records) {
  const links = records.map(record => '<li><a class="public-record-card" href="?record=' + encodeURIComponent(record.id) + '">'
    + '<span class="meta">' + html(labels[record.kind] ?? "模擬紀錄") + ' · ' + dateText(record.date) + byline(record) + '</span>'
    + '<strong>' + html(record.title) + '</strong><span>' + html(record.subtitle) + '</span></a></li>').join("");
  return '<section class="scoreboard"><h1>公開戰績</h1></section>'
    + (links ? '<ul class="public-record-list" aria-label="模擬紀錄">' + links + '</ul>'
      : '<p class="empty-panel">目前沒有公開戰績。</p>');
}

function recordTable({ title, headers, rows }, opened = false) {
  if (!rows.length) return "";
  return '<details class="panel public-record-section"' + (opened ? ' open' : '') + '><summary>' + html(title) + '</summary>'
    + table(headers, rows.map(row => row.map(value)), title) + '</details>';
}

function rosterSection(record, { title, headers, rows }) {
  const byClub = new Map();
  for (const [club, ...player] of rows) {
    if (!byClub.has(club)) byClub.set(club, []);
    byClub.get(club).push(player);
  }
  const clubs = [...byClub];
  const selected = record.rosters?.findIndex(card => card.id === query.get("team"));
  const first = clubs[selected] ?? clubs[0];
  const body = [first, ...clubs.filter(club => club !== first)].map(([club, players], i) =>
    '<details class="subpanel public-record-section"' + (i === 0 ? ' open' : '') + '><summary>' + html(club)
    + '</summary>' + table(headers.slice(1), players.map(row => row.map(value)), club + " " + title) + '</details>').join("");
  return panel(title, body, "public-roster-panel");
}

function gameList(matches) {
  if (!matches?.rows.length) return "";
  const columns = Object.fromEntries(matches.headers.map((header, index) => [header, index]));
  const games = new Map();
  for (const row of matches.rows) {
    const club = row[columns["球隊"]];
    if (!games.has(club)) games.set(club, []);
    games.get(club).push(row);
  }
  return panel("逐場戰報", [...games].map(([club, rows], index) =>
    '<details class="subpanel public-record-section"' + (index === 0 ? ' open' : '') + '><summary>' + html(club)
    + ' · ' + rows.length + ' 場</summary><ul class="public-game-list">' + rows.map(row => {
      const cell = column => value(row[columns[column]]);
      const key = row.at(-1);
      return '<li><div><strong>' + cell("對手") + '</strong><p class="meta">' + cell("日期") + ' · ' + cell("階段")
        + ' · ' + cell("主客") + '</p></div><span class="public-game-score">' + cell("勝敗") + ' '
        + cell("得分") + '–' + cell("失分") + '</span>' + (key == null ? '<small class="meta">比分紀錄</small>'
          : button("查看戰報", "public-game", { cls: "btn-small", data: 'data-game="' + html(key) + '" aria-haspopup="dialog"' }))
        + '</li>';
    }).join("") + '</ul></details>').join(""));
}

function recordPage(record) {
  const roster = record.tables.find(sheet => sheet.title === "40 人名單" && sheet.rows.length);
  const stats = record.tables.filter(sheet => sheet !== roster);
  const challenges = (record.rosters ?? []).map(card =>
    '<a class="btn btn-primary btn-small" href="draft-game.html?challenge=' + encodeURIComponent(card.id)
    + '#arena">挑戰 ' + html(card.name) + '</a>').join("");
  return '<div class="buttons"><a class="btn btn-small" href="draft-records.html">返回公開戰績</a>'
    + button("複製分享連結", "public-copy", { cls: "btn-small" }) + '<span id="public-copy-status" class="meta" role="status"></span></div>'
    + '<section class="scoreboard public-record-scoreboard"><p class="meta">' + html(labels[record.kind] ?? "模擬紀錄") + byline(record) + '</p>'
    + '<h1>' + html(record.title) + '</h1><p>' + html(record.subtitle) + '</p>'
    + (record.champion ? '<p><strong>冠軍</strong> ' + html(record.champion) + '</p>' : '') + '</section>'
    + (challenges ? '<div class="buttons">' + challenges + '</div>' : '')
    + (roster ? rosterSection(record, roster) : '')
    + stats.map((sheet, index) => recordTable(sheet, !roster && index === 0)).join("") + gameList(record.matches);
}

function renderGame(game) {
  const innings = Math.max(...game.lines.map(line => line.length));
  const score = table(["球隊", ...Array.from({ length: innings }, (_, i) => i + 1), "總分"], game.teams.map((team, side) =>
    [html(team.name), ...Array.from({ length: innings }, (_, i) => value(game.lines[side][i])), value(game.score[side])]), "逐局比分");
  const players = game.teams.map(team => '<section class="stack"><h3>' + html(team.name) + '</h3>'
    + table(["守位", "先發打者"], team.lineup.map(row => row.map(value)), team.name + "先發打序")
    + table(["打者", "PA", "AB", "H", "HR", "RBI", "BB", "SO", "SB"], team.bat.map(row => row.map(value)), team.name + "打擊成績")
    + table(["投手", "IP", "H", "R", "ER", "BB", "SO", "球數", "紀錄"], team.pitch.map(row => row.map(value)), team.name + "投球成績")
    + '</section>').join("");
  const plays = recordTable({ title: "比賽過程", headers: ["半局", "球員", "事件", "投手", "得分跑者", "當時比分"],
    rows: game.plays.map(([inning, actor, outcome, ...rest]) => [inning, actor, OUTCOMES[outcome] ?? outcome, ...rest]) });
  return '<div class="stack">' + score + players + plays + '</div>';
}

function showGame(title, body) {
  dialog.innerHTML = '<div class="dialog-top"><h2 id="public-game-title">' + html(title)
    + '</h2><form method="dialog"><button class="btn btn-small" autofocus>關閉</button></form></div>' + body;
  if (!dialog.open) dialog.showModal();
  else dialog.querySelector("button").focus({ preventScroll: true });
  dialog.scrollTop = 0;
}

async function openGame(key) {
  showGame("逐場戰報", '<p role="status">正在載入比賽紀錄…</p>');
  const loading = dialog.querySelector("[role=status]");
  try {
    gameReports ??= loadArchive(new URL(id + "-games.json.gz", folder)).catch(error => {
      gameReports = null;
      throw error;
    });
    const game = (await gameReports)[key];
    if (!game) throw new Error("找不到這場戰報");
    if (dialog.open && loading.isConnected) showGame(game.teams.map(team => team.name).join(" 對 "), renderGame(game));
  } catch {
    if (dialog.open && loading.isConnected) showGame("逐場戰報", '<p>目前無法讀取戰報。請稍後再試。</p>');
  }
}

async function openRecords() {
  try {
    if (id == null) {
      content.innerHTML = recordList(await loadArchive(new URL("index.json", folder)));
      return;
    }
    if (!/^[0-9a-f]{24}$/.test(id)) throw new Error("無效的戰績編號");
    const record = await loadArchive(new URL(id + ".json.gz", folder));
    content.innerHTML = recordPage(record);
    document.title = record.title + "｜公開戰績";
  } catch {
    content.innerHTML = panel("公開戰績", '<p>目前無法載入紀錄。</p>'
      + '<p><a href="draft-records.html">查看公開戰績清單</a></p>');
  }
}

content.addEventListener("click", async event => {
  const action = event.target.closest("button[data-action]");
  if (action?.dataset.action === "public-game") return openGame(action.dataset.game);
  if (action?.dataset.action !== "public-copy") return;
  const status = document.getElementById("public-copy-status");
  try {
    await navigator.clipboard.writeText(location.href);
    status.textContent = "已複製連結";
  } catch {
    const input = document.createElement("input");
    input.value = location.href;
    input.readOnly = true;
    input.setAttribute("aria-label", "公開戰績連結");
    status.replaceChildren(input);
    input.select();
  }
});

void openRecords();
