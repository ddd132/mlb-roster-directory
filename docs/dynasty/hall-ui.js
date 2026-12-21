'use strict';
const HallUI = (() => {
  const team = () => w.teams[w.me],
    members = () => team().teamHallOfFame;
  const action = (key, label, cl) => btn('hof-' + key, label, cl);
  const span = (m) => m.yearsWithTeam.start + '–' + m.yearsWithTeam.end;
  const num = (n) => Number(n).toFixed(1);
  const badges = (m) =>
    Object.entries(m.awardsWithTeam)
      .filter(([, v]) => v)
      .map(([k, v]) => '<span>' + esc(TeamHall.labels[k]) + ' × ' + v + '</span>')
      .join('');
  const numberInput = (n) =>
    '<input aria-label="背號" type="number" min="0" max="99" class="hNum" value="' + n + '">';
  function summary() {
    const r = w.season.series,
      ids = team().hofPending;
    if (!r && !ids.length) return '';
    return (
      '<section class="panel hIntro">' +
      (r
        ? '<b>世界大賽　' +
          esc(code(r.winner)) +
          ' 4–' +
          r.losses +
          ' ' +
          esc(code(r.loser)) +
          '</b>　MVP　' +
          esc(r.name)
        : '') +
      (ids.length ? action('pending', '隊伍名人堂提名（' + ids.length + '）', 'go') : '') +
      '</section>'
    );
  }
  function page() {
    const all = members(),
      wall = all
        .map((m, i) =>
          m.isNumberRetired
            ? '<button data-c="hof-open-' + i + '"><b>' + m.jerseyNumber + '</b>' + esc(m.name) + '</button>'
            : '',
        )
        .join('');
    const years = Array.from(new Set(all.map((m) => m.inductedYear))).sort((a, b) => b - a);
    return (
      '<div class="hWall"><div class="flex"><div><small>' +
      esc(team().name) +
      '　 /　 TEAM HALL OF FAME</small><h2>退休背號牆</h2></div>' +
      action('manual', '＋ 手動提名') +
      '</div><div class="hRow">' +
      (wall || '尚無退休背號') +
      '</div></div>' +
      (winter() ? summary() : '') +
      '<div class="flex hFilters"><h2>隊伍名人堂　' +
      all.length +
      '</h2><div class="actions">' +
      sel([['', '全部入選年份'], ...years.map((y) => [y, y + ' 年'])], 'hYear') +
      sel(
        [
          ['', '投打全部'],
          ['B', '野手'],
          ['P', '投手'],
        ],
        'hRole',
      ) +
      sel(
        [
          ['year', '入選年份 ↓'],
          ['war', '隊史 WAR ↓'],
          ['low', '隊史 WAR ↑'],
        ],
        'hSort',
      ) +
      '<input id="hMin" type="number" placeholder="最低 WAR" aria-label="最低 WAR"></div></div>' +
      '<section id="hGrid"></section><p class="muted">效力季數與終身效力標記僅依存檔內的大聯盟出賽紀錄判定，背號由遊戲分配。舊球季缺少的獎項不回推。自創成員不列入模擬成績。</p>' +
      '<details><summary>評獎與世界大賽規則</summary><p>各聯盟按單隊 WAR 選出 MVP、投手 WAR 選賽揚，另選 16 名野手與 12 名投手為全明星。各守位依 DRS 選金手套，依壘打數加保送與觸身球選銀棒。由兩聯盟冠軍進行七戰四勝制世界大賽，冠軍隊在世界大賽出賽的球員取得冠軍，依系列賽投打貢獻選出 MVP。季後賽不併入例行賽總帳。</p></details>'
    );
  }
  function filter() {
    const drawCards = () => {
      const min = $('hMin').value,
        role = $('hRole').value,
        year = $('hYear').value,
        k = $('hSort').value;
      const list = members()
        .map((m, i) => ({ m, i }))
        .filter(
          ({ m }) =>
            (!year || m.inductedYear === +year) &&
            (!role || m.role === role) &&
            (min === '' || m.teamStats.WAR >= +min),
        );
      list.sort(({ m: a }, { m: b }) =>
        k === 'year'
          ? b.inductedYear - a.inductedYear
          : (k === 'war' ? 1 : -1) * (b.teamStats.WAR - a.teamStats.WAR),
      );
      $('hGrid').innerHTML =
        list
          .map(
            ({ m, i }) =>
              '<button class="hCard" data-c="hof-open-' +
              i +
              '"><small>' +
              m.inductedYear +
              ' 年入選　 /　' +
              esc(m.position) +
              '</small><strong>' +
              esc(m.name) +
              '</strong><span>#' +
              m.jerseyNumber +
              '　' +
              span(m) +
              '</span><div>' +
              (m.seasons.length ? num(m.teamStats.WAR) + ' WAR　 ·　' + num(m.teamHofScore) + ' 分' : '自創成員') +
              '</div></button>',
          )
          .join('') ||
        (members().length
          ? '沒有符合篩選條件的成員。'
          : '尚無入選成員。球員退休時，符合資格且達 45 分就會獲得提名，也可以手動提名。');
    };
    for (const id of ['hYear', 'hRole', 'hSort', 'hMin']) $(id).oninput = drawCards;
    drawCards();
  }
  function ledger(m, role) {
    const keys =
      role === 'bat'
        ? [...Season.BAT_KEYS, 'AVG', 'OBP', 'SLG', 'OPS']
        : role === 'pitch'
          ? ['IP', ...Season.PITCH_KEYS.filter((k) => k !== 'O'), 'ERA', 'WHIP']
          : ['GS', 'Plays', 'E', 'OAA', 'DRS'];
    const cell = (v) => (v == null ? '—' : typeof v === 'string' || Number.isInteger(v) ? esc(v) : v.toFixed(3));
    const row = (r) => {
      const a = role === 'field' ? r.field : Season.rates(r[role], role);
      return (
        '<tr><th>' +
        (r.year || '總計') +
        '</th><td>' +
        num(r.WAR) +
        '</td>' +
        keys.map((k) => '<td>' + cell(a[k]) + '</td>').join('') +
        '<td>' +
        esc((r.awards || []).map((k) => TeamHall.labels[k]).join('、')) +
        '</td></tr>'
      );
    };
    return (
      '<h3>' +
      { bat: '打擊', pitch: '投球', field: '守備' }[role] +
      '總帳與逐季成績</h3><div class="scroll"><table><thead><tr><th>年度</th><th>WAR</th>' +
      keys.map((k) => '<th>' + k + '</th>').join('') +
      '<th>獎項</th></tr></thead><tbody>' +
      [m.teamStats, ...m.seasons].map(row).join('') +
      '</tbody></table></div>'
    );
  }
  function plaque(i) {
    const m = members()[i],
      a = m.teamStats;
    modal(
      '名人堂銘牌',
      '<div class="hCard"><small>' +
        m.inductedYear +
        ' 年入選　·　' +
        (m.inductionType === 'auto' ? '休季提名' : '手動提名') +
        '</small><strong>#' +
        m.jerseyNumber +
        '　' +
        esc(m.name) +
        '</strong>' +
        esc(m.position) +
        '　' +
        span(m) +
        (m.isOneTeamPlayer ? '　終身效力本隊' : '') +
        (m.isNumberRetired ? '　背號已退休' : '') +
        '</div>' +
        (m.seasons.length
          ? '<p>' +
            m.seasons.length +
            ' 季　 ·　' +
            num(a.WAR) +
            ' WAR　 ·　隊史積分 ' +
            num(m.teamHofScore) +
            '</p><div class="hTags">' +
            (badges(m) || '無獎項紀錄') +
            '</div>' +
            (a.bat.G || a.bat.PA ? ledger(m, 'bat') : '') +
            (a.pitch.G ? ledger(m, 'pitch') : '') +
            (a.field.Plays || a.field.GS ? ledger(m, 'field') : '')
          : '<p>自創成員，無逐季成績。</p>') +
        '<h3><label for="hNote">總管封神評語</label></h3><textarea id="hNote" maxlength="180" rows="3" placeholder="寫下這位球員留給球隊的回憶…">' +
        esc(m.customNote) +
        '</textarea><div class="flex">' +
        (!m.isNumberRetired && !team().retiredNumbers.includes(m.jerseyNumber)
          ? '<label><input id="hLater" type="checkbox"> 永久退休 #' + m.jerseyNumber + '</label>'
          : '') +
        action('save-' + i, '儲存評語與設定', 'go') +
        action('remove-' + i, '從名人堂移除', 'hRemove') +
        '</div>',
    );
  }
  function confirmRemoval(i) {
    const m = members()[i];
    if (!m) throw Error('找不到成員');
    modal(
      '確認移除名人堂成員',
      '<p>確定要移除 <b>' +
        esc(m.name) +
        '</b> 的銘牌與評語嗎？</p>' +
        (m.isNumberRetired ? '<p class="warn">背號 #' + m.jerseyNumber + ' 也會解除退休，可重新分配。</p>' : '') +
        (m.seasons.length
          ? '<p>球員生涯、隊史成績與獎項都會保留，之後可重新手動提名。</p>'
          : '<p>這是自創成員，移除後需重新建立。</p>') +
        '<div class="actions">' +
        action('open-' + i, '取消') +
        action('confirmRemove-' + i, '確認移除', 'hRemove') +
        '</div>',
    );
    removal = m;
  }
  let removal;
  const byWar = (a, b) => b.war - a.war || a.name.localeCompare(b.name);
  function pending() {
    modal(
      '隊伍名人堂提名',
      '<p>依本隊累積 WAR 由高到低排列。勾選本屆入選者，取消所有勾選即可略過本屆。70 分以上預選退休背號，可自行調整。未入選者仍可手動提名。</p>' +
        team()
          .hofPending.map((id) => {
            const m = TeamHall.profile(w, O.by(w, id));
            return { id, m, name: m.name, war: m.teamStats.WAR };
          })
          .sort(byWar)
          .map(({ id, m }) => {
            return (
              '<section class="hCandidate" data-player="' +
              esc(id) +
              '"><label><input type="checkbox" class="hIn" checked> 入選　<b>' +
              esc(m.name) +
              '</b>　' +
              esc(m.position) +
              '</label><p>' +
              span(m) +
              '　' +
              m.seasons.length +
              ' 季　' +
              num(m.teamStats.WAR) +
              ' WAR　' +
              num(m.teamHofScore) +
              ' 分</p><div class="hTags">' +
              badges(m) +
              '</div>背號 ' +
              numberInput(m.jerseyNumber) +
              ' <label><input type="checkbox" class="hRet" ' +
              (m.teamHofScore >= 70 && !team().retiredNumbers.includes(m.jerseyNumber) ? 'checked' : '') +
              '> 永久退休其背號</label></section>'
            );
          })
          .join('') +
        action('decide', '確認本屆名單', 'go'),
    );
    document
      .querySelectorAll('.hIn')
      .forEach(
        (el) => (el.onchange = () => (el.closest('section').querySelector('.hRet').disabled = !el.checked)),
      );
  }
  function manual() {
    const list = w.ps
      .filter((p) => p.s === 'X' && team().hofBook?.players[p.id] && !members().some((m) => m.playerId === p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        pos: p.pos,
        war: team().hofBook.players[p.id].reduce((sum, row) => sum + (row.WAR || 0), 0),
      }))
      .sort(byWar);
    modal(
      '手動提名',
      '<div class="hForm"><label>隊史退役球員（本隊 WAR 由高到低）' +
        sel(
          [...list.map((p) => [p.id, num(p.war) + ' WAR · ' + p.name + ' · ' + p.pos]), ['new', '＋ 自創球員']],
          'hPlayer',
        ) +
        '</label><div id="hCustom"><label>姓名<input id="hName" maxlength="50"></label><label>守位' +
        sel(
          'SP RP P C 1B 2B 3B SS LF CF RF DH'.split(' ').map((x) => [x, x]),
          'hPos',
        ) +
        '</label><label>開始年份<input id="hStart" type="number" value="' +
        w.year +
        '"></label><label>結束年份<input id="hEnd" type="number" value="' +
        w.year +
        '"></label><label><input id="hOne" type="checkbox"> 終身效力本隊</label></div><div id="hBio"></div><label>背號 ' +
        numberInput(1) +
        '</label><label><input id="hRetire" type="checkbox"> 永久退休其背號</label>' +
        action('add', '送入名人堂', 'go') +
        '</div>',
    );
    $('hPlayer').onchange = () => {
      const p = O.by(w, $('hPlayer').value),
        m = p && TeamHall.profile(w, p);
      $('hCustom').hidden = !!m;
      $('hBio').textContent = m
        ? span(m) + '　' + num(m.teamStats.WAR) + ' WAR　' + num(m.teamHofScore) + ' 分'
        : '';
      document.querySelector('.hNum').value = m?.jerseyNumber ?? 1;
    };
    $('hPlayer').onchange();
  }
  function command(k) {
    const [op, index] = k.split('-');
    if (op === 'open') return plaque(+index);
    if (op === 'remove') return confirmRemoval(+index);
    if (op === 'pending') return pending();
    if (op === 'manual') return manual();
    if (Progress.pending) throw Error('上次進度仍在儲存，請稍候再確認。');
    let x;
    if (op === 'save') x = { op: 'hofEdit', index: +index, note: $('hNote').value, retire: $('hLater')?.checked };
    else if (op === 'confirmRemove') {
      if (!removal || members()[+index] !== removal) throw Error('請重新選擇要移除的成員');
      x = { op: 'hofRemove', index: +index, playerId: removal.playerId };
    } else if (op === 'decide') {
      const items = Array.from(document.querySelectorAll('.hCandidate'))
        .filter((el) => el.querySelector('.hIn').checked)
        .map((el) => ({
          id: +el.dataset.player,
          number: el.querySelector('.hNum').valueAsNumber,
          retire: el.querySelector('.hRet').checked,
        }));
      x = { op: 'hof', auto: true, items };
    } else if (op === 'add') {
      const v = $('hPlayer').value,
        custom =
          v === 'new'
            ? {
                name: $('hName').value,
                position: $('hPos').value,
                start: $('hStart').valueAsNumber,
                end: $('hEnd').valueAsNumber,
                one: $('hOne').checked,
              }
            : null;
      x = {
        op: 'hof',
        items: [
          { id: +v, custom, number: document.querySelector('.hNum').valueAsNumber, retire: $('hRetire').checked },
        ],
      };
    } else return;
    const next = O.commit(w, d, x);
    removal = null;
    undo = w;
    w = next;
    Progress.save();
    close();
    render();
    if (op === 'add') plaque(members().length - 1);
  }
  return { page, filter, summary, command };
})();
