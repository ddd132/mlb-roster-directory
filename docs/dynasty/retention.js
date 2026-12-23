'use strict';
const Retention = (() => {
  const messages = {
    market: '已進入自由市場。新球季開始前還可以提出合約報價。',
    fa: '本季結算後可能取得自由球員資格。想留人請在進入休季前續約。',
    minor: '小聯盟合約將到期。請在例行賽結束前加入 40 人名單，否則結算時可能離隊。',
    optOut: '球員可能提前跳脫合約。若他進入自由市場，休季可重新報價。',
    rule5: '已符合規則五資格。新球季開始前未加入 40 人名單，可能被其他球隊選走。',
    option: '球團選擇權待決。未處理時球團會自動留人。',
    expansion: '符合擴編選秀資格。未列入擴編保護名單可能被選走，加入 40 人並不能避免擴編。',
  };
  const badge = (p) => {
    if (O.personalRecruit(w, p)) {
      return '<small class="picked35">◆ ' + (p.entry.kind === 'draft' ? '親選新秀' : '親簽國際業餘') + '</small>';
    }
    if (O.personalTrade(w, p)) {
      return '<small class="picked35 traded35">◆ 親選交易</small>';
    }
    return '';
  };
  const originYear = (p) => (O.personalRecruit(w, p) ? p.entry.year : p.tradedPick?.year || w.year);
  const unknown = (p) => O.ownRecruit(w, p) && p.entry.manual == null;
  function profile(p) {
    const recruit = O.ownRecruit(w, p);
    const traded = O.personalTrade(w, p);
    const canTradeTag =
      !O.personalRecruit(w, p) && p.t === w.me && !w.dismissed && (traded || !!O.activeTradeRecord(w, p));
    if (!recruit && !traded && !canTradeTag) return '';
    const risk = O.personal(w, p) ? O.retention(w).find((row) => row.p.id === p.id) : null;
    return (
      badge(p) +
      (unknown(p) && p.t === w.me && !w.dismissed
        ? '<div class="actions">' +
          btn('retain-tag-' + p.id, p.entry.confirmed ? '取消補標' : '補標為親選球員') +
          '<small>舊檔未記錄選擇方式</small></div>'
        : canTradeTag
          ? '<div class="actions">' +
            btn('retain-tradepick-' + p.id, traded ? '取消親選交易標記' : '補標為親選交易', traded ? '' : 'go') +
            '<small>交易換入球員可自行決定是否列入親選球員</small></div>'
          : '') +
      (risk ? '<div class="notice35">' + risk.reasons.map((k) => messages[k]).join('<br>') + '</div>' : '')
    );
  }
  function tradeSummary(p) {
    if (!O.personalTrade(w, p)) return '';
    const t = p.tradedPick;
    return (
      '<div class="summary"><b>' +
      t.year +
      '　' +
      esc(code(t.team)) +
      '　親選交易</b>' +
      (t.from ? line('原屬球團', code(t.from) + ' · ' + teamName(t.from)) : '') +
      '</div>'
    );
  }
  function legacyButton() {
    return my().some(unknown) ? btn('retain-legacy', '補標舊檔球員') : '';
  }
  function banner() {
    if (w.dismissed || w.season.post?.live || (w.phase === 'season' && O.rules(w.year).len - w.day > 30)) return;
    const rows = O.retention(w);
    if (!rows.length) return;
    const short = rows
      .slice(0, 2)
      .map(({ p }) => esc(p.name))
      .join('、');
    const reasons = [...new Set(rows.flatMap((row) => row.reasons))].map(
      (k) =>
        ({
          market: '可重新報價',
          fa: '季末 FA',
          minor: '小聯盟到期',
          optOut: '跳脫合約',
          rule5: '規則五',
          option: '選擇權',
          expansion: '擴編',
        })[k],
    );
    $('top').insertAdjacentHTML(
      'beforeend',
      '<div class="notice35 flex" role="status"><div><b>親選球員提醒 · ' +
        rows.length +
        ' 人</b><small>' +
        short +
        (rows.length > 2 ? ' 等' : '') +
        '　' +
        reasons.join('、') +
        '</small></div>' +
        btn('retain-review', '查看與處理', 'go') +
        '</div>',
    );
  }
  function review(rows, op) {
    const frozen = !!(w.expansion?.round && w.expansion.round < 3);
    const cards = rows
      .map(({ p, reasons }) => {
        const actions = [
          btn(
            'retain-player-' + p.id,
            reasons.includes('market')
              ? '重新報價'
              : reasons.includes('fa') && O.forty(p) && !p.r5
                ? '洽談續約'
                : '查看球員',
          ),
        ];
        if (reasons.includes('expansion')) actions.push(btn('retain-expand', '擴編保護', 'go'));
        if (!frozen && reasons.includes('option'))
          actions.push(btn('f-keep-' + p.id, '執行選擇權', 'go'), btn('f-cut-' + p.id, '放棄選擇權', 'warn'));
        if (!frozen && !october() && p.s === 'M') actions.push(btn('roster-protect-' + p.id, '加入 40 人', 'go'));
        return (
          '<section class="decision35"><strong>' +
          esc(p.name) +
          '</strong> ' +
          badge(p) +
          '<small>' +
          originYear(p) +
          ' · ' +
          esc(p.pos) +
          ' · ' +
          esc(O.status[p.s]) +
          '</small><p>' +
          reasons.map((k) => messages[k]).join('<br>') +
          '</p><div class="actions">' +
          actions.join('') +
          '</div></section>'
        );
      })
      .join('');
    modal(
      '親選球員去留 · ' + rows.length + ' 人',
      (frozen ? '<p>請先完成擴編選秀，再處理其他名單決定。</p>' : '') +
        cards +
        '<div class="actions">' +
        btn('cancel', '返回球團') +
        (op
          ? btn(
              'retain-pass-' + op,
              op === 'next' ? '仍要預覽開季' : op === 'clock' ? '仍要推進日曆' : '仍要預覽休季結算',
              'warn',
            )
          : '') +
        '</div>',
    );
  }
  function intercept(x) {
    if (!['offseason', 'next', 'clock'].includes(x.op)) return false;
    if (x.op === 'clock' && w.day + x.days < O.rules(w.year).len) return false;
    const keys =
      x.op === 'clock'
        ? ['minor']
        : x.op === 'next'
          ? ['rule5', 'option', 'expansion', 'market']
          : ['fa', 'minor', 'optOut'];
    const rows = O.retention(w).filter((row) => row.reasons.some((k) => keys.includes(k)));
    if (!rows.length) return false;
    if (x.op === 'clock') pendingDays = x.days;
    review(rows, x.op);
    return true;
  }
  let pendingDays;
  let scope = 'active',
    kind = 'all';
  const statsCache = new WeakMap();
  const kindOf = (p) => (O.personalRecruit(w, p) ? (p.entry.kind === 'draft' ? 'draft' : 'intl') : 'trade');
  function legacyStats() {
    if (statsCache.has(w)) return statsCache.get(w);
    const all = w.ps.filter((p) => O.personal(w, p));
    const byId = new Map(
      all.map((p) => [p.id, { war: 0, seasons: 0, star: 0, mvp: 0, cy: 0, glove: 0, bat: 0, champion: 0, wsMvp: 0 }]),
    );
    const hofSet = new Set((w.teams[w.me]?.teamHallOfFame || []).map((x) => x.playerId));
    let totalWar = 0,
      stars = 0,
      mvp = 0,
      cy = 0,
      glove = 0,
      bat = 0,
      rings = 0,
      hof = 0;
    if (byId.size) {
      const seasons = [...Object.values(w.archive || {}), w.season];
      for (const raw of seasons) {
        const s = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const row = s?.byTeam?.[w.me];
        if (!row) continue;
        let warFn = null;
        for (const [id, rec] of byId) {
          const a = row.stats?.[id];
          if (a && ((a.bat?.G || 0) + (a.pitch?.G || 0) > 0)) {
            if (!warFn) warFn = TeamHall.warFor(s);
            const val = warFn(id, a, w.me).total || 0;
            rec.war += val;
            rec.seasons++;
            totalWar += val;
          }
          const labels = s.honors?.[w.me]?.[id] || [];
          for (const lbl of labels) {
            if (lbl === 'star') {
              rec.star++;
              stars++;
            } else if (lbl === 'mvp') {
              rec.mvp++;
              mvp++;
            } else if (lbl === 'cy') {
              rec.cy++;
              cy++;
            } else if (lbl === 'glove') {
              rec.glove++;
              glove++;
            } else if (lbl === 'bat') {
              rec.bat++;
              bat++;
            }
          }
          if (s.series?.winner === w.me && (s.series.players || []).includes(id)) {
            rec.champion++;
            rings++;
          }
          if (s.series?.winner === w.me && Number(s.series.mvp) === id) rec.wsMvp++;
        }
      }
      for (const p of all) if (hofSet.has(p.id)) hof++;
    }
    const active = all.filter((p) => p.t === w.me);
    const counts = {
      all: all.length,
      active: active.length,
      past: all.length - active.length,
      draft: all.filter((p) => kindOf(p) === 'draft').length,
      intl: all.filter((p) => kindOf(p) === 'intl').length,
      trade: all.filter((p) => kindOf(p) === 'trade').length,
    };
    const res = { byId, counts, totalWar, stars, mvp, cy, glove, bat, rings, hof, hofSet };
    statsCache.set(w, res);
    return res;
  }
  function filter(p) {
    if (scope === 'active' && p.t !== w.me) return false;
    if (kind !== 'all' && kindOf(p) !== kind) return false;
    return true;
  }
  function warOf(p) {
    return legacyStats().byId.get(p.id)?.war || 0;
  }
  function board() {
    const st = legacyStats(),
      c = st.counts;
    const awardParts = [
      st.mvp ? 'MVP ' + st.mvp : '',
      st.cy ? '賽揚 ' + st.cy : '',
      st.glove ? '金手套 ' + st.glove : '',
      st.bat ? '銀棒 ' + st.bat : '',
    ].filter(Boolean);
    return (
      '<div class="pickedBoard35">' +
      '<div class="pickedKpis35">' +
      '<div class="pickedKpi35"><small>親選總人數</small><b>' +
      c.all +
      ' 人</b><span>現役 ' +
      c.active +
      ' · 離隊/退休 ' +
      c.past +
      '</span></div>' +
      '<div class="pickedKpi35"><small>親選累計隊史 WAR</small><b class="' +
      (st.totalWar >= 0 ? 'up' : 'down') +
      '">' +
      (st.totalWar > 0 ? '+' : '') +
      st.totalWar.toFixed(1) +
      '</b><span>選秀 ' +
      c.draft +
      ' · 國際 ' +
      c.intl +
      ' · 交易 ' +
      c.trade +
      '</span></div>' +
      '<div class="pickedKpi35"><small>全明星與個人獎項</small><b>' +
      st.stars +
      ' 次全明星</b><span>' +
      (awardParts.length ? awardParts.join(' · ') : '尚無個人年度大獎') +
      '</span></div>' +
      '<div class="pickedKpi35"><small>隊伍名人堂與冠軍</small><b>' +
      st.hof +
      ' 位名人堂</b><span>冠軍成員累計 ' +
      st.rings +
      ' 人次</span></div>' +
      '</div>' +
      '<div class="pickedBar35">' +
      '<div class="pickedGrp35" role="group" aria-label="在籍範圍">' +
      btn('retain-scope-active', '現役在籍 (' + c.active + ')', scope === 'active' ? 'active' : '') +
      btn('retain-scope-all', '歷屆全部親選 (' + c.all + ')', scope === 'all' ? 'active' : '') +
      '</div>' +
      '<div class="pickedGrp35" role="group" aria-label="來源篩選">' +
      btn('retain-kind-all', '全部', kind === 'all' ? 'active' : '') +
      btn('retain-kind-draft', '◆ 新秀 (' + c.draft + ')', kind === 'draft' ? 'active' : '') +
      btn('retain-kind-intl', '◆ 國際 (' + c.intl + ')', kind === 'intl' ? 'active' : '') +
      btn('retain-kind-trade', '◆ 交易 (' + c.trade + ')', kind === 'trade' ? 'active' : '') +
      '</div>' +
      legacyButton() +
      '</div></div>'
    );
  }
  function command(k) {
    const [, op, arg] = k.split('-');
    if (op === 'scope') {
      scope = arg === 'all' ? 'all' : 'active';
      page = 0;
      return draw();
    }
    if (op === 'kind') {
      kind = ['all', 'draft', 'intl', 'trade'].includes(arg) ? arg : 'all';
      page = 0;
      return draw();
    }
    if (op === 'review') return review(O.retention(w));
    if (op === 'expand') {
      close();
      return staffCmd('z-nav-expansion');
    }
    if (op === 'player') {
      if (TradeUI.ready()) jump('P');
      player(O.by(w, +arg));
      if ($('term')) $('term').scrollIntoView({ block: 'center' });
      return;
    }
    if (op === 'legacy') {
      const rows = my()
        .filter(unknown)
        .sort((a, b) => b.entry.year - a.entry.year || a.name.localeCompare(b.name));
      return modal(
        '補標舊檔球員',
        '<p>舊檔無法區分親選與代選。只需標記你親自招募的球員。</p>' +
          rows
            .map(
              (p) =>
                '<div class="decision35 flex"><div><b>' +
                esc(p.name) +
                '</b><small>' +
                p.entry.year +
                ' · ' +
                marketName(p.entry.kind) +
                ' · ' +
                esc(p.pos) +
                '</small></div>' +
                btn(
                  'retain-tag-' + p.id,
                  p.entry.confirmed ? '取消補標' : '標為親選',
                  p.entry.confirmed ? '' : 'go',
                ) +
                '</div>',
            )
            .join(''),
      );
    }
    if (op === 'tag') return move({ op: 'personal', id: +arg });
    if (op === 'tradepick') return move({ op: 'tradePick', id: +arg });
    if (op === 'pass' && ['next', 'offseason', 'clock'].includes(arg)) {
      close();
      return simulate(arg === 'clock' ? { op: arg, days: pendingDays } : { op: arg });
    }
  }
  function warning(next) {
    const mine = my().filter((p) => O.personal(w, p));
    if (!mine.length) return '';
    const after = new Map(next.ps.map((p) => [p.id, p]));
    const losses = mine.filter((p) => {
      const q = after.get(p.id);
      return (
        q?.t !== w.me ||
        (p.s !== q.s && ['D', 'W'].includes(q.s)) ||
        (next.expansion?.picks.some((x) => x.id === p.id) && !w.expansion?.picks.some((x) => x.id === p.id))
      );
    });
    return losses.length
      ? '<div class="notice35" role="alert"><b>親選球員可能離隊</b><p>' +
          losses.map((p) => esc(p.name)).join('、') +
          '</p>確認前可取消，重新調整決定。</div>'
      : '';
  }
  return { badge, legacyButton, profile, tradeSummary, banner, intercept, warning, command, board, filter, warOf };
})();
