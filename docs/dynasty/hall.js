'use strict';
const TeamHall = (() => {
  const labels = {
    champion: '世界大賽冠軍',
    csMvp:'聯盟冠軍賽 MVP',
    wsMvp: '世界大賽 MVP',
    mvp: 'MVP',
    cy: '賽揚獎',
    star: '全明星',
    glove: '金手套',
    silver: '銀棒獎',
  };
  const number = (n) => Number.isInteger(n) && n >= 0 && n <= 99;
  // Keep established numbers first. Minor leaguers may share a number across levels.
  function init(w) {
    const groups = {};
    for (const [t, b] of Object.entries(w.teams)) {
      b.teamHallOfFame ??= [];
      b.retiredNumbers ??= [];
      b.hofPending ??= [];
      groups[t] = [];
    }
    for (const p of w.ps) groups[p.t]?.push(p);
    for (const [t, group] of Object.entries(groups)) {
      const banned = new Set(w.teams[t].retiredNumbers),
        used = new Set();
      const rank = (p) =>
        (['A', 'I', 'R', 'D', 'W'].includes(p.s) ? 0 : 4) +
        (p.jerseyClub === t ? 0 : 2) +
        (number(p.jerseyNumber) && !banned.has(p.jerseyNumber) ? 0 : 1);
      group.sort((a, b) => rank(a) - rank(b));
      for (const p of group) {
        let n = number(p.jerseyNumber) ? p.jerseyNumber : Math.abs(p.id) % 100;
        const avoid = used.size + banned.size < 100;
        for (let i = 0; i < 100 && (banned.has(n) || (avoid && used.has(n))); i++) n = (n + 1) % 100;
        p.jerseyNumber = banned.has(n) ? null : n;
        p.jerseyClub = t;
        if (p.jerseyNumber != null) used.add(n);
      }
    }
  }
  const archiveCache = new Map();
  const ARCHIVE_CACHE_MAX = 4;
  const archivedObjects = new WeakSet();
  const archiveWarCache = new WeakMap();
  function clearArchiveCache() {
    archiveCache.clear();
  }
  function archiveYear(w, y) {
    const raw = w?.archive?.[y];
    if (!raw) return null;
    if (typeof raw !== 'string') return raw;
    const key = String(y),
      hit = archiveCache.get(key);
    if (hit && hit.raw === raw) {
      archiveCache.delete(key);
      archiveCache.set(key, hit);
      return hit.data;
    }
    const data = JSON.parse(raw);
    archivedObjects.add(data);
    archiveCache.delete(key);
    archiveCache.set(key, { raw, data });
    while (archiveCache.size > ARCHIVE_CACHE_MAX) archiveCache.delete(archiveCache.keys().next().value);
    return data;
  }
  function buildWarFor(s) {
    const records = {},
      teams = {},
      players = {};
    for (const id of Object.keys(s.byTeam)) {
      const team = s.byTeam[id],
        by = (role) => Object.fromEntries(Object.entries(team.stats).map(([pid, a]) => [pid, a[role]]));
      records[id] = { regular: team, bat: by('bat'), awardPitch: by('pitch'), field: by('field') };
      teams[id] = { id, league: Season.league(id,s) };
      for (const pid in team.stats) players[pid] = { defense: {}, roles: ['hitting'], fieldPositions: [] };
    }
    const env = Season.warEnvironment({ year: s.year, league: { records } }, { players }, { teams });
    return (id, a, t) => Season.playerWar(a, players[id], env, t);
  }
  function warFor(s) {
    if (s && archivedObjects.has(s)) {
      let fn = archiveWarCache.get(s);
      if (!fn) {
        fn = buildWarFor(s);
        archiveWarCache.set(s, fn);
      }
      return fn;
    }
    return buildWarFor(s);
  }
  function awards(s, war, series) {
    const candidates = [],
      honors = {};
    for (const [team, b] of Object.entries(s.byTeam))
      for (const [id, a] of Object.entries(b.stats)) {
        const field = Object.entries(a.field).sort((x, y) => y[1].O - x[1].O)[0];
        const value = war(id, a, team);
        candidates.push({
          team,
          id,
          pos: a.pitch.G ? 'P' : field?.[0] || 'DH',
          war: value.total,
          pitch: value.pitch,
          offense: a.bat.H + a.bat['2B'] + 2 * a.bat['3B'] + 3 * a.bat.HR + a.bat.BB + a.bat.HBP,
          defense: field?.[1].DRS ?? 0,
        });
      }
    function grant(t, id, key) {
      const row = ((honors[t] ??= {})[id] ??= []);
      if (!row.includes(key)) row.push(key);
    }
    for (const lg of ['AL', 'NL']) {
      const pool = candidates.filter((x) => Season.league(x.team,s) === lg);
      function best(list, k, award, count = 1) {
        const seen = new Set();
        for (const x of list.sort((a, b) => b[k] - a[k] || a.id - b.id)) {
          if (seen.has(x.id)) continue;
          grant(x.team, x.id, award);
          seen.add(x.id);
          if (seen.size === count) break;
        }
      }
      best(pool, 'war', 'mvp');
      best(
        pool.filter((x) => x.pos === 'P'),
        'pitch',
        'cy',
      );
      for (const pitch of [true, false])
        best(
          pool.filter((x) => (x.pos === 'P') === pitch),
          'war',
          'star',
          pitch ? 12 : 16,
        );
      for (const pos of ['P', 'C', '1B', '2B', 'SS', '3B', 'LF', 'CF', 'RF', 'DH']) {
        const group = pool.filter((x) => x.pos === pos);
        if (pos !== 'P') best(group, 'offense', 'silver');
        if (pos !== 'DH') best(group, 'defense', 'glove');
      }
    }
    for(const x of s.post?.rounds.find(r=>r.key==='CS')?.series||[])if(x.mvp)grant(x.winner,x.mvp,'csMvp');
    if (series) {
      for (const id of series.players) grant(series.winner, id, 'champion');
      grant(series.winner, series.mvp, 'wsMvp');
    }
    return honors;
  }
  // Materialize only the managed club. Read each archived season once per club.
  function record(w, s, war) {
    const b = w.teams[w.me],
      book = (b.hofBook ??= { years: [], players: {}, other: {} });
    if (book.years.includes(s.year)) return;
    war ??= warFor(s);
    for (const [t, r] of Object.entries(s.byTeam))
      for (const [id, a] of Object.entries(r.stats)) {
        if (t !== w.me) {
          book.other[id] = true;
          continue;
        }
        const pick = (line, keys) => Object.fromEntries(keys.map((k) => [k, line[k] || 0]));
        const value = war(id, a, t);
        (book.players[id] ??= []).push({
          year: s.year,
          jerseyNumber: a.jerseyNumber,
          bat: pick(a.bat, Season.BAT_KEYS),
          pitch: pick(a.pitch, Season.PITCH_KEYS),
          field: Season.fieldTotals(a.field),
          WAR: value.total,
          awards: s.honors?.[t]?.[id] || [],
        });
      }
    book.years.push(s.year);
  }
  function history(w) {
    const b = w.teams[w.me];
    for (const year of Object.keys(w.archive))
      if (!b.hofBook?.years.includes(+year)) record(w, archiveYear(w, year));
    if (w.phase === 'winter') record(w, w.season);
  }
  function finish(w, d, D) {
    const s = w.season,
      war = warFor(s);
    s.series ??= null;
    s.honors = awards(s, war, s.series);
    record(w, s, war);
  }
  function score(war, n, a) {
    return (
      war * 2 + n * 3 + a.champion * 8 + a.wsMvp * 15 + (a.mvp + a.cy) * 12 + a.star * 2 + (a.glove + a.silver) * 3
    );
  }
  function profile(w, p) {
    const book = w.teams[w.me].hofBook,
      rows = book?.players[p.id];
    if (!rows?.length || p.s !== 'X') return null;
    const seasons = rows.slice().sort((a, b) => a.year - b.year),
      last = seasons.at(-1);
    const teamStats = { bat: {}, pitch: {}, field: {}, WAR: 0 },
      a = Object.fromEntries(Object.keys(labels).map((k) => [k, 0]));
    for (const row of seasons) {
      for (const k of ['bat', 'pitch', 'field'])
        for (const [key, v] of Object.entries(row[k])) teamStats[k][key] = (teamStats[k][key] || 0) + (v || 0);
      teamStats.WAR += row.WAR;
      for (const key of row.awards) if (Object.hasOwn(a, key)) a[key]++;
    }
    return {
      playerId: p.id,
      name: p.name,
      position: p.pos,
      role: p.r,
      jerseyNumber: last.jerseyNumber ?? (p.jerseyClub === w.me ? p.jerseyNumber : null) ?? Math.abs(p.id) % 100,
      isNumberRetired: false,
      yearsWithTeam: { start: seasons[0].year, end: last.year },
      inductedYear: w.year,
      isOneTeamPlayer: !book.other[p.id],
      teamStats,
      awardsWithTeam: a,
      teamHofScore: score(teamStats.WAR, seasons.length, a),
      inductionType: 'manual',
      customNote: '',
      seasons,
    };
  }
  function nominate(w, p) {
    const b = w.teams[w.me],
      m = profile(w, p);
    if (
      !m ||
      !Number.isFinite(m.teamHofScore) ||
      m.teamHofScore < 45 ||
      b.teamHallOfFame.some((x) => x.playerId === p.id) ||
      b.hofPending.includes(p.id)
    )
      return;
    const a = m.awardsWithTeam;
    if (m.seasons.length >= 4 || a.wsMvp || a.mvp || a.cy) b.hofPending.push(p.id);
  }
  function apply(w, x) {
    const b = w.teams[w.me],
      hall = b.teamHallOfFame;
    const check = (ok, msg) => {
      if (!ok) throw Error(msg);
    };
    function retire(m) {
      check(number(m.jerseyNumber), '背號限 0～99');
      check(!b.retiredNumbers.includes(m.jerseyNumber), '背號已退休，請改選其他號碼或取消退休背號');
      b.retiredNumbers.push(m.jerseyNumber);
      m.isNumberRetired = true;
    }
    if (x.op === 'hofRemove') {
      const m = hall[x.index];
      check(Number.isInteger(x.index) && m && m.playerId === x.playerId, '名單已更新，請重新選擇成員');
      hall.splice(x.index, 1);
      if (m.isNumberRetired && !hall.some((h) => h.isNumberRetired && h.jerseyNumber === m.jerseyNumber))
        b.retiredNumbers = b.retiredNumbers.filter((n) => n !== m.jerseyNumber);
      return;
    }
    if (x.op === 'hofEdit') {
      const m = hall[x.index];
      check(m, '找不到成員');
      m.customNote = String(x.note ?? '')
        .trim()
        .slice(0, 180);
      if (x.retire && !m.isNumberRetired) retire(m);
      return;
    }
    for (const item of x.items) {
      let m;
      if (item.custom) {
        const { name, position, start, end, one } = item.custom;
        check(
          name.trim() &&
            position.trim() &&
            Number.isInteger(start) &&
            Number.isInteger(end) &&
            start >= 1800 &&
            end >= start &&
            end <= w.year,
          '請填寫姓名、守位與正確效力年份',
        );
        let serial = hall.length;
        while (hall.some((h) => h.playerId === 'custom-' + serial)) serial++;
        m = {
          playerId: 'custom-' + serial,
          name: name.trim().slice(0, 50),
          position: position.slice(0, 8),
          role: ['P', 'SP', 'RP', 'CP'].includes(position) ? 'P' : 'B',
          yearsWithTeam: { start, end },
          inductedYear: w.year,
          isOneTeamPlayer: !!one,
          teamStats: { bat: {}, pitch: {}, field: {}, WAR: 0 },
          awardsWithTeam: Object.fromEntries(Object.keys(labels).map((k) => [k, 0])),
          teamHofScore: 0,
          inductionType: 'manual',
          isNumberRetired: false,
          customNote: '',
          seasons: [],
        };
      } else {
        const p = w.ps.find((p) => p.id === item.id);
        m = p && profile(w, p);
        check(m, '找不到本隊退役球員');
      }
      if (x.auto) {
        check(b.hofPending.includes(m.playerId), '非本屆候選人');
        m.inductionType = 'auto';
      }
      check(!hall.some((h) => h.playerId === m.playerId), '球員已入選');
      check(number(item.number), '背號限 0～99');
      m.jerseyNumber = item.number;
      if (item.retire) retire(m);
      hall.push(m);
    }
    b.hofPending = b.hofPending.filter((id) => !x.auto && !hall.some((m) => m.playerId === id));
  }
  return { labels, init, history, finish, profile, nominate, apply, score, warFor, archiveYear, clearArchiveCache };
})();
if (typeof module === 'object') module.exports = TeamHall;
