'use strict';
const Front = (() => {
  const E = O.E,
    N = O.N,
    format = (n) => n.toFixed(1),
    name = (id) => O.by(w, id)?.name || String(id);
  const card = (title, body) => '<section class="panel"><h3>' + esc(title) + '</h3>' + body + '</section>';
  const grid = (html) => '<div class="front-grid">' + html + '</div>';
  const bar = (html) => '<div class="actions">' + html + '</div>';
  const tag = (x) => '<span class="pill">' + esc(x) + '</span>';
  const desc = (x) => '<p class="muted">' + esc(x) + '</p>';
  const person = (id) => btn('p' + id, name(id), 'person28');
  const people = (ids) => ids.map(person).join(' ');
  const team = (t) => esc(code(t));
  const keys = {
    loyal: '忠誠度',
    money: '金錢偏好',
    win: '爭冠意願',
    role: '出賽需求',
    work: '工作態度',
    leader: '領導力',
    pressure: '抗壓性',
    adapt: '適應力',
  };
  const wrap = (h) => '<div class="front28">' + h + '</div>';
  function profile(p) {
    const { a, value, reason } = E.mood(w, p);
    const own = p.t === w.me && !w.dismissed;
    let h =
      '<details><summary>模擬個性' +
      (w.teams[p.t] ? '　士氣 ' + value + ' · ' + esc(reason) : '') +
      '</summary>' +
      grid(
        Object.entries(keys)
          .map(([k, label]) => line(label, a[k]))
          .join(''),
      ) +
      desc('個性由存檔固定生成，影響簽約偏好、出賽需求及養成。長期缺少機會可能要求交易。') +
      '</details>';
    if (p.terms) {
      const b = p.terms;
      h += line(
        b.start + ' 起 · ' + N.kinds[b.kind],
        b.years + ' 年 × ' + money(b.pay) + (b.ntc ? ' · 禁止交易' : ''),
      );
      if (b.later)
        h += line('延付 · ' + code(b.issuer), b.start + b.years + ' 年支付 ' + money(b.later * b.years));
    }
    if (own && ['A', 'R', 'M'].includes(p.s) && !p.r5) {
      if (p.requested) h += tag('希望轉隊');
      h += bar(
        (E.eligible(p) ? btn('f-shop-' + p.id, '全聯盟詢價', 'go') : '') +
          btn(
            'f-' + (p.listing === 'block' ? 'clear' : 'block') + '-' + p.id,
            p.listing === 'block' ? '取消掛牌' : '列入交易名單',
          ) +
          btn(
            'f-' + (p.listing === 'lock' ? 'clear' : 'lock') + '-' + p.id,
            p.listing === 'lock' ? '解除非賣品' : '設為非賣品',
          ),
      );
    }
    if (p.s === 'F' && p.former === w.me && p.qoYear === w.year && !p.qoUsed && winter())
      h += btn('f-qo-' + p.id, '提出合格報價 · ' + money(N.qoPrice(w)));
    return wrap(h);
  }
  function clauses(fa) {
    return (
      '<div class="front28"><label>合約條款' +
      sel(
        Object.entries(N.kinds).filter(([k]) => fa || current.sv >= 1032 || k === 'plain'),
        'kind28',
      ) +
      '</label>' +
      bar(
        '<label><input id="ntc28" type="checkbox"> 禁止交易</label><label><input id="defer28" type="checkbox"> 延付 20%</label>',
      ) +
      desc(
        '選擇權適用於最後一年，跳脫權於合約過半時判定。延付額由簽約隊在合約期滿次年支付。' +
          (fa ? '送出後到「交易與競標」查看對手報價。' : ''),
      ) +
      '</div>'
    );
  }
  function fields() {
    return {
      years: +$('term').value,
      pay: +$('amount').value,
      kind: $('kind28').value,
      ntc: $('ntc28').checked,
      defer: $('defer28').checked,
    };
  }
  function initTerms(p, fa) {
    const old = w.exchange.bids.find((r) => r.id === p.id)?.mine;
    if (old) {
      $('term').value = old.years;
      $('kind28').value = old.kind;
      $('ntc28').checked = old.ntc;
      $('defer28').checked = old.defer;
    }
    function price() {
      const b = fields(),
        pay = N.quote(w, p, b.years, b.kind, b.defer, b.ntc);
      $('amount').value = pay;
      $('ask').textContent =
        '經紀人開價 ' +
        money(pay) +
        '／年 · ' +
        b.years +
        ' 年總額 ' +
        money(pay * b.years) +
        (fa ? '。符合開價仍需競標。' : '');
    }
    for (const id of ['term', 'kind28', 'ntc28', 'defer28']) $(id).onchange = price;
    price();
    if (old) $('amount').value = old.pay;
  }
  let quoted = [],
    source;
  function offer(o, i, inbox) {
    return card(
      code(o.team) + ' · ' + policy[w.teams[o.team].policy],
      '<small>換入</small>' +
        bar(people(o.get)) +
        '<small>送出</small>' +
        bar(people(o.give)) +
        (inbox ? desc('有效至 ' + [O.date(w.year, o.until), w.year + '-07-31'].sort()[0]) : '') +
        bar(
          btn('f-' + (inbox ? 'accept' : 'take') + '-' + i, '預覽接受', 'go') +
            btn('f-' + (inbox ? 'counter' : 'edit') + '-' + i, '反報價') +
            (inbox ? btn('f-decline-' + o.key, '拒絕') : ''),
        ),
    );
  }
  function desk() {
    const e = w.exchange,
      teamPlayers = my();
    const marked = teamPlayers.filter((p) => p.listing || p.requested);
    const options = teamPlayers.filter((p) => p.optionDue);
    const wants = w.ps.filter(
      (p) => p.s === 'F' && p.former === w.me && p.qoYear === w.year && !p.qoUsed && winter(),
    );
    const mood = teamPlayers
      .filter((p) => O.forty(p) || p.requested)
      .map((p) => ({ p, ...E.mood(w, p) }))
      .sort((a, b) => a.value - b.value);
    return wrap(
      '<div class="brief flex"><div><small>球團辦公室　/　' +
        esc(day()) +
        '</small><h2>交易與競標</h2></div>' +
        bar(btn('f-trade', '提出交易') + btn('f-fa', '自由市場', 'go')) +
        '</div>' +
        (options.length
          ? grid(
              options
                .map((p) =>
                  card(
                    '球團選擇權',
                    person(p.id) +
                      line('末年薪資', money(p.pay)) +
                      bar(btn('f-keep-' + p.id, '執行') + btn('f-cut-' + p.id, '放棄')),
                  ),
                )
                .join(''),
            )
          : '') +
        (wants.length
          ? card(
              '合格報價 · ' + money(N.qoPrice(w)),
              desc('點選球員提出一年合約。拒絕後若休季改簽別隊大聯盟合約，可獲得首輪後補償順位。') +
                bar(people(wants.map((p) => p.id))),
            )
          : '') +
        '<div class="flex"><h3>自由球員談判 · ' +
        e.bids.length +
        '</h3>' +
        (e.bids.length ? btn('f-round', '推進一輪', 'go') : '') +
        '</div>' +
        desc(
          '第一輪收到經紀人回覆，第二輪決定。可在結算前修改或撤回。推進比賽或進入新球季會直接結算，按送出順序檢查名額和預算。',
        ) +
        grid(
          e.bids
            .map((r) =>
              card(
                name(r.id) + ' · ' + (r.round ? '最後一輪' : '已報價'),
                line('我方', r.mine.years + ' 年 × ' + money(r.mine.pay)) +
                  (r.others.map((b) => line(code(b.team), b.years + ' 年 × ' + money(b.pay))).join('') ||
                    desc('暫無其他競標者')) +
                  (r.round ? line('經紀人期望年薪', money(r.counter)) : '') +
                  bar(btn('p' + r.id, '修改報價') + btn('f-retract-' + r.id, '撤回')),
              ),
            )
            .join(''),
        ) +
        (e.results.length
          ? '<details><summary>近期簽約結果</summary>' +
            e.results.map((r) => line(r.year, r.msg)).join('') +
            '</details>'
          : '') +
        '<h3>收到的交易提案 · ' +
        e.offers.length +
        '</h3>' +
        (e.offers.length
          ? grid(e.offers.map((o, i) => offer(o, i, true)).join(''))
          : desc('目前沒有有效提案。點選自家球員即可掛牌或向全聯盟詢價。')) +
        grid(
          card(
            '交易名單與轉隊需求',
            marked
              .map((p) =>
                bar(
                  person(p.id) +
                    tag(
                      [
                        p.listing === 'lock' ? '非賣品' : p.listing === 'block' ? '已掛牌' : '',
                        p.requested ? '要求交易' : '',
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    ),
                ),
              )
              .join('') || desc('尚無掛牌球員。'),
          ) +
            card(
              '休息室 · 士氣由低至高',
              mood
                .slice(0, 5)
                .map((m) => bar(person(m.p.id) + tag(m.value + ' · ' + m.reason)))
                .join('') +
                '<details><summary>其餘球員</summary>' +
                mood
                  .slice(5)
                  .map((m) => bar(person(m.p.id) + tag(m.value + ' · ' + m.reason)))
                  .join('') +
                '</details>',
            ),
        ) +
        btn('f-history', '查看交易回顧'),
    );
  }
  let index,
    owner,
    mode = 'club',
    stat = 'war',
    scope = 'team',
    season = 0;
  const pages = {
    club: '隊史總覽',
    records: '紀錄榜',
    honors: '歷屆冠軍與獎項',
    trades: '交易回顧',
    draft: '選秀回顧',
  };
  const labels = { war: 'WAR', HR: '全壘打', H: '安打', W: '勝投', K: '三振', SV: '救援', SB: '盜壘' };
  const table = (heads, rows) =>
    '<div class="scroll"><table><thead><tr>' +
    heads.map((x) => '<th>' + esc(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const buttons = (opts, prefix, chosen) =>
    bar(
      Object.entries(opts)
        .map(([k, label]) => btn('f-' + prefix + '-' + k, label, k === chosen ? 'active' : ''))
        .join(''),
    );
  const leader = (rows, n = 10) =>
    table(
      ['球員', '年度 / 守位', labels[stat]],
      rows
        .slice(0, n)
        .map((r) => [
          person(r.id),
          r.y ? r.y + ' ' + team(r.t) : esc(r.pos),
          stat === 'war' ? format(r.war) : r[stat],
        ]),
    );
  function clubPage(m, all) {
    const b = m.teams[w.me],
      players = all.filter((r) => r.t === w.me).sort((a, b) => b.war - a.war);
    const lineup = [];
    for (const [role, count] of Object.entries({
      C: 2,
      '1B': 1,
      '2B': 1,
      '3B': 1,
      SS: 1,
      LF: 1,
      CF: 1,
      RF: 1,
      DH: 1,
      SP: 5,
      RP: 8,
    })) {
      lineup.push(...players.filter((r) => r.pos === role).slice(0, count));
    }
    for (const p of players)
      if (
        !lineup.includes(p) &&
        !['SP', 'RP'].includes(p.pos) &&
        lineup.filter((q) => !['SP', 'RP'].includes(q.pos)).length < 13
      )
        lineup.push(p);
    const hof = w.teams[w.me].teamHallOfFame.filter((x) => O.by(w, x.playerId)?.entry?.team === w.me).length;
    const milestones = players.filter(
      (p) => p.H >= 1000 || p.HR >= 100 || p.W >= 100 || p.K >= 1000 || p.SV >= 100 || p.war >= 30,
    );
    return (
      grid(
        card(
          '球團成就',
          line('完整球季', b.years) +
            line('累積勝敗', b.w + ' 勝 ' + b.l + ' 敗') +
            line('分區第一', b.division) +
            line('聯盟冠軍', b.pennant) +
            line('世界大賽冠軍', b.ws) +
            line('MVP / 賽揚獎', b.mvp + ' / ' + b.cy) +
            line('自家招募的名人堂球員', hof),
        ) +
          card(
            '逐季戰績',
            m.years
              .map((x) =>
                line(
                  x.y + (x.complete ? '' : ' 進行中'),
                  x.table.join(' – ') + (x.series?.winner === w.me ? ' ★ 冠軍' : ''),
                ),
              )
              .join(''),
          ),
      ) +
      card(
        '隊史最佳陣容 · ' + lineup.length + ' / 26',
        desc('按生涯本隊 WAR 選出 13 名野手、5 名先發及 8 名後援。採用最佳單季主要守位，無人符合時保留空缺。') +
          table(
            ['球員', '守位', 'WAR'],
            lineup.map((r) => [person(r.id), esc(r.pos), format(r.war)]),
          ),
      ) +
      card(
        '隊史里程碑',
        milestones
          .map((r) =>
            bar(
              person(r.id) +
                Object.entries({ H: 1000, HR: 100, W: 100, K: 1000, SV: 100, war: 30 })
                  .filter(([k, n]) => r[k] >= n)
                  .map(([k, n]) => tag(Math.floor(r[k] / n) * n + ' ' + labels[k]))
                  .join(''),
            ),
          )
          .join('') || desc('尚未達到里程碑。'),
      )
    );
  }
  function history(m) {
    const all = [...m.totals.values()],
      t = scope === 'team' ? w.me : 'all';
    const toggle = buttons({ team: '本隊', all: '全聯盟' }, 'scope', scope);
    if (mode === 'club') return clubPage(m, all);
    if (mode === 'records') {
      const sort = (a, b) => b[stat] - a[stat];
      return (
        toggle +
        buttons(labels, 'stat', stat) +
        grid(
          card('生涯累積', leader(all.filter((r) => r.t === t).sort(sort), 25)) +
            card('單季紀錄 · 分隊計', leader(m.lines.filter((r) => t === 'all' || r.t === t).sort(sort), 25)),
        )
      );
    }
    if (mode === 'honors')
      return (
        m.years
          .filter((y) => y.complete)
          .map(({ y, series: s, awards }) =>
            card(
              y + ' 年 · ' + (s ? code(s.winner) + '  4 – ' + s.losses + '  ' + code(s.loser) : '無系列賽紀錄'),
              ['mvp', 'cy', 'wsMvp']
                .map((k) =>
                  line(
                    TeamHall.labels[k],
                    awards
                      .filter((r) => r.label === k)
                      .map((r) => name(r.id) + ' (' + code(r.t) + ')')
                      .join('、') || '—',
                  ),
                )
                .join('') +
                '<details><summary>全部獲獎名單</summary>' +
                awards.map((a) => line(TeamHall.labels[a.label] + ' · ' + code(a.t), name(a.id))).join('') +
                '</details>',
            ),
          )
          .join('') || desc('球季結束後顯示獎項。')
      );
    if (mode === 'trades') {
      const list = w.exchange.trades
        .filter((x) => t === 'all' || [x.a, x.b].includes(t))
        .slice()
        .reverse();
      return (
        toggle +
        desc(
          '從 v28 起紀錄。按取得後至離隊的本隊 WAR 差評分，正負 2 以內為 C。年薪按持有日數估算，留付另列。獎項依該季球隊歸屬統計。',
        ) +
        (list
          .map((x) => {
            const a = t === 'all' ? x.a : t,
              b = a === x.a ? x.b : x.a,
              { own, other, grade, delta } = m.result(x, a);
            const column = (ids, r) => [
              people(ids.map((p) => p.id)),
              format(r.war),
              r.years,
              r.star,
              r.mvp,
              short(Math.round(r.cost + (r === own ? 1 : -1) * (a === x.a ? -x.cash : x.cash))),
            ];
            const left = column(a === x.a ? x.left : x.right, own),
              right = column(a === x.a ? x.right : x.left, other);
            return card(
              x.when +
                '　' +
                code(a) +
                ' ⇄ ' +
                code(b) +
                '　' +
                grade +
                '　' +
                (delta > 0 ? '+' : '') +
                format(delta) +
                ' WAR',
              table(
                ['取得成果', code(a), code(b)],
                ['球員', 'WAR', '一軍人季', '明星賽', 'MVP', '估計薪資'].map((k, i) => [k, left[i], right[i]]),
              ) + (x.cash ? line(code(x.a) + ' 本季留付', money(x.cash)) : ''),
            );
          })
          .join('') || desc('尚無可核對的成交紀錄。'))
      );
    }
    const picks = w.ps.filter((p) => p.entry?.kind === 'draft'),
      years = [...new Set(picks.map((p) => p.entry.year))].sort((a, b) => b - a);
    if (!years.length) return desc('完成選秀後可查看當屆成果。');
    const y = years.includes(season) ? season : years[0],
      list = picks.filter((p) => p.entry.year === y),
      own = list.filter((p) => t === 'all' || p.entry.team === t);
    const war = (p) => m.totals.get('all/' + p.id)?.war || 0;
    const row = (p) => [
      person(p.id),
      '#' + p.entry.pick,
      team(p.entry.team),
      format(m.totals.get(p.entry.team + '/' + p.id)?.war || 0),
      format(war(p)),
      short(p.entry.price),
    ];
    const missed = list
      .filter((p) => p.entry.team !== w.me && own.some((q) => q.entry.pick < p.entry.pick && war(q) < war(p)))
      .sort((a, b) => war(b) - war(a));
    const heads = ['球員', '順位', '選入', '母隊 WAR', '生涯 WAR', '簽約金'];
    return (
      toggle +
      bar(years.map((k) => btn('f-year-' + k, k + ' 年', k === y ? 'active' : '')).join('')) +
      card(
        y + ' 年 · ' + own.length + ' 人',
        line(
          '登上一軍 / 生涯合計 WAR',
          own.filter((p) => m.totals.has('all/' + p.id)).length +
            ' 人 / ' +
            format(own.reduce((a, p) => a + war(p), 0)),
        ) + table(heads, own.sort((a, b) => a.entry.pick - b.entry.pick).map(row)),
      ) +
      (t !== 'all'
        ? card(
            '後順位打出身價的球員',
            desc('順位在本隊至少一次選擇之後，且累積 WAR 已超越該次選擇。') +
              table(heads, missed.slice(0, 10).map(row)),
          )
        : '')
    );
  }
  function page() {
    if (owner !== w) {
      index = null;
      owner = w;
      const original = w,
        m = museum(w, TeamHall),
        archive = Object.values(w.archive);
      async function build() {
        for (const item of [...archive, w.season]) {
          await new Promise((r) => setTimeout(r, 0));
          if (original !== w || owner !== original) return;
          m.add(typeof item === 'string' ? JSON.parse(item) : item);
          const el = $('museumCount');
          if (el) el.textContent = m.years.length + ' / ' + (archive.length + 1);
        }
        index = m;
        if (view === 'museum') $('orgview').innerHTML = page();
      }
      build().catch((err) => {
        owner = null;
        problem(err);
      });
    }
    return wrap(
      '<div class="brief"><small>' +
        esc(teamName(w.me)) +
        '　/　存檔歷史</small><h2>王朝歷史博物館</h2></div>' +
        buttons(pages, 'page', mode) +
        (index ? history(index) : '<p>正在整理歷年成績　<span id="museumCount"></span></p>') +
        desc('僅統計本存檔已保存的成績。舊版缺少的年份、獎項與交易不推估。'),
    );
  }
  function command(k) {
    const [, op, arg] = k.split('-'),
      id = +arg;
    if (['page', 'stat', 'scope', 'year'].includes(op)) {
      if (op === 'page') mode = arg;
      if (op === 'stat') stat = arg;
      if (op === 'scope') scope = arg;
      if (op === 'year') season = id;
      $('orgview').innerHTML = page();
      return;
    }
    if (op === 'history') {
      mode = 'trades';
      return staffCmd('z-nav-museum');
    }
    if (op === 'trade' || op === 'fa') {
      view = 'roster';
      jump(op === 'fa' ? 'F' : 'T');
      render();
      $('tabs').scrollIntoView();
      return;
    }
    if (op === 'shop') {
      source = w;
      quoted = E.shop(w, O.by(w, id));
      return modal(
        name(id) + ' · 全聯盟詢價',
        wrap(
          desc('已詢問其餘 ' + (Object.keys(w.teams).length - 1) + ' 隊，按我方球探估值排序。') +
            (quoted.length
              ? grid(quoted.map((o, i) => offer(o, i, false)).join(''))
              : desc('目前沒有符合預算、名單與對方估值的報價。')),
        ),
      );
    }
    if (['edit', 'counter', 'take', 'accept'].includes(op)) {
      const o = ['edit', 'take'].includes(op) ? source === w && quoted[id] : w.exchange.offers[id];
      if (!o) throw Error('報價已失效');
      if (op === 'take' || op === 'accept')
        return preview({ op: 'trade', team: o.team, give: o.give, get: o.get });
      return TradeUI.counter(o);
    }
    if (['lock', 'block', 'clear'].includes(op)) return preview({ op: 'listing', mode: op, id });
    if (['keep', 'cut'].includes(op)) return preview({ op: 'option', keep: op === 'keep', id });
    return preview({ op, id, key: id });
  }
  return { desk, profile, clauses, initTerms, fields, command, page };
})();
