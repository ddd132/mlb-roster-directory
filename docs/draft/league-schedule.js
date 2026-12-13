import { seeded, shuffle } from "./model.js";

export const EXPANSION_TEAM = 0;
export const ARENA_RIVAL = 1;
export const DIVISIONS = ["AL East", "AL Central", "AL West", "NL East", "NL Central", "NL West"];
const SIZE = 31;
const PLAYER_GAMES = 162;
export const SERIES_GAMES = 3;
const wrap = index => (index + SIZE) % SIZE;

export function leagueOptions(input = {}) {
  const park = input.homePark;
  const structured = park && [park.runs, park.hr, park.hits].every(Number.isFinite);
  const parked = Number(input.homePF);
  const division = DIVISIONS.includes(input.division) ? input.division : DIVISIONS[0];
  return {
    ownership: input.ownership === "parallel" ? "parallel" : "expansion",
    schedule: input.schedule === "division" ? "division" : "balanced",
    division,
    ...(structured ? { homePark: { name: park.name, runs: park.runs, hr: park.hr, hits: park.hits } } : {}),
    homePF: structured ? park.runs : Number.isFinite(parked) && parked >= 80 && parked <= 125 ? parked : 100,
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
  for (let attempt = 0; attempt < 10; attempt++) {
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
    if (best.length <= 58) break;
  }
  return best;
}

// Two rounds form cycles and open paths. Only path endpoints have a bye.
function openPaths(a, b, ids) {
  const links = new Map(ids.map(id => [id, []]));
  for (const edge of [...a, ...b]) {
    links.get(edge.home).push(edge);
    links.get(edge.away).push(edge);
  }
  const seen = new Set(), paths = [];
  for (const [id, edges] of links) {
    if (edges.length !== 1 || seen.has(id)) continue;
    let current = id, previous;
    const path = [];
    while (true) {
      seen.add(current);
      const edge = links.get(current).find(item => item !== previous);
      if (!edge) break;
      path.push(edge);
      current = edge.home === current ? edge.away : edge.home;
      previous = edge;
    }
    paths.push(path);
  }
  return paths;
}

// Balance into 58 matchings of 14 or 15 series by flipping alternating
// paths. This preserves every opponent, venue and division quota.
function compactRounds(fixtures, ids, random) {
  const rounds = spreadFixtures(fixtures, ids, random);
  if (rounds.length > 58) return null;
  while (rounds.length < 58) rounds.push([]);
  for (;;) {
    rounds.sort((a, b) => b.length - a.length);
    const large = rounds[0], small = rounds.at(-1);
    if (large.length - small.length <= 1) return rounds;
    const path = openPaths(large, small, ids).find(p => p.length % 2 && large.includes(p[0]));
    for (const edge of path) {
      const [from, to] = large.includes(edge) ? [large, small] : [small, large];
      from.splice(from.indexOf(edge), 1);
      to.push(edge);
    }
  }
}

function orderedRounds(fixtures, ids, random) {
  for (let attempt = 0; attempt < 32; attempt++) {
    const rounds = compactRounds(fixtures, ids, random);
    if (!rounds) continue;
    const idle = new Map(rounds.map(round => [round, ids.filter(id =>
      !round.some(m => m.home === id || m.away === id))]));
    const separate = (a, b) => !a || !idle.get(a).some(id => idle.get(b).includes(id));
    const ordered = [];
    let previous;
    while (rounds.length) {
      const i = rounds.findIndex(r => separate(previous, r));
      if (i < 0) break;
      const [a] = rounds.splice(i, 1);
      // Preserve the original tie-break between eligible rounds without
      // changing the order of games within either series.
      let best, size = Infinity;
      for (const b of rounds) {
        if (!separate(a, b)) continue;
        const length = openPaths(a, b, ids).flat().length;
        if (length < size) {
          best = b;
          size = length;
        }
      }
      if (!best) break;
      ordered.push(a, best);
      previous = best;
      rounds.splice(rounds.indexOf(best), 1);
    }
    if (ordered.length === 58) return ordered;
  }
  throw new Error("無法排定不連續輪空的 31 隊賽程");
}

export const gameDate = (year, day) => new Date(Date.UTC(year, 2, 26 + day)).toISOString().slice(0, 10);

export function makeLeagueSchedule(teams, seed, year, options) {
  const random = seeded(seed + "|expansion-schedule");
  const ids = shuffle([EXPANSION_TEAM, ...teams.map(team => team.id)], random);
  if (ids.length !== SIZE || new Set(ids).size !== SIZE) throw new Error("擴編聯賽需要 31 支不同球隊");
  const draw = balancedRounds(ids, random).flat();
  const fixtures = options.schedule === "division" ? divisionFixtures(draw, teams, options.division, random) : draw;
  const rounds = orderedRounds(fixtures, ids, random);
  const days = [], playerSchedule = [];
  const totals = new Map(ids.map(id => [id, [0, 0]]));
  let series = 0;
  for (const [index, round] of rounds.entries()) {
    const firstDay = index * SERIES_GAMES + Math.floor(index / 4);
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
          opponent: home ? match.away : match.home, series: match.series, seriesGame: match.game });
      }
    }
  }
  if (playerSchedule.length !== PLAYER_GAMES || [...totals.values()].some(row => row[0] !== 81 || row[1] !== 81)) {
    throw new Error("31 隊賽程未通過 162 場及主客場檢查");
  }
  return { days, playerSchedule };
}

