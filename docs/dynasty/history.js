// Franchise keys survive moves. Historical tables always use the archived alignment.
export function alignment(y, expanded = y >= 1998) {
  if (!expanded)
    return {
      美東: 'BAL BOS DET NYA TOR',
      美中: 'CHA CLE KCA MIN ML4',
      美西: 'CAL OAK SEA TEX',
      國東: 'ATL FLO MON NYN PHI',
      國中: 'CHN CIN HOU PIT SLN',
      國西: 'COL LAN SDN SFN',
    };
  return {
    美東: 'BAL BOS NYA TOR TBA',
    美中: 'CHA CLE KCA MIN DET',
    美西: 'CAL OAK SEA TEX' + (y >= 2013 ? ' HOU' : ''),
    國東: 'ATL FLO MON NYN PHI',
    國中: 'CHN CIN ML4 PIT SLN' + (y < 2013 ? ' HOU' : ''),
    國西: 'COL LAN SDN SFN ARI',
  };
}
export const groups = (s) => s?.alignment || alignment(1995);
export function league(t, s) {
  const d = groups(s);
  return Object.keys(d).some((k) => k.startsWith('美') && d[k].split(' ').includes(t)) || t === 'TBA' ? 'AL' : 'NL';
}
export function rename(w) {
  const y = w.year;
  for (const [k, name] of Object.entries({
    CAL:
      y >= 2016
        ? 'Los Angeles Angels'
        : y >= 2005
          ? 'Los Angeles Angels of Anaheim'
          : y >= 1997
            ? 'Anaheim Angels'
            : null,
    MON: y >= 2005 ? 'Washington Nationals' : null,
    FLO: y >= 2012 ? 'Miami Marlins' : null,
    CLE: y >= 2022 ? 'Cleveland Guardians' : null,
    TBA: y >= 2008 ? 'Tampa Bay Rays' : null,
    OAK: y >= 2025 ? 'Athletics' : null,
  }))
    if (name && w.teams[k]) w.teams[k].name = name;
}
// Each first-half series has a reverse fixture. The two odd leagues share a bye opponent.
function circle(clubs, r) {
  const a = clubs.slice();
  if (a.length % 2) a.push(null);
  for (let i = 0; i < r % (a.length - 1); i++) a.splice(1, 0, a.pop());
  const pairs = [];
  for (let i = 0; i < a.length / 2; i++) pairs.push([a[i], a.at(-1 - i)]);
  return pairs;
}
const rotate = (a, n) => a.slice(n).concat(a.slice(0, n));
export function calendar(year, len, d, random, shuffle) {
  const g = Object.values(d).map((s) => shuffle(s.split(' '), random));
  const a = g.slice(0, 3).flat(),
    b = g.slice(3).flat(),
    days = Array.from({ length: len }, () => []);
  const paired = (x, y, i) => {
    const pairs = [...circle(x, i), ...circle(y, i)],
      rest = pairs
        .filter((t) => t.includes(null))
        .flat()
        .filter(Boolean);
    return pairs.filter((t) => !t.includes(null)).concat(rest.length ? [rest] : []);
  };
  const half = [],
    cross = (k) => a.map((t, i) => [t, b[(i + k) % b.length]]);
  if (year === 2020) {
    // Rotate each National League division so that the odd team faces all five opponents.
    for (let k = 0; k < 5; k++)
      for (let i = 0; i < 5; i++) half.push([1, [0, 1, 2].flatMap((j) => paired(g[j], rotate(g[j + 3], k), i))]);
    for (let i = 0; i < 5; i++)
      half.push([1, [0, 1, 2].flatMap((k) => g[k].map((t, j) => [t, g[k + 3][(j + i) % 5]]))]);
  } else if (year < 2013) {
    for (let i = 0; i < 24; i++) half.push([3, paired(a, b, i)]);
    for (let i = 0; i < 3; i++) {
      const batch = cross(i * 5);
      if (b.length > a.length) batch.push(b.filter((t) => !batch.some((row) => row.includes(t))));
      half.push([3, batch]);
    }
  } else if (year < 2023) {
    for (let i = 0; i < 15; i++) half.push([3, paired(a, b, i)]);
    for (let i = 0; i < 10; i++) half.push([3, [0, 1, 2].flatMap((k) => paired(g[k], g[k + 3], i))]);
    for (let i = 0; i < 2; i++) half.push([3, cross(i + 1)]);
  } else {
    // Two full league cycles. Rotate the byes, reverse the same league fixtures.
    const series = [];
    for (let i = 0; i < 15; i++) {
      const first = paired(a, rotate(b, 1), i);
      const second = paired(a, rotate(b, 2), i);
      series.push([3, first]);
      series.push([3, second.map(([x, y]) => (a.includes(x) && b.includes(y) ? [y, x] : [x, y]))]);
    }
    // Orient each intra-league pairing exactly once each way.
    const seen = new Set();
    for (const [, pairs] of series)
      for (const row of pairs) {
        if (a.includes(row[0]) !== a.includes(row[1])) continue;
        const key = [...row].sort().join('/');
        row.sort();
        if (seen.has(key)) row.reverse();
        seen.add(key);
      }
    for (let i = 0; i < 5; i++) {
      const rests = [],
        div = [];
      for (const teams of g)
        for (const row of circle(teams, i)) {
          if (row.includes(null)) rests.push(row.find(Boolean));
          else {
            if ((teams.indexOf(row[1]) - teams.indexOf(row[0]) + 5) % 5 > 2) row.reverse();
            div.push(row);
          }
        }
      // Three pairs of off-division series plus one day vs the interleague rival.
      for (let j = 0; j < 7; j++) {
        const rows = div.map((row) => (j < 4 ? row : [row[1], row[0]]));
        const k = j % 3,
          l = (k + 1) % 3;
        for (let m = 0; m < 3; m++) {
          if (j < (year >= 2025 ? 3 : 6) && (m === k || m === l)) {
            if (m === k) for (const o of [0, 3]) rows.push([rests[o + k], rests[o + l]]);
          } else {
            const r = [rests[m], rests[m + 3]];
            rows.push(j < 3 || j === 6 || (year >= 2025 && j === 3) ? r : r.reverse());
          }
        }
        series.push([1, rows]);
      }
    }
    for (let k = 3; k < 15; k++) series.push([3, cross(k).map((r) => (k % 2 ? r : r.reverse()))]);
    series.push([1, cross(0).map((r) => r.reverse())]);
    let n = 0;
    for (const [size, rows] of shuffle(series, random)) {
      const start = n + Math.round(((len - 162) * n) / 161);
      for (let j = 0; j < size; j++) days[start + j] = rows;
      n += size;
    }
    return days;
  }
  const blocks = shuffle(half, random);
  let n = 0;
  for (let turn = 0; turn < 2; turn++)
    for (const [idx, [size, rows, other]] of blocks.entries()) {
      const start =
        n + Math.round(((len - (year === 2020 ? 60 : 162)) * n) / ((year === 2020 ? 60 : 162) - blocks.at(-1)[0]));
      for (let j = 0; j < size; j++)
        days[start + j] = (turn && other ? other : rows).map(([x, y], i) =>
          turn ^ (other ? 0 : (i + idx) % 2) ? [y, x] : [x, y],
        );
      n += size;
    }
  return days;
}
