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
    const pre = w.year < 2012;
    if (p.s === 'F' && p.qo === w.year && p.former) {
      if (p.former === w.me) {
        h += tag(
          pre
            ? '已拒絕本隊仲裁（Type ' +
                p.faType +
                '）· 轉隊獲' +
                (p.faType === 'A' ? '對方首／次輪＋首輪補償籤' : '首輪補償籤')
            : '已拒絕本隊 QO · 轉隊獲首輪補償籤',
        );
      } else if (pre && p.faType === 'B') {
        h += tag('已拒絕 ' + code(p.former) + ' 仲裁（Type B）· 簽約不扣選秀權');
      } else {
        const lost = N.qoForfeitRound(
          w,
          w.me,
          w.ps.filter(
            (q) => q.qo === w.year && q.t === w.me && q.former !== w.me && O.forty(q) && (!pre || q.faType === 'A'),
          ).length,
          null,
          p.faType,
        );
        h +=
          '<span class="pill" style="background:rgba(196,65,45,.14);color:#9f2c1c;border-color:rgba(196,65,45,.32)">已拒絕 ' +
          esc(code(p.former)) +
          (pre ? ' 仲裁（Type A）· 簽約將轉讓第 ' : ' 合格報價 · 簽約將失第 ') +
          lost +
          ' 輪選秀權</span>';
      }
    }
    if (N.qoEligible(w, p, w.me) && p.qoOffered !== w.year) {
      h += btn(
        'f-qo-' + p.id,
        (pre ? '提出仲裁報價（Type ' + p.faType + '） · ' : '提出合格報價 · ') + money(N.offerPrice(w, p)),
      );
    }
    return wrap(h);
  }
  function clauses(fa) {
    return (
      '<div class="front28"><label>合約條款' +
      sel(
        Object.entries(N.kinds).filter(([k]) => fa || current.sv >= 1032 || k === 'plain' || k === 'team'),
        'kind28',
      ) +
      '</label>' +
      bar(
        '<label><input id="ntc28" type="checkbox"> 禁止交易</label><label><input id="defer28" type="checkbox"> 延付 20%</label>',
      ) +
      desc(
        '選擇權適用於最後一年（須至少兩年），跳脫權於合約過半時判定。延付額由簽約隊在合約期滿次年支付。' +
          (fa ? '送出後到「交易與競標」查看對手報價。' : ''),
      ) +
      '</div>'
    );
  }
  function fields() {
    return {
      years: Math.trunc(+$('term').value),
      pay: +$('amount').value,
      kind: $('kind28').value,
      ntc: $('ntc28').checked,
      defer: $('defer28').checked,
    };
  }
  function initTerms(p, fa) {
    const old = w.exchange.bids.find((r) => r.id === p.id)?.mine;
    const termEl = $('term');
    const presets = [...document.querySelectorAll('.termPresets28 [data-term]')];
    if (old) {
      termEl.value = old.years;
      $('kind28').value = old.kind;
      $('ntc28').checked = old.ntc;
      $('defer28').checked = old.defer;
    }
    function syncPresets(years) {
      for (const b of presets) b.classList.toggle('active', +b.dataset.term === years);
    }
    function price() {
      let b = fields();
      if (!Number.isInteger(b.years) || b.years < 1) return;
      if (b.years > 30) {
        termEl.value = 30;
        b = fields();
      }
      if (b.years < 2 && $('kind28').value !== 'plain') {
        $('kind28').value = 'plain';
        b = fields();
      }
      syncPresets(b.years);
      const pay = N.quote(w, p, b.years, b.kind, b.defer, b.ntc);
      $('amount').value = pay;
      const startYear = w.year + Number(p.t !== 'FA' || w.phase === 'winter');
      const endYear = startYear + b.years - 1;
      const endAge = p.age + (endYear - w.year);
      let detail = '';
      if (!fa && p.sv < 1032) {
        const marketNow = O.market(p, w.year + 1);
        const farmWait = p.s === 'M' ? Math.min(2, Math.max(0.4, (7 - Math.min(6, Math.max(1, p.level || 1))) * 0.4)) : 0;
        const ctrlYrs = Math.max(0, Math.round(6 - p.sv / 172 + farmWait));
        detail =
          p.s === 'M'
            ? '農場新秀提前綁定：買斷約 ' +
              ctrlYrs +
              ' 年球團控制與後續自由市場，享早鳥長約折讓（現行市場行情 ' +
              money(marketNow) +
              '／年）。續約不會自動加入 40 人，屆滿規則五仍須手動保護。'
            : p.sv < 516
              ? '新秀期提前綁定：買斷約 ' +
                ctrlYrs +
                ' 年球團控制與後續自由市場，享早鳥長約折讓（現行市場行情 ' +
                money(marketNow) +
                '／年）。'
              : '仲裁期提前續約：買斷剩餘受控年度並提前鎖定自由市場（現行市場行情 ' +
                money(marketNow) +
                '／年）。';
      }
      if (fa && p.qo === w.year && p.former && p.former !== w.me) {
        const pre = w.year < 2012;
        if (pre && p.faType === 'B') {
          detail =
            '提示：此球員為 ' +
            code(p.former) +
            ' 的 Type B 自由球員，本隊簽下他不會失去選秀權（原隊將獲首輪補償籤）。';
        } else {
          const already = w.ps.filter(
            (q) => q.qo === w.year && q.t === w.me && q.former !== w.me && O.forty(q) && (!pre || q.faType === 'A'),
          ).length;
          const lostRound = N.qoForfeitRound(w, w.me, already, null, p.faType);
          detail = pre
            ? '注意：此球員為 ' +
              code(p.former) +
              ' 的 Type A 自由球員，若成功簽下他，本隊將把明年選秀第 ' +
              lostRound +
              ' 輪選秀權轉讓給原隊，原隊另獲首輪補償籤。'
            : '注意：此球員已拒絕 ' +
              code(p.former) +
              ' 的合格報價（QO），若成功簽下他，本隊將失去明年選秀第 ' +
              lostRound +
              ' 輪選秀權，原隊將獲得首輪補償籤。';
        }
      }
      $('ask').innerHTML =
        '經紀人開價 <b>' +
        money(pay) +
        '</b>／年 · ' +
        b.years +
        ' 年總額 <b>' +
        money(pay * b.years) +
        '</b>（至 ' +
        endYear +
        ' 季末 · ' +
        endAge +
        ' 歲）' +
        (fa ? '。符合開價仍需競標。' : '') +
        (detail ? '<small class="askNote28">' + esc(detail) + '</small>' : '');
    }
    termEl.oninput = price;
    for (const id of ['term', 'kind28', 'ntc28', 'defer28']) $(id).onchange = price;
    for (const b of presets) {
      b.onclick = () => {
        termEl.value = b.dataset.term;
        price();
      };
    }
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
    const pre = w.year < 2012;
    const wants = w.ps.filter((p) => N.qoEligible(w, p, w.me) && p.qoOffered !== w.year);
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
              pre ? '薪資仲裁補償（Type A / Type B）' : '合格報價 · ' + money(N.qoPrice(w)),
              desc(
                pre
                  ? '1995–2011 年依同守位前 20%（Type A）／前 40%（Type B）分級。點選球員提出一年仲裁報價：Type A 拒絕轉隊可拿對方首／次輪籤＋首輪補償籤；Type B 拒絕轉隊可獲首輪補償籤（對方不扣籤）。'
                  : '點選球員提出一年合約（約滿或合約跳脫皆具資格；2017 年起每人限一次）。拒絕後若休季改簽他隊大聯盟合約，本隊獲得首輪補償籤，簽約隊則失去明年選秀權。',
              ) +
                bar(
                  wants
                    .map((p) =>
                      btn('p' + p.id, p.name + (pre ? '（Type ' + p.faType + '）' : ''), 'person28'),
                    )
                    .join(' '),
                ),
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
    awardScope = 'team',
    awardType = 'all',
    entryKind = 'all',
    season = 0;
  const pages = {
    club: '隊史總覽',
    records: '紀錄榜',
    honors: '歷屆冠軍與獎項',
    trades: '交易回顧',
    draft: '選秀與國際簽約',
  };
  const labels = { war: 'WAR', HR: '全壘打', H: '安打', W: '勝投', K: '三振', SV: '救援', SB: '盜壘' };
  const awardIcons = {
    all: '🏛️',
    champion: '🏆',
    wsMvp: '⭐',
    mvp: '👑',
    cy: '🔥',
    csMvp: '🎖️',
    glove: '🧤',
    silver: '🏏',
    star: '✨',
  };
  const table = (heads, rows) =>
    '<div class="scroll"><table><thead><tr>' +
    heads.map((x) => '<th>' + esc(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  const buttons = (opts, prefix, chosen, cls = 'actions') =>
    '<div class="' +
    cls +
    '">' +
    Object.entries(opts)
      .map(([k, label]) => btn('f-' + prefix + '-' + k, label, k === chosen ? 'active' : ''))
      .join('') +
    '</div>';
  const statVal = (r, key = stat) => (key === 'war' ? format(r.war) : String(r[key] ?? 0));
  const pctStr = (wins, losses) => {
    const g = wins + losses;
    return g ? (wins / g).toFixed(3).replace(/^0\./, '.') : '.000';
  };
  const shortPlayer = (full) => {
    if (!full) return '—';
    const parts = String(full).trim().split(/\s+/);
    if (parts.length <= 1 || full.length <= 12) return full;
    return parts[0][0] + '. ' + parts.slice(1).join(' ');
  };

  function museumHero(m) {
    const b = m.teams[w.me] || { w: 0, l: 0, ws: 0, pennant: 0, division: 0, mvp: 0, cy: 0, years: 0 };
    const wsYears = m.years.filter((x) => x.complete && x.series?.winner === w.me).map((x) => x.y).reverse();
    const penYears = m.years
      .filter((x) => x.complete && x.series?.loser === w.me)
      .map((x) => x.y)
      .reverse();
    const allYears = m.years.map((x) => x.y);
    const span = allYears.length ? Math.min(...allYears) + ' – ' + Math.max(...allYears) : String(w.year);
    const rank =
      b.ws >= 3
        ? '👑 傳奇王朝'
        : b.ws >= 1
          ? '🏆 世界冠軍強權'
          : b.pennant >= 1 || b.division >= 2
            ? '🚩 分區霸主'
            : b.w > b.l
              ? '⚾ 聯盟勁旅'
              : '🌱 王朝開創紀元';
    const flags =
      wsYears.map((y) => '<div class="mFlag ws"><b>' + y + '</b><small>WS 冠軍</small></div>').join('') +
      penYears.map((y) => '<div class="mFlag pennant"><b>' + y + '</b><small>聯盟冠軍</small></div>').join('');
    return (
      '<section class="mHero"><div class="mHeroLeft">' +
      '<div class="mHeroEyebrow"><small>' +
      esc(teamName(w.me)) +
      ' · FRANCHISE MUSEUM</small><span class="mRankPill">' +
      rank +
      '</span></div>' +
      '<h2>王朝歷史博物館</h2>' +
      '<div class="mHeroMeta">' +
      span +
      ' 紀年 · 共 ' +
      m.years.length +
      ' 季紀錄 · 隊史累計 ' +
      b.w +
      ' 勝 ' +
      b.l +
      ' 敗（勝率 ' +
      pctStr(b.w, b.l) +
      '）</div></div>' +
      '<div class="mPennants" aria-label="冠軍錦旗牆">' +
      (flags || '<div class="mFlag empty"><b>' + w.year + '</b><small>首座錦旗待升起</small></div>') +
      '</div></section>'
    );
  }

  function eraChart(m) {
    const list = m.years.slice().reverse();
    if (!list.length) return '';
    const W = 980;
    const H = 205;
    const padL = 42;
    const padR = 18;
    const padT = 26;
    const padB = 28;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const maxW = Math.max(105, ...list.map((x) => (x.table ? x.table[0] : 0)));
    const slotW = plotW / Math.max(1, list.length);
    const barW = Math.max(14, Math.min(46, slotW * 0.62));
    const yFor = (val) => padT + ((maxW - val) / maxW) * plotH;
    const y81 = yFor(81);
    const y100 = yFor(100);

    const summaries = list.map((x) => {
      const wins = x.table ? x.table[0] : 0;
      const losses = x.table ? x.table[1] : 0;
      const ws = x.complete && x.series?.winner === w.me;
      const pen = x.complete && x.series?.loser === w.me;
      const teamAwards = x.awards
        .filter((a) => a.t === w.me && ['mvp', 'cy', 'wsMvp'].includes(a.label))
        .slice(0, 3)
        .map((a) => (TeamHall.labels[a.label] || a.label) + ' ' + a.name);
      const tip =
        x.y +
        ' 年' +
        (x.complete ? '' : '（進行中）') +
        ' · ' +
        wins +
        ' 勝 ' +
        losses +
        ' 敗（' +
        pctStr(wins, losses) +
        '）' +
        (ws ? ' · 🏆 世界大賽冠軍' : pen ? ' · 🚩 聯盟冠軍' : '') +
        (teamAwards.length ? ' · ' + teamAwards.join('、') : '');
      return { x, wins, losses, ws, pen, tip };
    });

    const bars = summaries
      .map((s, i) => {
        const cx = padL + slotW * (i + 0.5);
        const bx = cx - barW / 2;
        const by = yFor(s.wins);
        const bh = Math.max(3, padT + plotH - by);
        const fill = s.ws
          ? '#d49b35'
          : s.pen
            ? '#2c79a6'
            : s.wins >= s.losses && s.wins > 0
              ? '#167a5d'
              : '#7c90a1';
        const showLabel = list.length <= 16 || i % Math.ceil(list.length / 14) === 0 || i === list.length - 1;
        return (
          '<g class="mEraBar" data-era-tip="' +
          esc(s.tip) +
          '">' +
          '<rect x="' +
          bx.toFixed(1) +
          '" y="' +
          by.toFixed(1) +
          '" width="' +
          barW.toFixed(1) +
          '" height="' +
          bh.toFixed(1) +
          '" rx="5" fill="' +
          fill +
          '"/>' +
          (s.ws
            ? '<text x="' +
              cx.toFixed(1) +
              '" y="' +
              Math.max(13, by - 7).toFixed(1) +
              '" text-anchor="middle" font-size="13" fill="#b57a14">★</text>'
            : s.wins > 0 && list.length <= 20
              ? '<text x="' +
                cx.toFixed(1) +
                '" y="' +
                Math.max(13, by - 5).toFixed(1) +
                '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#35495c">' +
                s.wins +
                '</text>'
              : '') +
          (showLabel
            ? '<text x="' +
              cx.toFixed(1) +
              '" y="' +
              (H - 8) +
              '" text-anchor="middle" font-size="10.5" font-weight="600" fill="#617383">' +
              s.x.y +
              '</text>'
            : '') +
          '</g>'
        );
      })
      .join('');

    const latestTip = summaries[summaries.length - 1]?.tip || '';
    return (
      '<section class="mEraCard"><div class="mEraHead"><div><span class="head">DYNASTY ERA TIMELINE</span><h3>隊史逐季勝場走勢</h3></div>' +
      '<div class="mEraReadout" id="mEraReadout">' +
      esc(latestTip) +
      '</div></div><div class="mEraSvgWrap"><svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" aria-label="隊史逐季勝場走勢圖">' +
      '<line x1="' + padL + '" y1="' + y100.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y100.toFixed(1) + '" stroke="rgba(198,146,54,0.45)" stroke-dasharray="4 4"/>' +
      '<text x="' + (padL - 6) + '" y="' + (y100 + 3).toFixed(1) + '" text-anchor="end" font-size="10" font-weight="700" fill="#9c6a15">100W</text>' +
      '<line x1="' + padL + '" y1="' + y81.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y81.toFixed(1) + '" stroke="rgba(19,35,52,0.24)" stroke-dasharray="4 4"/>' +
      '<text x="' + (padL - 6) + '" y="' + (y81 + 3).toFixed(1) + '" text-anchor="end" font-size="10" font-weight="700" fill="#617383">81W</text>' +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="rgba(19,35,52,0.18)"/>' +
      bars +
      '</svg></div><div class="mEraLegend">' +
      '<span><i style="background:#d49b35"></i>★ 世界大賽冠軍</span>' +
      '<span><i style="background:#2c79a6"></i>聯盟冠軍</span>' +
      '<span><i style="background:#167a5d"></i>五成以上球季</span>' +
      '<span><i style="background:#7c90a1"></i>重建／低於五成</span>' +
      '<span>滑過或點選柱狀查看該季故事</span></div></section>'
    );
  }

  function bestLineupDiamond(lineup) {
    if (!lineup.length) return '';
    const coords = {
      CF: [50, 15],
      LF: [19, 25],
      RF: [81, 25],
      SS: [35, 44],
      '2B': [65, 44],
      '3B': [20, 61],
      SP: [50, 61],
      '1B': [80, 61],
      DH: [16, 86],
      C: [50, 86],
      RP: [84, 86],
    };
    const pickFor = (pos) => lineup.find((r) => r.pos === pos) || null;
    const nodes = Object.entries(coords)
      .map(([pos, [x, y]]) => {
        const p = pickFor(pos);
        if (!p) return '';
        return (
          '<button type="button" class="mFieldTag" style="left:' +
          x +
          '%;top:' +
          y +
          '%" data-c="p' +
          p.id +
          '"><span class="mFieldTagTop"><span class="mFieldPos">' +
          (pos === 'SP' ? 'ACE' : pos === 'RP' ? 'CL' : pos) +
          '</span><span class="mFieldWar">' +
          format(p.war) +
          '</span></span><span class="mFieldName">' +
          esc(shortPlayer(p.name)) +
          '</span></button>'
        );
      })
      .join('');
    if (!nodes) return '';
    return (
      '<div class="mDiamondWrap"><div class="mDiamondStage">' +
      '<svg viewBox="0 0 640 408" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<path d="M 38 220 Q 320 -24 602 220" fill="none" stroke="#9e744c" stroke-width="18" opacity="0.52"/>' +
      '<path d="M 34 216 Q 320 -30 606 216" fill="none" stroke="#e7c073" stroke-width="3" opacity="0.78"/>' +
      '<line x1="320" y1="352" x2="38" y2="220" stroke="rgba(255,255,255,0.45)" stroke-width="2"/>' +
      '<line x1="320" y1="352" x2="602" y2="220" stroke="rgba(255,255,255,0.45)" stroke-width="2"/>' +
      '<path d="M 164 258 Q 320 124 476 258 L 320 370 Z" fill="#b88b5d" opacity="0.82"/>' +
      '<polygon points="320,182 422,254 320,330 218,254" fill="#1b6344"/>' +
      '<polygon points="320,174 432,254 320,342 208,254" fill="none" stroke="rgba(255,255,255,0.7)" stroke-width="2"/>' +
      '<circle cx="320" cy="254" r="20" fill="#c29466"/>' +
      '<rect x="315" y="168" width="10" height="10" transform="rotate(45 320 173)" fill="#ffffff"/>' +
      '<rect x="427" y="249" width="10" height="10" transform="rotate(45 432 254)" fill="#ffffff"/>' +
      '<rect x="203" y="249" width="10" height="10" transform="rotate(45 208 254)" fill="#ffffff"/>' +
      '</svg>' +
      nodes +
      '</div></div>'
    );
  }

  function milestoneWatch(m) {
    const goals = {
      HR: [50, 100, 200, 300, 400, 500],
      H: [500, 1000, 1500, 2000, 2500, 3000],
      W: [50, 100, 150, 200],
      K: [500, 1000, 1500, 2000],
      SV: [50, 100, 200, 300],
      war: [15, 30, 50, 70],
    };
    const activeIds = new Set(my().filter((p) => ['A', 'R', 'M', 'I'].includes(p.s)).map((p) => p.id));
    const chases = [];
    for (const id of activeIds) {
      const r = m.totals.get(w.me + '/' + id);
      if (!r) continue;
      for (const [k, steps] of Object.entries(goals)) {
        const cur = r[k] || 0;
        if (cur <= 0) continue;
        const target = steps.find((n) => cur < n);
        if (!target) continue;
        const ratio = cur / target;
        if (ratio >= 0.45) {
          chases.push({
            id: r.id,
            name: r.name,
            k,
            cur,
            target,
            ratio,
            remain: k === 'war' ? (target - cur).toFixed(1) : Math.ceil(target - cur),
          });
        }
      }
    }
    chases.sort((a, b) => b.ratio - a.ratio);
    const top = chases.slice(0, 4);
    if (!top.length) return '';
    return (
      '<hr><div class="head">MILESTONE WATCH</div><h3>逼近隊史下一座里程碑</h3><div class="mWatchList">' +
      top
        .map(
          (c) =>
            '<div class="mWatchItem"><div class="mWatchTop">' +
            person(c.id) +
            '<span>' +
            (c.k === 'war' ? format(c.cur) : c.cur) +
            ' / ' +
            c.target +
            ' ' +
            labels[c.k] +
            '</span><b>還差 ' +
            c.remain +
            ' ' +
            labels[c.k] +
            '</b></div><div class="mWatchTrack"><i style="width:' +
            Math.min(100, c.ratio * 100).toFixed(1) +
            '%"></i></div></div>',
        )
        .join('') +
      '</div>'
    );
  }

  function recordCard(title, rows, n = 25) {
    const clean = rows.filter((r) => (r[stat] || 0) > 0);
    const topRows = clean.length ? clean : rows;
    const top3 = topRows.slice(0, 3);
    const maxVal = Math.max(0.1, topRows[0]?.[stat] || 1);

    const podium =
      top3.length >= 2
        ? '<div class="mPodium">' +
          top3
            .map((r, i) => {
              const cls = i === 0 ? 'p1' : i === 1 ? 'p2' : 'p3';
              const medal = i === 0 ? '👑 #1 紀錄保持人' : i === 1 ? '🥈 #2' : '🥉 #3';
              return (
                '<button type="button" class="mPodCard ' +
                cls +
                '" data-c="p' +
                r.id +
                '"><span class="mPodMedal">' +
                medal +
                '</span><span class="mPodVal">' +
                esc(statVal(r)) +
                '</span><span class="mPodName">' +
                esc(r.name) +
                '</span><span class="mPodSub">' +
                (r.y ? r.y + ' ' + team(r.t) : esc(r.pos)) +
                '</span></button>'
              );
            })
            .join('') +
          '</div>'
        : '';

    const raceBars =
      topRows.length
        ? '<div class="mRaceList">' +
          topRows
            .slice(0, 10)
            .map((r, i) => {
              const v = Math.max(0, r[stat] || 0);
              const pct = Math.max(4, Math.min(100, (v / maxVal) * 100));
              const fillCls = i === 0 ? 'r1' : i < 3 ? 'r2' : '';
              return (
                '<div class="mRaceRow"><span class="mRaceRank' +
                (i < 3 ? ' top' : '') +
                '">' +
                (i + 1) +
                '</span>' +
                person(r.id) +
                '<div class="mRaceTrack"><div class="mRaceFill ' +
                fillCls +
                '" style="width:' +
                pct.toFixed(1) +
                '%"></div></div><span class="mRaceNum">' +
                esc(statVal(r)) +
                '</span></div>'
              );
            })
            .join('') +
          '</div>'
        : desc('目前尚無紀錄。');

    const fullTable =
      '<details><summary>展開完整前 ' +
      Math.min(n, topRows.length) +
      ' 名數據表</summary>' +
      table(
        ['排名', '球員', '年度 / 守位', labels[stat]],
        topRows
          .slice(0, n)
          .map((r, i) => [
            '#' + (i + 1),
            person(r.id),
            r.y ? r.y + ' ' + team(r.t) : esc(r.pos),
            statVal(r),
          ]),
      ) +
      '</details>';

    return card(title + ' · ' + labels[stat], podium + raceBars + fullTable);
  }

  function clubPage(m, all) {
    const b = m.teams[w.me] || { w: 0, l: 0, ws: 0, pennant: 0, division: 0, mvp: 0, cy: 0, years: 0 };
    const players = all.filter((r) => r.t === w.me).sort((a, b) => b.war - a.war);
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
    const wsYears = m.years.filter((x) => x.complete && x.series?.winner === w.me).map((x) => x.y).reverse();
    const winRatio = b.w + b.l ? (b.w / (b.w + b.l)) * 100 : 50;

    const trophyRow =
      '<div class="mTrophyRow">' +
      '<article class="mTrophyCard' +
      (b.ws ? ' goldCard' : '') +
      '"><div class="mTrophyTop"><span>世界大賽冠軍</span><span>🏆</span></div><b class="mTrophyNum">' +
      b.ws +
      '</b><div class="mTrophySub">' +
      (wsYears.length ? '封王年度：' + wsYears.join('、') : '尚待奪下隊史首座世界大賽金盃') +
      '</div></article>' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>聯盟 ／ 分區冠軍</span><span>🚩</span></div><b class="mTrophyNum">' +
      b.pennant +
      ' / ' +
      b.division +
      '</b><div class="mTrophySub">完成 ' +
      b.years +
      ' 個完整球季</div></article>' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>隊史總戰績</span><span>' +
      pctStr(b.w, b.l) +
      '</span></div><b class="mTrophyNum">' +
      b.w +
      '–' +
      b.l +
      '</b><div class="mWinBar"><i style="width:' +
      winRatio.toFixed(1) +
      '%"></i></div><div class="mTrophySub">累積勝場與敗場比例</div></article>' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>個人大獎與自家名人堂</span><span>⭐</span></div><b class="mTrophyNum">' +
      (b.mvp + b.cy) +
      '</b><div class="mTrophySub">MVP ' +
      b.mvp +
      ' · 賽揚 ' +
      b.cy +
      ' · 自家名人堂 ' +
      hof +
      ' 人</div></article></div>';

    const rushmore = players.slice(0, 4);
    const rushmoreHtml = rushmore.length
      ? card(
          '隊史四大傳奇柱（Mount Rushmore）',
          desc('本隊累積 WAR 最高的核心傳奇人物，點擊即可查看完整球探檔案與生涯成績。') +
            '<div class="mRushmore">' +
            rushmore
              .map((r, i) => {
                const isPitch = ['SP', 'RP'].includes(r.pos);
                const sig = isPitch
                  ? r.W + ' 勝 · ' + r.K + ' K' + (r.SV ? ' · ' + r.SV + ' SV' : '')
                  : r.HR + ' 轟 · ' + r.H + ' 安' + (r.SB ? ' · ' + r.SB + ' 盜' : '');
                return (
                  '<button type="button" class="mLegendCard' +
                  (i === 0 ? ' first' : '') +
                  '" data-c="p' +
                  r.id +
                  '"><div class="mLegendRank"><span>' +
                  (i === 0 ? '👑 FRANCHISE #1' : 'LEGEND #' + (i + 1)) +
                  '</span><span>' +
                  esc(r.pos) +
                  '</span></div><div class="mLegendName">' +
                  esc(r.name) +
                  '</div><div class="mLegendWar">' +
                  format(r.war) +
                  ' WAR</div><div class="mLegendStats">' +
                  esc(sig) +
                  '</div></button>'
                );
              })
              .join('') +
            '</div>',
        )
      : '';

    const milestoneShelf =
      (milestones.length
        ? '<div class="mMileShelf">' +
          milestones
            .map(
              (r) =>
                '<div class="mMileCard">' +
                person(r.id) +
                '<div class="mMileBadges">' +
                Object.entries({ H: 1000, HR: 100, W: 100, K: 1000, SV: 100, war: 30 })
                  .filter(([k, n]) => r[k] >= n)
                  .map(([k, n]) => '<span class="mMileBadge">★ ' + Math.floor(r[k] / n) * n + '+ ' + labels[k] + '</span>')
                  .join('') +
                '</div></div>',
            )
            .join('') +
          '</div>'
        : desc('尚未達到大型里程碑，隨著球季推進，隊史巨星的里程碑徽章將陳列於此。')) + milestoneWatch(m);

    return (
      trophyRow +
      eraChart(m) +
      rushmoreHtml +
      card(
        '隊史最佳陣容 · ' + lineup.length + ' / 26',
        desc('按生涯本隊 WAR 選出 13 名野手、5 名先發及 8 名後援；上方球場圖呈現各守位隊史最強代表。') +
          bestLineupDiamond(lineup) +
          table(
            ['球員', '守位', 'WAR', '代表數據'],
            lineup.map((r) => [
              person(r.id),
              esc(r.pos),
              format(r.war),
              ['SP', 'RP'].includes(r.pos)
                ? r.W + 'W · ' + r.K + 'K' + (r.SV ? ' · ' + r.SV + 'SV' : '')
                : r.HR + 'HR · ' + r.H + 'H' + (r.SB ? ' · ' + r.SB + 'SB' : ''),
            ]),
          ),
      ) +
      grid(
        card(
          '逐季戰績編年',
          m.years
            .map((x) => {
              const wins = x.table ? x.table[0] : 0;
              const losses = x.table ? x.table[1] : 0;
              return line(
                x.y + (x.complete ? '' : ' 進行中'),
                wins +
                  ' – ' +
                  losses +
                  ' (' +
                  pctStr(wins, losses) +
                  ')' +
                  (x.series?.winner === w.me ? ' 🏆 冠軍' : x.series?.loser === w.me ? ' 🚩 亞軍' : ''),
              );
            })
            .join(''),
        ) + card('隊史里程碑榮譽架', milestoneShelf),
      )
    );
  }

  function awardPage(m) {
    const years = m.years.filter((x) => x.complete).sort((a, b) => b.y - a.y);
    if (!years.length)
      return desc('目前存檔還沒有已結算的球季。若你已有其他進度，請在原本遊玩的瀏覽器開啟「我的存檔」。');
    const scopes = { team: '本隊 · ' + code(w.me) };
    if (years.some((x) => x.manager && x.manager !== w.me)) scopes.managed = '歷任球隊';
    scopes.all = '全聯盟';
    const league = awardScope === 'all';
    const keys = ['cy', 'mvp', 'csMvp', 'wsMvp', 'glove', 'silver', 'star', 'champion'];
    const counts = Object.fromEntries(keys.map((k) => [k, 0]));
    const seasons = years.map((x) => {
      const club = awardScope === 'managed' ? x.manager : w.me;
      const groups = new Map();
      for (const a of x.awards) {
        if (!league && a.t !== club) continue;
        if (!groups.has(a.label)) groups.set(a.label, []);
        groups.get(a.label).push(a);
        counts[a.label] = (counts[a.label] || 0) + 1;
      }
      return { ...x, groups, club };
    });
    const label = (k) => (k === 'champion' ? '冠軍成員' : TeamHall.labels[k] || k);
    const totalAwards = Object.values(counts).reduce((a, b) => a + b, 0);
    const vaultTiles =
      '<div class="mVaultGrid">' +
      [
        ['all', '全部獎項', totalAwards],
        ...Object.keys(counts).map((k) => [k, label(k), counts[k]]),
      ]
        .map(
          ([k, text, num]) =>
            '<button type="button" class="mVaultTile' +
            (awardType === k ? ' active' : '') +
            '" data-c="f-awardType-' +
            k +
            '"><small>' +
            (awardIcons[k] || '🏅') +
            ' ' +
            esc(text) +
            '</small><b>' +
            num +
            '</b></button>',
        )
        .join('') +
      '</div>';

    const winner = (a) => {
      const title = a.name + (league ? ' · ' + code(a.t) : '');
      return a.linked ? btn('p' + a.id, title, 'person28') : '<span>' + esc(title) + '</span>';
    };
    const missing = [];
    const list = seasons
      .map(({ y, series, recorded, groups, club }) => {
        if (!recorded) missing.push(y);
        if (awardType !== 'all' && !groups.has(awardType)) return '';
        if (!recorded && !groups.size && !series) return '';
        const isChamp = Boolean(series?.winner && (league || series.winner === club));
        const title = [y + ' 年'];
        if (awardScope === 'managed' && club) title.push(code(club));
        if (series && league) title.push(code(series.winner) + '  4 – ' + series.losses + '  ' + code(series.loser));
        else if (series?.winner && series.winner === club) title.push('世界大賽冠軍');
        const row = (k) => {
          const players = groups.get(k);
          if (!players?.length) return '';
          return (
            '<div class="award-row" data-award="' +
            esc(k) +
            '"><strong>' +
            (awardIcons[k] || '') +
            ' ' +
            esc(label(k)) +
            '</strong><div>' +
            players.map(winner).join('') +
            '</div></div>'
          );
        };
        const primary =
          league && awardType === 'all'
            ? keys.slice(0, 3)
            : awardType === 'all'
              ? Object.keys(counts)
              : [awardType];
        let body = primary.map(row).join('');
        if (league && awardType === 'all') {
          const other = Object.keys(counts).slice(3).map(row).join('');
          if (other) body += '<details><summary>全聯盟其他獲獎球員</summary>' + other + '</details>';
        }
        if (isChamp) {
          return (
            '<section class="panel mChampCard"><div class="mChampHeader"><h3>🏆 ' +
            esc(title.join(' · ')) +
            '</h3>' +
            (series ? '<span class="mChampPill">' + esc(code(series.winner)) + ' 4–' + series.losses + ' ' + esc(code(series.loser)) + '</span>' : '') +
            '</div>' +
            (body || desc(recorded ? '本隊本季未獲獎。' : '未保存個人獎項。')) +
            '</section>'
          );
        }
        return card(title.join(' · '), body || desc(recorded ? '本隊本季未獲獎。' : '未保存個人獎項。'));
      })
      .join('');
    return (
      buttons(scopes, 'awardScope', awardScope) +
      desc('依得獎當年效力的球隊列出。點擊下方獎盃格可篩選獎項，點擊姓名查看球員生涯。') +
      vaultTiles +
      '<div class="award-list">' +
      (list || desc('已保存的紀錄中沒有符合條件的獎項。')) +
      '</div>' +
      (missing.length ? desc(missing.reverse().join('、') + ' 年未保存完整獎項，不列為未獲獎。') : '')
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
          recordCard('生涯累積', all.filter((r) => r.t === t).sort(sort), 25) +
            recordCard('單季紀錄 · 分隊計', m.lines.filter((r) => t === 'all' || r.t === t).sort(sort), 25),
        )
      );
    }
    if (mode === 'honors') return awardPage(m);
    if (mode === 'trades') {
      const list = w.exchange.trades
        .filter((x) => t === 'all' || [x.a, x.b].includes(t))
        .slice()
        .reverse();
      const evaluated = list.map((x) => {
        const a = t === 'all' ? x.a : t,
          b = a === x.a ? x.b : x.a;
        return { x, a, b, res: m.result(x, a) };
      });
      const netWar = evaluated.reduce((sum, e) => sum + e.res.delta, 0);
      const wins = evaluated.filter((e) => e.res.delta >= 2).length;
      const evens = evaluated.filter((e) => e.res.delta > -2 && e.res.delta < 2).length;
      const losses = evaluated.filter((e) => e.res.delta <= -2).length;
      const best = evaluated.slice().sort((u, v) => v.res.delta - u.res.delta)[0];

      const summary = evaluated.length
        ? '<div class="mTradeSummary">' +
          '<article class="mTrophyCard"><div class="mTrophyTop"><span>總交易筆數</span><span>🤝</span></div><b class="mTrophyNum">' +
          evaluated.length +
          '</b><div class="mTrophySub">大賺 ' +
          wins +
          ' · 持平 ' +
          evens +
          ' · 吃虧 ' +
          losses +
          '</div></article>' +
          '<article class="mTrophyCard' +
          (netWar >= 5 ? ' goldCard' : '') +
          '"><div class="mTrophyTop"><span>累積交易淨 WAR</span><span>⚖️</span></div><b class="mTrophyNum">' +
          (netWar > 0 ? '+' : '') +
          format(netWar) +
          '</b><div class="mTrophySub">換入減換出總貢獻差</div></article>' +
          '<article class="mTrophyCard"><div class="mTrophyTop"><span>代表作交易</span><span>🏆</span></div><b class="mTrophyNum">' +
          esc(best.res.grade) +
          '</b><div class="mTrophySub">' +
          esc(best.x.when + ' · ' + code(best.a) + ' ⇄ ' + code(best.b) + ' (' + (best.res.delta > 0 ? '+' : '') + format(best.res.delta) + ' WAR)') +
          '</div></article></div>'
        : '';

      const gradeCls = (g) => (g.startsWith('A') ? 'gA' : g === 'B' ? 'gB' : g === 'C' || g === '待出賽' ? 'gC' : 'gD');

      return (
        toggle +
        summary +
        desc(
          '從 v28 起紀錄。按取得後至離隊的本隊 WAR 差評分，正負 2 以內為 C。年薪按持有日數估算，留付另列。獎項依該季球隊歸屬統計。',
        ) +
        (evaluated
          .map(({ x, a, b, res: { own, other, grade, delta } }) => {
            const column = (ids, r) => [
              ids.map((item) => person(item.id) + (item.picked ? '<span class="mManualTag">★親選</span>' : '')).join(' '),
              format(r.war),
              r.years,
              r.star,
              r.mvp,
              short(Math.round(r.cost + (r === own ? 1 : -1) * (a === x.a ? -x.cash : x.cash))),
            ];
            const left = column(a === x.a ? x.left : x.right, own),
              right = column(a === x.a ? x.right : x.left, other);
            const posA = Math.max(0.2, own.war + 5),
              posB = Math.max(0.2, other.war + 5),
              pctA = (posA / (posA + posB)) * 100;
            return (
              '<section class="panel"><div class="mTradeHead"><div><small>' +
              esc(x.when) +
              '</small><h3>' +
              esc(code(a) + ' ⇄ ' + code(b)) +
              '</h3></div><div class="actions"><span class="pill">' +
              (delta > 0 ? '+' : '') +
              format(delta) +
              ' WAR</span><span class="mGradeStamp ' +
              gradeCls(grade) +
              '">' +
              esc(grade) +
              '</span></div></div>' +
              '<div class="mTugWrap"><div class="mTugLabels"><span>' +
              esc(code(a)) +
              ' 獲得 ' +
              format(own.war) +
              ' WAR</span><span>' +
              esc(code(b)) +
              ' 獲得 ' +
              format(other.war) +
              ' WAR</span></div><div class="mTugBar"><div class="mTugLeft" style="width:' +
              pctA.toFixed(1) +
              '%"></div><div class="mTugRight" style="width:' +
              (100 - pctA).toFixed(1) +
              '%"></div></div></div>' +
              table(
                ['取得成果', code(a), code(b)],
                ['球員', 'WAR', '一軍人季', '明星賽', 'MVP', '估計薪資'].map((k, i) => [k, left[i], right[i]]),
              ) +
              (x.cash ? line(code(x.a) + ' 本季留付', money(x.cash)) : '') +
              '</section>'
            );
          })
          .join('') || desc('尚無可核對的成交紀錄。'))
      );
    }

    const allRecruits = w.ps.filter((p) => p.entry && (p.entry.kind === 'draft' || p.entry.kind === 'intl')),
      years = [...new Set(allRecruits.map((p) => p.entry.year))].sort((a, b) => b - a);
    if (!years.length) return desc('完成新人選秀或國際業餘簽約後，即可在此查看歷屆招募成果。');
    const y = years.includes(season) ? season : years[0];
    const war = (p) => m.totals.get('all/' + p.id)?.war || 0;
    const teamWar = (p) => m.totals.get(p.entry.team + '/' + p.id)?.war || 0;
    const statusOf = (p) =>
      p.t === 'RET' || p.s === 'X'
        ? '已退休'
        : p.s === 'A'
          ? 'MLB 一軍'
          : p.s === 'I'
            ? p.ilType + '天 IL'
            : p.s === 'F'
              ? '自由球員'
              : p.s === 'R'
                ? '40 人預備'
                : Dynasty.levels[O.farmLevel(p)] || '小聯盟';

    // Multi-year stacked bar chart (Draft WAR vs International WAR)
    const chartYears = years.slice().reverse();
    const classStats = chartYears.map((yr) => {
      const scoped = allRecruits.filter((p) => p.entry.year === yr && (t === 'all' || p.entry.team === t));
      const dList = scoped.filter((p) => p.entry.kind === 'draft');
      const iList = scoped.filter((p) => p.entry.kind === 'intl');
      const dWar = dList.reduce((s, p) => s + Math.max(0, war(p)), 0);
      const iWar = iList.reduce((s, p) => s + Math.max(0, war(p)), 0);
      const netWar = scoped.reduce((s, p) => s + war(p), 0);
      const best = scoped.slice().sort((a, b) => war(b) - war(a))[0];
      const tip =
        yr +
        ' 年梯次 · 共 ' +
        scoped.length +
        ' 人（選秀 ' +
        dList.length +
        ' / 國際 ' +
        iList.length +
        '）· 合計 ' +
        format(netWar) +
        ' WAR（選秀 ' +
        format(dWar) +
        ' ＋ 國際 ' +
        format(iWar) +
        '）' +
        (best && war(best) > 0 ? ' · 最佳：' + best.name : '');
      return { yr, dList, iList, dWar, iWar, stack: dWar + iWar, netWar, tip };
    });

    const W = 980,
      H = 195,
      padL = 44,
      padR = 18,
      padT = 24,
      padB = 28,
      plotW = W - padL - padR,
      plotH = H - padT - padB;
    const maxStack = Math.max(10, ...classStats.map((c) => c.stack));
    const slotW = plotW / Math.max(1, classStats.length);
    const barW = Math.max(16, Math.min(48, slotW * 0.6));
    const yFor = (val) => padT + ((maxStack - val) / maxStack) * plotH;

    const stackedBars = classStats
      .map((c, i) => {
        const cx = padL + slotW * (i + 0.5);
        const bx = cx - barW / 2;
        const baseY = padT + plotH;
        const dH = (c.dWar / maxStack) * plotH;
        const iH = (c.iWar / maxStack) * plotH;
        const dY = baseY - dH;
        const iY = dY - iH;
        const showLbl =
          classStats.length <= 16 || i % Math.ceil(classStats.length / 14) === 0 || i === classStats.length - 1;
        return (
          '<g class="mDraftBarGroup' +
          (c.yr === y ? ' selected' : '') +
          '" data-draft-tip="' +
          esc(c.tip) +
          '" data-c="f-year-' +
          c.yr +
          '">' +
          '<rect class="mBarBg" x="' +
          (cx - slotW * 0.44).toFixed(1) +
          '" y="' +
          (padT - 4) +
          '" width="' +
          (slotW * 0.88).toFixed(1) +
          '" height="' +
          (plotH + 24) +
          '" rx="7" fill="transparent"/>' +
          (dH > 0.5
            ? '<rect x="' +
              bx.toFixed(1) +
              '" y="' +
              dY.toFixed(1) +
              '" width="' +
              barW.toFixed(1) +
              '" height="' +
              Math.max(2, dH).toFixed(1) +
              '" rx="3" fill="#167a5d"/>'
            : '') +
          (iH > 0.5
            ? '<rect x="' +
              bx.toFixed(1) +
              '" y="' +
              iY.toFixed(1) +
              '" width="' +
              barW.toFixed(1) +
              '" height="' +
              Math.max(2, iH).toFixed(1) +
              '" rx="3" fill="#d49b35"/>'
            : '') +
          (c.stack <= 0.5
            ? '<rect x="' +
              bx.toFixed(1) +
              '" y="' +
              (baseY - 4).toFixed(1) +
              '" width="' +
              barW.toFixed(1) +
              '" height="4" rx="2" fill="rgba(19,35,52,0.16)"/>'
            : '') +
          (c.stack > 0.5 && classStats.length <= 20
            ? '<text x="' +
              cx.toFixed(1) +
              '" y="' +
              Math.max(13, iY - 5).toFixed(1) +
              '" text-anchor="middle" font-size="10.5" font-weight="700" fill="#35495c">' +
              format(c.netWar) +
              '</text>'
            : '') +
          (showLbl
            ? '<text x="' +
              cx.toFixed(1) +
              '" y="' +
              (H - 8) +
              '" text-anchor="middle" font-size="10.5" font-weight="' +
              (c.yr === y ? '800' : '600') +
              '" fill="' +
              (c.yr === y ? '#0f2236' : '#617383') +
              '">' +
              c.yr +
              '</text>'
            : '') +
          '</g>'
        );
      })
      .join('');

    const curChartTip = classStats.find((c) => c.yr === y)?.tip || '';
    const recruitChart =
      '<section class="mEraCard"><div class="mEraHead"><div><span class="head">DRAFT vs INTERNATIONAL WAR PIPELINE</span><h3>歷年選秀與國際簽約產出比較</h3></div>' +
      '<div class="mEraReadout" id="mDraftReadout">' +
      esc(curChartTip) +
      '</div></div><div class="mEraSvgWrap"><svg viewBox="0 0 ' +
      W +
      ' ' +
      H +
      '" aria-label="歷年選秀與國際業餘產出 WAR 圖表">' +
      '<line x1="' + padL + '" y1="' + yFor(maxStack * 0.5).toFixed(1) + '" x2="' + (W - padR) + '" y2="' + yFor(maxStack * 0.5).toFixed(1) + '" stroke="rgba(19,35,52,0.14)" stroke-dasharray="4 4"/>' +
      '<text x="' + (padL - 6) + '" y="' + (padT + 4) + '" text-anchor="end" font-size="10" fill="#617383">' + Math.round(maxStack) + '</text>' +
      '<text x="' + (padL - 6) + '" y="' + (yFor(maxStack * 0.5) + 3).toFixed(1) + '" text-anchor="end" font-size="10" fill="#617383">' + Math.round(maxStack * 0.5) + '</text>' +
      '<line x1="' + padL + '" y1="' + (padT + plotH) + '" x2="' + (W - padR) + '" y2="' + (padT + plotH) + '" stroke="rgba(19,35,52,0.18)"/>' +
      stackedBars +
      '</svg></div><div class="mEraLegend">' +
      '<span><i style="background:#167a5d"></i>🎯 新人選秀 WAR</span>' +
      '<span><i style="background:#d49b35"></i>🌎 國際業餘簽約 WAR</span>' +
      '<span>點擊柱狀可直接切換年份</span></div></section>';

    // Selected Year Data
    const yearAll = allRecruits.filter((p) => p.entry.year === y);
    const yearScoped = yearAll.filter((p) => t === 'all' || p.entry.team === t);
    const ownDraft = yearScoped.filter((p) => p.entry.kind === 'draft').sort((a, b) => a.entry.pick - b.entry.pick);
    const ownIntl = yearScoped.filter((p) => p.entry.kind === 'intl').sort((a, b) => war(b) - war(a) || b.entry.price - a.entry.price);
    const own =
      entryKind === 'draft' ? ownDraft : entryKind === 'intl' ? ownIntl : yearScoped;

    const gradCount = own.filter((p) => m.totals.has('all/' + p.id)).length;
    const gradDraft = ownDraft.filter((p) => m.totals.has('all/' + p.id)).length;
    const gradIntl = ownIntl.filter((p) => m.totals.has('all/' + p.id)).length;
    const totalClassWar = own.reduce((a, p) => a + war(p), 0);
    const draftWarSum = ownDraft.reduce((a, p) => a + Math.max(0, war(p)), 0);
    const intlWarSum = ownIntl.reduce((a, p) => a + Math.max(0, war(p)), 0);
    const splitDenom = Math.max(0.1, draftWarSum + intlWarSum);
    const draftShare = Math.round((draftWarSum / splitDenom) * 100);
    const totalBonus = own.reduce((a, p) => a + (p.entry.price || 0), 0);
    const costPerWar = totalClassWar >= 1 ? short(Math.round(totalBonus / totalClassWar)) + ' / WAR' : '累積中';
    const bestPick = own.slice().sort((a, b) => war(b) - war(a))[0];

    const chanBadge = (p) =>
      p.entry.kind === 'intl'
        ? '<span class="mChanTag intl">🌎 國際' + (p.entry.source ? ' · ' + esc(p.entry.source) : '') + '</span>'
        : '<span class="mChanTag draft">🎯 #' + p.entry.pick + '</span>';

    const recruitSummary =
      '<div class="mTrophyRow">' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>MLB 畢業率</span><span>🎓</span></div><b class="mTrophyNum">' +
      (own.length ? Math.round((gradCount / own.length) * 100) : 0) +
      '%</b><div class="mWinBar"><i style="width:' +
      (own.length ? ((gradCount / own.length) * 100).toFixed(1) : 0) +
      '%"></i></div><div class="mTrophySub">' +
      gradCount +
      ' / ' +
      own.length +
      ' 人上一軍（選秀 ' +
      gradDraft +
      ' · 國際 ' +
      gradIntl +
      '）</div></article>' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>當屆總產出 WAR</span><span>📈</span></div><b class="mTrophyNum">' +
      format(totalClassWar) +
      '</b><div class="mChanSplit"><div class="sDraft" style="width:' +
      (draftWarSum + intlWarSum > 0 ? draftShare : 50) +
      '%"></div><div class="sIntl" style="width:' +
      (draftWarSum + intlWarSum > 0 ? 100 - draftShare : 50) +
      '%"></div></div><div class="mTrophySub">選秀 ' +
      format(draftWarSum) +
      ' · 國際 ' +
      format(intlWarSum) +
      '</div></article>' +
      '<article class="mTrophyCard"><div class="mTrophyTop"><span>簽約金總投入</span><span>💰</span></div><b class="mTrophyNum">' +
      short(totalBonus) +
      '</b><div class="mTrophySub">平均成本：' +
      esc(costPerWar) +
      '</div></article>' +
      '<article class="mTrophyCard' +
      (bestPick && war(bestPick) >= 10 ? ' goldCard' : '') +
      '"><div class="mTrophyTop"><span>' +
      y +
      ' 最佳收穫</span><span>🌟</span></div><b class="mTrophyNum">' +
      (bestPick ? format(war(bestPick)) + ' WAR' : '—') +
      '</b><div class="mTrophySub">' +
      (bestPick
        ? esc(bestPick.name) +
          '（' +
          (bestPick.entry.kind === 'intl' ? '國際簽約' : '選秀 #' + bestPick.entry.pick) +
          '）'
        : '尚無簽約紀錄') +
      '</div></article></div>';

    // Top 3 Stars Podium for this recruitment year
    const top3Stars = own
      .filter((p) => war(p) > 0)
      .sort((a, b) => war(b) - war(a))
      .slice(0, 3);
    const classPodium =
      top3Stars.length >= 2
        ? card(
            y + ' 年梯次三大代表作',
            '<div class="mPodium">' +
              top3Stars
                .map((p, i) => {
                  const cls = i === 0 ? 'p1' : i === 1 ? 'p2' : 'p3';
                  const medal = i === 0 ? '👑 該屆 MVP' : i === 1 ? '🥈 #2 核心' : '🥉 #3 戰力';
                  return (
                    '<button type="button" class="mPodCard ' +
                    cls +
                    '" data-c="p' +
                    p.id +
                    '"><span class="mPodMedal">' +
                    medal +
                    '</span><span class="mPodVal">' +
                    format(war(p)) +
                    ' WAR</span><span class="mPodName">' +
                    esc(p.name) +
                    '</span><span class="mPodSub">' +
                    (p.entry.kind === 'intl'
                      ? '🌎 國際' + (p.entry.source ? ' · ' + esc(p.entry.source) : '')
                      : '🎯 選秀 #' + p.entry.pick) +
                    (p.entry.manual ? ' · ★親選' : '') +
                    '</span></button>'
                  );
                })
                .join('') +
              '</div>',
          )
        : '';

    const maxPickWar = Math.max(1, ...own.map((p) => Math.abs(war(p))));
    const row = (p) => {
      const pw = war(p);
      const bw = Math.min(72, Math.round((Math.abs(pw) / maxPickWar) * 72));
      const isIntl = p.entry.kind === 'intl';
      return [
        person(p.id) + (p.entry.manual ? '<span class="mManualTag">' + (isIntl ? '★親簽' : '★親選') + '</span>' : ''),
        chanBadge(p),
        team(p.entry.team),
        format(teamWar(p)),
        format(pw) +
          (bw >= 3
            ? '<span class="mDraftBar' + (pw < 0 ? ' neg' : isIntl ? ' intl' : '') + '" style="width:' + bw + 'px"></span>'
            : ''),
        short(p.entry.price),
        esc(statusOf(p)),
      ];
    };
    const heads = ['球員', '管道 / 順位', '選入', '母隊 WAR', '生涯 WAR', '簽約金', '現況'];

    const channelTables =
      entryKind === 'all'
        ? (ownDraft.length
            ? card(
                '🎯 ' + y + ' 年新人選秀梯次 · ' + ownDraft.length + ' 人（合計 ' + format(ownDraft.reduce((a, p) => a + war(p), 0)) + ' WAR）',
                table(heads, ownDraft.map(row)),
              )
            : '') +
          (ownIntl.length
            ? card(
                '🌎 ' + y + ' 年國際業餘簽約梯次 · ' + ownIntl.length + ' 人（合計 ' + format(ownIntl.reduce((a, p) => a + war(p), 0)) + ' WAR）',
                table(heads, ownIntl.map(row)),
              )
            : card(
                '🌎 ' + y + ' 年國際業餘簽約梯次 · 0 人',
                desc(t === 'all' ? '本年度尚無國際業餘簽約紀錄。' : '本隊於 ' + y + ' 年未簽下國際業餘新秀。'),
              ))
        : card(
            (entryKind === 'intl' ? '🌎 ' : '🎯 ') +
              y +
              ' 年' +
              (entryKind === 'intl' ? '國際業餘簽約' : '新人選秀') +
              '梯次 · ' +
              own.length +
              ' 人',
            own.length ? table(heads, own.map(row)) : desc('此篩選條件下尚無簽約紀錄。'),
          );

    // Missed / Steals Radar (both Draft steals and International gems signed by rivals)
    const missedDraft = yearAll
      .filter(
        (p) =>
          p.entry.kind === 'draft' &&
          p.entry.team !== w.me &&
          ownDraft.some((q) => q.entry.pick < p.entry.pick && war(q) < war(p)),
      )
      .sort((a, b) => war(b) - war(a));
    const missedIntl = yearAll
      .filter((p) => p.entry.kind === 'intl' && p.entry.team !== w.me)
      .sort((a, b) => war(b) - war(a) || b.entry.price - a.entry.price);

    const missedHtml =
      t !== 'all'
        ? grid(
            (entryKind !== 'intl'
              ? card(
                  '🎯 選秀遺珠雷達（後順位打出身價）',
                  desc('順位在本隊至少一次選擇之後，且累積 WAR 已超越該次選擇。') +
                    (missedDraft.length ? table(heads, missedDraft.slice(0, 10).map(row)) : desc('本屆尚無被後順位超越的遺珠。')),
                )
              : '') +
              (entryKind !== 'draft'
                ? card(
                    '🌎 同屆他隊簽下的國際大物',
                    desc(y + ' 年被其他球團搶下的頂尖國際業餘新秀（依生涯 WAR 排序）。') +
                      (missedIntl.length ? table(heads, missedIntl.slice(0, 10).map(row)) : desc('本年度尚無他隊國際業餘簽約紀錄。')),
                  )
                : ''),
          )
        : '';

    const kindButtons = buttons(
      { all: '全部管道', draft: '🎯 新人選秀', intl: '🌎 國際業餘' },
      'entryKind',
      entryKind,
    );

    return (
      '<div class="mRecruitFilters">' +
      toggle +
      kindButtons +
      '</div>' +
      bar(years.map((k) => btn('f-year-' + k, k + ' 年', k === y ? 'active' : '')).join('')) +
      recruitChart +
      recruitSummary +
      classPodium +
      channelTables +
      missedHtml
    );
  }

  document.addEventListener('pointerover', (e) => {
    const barEl = e.target.closest('.mEraBar[data-era-tip]');
    if (barEl) {
      const out = $('mEraReadout');
      if (out) out.textContent = barEl.dataset.eraTip;
      return;
    }
    const dBar = e.target.closest('.mDraftBarGroup[data-draft-tip]');
    if (dBar) {
      const out = $('mDraftReadout');
      if (out) out.textContent = dBar.dataset.draftTip;
    }
  });

  document.addEventListener('click', (e) => {
    const barEl = e.target.closest('.mEraBar[data-era-tip]');
    if (!barEl) return;
    const out = $('mEraReadout');
    if (out) out.textContent = barEl.dataset.eraTip;
  });

  function page() {
    if (owner !== w) {
      index = null;
      awardScope = 'team';
      awardType = 'all';
      entryKind = 'all';
      owner = w;
      const original = w,
        m = museum(w, TeamHall),
        years = Object.keys(w.archive);
      async function build() {
        for (const y of [...years, null]) {
          await new Promise((r) => setTimeout(r, 0));
          if (original !== w || owner !== original) return;
          const item = y === null ? original.season : TeamHall.archiveYear(original, y);
          if (item) m.add(item);
          const el = $('museumCount');
          if (el) el.textContent = m.years.length + ' / ' + (years.length + 1);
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
      (index
        ? museumHero(index)
        : '<section class="mHero"><div class="mHeroLeft"><div class="mHeroEyebrow"><small>' +
          esc(teamName(w.me)) +
          ' · FRANCHISE MUSEUM</small></div><h2>王朝歷史博物館</h2></div></section>') +
        buttons(pages, 'page', mode, 'mTabs') +
        (index ? history(index) : '<p class="panel">正在整理歷年成績與榮耀檔案　<span id="museumCount"></span></p>') +
        desc('僅統計本存檔已保存的成績。舊版缺少的年份、獎項與交易不推估。'),
    );
  }
  function command(k) {
    const [, op, arg] = k.split('-'),
      id = +arg;
    if (['page', 'stat', 'scope', 'year', 'awardScope', 'awardType', 'entryKind'].includes(op)) {
      if (op === 'page' && arg === 'honors') {
        awardScope = 'team';
        awardType = 'all';
      }
      if (op === 'awardScope') awardScope = arg;
      if (op === 'awardType') awardType = arg;
      if (op === 'entryKind') entryKind = arg;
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
      if (op === 'take' || op === 'accept') return TradeUI.previewOffer(o);
      return TradeUI.counter(o);
    }
    if (['lock', 'block', 'clear'].includes(op)) return preview({ op: 'listing', mode: op, id });
    if (['keep', 'cut'].includes(op)) return preview({ op: 'option', keep: op === 'keep', id });
    return preview({ op, id, key: id });
  }
  function openHonors() {
    mode = 'honors';
    awardScope = 'team';
    awardType = 'all';
    view = 'museum';
  }
  return { desk, profile, clauses, initTerms, fields, command, page, openHonors };
})();
