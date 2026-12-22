'use strict';
const October = (() => {
  const code = t => franchiseCode(t,selectedSeason().year);
  const title = (t) => esc(selectedSeason().clubNames?.[t] || teamName(t)),
    label = (lg) => (lg === 'AL' ? '美聯' : lg === 'NL' ? '國聯' : '世界大賽');
  const seed = (field, t) => (field.AL.includes(t) ? field.AL : field.NL).indexOf(t) + 1;
  const format = (n) =>
    ({
      4: '3 個分區冠軍與 1 支外卡直接進入分區系列賽，同分區首輪避開。',
      5: '3 個分區冠軍直進分區系列賽，兩支外卡一戰定勝負。',
      6: '前兩種子輪空。第 3 對第 6、第 4 對第 5，外卡採三戰兩勝。',
      8: '各分區前兩名與另外兩支外卡晉級，首輪採三戰兩勝。',
    })[n];
  function status(s) {
    const p = s.post,
      t = s.manager || w.me,
      n = seed(p.field, t);
    if (!n) return code(t) + ' 未晉級';
    if (p.winner === t) return code(t) + ' 奪下世界大賽冠軍';
    for (const r of p.rounds) {
      const match = r.series.find((x) => x.clubs.includes(t));
      if (match?.winner && match.winner !== t) return code(t) + ' 止步' + Season.roundNames[r.key];
    }
    const series = p.rounds.at(-1).series.find((x) => x.clubs.includes(t));
    return (
      code(t) +
      ' · ' +
      label(Season.league(t, s)) +
      '第 ' +
      n +
      ' 種子' +
      (!series ? ' · 首輪輪空' : series.winner ? ' · 晉級下一輪' : '')
    );
  }
  function seeds(s, field) {
    const n = field.AL.length;
    return (
      '<div class="poSeeds">' +
      ['AL', 'NL']
        .map(
          (lg) =>
            '<section><h3>' +
            label(lg) +
            '種子</h3>' +
            field[lg]
              .map(
                (t, i) =>
                  '<div class="poTeam ' +
                  (t === s.manager ? 'poMine' : '') +
                  '"><b>' +
                  (i + 1) +
                  '</b><span>' +
                  title(t) +
                  '</span><small>' +
                  (i < 3 ? division6(t) + '冠軍' : n === 8 && i < 6 ? division6(t) + '第 2' : '外卡') +
                  '</small><b>' +
                  s.byTeam[t].w +
                  '–' +
                  s.byTeam[t].l +
                  '</b></div>',
              )
              .join('') +
            '</section>',
        )
        .join('') +
      '</div>'
    );
  }
  function seriesCard(p, r, x) {
    const next = Season.nextGames(p).find((a) => a.series === x);
    const lead = x.winner
      ? code(x.winner) + (r.key === 'WS' ? ' 封王' : ' 晉級')
      : next
        ? O.date(p.year, next.day).slice(5) + '　G' + (x.games.length + 1) + ' · ' + code(next.pair[1]) + ' 主場'
        : '';
    const club = (t, i) =>
      '<div class="poTeam ' +
      (x.winner === t ? 'poWon' : '') +
      '"><small>' +
      seed(p.field, t) +
      '</small><span>' +
      title(t) +
      '</span><strong>' +
      x.wins[i] +
      '</strong></div>';
    return (
      '<article class="poCard ' +
      (x.clubs.includes(p.manager) ? 'poHome' : '') +
      '"><div class="poMeta"><b>' +
      label(x.lg) +
      '</b><span>' +
      lead +
      '</span></div>' +
      x.clubs.map(club).join('') +
      (x.star ? '<small>系列最佳　' + esc(x.star) + '</small>' : '') +
      (x.games.length
        ? '<div class="poGames">' +
          x.games
            .map((index, i) => {
              const g = p.results[index],
                j = Number(g.score[1] > g.score[0]);
              return btn(
                'po-box-' + index,
                'G' + (i + 1) + '　' + code(g.pair[j]) + ' ' + g.score[j] + '–' + g.score[1 - j],
              );
            })
            .join('') +
          '</div>'
        : '') +
      '</article>'
    );
  }
  function rounds(p) {
    return p.rounds
      .slice()
      .reverse()
      .map(
        (r) =>
          '<section><h3>' +
          Season.roundNames[r.key] +
          '　<small>' +
          (r.best === 1 ? '單場淘汰' : r.best + ' 戰 ' + Math.ceil(r.best / 2) + ' 勝') +
          '</small></h3><div class="poGrid">' +
          r.series
            .slice()
            .sort((a, b) => Number(b.clubs.includes(p.manager)) - Number(a.clubs.includes(p.manager)))
            .map((x) => seriesCard(p, r, x))
            .join('') +
          '</div></section>',
      )
      .join('');
  }
  function banner(s, live) {
    const p = s.post;
    if (live && p.live) return Dugout.live(p);
    const r = p.rounds.at(-1),
      up = Season.nextGames(p),
      mine = up.find((x) => x.pair.includes(w.me));
    const detail = p.winner
      ? '世界大賽 MVP　' + esc(s.series.name)
      : mine
        ? '下一場　' + mine.pair.map(code).join(' @ ') + '　G' + (mine.series.games.length + 1)
        : '下一個比賽日共 ' + up.length + ' 場';
    const main = p.winner
      ? title(p.winner) + '　4–' + s.series.losses + '　' + title(s.series.loser)
      : Season.roundNames[r.key] + '　' + O.date(p.year, up[0].day).slice(5);
    let controls = '';
    if (live) {
      if (p.winner) controls = btn('po-offseason', '結算並進入休季', 'go');
      else {
        if (mine)
          controls =
            '<label>本隊下一場先發' +
            sel(
              [['', '教練團安排'], ...Season.availableStarters(w).map((q) => [q.id, q.name + ' · ' + q.grade])],
              'poStarter',
            ) +
            '</label>';
        if (mine)
          controls +=
            '<div class="actions">' + btn('gm-roster', '名單與輪值') + btn('gm-start', '手動戰術', 'go') + '</div>';
        if (mine && !Season.eligible(w,w.me,mine.day).some(q => Season.positionsFor(q).includes('C'))) {
          const sub = Season.catcherLoan(w,mine.day,O.priority);
          controls += '<p>' + (sub
            ? '本場將從' + (sub.s === 'M' ? '農場' : '40 人名單') + '借調 ' + esc(sub.name) + ' 蹲捕，原名單不變。'
            : '本場沒有可用捕手，教練會安排野手應急蹲捕，守備能力暫時降低。') + '</p>';
        }
        controls +=
          '<small>快速模擬</small><div class="actions">' +
          btn('po-day', '下一個比賽日', 'go') +
          btn('po-round', '模擬本輪') +
          btn('po-all', '模擬至封王') +
          '</div>';
      }
    }
    return (
      '<section class="poBanner"><div><small>' +
      s.year +
      '　/　' +
      (p.winner ? '世界大賽冠軍' : '季後賽') +
      '　·　' +
      esc(status(s)) +
      '</small><h2>' +
      main +
      '</h2><div>' +
      detail +
      '</div></div><div class="poActions">' +
      controls +
      '</div></section>'
    );
  }
  function page() {
    const s = selectedSeason(),
      p = s.post,
      live = s === w.season && october(),
      n = Season.fieldSize(s.year);
    const years = [
      w.year,
      ...Object.keys(w.archive)
        .map(Number)
        .sort((a, b) => b - a),
    ];
    const header =
      '<div class="flex"><h2>季後賽</h2><div class="actions">' +
      (s !== w.season ? btn('z-nav-october', '回到本季') : '') +
      sel(
        years.map((y) => [y, y + ' 球季']),
        'poYear',
      ) +
      '</div></div>';
    const rules =
      '<details class="panel"><summary>賽制與晉級規則</summary><p>每聯盟 ' +
      n +
      ' 隊。' +
      format(n) +
      '分區系列賽五戰三勝，聯盟冠軍賽與世界大賽七戰四勝。</p><p>1998 年擴編為 30 隊。同戰績依直接對戰、分區、聯盟及後半段成績排序。舊制晉級線同戰績加賽，2020 年例外。2020 年自分區賽起採中立場地。外卡由高種子全程主場，分區賽依年代採 2–3 或 2–2–1，冠軍賽為 2–3–2。</p><p>可在每輪首戰前確認名單，傷病替換者須休息至下一輪結束。投手休息與傷勢會延續到季後賽，出賽數據獨立統計。</p></details>';
    if (!p) {
      if (s !== w.season || winter())
        return (
          header +
          '<section class="panel"><h3>歷史球季</h3><p>' +
          (s.series
            ? title(s.series.winner) +
              ' 4–' +
              s.series.losses +
              ' ' +
              title(s.series.loser) +
              '　世界大賽 MVP　' +
              esc(s.series.name)
            : '沒有完整季後賽資料。') +
          '</p><p class="muted">舊版存檔保留原有結果，不補賽。</p></section>'
        );
      const started = s.results.length > 0;
      return (
        header +
        '<section class="panel"><h3>' +
        s.year +
        ' 年　' +
        n * 2 +
        ' 隊晉級</h3><p>' +
        format(n) +
        '</p>' +
        (s.from
          ? '<p class="legacy6">這個舊檔缺少部分例行賽紀錄，下一個完整球季起開放季後賽。</p>'
          : started
            ? '<p class="muted">依目前戰績預排，例行賽結束後確定種子。</p>' +
              seeds(s, Season.bracket(s).field) +
              Dugout.race(s)
            : '<p class="muted">例行賽開打後顯示暫定種子。</p>') +
        '</section>' +
        rules
      );
    }
    const controls =
      '<div class="actions">' +
      Object.entries({ division: '對戰與戰報', seeds: '晉級名單', stats: '季後賽數據', records: '隊史紀錄' })
        .map(([k, v]) => btn('po-tab-' + k, v, section6 === k ? 'active' : ''))
        .join('') +
      '</div>';
    let body;
    if (section6 === 'records') body = Dugout.museum();
    else if (section6 === 'stats') {
      const options = [['ALL', '全聯盟'], ...[...p.field.AL, ...p.field.NL].map((t) => [t, teamName(t)])];
      body =
        '<section class="panel report6"><div class="actions">' +
        sel(options, 'poClub') +
        Object.entries({ bat: '打擊', pitch: '投球', field: '守備' })
          .map(([k, v]) => btn('s-view-' + k, v, stat6 === k ? 'active' : ''))
          .join('') +
        '</div>' +
        stats6(p, boardClub || 'ALL', stat6) +
        '</section>';
    } else
      body =
        section6 === 'seeds'
          ? seeds(s, p.field)
          : '<small>每場標示勝隊與比分，點選即可查看逐局比分和投打明細。</small>' + rounds(p);
    return (
      header +
      banner(s, live) +
      (live && !p.winner && !p.live ? Dugout.scout(s) : '') +
      controls +
      body +
      Dugout.recap(s) +
      rules
    );
  }
  function bind() {
    $('poYear').value = selectedSeason().year;
    $('poYear').onchange = (e) => {
      resetStats();
      boardYear = +e.target.value;
      refresh();
    };
    if ($('poClub')) {
      $('poClub').value = boardClub || 'ALL';
      $('poClub').onchange = (e) => {
        boardClub = e.target.value;
        refresh();
      };
    }
  }
  function refresh() {
    $('orgview').innerHTML = page();
    bind();
  }
  function command(k) {
    const [, op, arg] = k.split('-');
    if (op === 'box') return box6(+arg, selectedSeason().post);
    if (op === 'tab') {
      section6 = arg;
      refresh();
      return;
    }
    if (!october() || selectedSeason() !== w.season) return;
    if (Progress.pending) throw Error('上次進度儲存中，請稍候。');
    return move(
      op === 'offseason' ? { op } : { op: 'playoffs', scope: op, starter: Number($('poStarter')?.value) || null },
    );
  }
  function preview(a) {
    const p = a.season.post,
      played = p.results.slice(w.season.post.results.length),
      mine = played.filter((g) => g.pair.includes(w.me));
    const summary = p.winner
      ? title(p.winner) + ' 奪冠　4–' + a.season.series.losses + '　MVP ' + esc(a.season.series.name)
      : esc(status(a.season));
    candidate = a;
    modal(
      '季後賽 · ' + played.length + ' 場',
      '<h3>' +
        summary +
        '</h3><p>' +
        (mine.length ? '本隊戰報' : '本隊本次沒有賽事') +
        '</p>' +
        mine
          .map(
            (g) =>
              '<div class="line"><span>' +
              O.date(p.year, g.day).slice(5) +
              '　' +
              g.pair.map(code).join(' @ ') +
              '</span><b>' +
              score6(g, w.me) +
              '</b></div>',
          )
          .join('') +
        '<p class="muted">確認後儲存進度，可在對戰頁查看所有戰報。</p><div class="actions">' +
        btn('yes', '確認執行', 'go') +
        btn('cancel', '取消') +
        '</div>',
    );
  }
  return { page, bind, command, refresh, preview };
})();
