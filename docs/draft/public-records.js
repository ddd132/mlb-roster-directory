import { loadArchive } from "../history-data.js";
import { taipeiTime } from "../mlb.js";
import { OUTCOMES } from "./game.js";
import { button, html, panel, table } from "./view.js";
import { reportBoard, reportLineups, reportPanel, reportPitchers, reportTabs } from "./report-ui.js";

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
  // Public reports use a compact published shape. Adapt it for the shared view only.
  let next = 1;
  const players = {}, box = {};
  const teams = game.teams.map(team => {
    const known = new Map();
    const playerId = name => {
      if (!known.has(name)) { known.set(name, next); players[next] = { name }; box[next++] = { bat: {}, pitch: {}, field: {} }; }
      return known.get(name);
    };
    const hitters = team.bat.map(([name, ...numbers]) => {
      const id = playerId(name);
      box[id].bat = Object.fromEntries(["PA", "AB", "H", "HR", "RBI", "BB", "SO", "SB"].map((key, i) => [key, Number(numbers[i]) || 0]));
      return id;
    });
    const pitching = team.pitch.map(([name, ip, H, R, ER, BB, SO, P, record]) => {
      const id = playerId(name);
      const [whole, part = "0"] = String(ip).split(".");
      box[id].pitch = { O: Number(whole) * 3 + Number(part), H, R, ER, BB, SO, P,
        ...Object.fromEntries(["W", "L", "HLD", "SV", "BS"].map(key => [key, Number(String(record).split(/[／/ ,]+/).includes(key))])) };
      return { id };
    });
    return { name: team.name, starting: team.lineup.map(([position, name]) => ({ id: playerId(name), position })), hitters, pitching, appearances: [] };
  });
  const view = { ...game, teams, box, inning: Math.max(...game.lines.map(line => line.length)), fieldStatsAvailable: false };
  const names = game.teams.map(team => team.name);
  const plays = recordTable({ title: "比賽過程", headers: ["半局", "球員", "事件", "投手", "得分跑者", "當時比分"],
    rows: game.plays.map(([inning, actor, outcome, ...rest]) => [inning, actor, OUTCOMES[outcome] ?? outcome, ...rest]) }, true);
  return '<div class="game-report stack">' + reportBoard(view, names) + reportTabs()
    + reportPanel("key", plays) + reportPanel("lineups", reportLineups(view, { players }, names))
    + reportPanel("pitchers", reportPitchers(view, { players }, names)) + '</div>';
}

function showGame(title, body) {
  dialog.classList.add('daylight-sheet', 'is-report-sheet');
  dialog.innerHTML = '<div class="dialog-top"><h2 id="public-game-title">' + html(title)
    + '</h2><form method="dialog"><button class="draft-modal-close" aria-label="關閉戰報" autofocus><span aria-hidden="true">×</span></button></form></div>' + body;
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

document.addEventListener("click", async event => {
  const action = event.target.closest("button[data-action]");
  if (action?.dataset.action === "report-tab") {
    for (const control of dialog.querySelectorAll('[data-action="report-tab"]')) {
      const active = control === action;
      control.setAttribute("aria-selected", String(active)); control.tabIndex = active ? 0 : -1;
      document.getElementById(control.getAttribute("aria-controls")).hidden = !active;
    }
    return;
  }
  if (action?.dataset.action === "report-team") {
    for (const control of dialog.querySelectorAll('[data-action="report-team"]')) control.setAttribute("aria-pressed", String(control === action));
    for (const section of dialog.querySelectorAll('[data-report-team]')) section.hidden = section.dataset.reportTeam !== action.dataset.side;
    return;
  }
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

dialog.addEventListener("keydown", event => {
  const current = event.target.closest('[role="tab"]');
  if (!current || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const buttons = [...current.parentElement.querySelectorAll('[role="tab"]')];
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (buttons.indexOf(current) + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
  event.preventDefault(); buttons[next].focus(); buttons[next].click();
});
