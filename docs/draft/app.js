import { applyRoster, bindRosterEdit } from "./roster-edit.js";
import { settingsPanel, settingsSummary } from "./basic-settings.js";
import { fetchLiveRoster, fetchPerson, fetchSnapshot, normalizePerson, readLastRoster, rememberRoster } from "../mlb.js";
import { loadArchive } from "../history-data.js";
import { advanceSeason } from "./box-score.js";
import { arenaSave, exportRosterCard, importRosterCard, MAX_ROSTER_NAME_LENGTH, parseRosterCards,
  pendingLineup, rosterCard, rosterHistory, rosterReplaySource } from "./arena.js";
import { arenaCardView } from "./arena-view.js";
import { automaticLineup, draftRound, leagueLineup, makeSchedule, makeSeed, manualDesignatedHitter, matchText, newSave, pickRound,
  replaySeason, rosterCanBat, validateLineup } from "./draft.js";
import { availableList, depthSheet, draftView, home, lineupView, rosterView, roundReceipt, saveDescription } from "./draft-view.js";
import { draftPlayerHistory, draftStatYears, draftYearStats } from "./draft-player-view.js";
import { createLeague, LEAGUE_VERSION, startLeague } from "./expansion.js";
import { canField, withFielding } from "./fielding.js";
import { warEnvironment } from "./war.js";
import { FORECAST_VERSION } from "./forecast-talent.js";
import { forecastView } from "./forecast-view.js";
import { DEFAULT_LEADER_METRIC, leagueLeaderResults, newLeaderFilters } from "./league-leaders.js";
import { clubPlayerStats, clubReportStats, gameId, leagueBatchComplete, leagueBatchGoal, leagueWeeks } from "./league-progress.js";
import { ARENA_RIVAL, leagueOptions, withHomePark } from "./league-schedule.js";
import { leagueDashboard, leagueForecastView, leagueMonthReport, leagueOpening, leagueReport, openingRosterEditor } from "./league-view.js";
import { VERSION, makePool, validateSnapshot, withBaserunning } from "./model.js";
import { RATING_VERSION, withRatings } from "./rating.js";
import { RANKED_COUNTS, rankedRosterKey } from "./ranked.js";
import { rankedPair, rankedView, updateRankedSort } from "./ranked-view.js";
import { DEFAULT_PLAYER_SORT, analysisView, drawWins, gameProgress, halfEvents, individualGame, playerTable, playersView, reportAnalysis,
  reportView, seasonPlayer, seasonView, updateSchedule } from "./season-view.js";
import { deleteRoster, updateRoster, deleteSave, listArenaResults, listRosters, listSaves, loadAnalysis, loadGame, loadPool, loadRankedResult, loadSave, renameRoster,
  saveAnalysis, saveRankedResult, storeRosters, writeSave } from "./storage.js";
import { activeTabs, button, comparison, html, labelFor, panel, positionDisplay } from "./view.js";

const content = document.getElementById("game-content");
const message = document.getElementById("game-message");
const dialog = document.getElementById("game-dialog");
const draftStatsDialog = document.getElementById("draft-stats-dialog");
const dataFile = new URL("../data/draft-stats.json.gz", import.meta.url);
const forecastFile = new URL("../data/draft-forecast.json.gz", import.meta.url);
const expansionFile = new URL("../data/draft-expansion.json.gz", import.meta.url);
const fieldingFile = new URL("../data/draft-fielding.json.gz", import.meta.url);
const draftPlayerStatsFile = new URL("../data/draft-player-stats.json.gz", import.meta.url);
const playerDirectoryFile = new URL("../data/player-search.json.gz", import.meta.url);
const publicRecordsFile = new URL("../data/public-records/index.json", import.meta.url);
const page = {
  view: "home", search: "", position: "", selected: new Set(), round: null, month: "all", analysisSide: 0,
  filters: { team: "all", type: "bat", search: "", sort: DEFAULT_PLAYER_SORT.bat }, leaders: newLeaderFilters(), running: false, pausing: false,
  half: "", event: null, why: null, calculating: false, game: null, busy: false, refreshing: false, seed: makeSeed(),
  forecast: null, forecasting: false, forecastSection: "regular", forecastSide: 0, forecastGame: 1,
  hand: "right", weekKey: "", leagueSection: "games", statScope: "regular", leagueStats: null, weekRanks: null,
  statClub: 0, rosterId: "", rosterTab: "", rankedResult: null, rankedRun: null, rankedSort: "points",
  homeMode: "league", reportTab: "key", reportSide: 0, screenSections: {},
};
let opening = defaultOpening(), arenaOpening = defaultOpening("我的挑戰者");
let archive, forecastArchive, snapshot, save, pool, schedule, worker, leaguePlan;
let historicalStats, draftStatsRequest, activeDraftStatsPlayer, rosterCardPool;
let saves = [], historyIndex = rosterHistory([], []);
let publicCards = [];
let rosterCheck, checkedRosterAt = 0, rosterIsLive = false;
const tasks = new Map();
let jobId = 0;

function announce(value, kind = "info") {
  message.textContent = value;
  message.dataset.kind = kind;
  message.hidden = !value;
}

function resetDraft() {
  page.round = save.phase === "draft" ? draftRound(save, pool) : null;
  page.selected = new Set();
  page.search = "";
  page.position = "";
}

function activeYear() {
  return save?.year ?? archive?.season ?? 2026;
}

function setRoute() {
  const url = new URL(location.href);
  url.searchParams.delete("challenge");
  if (page.rosterId) url.searchParams.set("roster", page.rosterId);
  else url.searchParams.delete("roster");
  if (["home", "roster", "ranked"].includes(page.view)) {
    url.searchParams.delete("save");
    url.hash = page.view === "ranked" ? "ranked" : "";
  } else {
    url.searchParams.set("save", save.id);
    const leagueView = { leaders: "leaders", stats: "players", rival: "rival" }[page.leagueSection];
    const activeView = page.view === "season" && leaguePlan ? leagueView ?? "season" : page.view;
    url.hash = page.view === "report" ? "game-" + page.gameKey + (page.event ? "-event-" + page.event : "") : activeView;
  }
  history.replaceState(null, "", url);
}

function findRoster(id) {
  const canonical = historyIndex.idFor(id);
  return historyIndex.groups.find(group => group.card.id === canonical);
}

async function loadPublicRosters() {
  const records = await loadArchive(publicRecordsFile);
  const known = new Map();
  const add = (record, card) => {
    if (card && !known.has(card.id)) known.set(card.id, { ...card, published: true, recordId: record.id, publisher: record.publisher });
  };
  // Prefer the season exported by the team itself when it also appears as a visiting rival.
  for (const record of records) add(record, record.rosters?.[0]);
  for (const record of records) for (const card of record.rosters?.slice(1) ?? []) add(record, card);
  publicCards = [...known.values()];
}

function render() {
  const settings = document.querySelector(".header-actions [data-action=basic-settings]");
  settings.hidden = page.view !== "home" && (!save?.expansion || ["roster", "ranked", "report"].includes(page.view));
  settings.disabled = page.running;
  const previous = document.body.dataset.gameView;
  document.body.dataset.gameView = page.view;
  if (page.view !== "report" && dialog.classList.contains("is-report-sheet")) {
    dialog.classList.remove("is-report-sheet");
    if (dialog.open) dialog.close();
  }
  if (page.view === "home") {
    content.innerHTML = home({ snapshot, archive, history: historyIndex, seed: page.seed,
      ready: Boolean(snapshot && archive), refreshing: page.refreshing, publicCards, mode: page.homeMode });
    document.getElementById("new-game").elements.name.value = opening.name;
    updateOpeningOptions();
    document.getElementById("new-arena").elements.name.value = arenaOpening.name;
    updateArenaOptions(document.getElementById("new-arena"));
    return;
  }
  if (page.view === "roster") {
    content.innerHTML = rosterView(findRoster(page.rosterId), historyIndex.groups.map(group => group.card), page.rosterTab,
      Boolean(snapshot && archive), publicCards);
    return;
  }
  if (page.view === "ranked") {
    const cards = historyIndex.groups.map(group => group.card);
    content.innerHTML = rankedView({ cards, ready: Boolean(snapshot && archive), result: page.rankedResult,
      run: page.rankedRun, rosterKey: rankedRosterKey(cards), sort: page.rankedSort });
    return;
  }
  const views = {
    draft: () => draftView(save, pool, page.round, page),
    lineup: () => leaguePlan ? leagueOpening(save, leaguePlan.pool, leaguePlan, page.hand, page.screenSections.opening)
      : lineupView(save, pool, schedule, page.screenSections.duel),
    forecast: () => leaguePlan ? leagueForecastView(save, leaguePlan, page) : forecastView(save, pool, page),
    season: () => leaguePlan ? leagueSeasonView() : seasonView(save, pool, schedule, page),
    analysis: () => analysisView(save, pool, page.analysisSide),
    players: () => playersView(save, pool, page.filters),
    report: () => page.game.league ? leagueReport(page.game, save, leaguePlan.pool, leaguePlan, page) : reportView(page.game, save, pool, page),
  };
  const back = page.rosterId ? '<div class="buttons">' + button("返回陣容紀錄", "back-roster", { cls: "btn-small" }) + '</div>' : "";
  if (page.view === "report") {
    if (!["season", "report"].includes(previous)) {
      content.innerHTML = back + activeTabs(save, "season") + views.season();
      drawWins(save.played);
    }
    showModal("單場戰報 · " + (page.game.postseason ? "季後賽" : "例行賽"), views.report(), "關閉", false, "report");
    dialog.scrollTop = 0;
    return;
  }
  content.innerHTML = back + activeTabs(save, page.view) + views[page.view]();
  if (page.view === "season") drawWins(save.played);
}

function selectedLeagueWeek(weeks, key = page.weekKey) {
  return weeks.find(week => week.key === key) ?? weeks.at(-1);
}

function leagueStatsView() {
  const report = page.statScope === "regular" ? undefined : page.leagueStats ?? { totals: {}, played: [] };
  const rival = page.statClub === ARENA_RIVAL ? save.league.rival : null;
  const club = leaguePlan.teams[page.statClub];
  const source = rival ? { ...save, name: club.shortNameZh, rosters: [club.ids, []], played: rival.played, totals: rival.totals }
    : save.arena ? { ...save, name: club.shortNameZh } : save;
  return { ...clubPlayerStats(source, report), clubId: page.statClub, warEnv: warEnvironment(save, leaguePlan.pool, leaguePlan) };
}

