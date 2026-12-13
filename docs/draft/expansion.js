import { addFieldStats, addGameTotals, advanceSeason, rates } from "./box-score.js";
import { arenaPlayerId, arenaRivalConfig } from "./arena.js";
import { battingValue, leagueLineup, pitchingValue, validateLineup } from "./draft.js";
import { callupBoard, callupSelector, teamCallups } from "./callups.js";
import { simulateGame } from "./game.js";
import { catcherLimits, fieldTeam, leagueStarter, recentLoad, restingReliever } from "./lineup.js";
import { beginPlayoffs, nextPlayoffRound, playoffMatch, playoffSeeds, rankClubs, recordMeeting, ROUNDS } from "./league-playoffs.js";
import { ARENA_RIVAL, EXPANSION_TEAM, gameDate, homeParkFor, makeArenaSchedule, makeLeagueSchedule } from "./league-schedule.js";
import { leagueStatKeys, prepareLeagueStats } from "./league-stats.js";
import { calibrateLeaguePlayer } from "./league-talent.js";
import { canStart, starterWorkload } from "./pitching-roles.js";

export const LEAGUE_VERSION = "1.8.1";
const BASEBALL_SEASON = 162;
const blankRecord = () => ({ w: 0, l: 0, r: 0, ra: 0, recent: [], streak: 0 });
const blankClub = () => ({ regular: blankRecord(), post: blankRecord(), usage: {}, pitching: {}, bat: {}, awardPitch: {}, field: {},
  opening: [], active: [], startingOuts: 0, bullpenOuts: 0, games: 0 });
const meetingsOf = records => Object.fromEntries(Object.entries(records).map(([id, row]) => [id, row.meetings]));
const isPlayer = match => match.home === EXPANSION_TEAM || match.away === EXPANSION_TEAM;
const preference = player => player.roles.includes("pitching") ? pitchingValue(player) : battingValue(player);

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

export function prepareClubLineup(roster, pool, requested, calendar, site, board, claims) {
  const config = leagueLineup(roster.map(id => pool.players[id]), requested ?? undefined);
  const manualHands = requested?.lineup ? ["right", "left"] : Object.keys(config.platoon ?? {});
  const plan = { ...config, manualHands, platoon: { right: config.lineup, left: config.lineup, ...config.platoon } };
  const opener = { ...calendar, clubs: [{ opening: [], roster, name: site.name, games: 0 }],
    callUp: callupSelector(pool, board, claims, [site.id]) };
  const ids = () => roster.concat(teamCallups(claims, site.id));
  const start = leagueStarter(ids(), plan, pool, {}, opener, 0);
  const right = fieldTeam(ids(), plan, pool, {}, opener, 0, start, "R");
  const left = fieldTeam(ids(), plan, pool, {}, opener, 0, start, "L");
  return { gameConfig: plan, config: { ...plan, platoon: { right: right.original, left: left.original } }, opening: [...right.active],
    openingPitch: [...right.activePitch], starting: [...new Set([start.starter, ...start.rotation])].filter(id => right.activePitch.has(id)),
    highLeverage: [...right.high] };
}

