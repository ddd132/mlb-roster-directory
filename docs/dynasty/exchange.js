'use strict';
// State is part of each league. All quotes are deterministic and rechecked at acceptance.
function exchange({ club, by, check, M, info, tradeGrade, deal, note, date, rules, min, H, cap, forty }) {
  function init(w) {
    return (w.exchange ??= { offers: [], trades: [], bids: [], results: [], picks: [], seq: 0 });
  }
  function traits(w, p) {
    let k = (Math.imul(p.id, 2654435761) ^ w.seed) >>> 0;
    const score = () => {
      k = (Math.imul(k, 1664525) + 1013904223) >>> 0;
      return 10 + Math.floor((k / 4294967296) * 81);
    };
    return {
      loyal: score(),
      money: score(),
      win: score(),
      role: score(),
      work: score(),
      leader: score(),
      pressure: score(),
      adapt: score(),
    };
  }
  function pct(w, t) {
    const r = w.season.byTeam[t]||{w:0,l:0};
    return (r.w + 12) / (r.w + r.l + 24);
  }
  function mood(w, p) {
    const a = traits(w, p),
      row = w.season.byTeam[p.t];
    if (!row) return { a, value: 50, reason: '等待新機會' };
    if (p.s === 'I') return { a, value: 50, reason: '復健中' };
    const line = row.stats[p.id],
      days = Math.max(0, w.day - (p.joined?.year === w.year ? p.joined.day : 0));
    const ready = p.grade >= 49 && (p.level >= 5 || forty(p)) && p.age >= 22;
    const usage = p.r === 'P' ? (line?.pitch.BF || 0) / 1.8 : (line?.bat.PA || 0) / 2.6;
    const wait = ready ? cap((days - usage) / 60, 0, 1) : 0;
    const blocked = wait * (0.23 * a.role + 17) * (p.s === 'A' ? 0.72 : 1);
    const room = w.teams[p.t].leadership || 0;
    const fresh = p.joined?.year === w.year && days < 30 ? ((90 - a.adapt) * (30 - days)) / 210 : 0;
    const race =
      (pct(w, p.t) - 0.5) * a.win * 0.65 +
      (w.day > rules(w.year).len * 0.72 && Math.abs(pct(w, p.t) - 0.5) < 0.08 ? (a.pressure - 50) / 8 : 0);
    const value = cap(Math.round(63 + race + room - blocked - fresh), 10, 98);
    return {
      a,
      value,
      reason:
        blocked >= 20
          ? '上場機會不足'
          : fresh > 4
            ? '適應新球團'
            : race < -5
              ? '期待爭冠'
              : race > 5
                ? '看好戰績'
                : '角色穩定',
    };
  }
  function coach(w, p) {
    if (!w.teams[p.t]) return 0;
    const { value, a } = mood(w, p);
    return (a.work - 50) / 250 + (value - 58) / 350;
  }
  function eligible(p) {
    return !!p && ['A', 'R', 'M'].includes(p.s) && !p.r5 && !p.terms?.ntc && !p.optionDue && p.listing !== 'lock';
  }
  function open(w) {
    return w.phase === 'winter' || date(w.year, w.day).slice(5) <= '07-31';
  }
  function shop(w, p, teams = Object.keys(w.teams)) {
    check(open(w), '已過交易截止日');
    check(p?.t === w.me && eligible(p), '請先解除非賣品，並確認合約和名單允許交易');
    const quotes = [];
    for (const t of teams) {
      if (t === w.me) continue;
      const goal = tradeGrade(w, p, t).total - 1 - Math.floor(M.board(w, t).gm.caution / 25);
      const pool = club(w, t)
        .filter((q) => eligible(q) && !q.requested && !q.ext && q.id !== p.id)
        .map((q) => ({ q, v: tradeGrade(w, q, t).total }))
        .filter((i) => i.v <= goal)
        .sort((a, b) => b.v - a.v);
      const bundles = [];
      for (const item of pool.slice(0, 8)) bundles.push([item.q]);
      if (goal > 45) {
        const farm = pool.filter((i) => i.q.s === 'M' && i.v > 5);
        for (const first of pool.slice(0, 10)) {
          const other = farm.find((i) => i !== first && first.v + i.v * 0.84 <= goal);
          if (other) bundles.unshift([first.q, other.q]);
        }
      }
      const bids = bundles
        .map((group) => ({ group, score: group.reduce((s, q) => s + tradeGrade(w, q, w.me).total, 0) }))
        .sort((a, b) => b.score - a.score);
      for (const { group, score } of bids.slice(0, 6)) {
        const z = deal(w, [p], group);
        if (!z.yes) continue;
        quotes.push({ team: t, give: [p.id], get: group.map((q) => q.id), score });
        break;
      }
    }
    return quotes.sort((a, b) => b.score - a.score);
  }
  function prune(w) {
    const e = init(w),
      ps = new Map(w.ps.map((p) => [p.id, p]));
    e.offers = e.offers.filter(
      (o) =>
        o.owner === w.me &&
        o.year === w.year &&
        w.day <= o.until &&
        open(w) &&
        o.give.every((id) => ps.get(id)?.t === w.me && eligible(ps.get(id))) &&
        o.get.every((id) => ps.get(id)?.t === o.team && eligible(ps.get(id))),
    );
    for (const p of w.ps) {
      if (p.listing && (p.t !== w.me || !['A', 'R', 'M', 'I'].includes(p.s))) delete p.listing;
      if (p.requested && p.requested !== p.t) delete p.requested;
    }
  }
  function action(w, p, x) {
    const e = init(w);
    if (x.op === 'decline') {
      const i = e.offers.findIndex((q) => q.key === x.key);
      check(i >= 0, '提案已失效');
      e.offers.splice(i, 1);
      note(w, '婉拒交易提案');
      return;
    }
    check(p?.t === w.me && ['A', 'M', 'R'].includes(p.s) && !p.r5, '球員無法掛牌');
    check(['block', 'lock', 'clear'].includes(x.mode), '無效狀態');
    if (x.mode === 'block') check(!p.terms?.ntc, '合約禁止交易');
    if (x.mode === 'clear') delete p.listing;
    else p.listing = x.mode;
    note(w, p.name + ' · ' + { block: '列入交易名單', lock: '設為非賣品', clear: '解除交易設定' }[x.mode]);
  }
  function incoming(w, deadline) {
    const e = init(w),
      own = club(w).filter((p) => eligible(p) && !e.offers.some((o) => o.give.includes(p.id)));
    const score = (p) =>
      (p.listing === 'block' ? 300 : 0) +
      (p.requested ? 140 : 0) +
      (p.years === 1 && p.sv >= 850 && !p.ext ? 30 : 0) +
      p.grade +
      Math.abs((p.id + w.day * 19) % 23);
    own.sort((a, b) => score(b) - score(a));
    const teams = Object.keys(w.teams).filter((t) => t !== w.me);
    for (const p of own.slice(0, 3)) {
      const q = shop(w, p, deadline ? teams : teams.filter((t, i) => (i + w.day) % 4 === 0)).slice(
        0,
        deadline ? 3 : 1,
      );
      for (const o of q) {
        e.offers.unshift({ ...o, key: ++e.seq, owner: w.me, year: w.year, until: w.day + 14 });
        M.mail(
          w,
          w.teams[o.team].name + ' 提出交易',
          '希望換入 ' +
            p.name +
            '，願意送出 ' +
            o.get.map((id) => by(w, id).name).join('、') +
            '。請至「交易與競標」回覆。',
          '棒球事務部',
        );
      }
      if (q.length) break;
    }
  }
  // Match clubs with different scouting views. Like-for-like slots keep active lineups intact.
  function match(w) {
    const clubs = Object.keys(w.teams).filter((t) => t !== w.me);
    const blocked = new Set(init(w).offers.flatMap((o) => o.get));
    // At the deadline, compare expiring regulars with less expensive controllable alternatives.
    if (date(w.year, w.day).slice(5) >= '07-01') {
      const active = (t) =>
        club(w, t).filter(
          (p) =>
            p.s === 'A' &&
            eligible(p) &&
            !blocked.has(p.id) &&
            !p.ext &&
            p.years === 1 &&
            p.joined?.year !== w.year &&
            !(w.season.usage[p.id]?.until > w.day),
        );
      const ranked = clubs.slice().sort((a, b) => pct(w, b) - pct(w, a));
      for (const a of ranked.slice(0, 8)) {
        const group = active(a).filter((p) => p.sv < 688);
        for (const b of ranked.slice(-8)) {
          const sell = active(b).filter((p) => p.sv >= 860);
          const pairs = [];
          for (const p of group)
            for (const q of sell) {
              if (
                q.r !== p.r ||
                q.pos !== p.pos ||
                q.grade <= p.grade ||
                (p.r === 'P' && p.career.units[0].mu[4] >= 49 !== q.career.units[0].mu[4] >= 49)
              )
                continue;
              const upgrade = tradeGrade(w, q, a).total - tradeGrade(w, p, a).total + 8;
              const control = tradeGrade(w, p, b).total - tradeGrade(w, q, b).total + 8;
              if (upgrade > 0 && control > 0) pairs.push({ p, q, gain: Math.min(upgrade, control) });
            }
          for (const { p, q } of pairs.sort((x, y) => y.gain - x.gain)) {
            const v = deal({ ...w, me: a }, [p], [q]);
            if (v.errors.length || v.mine.down.length + v.mine.up.length + v.rival.down.length + v.rival.up.length)
              continue;
            record(w, a, b, [p], [q], 0);
            p.t = b;
            q.t = a;
            note(w, a + ' 補強 ' + q.name + '，' + b + ' 換入 ' + p.name);
            return;
          }
        }
      }
    }
    const pools = new Map(
      clubs.map((t) => [
        t,
        club(w, t)
          .filter(
            (p) =>
              eligible(p) &&
              !blocked.has(p.id) &&
              !p.ext &&
              !p.years &&
              !p.pay &&
              p.s === 'M' &&
              p.level <= 5 &&
              (!p.joined || p.joined.year !== w.year) &&
              p.entry?.year !== w.year,
          )
          .sort((a, b) => b.grade - a.grade)
          .slice(0, 14),
      ]),
    );
    for (let i = 0; i < clubs.length; i++) {
      const a = clubs[(i + w.day + w.year) % clubs.length],
        b = clubs[(i + w.day + w.year + 1 + (w.day % 19)) % clubs.length];
      const A = pools.get(a),
        B = pools.get(b);
      const values = new Map([...A, ...B].map((p) => [p, [tradeGrade(w, p, a).total, tradeGrade(w, p, b).total]]));
      let best = null;
      for (const p of A)
        for (const q of B) {
          if (p.r === q.r) continue;
          const [u, v] = values.get(p),
            [x, y] = values.get(q);
          if (x > u && v > y && (!best || x - u + v - y > best.gain)) best = { p, q, gain: x - u + v - y };
        }
      if (!best) continue;
      const { p, q } = best;
      record(w, a, b, [p], [q], 0);
      p.t = b;
      q.t = a;
      note(w, a + ' 與 ' + b + ' 交換新秀 ' + p.name + '、' + q.name);
      return;
    }
  }
  function record(w, a, b, out, arr, cash, picked) {
    const e = init(w),
      year = w.year + Number(w.phase === 'winter'),
      marked = picked?.length ? new Set(picked) : null;
    const asset = (p, t, mark) => {
      delete p.listing;
      delete p.requested;
      p.joined = { year, day: year === w.year ? w.day : 0 };
      const prior = year === w.year ? w.season.byTeam[t]?.stats[p.id] : null;
      const item = { id: p.id, base: prior ? JSON.parse(JSON.stringify(prior)) : null, cost: 0 };
      if (mark) item.picked = true;
      return item;
    };
    e.trades.push({
      a,
      b,
      year,
      when: w.phase === 'winter' ? w.year + ' 冬季' : date(w.year, w.day),
      cash,
      left: arr.map((p) => asset(p, a, marked?.has(p.id))),
      right: out.map((p) => asset(p, b, false)),
    });
  }
  // Freeze a stint on departure. A return to the same organization is a new acquisition.
  function track(w, paid = false) {
    const e = init(w);
    if (!e.trades.length) return;
    for (const x of e.trades)
      for (const [t, set] of [
        [x.a, x.left],
        [x.b, x.right],
      ])
        for (const r of set) {
          if (r.end != null) continue;
          const p = by(w, r.id);
          if (p?.t !== t) {
            r.end = w.year;
            r.final = JSON.parse(JSON.stringify(w.season.byTeam[t]?.stats[r.id] || null));
          } else if (paid) r.cost += p.pay / rules(w.year).len;
        }
  }
  function tick(w) {
    track(w, true);
    if (w.day % 30 === 0) {
      const byTeam = new Map();
      for (const t in w.teams) byTeam.set(t, []);
      for (const p of w.ps) {
        const g = byTeam.get(p.t);
        if (g) g.push(p);
      }
      for (const t in w.teams) {
        const team = byTeam.get(t);
        w.teams[t].leadership = Math.round(
          team.filter((p) => p.s === 'A').reduce((s, p) => s + traits(w, p).leader - 50, 0) / 55,
        );
        for (const p of team)
          if (['A', 'R', 'M'].includes(p.s)) {
            const m = mood(w, p);
            if (m.value < 35 && m.reason === '上場機會不足' && !p.requested) {
              p.requested = t;
              if (t === w.me)
                M.mail(
                  w,
                  p.name + ' 希望轉隊',
                  '希望獲得更多出賽機會。可以調整重點培養，或在交易與競標頁詢價。',
                  '經紀人',
                );
            } else if (m.value >= 52) delete p.requested;
          }
      }
    }
    const md = date(w.year, w.day).slice(5),
      late = md >= '07-18';
    if (!open(w) || !(w.day % 21 === 7 || (late && w.day % 4 === 0))) return;
    prune(w);
    match(w);
    incoming(w, late);
  }
  return { init, traits, mood, coach, eligible, open, shop, prune, action, record, track, tick, pct };
}
if (typeof module === 'object') module.exports = exchange;
