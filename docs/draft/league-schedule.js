import { seeded, shuffle } from "./model.js";

export const EXPANSION_TEAM = 0;
export const DIVISIONS = ["AL East", "AL Central", "AL West", "NL East", "NL Central", "NL West"];
const SIZE = 31;
const PLAYER_GAMES = 162;
export const SERIES_GAMES = 3;
const wrap = index => (index + SIZE) % SIZE;

export function leagueOptions(input = {}) {
  const parked = Number(input.homePF);
  const division = DIVISIONS.includes(input.division) ? input.division : DIVISIONS[0];
  return {
    ownership: input.ownership === "parallel" ? "parallel" : "expansion",
    schedule: input.schedule === "division" ? "division" : "balanced",
    division,
    homePF: Number.isFinite(parked) && parked >= 80 && parked <= 125 ? parked : 100,
    pace: ["series", "week", "one"].includes(input.pace) ? input.pace : "week",
  };
}

function balancedRounds(ids, random) {
  const omitted = new Set(shuffle(Array.from({ length: 15 }, (_, index) => index + 1), random).slice(0, 3));
  const terms = Array.from({ length: SIZE }, (_, middle) =>
    Array.from({ length: 15 }, (_, index) => {
      const distance = index + 1;
      return { home: ids[wrap(middle + distance)], away: ids[wrap(middle - distance)], distance };
    }));
  const returnTrip = terms.map(round => round.filter(row => !omitted.has(row.distance))
    .map(row => ({ home: row.away, away: row.home })));
  return shuffle([...terms, ...returnTrip], random);
}

const pairKey = (left, right) => Math.min(left, right) + "-" + Math.max(left, right);

function divisionFixtures(fixtures, teams, division, random) {
  const league = division.slice(0, 2);
  const outside = shuffle(teams.filter(team => team.league !== league), random);
  const excluded = outside.pop().id;
  const homeCross = new Set(outside.slice(0, 7).map(team => team.id));
  const counts = new Map();
  for (const { home, away } of fixtures) {
    const key = pairKey(home, away);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const side of ["home", "away"]) {
    const other = side === "home" ? "away" : "home";
    const existing = fixtures.filter(row => row[side] === EXPANSION_TEAM);
    const changes = [], targets = [];
    for (const team of teams) {
      const desired = team.division === division ? 2 : team.league === league ? 1
        : team.id !== excluded && homeCross.has(team.id) === (side === "home") ? 1 : 0;
      const against = existing.filter(row => row[other] === team.id);
      changes.push(...against.slice(desired));
      for (let i = against.length; i < desired; i++) targets.push(team.id);
    }
    if (changes.length !== targets.length) throw new Error("指定分區的主客場數不一致");
    for (const [index, row] of changes.entries()) {
      const old = row[other], next = targets[index];
      const partner = fixtures.filter(match => match[other] === next && match[side] !== EXPANSION_TEAM && match[side] !== old)
        .sort((a, b) => (counts.get(pairKey(old, a[side])) ?? 0) - (counts.get(pairKey(old, b[side])) ?? 0))[0];
      if (!partner) throw new Error("無法平衡指定分區的對戰表");
      for (const [left, right, diff] of [[0, old, -1], [partner[side], next, -1], [0, next, 1], [partner[side], old, 1]]) {
        const key = pairKey(left, right);
        counts.set(key, (counts.get(key) ?? 0) + diff);
      }
      partner[other] = old;
      row[other] = next;
    }
  }
  return fixtures;
}

function spreadFixtures(fixtures, ids, random) {
  let best;
  for (let attempt = 0; attempt < 5; attempt++) {
    const rounds = [];
    const remaining = new Map(ids.map(id => [id, 0]));
    for (const { home, away } of fixtures) {
      remaining.set(home, remaining.get(home) + 1);
      remaining.set(away, remaining.get(away) + 1);
    }
    let pending = shuffle(fixtures, random);
    while (pending.length) {
      const used = new Set(), round = [], later = [];
      const priority = row => remaining.get(row.home) + remaining.get(row.away);
      pending.sort((a, b) => priority(b) - priority(a));
      for (const row of pending) {
        if (used.has(row.home) || used.has(row.away)) {
          later.push(row);
          continue;
        }
        round.push(row);
        used.add(row.home);
        used.add(row.away);
        remaining.set(row.home, remaining.get(row.home) - 1);
        remaining.set(row.away, remaining.get(row.away) - 1);
      }
      rounds.push(round);
      pending = later;
    }
    if (!best || rounds.length < best.length) best = rounds;
    if (best.length <= 57) break;
  }
  return best;
}

export const gameDate = (year, day) => new Date(Date.UTC(year, 2, 26 + day)).toISOString().slice(0, 10);

export function makeLeagueSchedule(teams, seed, year, options) {
  const random = seeded(seed + "|expansion-schedule");
  const ids = shuffle([EXPANSION_TEAM, ...teams.map(team => team.id)], random);
  if (ids.length !== SIZE || new Set(ids).size !== SIZE) throw new Error("擴編聯賽需要 31 支不同球隊");
  let rounds = balancedRounds(ids, random);
  if (options.schedule === "division") {
    const fixtures = divisionFixtures(rounds.flat(), teams, options.division, random);
    rounds = spreadFixtures(fixtures, ids, random);
  }
  const days = [], playerSchedule = [];
  const totals = new Map(ids.map(id => [id, [0, 0]]));
  let series = 0;
  for (const [index, round] of rounds.entries()) {
    const firstDay = index * SERIES_GAMES + Math.floor(index / 5);
    const rows = round.map(match => ({ home: match.home, away: match.away, series: ++series }));
    for (let i = 0; i < SERIES_GAMES; i++) {
      const day = firstDay + i, date = gameDate(year, day);
      const games = rows.map(row => ({ ...row, game: i + 1 }));
      days.push({ day, date, games });
      for (const match of games) {
        totals.get(match.home)[0]++;
        totals.get(match.away)[1]++;
        if (match.home !== EXPANSION_TEAM && match.away !== EXPANSION_TEAM) continue;
        const home = match.home === EXPANSION_TEAM;
        playerSchedule.push({ number: playerSchedule.length + 1, day, date, home: home ? 0 : 1,
          opponent: home ? match.away : match.home, series: match.series, seriesGame: i + 1 });
      }
    }
  }
  if (playerSchedule.length !== PLAYER_GAMES || [...totals.values()].some(row => row[0] !== 81 || row[1] !== 81)) {
    throw new Error("31 隊賽程未通過 162 場及主客場檢查");
  }
  return { days, playerSchedule };
}