export function createLeague(save, pool) {
  if (save.rosters[0].length !== 40 || !pool.parks) throw new Error("先完成 40 人選秀並載入聯盟資料");
  const options = save.expansion;
  const rival = save.arena?.rival;
  const { days, playerSchedule, rivalSchedule } = rival ? makeArenaSchedule(pool.teams, save.seed, save.year)
    : makeLeagueSchedule(pool.teams, save.seed, save.year, options);
  const players = Object.fromEntries(Object.entries(pool.players).map(([id, player]) =>
    [id, calibrateLeaguePlayer(player, pool.league)]));
  const gamePool = { ...pool, players };
  const records = {};
  const draft = new Set([...save.rosters[0], ...(rival?.ids ?? [])]);
  if (rival) {
    if (rival.ids.length !== 40 || new Set(rival.ids).size !== 40) throw new Error("第 31 隊的陣容需要 40 位不同球員");
    for (const id of rival.ids) {
      if (!players[id]) throw new Error("找不到第 31 隊的球員 #" + id);
      const copy = arenaPlayerId(id);
      players[copy] = { ...players[id], id: copy, originalId: id };
    }
  }
  const rivalPF = options.rivalPF ?? (options.homePark ? 100 : options.homePF);
  const expansionSite = (id, name, seat) => ({ id, name, nameZh: name, shortNameZh: seat ? seat + " " + name : name,
    league: options.division.slice(0, 2), division: options.division,
    park: homeParkFor(id === EXPANSION_TEAM ? options : { homePF: rivalPF }, name) });
  const sites = [expansionSite(EXPANSION_TEAM, save.name, rival ? "T32" : ""),
  ...(rival ? [expansionSite(ARENA_RIVAL, rival.name, "T31")] : []),
  ...pool.teams.map(team => ({ id: team.id, name: team.nameZh, nameZh: team.nameZh, shortNameZh: team.shortNameZh,
    league: team.league, division: team.division, park: { ...pool.parks[team.id], ...pool.warParks?.[save.year]?.[team.id] } }))];
  const teams = {};
  for (const site of sites) {
    const club = pool.teams.find(team => team.id === site.id);
    const gone = club ? club.players.filter(id => draft.has(id)) : [];
    const ownership = id => {
      if (!draft.has(id)) return id;
      if (!rival && options.ownership === "expansion") return null;
      const copy = -2_000_000 - id;
      players[copy] = { ...players[id], id: copy, originalId: id };
      return copy;
    };
    const original = club ? club.players.map(ownership).filter(id => id != null)
      : site.id === ARENA_RIVAL ? rival.ids.map(arenaPlayerId) : save.rosters[0];
    const affiliates = (pool.affiliates[site.id] ?? []).map(ownership).filter(id => id != null);
    const ids = club ? fillClub(original, affiliates, gamePool) : original;
    const promoted = club ? ids.filter(id => !original.includes(id)) : [];
    const outsideLimit = original.filter(id => !ids.includes(id));
    teams[site.id] = { ...site, ids, gone, promoted, outsideLimit };
  }
  const rosters = Object.values(teams).map(team => team.ids);
  const real = rosters.flat();
  if (new Set(real).size !== real.length) throw new Error("球員歸屬出現重複，請重新檢查 40 人名單");
  const board = callupBoard(gamePool, rosters);
  const claims = { ...save.callups };
  for (const club of Object.values(teams)) {
    const requested = club.id === EXPANSION_TEAM ? save.configs[0] : club.id === ARENA_RIVAL ? arenaRivalConfig(rival.config) : null;
    const ready = prepareClubLineup(club.ids, gamePool, requested, playerSchedule[0], club, board, claims);
    Object.assign(club, ready, { reserves: club.ids.filter(id => !ready.opening.includes(id)), callups: teamCallups(claims, club.id) });
    records[club.id] = { ...blankClub(), opening: ready.opening, active: ready.opening };
  }
  for (const game of playerSchedule) game.park = teams[game.home === 0 ? 0 : game.opponent].park;
  for (const game of rivalSchedule ?? []) game.park = teams[game.home === 0 ? ARENA_RIVAL : game.opponent].park;
  return { days, playerSchedule, rivalSchedule, teams, callupBoard: board, pool: gamePool,
    initial: { callups: claims, version: LEAGUE_VERSION, statCoverage: "full", cursor: 0, records, post: null,
      postGames: [], postBat: {}, postPitch: {}, months: [],
      ...(rival ? { rival: { played: [], postGames: [], totals: {}, postTotals: {} } } : {}) } };
}

export function startLeague(save, plan) {
  const ids = save.rosters[0];
  const config = save.configs[0];
  if (ids.length !== 40 || new Set(ids).size !== 40) throw new Error("請確認擴編隊已選滿 40 位不同球員");
  validateLineup(config, ids, plan.pool);
  for (const [hand, lineup] of Object.entries(config.platoon ?? {})) {
    try {
      validateLineup({ ...config, lineup }, ids, plan.pool);
    } catch (error) {
      throw new Error((hand === "left" ? "對左投打序" : "對右投打序") + "有誤。問題是" + error.message);
    }
  }
  const club = plan.teams[0];
  if (club.opening.length !== 26 || club.openingPitch.length > 13) throw new Error("開季登錄需有 26 人，投手最多 13 人");
  const { opening, openingPitch, starting, reserves } = club;
  const callups = teamCallups(plan.initial.callups, EXPANSION_TEAM);
  const openingReport = { opening, openingPitch, starting, reserves, callups, platoon: club.config.platoon };
  return { ...save, configs: [{ ...config, rotation: club.config.rotation, closer: club.config.closer }],
    phase: "season", league: { ...plan.initial, openingReport } };
}

