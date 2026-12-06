import { keyPlays } from "./analysis.js";
import { advanceLeague, createLeague } from "./expansion.js";
import { simulateGame } from "./game.js";
import { runForecast } from "./forecast.js";
import { runLeagueForecast } from "./league-forecast.js";
import { runRankedSeasons } from "./ranked.js";

let pool, league;
self.addEventListener("message", ({ data }) => {
  const { id, type } = data;
  try {
    if (type === "pool") { pool = data.pool; league = null; }
    if (type === "league-plan") league = createLeague(data.save, pool);
    const progress = (done, total) => self.postMessage({ id, progress: { done, total } });
    const result = type === "game" ? simulateGame(data.save, pool, data.schedule)
      : type === "league-game" ? advanceLeague(data.save, league)
      : type === "analysis" ? keyPlays(data.game, pool.league, data.seed)
        : type === "league-forecast" ? runLeagueForecast(data.save, league, { progress })
          : type === "ranked" ? runRankedSeasons(data.cards, data.source, { count: data.count, progress })
            : type === "forecast" ? runForecast(data.save, pool, data.archive, { progress }) : true;
    self.postMessage({ id, result });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
});
