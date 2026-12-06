import { isLegacyReserve } from "./callups.js";
import { playerWar } from "./war.js";
import { BAT_KEYS, BAT_WAR_KEYS, PITCH_KEYS, PITCH_WAR_KEYS, compareStatistic, fieldTotals, rates, statisticValue } from "./box-score.js";

const original = {
  bat: ["PA", "AB", "H", "2B", "3B", "HR", "RBI", "BB", "HBP", "SF"],
  pitch: ["G", "GS", "O", "ER", "SO", "W", "SV"],
};
const pitchDetails = ["H", "BB", "R"];
const withPitchDetails = { bat: original.bat, pitch: [...original.pitch, ...pitchDetails] };
const full = { bat: [...BAT_KEYS, ...BAT_WAR_KEYS], pitch: [...PITCH_KEYS, ...PITCH_WAR_KEYS] };
const battingTitles = ["AVG", "OBP", "SLG"];
const rateStats = { bat: [...battingTitles, "OPS"], pitch: ["ERA", "WHIP", "RA9"], field: [] };
const leaderSource = {
  bat: { key: "bat", sample: "PA", role: "hitting" },
  pitch: { key: "awardPitch", sample: "O", role: "pitching" },
  field: { key: "field", sample: "Plays" },
};

export const isRateStat = (type, metric) => rateStats[type].includes(metric);
export const leaderMinimum = (type, games) => type === "bat" ? Math.round(games * 3.1) : type === "pitch" ? games * 3 : 0;

export function leagueStatCoverage(league) {
  if (league.statCoverage) return league.statCoverage;
  if (!league.cursor) return "full";
  const playedPostseason = Object.values(league.records).some(record => record.post?.w || record.post?.l);
  return playedPostseason ? "original" : "regular-pitching";
}

export function leagueStatKeys(league) {
  const coverage = leagueStatCoverage(league);
  if (coverage === "full") return full;
  const tracked = coverage === "regular-pitching" ? withPitchDetails : original;
  return league.version === "1.0.0" ? { ...tracked, pitch: tracked.pitch.filter(key => key !== "G" && key !== "GS") } : tracked;
}

export function prepareLeagueStats(league) {
  if (league.statCoverage) return;
  league.statCoverage = leagueStatCoverage(league);
  if (league.statCoverage !== "regular-pitching") return;
  // Old saves kept these counts together with postseason totals. Copy them before playoff games mix the two.
  for (const record of Object.values(league.records)) {
    for (const [id, line] of Object.entries(record.awardPitch ?? {})) {
      const totals = record.pitching?.[id];
      if (totals) for (const key of pitchDetails) line[key] ??= totals[key];
    }
  }
}

export function leaguePlayerRanks(league, plan, type, metric, env) {
  const { key, sample, role } = leaderSource[type];
  const fielding = type === "field";
  const rate = isRateStat(type, metric);
  const legacyPitchDetails = type === "pitch" && !league.statCoverage && leagueStatCoverage(league) === "regular-pitching";
  const rows = Object.values(plan.teams).flatMap(team => {
    const record = league.records[team.id];
    const totals = record?.[key] ?? {};
    const games = (record?.regular?.w ?? 0) + (record?.regular?.l ?? 0);
    const minimum = leaderMinimum(type, games);
    const ids = new Set(role ? team.ids.filter(id => plan.pool.players[id]?.roles.includes(role)) : []);
    for (const id of Object.keys(totals)) if (!isLegacyReserve(id)) ids.add(Number(id));
    return [...ids].flatMap(id => {
      const player = plan.pool.players[id] ?? { id, name: "球員 #" + id };
      const detail = legacyPitchDetails ? record?.pitching?.[id] : null;
      const raw = totals[id];
      const line = raw ? fielding ? fieldTotals(raw) : rates({ ...detail, ...raw }, type) : null;
      if (fielding && line?.OAA == null && line?.DRS == null) return [];
      if (env && line && !fielding) {
        const report = { bat: record.bat?.[id], pitch: record.awardPitch?.[id], field: env.clubs.get(team.id)?.field[id] };
        line.WAR = playerWar(report, player, env, team.id)[type];
      }
      return [{ team, player, line, value: statisticValue(line, metric), sample: line?.[sample] ?? 0, games, minimum }];
    });
  });
  rows.sort((a, b) => compareStatistic(metric, a.value, b.value) || b.sample - a.sample
    || a.player.name.localeCompare(b.player.name) || a.team.id - b.team.id || a.player.id - b.player.id);

  const ranked = [], unranked = [];
  for (const row of rows) {
    const qualifies = row.value != null && (!rate || row.sample >= row.minimum);
    (qualifies ? ranked : unranked).push(row);
  }
  const own = league.records[0]?.regular;
  const seasonComplete = own && own.w + own.l === plan.playerSchedule.length;
  if (seasonComplete && type === "bat" && battingTitles.includes(metric)) {
    // Rule 9.22(a) can award a completed-season title to a hitter who still leads with the missing PA scored as outs.
    let best = ranked[0]?.value ?? -Infinity;
    let winner;
    for (const row of unranked) {
      if (row.value == null) continue;
      const adjusted = rates({ ...row.line, AB: row.line.AB + row.minimum - row.sample }, "bat")[metric];
      if (adjusted != null && adjusted > best) {
        best = adjusted;
        winner = row;
      }
    }
    if (winner) {
      winner.titleException = true;
      ranked.unshift(winner);
      unranked.splice(unranked.indexOf(winner), 1);
    }
  }
  let previous, rank;
  const rankedRows = ranked.map((row, index) => {
    if (row.value !== previous) rank = index + 1;
    previous = row.value;
    return { ...row, rank };
  });
  return rankedRows.concat(unranked.map(row => ({ ...row, rank: null })));
}