export function standings(records) {
  return rankClubs(Object.entries(records).map(([id, row]) => ({ id: +id, ...row.regular })), meetingsOf(records));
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
  const tracked = isPlayer(match) ? EXPANSION_TEAM
    : league.rival && (match.home === ARENA_RIVAL || match.away === ARENA_RIVAL) ? ARENA_RIVAL : null;
  const ids = match.home === tracked ? [tracked, match.away] : [match.away, match.home];
  const teams = ids.map(id => plan.teams[id]);
  const records = ids.map(id => league.records[id]);
  const post = Boolean(match.postseason);
  const statKeys = leagueStatKeys(league);
  const before = records.map(record => structuredClone(post ? record.post : record.regular));
  const number = tracked === EXPANSION_TEAM ? save.played.length + league.postGames.length + 1
    : tracked === ARENA_RIVAL ? league.rival.played.length + league.rival.postGames.length + 1 : clock.day + 1;
  const info = { number, ...clock, home: ids.indexOf(match.home), opponent: tracked == null ? undefined : ids[1],
    series: match.series, seriesGame: match.game, park: plan.teams[match.home].park, postseason: post, round: match.round,
    clubs: teams.map((team, side) => ({ name: team.name, games: records[side].games, lastDay: records[side].lastDay,
      startingOuts: records[side].startingOuts, bullpenOuts: records[side].bullpenOuts,
      ...(team.gameConfig?.strategy === "bullpen" && !post ? { previousActive: records[side].active } : {}),
      opening: records[side].opening, roster: team.ids, platoon: team.config.platoon })) };
  const request = { seed: (save.simulationSeed ?? save.seed) + "|league|" + match.home + "|" + match.away + "|" + clock.day, year: save.year,
    rosters: teams.map(team => team.ids), configs: teams.map(team => team.gameConfig), usage: records.map(record => record.usage),
    clubIds: ids, callups: league.callups, callupBoard: plan.callupBoard };
  const { game, usage, callups } = simulateGame(request, plan.pool, info);
  league.callups = callups;
  const starters = game.teams.map(team => team.pitching[0].id);
  const previews = records.map((record, side) => rates(record.pitching[starters[side]] ?? { O: 0, H: 0, BB: 0, R: 0, ER: 0 }, "pitch"));
  const changes = [];
  for (const [side, team] of game.teams.entries()) {
    const record = records[side], beforeUsage = record.usage;
    const current = team.appearances.filter(row => ["starter", "bench", "substitute"].includes(row.status)).map(row => row.id);
    const rookies = (game.callups ?? []).filter(row => row.side === side);
    if (!record.games) for (const id of current) {
      if (callups[id] === ids[side] && !rookies.some(row => row.id === id)) {
        const role = team.starting.find(row => row.id === id)?.position ?? (id === starters[side] ? "SP" : "RP");
        rookies.push({ id, role });
      }
    }
    const called = current.filter(id => !record.active.includes(id) && !record.opening.includes(id) && callups[id] == null);
    const returned = current.filter(id => !record.active.includes(id) && (beforeUsage[id]?.until ?? -1) >= 0
      && beforeUsage[id].until <= clock.day && (beforeUsage[id].until > (record.lastDay ?? -1)));
    changes.push({ called, rookies, returned, optioned: record.active.filter(id => !current.includes(id)), active: current });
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
    if (!post) {
      recordMeeting(record.meetings ??= {}, ids[1 - side], game.score[side] > game.score[1 - side]);
      const fielders = record.field ??= {};
      for (const id of team.hitters) {
        addStats(record.bat ??= {}, id, game.box[id].bat, statKeys.bat);
        const fields = game.box[id].field;
        if (Object.keys(fields).length) addFieldStats(fielders[id] ??= {}, fields);
      }
      for (const { id } of team.pitching) if (!team.hitters.includes(id) && game.box[id].field.P) addFieldStats(fielders[id] ??= {}, game.box[id].field);
    }
    applyResult(post ? record.post : record.regular, game.score[side], game.score[1 - side]);
  }
  const winner = ids[game.score[0] > game.score[1] ? 0 : 1];
  if (tracked != null) {
    game.league = { ids, before, previews, changes, after: records.map(record => structuredClone(post ? record.post : record.regular)),
      next: null, ranks: null };
  }
  return { winner, game: tracked == null ? null : game, score: match.home === ids[0] ? game.score : [game.score[1], game.score[0]] };
}