function statsLabel() {
  if (page.statScope === "regular") return "例行賽累計";
  if (page.statScope === "post") return "季後賽累計";
  return selectedLeagueWeek(leagueWeeks(save, leaguePlan.playerSchedule)).label;
}

function leagueSeasonView() {
  const weeks = leagueWeeks(save, leaguePlan.playerSchedule);
  const stats = page.leagueSection === "stats" ? leagueStatsView() : null;
  return leagueDashboard(save, leaguePlan.pool, leaguePlan, page, weeks, selectedLeagueWeek(weeks), stats);
}

function refreshLeaderResults() {
  const results = document.getElementById("league-leader-results");
  if (results) results.innerHTML = leagueLeaderResults(save, leaguePlan, page.leaders, page.running);
}

async function readWeekSection(section, weekKey = page.weekKey, scope = page.statScope) {
  const week = selectedLeagueWeek(leagueWeeks(save, leaguePlan.playerSchedule), weekKey);
  const id = save.id;
  if (section === "stats") {
    const rival = page.statClub === ARENA_RIVAL ? save.league.rival : null;
    if (rival && scope === "post") page.leagueStats = { totals: rival.postTotals, played: rival.postGames };
    else {
      const rows = scope === "regular" ? [] : scope === "post" ? save.league.postGames : rival
        ? [...rival.played, ...rival.postGames].filter(row => week.results.some(game => game.date === row.date)) : week.results;
      const games = await Promise.all(rows.map(row => loadGame(id, row.reportKey ?? row.number)));
      page.leagueStats = clubReportStats(games, page.statClub);
      page.leagueStats.played = page.leagueStats.played.map((row, index) => ({ ...row, number: rows[index].number }));
    }
  } else if (section === "standings") {
    const last = week.results.at(-1);
    const game = last && await loadGame(id, last.number);
    page.weekRanks = game?.league.ranks ?? null;
  }
  page.leagueSection = section;
  page.weekKey = weekKey;
  page.statScope = scope;
}

function moveTo(view, scroll = true) {
  if (page.running) {
    announce("球季正在模擬。選擇「本場結束後暫停」即可切換頁面。");
    return;
  }
  if (!save && !["home", "roster", "ranked"].includes(view)) return;
  page.view = view;
  announce("");
  render();
  setRoute();
  if (scroll) document.getElementById("game-main").scrollIntoView({ block: "start" });
}

function showModal(title, markup, closeLabel = "關閉", draftStats = false, sheet = "") {
  const target = draftStats ? draftStatsDialog : dialog;
  if (!draftStats) rosterCardPool = null;
  if (!draftStats) {
    target.classList.toggle("daylight-sheet", Boolean(sheet));
    target.classList.toggle("is-depth-sheet", sheet === "depth");
    target.classList.toggle("is-report-sheet", sheet === "report");
  }
  const close = draftStats || sheet
    ? '<button class="draft-modal-close" type="submit" aria-label="' + (draftStats ? "關閉球員數據" : "關閉" + title) + '" autofocus><span aria-hidden="true">×</span></button>'
    : '<button class="btn btn-small" type="submit" autofocus>' + closeLabel + '</button>';
  target.innerHTML = '<div class="dialog-top"><h2 id="' + target.getAttribute("aria-labelledby") + '">' + title + '</h2>'
    + '<form method="dialog">' + close + '</form></div>' + markup;
  if (!target.open) target.showModal();
  else if (sheet === "report") target.querySelector("[autofocus]").focus({ preventScroll: true });
}

// These controls change presentation only; no save or simulation input is written.
function selectHomeMode(mode) {
  if (!["league", "arena", "ranked"].includes(mode)) return;
  page.homeMode = mode;
  for (const button of document.querySelectorAll('[data-action="home-mode"]')) {
    const active = button.dataset.mode === mode;
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
    document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
  }
}

function selectReportTab(tab) {
  if (!["key", "lineups", "pitchers"].includes(tab)) return;
  page.reportTab = tab;
  for (const button of dialog.querySelectorAll('[data-action="report-tab"]')) {
    const active = button.dataset.tab === tab;
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
    document.getElementById(button.getAttribute("aria-controls")).hidden = !active;
  }
}

dialog.addEventListener("close", () => {
  if (dialog.open || !dialog.classList.contains("is-report-sheet") || page.view !== "report") return;
  moveTo("season", false);
  const trigger = content.querySelector('[data-action="report"][data-game="' + page.gameKey + '"]');
  (trigger ?? document.getElementById("game-main")).focus({ preventScroll: true });
});

