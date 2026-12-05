import { advanceSeason, rates } from "./box-score.js";
import { battingValue, leagueLineup, pitchingValue, validateLineup } from "./draft.js";
import { simulateGame } from "./game.js";
import { catcherLimits, fieldTeam, leagueStarter, recentLoad, restingReliever } from "./lineup.js";
import { POSITIONS } from "./model.js";
import { beginPlayoffs, nextPlayoffRound, playoffMatch, playoffSeeds, ROUNDS } from "./league-playoffs.js";
import { EXPANSION_TEAM, gameDate, makeLeagueSchedule } from "./league-schedule.js";
import { leagueStatKeys, prepareLeagueStats } from "./league-stats.js";
import { calibrateLeaguePlayer } from "./league-talent.js";

export const LEAGUE_VERSION = "1.2.0";
const BASEBALL_SEASON = 162;
const blankRecord = () => ({ w: 0, l: 0, r: 0, ra: 0, recent: [], streak: 0 });
const blankClub = () => ({ regular: blankRecord(), post: blankRecord(), usage: {}, pitching: {}, bat: {}, awardPitch: {},
  opening: [], active: [], startingOuts: 0, bullpenOuts: 0, games: 0 });
const gamesPlayed = record => record.w + record.l;
const isPlayer = match => match.home === EXPANSION_TEAM || match.away === EXPANSION_TEAM;
const preference = player => player.roles.includes("pitching") ? pitchingValue(player) : battingValue(player);

function replacementPlayer(id, position, team, league, index) {
  const pitching = position === "P";
  const starter = pitching && index < 5;
  const report = value => ({ score: value, projection: pitching ? 4.90 : 75, right: pitching ? 5.32 : 75,
    left: pitching ? 5.32 : 75, sample: 0, conversion: 0, starter, role: starter ? "starter" : "relief",
    longRelief: starter, initial: 4.2, inningsCap: null });
  const defense = Object.fromEntries(POSITIONS.map(pos => [pos, { rating: pos === position ? 0 : -25,
    familiar: pos === position, errorRate: pos === position ? 0.022 : 0.056, source: "替補水準" }]));
  const profile = { rates: league, ground: 0.44, metrics: [0, 0], splits: {}, ability: 34, sample: 0, stat: null };
  return { id, team, position, name: "替補" + (pitching ? "投手 " + (index + 1) : position),
    replacement: true, roles: [pitching ? "pitching" : "hitting"], bats: "R", throws: "R", speed: 26,
    pitching: profile, hitting: profile, defense, pitchMix: { FF: 49, SI: 10, SL: 20, CH: 13, CU: 8 }, pitchContact: {},
    draftRating: { pitcher: report(32), hitter: report(35.5), field: [position], risk: 2, catcher: 0,
      defense: Object.fromEntries(POSITIONS.map(pos => [pos, pos === position ? 0 : -16])) } };
}