function addStats(group, id, stat, keys) {
  const row = group[id] ??= {};
  for (const key of keys) row[key] = (row[key] ?? 0) + stat[key];
}

const leagueRow = (game, summary) => ({ ...summary, opponent: game.opponent, series: game.series, seriesGame: game.seriesGame,
  postseason: game.postseason, round: game.round, park: game.park });
const monthEnd = (next, game) => !next || next.date.slice(0, 7) !== game.date.slice(0, 7);

function nextBullpen(game, club, record, day, side = 0) {
  const pitcher = game.teams[side].pitching;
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

function recordRival(league, plan, game, ranks) {
  const side = game.league.ids.indexOf(ARENA_RIVAL);
  const rival = league.rival;
  const rows = game.postseason ? rival.postGames : rival.played;
  const totalsKey = game.postseason ? "postTotals" : "totals";
  const score = [game.score[side], game.score[1 - side]];
  const team = game.teams[side];
  const statuses = [team.appearances.map(row => [row.id, row.status])];
  rows.push(leagueRow(game, { number: (game.postseason ? BASEBALL_SEASON : 0) + rows.length + 1,
    date: game.date, home: game.home === side ? 0 : 1, score, winner: score[0] > score[1] ? 0 : 1,
    inning: game.inning, starters: [team.pitching[0].id, game.teams[1 - side].pitching[0].id],
    injuries: game.injuries.filter(row => row.side === side).map(row => ({ ...row, side: 0 })), statuses,
    reportKey: side === 0 ? "r" + game.number : game.number }));
  rows.at(-1).opponent = game.league.ids[1 - side];
  rival[totalsKey] = addGameTotals(rival[totalsKey], game, statuses[0].map(([id]) => id));
  game.league.ranks = ranks;
  const next = !game.postseason && plan.rivalSchedule[rival.played.length];
  game.league.rivalBullpen = nextBullpen(game, plan.teams[ARENA_RIVAL], league.records[ARENA_RIVAL], next ? next.day : game.day + 1, side);
}

function completeRegular(save, plan, league, game, former, rivalGame) {
  const updated = advanceSeason(save, game, [league.records[0].usage, league.records[game.opponent].usage]);
  const row = updated.played.pop();
  updated.played.push(leagueRow(game, row));
  const ranks = standings(league.records);
  const next = plan.playerSchedule[updated.played.length];
  game.league.ranks = ranks;
  if (league.rival) recordRival(league, plan, rivalGame ?? game, ranks);
  const club = plan.teams[0], counter = league.records[0];
  if (next) {
    const opposing = plan.teams[next.opponent];
    const upcoming = { ...next, clubs: [{ ...club, games: counter.games }, { ...opposing, games: league.records[opposing.id].games }],
      callUp: callupSelector(plan.pool, plan.callupBoard, { ...league.callups }, [0, opposing.id]) };
    game.league.next = { ...next, starter: leagueStarter(club.ids.concat(teamCallups(league.callups, 0)),
      club.config, plan.pool, counter.usage, upcoming, 0).starter };
    game.league.bullpen = nextBullpen(game, club, counter, next.day);
  }
  if (monthEnd(next, game)) {
    const month = game.date.slice(0, 7);
    const section = updated.played.filter(match => match.date.startsWith(month));
    const wins = section.filter(match => match.winner === 0).length;
    const clubIds = club.ids.concat(teamCallups(league.callups, 0));
    league.months.push({ month, game: game.number, wins, losses: section.length - wins, standings: ranks,
      depth: clubIds.filter(id => !counter.opening.includes(id)).map(id => [id, updated.totals[id]?.bat.PA ?? 0, updated.totals[id]?.pitch.O ?? 0]),
      opening: league.records[0].opening.map(id => [id, updated.totals[id]?.bat.PA ?? 0, updated.totals[id]?.pitch.O ?? 0]),
      pitching: clubIds.filter(id => canStart(plan.pool.players[id]))
        .map(id => [id, counter.usage[id]?.outs ?? 0, starterWorkload(plan.pool.players[id]).outs]),
      catchers: clubIds.filter(id => counter.usage[id]?.caught).map(id =>
        [id, counter.usage[id].caught, counter.usage[id].catcherOuts, catcherLimits(plan.pool.players[id]).games]) });
  }
  if (updated.played.length === BASEBALL_SEASON) {
    const seeds = playoffSeeds(ranks, plan.teams, save.expansion, meetingsOf(league.records));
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
    let play = null, rivalGame = null;
    for (const series of open) {
      const match = playoffMatch(series);
      if (match.day !== day) continue;
      const result = runMatch(save, plan, league, match, { day, date: gameDate(save.year, day) });
      series.games.push({ day, score: result.score, home: match.home, away: match.away });
      const side = series.clubs.indexOf(result.winner);
      series.wins[side]++;
      if (series.wins[side] === series.target) series.winner = result.winner;
      if (result.game) {
        const game = result.game;
        game.league.seriesScore = [...series.wins];
        game.league.seriesClubs = [...series.clubs];
        game.league.stage = ROUNDS[series.round];
        game.league.ranks = standings(league.records);
        if (league.rival && game.league.ids.includes(ARENA_RIVAL)) recordRival(league, plan, game, game.league.ranks);
        if (game.league.ids[0] === ARENA_RIVAL) { rivalGame = game; continue; }
        play = game;
        for (const id of play.teams[0].hitters) addStats(league.postBat, id, play.box[id].bat, ["PA", "H", "HR", "RBI"]);
        for (const { id } of play.teams[0].pitching) addStats(league.postPitch, id, play.box[id].pitch, ["O", "ER", "SO", "SV"]);
        league.postGames.push(leagueRow(play, { number: play.number, date: play.date, home: play.home,
          score: play.score, winner: result.winner === 0 ? 0 : 1, inning: play.inning,
          starters: play.teams.map(team => team.pitching[0].id), injuries: play.injuries }));
      }
    }
    nextPlayoffRound(post, day, league.records);
    if (play || rivalGame) {
      const upcoming = play && post.series.find(series => series.winner == null && series.clubs.includes(0));
      if (upcoming) {
        const match = playoffMatch(upcoming), opponent = match.home === 0 ? match.away : match.home;
        const club = plan.teams[0], counter = league.records[0];
        const scheduled = { ...match, clubs: [{ ...club, games: counter.games }],
          callUp: callupSelector(plan.pool, plan.callupBoard, { ...league.callups }, [0, opponent]) };
        play.league.next = { opponent, starter: leagueStarter(club.ids.concat(teamCallups(league.callups, 0)),
          club.config, plan.pool, counter.usage, scheduled, 0).starter };
        play.league.bullpen = nextBullpen(play, club, counter, match.day);
      }
      return { save: { ...save, league, phase: post.champion == null ? "postseason" : "complete" }, game: play, rivalGame };
    }
  }
  return { save: { ...save, phase: "complete", league }, game: null };
}

export function advanceLeague(save, plan) {
  const league = save.league;
  if (!league.cursor) league.version = LEAGUE_VERSION;
  prepareLeagueStats(league);
  if (save.phase === "postseason") return finalizePost(save, plan, league);
  let result = null, rivalGame = null, day;
  while (league.cursor < plan.days.length) {
    day = plan.days[league.cursor++];
    for (const match of day.games) {
      const running = runMatch(save, plan, league, match, { date: day.date, day: day.day });
      if (running.game?.league.ids[0] === EXPANSION_TEAM) result = running;
      else if (running.game) rivalGame = running.game;
    }
    if (result && save.played.length < BASEBALL_SEASON - 1) break;
  }
  if (!result) throw new Error("找不到下一場擴編球隊賽事");
  return { save: completeRegular(save, plan, league, result.game, day, rivalGame), game: result.game, rivalGame };
}
