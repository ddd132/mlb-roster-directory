import { addGameTotals } from "./box-score.js";
import { postseasonGames } from "./league-playoffs.js";
import { SERIES_GAMES } from "./league-schedule.js";

const SERIES_PER_WEEK = 2;
const GAMES_PER_WEEK = SERIES_GAMES * SERIES_PER_WEEK;
const seriesForClub = post => postseasonGames(post).filter(series => series.clubs.includes(0));
const playedSeries = post => seriesForClub(post).filter(series => series.winner != null).length;

export const gameId = game => game.postseason ? "P" + String(game.number - 162).padStart(3, "0")
  : "G" + String(game.number).padStart(3, "0");

export function clubInPlayoffs(league) {
  return league.qualified && !seriesForClub(league.post).some(series => series.winner != null && series.winner !== 0);
}

export function leagueWeeks(save, schedule) {
  const count = Math.max(1, Math.ceil(save.played.length / GAMES_PER_WEEK));
  const weeks = Array.from({ length: count }, (_, index) => {
    const start = index * GAMES_PER_WEEK;
    const end = start + GAMES_PER_WEEK;
    const results = save.played.slice(start, end);
    const games = schedule.slice(start, end).map((row, i) => results[i] ?? row);
    return { key: "regular-" + index, label: "第 " + (index + 1) + " 週", games, results };
  });
  const post = save.league.postGames;
  const series = [...new Set(post.map(row => row.series))];
  for (let i = 0; i < series.length; i += SERIES_PER_WEEK) {
    const ids = series.slice(i, i + SERIES_PER_WEEK);
    const games = post.filter(row => ids.includes(row.series));
    weeks.push({ key: "post-" + i, label: "季後賽第 " + (i / SERIES_PER_WEEK + 1) + " 週", games, results: games });
  }
  return weeks;
}

export function leagueBatchGoal(save, mode) {
  const n = save.played.length;
  if (save.phase === "season") {
    const span = mode === "week" ? GAMES_PER_WEEK : mode === "series" ? SERIES_GAMES : 1;
    return { regular: Math.min(162, (Math.floor(n / span) + 1) * span) };
  }
  if (mode === "one") return { post: save.league.postGames.length + 1 };
  const completed = playedSeries(save.league.post);
  const span = mode === "week" ? SERIES_PER_WEEK : 1;
  return { series: (Math.floor(completed / span) + 1) * span };
}

export function leagueBatchComplete(save, goal) {
  if (goal.regular != null) return save.played.length >= goal.regular;
  if (goal.post != null) return save.league.postGames.length >= goal.post;
  return playedSeries(save.league.post) >= goal.series || !clubInPlayoffs(save.league);
}

export function clubReportStats(games) {
  let totals = {};
  const played = games.map(game => {
    const statuses = game.teams.map(team => team.appearances.map(row => [row.id, row.status]));
    totals = addGameTotals(totals, game, statuses[0].map(([id]) => id));
    return { number: game.number, statuses };
  });
  return { totals, played };
}

export function clubPlayerStats(save, { totals = save.totals, played = save.played } = {}) {
  const ids = new Set(save.rosters[0]);
  for (const game of played) {
    for (const [id] of game.statuses?.[0] ?? []) {
      const stats = totals[id];
      if (stats?.bat.G || stats?.pitch.G || Object.values(stats?.field ?? {}).some(row => row.G)) ids.add(id);
    }
  }
  return { ...save, rosters: [[...ids], []], totals, played };
}