function orientArenaRounds(rounds) {
  const pairs = new Map();
  const singles = new Map();
  for (const edge of rounds.flat()) {
    const key = pairKey(...edge);
    const meetings = pairs.get(key) ?? [];
    meetings.push(edge);
    pairs.set(key, meetings);
  }
  for (const meetings of pairs.values()) {
    if (meetings.length > 1) {
      const first = meetings[0][0];
      for (let i = 1; i < meetings.length; i++) if (meetings[i][i % 2] !== first) meetings[i].reverse();
      continue;
    }
    const [edge] = meetings;
    for (const id of edge) {
      if (!singles.has(id)) singles.set(id, new Set());
      singles.get(id).add(edge);
    }
  }
  // Every club has an even number of single series. Orient each closed walk to balance its venues.
  for (const [start, edges] of singles) {
    let from = start;
    while (singles.get(from).size) {
      const [edge] = singles.get(from);
      if (edge[0] !== from) edge.reverse();
      const to = edge[1];
      singles.get(from).delete(edge);
      singles.get(to).delete(edge);
      from = to;
    }
    if (edges.size || from !== start) throw new Error("擂台單系列賽主客場未平衡");
  }
}

export function makeArenaSchedule(teams, seed, year) {
  const random = seeded(seed + "|arena-schedule");
  const clubs = [EXPANSION_TEAM, ...shuffle(teams.map(team => team.id), random)];
  const ids = [...clubs, ARENA_RIVAL];
  if (ids.length !== 32 || new Set(ids).size !== 32) throw new Error("擂台需要 30 支 MLB 球隊與兩支自建隊");
  const firstLeg = Array.from({ length: 31 }, (_, pivot) =>
    [[ARENA_RIVAL, clubs[pivot]], ...Array.from({ length: 15 }, (_, index) =>
      [clubs[wrap(pivot + index + 1)], clubs[wrap(pivot - index - 1)]])]);
  const orbit = Array.from({ length: 5 }, (_, index) => 2 ** index);
  const singles = new Set(orbit.concat(orbit.map(value => 3 * value % 31)));
  const returnLeg = firstLeg.flatMap((round, index) => singles.has(index) ? [] : [round.map(edge => [...edge])]);
  // Exchange the two self-built clubs' pairings in two return rounds.
  for (const pivot of [1, 2]) {
    const moved = [ARENA_RIVAL, EXPANSION_TEAM, clubs[pivot], clubs[2 * pivot]];
    returnLeg.push(firstLeg[pivot].filter(edge => edge.every(id => !moved.includes(id))).map(edge => [...edge])
      .concat([[ARENA_RIVAL, EXPANSION_TEAM], [clubs[pivot], clubs[2 * pivot]]]));
  }
  const rounds = [...firstLeg, ...returnLeg];
  orientArenaRounds(rounds);
  const rivalry = round => round.some(edge => edge.includes(EXPANSION_TEAM) && edge.includes(ARENA_RIVAL));
  const ordered = shuffle(rounds.filter(round => !rivalry(round)), random);
  const focus = shuffle(rounds.filter(rivalry), random);
  for (const [index, round] of focus.entries()) ordered.splice(5 + index * 14, 0, round);

  const days = [], playerSchedule = [], rivalSchedule = [];
  const homeCounts = new Map(ids.map(id => [id, 0]));
  let series = 0;
  for (const [index, round] of ordered.entries()) {
    const firstDay = index * SERIES_GAMES + Math.floor(index * 23 / 53) + (index >= 32 ? 2 : 0);
    const fixtures = round.map(([home, away]) => ({ home, away, series: ++series }));
    for (let i = 0; i < SERIES_GAMES; i++) {
      const day = firstDay + i, date = gameDate(year, day);
      const games = fixtures.map(row => ({ ...row, game: i + 1 }));
      days.push({ day, date, games });
      for (const match of games) {
        homeCounts.set(match.home, homeCounts.get(match.home) + 1);
        for (const [club, slate] of [[EXPANSION_TEAM, playerSchedule], [ARENA_RIVAL, rivalSchedule]]) {
          if (match.home !== club && match.away !== club) continue;
          const home = match.home === club;
          slate.push({ number: slate.length + 1, day, date, home: home ? 0 : 1,
            opponent: home ? match.away : match.home, series: match.series, seriesGame: match.game });
        }
      }
    }
  }
  if (ordered.length !== 54 || focus.length !== 4 || [...homeCounts.values()].some(count => count !== 81)) {
    throw new Error("擂台賽程未通過 162 場及主客場檢查");
  }
  return { days, playerSchedule, rivalSchedule };
}

// Preserve the original fractional hit factor when opening PF-only seasons.
export function homeParkFor(options, team) {
  const { homePF: runs, homePark: park } = leagueOptions(options);
  const name = park?.name?.trim() || team + "主場";
  return park ? { ...park, name }
    : { name, runs, hr: runs, hits: 100 + (runs - 100) * 0.65 };
}

export function withHomePark(save) {
  if (!save.expansion) return save;
  const homePark = homeParkFor(save.expansion, save.name);
  const legacyRival = save.arena && !save.expansion.homePark ? { rivalPF: save.expansion.homePF } : {};
  return { ...save, expansion: { ...save.expansion, ...legacyRival, homePark, homePF: homePark.runs } };
}
