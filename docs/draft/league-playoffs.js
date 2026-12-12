export const ROUNDS = ["外卡輪", "分區系列賽", "聯盟冠軍賽", "世界大賽"];
const WINS = [2, 3, 4, 4];
const VISITS = [[0, 0, 0], [0, 0, 1, 1, 0], [0, 0, 1, 1, 1, 0, 0], [0, 0, 1, 1, 1, 0, 0]];
const OFFSETS = [[0, 1, 2], [0, 1, 3, 4, 6], [0, 1, 3, 4, 5, 7, 8], [0, 1, 3, 4, 5, 7, 8]];

export function recordMeeting(meetings, opponent, won) {
  const line = meetings[opponent] ??= { w: 0, l: 0 };
  line[won ? "w" : "l"]++;
}

// Compare tied clubs as a group to avoid a circular A > B > C > A comparator.
export function rankClubs(rows, meetings) {
  const groups = new Map();
  for (const row of rows) {
    const pct = row.w / Math.max(1, row.w + row.l);
    if (!groups.has(pct)) groups.set(pct, []);
    groups.get(pct).push(row);
  }
  return [...groups.keys()].sort((a, b) => b - a).flatMap(pct => {
    const tied = groups.get(pct);
    if (tied.length === 1) return tied;
    const rates = new Map();
    for (const row of tied) {
      let wins = 0, games = 0;
      for (const other of tied) {
        const line = meetings?.[row.id]?.[other.id];
        if (line) { wins += line.w; games += line.w + line.l; }
      }
      rates.set(row.id, games ? wins / games : 0.5);
    }
    return tied.sort((a, b) => rates.get(b.id) - rates.get(a.id)
      || (b.r - b.ra) - (a.r - a.ra) || b.w - a.w || a.id - b.id);
  });
}

export function playoffSeeds(ranked, teams, options, meetings) {
  if (options.schedule !== "division") return [ranked.slice(0, 12).map(row => row.id)];
  return ["AL", "NL"].map(league => {
    const eligible = ranked.filter(row => teams[row.id].league === league);
    const order = rows => meetings ? rankClubs(rows, meetings) : rows;
    const divisions = Map.groupBy(eligible, row => teams[row.id].division);
    const champions = [...divisions.values()].map(rows => order(rows)[0]);
    const division = order(champions).map(row => row.id);
    const wild = order(eligible.filter(row => !champions.includes(row))).slice(0, 3).map(row => row.id);
    return division.concat(wild);
  });
}

function seriesRows(groups, pairs, round, day) {
  return pairs.flatMap((groupPairs, group) => groupPairs.map(([first, second], index) => {
    const order = groups[group] ?? groups.flat();
    const clubs = order.indexOf(first) <= order.indexOf(second) ? [first, second] : [second, first];
    return { id: (round + 1) + "-" + group + "-" + index, group, round, clubs,
      day, target: WINS[round], wins: [0, 0], games: [], winner: null };
  }));
}

export function beginPlayoffs(groups, day) {
  const pairs = groups.map(group => group.length === 12
    ? [[group[4], group[11]], [group[5], group[10]], [group[6], group[9]], [group[7], group[8]]]
    : [[group[2], group[5]], [group[3], group[4]]]);
  return { groups, round: 0, series: seriesRows(groups, pairs, 0, day), previous: [], champion: null };
}

export function playoffMatch(series) {
  const index = series.games.length, homeIndex = VISITS[series.round][index];
  return { home: series.clubs[homeIndex], away: series.clubs[1 - homeIndex],
    day: series.day + OFFSETS[series.round][index], series: series.id, game: index + 1, postseason: true,
    round: series.round };
}

export function nextPlayoffRound(state, day, records) {
  if (state.series.some(series => series.winner == null)) return;
  const rounds = state.groups.map((_, group) => state.series.filter(series => series.group === group).map(series => series.winner));
  const current = state.round;
  state.previous.push(...state.series);
  if (current === 3) {
    state.champion = state.series[0].winner;
    state.series = [];
    return;
  }
  let pairs;
  if (current === 0) {
    pairs = state.groups.map((group, index) => {
      const winners = rounds[index];
      return group.length === 12 ? [[group[0], winners[3]], [group[3], winners[0]], [group[1], winners[2]], [group[2], winners[1]]]
        : [[group[0], winners[1]], [group[1], winners[0]]];
    });
  } else if (current === 1) {
    pairs = rounds.map(winners => winners.length === 4 ? [winners.slice(0, 2), winners.slice(2, 4)] : [winners]);
  } else {
    pairs = [[rounds.flat()]];
  }
  const next = current + 1;
  let seeds = state.groups;
  if (next === 3) {
    const finalists = pairs[0][0];
    const rows = finalists.map(id => ({ id, ...records[id].regular }));
    const meetings = Object.fromEntries(finalists.map(id => [id, records[id].meetings]));
    seeds = [rankClubs(rows, meetings).map(row => row.id)];
  }
  state.series = seriesRows(seeds, pairs, next, day + 3);
  state.round = next;
}

export function postseasonGames(state) {
  return state.previous.concat(state.series);
}
