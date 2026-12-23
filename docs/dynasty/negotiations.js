'use strict';
function negotiations({
  E,
  check,
  by,
  club,
  min,
  market,
  ask,
  info,
  future,
  nextPay,
  forty,
  canExtend,
  M,
  note,
  cap,
  rules,
  addDead,
}) {
  const next = (w) => w.year + Number(w.phase === 'winter');
  const kinds = { plain: '保障合約', team: '球團選擇權', player: '球員選擇權', exit: '球員跳脫權' };
  const round = (n) => Math.round(n / 1000) * 1000;
  function quote(w, p, n, kind = 'plain', defer = false, ntc = false) {
    const fa = p.t === 'FA',
      a = E.traits(w, p);
    const loyalty = fa ? 0 : (a.loyal - 50) * 0.001 + (E.mood(w, p).value - 60) * 0.0015;
    const rate =
      1 -
      loyalty +
      { team: 0.08, player: -0.04, exit: -0.05, plain: 0 }[kind] +
      (defer ? 0.035 : 0) -
      (ntc ? 0.025 : 0);
    return Math.max(Math.ceil(min(fa ? next(w) : w.year + 1) / (defer ? 0.8 : 1)), round(ask(p, w, n, fa) * rate));
  }
  function terms(w, p, x) {
    const { years, pay, kind = 'plain', defer = false, ntc = false } = x;
    check(
      Number.isInteger(years) && years >= 1 && years <= 30 && Number.isSafeInteger(pay) && pay > 0,
      '請確認年數（1～30 年）與年薪',
    );
    check(Object.hasOwn(kinds, kind) && (kind === 'plain' || years >= 2), '選擇權需至少兩年');
    check(typeof defer === 'boolean' && typeof ntc === 'boolean', '合約條款錯誤');
    const start = w.year + Number(p.t !== 'FA' || w.phase === 'winter');
    const later = defer ? Math.round(pay * 0.2) : 0;
    check(pay - later >= min(start), '扣除延付金額後仍須達底薪');
    return { years, pay, kind, defer, ntc, start, later };
  }
  function room(w, p, t, b, explain = false) {
    const fail = (msg) => {
      if (explain) check(false, msg);
      return false;
    };
    const c = info(w, t),
      fa = p.t === 'FA',
      f = future(w, t);
    const held =
      fa && t === w.me ? club(w, t).filter((q) => q.s === 'D' || (q.s === 'I' && q.ilType === 60)).length : 0;
    if (fa && c.n40 + held >= 40) return fail('40 人名單已滿，請先騰出空間（含傷癒與 DFA 預留名額）');
    if (t === w.me && M.board(w).trust < 45 && b.years > 3) return fail('老闆信任低於 45，僅允許三年內的合約');
    if (b.start === w.year) {
      if (c.free < b.pay - b.later) return fail('本季薪資預算不足');
      if ((p.sv >= 860 || !p.opts) && (c.n >= c.limit || (p.r === 'P' && c.pitch >= c.pitchLimit)))
        return fail('球員不能直接下放，請先騰出一軍或投手名額');
    }
    if ((b.start > w.year || b.years > 1) && f.free + (fa ? 0 : nextPay(p, w)) < b.pay - b.later)
      return fail('次季薪資預算不足');
    if (b.start === w.year && b.years === 1 && b.later > f.free) return fail('次季預算不足以支付延付薪資');
    const team = w.teams[t],
      members = club(w, t);
    for (let i = 2; i <= b.years + 1; i++) {
      const committed = members.reduce(
        (s, q) => s + (q === p ? 0 : q.ext?.years >= i ? q.ext.pay : q.years > i ? q.pay : 0),
        team.dead[i] || 0,
      );
      const budget = (f.budget * min(w.year + i)) / min(w.year + 1);
      const due =
        w.year + i === b.start + b.years
          ? b.later * b.years
          : w.year + i < b.start + b.years
            ? b.pay - b.later
            : 0;
      if (due && committed + due > budget) return fail(w.year + i + ' 年預算不足，請調整年限或年薪');
    }
    return true;
  }
  function sign(w, p, t, b) {
    const openMarket = p.t === 'FA';
    const pay = b.pay - b.later,
      years = b.years;
    if (p.t === 'FA') {
      p.t = t;
      p.s = 'R';
      p.recall = 0;
      p.arb = null;
      p.due = null;
      if (w.phase === 'season' && (p.sv >= 860 || !p.opts)) p.s = 'A';
      if (w.phase === 'winter') {
        p.pay = 0;
        p.years = 1;
      }
      p.joined = { year: b.start, day: w.phase === 'season' ? w.day : 0 };
    }
    if (b.start === w.year) {
      p.pay = pay;
      p.years = years;
    } else p.ext = { pay, years };
    p.terms = { ...b, issuer: t, openMarket };
    if (b.later) addDead(w.teams[t], b.start + b.years - w.year, b.later * years);
    note(
      w,
      p.name +
        ' 與 ' +
        t +
        ' 簽下 ' +
        years +
        ' 年合約，每年 $' +
        b.pay.toLocaleString('en-US') +
        ' · ' +
        kinds[b.kind] +
        (b.ntc ? ' · 不可交易' : '') +
        (b.defer ? ' · 延付 20%' : ''),
    );
  }
  function utility(w, p, b) {
    const a = E.traits(w, p),
      t = b.team;
    const contenders =
      E.pct(w, t) - 0.5 + (w.teams[t].policy === 'win' ? 0.08 : w.teams[t].policy === 'build' ? -0.06 : 0);
    const rivals = club(w, t).filter((q) => forty(q) && q.pos === p.pos && q.grade >= p.grade).length;
    const offer = b.pay / quote(w, p, b.years, b.kind, b.defer, b.ntc);
    return (
      (offer - 1) * (0.65 + a.money / 100) +
      Math.log(b.years) * 0.06 +
      (contenders * a.win) / 180 +
      (p.former === t ? a.loyal / 650 : 0) -
      (Math.min(3, rivals) * a.role) / 3500
    );
  }
  function bidders(w, p) {
    const list = [];
    for (const t in w.teams) {
      if (t === w.me) continue;
      const rating = M.report(w, p, t).overall,
        team = w.teams[t];
      const roll =
        Math.abs(
          Math.imul(p.id + 17 * w.year, 31 + t.charCodeAt(0)) + t.charCodeAt(1) * 193 + t.charCodeAt(2) * 29,
        ) % 101;
      if (roll > cap((rating - 39) * 2 + (team.policy === 'win' ? 12 : 0), 7, 70)) continue;
      const years = cap(Math.round((rating - 40) / 4), 1, Math.max(1, Math.min(7, 38 - p.age)));
      const pay = Math.max(min(next(w)), round(ask(p, w, years, true) * (0.94 + roll / 350)));
      const b = { team: t, years, pay, kind: 'plain', start: next(w), ntc: false, defer: false, later: 0 };
      if (room(w, p, t, b)) list.push({ ...b, score: utility(w, p, b) });
    }
    return list.sort((a, b) => b.score - a.score).slice(0, 3);
  }
  function submit(w, p, x) {
    check(p && p.t === 'FA' && p.s === 'F', '球員已離開市場');
    const e = E.init(w),
      b = terms(w, p, x),
      askPay = quote(w, p, b.years, b.kind, b.defer, b.ntc);
    check(b.pay >= askPay * 0.8, '經紀人只討論開價八成以上的報價');
    room(w, p, w.me, b, true);
    let r = e.bids.find((r) => r.id === p.id);
    if (!r) {
      r = { id: p.id, round: 0, others: bidders(w, p), owner: w.me };
      e.bids.push(r);
    }
    r.mine = { ...b, team: w.me };
    r.ask = askPay;
    r.counter = target(w, p, r);
    note(
      w,
      p.name +
        ' 收到 ' +
        b.years +
        ' 年、每年 $' +
        b.pay.toLocaleString('en-US') +
        ' 報價。請到「交易與競標」推進談判，尚未簽約。',
    );
  }
  function target(w, p, r) {
    const rival = r.others[0]?.score ?? -Infinity;
    const gap = Math.max(0, rival - utility(w, p, { ...r.mine, pay: r.ask }));
    return Math.ceil((r.ask * (1 + gap / (0.65 + E.traits(w, p).money / 100))) / 1000) * 1000;
  }
  function decide(w, force = false) {
    const e = E.init(w);
    for (const r of [...e.bids]) {
      const p = by(w, r.id);
      if (!force && !r.round && p?.s === 'F') {
        r.round = 1;
        for (const b of r.others) {
          const raised = { ...b, pay: round(b.pay * 1.04) };
          if (b.score < utility(w, p, r.mine) && room(w, p, b.team, raised)) {
            b.pay = raised.pay;
            b.score = utility(w, p, b);
          }
        }
        r.others.sort((a, b) => b.score - a.score);
        r.counter = target(w, p, r);
        M.mail(
          w,
          p.name + ' 最終回覆',
          '經紀人希望年薪 $' + r.counter.toLocaleString('en-US') + '，請至交易與競標確認或修改。',
          '經紀人',
        );
        continue;
      }
      e.bids.splice(e.bids.indexOf(r), 1);
      if (p?.s !== 'F') continue;
      const offers = [...r.others];
      if (r.mine.pay >= r.ask && r.owner === w.me) offers.push(r.mine);
      const top = offers
        .filter((b) => room(w, p, b.team, b))
        .map((b) => ({ ...b, score: utility(w, p, b) }))
        .sort((a, b) => b.score - a.score)[0];
      if (top) sign(w, p, top.team, top);
      const msg =
        p.name +
        ' · ' +
        (top
          ? top.team + ' 簽下 ' + top.years + ' 年，每年 $' + top.pay.toLocaleString('en-US')
          : '未成交，仍為自由球員');
      e.results.unshift({ year: w.year, msg });
      e.results.length = Math.min(50, e.results.length);
      M.mail(w, '競標結果', msg, '經紀人');
      note(w, msg);
    }
  }
  const qoBlocked = (w, p) => w.year >= 2017 && !!p?.qoUsed;
  const posGroup = (p) => {
    if (p.r === 'P' || p.pos === 'SP/DH') return p.career?.units?.[0]?.mu?.[4] >= 49 || p.pos === 'SP' ? 'SP' : 'RP';
    if (['LF', 'CF', 'RF', 'OF'].includes(p.pos)) return 'OF';
    return p.pos || 'DH';
  };
  function classifyFreeAgents(w, recent) {
    if (w.year >= 2012) return;
    const groups = {};
    for (const p of w.ps) {
      if (p.s === 'X') continue;
      if (p.sv < 172 && !p.active && !p.last?.mlb) continue;
      const g = posGroup(p);
      const r = recent?.get?.(p.id);
      const war = r ? (r.war?.[0] || 0) * 0.6 + (r.war?.[1] || 0) * 0.4 : 0;
      const score = (p.grade || 40) + Math.max(-6, Math.min(24, war * 4.5));
      (groups[g] ??= []).push({ p, score });
    }
    const tiers = new Map();
    for (const list of Object.values(groups)) {
      list.sort((a, b) => b.score - a.score || a.p.id - b.p.id);
      const cutA = Math.max(1, Math.ceil(list.length * 0.2));
      const cutB = Math.max(cutA + 1, Math.ceil(list.length * 0.4));
      list.forEach(({ p }, i) => {
        if (i < cutA) tiers.set(p.id, 'A');
        else if (i < cutB) tiers.set(p.id, 'B');
      });
    }
    for (const p of w.ps) {
      delete p.faType;
      if (p.qoEligibleYear === w.year || p.qoYear === w.year) {
        const tier = tiers.get(p.id);
        if (tier) p.faType = tier;
        else {
          delete p.qoYear;
          delete p.qoEligibleYear;
        }
      }
    }
  }
  function qoEligible(w, p, t = w.me) {
    if (w.phase !== 'winter' || p?.s !== 'F' || p.qoYear !== w.year || p.former !== t) return false;
    if (w.year < 2012) return p.faType === 'A' || p.faType === 'B';
    return !qoBlocked(w, p);
  }
  function arbOfferPrice(w, p) {
    const prev = p.prevPay || p.pay || 0;
    const mkt = market(p, w.year + 1);
    return Math.max(min(w.year + 1), round(Math.max(prev * 0.8, mkt * 0.88)));
  }
  function offerPrice(w, p) {
    return w.year < 2012 && p ? arbOfferPrice(w, p) : qoPrice(w);
  }
  function qoForfeitRound(w, t, alreadyLost = 0, order, faType) {
    if (w.year < 2012 && faType === 'B') return 0;
    let list = order;
    if (!list?.length && typeof Season !== 'undefined' && w.season?.byTeam) {
      try {
        list = Season.order(w.season).reverse();
      } catch {}
    }
    const idx = list?.length ? list.indexOf(t) : -1;
    const base =
      w.year < 2012
        ? idx >= 0 && idx < 15
          ? 2
          : 1
        : w.year < 2017
          ? idx >= 0 && idx < 10
            ? 2
            : 1
          : 2;
    return Math.min(5, base + alreadyLost);
  }
  function aiQualifyingOffers(w) {
    const pre = w.year < 2012;
    const baseQo = pre ? 0 : qoPrice(w);
    const candidates = w.ps.filter(
      (p) =>
        p.s === 'F' &&
        p.qoYear === w.year &&
        p.former &&
        p.former !== w.me &&
        w.teams[p.former] &&
        (pre ? p.faType === 'A' || p.faType === 'B' : !qoBlocked(w, p)),
    );
    for (const p of candidates) {
      const t = p.former;
      const price = pre ? arbOfferPrice(w, p) : baseQo;
      const mkt = market(p, w.year + 1);
      const worth = pre
        ? mkt >= price * 0.85 && (p.faType === 'A' || p.grade >= 50)
        : mkt >= price * 0.92 || (p.grade >= 56 && ask(p, w, 1, true) >= price * 0.95);
      if (!worth) continue;
      const b = terms(w, p, { years: 1, pay: price });
      if (!room(w, p, t, b, false)) continue;
      if (!pre) p.qoUsed = true;
      p.qoOffered = w.year;
      if (ask(p, w, 1, true) <= price) {
        sign(w, p, t, b);
      } else {
        p.qo = w.year;
      }
    }
  }
  function request(w, p, x) {
    const e = E.init(w);
    if (x.op === 'bid') return submit(w, p, x);
    if (x.op === 'round') {
      check(e.bids.length, '沒有進行中的競標');
      return decide(w);
    }
    if (x.op === 'retract') {
      check(
        e.bids.some((b) => b.id === p.id),
        '找不到報價',
      );
      e.bids = e.bids.filter((b) => b.id !== p.id);
      note(w, '撤回 ' + p.name + ' 的報價');
      return;
    }
    if (x.op === 'qo') {
      const pre = w.year < 2012;
      check(
        qoEligible(w, p, w.me) && p.qoOffered !== w.year && !e.bids.some((b) => b.id === p.id),
        pre ? '不符合 Type A / B 仲裁補償資格' : '不符合合格報價資格',
      );
      const pay = offerPrice(w, p),
        b = terms(w, p, { years: 1, pay });
      room(w, p, w.me, b, true);
      if (!pre) p.qoUsed = true;
      p.qoOffered = w.year;
      if (ask(p, w, 1, true) <= pay) sign(w, p, w.me, b);
      else {
        p.qo = w.year;
        note(
          w,
          pre
            ? p.name +
                ' 拒絕仲裁報價（Type ' +
                p.faType +
                '），若休季轉隊將獲' +
                (p.faType === 'A' ? '對方首／次輪籤＋首輪補償籤' : '首輪補償籤')
            : p.name + ' 拒絕合格報價，若休季轉隊將獲首輪補償選秀權',
        );
      }
      return;
    }
    if (x.op === 'option') {
      check(p?.t === w.me && p.optionDue && w.phase === 'winter', '沒有待決選擇權');
      if (!x.keep) release(w, p);
      else {
        p.terms.kind = 'plain';
        delete p.optionDue;
      }
      note(w, p.name + (x.keep ? ' 執行球團選擇權' : ' 不執行球團選擇權'));
      return;
    }
    check(canExtend(w, p), '無法提前續約');
    const b = terms(w, p, x);
    check(['plain', 'team'].includes(b.kind) || p.sv >= 1032, '受控球員提前續約限保障合約或球團選擇權');
    check(b.pay >= quote(w, p, b.years, b.kind, b.defer, b.ntc), '未達經紀人要求');
    room(w, p, w.me, b, true);
    sign(w, p, w.me, b);
  }
  function release(w, p) {
    const b = p.terms;
    if (b?.later) {
      const i = b.start + b.years - w.year;
      addDead(w.teams[b.issuer], i, -b.later * (p.years - 1));
    }
    p.years = 1;
    delete p.terms;
    delete p.optionDue;
    if (b.openMarket || p.sv >= 1032) {
      p.former = p.t;
      p.prevPay = p.pay;
      p.t = 'FA';
      p.s = 'F';
      p.pay = 0;
      p.years = 0;
      p.arb = null;
      if (p.qoEligibleYear === w.year && (w.year < 2012 ? p.faType === 'A' || p.faType === 'B' : !qoBlocked(w, p))) {
        p.qoYear = w.year;
      }
    }
  }
  function options(w, p) {
    const b = p.terms;
    if (!b || p.ext || p.years < 2 || p.s === 'X') return;
    const price = market(p, w.year + 1);
    if (b.kind === 'team' && p.years === 2 && p.t === w.me) {
      p.optionDue = true;
      M.mail(w, p.name + ' 球團選擇權', '請到交易與競標決定是否執行，未處理將自動留隊。', '經紀人');
      return;
    }
    if (
      (b.kind === 'team' && p.years === 2 && price < b.pay) ||
      (b.kind === 'player' && p.years === 2 && price > b.pay) ||
      (b.kind === 'exit' && w.year === b.start + Math.ceil(b.years / 2) - 1 && price > b.pay * 1.05)
    ) {
      if (p.t === w.me) note(w, p.name + ' 選擇提前結束合約');
      release(w, p);
    }
  }
  function qoPrice(w) {
    const top = w.ps
      .map((p) => p.pay)
      .sort((a, b) => b - a)
      .slice(0, 125);
    return Math.max(min(w.year + 1), round(top.reduce((a, b) => a + b, 0) / top.length));
  }
  function compensate(w, order) {
    const e = E.init(w);
    e.picks = [];
    e.forfeits = [];
    const lost = {};
    for (const p of w.ps) {
      if (p.qo === w.year && p.t !== p.former && w.teams[p.t] && forty(p) && w.teams[p.former]) {
        const pre = w.year < 2012;
        e.picks.push(p.former);
        if (pre && p.faType === 'B') {
          if (p.former === w.me || p.t === w.me) {
            note(w, p.former + ' 獲得 ' + p.name + '（Type B）的首輪補償選秀權（' + p.t + ' 不扣選秀權）');
          }
        } else {
          const round = qoForfeitRound(w, p.t, lost[p.t] || 0, order, p.faType);
          lost[p.t] = (lost[p.t] || 0) + 1;
          const entry = pre && p.faType === 'A' ? { team: p.t, round, to: p.former } : { team: p.t, round };
          e.forfeits.push(entry);
          if (p.former === w.me || p.t === w.me) {
            note(
              w,
              entry.to
                ? p.former +
                    ' 獲得 ' +
                    p.name +
                    '（Type A）的首輪補償籤，並取得 ' +
                    p.t +
                    ' 第 ' +
                    round +
                    ' 輪選秀權'
                : p.former + ' 獲得 ' + p.name + ' 的首輪補償選秀權，' + p.t + ' 失去第 ' + round + ' 輪選秀權',
            );
          }
        }
      }
      if (p.optionDue) {
        delete p.optionDue;
        if (p.terms) p.terms.kind = 'plain';
      }
      if (p.terms && p.terms.start + p.terms.years <= w.year + 1) delete p.terms;
    }
  }
  return {
    quote,
    kinds,
    request,
    decide,
    options,
    compensate,
    qoPrice,
    offerPrice,
    qoEligible,
    qoForfeitRound,
    classifyFreeAgents,
    aiQualifyingOffers,
    utility,
  };
}
if (typeof module === 'object') module.exports = negotiations;