document.addEventListener("keydown", event => {
  const current = event.target.closest('.segmented [role="tab"]');
  if (!current || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
  const buttons = [...current.parentElement.querySelectorAll('[role="tab"]')];
  const index = buttons.indexOf(current);
  const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
    : (index + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length;
  event.preventDefault();
  buttons[next].focus({ preventScroll: true });
  buttons[next].click();
});

function draftStatsPlayer(id) {
  return pool?.players[id] ?? page.round?.team.exemptPlayers?.find(player => player.id === id) ?? leaguePlan?.pool.players[id];
}

function selectDraftYear(card, year) {
  card.dataset.year = year;
  for (const control of card.querySelectorAll('[data-action="draft-history-year"]')) {
    control.setAttribute("aria-pressed", String(Number(control.dataset.year) === year));
  }
  card.querySelector("#draft-season-stats").innerHTML =
    draftYearStats(activeDraftStatsPlayer, year, archive, forecastArchive, historicalStats, Boolean(draftStatsRequest));
}

async function showDraftPlayerStats(player) {
  if (!player) throw new Error("找不到這位球員的數據");
  if (!archive) archive = await loadArchive(dataFile);
  activeDraftStatsPlayer = player;
  const year = draftStatYears(archive, forecastArchive)[0];
  if (!draftStatsRequest && (!historicalStats || !forecastArchive)) {
    const requests = [];
    if (!forecastArchive) requests.push(loadForecastData());
    if (!historicalStats) requests.push(loadArchive(draftPlayerStatsFile).then(data => {
      if (data?.version !== 1 || !data.years) throw new Error("逐年球員數據格式不符");
      historicalStats = data;
    }));
    draftStatsRequest = Promise.allSettled(requests).then(results => {
      for (const result of results) if (result.status === "rejected") {
        console.warn("Could not load draft player season statistics", result.reason);
      }
    }).finally(() => { draftStatsRequest = null; });
  }
  showModal(html(player.name), draftPlayerHistory(player, year, archive, forecastArchive, historicalStats,
    Boolean(draftStatsRequest)), "關閉", true);
  draftStatsDialog.scrollTop = 0;
  const card = draftStatsDialog.querySelector(".draft-player-history");
  if (draftStatsRequest) void draftStatsRequest.then(() => {
    if (draftStatsDialog.open && card.isConnected) selectDraftYear(card, Number(card.dataset.year));
  });
}

function command(type, payload, progress) {
  worker ??= new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  if (!worker.onmessage) {
    worker.onmessage = ({ data }) => {
      const task = tasks.get(data.id);
      if (!task) return;
      if (data.progress) {
        task.progress?.(data.progress);
        return;
      }
      tasks.delete(data.id);
      if (data.error) task.reject(new Error(data.error));
      else task.resolve(data.result);
    };
    worker.onerror = () => {
      worker.terminate();
      worker = null;
      for (const task of tasks.values()) task.reject(new Error("背景模擬工作暫時無法啟動，請重新整理再試"));
      tasks.clear();
    };
  }
  const id = ++jobId;
  return new Promise((resolve, reject) => {
    tasks.set(id, { resolve, reject, progress });
    try {
      worker.postMessage({ id, type, ...payload });
    } catch (error) {
      tasks.delete(id);
      reject(error);
    }
  });
}

const leagueInput = ({ name, seed, simulationSeed, year, rosters, configs, expansion, league, arena }) =>
  ({ name, seed, simulationSeed, year, rosters, configs, expansion, arena, callups: league?.callups });

async function ensureWorker() {
  if (worker) return;
  await command("pool", { pool });
  if (leaguePlan) await command("league-plan", { save: leagueInput(save) });
}

async function loadSource() {
  const [raw, stats] = await Promise.all([fetchSnapshot(), loadArchive(dataFile)]);
  snapshot = validateSnapshot(readLastRoster(validateSnapshot(raw)));
  archive = stats;
  page.seed ||= makeSeed();
}

async function loadForecastData() {
  if (!forecastArchive) {
    const [forecast, minor, fielding] = await Promise.all([loadArchive(forecastFile), loadArchive(expansionFile),
      loadArchive(fieldingFile).catch(() => null)]);
    forecastArchive = { ...forecast, minor, fielding };
  }
  return forecastArchive;
}

async function checkRoster(force = false) {
  if (!snapshot) return false;
  if (rosterCheck) return rosterCheck;
  if (!force && Date.now() - checkedRosterAt < 120_000) return rosterIsLive;
  rosterCheck = fetchLiveRoster(snapshot).then(validateSnapshot).then(fresh => {
    snapshot = fresh;
    rememberRoster(fresh);
    return true;
  }).catch(() => false);
  try {
    rosterIsLive = await rosterCheck;
    checkedRosterAt = Date.now();
    return rosterIsLive;
  } finally {
    rosterCheck = null;
  }
}

async function refreshSource() {
  if (!snapshot || page.refreshing) return;
  const form = document.getElementById("new-game");
  const draft = form ? new FormData(form) : null;
  page.refreshing = true;
  render();
  try {
    const live = await checkRoster(true);
    announce(live ? "已向 MLB API 核對 30 隊名單，共 " + snapshot.playerCount + " 人。"
      : "目前無法向 MLB 核對完整名單，使用 " + snapshot.rosterDate + " 的最近完整快照。");
  } finally {
    page.refreshing = false;
    render();
    if (draft && page.view === "home") {
      const next = document.getElementById("new-game");
      for (const [key, value] of draft) if (next.elements[key]) next.elements[key].value = value;
      updateOpeningOptions();
    }
  }
}

async function ratedPool(source, archivedPlayers) {
  const model = await loadForecastData();
  const original = makePool(source, archive, model.minor, archivedPlayers);
  original.key = [VERSION, original.rosterCapturedAt, original.statsCapturedAt, "affiliates"].join("|");
  return withFielding(withRatings(original, model), model.fielding, model);
}

function changedRoster(previous, source) {
  if (previous.rosterDate !== source.rosterDate) return true;
  const ids = players => players.map(player => Number(player.id ?? player)).sort((a, b) => a - b).join(",");
  return source.teams.some(club => {
    const earlier = previous.teams.find(team => team.id === club.id);
    return !earlier || ids(club.players) !== ids(earlier.players) || ids(club.exemptPlayers ?? []) !== ids(earlier.exemptPlayers ?? []);
  });
}

async function prepareLeague() {
  leaguePlan = null;
  if (!save.expansion || save.phase === "draft") return;
  const input = leagueInput(save);
  const plan = createLeague(input, pool);
  await ensureWorker();
  await command("league-plan", { save: input });
  leaguePlan = plan;
}

async function prepareSave(selected, data) {
  if (selected.version !== VERSION) throw new Error("這份存檔使用不同版本的模擬引擎");
  let savedPool = data ?? await loadPool(selected.poolKey);
  if (!savedPool) throw new Error("找不到這局鎖定的開局名單");
  if (selected.phase === "draft" && !data && !selected.arena) {
    if (savedPool.ratingVersion !== RATING_VERSION) savedPool = withRatings(savedPool, await loadForecastData());
    if (snapshot && archive && Date.parse(snapshot.capturedAt) > Date.parse(savedPool.rosterCapturedAt) && changedRoster(savedPool, snapshot)) {
      const latest = await ratedPool(snapshot);
      const picked = selected.rosters.flat().map(id => [id, savedPool.players[id]]);
      savedPool = { ...latest, key: latest.key + "|continued|" + selected.id, fieldingVersion: null,
        players: { ...latest.players, ...Object.fromEntries(picked) } };
    }
    if (savedPool.key !== selected.poolKey) selected = await writeSave({ ...selected, poolKey: savedPool.key }, { pool: savedPool });
  }
  const models = await loadForecastData().catch(() => null);
  if (models) savedPool = withFielding(savedPool, models.fielding, models);
  if (!savedPool.callupRankings && models?.minor.callups) {
    const current = await ratedPool(snapshot);
    const prospects = Object.keys(current.callupRankings).filter(id => !savedPool.players[id])
      .map(id => [id, current.players[id]]).filter(([, player]) => player);
    savedPool = { ...savedPool, key: savedPool.key + "|callups|" + models.minor.capturedAt,
      players: { ...savedPool.players, ...Object.fromEntries(prospects) }, callupRankings: current.callupRankings };
    selected = await writeSave({ ...selected, poolKey: savedPool.key }, { pool: savedPool });
  }
  if (selected.configs.length) selected = { ...selected, configs: selected.configs.map((config, side) =>
    leagueLineup(selected.rosters[side].map(id => savedPool.players[id]), config)) };
  savedPool = withBaserunning(savedPool, archive);
  await command("pool", { pool: savedPool });
  pool = savedPool;
  save = withHomePark(historyIndex.namedSave(selected));
  schedule = makeSchedule(save.year, save.seed);
  page.month = "all";
  page.game = null;
  page.forecast = null;
  page.forecastSection = "regular";
  page.forecastSide = 0;
  page.forecastGame = 1;
  page.hand = "right";
  page.weekKey = "";
  page.leagueSection = "games";
  page.statScope = "regular";
  page.statClub = 0;
  page.leagueStats = null;
  page.weekRanks = null;
  page.filters = { team: "all", type: "bat", search: "", sort: DEFAULT_PLAYER_SORT.bat };
  page.leaders = newLeaderFilters();
  resetDraft();
  await prepareLeague();
  if (leaguePlan) page.forecast = await loadAnalysis(save.id, forecastKey());
}

async function poolForRosters(source, suffix, entrants, models) {
  const missing = new Set(entrants.flatMap(card => card.ids.filter(id => !source.players[id])));
  if (!missing.size) return source;
  const previous = await Promise.all([...new Set(entrants.map(card => card.poolKey).filter(Boolean))].map(loadPool));
  const fromFile = entrants.some(card => !card.published && !card.poolKey);
  if (fromFile || entrants.some(card => card.published && card.ids.some(id => missing.has(id)))) {
    previous.push(await ratedPool(await fetchSnapshot()));
  }
  if (fromFile) {
    const unlisted = [...missing].filter(id => !previous.some(data => data?.players[id]));
    if (unlisted.length) previous.push(await ratedPool(snapshot, await archivedRosterPlayers(unlisted)));
  }
  const players = { ...source.players };
  for (const id of missing) {
    const saved = previous.find(data => data?.players[id]);
    if (!saved) throw new Error("找不到所選陣容的球員資料 #" + id + "，請確認來源存檔。");
    players[id] = saved.players[id];
  }
  const combined = { ...source, key: source.key + "|" + suffix, players, ratingVersion: null, fieldingVersion: null };
  return withFielding(withRatings(combined, models), models.fielding, models);
}

async function archivedRosterPlayers(ids) {
  const wanted = new Set(ids);
  const directory = await loadArchive(playerDirectoryFile).catch(() => ({ players: [] }));
  const known = new Map(directory.players.filter(row => wanted.has(row.id)).map(row => [row.id, row]));
  const recovered = await Promise.all(ids.map(async id => {
    const person = await fetchPerson(id).catch(() => null);
    const former = known.get(id);
    const name = person?.fullName ?? former?.name;
    const position = person?.primaryPosition?.abbreviation
      ?? former?.roster?.position ?? former?.career?.position ?? former?.minor?.position;
    if (!name || !position) return null;
    const card = normalizePerson({ ...person, id, fullName: name }, { ...person?.primaryPosition, abbreviation: position },
      null, { searchAliases: former?.aliases }, snapshot.rosterDate);
    return { ...card, team: person?.currentTeam?.id ?? null };
  }));
  return recovered.filter(Boolean);
}

async function startNew(form) {
  if (!snapshot || !archive) throw new Error("MLB 名單仍在讀取中");
  const input = new FormData(form);
  const arena = form.id !== "new-game";
  const useSaved = arena && input.get("arenaMode") === "saved";
  if (arena) await refreshLocalSaves();
  const rivalId = input.get("rival");
  let rival = arena ? publicCards.find(card => card.id === rivalId) ?? findRoster(rivalId)?.card : null;
  const challenger = useSaved ? findRoster(input.get("challenger"))?.card : null;
  if (arena && !rival) throw new Error("請選擇一份已選滿 40 人的存檔作為第 31 隊。");
  if (useSaved && !challenger) throw new Error("請選擇一份已選滿 40 人的存檔作為第 32 隊。");
  if (rival?.id && rival.id === challenger?.id) throw new Error("請選擇兩支不同的陣容加入擂台。");
  const nickname = challenger?.name ?? String(input.get("name") ?? "").trim();
  const seed = arena ? makeSeed() : String(input.get("seed") ?? "").trim();
  if (!nickname || !seed) throw new Error("請輸入球隊名稱與亂數種子");
  const year = challenger?.year ?? (Number(input.get("year")) === 2025 ? 2025 : 2026);
  announce("正在向 MLB API 核對 30 隊最新名單…");
  const [live, models] = await Promise.all([checkRoster(), loadForecastData()]);
  let gamePool = await ratedPool(snapshot);
  const initial = newSave(gamePool, nickname, seed, year);
  const entrants = [rival, challenger].filter(Boolean);
  if (rival) {
    gamePool = await poolForRosters(gamePool, "arena|" + initial.id, entrants, models);
    if (rival.published) rival = { ...importRosterCard(JSON.stringify(rival), gamePool), published: true };
  }
  const game = rival ? arenaSave({ ...initial, poolKey: gamePool.key }, rival, challenger) : initial;
  if ((!rival && input.get("mode") === "league") || (arena && !useSaved)) {
    const initialSettings = arena ? arenaOpening : opening;
    const expansion = { ...initialSettings.expansion, ownership: arena ? "parallel" : input.get("ownership") };
    if (expansion.homePark?.name === initialSettings.name + "主場") expansion.homePark = { ...expansion.homePark, name: nickname + "主場" };
    game.expansion = withHomePark({ name: nickname, expansion }).expansion;
  }
  if (arena) game.expansion = withHomePark(game).expansion;
  await prepareSave(await writeSave(game, { pool: gamePool, cards: entrants.filter(card => !card.published) }), gamePool);
  if (!arena) opening = defaultOpening();
  else if (!useSaved) arenaOpening = defaultOpening("我的挑戰者");
  if (challenger) {
    page.rosterId = challenger.id;
    page.rosterTab = "matches";
  }
  moveTo(game.phase);
  if (!live) announce("目前無法向 MLB 核對完整名單，使用 " + gamePool.rosterDate + " 的最近完整快照。");
}

async function resume(id, requested = "") {
  const selected = await loadSave(id);
  if (!selected) throw new Error("這台裝置找不到該局存檔");
  if (selected.phase === "draft" && snapshot && !selected.arena) {
    announce("正在向 MLB API 核對剩餘輪次的名單…");
    await checkRoster();
  }
  await prepareSave(selected);
  const gameRoute = /^#game-(r?\d+)(?:-event-(\d+))?$/.exec(requested);
  if (gameRoute) {
    const key = reportKey(gameRoute[1]);
    const rival = save.league?.rival;
    const exists = typeof key === "number" ? save.played.length + (save.league?.postGames.length ?? 0) >= key
      : rival && [...rival.played, ...rival.postGames].some(row => row.reportKey === key);
    if (exists) return openReport(key, gameRoute[2] ? +gameRoute[2] : null);
  }
  const views = save.phase === "draft" ? ["draft"] : save.phase === "lineup" ? ["lineup", "draft", "forecast"]
    : ["season", "draft", "lineup", "analysis", "players", "forecast"];
  const requestedView = requested.slice(1);
  const preferred = requestedView === "draft" && save.phase !== "draft" && !save.rounds.length ? "" : requestedView;
  if (preferred === "forecast" && views.includes(preferred)) return openForecast();
  if (leaguePlan && save.league && (preferred === "leaders" || preferred === "rival" && save.league.rival)) {
    page.leagueSection = preferred;
    moveTo("season");
    return;
  }
  if (preferred === "players" && leaguePlan && save.league) {
    await readWeekSection("stats", "", "regular");
    moveTo("season");
    return;
  }
  moveTo(views.includes(preferred) ? preferred : views[0]);
}

function togglePick(id) {
  if (!page.round?.available.some(player => player.id === id)) return;
  if (page.selected.has(id)) page.selected.delete(id);
  else if (page.selected.size < page.round.limits.max) page.selected.add(id);
  else throw new Error("這輪的可選名額已用完");
  announce("");
  const toolsOpen = document.getElementById("draft-tools")?.open;
  render();
  if (toolsOpen) document.getElementById("draft-tools").open = true;
  document.querySelector('button[data-action="pick"][data-player="' + id + '"][aria-label]')?.focus({ preventScroll: true });
}

function textualPicks(value) {
  const hits = matchText(value, page.round.available);
  if (!hits.length) throw new Error("請輸入要選的球員姓名");
  if (hits.length > page.round.limits.max) throw new Error("請依本輪名額輸入一位或兩位球員");
  if (hits.every(row => row.matches.length === 1)) {
    page.selected = new Set(hits.map(row => row.matches[0].id));
    render();
    announce("已選入 " + [...page.selected].map(id => pool.players[id].name).join("、") + "，請確認選秀。");
    return;
  }
  const matchList = document.getElementById("name-matches");
  matchList.innerHTML = hits.map(row => '<h3 class="section-heading">' + html(row.term) + "</h3>"
    + (row.matches.length ? '<div class="buttons">' + row.matches.map(p => button(html(p.name) + " · " + positionDisplay(p),
      "pick", { cls: "btn-small", data: "data-player=" + p.id })).join("") + "</div>"
      : '<p class="help">本輪可選名單找不到這位球員。</p>')).join("");
}

async function confirmPicks(number) {
  const next = pickRound(save, pool, number, [...page.selected]);
  const card = next.phase === "lineup" ? rosterCard(next) : null;
  save = await writeSave(next, { cards: card ? [card] : [] });
  resetDraft();
  if (save.phase === "lineup") await prepareLeague();
  moveTo(save.phase === "lineup" ? "lineup" : "draft");
  showModal("第 " + number + " 輪選秀完成", (card && save.arena
    ? '<p class="status-note">第 32 隊已加入陣容庫。下次可直接選這支隊伍參加擂台。</p>' : "") + roundReceipt(save, pool));
}

function swap(list, left, right) {
  if (right >= 0 && right < list.length) [list[left], list[right]] = [list[right], list[left]];
}

async function configChange(change) {
  if (save.phase !== "lineup" && !(leaguePlan && ["season", "postseason"].includes(save.phase))) return;
  const benchOpen = document.querySelector("[data-bench]")?.open;
  const callupsOpen = document.getElementById("pitcher-callup-order")?.open;
  const config = structuredClone(save.configs[0]);
  if (leaguePlan) {
    const plan = leaguePlan.teams[0].config;
    config.rotation = [...plan.rotation];
    config.closer = plan.closer;
  }
  change(config);
  validateLineup(config, save.rosters[0], pool);
  for (const lineup of Object.values(config.platoon ?? {})) validateLineup({ ...config, lineup }, save.rosters[0], pool);
  const next = { ...save, configs: save.expansion ? [config] : [config, save.configs[1]] };
  const plan = leaguePlan && createLeague(leagueInput(next), pool);
  save = await writeSave(next);
  if (leaguePlan) {
    leaguePlan = plan;
    await ensureWorker();
    await command("league-plan", { save: leagueInput(save) });
    page.forecast = await loadAnalysis(save.id, forecastKey());
  }
  render();
  if (benchOpen) document.querySelector("[data-bench]").open = true;
  if (callupsOpen) document.getElementById("pitcher-callup-order").open = true;
}

function rosterSelection(form) {
  const pitching = [...form.querySelectorAll('[name="pitching"]:checked')];
  const pitchers = pitching.map(input => Number(input.value));
  const hitters = [...form.querySelectorAll('[name="hitting"]:checked')].map(input => Number(input.value));
  return { roster: { pitchers, hitters }, hasStarter: pitching.some(input => input.dataset.canStart === "true") };
}

function updateRosterEditor(form) {
  const { roster: { pitchers, hitters }, hasStarter } = rosterSelection(form);
  const count = pitchers.length + hitters.length;
  form.querySelector("#opening-roster-count").textContent = "已選 " + count + " / 26 人 · 投手 " + pitchers.length + " / 13 · 野手 "
    + hitters.length + (hasStarter ? "" : " · 請選一位能先發的投手");
  form.querySelector('button[type="submit"]').disabled = count !== 26 || pitchers.length > 13 || !hasStarter;
}

async function applyOpeningRoster(form) {
  const { roster } = rosterSelection(form);
  try {
    await configChange(config => {
      config.openingRoster = roster;
      for (const lineup of [config.lineup, ...Object.values(config.platoon ?? {})]) {
        for (const slot of lineup) {
          if (!rosterCanBat(roster, slot.id, slot.position)) slot.id = null;
        }
      }
      if (config.pitcherCallups) {
        config.pitcherCallups = config.pitcherCallups.filter(id => !roster.pitchers.includes(id) && !roster.hitters.includes(id));
      }
    });
  } catch (error) {
    form.querySelector("#opening-roster-error").textContent = error instanceof Error ? error.message : String(error);
    return;
  }
  dialog.close();
  announce("已套用開季 26 人名單，可以在「開季 26 人」確認輪值、牛棚與野手。");
}

function pitcherCallupChange(change) {
  return configChange(config => {
    config.pitcherCallups ??= [];
    change(config.pitcherCallups);
  });
}

async function beginSeason() {
  if (save.phase !== "lineup") return;
  if (save.expansion) {
    if (!leaguePlan) await prepareLeague();
    const next = startLeague(save, leaguePlan);
    save = await writeSave(next, { cards: save.replayOf || save.cardId ? [] : [rosterCard(next)] });
    moveTo("season");
    await simulateLeague(save.expansion.pace ?? "week");
    return;
  }
  save.rosters.forEach((ids, side) => validateLineup(save.configs[side], ids, pool));
  save = await writeSave({ ...save, phase: "season" });
  moveTo("season");
}

async function replay() {
  const outdated = save.league?.cursor > 0 && save.league.version !== LEAGUE_VERSION;
  if (save.played.length < 162 && !outdated) return;
  await refreshLocalSaves();
  const rosterId = historyIndex.idFor(save.cardId ?? save.replayOf ?? save.id);
  const card = findRoster(rosterId)?.card;
  if (!card) throw new Error("原陣容已刪除，請從陣容庫選擇其他球隊。");
  const changed = (card.editRevision ?? 0) > (save.editRevision ?? 0);
  const source = changed && card.poolKey !== pool.key
    ? await poolForRosters(pool, "replay|" + makeSeed(), [card], await loadForecastData()) : pool;
  let restarted = replaySeason(save, source, rosterId);
  if (changed) restarted = applyRoster(restarted, card);
  else if (save.editRevision) {
    restarted.editRevision = save.editRevision;
    restarted.draftClubs = save.draftClubs;
  }
  announce(changed ? "正在使用更新後的 40 人名單開新球季…" : "正在用同一份名單與陣容開新球季…");
  await prepareSave(await writeSave(restarted, source === pool ? {} : { pool: source }), source);
  page.rosterId ||= rosterId;
  page.rosterTab = "reruns";
  if (restarted.expansion) moveTo("lineup");
  else await beginSeason();
}

async function editRoster() {
  const fromVault = page.view === "roster";
  await refreshLocalSaves();
  const group = findRoster(fromVault ? page.rosterId : save.cardId ?? save.replayOf ?? save.id);
  if (!group) throw new Error("這套陣容已刪除。");
  const root = group.records.find(row => row.save.id === group.card.id)?.save;
  const current = !fromVault && save.phase === "lineup" ? save : null;
  const original = current ?? root;
  const card = current ? { ...rosterCard(current), id: group.card.id, name: group.card.name,
    createdAt: group.card.createdAt, editRevision: group.card.editRevision } : group.card;
  const source = current ? pool : await loadPool(card.poolKey);
  if (!source) throw new Error("找不到這套陣容的開局名單。");
  const pending = current ?? pendingLineup(group);
  showModal("微調 40 人名單", '<div id="roster-edit"></div>', "取消", false, "edit");
  rosterCardPool = source;
  bindRosterEdit(dialog.querySelector("#roster-edit"), card, source, original, async edited => {
    const lineup = pending && applyRoster(pending, edited);
    dialog.inert = true;
    const preventClose = event => event.preventDefault();
    dialog.addEventListener("cancel", preventClose);
    try {
      await updateRoster(group, edited, lineup);
      dialog.close();
      await refreshLocalSaves();
      if (current) await resume(current.id, "#lineup");
      else openRoster(card.id, fromVault ? page.rosterTab : "");
      announce("已更新「" + card.name + "」的 40 人名單。" + (lineup ? "已同步開季陣容。" : "下次開季或重跑時生效。")
        + (card.config.openingRoster && !edited.config.openingRoster ? "請重新確認自動安排的 26 人名單。" : ""));
    } finally {
      dialog.inert = false;
      dialog.removeEventListener("cancel", preventClose);
    }
  });
}

async function rosterReplay() {
  const group = findRoster(page.rosterId);
  const pending = pendingLineup(group);
  if (pending) return resume(pending.id, "#lineup");
  const original = rosterReplaySource(group);
  if (original) {
    await prepareSave(original);
    return replay();
  }
  // An imported roster or a team used only as the rival can start its first standalone season.
  const { card } = group;
  const gamePool = await loadPool(card.poolKey);
  if (!gamePool) throw new Error("找不到這套陣容的開局名單。");
  const game = { ...newSave(gamePool, card.name, makeSeed(), card.year), cardId: card.id, phase: "lineup",
    expansion: leagueOptions({ ownership: "parallel" }) };
  await prepareSave(await writeSave(applyRoster(game, card)), gamePool);
  page.rosterTab = "seasons";
  moveTo("lineup");
}

function forecastKey() {
  const version = leaguePlan ? (save.arena ? "arena-" : "league-") + LEAGUE_VERSION : FORECAST_VERSION;
  return "forecast|" + version + "|" + JSON.stringify(leaguePlan ? [save.configs[0], save.expansion.homePark, save.expansion.division, save.expansion.schedule] : save.configs);
}

async function openForecast() {
  page.forecast = await loadAnalysis(save.id, forecastKey());
  moveTo("forecast");
}

async function runForecast() {
  if (save.phase === "draft" || page.forecasting) return;
  page.forecasting = true;
  announce("");
  render();
  try {
    await ensureWorker();
    await loadForecastData();
    const { seed, year, rosters, configs, expansion } = save;
    const result = await command(leaguePlan ? "league-forecast" : "forecast",
      { save: { seed, year, rosters, configs, expansion }, ...(leaguePlan ? {} : { archive: forecastArchive }) }, ({ done, total }) => {
      const progress = document.getElementById("forecast-progress");
      if (progress) progress.value = done;
      const label = document.getElementById("forecast-progress-text");
      if (label) label.textContent = "已推演 " + done + " / " + total + " 次";
    });
    await saveAnalysis(save.id, forecastKey(), result);
    page.forecast = result;
    page.forecastSection = "regular";
    announce("已完成 " + result.count.toLocaleString("zh-TW") + (leaguePlan ? " 次全聯盟球季推演。" : " 次球季及系列賽推演。"));
  } finally {
    page.forecasting = false;
    render();
  }
}

async function simulate(mode) {
  if (leaguePlan) return simulateLeague(mode);
  if (page.running || save.phase !== "season") return;
  const next = schedule[save.played.length];
  const goal = mode === "one" ? next.number : mode === "all" ? schedule.length
    : schedule.filter(row => row.date.slice(0, 7) === next.date.slice(0, 7)).at(-1).number;
  page.running = true;
  page.pausing = false;
  announce("");
  render();
  try {
    await ensureWorker();
    while (save.played.length < goal && !page.pausing) {
      const { seed, simulationSeed, year, configs, rosters, usage, callups } = save;
      const { game, usage: nextUsage } = await command("game", { save: { seed, simulationSeed, year, configs, rosters, usage, callups },
        schedule: schedule[save.played.length] });
      const next = advanceSeason(save, game, nextUsage);
      save = await writeSave(next, { game });
      const progress = document.getElementById("season-progress");
      const status = document.getElementById("season-status");
      if (progress) progress.value = save.played.length;
      if (status) status.textContent = gameProgress(save, schedule[save.played.length], page);
      if (save.played.length % 12 === 0) render();
    }
    announce("已儲存第 " + save.played.length + " 場" + (save.phase === "complete" ? "，球季結束。" : "。"));
  } finally {
    page.running = false;
    page.pausing = false;
    render();
  }
}

const reportKey = value => String(value).startsWith("r") ? value : Number(value);
const savedGameCount = () => {
  const rival = save.league?.rival;
  return save.played.length + (save.league?.postGames.length ?? 0)
    + (rival ? [...rival.played, ...rival.postGames].filter(game => typeof game.reportKey === "string").length : 0);
};

async function simulateLeague(mode) {
  if (page.running || !["season", "postseason"].includes(save.phase)) return;
  const opening = save.phase;
  const goal = leagueBatchGoal(save, mode);
  page.running = true;
  page.pausing = false;
  if (!["leaders", "stats"].includes(page.leagueSection)) page.leagueSection = "games";
  if (page.leagueSection !== "stats") page.weekKey = "";
  page.weekRanks = null;
  setRoute();
  announce("");
  render();
  try {
    await ensureWorker();
    while (!page.pausing && save.phase === opening) {
      const upcoming = leaguePlan.playerSchedule[save.played.length];
      const status = document.getElementById("season-status");
      if (status) status.textContent = opening === "season" ? "正在模擬 " + gameId(upcoming)
        + (goal.regular > upcoming.number ? " · 本次至 " + gameId({ number: goal.regular }) : "") : "正在推進季後賽";
      const { game, rivalGame, save: next } = await command("league-game", { save });
      save = await writeSave(next, { game, rivalGame });
      if (opening === "season") refreshLeaderResults();
      if (!game && !rivalGame) break;
      const state = document.getElementById("season-status");
      if (state) state.textContent = "已儲存 " + savedGameCount() + " 場完整戰報";
      const progress = document.getElementById("season-progress");
      if (progress) progress.value = save.played.length;
      if (leagueBatchComplete(save, goal)) break;
    }
    if (page.leagueSection === "stats" && page.statScope !== "regular") await readWeekSection("stats", "");
  } finally {
    page.running = false;
    page.pausing = false;
    render();
  }
}

async function openReport(number, eventId = null) {
  if (page.running) return;
  const wasReportOpen = dialog.open && dialog.classList.contains("is-report-sheet");
  const [game, analysis] = await Promise.all([loadGame(save.id, number), loadAnalysis(save.id, number)]);
  if (wasReportOpen && !dialog.open) return;
  if (!game) throw new Error("這台裝置找不到這場戰報。");
  if (dialog.open && !wasReportOpen) dialog.close();
  page.game = game;
  page.gameKey = number;
  if (leaguePlan) {
    page.weekKey = leagueWeeks(save, leaguePlan.playerSchedule).find(week =>
      typeof number === "number" ? week.results.some(row => row.number === number)
        : week.games.some(row => row.date === page.game.date))?.key ?? "";
    page.leagueSection = typeof number === "number" ? "games" : "rival";
  }
  page.why = analysis;
  page.event = null;
  page.reportTab = "key";
  page.reportSide = 0;
  const first = game.events[0];
  page.half = first.before.inning + "-" + first.side;
  moveTo("report", false);
  if (eventId) showEvent(eventId);
}

async function whyGame() {
  if (page.calculating) return;
  const game = page.game;
  const id = save.id;
  page.calculating = true;
  document.getElementById("why-result").innerHTML = reportAnalysis(game, save, pool, null, true);
  try {
    await ensureWorker();
    const analysis = await command("analysis", { game, seed: save.seed });
    await saveAnalysis(id, game.number, analysis);
    if (page.game?.number === game.number && save.id === id) page.why = analysis;
  } finally {
    page.calculating = false;
    const result = document.getElementById("why-result");
    if (result && page.game?.number === game.number) result.innerHTML = reportAnalysis(game, save, pool, page.why, false);
  }
}

function showEvent(id) {
  const event = page.game.events.find(event => event.id === id);
  if (!event) return;
  page.event = id;
  selectReportTab("key");
  const allEvents = document.getElementById("report-events");
  if (allEvents?.tagName === "DETAILS") allEvents.open = true;
  page.half = event.before.inning + "-" + event.side;
  document.getElementById("report-half").value = page.half;
  document.getElementById("half-events").innerHTML = reportHalf();
  setRoute();
  const details = document.getElementById("ev-" + id);
  details?.scrollIntoView({ block: "start" });
  details?.querySelector("summary").focus({ preventScroll: true });
}

function reportHalf() {
  const ids = page.game.league?.ids;
  const match = ids ? { ...save, name: save.arena ? leaguePlan.teams[ids[0]].shortNameZh : save.name,
    aiName: save.arena ? leaguePlan.teams[ids[1]].shortNameZh : page.game.teams[1].name } : save;
  return halfEvents(page.game, match, leaguePlan?.pool ?? pool, page.half, page.event);
}

function updateOpeningOptions() {
  const mode = document.getElementById("game-mode");
  if (!mode) return;
  document.getElementById("league-options").hidden = mode.value !== "league";
  document.getElementById("basic-preview").innerHTML = mode.value === "league" ? settingsSummary(opening) : "";
}

function updateArenaOptions(form) {
  const { arenaMode, rival, challenger, name } = form.elements;
  const useSaved = arenaMode.value === "saved";
  const preview = form.querySelector(".arena-preview");
  if (preview) preview.innerHTML = useSaved ? "" : settingsSummary(arenaOpening);
  name.closest("label").hidden = useSaved;
  name.disabled = useSaved;
  challenger.closest("label").hidden = !useSaved;
  challenger.disabled = !useSaved;
  for (const option of challenger.options) option.disabled = Boolean(rival.value && rival.value === option.value);
  if (challenger.selectedOptions[0]?.disabled) challenger.value = "";
  const submit = form.querySelector('button[type="submit"]');
  submit.textContent = useSaved ? "帶入兩隊陣容" : "開始第 32 隊選秀";
  submit.disabled = form.dataset.ready !== "true" || !rival.value || (useSaved && !challenger.value);
}

function choosePublicRival(id) {
  selectHomeMode("arena");
  const form = document.getElementById("new-arena");
  if (!form || !publicCards.some(card => card.id === id)) throw new Error("找不到這套公開陣容。");
  form.elements.rival.value = id;
  const saved = form.querySelector('[name="arenaMode"][value="saved"]');
  if (!saved.disabled) saved.checked = true;
  updateArenaOptions(form);
  form.scrollIntoView({ block: "start" });
  form.querySelector('[name="arenaMode"]:checked').focus({ preventScroll: true });
}

function method() {
  const year = activeYear();
  const documentSource = '<div class="source-box">' + (pool ? "鎖定名單 " + html(pool.rosterDate) + " · " : "")
    + "能力資料 2024–2026 MLB 例行賽 · 模擬規則 " + year + " 年 · 引擎 " + LEAGUE_VERSION
    + (save ? " · 種子 " + html(save.seed) : "") + "</div>";
  const examples = save?.played.length ? '<div class="buttons">' + button("看第 " + save.played.length + " 場實際紀錄",
    "report-example", { cls: "btn-primary", data: "data-game=" + save.played.length }) + "</div>" : "";
  showModal("玩法與模擬方法", '<div class="stack">' + documentSource + '<ol class="notes">'
    + '<li><strong>選秀</strong>　每輪抽一個 MLB 球團。擴編聯賽由你選出 40 人，雙隊對戰採蛇型選秀，第一輪由你先選，之後交替。球員能力以最新季 50%、前一季 30%、再前一季 20% 為基準，並按層級換算小聯盟成績。</li>'
    + '<li><strong>雙隊對戰的電腦總管</strong>　選人時會綜合預估表現、守位需求、陣容搭配與傷病風險，並考量牛棚角色。</li>'
    + '<li><strong>逐球能力</strong>　優先採近三季中有 100 個以上打席或面對打者的最新球季。左右拆分借用球員整體估計。擴編聯賽的小聯盟事件率會依層級換算，小樣本會往初升大聯盟球員的水準收斂。Statcast 球種比例與跑速有值時採實測，缺樣本採估計。</li>'
    + '<li><strong>逐球</strong>　用打者、投手和聯盟的勝算算對戰，再校準 12 種球數的轉移。每球保存球種、判決與球數。投手三天負荷影響三振、保送與被轟。打者左右打影響擊球方向。每球按難度與守位能力決定出局機會，另計外野傳球、雙殺和捕手表現。角落外野轉守中外野時會折減接殺機率。</li>'
    + '<li><strong>跑壘</strong>　依近三季的盜壘紀錄、跑速和投捕對位估計成功率。遇到阻殺能力前 15% 的捕手，盜壘發動率降為 0.6 倍，後 25% 則提高到 1.25 倍。兩出局時只盜二壘，牽制出局另計。</li>'
    + '<li><strong>賽況</strong>　遊戲以中立球場、模擬風勢、傷病與雨延機率運算。近年先發場次、每場局數和單季負荷會影響換投。投球計時、守備重播、'
    + (year >= 2026 ? "ABS 挑戰、" : "")
    + '犧牲打、盜壘、傷退、再見與延長賽會留下紀錄。季後賽每場新傷機率降低 30%，輪空與移動日不累加風險。重播與 ABS 採簡化的臨界判決模型。</li>'
    + '<li><strong>記分</strong>　每一分的責任投手可追溯。兩隊的投打資料由同一份事件紀錄重算。投球失分以 RA9 顯示。</li>'
    + '<li><strong>守備數據</strong>　OAA 比較實際出局與每次守備機會的平均出局機率。DRS 讓平均守備面對同一次擊球，估計實際守備多阻止或多放掉了幾分，並包含傳球、雙殺與捕手表現。</li>'
    + '<li><strong>WAR</strong>　以 FanGraphs 的方法結算。野手使用 wOBA、跑壘、守備、守位與替補水準，投手使用含內野高飛球的 FIP，區分先發與後援並按登板時的情境加權。跑壘及守備分項依模擬事件估計。</li>'
    + '<li><strong>分析</strong>　每個候選事件前後各用中立對戰續跑 400 次，按勝率變化找出前三個事件。球季分組可查看每一場原始紀錄。</li></ol>'
    + examples + '<p class="meta"><a href="https://baseballsavant.mlb.com/" target="_blank" rel="noopener">Baseball Savant</a> · '
    + '<a href="https://www.mlb.com/glossary/rules" target="_blank" rel="noopener">MLB 規則</a></p></div>');
}

async function reportExample(number) {
  await openReport(number);
  const event = page.game.events.find(event => event.type === "pa" && event.scored.length && event.pitches.length);
  if (event) showEvent(event.id);
}

async function refreshLocalSaves() {
  const [existing, archived, results] = await Promise.all([listSaves(), listRosters(), listArenaResults()]);
  historyIndex = rosterHistory(existing, archived, results);
  saves = existing.map(historyIndex.namedSave);
}

function openRoster(id, tab = "") {
  const group = findRoster(id);
  if (!group) throw new Error("找不到這套陣容。");
  page.rosterId = group.card.id;
  page.rosterTab = tab;
  moveTo("roster");
  document.getElementById("roster-title").focus({ preventScroll: true });
}

function editRosterName() {
  const card = findRoster(page.rosterId)?.card;
  if (!card) throw new Error("找不到這套陣容。");
  showModal("修改陣容名稱", '<form id="rename-roster-form" class="stack"><label>陣容名稱'
    + '<input name="name" type="text" required maxlength="' + MAX_ROSTER_NAME_LENGTH + '" value="' + html(card.name)
    + '" autocomplete="off" enterkeyhint="done"></label><p class="game-message" data-kind="error" role="alert" hidden></p>'
    + '<div class="buttons"><button type="submit" class="btn btn-primary">儲存名稱</button></div></form>', "取消");
  const input = document.getElementById("rename-roster-form").elements.name;
  input.focus({ preventScroll: true });
  input.select();
}

async function saveRosterName(form) {
  const card = findRoster(page.rosterId)?.card;
  if (!card) throw new Error("找不到這套陣容。");
  let name;
  try {
    name = await renameRoster(card.id, form.elements.name.value);
  } catch (error) {
    const status = form.querySelector('[role="alert"]');
    status.textContent = error.message;
    status.hidden = false;
    return;
  }
  await refreshLocalSaves();
  dialog.close();
  render();
  announce("陣容已改名為「" + name + "」。");
  content.querySelector('[data-action="rename-roster"]')?.focus({ preventScroll: true });
}

async function openRanked(refresh = true) {
  if (refresh) await refreshLocalSaves();
  const result = await loadRankedResult() ?? page.rankedResult;
  page.rankedResult = result && { ...result, table: result.table.map(row =>
    ({ ...row, name: historyIndex.nameFor(row.id, row.name) })) };
  page.rosterId = "";
  page.rosterTab = "";
  moveTo("ranked");
}

async function downloadResults(ranked = false) {
  if (ranked ? !page.rankedResult : !save?.played.length) return;
  showModal(ranked ? "下載排位結果" : "下載球季結果",
    '<div class="stack"><p id="export-status" role="status">正在整理模擬資料…</p>'
    + '<div class="buttons"><a id="export-file" class="btn btn-primary" hidden>下載 ZIP</a>'
    + '<button id="export-share" class="btn" type="button" hidden>分享或存到檔案</button></div></div>');
  const status = document.getElementById("export-status");
  const inDialog = () => dialog.open && dialog.contains(status);
  try {
    const { exportRanked, exportSeason } = await import("./season-export.js");
    const archive = ranked ? exportRanked(page.rankedResult) : await exportSeason(save, leaguePlan?.pool ?? pool, leaguePlan, {
      forecast: page.forecast,
      progress: (done, total) => {
        if (!inDialog()) return false;
        if (done % 10 === 0 || done === total) status.textContent = "正在打包戰報 " + done + " / " + total + " 場…";
        return true;
      },
    });
    if (!inDialog() || !archive) return;
    const link = document.getElementById("export-file");
    const url = URL.createObjectURL(archive.blob);
    dialog.addEventListener("close", () => setTimeout(() => URL.revokeObjectURL(url), 60_000), { once: true });
    link.href = url;
    link.download = archive.name;
    link.hidden = false;
    status.textContent = ranked ? "排位結果已準備好。" : "已打包 " + archive.reportCount + " 場戰報。"
      + (archive.missing ? " 另有 " + archive.missing + " 場的比分與結果可在逐場戰績查看。" : "");
    if (navigator.share && navigator.canShare) {
      const share = { files: [new File([archive.blob], archive.name, { type: archive.blob.type })] };
      if (navigator.canShare(share)) {
        const button = document.getElementById("export-share");
        button.hidden = false;
        button.addEventListener("click", () => {
          navigator.share(share).catch(error => {
            if (error.name !== "AbortError") status.textContent = "分享暫時無法使用，請按「下載 ZIP」。";
          });
        });
      }
    }
    link.focus();
  } catch (error) {
    if (inDialog()) status.textContent = "無法整理結果檔。" + (error instanceof Error ? error.message : String(error));
  }
}

async function runRanked(count) {
  if (!RANKED_COUNTS.includes(count) || !snapshot || !archive) return;
  await refreshLocalSaves();
  const cards = historyIndex.groups.map(group => group.card);
  if (cards.length < 2) {
    render();
    throw new Error("需要至少兩套已選完的陣容才能開始排位賽。");
  }
  page.rankedRun = { done: 0, total: count };
  announce("");
  render();
  try {
    const models = await loadForecastData();
    const source = withBaserunning(await poolForRosters(await ratedPool(snapshot), "ranked", cards, models), archive);
    const result = await command("ranked", { cards, source, count }, ({ done, total }) => {
      page.rankedRun.done = done;
      document.getElementById("ranked-progress").value = done;
      document.getElementById("ranked-progress-label").textContent = "已模擬 " + done.toLocaleString("zh-TW")
        + " / " + total.toLocaleString("zh-TW") + " 個球季";
    });
    page.rankedResult = { ...result, date: new Date().toISOString() };
    try {
      await saveRankedResult(page.rankedResult);
    } catch {
      announce("排位模擬已完成。瀏覽器暫時無法保存本輪結果。", "error");
    }
  } finally {
    page.rankedRun = null;
    render();
  }
}

function downloadRosterFile(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function downloadRosterCard(id) {
  const card = id ? findRoster(id)?.card : rosterCard(save);
  if (!card) throw new Error("找不到要下載的陣容卡。");
  const name = card.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ").trim() || "MLB";
  downloadRosterFile(exportRosterCard(card), name + " " + card.year + " 陣容卡.json");
}

async function addArenaCards(form) {
  if (!snapshot || !archive) throw new Error("MLB 名單仍在讀取中");
  const values = new FormData(form);
  const file = values.get("cardFile");
  const text = (file?.name ? await file.text() : String(values.get("card") ?? "")).trim();
  if (!text) throw new Error("請選擇陣容卡檔案，或貼上陣容卡文字。");
  const data = parseRosterCards(text);
  await refreshLocalSaves();
  const incoming = data.filter(card => !findRoster(card.id));
  if (!incoming.length) {
    announce("檔案中的陣容都已在陣容庫中。");
    return;
  }
  const currentSnapshot = snapshot;
  let source = await ratedPool(currentSnapshot);
  if (incoming.some(card => card.ids.some(id => !source.players[id]))) {
    await checkRoster();
    if (snapshot !== currentSnapshot) source = await ratedPool(snapshot);
  }
  const suffix = "cards|" + crypto.randomUUID();
  const combined = await poolForRosters(source, suffix, incoming.map(({ ids }) => ({ ids })), await loadForecastData());
  const importedPool = { ...combined, key: source.key + "|" + suffix };
  const cards = incoming.map(card => {
    try { return importRosterCard(card, importedPool, { refreshLineup: true }); }
    catch (error) { throw new Error("「" + card.name + "」無法匯入。" + error.message); }
  });
  await storeRosters(cards, importedPool);
  await refreshLocalSaves();
  render();
  const select = document.getElementById("arena-rival");
  select.value = cards[0].id;
  updateArenaOptions(select.form);
  const duplicateCount = data.length - cards.length;
  const adjustedCount = cards.filter(card => card.lineupAdjusted).length;
  announce((data.length === 1 ? "已匯入「" + cards[0].name + "」。" : "已匯入 " + cards.length + " 隊。")
    + (duplicateCount ? duplicateCount + " 隊已在陣容庫中。" : "")
    + (adjustedCount ? adjustedCount + " 隊的舊排陣已依目前守位與投手資格調整。" : "")
    + "可在「繼續遊戲」開啟，或帶入 32 隊擂台。");
}

async function openingPage() {
  const url = new URL(location.href);
  const id = url.searchParams.get("save");
  const [storage, source] = await Promise.allSettled([refreshLocalSaves(), loadSource(), loadPublicRosters()]);
  if (storage.status === "rejected") announce("目前無法開啟本機存檔。請使用允許網站儲存資料的瀏覽器。", "error");
  if (source.status === "rejected") announce("開局資料暫時無法讀取。已有存檔仍可繼續。", "error");
  const group = findRoster(url.searchParams.get("roster"));
  if (id && saves.some(row => row.id === id)) {
    render();
    page.rosterId = group?.card.id ?? "";
    await resume(id, url.hash);
  } else if (url.hash === "#ranked" && storage.status === "fulfilled") await openRanked(false);
  else if (group) openRoster(group.card.id);
  else {
    render();
    const challenge = url.searchParams.get("challenge");
    if (challenge) choosePublicRival(challenge);
  }
}

function askDeleteRoster(id) {
  const group = findRoster(id);
  if (!group) throw new Error("找不到這套陣容。");
  const shared = group.records.filter(({ save }) => save.arena && !save.arena.rival.published
    && findRoster(save.arena.rival.id) && findRoster(save.id)).length;
  showModal("刪除陣容", '<div class="stack"><p>確定刪除「<strong>' + html(group.card.name) + '</strong>」？</p>'
    + '<p>將刪除這套 40 人名單' + (group.records.length > shared ? "及 " + (group.records.length - shared) + " 筆專屬球季紀錄與戰報" : "")
    + '。刪除後無法復原。</p>'
    + (shared ? '<p>另有 ' + shared + ' 筆共用對戰紀錄，仍可從對方陣容查看。</p>' : "")
    + '<p class="help">相關擂台積分與包含此隊的排位賽快取也會移除。</p>'
    + '<div class="buttons">' + button("確認刪除陣容", "confirm-delete-roster", {
      cls: "btn-danger", data: 'data-id="' + html(id) + '"',
    }) + '</div></div>', "取消");
}

async function removeRoster(id) {
  const group = findRoster(id);
  if (!["home", "roster"].includes(page.view) || !group || !dialog.open) return;
  try {
    await deleteRoster(group);
    page.rankedResult = null;
  } finally {
    dialog.close();
    await refreshLocalSaves();
    if (page.view === "roster" && !findRoster(page.rosterId)) goHome();
    else render();
  }
  announce("已刪除陣容「" + group.card.name + "」。");
}

function askDeleteSave(id) {
  const target = saves.find(row => row.id === id);
  if (!target) throw new Error("找不到這份存檔");
  showModal("刪除存檔", '<div class="stack"><p><strong>' + html(target.name) + '</strong><br><span class="meta">'
    + html(saveDescription(target)) + '</span></p><p>'
    + (target.arena && target.phase !== "draft" ? '兩隊共用這一季的戰報。刪除後，兩套陣容都會移除這筆紀錄。'
      : '這一局的選秀紀錄、戰報與數據都會刪除。')
    + '刪除後無法復原。</p>'
    + '<div class="buttons">' + button("確認刪除", "confirm-delete-save", {
      cls: "btn-danger", data: 'data-id="' + html(id) + '"',
    }) + '</div></div>', "取消");
}

async function removeSave(id) {
  const target = saves.find(row => row.id === id);
  if (!["home", "roster"].includes(page.view) || !dialog.open || !target) return;
  try {
    await deleteSave(id, target.rev, historyIndex.idFor(id));
  } finally {
    dialog.close();
    await refreshLocalSaves();
    if (page.view === "roster" && !findRoster(page.rosterId)) goHome();
    else render();
  }
  announce("已刪除「" + target.name + "」的存檔。");
  const next = document.querySelector('.save-list button[data-action="continue"]') ?? document.querySelector('#new-game button[type="submit"]');
  next?.focus({ preventScroll: true });
}

function goHome() {
  const fromRoster = page.view === "roster";
  page.rosterId = "";
  page.rosterTab = "";
  moveTo("home", !fromRoster);
  if (fromRoster) document.getElementById("saved-rosters")?.scrollIntoView({ block: "start" });
}

function defaultOpening(name = "我的球隊") {
  return withHomePark({ name, expansion: leagueOptions() });
}

async function openSettings() {
  const arena = page.view === "home" && page.homeMode === "arena";
  const form = document.getElementById(arena ? "new-arena" : "new-game");
  let source = save;
  if (form) {
    if (arena && form.elements.arenaMode.value === "saved") return announce("帶入兩隊陣容後，可在開季陣容調整第 32 隊的基礎設定。");
    if (!arena && form.elements.mode.value !== "league") return announce("雙隊對戰沒有擴編主場設定，請先切換至擴編聯賽。");
    if (!arena) selectHomeMode("league");
    const initial = arena ? arenaOpening : opening;
    const name = form.elements.name.value.trim() || initial.name;
    const park = initial.expansion.homePark;
    source = { ...initial, arena, name, expansion: { ...initial.expansion,
      homePark: park.name === initial.name + "主場" ? { ...park, name: name + "主場" } : park } };
  }
  if (!source?.expansion) return;
  const panel = settingsPanel(source, (!form && pool?.parks) || (await loadForecastData()).minor.parks);
  showModal("⚙️ 基礎設定", panel.markup, "取消");
  dialog.scrollTop = 0;
  panel.bind(dialog.querySelector("#basic-form"), next => inAction(async () => {
    if (form) {
      form.elements.name.value = next.name;
      if (arena) {
        arenaOpening = next;
        updateArenaOptions(form);
      } else {
        opening = next;
        updateOpeningOptions();
      }
    } else {
      const plan = leaguePlan && createLeague(leagueInput(next), pool);
      if (plan && next.phase === "season" && !next.played.length) next = startLeague(next, plan);
      const renameId = next.name !== save.name && save.phase !== "draft"
        ? historyIndex.idFor(save.cardId ?? save.replayOf ?? save.id) : undefined;
      save = await writeSave(next, { renameId });
      if (plan) {
        leaguePlan = plan;
        await ensureWorker();
        await command("league-plan", { save: leagueInput(save) });
        page.forecast = await loadAnalysis(save.id, forecastKey());
      }
      if (renameId) await refreshLocalSaves();
      render();
    }
    dialog.close();
    announce("已套用基礎設定。");
  }));
}

const actions = {
  "basic-settings": openSettings,
  seed: () => { document.getElementById("start-seed").value = page.seed = makeSeed(); },
  "refresh-pool": refreshSource,
  reload: () => location.reload(),
  continue: el => resume(el.dataset.id, el.dataset.view),
  "delete-roster": el => askDeleteRoster(el.dataset.id),
  "confirm-delete-roster": el => removeRoster(el.dataset.id),
  "delete-save": el => askDeleteSave(el.dataset.id),
  "confirm-delete-save": el => removeSave(el.dataset.id),
  home: async () => { await refreshLocalSaves(); goHome(); },
  "home-mode": el => selectHomeMode(el.dataset.mode),
  "screen-tab": el => {
    const group = el.closest("[data-screen-group]");
    page.screenSections[group.dataset.screenGroup] = el.dataset.section;
    for (const control of group.querySelectorAll('[data-action="screen-tab"]')) {
      const active = control === el;
      control.setAttribute("aria-selected", String(active));
      control.tabIndex = active ? 0 : -1;
      document.getElementById(control.getAttribute("aria-controls")).hidden = !active;
    }
  },
  "draft-filter": el => {
    page.position = el.dataset.position;
    for (const filter of document.querySelectorAll('[data-action="draft-filter"]')) {
      filter.setAttribute("aria-pressed", String(filter === el));
    }
    document.getElementById("draft-candidates").innerHTML = availableList(page.round, page);
  },
  "report-tab": el => selectReportTab(el.dataset.tab),
  "report-team": el => {
    page.reportSide = Number(el.dataset.side);
    for (const control of dialog.querySelectorAll('[data-action="report-team"]')) {
      control.setAttribute("aria-pressed", String(control === el));
    }
    for (const section of dialog.querySelectorAll('[data-report-team]')) section.hidden = Number(section.dataset.reportTeam) !== page.reportSide;
  },
  "open-roster": el => openRoster(el.dataset.id),
  "rename-roster": editRosterName,
  "public-arena-challenge": el => choosePublicRival(el.dataset.id),
  "open-ranked": () => openRanked(),
  "run-ranked": el => runRanked(Number(el.dataset.count)),
  "download-season": () => downloadResults(),
  "download-ranked": () => downloadResults(true),
  "download-roster-card": el => downloadRosterCard(el.dataset.id),
  "back-roster": async () => { await refreshLocalSaves(); openRoster(page.rosterId, page.rosterTab); },
  "roster-tab": el => {
    page.rosterTab = el.dataset.tab;
    render();
    document.querySelector('.roster-tabs [aria-current="page"]')?.focus({ preventScroll: true });
  },
  "roster-replay": rosterReplay,
  "edit-roster": editRoster,
  "arena-card": async el => {
    const id = el.dataset.id;
    const card = id ? findRoster(id)?.card : rosterCard(save);
    const source = id && card ? await loadPool(card.poolKey) : pool;
    if (!card || !source) throw new Error("找不到這張陣容卡的球員資料");
    showModal(html(card.name), arenaCardView(card, source, id));
    rosterCardPool = source;
  },
  method,
  view: el => el.dataset.view === "forecast" ? openForecast() : moveTo(el.dataset.view),
  "run-forecast": runForecast,
  "forecast-section": el => { page.forecastSection = el.dataset.tab; render(); },
  "draft-stats": el => {
    const id = Number(el.dataset.player);
    return showDraftPlayerStats(dialog.contains(el) ? rosterCardPool?.players[id] : draftStatsPlayer(id));
  },
  "draft-history-year": el => {
    const card = el.closest(".draft-player-history");
    if (el.dataset.year === card.dataset.year) return;
    selectDraftYear(card, Number(el.dataset.year));
    draftStatsDialog.scrollTop = 0;
  },
  pick: el => togglePick(+el.dataset.player),
  "draft-depth": () => showModal("我的守位深度", depthSheet(save, pool, [...page.selected]), "關閉", false, "depth"),
  "confirm-picks": el => confirmPicks(+el.dataset.round),
  "order-bat": el => configChange(config => swap(config.lineup, +el.dataset.index, +el.dataset.index + +el.dataset.step)),
  "league-order": el => configChange(config => {
    const lineup = platoonPlan(config, el.dataset.hand);
    swap(lineup, +el.dataset.index, +el.dataset.index + +el.dataset.step);
  }),
  "order-bench": el => configChange(config => swap(config.bench, +el.dataset.index, +el.dataset.index + +el.dataset.step)),
  "auto-lineup": () => configChange(config => Object.assign(config, automaticLineup(save.rosters[0].map(id => pool.players[id])))),
  "edit-opening-roster": () => {
    if (save.phase !== "lineup" || !leaguePlan) return;
    showModal("編輯開季 26 人", openingRosterEditor(save, leaguePlan.pool, leaguePlan.teams[0]), "取消");
    updateRosterEditor(document.getElementById("opening-roster-form"));
  },
  "reset-opening-roster": async () => {
    await configChange(config => { delete config.openingRoster; });
    dialog.close();
    announce("已恢復自動選擇開季名單。");
  },
  "move-pitcher-callup": el => pitcherCallupChange(order => {
    const index = order.indexOf(Number(el.dataset.id));
    if (index >= 0) swap(order, index, index + Number(el.dataset.step));
  }),
  "remove-pitcher-callup": el => configChange(config => {
    config.pitcherCallups = config.pitcherCallups.filter(id => id !== Number(el.dataset.id));
  }),
  "start-season": beginSeason,
  "replay-season": replay,
  simulate: el => simulate(el.dataset.mode),
  pause: () => { page.pausing = true; render(); },
  month: el => {
    page.month = el.dataset.month;
    document.getElementById("schedule-month").value = page.month;
    updateSchedule(save, schedule, page.month);
    document.getElementById("schedule").scrollIntoView({ block: "start" });
  },
  "league-month-report": el => {
    const row = save.league.months.find(row => row.month === el.dataset.month);
    showModal(html(row.month) + " 月底報表", leagueMonthReport(row, leaguePlan.pool, leaguePlan));
  },
  "league-section": async el => {
    await readWeekSection(el.dataset.section);
    render();
    setRoute();
    document.querySelector('button[data-section="' + el.dataset.section + '"]')?.focus({ preventScroll: true });
  },
  "team-stat-scope": async el => {
    await readWeekSection("stats", page.weekKey, el.dataset.scope);
    render();
    document.querySelector('button[data-scope="' + el.dataset.scope + '"]')?.focus({ preventScroll: true });
  },
  "arena-stat-club": async el => {
    page.statClub = +el.dataset.club;
    await readWeekSection("stats", page.weekKey, "regular");
    render();
    document.querySelector('button[data-club="' + el.dataset.club + '"]')?.focus({ preventScroll: true });
  },
  "leader-page": el => {
    page.leaders.index += Number(el.dataset.step);
    refreshLeaderResults();
    const pager = document.querySelector(".league-leader-pager");
    const next = pager?.querySelector('button[data-step="' + el.dataset.step + '"]:enabled') ?? pager?.querySelector("button:enabled");
    next?.focus({ preventScroll: true });
  },
  report: el => openReport(reportKey(el.dataset.game)),
  "report-example": el => reportExample(+el.dataset.game),
  event: el => showEvent(+el.dataset.event),
  "why-game": whyGame,
  player: el => {
    const id = +el.dataset.player;
    const playerPool = leaguePlan?.pool ?? pool;
    showModal(labelFor(playerPool, id), seasonPlayer(leaguePlan ? leagueStatsView() : save, playerPool, id, leaguePlan ? statsLabel() : "整季"));
  },
  "player-game": async el => {
    const target = document.getElementById("player-game-detail");
    if (!target) return;
    const game = await loadGame(save.id, reportKey(el.dataset.game));
    target.innerHTML = individualGame(game, save, leaguePlan?.pool ?? pool, +el.dataset.player);
    target.scrollIntoView({ block: "nearest" });
  },
};

function platoonPlan(config, hand) {
  const dh = manualDesignatedHitter(config, hand);
  config.platoon ??= {};
  const lineup = config.platoon[hand] ??= structuredClone(config.lineup);
  lineup.find(slot => slot.position === "DH").id = dh;
  return lineup;
}

function setLineupPlayer(lineup, index, value) {
  const slot = lineup[index];
  const id = value === "" ? null : Number(value);
  if (id != null && !canField(pool.players[id], slot.position)) throw new Error("此球員沒有這個守位的出賽資格");
  const other = id == null ? null : lineup.find(row => row !== slot && row.id === id);
  if (other) other.id = canField(pool.players[slot.id], other.position) ? slot.id : null;
  slot.id = id;
}

async function inAction(operation) {
  if (page.busy) return;
  page.busy = true;
  try {
    await operation();
  } catch (error) {
    announce(error instanceof Error ? error.message : String(error), "error");
  } finally {
    page.busy = false;
  }
}

document.addEventListener("click", event => {
  const node = event.target.closest("button[data-action]");
  if (!node) return;
  const action = node.dataset.action;
  if (action === "sort-ranked") {
    page.rankedSort = node.dataset.sort;
    updateRankedSort(node, page.rankedResult);
    return;
  }
  if (action === "pause") {
    actions.pause();
    return;
  }
  if (page.running) {
    announce("球季正在模擬，請等本場存檔或按下暫停。");
    return;
  }
  const operation = actions[action];
  if (operation) void inAction(() => operation(node));
});

document.addEventListener("submit", event => {
  const form = event.target;
  const starts = ["new-game", "new-arena", "roster-arena"].includes(form.id);
  if (!starts && !["import-arena-card", "text-pick", "compare-form", "draft-detail", "opening-roster-form", "add-pitcher-callup", "rename-roster-form"].includes(form.id)) return;
  event.preventDefault();
  void inAction(() => {
    if (starts) return startNew(form);
    if (form.id === "rename-roster-form") return saveRosterName(form);
    if (form.id === "import-arena-card") return addArenaCards(form);
    if (form.id === "opening-roster-form") return applyOpeningRoster(form);
    const values = new FormData(form);
    if (form.id === "add-pitcher-callup") return pitcherCallupChange(order => { order.push(Number(values.get("pitcher"))); });
    if (form.id === "text-pick") return textualPicks(String(values.get("picktext")));
    if (form.id === "draft-detail") {
      return showDraftPlayerStats(draftStatsPlayer(Number(values.get("player"))));
    }
    const [left, right] = values.getAll("comparison").map(Number);
    if (left === right) throw new Error("請選兩位不同球員比較");
    showModal("球員數據比較", comparison(pool.players[left], pool.players[right]));
  });
});

document.addEventListener("input", ({ target }) => {
  if (target.id === "draft-search") {
    page.search = target.value;
    document.getElementById("draft-candidates").innerHTML = availableList(page.round, page);
  }
  if (target.id === "season-player-search") {
    page.filters.search = target.value;
    document.getElementById("season-player-results").innerHTML = leaguePlan
      ? playerTable(leagueStatsView(), leaguePlan.pool, page.filters, statsLabel()) : playerTable(save, pool, page.filters);
  }
  if (target.id === "league-leader-search") {
    page.leaders.search = target.value;
    page.leaders.index = 0;
    refreshLeaderResults();
  }
});

document.addEventListener("change", ({ target }) => {
  const value = target.value;
  if (["ranked-first", "ranked-second"].includes(target.id)) {
    const first = document.getElementById("ranked-first").value;
    const second = document.getElementById("ranked-second").value;
    document.getElementById("ranked-pair-result").innerHTML = rankedPair(page.rankedResult, first, second);
  }
  if (target.form?.id === "opening-roster-form") {
    if (target.checked) {
      for (const input of target.form.querySelectorAll('input[value="' + Number(value) + '"]:checked')) {
        if (input !== target && !input.disabled) input.checked = false;
      }
    }
    updateRosterEditor(target.form);
  }
  if (target.id === "game-mode") updateOpeningOptions();
  if (target.form?.id === "new-arena") updateArenaOptions(target.form);
  if (target.id === "league-lineup-hand") {
    page.hand = value;
    render();
    document.getElementById("league-lineup-hand")?.focus({ preventScroll: true });
  }
  if (target.id === "league-month") {
    page.month = value;
    render();
    document.getElementById("league-archive").open = true;
    document.getElementById("league-month")?.focus({ preventScroll: true });
  }
  if (target.id === "league-week") void inAction(async () => {
    await readWeekSection(page.leagueSection, value);
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  });
  if (target.id === "league-bullpen") void inAction(() => configChange(config => { config.strategy = value; }));
  if (target.id === "forecast-side" || target.id === "forecast-game") {
    if (target.id === "forecast-side") page.forecastSide = +value;
    else page.forecastGame = +value;
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  }
  if (target.id === "draft-position") {
    page.position = value;
    document.getElementById("draft-candidates").innerHTML = availableList(page.round, page);
  }
  if (target.id === "schedule-month") {
    page.month = value;
    updateSchedule(save, schedule, page.month);
  }
  if (target.id === "report-half") {
    page.half = value;
    page.event = null;
    setRoute();
    document.getElementById("half-events").innerHTML = reportHalf();
  }
  if (target.id === "analysis-side") {
    page.analysisSide = +value;
    render();
    document.getElementById("analysis-side").focus({ preventScroll: true });
  }
  if (["season-player-team", "season-player-type", "season-player-sort"].includes(target.id)) {
    const key = target.id.split("-").at(-1);
    page.filters[key] = value;
    if (key === "type") page.filters.sort = DEFAULT_PLAYER_SORT[value];
    render();
    document.getElementById(target.id).focus({ preventScroll: true });
  }
  if (target.id === "league-leader-type" || target.id === "league-leader-metric") {
    if (target.id === "league-leader-type") {
      page.leaders.type = value;
      page.leaders.metric = DEFAULT_LEADER_METRIC[value];
    } else page.leaders.metric = value;
    page.leaders.index = 0;
    render();
    document.getElementById(target.id)?.focus({ preventScroll: true });
  }
  if (target.dataset.lineupSlot != null) void inAction(() => configChange(config =>
    setLineupPlayer(config.lineup, +target.dataset.lineupSlot, value)));
  if (target.dataset.leagueSlot != null) void inAction(() => configChange(config => {
    const hand = target.dataset.hand;
    const index = +target.dataset.leagueSlot;
    const lineup = platoonPlan(config, hand);
    const dh = lineup.find(slot => slot.position === "DH");
    const previousDH = dh.id;
    setLineupPlayer(lineup, index, value);
    if (lineup[index] !== dh && dh.id !== previousDH) dh.id = null;
    config.manualDH ??= {};
    config.manualDH[hand] = dh.id != null;
  }));
  if (target.dataset.rotation != null) void inAction(() => configChange(config => {
    const index = +target.dataset.rotation;
    const selected = value === "" ? null : Number(value);
    const previous = selected == null ? -1 : config.rotation.indexOf(selected);
    if (previous >= 0) swap(config.rotation, index, previous);
    else config.rotation[index] = selected;
    if (config.rotation.includes(config.closer)) config.closer = null;
  }));
  if (target.hasAttribute("data-closer")) void inAction(() => configChange(config => { config.closer = value === "" ? null : Number(value); }));
});

window.addEventListener("resize", () => {
  if (page.view === "season") drawWins(save.played);
});

if ("serviceWorker" in navigator) {
  void navigator.serviceWorker.register(new URL("../service-worker.js", import.meta.url)).catch(() => {});
}
void inAction(openingPage);
