'use strict';
// Build compact, disposable summaries from the actual season records, never the historical MLB dataset.
function museum(w, H) {
  const names = new Map(w.ps.map((p) => [p.id, p.name])),
    years = [],
    totals = new Map(),
    teams = {},
    lines = [],
    stints = new Map();
  // Awards belong to the club at the time of the award, including postseason-only players.
  const known = new Set(names.keys());
  const managed = new Map((w.history || []).map((h) => [h.year, h.club]));
  const saved = new Map();
  for (const [t, club] of Object.entries(w.teams)) {
    for (const [id, seasons] of Object.entries(club.hofBook?.players || {})) {
      for (const row of seasons) {
        if (!row.awards?.length) continue;
        if (!saved.has(row.year)) saved.set(row.year, []);
        saved.get(row.year).push({ t, id, labels: row.awards });
      }
    }
  }
  const assets = new Map();
  for (const x of w.exchange.trades)
    for (const [t, set] of [
      [x.a, x.left],
      [x.b, x.right],
    ])
      for (const r of set) {
        const k = t + '/' + r.id;
        if (!assets.has(k)) assets.set(k, []);
        assets.get(k).push({ r, start: x.year });
        stints.set(r, { war: 0, star: 0, mvp: 0, years: 0 });
      }
  function add(s) {
    const war = H.warFor(s),
      y = s.year,
      order = Season.order(s),
      awards = [];
    const value = (id, a, t) => (a ? war(id, a, t).total || 0 : 0);
    const complete = y < w.year || w.phase === 'winter';
    const seen = new Set();
    function grant(t, id, label) {
      const pid = Number(id), key = t + '/' + pid + '/' + label;
      if (!complete || !w.teams[t] || !Number.isSafeInteger(pid) || seen.has(key)) return;
      seen.add(key);
      const name = s.names?.[pid] || names.get(pid) ||
        (Number(s.series?.mvp) === pid && s.series?.name) || '球員 #' + pid;
      awards.push({ id: pid, t, label, name, linked: known.has(pid) });
    }
    for (const [t, players] of Object.entries(s.honors || {}))
      for (const [id, labels] of Object.entries(players))
        for (const label of labels) grant(t, id, label);
    for (const {t, id, labels} of saved.get(y) || [])
      if (!s.honors?.[t]) for (const label of labels) grant(t, id, label);
    if (s.series?.winner) {
      for (const id of s.series.players || []) grant(s.series.winner, id, 'champion');
      if (s.series.mvp != null) grant(s.series.winner, s.series.mvp, 'wsMvp');
    }
    for (const [t, row] of Object.entries(s.byTeam)) {
      const b = (teams[t] ??= { w: 0, l: 0, ws: 0, pennant: 0, division: 0, mvp: 0, cy: 0, years: 0 });
      b.w += row.w;
      b.l += row.l;
      if (complete) {
        b.years++;
        if (s.series?.winner === t) b.ws++;
        if ([s.series?.winner, s.series?.loser].includes(t)) b.pennant++;
        if (Object.values(s.alignment||Season.divisions).some((group) => order.find((q) => group.split(' ').includes(q)) === t))
          b.division++;
      }
      for (const [id, a] of Object.entries(row.stats)) {
        const pid = Number(id),
          n = s.names?.[id] || names.get(pid) || id;
        names.set(pid, n);
        const roles = Object.entries(a.field).sort((l, r) => r[1].O - l[1].O);
        const pos = a.pitch.G ? (a.pitch.GS * 3 >= a.pitch.G ? 'SP' : 'RP') : roles[0]?.[0] || 'DH';
        const z = {
          id: pid,
          name: n,
          t,
          y,
          pos,
          war: value(id, a, t),
          H: a.bat.H,
          HR: a.bat.HR,
          W: a.pitch.W,
          K: a.pitch.SO,
          SV: a.pitch.SV,
          SB: a.bat.SB,
        };
        lines.push(z);
        const honors = s.honors?.[t]?.[id] || [];
        for (const scope of [t, 'all']) {
          const k = scope + '/' + id;
          const v = totals.get(k) || {
            id: pid,
            name: n,
            t: scope,
            pos,
            war: 0,
            H: 0,
            HR: 0,
            W: 0,
            K: 0,
            SV: 0,
            SB: 0,
            peak: -Infinity,
          };
          for (const stat of ['war', 'H', 'HR', 'W', 'K', 'SV', 'SB']) v[stat] += z[stat] || 0;
          if (z.war > v.peak) {
            v.peak = z.war;
            v.pos = pos;
          }
          totals.set(k, v);
        }
        for (const { r, start } of assets.get(t + '/' + id) || []) {
          if (y < start || (r.end != null && y > r.end)) continue;
          const final = r.end === y ? r.final : a,
            base = y === start ? r.base : null;
          if (!final || final.bat.G + final.pitch.G <= (base ? base.bat.G + base.pitch.G : 0)) continue;
          const sum = stints.get(r);
          sum.war += value(id, final, t) - value(id, base, t);
          sum.years++;
          sum.star += Number(honors.includes('star'));
          sum.mvp += Number(honors.includes('mvp'));
        }
      }
    }
    for (const { t, label } of awards)
      if (teams[t] && (label === 'mvp' || label === 'cy')) teams[t][label]++;
    years.unshift({
      manager: managed.get(y) || s.manager,
      recorded: !!s.honors,
      y,
      series: s.series,
      awards,
      complete,
      table: s.byTeam[w.me] && [s.byTeam[w.me].w, s.byTeam[w.me].l],
    });
  }
  function result(x, t) {
    const side = (arr, cost) =>
      arr.reduce(
        (acc, r) => {
          const v = stints.get(r);
          for (const k in v) acc[k] += v[k];
          acc.cost += r.cost;
          return acc;
        },
        { war: 0, star: 0, mvp: 0, years: 0, cost },
      );
    const a = side(x.left, x.cash),
      b = side(x.right, -x.cash);
    const [own, other] = x.a === t ? [a, b] : [b, a],
      delta = own.war - other.war;
    const grade =
      !own.years && !other.years
        ? '待出賽'
        : delta >= 10
          ? 'A+'
          : delta >= 5
            ? 'A'
            : delta >= 2
              ? 'B'
              : delta > -2
                ? 'C'
                : delta > -5
                  ? 'D'
                  : delta > -10
                    ? 'D−'
                    : 'F';
    return { own, other, grade, delta };
  }
  return { add, years, teams, totals, lines, result, names, stints };
}
if (typeof module === 'object') module.exports = museum;
