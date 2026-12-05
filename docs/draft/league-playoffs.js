export const ROUNDS = ["外卡輪", "分區系列賽", "聯盟冠軍賽", "世界大賽"];
const WINS = [2, 3, 4, 4];
const VISITS = [[0, 0, 0], [0, 0, 1, 1, 0], [0, 0, 1, 1, 1, 0, 0], [0, 0, 1, 1, 1, 0, 0]];
const OFFSETS = [[0, 1, 2], [0, 1, 3, 4, 6], [0, 1, 3, 4, 5, 7, 8], [0, 1, 3, 4, 5, 7, 8]];

export function playoffSeeds(ranked, teams, options) {
  if (options.schedule !== "division") return [ranked.slice(0, 12).map(row => row.id)];
  return ["AL", "NL"].map(league => {
    const eligible = ranked.filter(row => teams[row.id].league === league);
    const champions = [...new Map(eligible.toReversed().map(row => [teams[row.id].division, row.id])).values()];
    const division = eligible.filter(row => champions.includes(row.id)).map(row => row.id);
    const wild = eligible.filter(row => !champions.includes(row.id)).slice(0, 3).map(row => row.id);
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

export function nextPlayoffRound(state, day) {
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
  const seeds = current === 2 ? [state.groups.flat()] : state.groups;
  state.series = seriesRows(seeds, pairs, next, day + 3);
  state.round = next;
}

export function postseasonGames(state) {
  return state.previous.concat(state.series);
}