function fillClub(official, affiliates, pool) {
  const ids = official.length <= 40 ? [...official] : [...official]
    .sort((a, b) => preference(pool.players[b]) - preference(pool.players[a]) || a - b).slice(0, 40);
  const reserve = [...affiliates].sort((a, b) => preference(pool.players[b]) - preference(pool.players[a]) || a - b);
  for (const role of ["pitching", "hitting"]) {
    let count = ids.filter(id => pool.players[id].roles.includes(role)).length;
    for (const id of reserve) {
      if (count >= 13 || ids.length >= 40) break;
      if (pool.players[id].roles.includes(role) && !ids.includes(id)) {
        ids.push(id);
        count++;
      }
    }
  }
  for (const id of reserve) {
    if (ids.length >= 40) break;
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}

function clubConfig(roster, pool, requested, depth, calendar, site) {
  const config = leagueLineup(roster.map(id => pool.players[id]), requested ?? undefined);
  const manualHands = Object.keys(requested?.platoon ?? {});
  const plan = { ...config, manualHands, platoon: { right: config.lineup, left: config.lineup, ...config.platoon } };
  const opener = { ...calendar, clubs: [{ ...depth, name: site.name, games: 0 }] };
  const start = leagueStarter(roster, plan, pool, {}, opener, 0);
  const preview = ["R", "L"].map(hand => fieldTeam(roster, plan, pool, {}, opener, 0, start, hand));
  const [right, left] = preview;
  return { config: { ...plan, platoon: { right: config.platoon?.right ?? right.original, left: config.platoon?.left ?? left.original } }, opening: [...right.active],
    openingPitch: [...right.activePitch], starting: start.rotation.filter(id => right.activePitch.has(id)), highLeverage: [...right.high] };
}

export function createLeague(save, pool) {
  if (save.rosters[0].length !== 40 || !pool.parks) throw new Error("先完成 40 人選秀並載入聯盟資料");
  const options = save.expansion;
  const { days, playerSchedule } = makeLeagueSchedule(pool.teams, save.seed, save.year, options);
  const players = Object.fromEntries(Object.entries(pool.players).map(([id, player]) =>
    [id, calibrateLeaguePlayer(player, pool.league)]));
  const gamePool = { ...pool, players };
  const records = {};
  const draft = new Set(save.rosters[0]);
  const sites = [{ id: EXPANSION_TEAM, name: save.name, nameZh: save.name, shortNameZh: save.name,
    league: options.division.slice(0, 2), division: options.division,
    park: { name: save.name + "主場", runs: options.homePF, hr: options.homePF, hits: 100 + (options.homePF - 100) * 0.65 } },
  ...pool.teams.map(team => ({ id: team.id, name: team.nameZh, nameZh: team.nameZh, shortNameZh: team.shortNameZh,
    league: team.league, division: team.division, park: pool.parks[team.id] }))];
  const teams = {};
  for (const site of sites) {
    const club = pool.teams.find(team => team.id === site.id);
    const gone = club ? club.players.filter(id => draft.has(id)) : [];
    const ownership = id => {
      if (!draft.has(id)) return id;
      if (options.ownership === "expansion") return null;
      const copy = -2_000_000 - id;
      players[copy] = { ...players[id], id: copy, originalId: id };
      return copy;
    };
    const original = club ? club.players.map(ownership).filter(id => id != null) : save.rosters[0];
    const affiliates = (pool.affiliates[site.id] ?? []).map(ownership).filter(id => id != null);
    const ids = club ? fillClub(original, affiliates, gamePool) : original;
    const promoted = club ? ids.filter(id => !original.includes(id)) : [];
    const outsideLimit = original.filter(id => !ids.includes(id));
    const depth = { opening: [], reservePitch: [], reserveHit: [] };
    const positions = [...Array(13).fill("P"), ...POSITIONS, "C", "DH", "DH", "DH"];
    for (const [index, position] of positions.entries()) {
      const id = -100_000 - 40 * site.id - index;
      players[id] = replacementPlayer(id, position, site.id, pool.league, index);
      (position === "P" ? depth.reservePitch : depth.reserveHit).push(id);
    }
    const ready = clubConfig(ids, gamePool, club ? null : save.configs[0], depth, playerSchedule[0], site);
    teams[site.id] = { ...site, ...depth, ...ready, ids, gone, promoted, outsideLimit,
      reserves: ids.filter(id => !ready.opening.includes(id)) };
    records[site.id] = { ...blankClub(), opening: ready.opening, active: ready.opening };
  }
  const real = Object.values(teams).flatMap(team => team.ids);
  if (new Set(real).size !== real.length) throw new Error("球員歸屬出現重複，請重新檢查 40 人名單");
  for (const game of playerSchedule) game.park = teams[game.home === 0 ? 0 : game.opponent].park;
  return { days, playerSchedule, teams, pool: gamePool,
    initial: { version: LEAGUE_VERSION, statCoverage: "full", cursor: 0, records, post: null,
      postGames: [], postBat: {}, postPitch: {}, months: [] } };
}

export function startLeague(save, plan) {
  const ids = save.rosters[0];
  const config = save.configs[0];
  if (ids.length !== 40 || new Set(ids).size !== 40) throw new Error("請確認擴編隊已選滿 40 位不同球員");
  validateLineup(config, ids, true);
  for (const [hand, lineup] of Object.entries(config.platoon ?? {})) {
    try {
      validateLineup({ ...config, lineup }, ids, true);
    } catch (error) {
      throw new Error((hand === "left" ? "對左投打序" : "對右投打序") + "有誤。問題是" + error.message);
    }
  }
  const club = plan.teams[0];
  if (club.opening.length !== 26 || club.openingPitch.length > 13) throw new Error("開季登錄需有 26 人，投手最多 13 人");
  const { opening, openingPitch, starting, reserves } = club;
  const openingReport = { opening, openingPitch, starting, reserves, platoon: club.config.platoon };
  return { ...save, configs: [{ ...config, rotation: club.config.rotation, closer: club.config.closer }],
    phase: "season", league: { ...plan.initial, openingReport } };
}

export function standings(records) {
  return Object.entries(records).map(([id, row]) => ({ id: +id, ...row.regular }))
    .sort((a, b) => b.w / Math.max(1, gamesPlayed(b)) - a.w / Math.max(1, gamesPlayed(a))
      || (b.r - b.ra) - (a.r - a.ra) || b.w - a.w || a.id - b.id);
}

function applyResult(record, score, other) {
  const won = score > other;
  record[won ? "w" : "l"]++;
  record.r += score;
  record.ra += other;
  record.recent = record.recent.concat(won ? 1 : 0).slice(-10);
  record.streak = won ? Math.max(0, record.streak) + 1 : Math.min(0, record.streak) - 1;
}

function runMatch(save, plan, league, match, clock) {
  const special = isPlayer(match);
  const ids = special && match.home === 0 ? [0, match.away] : [match.away, match.home];
  const teams = ids.map(id => plan.teams[id]);
  const records = ids.map(id => league.records[id]);
  const post = Boolean(match.postseason);
  const statKeys = leagueStatKeys(league);
  const before = records.map(record => structuredClone(post ? record.post : record.regular));
  const number = special ? save.played.length + league.postGames.length + 1 : clock.day + 1;
  const info = { number, ...clock, home: ids.indexOf(match.home), opponent: special ? ids[1] : undefined,
    series: match.series, seriesGame: match.game, park: plan.teams[match.home].park, postseason: post, round: match.round,
    clubs: teams.map((team, side) => ({ name: team.name, games: records[side].games,
      startingOuts: records[side].startingOuts, bullpenOuts: records[side].bullpenOuts,
      opening: records[side].opening, reservePitch: team.reservePitch, reserveHit: team.reserveHit })) };
  const request = { seed: save.seed + "|league|" + match.home + "|" + match.away + "|" + clock.day, year: save.year,
    rosters: teams.map(team => team.ids), configs: teams.map(team => team.config), usage: records.map(record => record.usage) };
  const { game, usage } = simulateGame(request, plan.pool, info);
  const starters = game.teams.map(team => team.pitching[0].id);
  const previews = records.map((record, side) => rates(record.pitching[starters[side]] ?? { O: 0, H: 0, BB: 0, R: 0, ER: 0 }, "pitch"));
  const changes = [];
  for (const [side, team] of game.teams.entries()) {
    const record = records[side], beforeUsage = record.usage;
    const current = team.appearances.filter(row => ["starter", "bench", "substitute"].includes(row.status)).map(row => row.id);
    const called = current.filter(id => !record.active.includes(id) && (!record.opening.includes(id) || plan.pool.players[id].replacement));
    const returned = current.filter(id => !record.active.includes(id) && (beforeUsage[id]?.until ?? -1) >= 0
      && beforeUsage[id].until <= clock.day && (beforeUsage[id].until > (record.lastDay ?? -1)));
    changes.push({ called, returned, optioned: record.active.filter(id => !current.includes(id)), active: current });
    record.active = current;
    record.usage = usage[side];
    record.lastDay = clock.day;
    record.games++;
    for (const [index, pitcher] of team.pitching.entries()) {
      const stat = game.box[pitcher.id].pitch;
      if (!post) {
        if (index === 0) record.startingOuts += stat.O;
        else record.bullpenOuts += stat.O;
      }
      const totals = record.pitching[pitcher.id] ??= { O: 0, H: 0, BB: 0, R: 0, ER: 0 };
      for (const key of Object.keys(totals)) totals[key] += stat[key];
      if (!post) addStats(record.awardPitch ??= {}, pitcher.id, stat, statKeys.pitch);
    }
    if (!post) for (const id of team.hitters) addStats(record.bat ??= {}, id, game.box[id].bat, statKeys.bat);
    applyResult(post ? record.post : record.regular, game.score[side], game.score[1 - side]);
  }
  const winner = ids[game.score[0] > game.score[1] ? 0 : 1];
  if (special) {
    game.league = { ids, before, previews, changes, after: records.map(record => structuredClone(post ? record.post : record.regular)),
      next: null, ranks: null };
  }
  return { winner, game: special ? game : null, score: match.home === ids[0] ? game.score : [game.score[1], game.score[0]] };
}

function addStats(group, id, stat, keys) {
  const row = group[id] ??= {};
  for (const key of keys) row[key] = (row[key] ?? 0) + stat[key];
}

const leagueRow = (game, summary) => ({ ...summary, opponent: game.opponent, series: game.series, seriesGame: game.seriesGame,
  postseason: game.postseason, round: game.round, park: game.park });
const monthEnd = (next, game) => !next || next.date.slice(0, 7) !== game.date.slice(0, 7);

function nextBullpen(game, club, record, day) {
  const pitcher = game.teams[0].pitching;
  const arms = new Set(pitcher.slice(1).map(row => row.id));
  for (const id of record.active) {
    if (id !== pitcher[0].id && !club.config.rotation.includes(id) && record.usage[id]?.pitches) arms.add(id);
  }
  return [...arms].map(id => {
    const row = record.usage[id];
    const yesterday = row?.pitches?.find(([when]) => when === day - 1)?.[1] ?? 0;
    const consecutive = Boolean(yesterday && row.pitches.some(([when]) => when === day - 2));
    return { id, rest: restingReliever(row, day), yesterday, consecutive, load: recentLoad(row, day) };
  }).sort((a, b) => Number(b.rest) - Number(a.rest) || b.load - a.load);
}

function completeRegular(save, plan, league, game, former) {
  const updated = advanceSeason(save, game, [league.records[0].usage, league.records[game.opponent].usage]);
  const row = updated.played.pop();
  updated.played.push(leagueRow(game, row));
  const ranks = standings(league.records);
  const next = plan.playerSchedule[updated.played.length];
  game.league.ranks = ranks;
  const club = plan.teams[0], counter = league.records[0];
  if (next) {
    const opposing = plan.teams[next.opponent];
    const upcoming = { ...next, clubs: [{ ...club, games: counter.games }, { ...opposing, games: league.records[opposing.id].games }] };
    game.league.next = { ...next, starter: leagueStarter(club.ids, club.config, plan.pool, counter.usage, upcoming, 0).starter };
    game.league.bullpen = nextBullpen(game, club, counter, next.day);
  }
  if (monthEnd(next, game)) {
    const month = game.date.slice(0, 7);
    const section = updated.played.filter(match => match.date.startsWith(month));
    const wins = section.filter(match => match.winner === 0).length;
    league.months.push({ month, game: game.number, wins, losses: section.length - wins, standings: ranks,
      depth: club.ids.filter(id => !counter.opening.includes(id)).map(id => [id, updated.totals[id]?.bat.PA ?? 0, updated.totals[id]?.pitch.O ?? 0]),
      opening: league.records[0].opening.map(id => [id, updated.totals[id]?.bat.PA ?? 0, updated.totals[id]?.pitch.O ?? 0]),
      pitching: plan.teams[0].ids.filter(id => plan.pool.players[id].roles.includes("pitching"))
        .map(id => [id, counter.usage[id]?.outs ?? 0, plan.pool.players[id].draftRating?.pitcher.inningsCap]),
      catchers: club.ids.filter(id => counter.usage[id]?.caught).map(id =>
        [id, counter.usage[id].caught, counter.usage[id].catcherOuts, catcherLimits(plan.pool.players[id]).games]) });
  }
  if (updated.played.length === BASEBALL_SEASON) {
    const seeds = playoffSeeds(ranks, plan.teams, save.expansion);
    league.post = beginPlayoffs(seeds, former.day + 4);
    league.qualified = seeds.some(group => group.includes(0));
    updated.phase = "postseason";
  }
  return { ...updated, league };
}

function finalizePost(save, plan, league) {
  const post = league.post;
  while (post.champion == null) {
    const open = post.series.filter(series => series.winner == null);
    const day = Math.min(...open.map(series => playoffMatch(series).day));
    let play = null;
    for (const series of open) {
      const match = playoffMatch(series);
      if (match.day !== day) continue;
      const result = runMatch(save, plan, league, match, { day, date: gameDate(save.year, day) });
      series.games.push({ day, score: result.score, home: match.home, away: match.away });
      const side = series.clubs.indexOf(result.winner);
      series.wins[side]++;
      if (series.wins[side] === series.target) series.winner = result.winner;
      if (result.game) {
        play = result.game;
        play.league.seriesScore = [...series.wins];
        play.league.seriesClubs = [...series.clubs];
        play.league.stage = ROUNDS[series.round];
        play.league.ranks = standings(league.records);
        for (const id of play.teams[0].hitters) addStats(league.postBat, id, play.box[id].bat, ["PA", "H", "HR", "RBI"]);
        for (const { id } of play.teams[0].pitching) addStats(league.postPitch, id, play.box[id].pitch, ["O", "ER", "SO", "SV"]);
        league.postGames.push(leagueRow(play, { number: play.number, date: play.date, home: play.home,
          score: play.score, winner: result.winner === 0 ? 0 : 1, inning: play.inning,
          starters: play.teams.map(team => team.pitching[0].id), injuries: play.injuries }));
      }
    }
    nextPlayoffRound(post, day);
    if (play) {
      const upcoming = post.series.find(series => series.winner == null && series.clubs.includes(0));
      if (upcoming) {
        const match = playoffMatch(upcoming), opponent = match.home === 0 ? match.away : match.home;
        const club = plan.teams[0], counter = league.records[0];
        const scheduled = { ...match, clubs: [{ ...club, games: counter.games }] };
        play.league.next = { opponent, starter: leagueStarter(club.ids, club.config, plan.pool, counter.usage, scheduled, 0).starter };
        play.league.bullpen = nextBullpen(play, club, counter, match.day);
      }
      return { save: { ...save, league, phase: post.champion == null ? "postseason" : "complete" }, game: play };
    }
  }
  return { save: { ...save, phase: "complete", league }, game: null };
}

export function advanceLeague(save, plan) {
  const league = save.league;
  if (!league.cursor) league.version = LEAGUE_VERSION;
  prepareLeagueStats(league);
  if (save.phase === "postseason") return finalizePost(save, plan, league);
  let result = null, day;
  while (league.cursor < plan.days.length) {
    day = plan.days[league.cursor++];
    for (const match of day.games) {
      const running = runMatch(save, plan, league, match, { date: day.date, day: day.day });
      if (running.game) result = running;
    }
    if (result && save.played.length < BASEBALL_SEASON - 1) break;
  }
  if (!result) throw new Error("找不到下一場擴編球隊賽事");
  return { save: completeRegular(save, plan, league, result.game, day), game: result.game };
}
