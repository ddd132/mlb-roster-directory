'use strict';
const Dugout = (() => {
  const name = (id) => esc(O.by(w, id)?.name || '—');
  const opt = (items, value) =>
    items
      .map(
        ([v, n]) => '<option value="' + esc(v) + '" ' + (v === value ? 'selected' : '') + '>' + esc(n) + '</option>',
      )
      .join('');
  const select = (id, items, v) => '<select id="' + id + '">' + opt(items, v) + '</select>';
  const head = (sub, h) => '<div class="brief flex"><div><small>' + sub + '</small><h2>' + h + '</h2></div></div>';
  const labels = { C: '捕手', '1B': '一壘', '2B': '二壘', '3B': '三壘', SS: '游擊', LF: '左外野', CF: '中外野', RF: '右外野', DH: '指定打擊' };
  let currentTab = false;
  function currentBoard(world, fixture) {
    const {base, auto, slots, positions} = Season.fieldState(world);
    let preview, warning = '';
    try { preview = Season.previewField(world,d,Dynasty,fixture); }
    catch (e) { warning = '暫無完整預測，推進時將嘗試自動補人。' + e.message; }
    const actual = preview?.byPosition || Object.fromEntries(Object.entries(positions).map(([id,k])=>[k,+id]));
    const title = fixture ? O.date(world.year,fixture.day).slice(5) + '　對 ' + code(fixture.pair.find(t=>t!==world.me)) : '例行賽已結束';
    const rows = Object.keys(labels).map(k => {
      const id = actual[k], orig = base[k], owner = orig && O.by(world,orig);
      const out = owner && !Season.readyBat(world,owner);
      const reason = slots[k]?.id === id && id ? '手動' :
        !auto && id === orig && orig ? '基本先發' :
        auto || slots[k] || !orig ? '教練安排' :
        out ? (owner.s === 'R' ? '下放補位' : '傷停補位') :
        preview?.rest === orig || k === 'C' ? '輪休補位' : '調整守位';
      const link = slots[k]?.untilId;
      return '<div class="match37"><b>' + k + '</b><span>' + (orig ? name(orig) : '未指定') +
        '</span><strong>' + (id ? name(id) : '待安排') + '</strong><small class="' +
        (id !== orig && orig ? 'warn' : '') + '">' + reason +
        (link ? ' · ' + name(link) + ' 歸隊後解除' : '') + '</small></div>';
    }).join('');
    return '<div class="flex"><h3>預計先發</h3><span class="head">' + esc(title) + '</span></div>' +
      '<div class="match37 headings37"><b>守位</b><span>基本先發</span><span>本場先發</span><span>安排</span></div>' + rows +
      '<p class="footnote">' + (warning ? esc(warning) : '依目前名單預估。登錄、體力或對方先發變動時會重排。') + '</p>';
  }
  function picks() {
    return Object.fromEntries([...document.querySelectorAll('[data-current]')].filter(el=>el.value!=='')
      .map(el=>[el.dataset.current,Number(el.value)]));
  }
  function currentEditor() {
    const {auto, slots} = Season.fieldState(w);
    const ready = my().filter(q=>Season.readyBat(w,q)).sort((a,b)=>b.grade-a.grade);
    const fields = Object.entries(labels).map(([k,label])=>{
      const options = [['',auto ? '教練安排' : '依基本陣容']];
      if (!auto) options.push([0,'此守位交給教練']);
      const saved = slots[k]?.id && O.by(w,slots[k].id);
      if (saved && !Season.readyBat(w,saved)) options.push([saved.id,saved.name+' · 暫停指定']);
      for (const q of ready) if (Season.positionsFor(q).includes(k))
        options.push([q.id,q.name + (k!=='DH'&&!Season.originals(q).includes(k)?' · 轉守':'')]);
      return '<label><b>' + k + '　' + label + '</b><select data-current="' + k + '" aria-label="本場' + label +
        '">' + opt(options,slots[k]?.id ?? '') + '</select></label>';
    }).join('');
    return '<section class="panel field36"><div class="actions actions37">' +
      btn('gm-fieldRestore','恢復基本先發陣容') + btn('gm-fieldCoach','交給教練') + '</div>' +
      '<p class="desc5">' + (auto ? '教練全權安排中。按「恢復基本先發陣容」即可重新套用基本先發。' :
      '自動補位已開啟。受傷或輪休時由教練調整，歸隊後自動復原。') + '</p>' +
      '<div id="matchups37">' + currentBoard(w,next6(w.season,w.me)[0]) + '</div></section>' +
      '<section class="panel field36"><h3>手動調整（選填）</h3>' +
      '<p class="desc5">只改需要的守位。傷兵代班會在原先發歸隊時解除，其他指定保留到你調整、恢復基本陣容或例行賽結束。</p>' +
      '<div class="arsave"><span role="status" id="fieldStatus"></span>' + btn('gm-currentSave','儲存當前陣容','go') +
      '</div><div id="fieldBoard">' + fields + '</div></section>';
  }
  document.addEventListener('change', e=>{
    const el=e.target;
    if (!el.dataset.current) return;
    for (const other of document.querySelectorAll('[data-current]'))
      if (other!==el && +el.value && other.value===el.value) other.value='';
    const copy={...w,teams:{...w.teams,[w.me]:{...w.teams[w.me]}}};
    try {
      Season.saveCurrent(copy,{picks:picks()});
      $('matchups37').innerHTML=currentBoard(copy,next6(w.season,w.me)[0]);
      $('fieldStatus').textContent='尚未儲存';
    } catch (err) {
      $('fieldStatus').textContent=err.message;
    }
  });
  function field() {
    if (w.phase === 'postseason')
      return head('POSTSEASON', '先發野手') + '<section class="panel">季後賽使用獨立的系列賽名單與守位。 ' +
        btn('z-nav-october', '前往季後賽', 'go') + '</section>';
    if (w.phase !== 'season') currentTab=false;
    const top = '<div class="tabs37">' +
      btn('gm-fieldBase','基本先發陣容',currentTab?'':'active') +
      (w.phase==='season'?btn('gm-fieldNow','當前出賽陣容',currentTab?'active':''):'') + '</div>';
    if (currentTab) return top + currentEditor();
    const plan = w.teams[w.me].fieldPlan || {};
    const ready = Season.baseBats(w).sort((a, b) => b.grade - a.grade);
    const resting = my().filter(q => plan[q.id] && ['I','R','A'].includes(q.s) && !Season.readyBat(w,q));
    let count = 0;
    const rows = Object.entries(labels).map(([k, title]) => {
      const choices = ready.filter(q => Season.positionsFor(q).includes(k));
      const selected = choices.find(q => plan[q.id] === k);
      if (selected) count++;
      const options = choices.map(q => {
        const shift = k !== 'DH' && !Season.originals(q).includes(k);
        return [q.id, q.name + (shift ? ' · 轉守' : '') + (Season.readyBat(w,q)?'':q.s==='R'?' · 下放':' · 傷停')];
      });
      return '<label class="' + (selected ? 'picked36' : '') + '"><b>' + k + '　' + title +
        '</b><select data-field="' + k + '" aria-label="先發' + title + '">' +
        opt([['', choices.length ? '教練安排' : '無合適人選'], ...options], selected?.id || '') +
        '</select></label>';
    }).join('');
    const list = ready.filter(q=>Season.readyBat(w,q)).map(q => '<div class="line"><span>' + esc(q.name) + '　<small>' +
      (Season.originals(q).join(' / ') || '—') + ' · ' + q.grade + '</small></span><b data-start="' + q.id + '">' +
      (plan[q.id] || '自動') + '</b></div>').join('');
    return top +
      '<section class="panel field36"><div class="arsave"><b id="fieldCount">已指定 ' + count + ' / 9</b>' +
      btn('gm-fieldReset', '清除指定') + btn('gm-fieldSave', '儲存基本先發', 'go') + '</div>' +
      '<p>設定全員健康時的先發。未指定的守位由教練安排，傷停和輪休會自動補位，不用手動調整。</p>' +
      '<div id="fieldStatus" role="status"></div><div id="fieldBoard">' + rows + '</div>' +
      '<small>轉守會扣守備能力。歸隊後恢復基本先發。臨時換人請到「當前出賽陣容」。季後賽另排。</small>' +
      (resting.length ? '<p class="warn">暫停指定　' + resting.map(q => esc(q.name) + ' (' + esc(plan[q.id]) + ')').join('、') + '</p>' : '') +
      '<h3>一軍可出賽野手　' + ready.filter(q=>Season.readyBat(w,q)).length + ' 人</h3>' + list +
      '<details><summary>常守位置如何認定？</summary><p>採用截至 2025 年的 MLB 例行賽紀錄，單季至少 20 場或生涯至少 50 場。無達標資料時沿用遊戲登錄守位。只有常守捕手能蹲捕，轉守一壘不會再取得外野資格。</p>' +
      '<small>Lahman Baseball Database © SABR · CC BY-SA 3.0 ／ Chadwick Bureau Register · ODC-By</small></details></section>';
  }
  function fieldChoices() {
    return [...document.querySelectorAll('[data-field]')];
  }
  document.addEventListener('change', e => {
    const el = e.target;
    if (!el.dataset.field) return;
    const fields = fieldChoices();
    const former = el.value && fields.find(f => f !== el && f.value === el.value);
    if (former) former.value = '';
    for (const f of fields) f.parentElement.classList.toggle('picked36', !!f.value);
    for (const row of document.querySelectorAll('[data-start]'))
      row.textContent = fields.find(f => f.value === row.dataset.start)?.dataset.field || '自動';
    $('fieldCount').textContent = '已指定 ' + fields.filter(f => f.value).length + ' / 9';
    $('fieldStatus').textContent = (former ? labels[former.dataset.field] + '已改回教練安排。' : '') + '尚未儲存';
  });
  let draft;
  function rotation() {
    draft = Season.planFor(w);
    const pool = Season.rotationPool(draft);
    const pen = draft.list
      .filter((q) => q.s === 'A' && !pool.slice(0, 5).includes(q) && !['CL', 'SU'].includes(draft.role[q.id]))
      .sort((a, b) => Number(pool.includes(a)) - Number(pool.includes(b)) || b.grade - a.grade);
    if (!w.teams[w.me].arms)
      for (const key of ['CL', 'SU']) {
        const q = pen.shift();
        if (q) draft.role[q.id] = key;
      }
    return paint();
  }
  function paint() {
    const { list, role } = draft;
    const depth = Season.rotationPool(draft),
      starters = depth.slice(0, 5);
    const primary = (q) => ['CL', 'SU'].includes(role[q.id]);
    const label = (q) =>
      q.s === 'I' || w.season.usage[q.id]?.until > w.day ? '傷停' : q.s === 'A' ? '一軍' : '40 人';
    const rows = list.filter((q) => !primary(q) && !depth.includes(q));
    const choices = Object.entries(Season.roles)
      .map(([key, title]) => {
        const selected = list.find((q) => role[q.id] === key);
        const options = list
          .filter((q) => !starters.includes(q) && (!primary(q) || q === selected))
          .map((q) => [q.id, q.name + ' · ' + label(q)]);
        return (
          '<label>' +
          title +
          '　' +
          key +
          select('primary' + key, [[0, '自動安排'], ...options], selected?.id || 0) +
          '</label>'
        );
      })
      .join('');
    const rank = (q, i) => {
      const numbers = Array.from({ length: depth.length + (i < 0 ? 1 : 0) }, (_, n) => [
        n + 1,
        (n < 5 ? '先發 ' : '備位 ') + (n + 1),
      ]);
      return (
        '<div class="arow" id="a' +
        q.id +
        '"><div><b>' +
        esc(q.name) +
        '</b><small>' +
        label(q) +
        ' · ' +
        (Season.starter(q) ? 'SP' : 'RP') +
        ' · ' +
        q.grade +
        '</small></div><select aria-label="' +
        esc(q.name) +
        ' 先發順位" data-rank="' +
        q.id +
        '">' +
        opt([[0, '自動後援'], ...numbers], i + 1) +
        '</select></div>'
      );
    };
    const slots = Season.slots(w, draft);
    const soon = next6(w.season, w.me)[0],
      r = w.season.byTeam[w.me];
    const next = soon
      ? '<p>下場先發　' + O.date(w.year, soon.day).slice(5) + '　' + name(slots[(r.w + r.l) % 5]) + '</p>'
      : '';
    return (
      head('PITCHING STAFF　/　' + code(w.me), '投手調度') +
      '<div class="panel"><div class="arsave"><b>一軍與 40 人名單 · ' +
      list.length +
      ' 人</b>' +
      btn('gm-reset', '交給教練') +
      btn('gm-save', '儲存調度', 'go') +
      '</div>' +
      '<div class="primary34">' +
      choices +
      '</div><p>兩位正選各一人。缺陣時，由其餘可用的後援投手遞補。</p>' +
      '<div class="flex"><h3>先發輪值</h3>' +
      select(
        'returnMode',
        [
          ['auto', '傷癒恢復順位'],
          ['hold', '傷癒後手動登錄'],
        ],
        draft.mode,
      ) +
      '</div>' +
      next +
      starters.map(rank).join('') +
      (depth.length > 5
        ? '<h3>先發備位</h3>' +
          depth
            .slice(5)
            .map((q, i) => rank(q, i + 5))
            .join('')
        : '') +
      '<h3>自動後援</h3><p>前五順位負責先發。第六順位起依序補缺，未排先發時可支援牛棚。40 人名單球員須登錄一軍才能出賽。</p>' +
      rows.map((q) => rank(q, -1)).join('') +
      '</div>'
    );
  }
  function collect() {
    draft.mode = $('returnMode').value;
  }
  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el.dataset.rank && !['primaryCL', 'primarySU'].includes(el.id)) return;
    collect();
    const id = +el.dataset.rank;
    if (id) {
      const depth = Season.rotationPool(draft).filter((q) => q.id !== id);
      const q = draft.list.find((q) => q.id === id),
        target = +el.value;
      draft.role[id] = target ? 'SW' : 'RP';
      if (target) depth.splice(target - 1, 0, q);
      draft.list = depth.concat(draft.list.filter((q) => !depth.includes(q)));
      draft.order = draft.list.map((q) => q.id);
    } else {
      const key = el.id.slice(-2);
      for (const q of draft.list) if (draft.role[q.id] === key) draft.role[q.id] = 'RP';
      if (+el.value) draft.role[+el.value] = key;
    }
    $('orgview').innerHTML = paint();
    if (id) $('a' + id)?.scrollIntoView({ block: 'nearest' });
  });
  function expansion() {
    const a = w.expansion,
      r = a?.round || 0;
    if (!Season.expansionDue(w))
      return a
        ? head('EXPANSION　/　' + a.year, '擴編選秀紀錄') +
            a.picks.map((q) => line('R' + q.round + '　' + q.name, code(q.from) + ' → ' + code(q.to))).join('')
        : '<section class="panel">1997 休季開放三輪擴編選秀。</section>';
    const pool = Season.expansionPool(w, w.me).filter(
      (q) => !a?.protected[w.me]?.includes(q.id) && !a?.picks.some((p) => p.id === q.id),
    );
    const n = r ? 3 : 15;
    return (
      head('EXPANSION DRAFT　/　' + w.year, '第 ' + (r + 1) + ' 輪 · 保護 ' + n + ' 人') +
      '<section class="panel"><p>兩隊各選 35 人。已自動勾選建議名單，可調整後送出。直接進入新球季將自動完成剩餘輪次。</p>' +
      (a?.picks || [])
        .filter((p) => p.from === w.me)
        .map((p) => line(p.name, '已由 ' + p.to + ' 選走'))
        .join('') +
      '<div class="arsave">' +
      btn('gm-expand', '確認保護名單', 'go') +
      btn('gm-auto', '委託本輪') +
      '</div>' +
      pool
        .map(
          (q, i) =>
            '<label class="pick33"><input type="checkbox" name="protect33" value="' +
            q.id +
            '" ' +
            (i < n ? 'checked' : '') +
            ' ' +
            (q.sv >= 1720 && q.tenure >= 5 ? 'disabled' : '') +
            '>' +
            esc(q.name) + Retention.badge(q) +
            ' · ' +
            q.pos +
            '　' +
            q.grade +
            '　' +
            short(q.pay) +
            '</label>',
        )
        .join('') +
      '</section>'
    );
  }
  function roster() {
    const p = w.season.post,
      game = Season.nextGames(p).find((x) => x.pair.includes(w.me)),
      r = p.rounds.at(-1);
    const a = Season.eligible(w, w.me, game.day),
      selected = r.rosters?.[w.me] || Season.autoRoster(w, w.me, game.day);
    const st = w.teams[w.me].strategyPO || {},
      cap = Season.quota(w.year);
    modal(
      '系列賽名單與調度',
      '<p>上限 ' +
        cap +
        ' 人' +
        (w.year >= 2022 ? '，投手至多 13 人' : '') +
        '。開打後只可替換傷員，撤下者下一輪仍不得登錄。設定守位與棒次可指定先發。受傷時由教練補缺。</p><div class="actions">' +
        select(
          'size33',
          [
            [4, '四人輪值'],
            [3, '三人輪值'],
          ],
          st.size,
        ) +
        select(
          'style33',
          [
            ['leverage', '高張力優先'],
            ['rest', '輪休保護'],
            ['bullpen', '牛棚車輪戰'],
          ],
          st.style,
        ) +
        '</div><label>先發用球限制<input type="number" id="cap33" min="40" max="120" value="' +
        (st.pitches || 105) +
        '"></label>' +
        '<div class="arsave"><b id="count33"></b>' +
        btn('gm-confirm', '提交本輪名單', 'go') +
        '</div>' +
        a
          .sort((x, y) => x.r.localeCompare(y.r) || y.grade - x.grade)
          .map(
            (q) =>
              '<div class="flex"><label class="pick33"><input type="checkbox" name="active33" value="' +
              q.id +
              '" ' +
              (selected.includes(q.id) ? 'checked' : '') +
              '>' +
              esc(q.name) +
              ' · ' +
              q.pos +
              ' ' +
              q.grade +
              '</label>' +
              (q.r === 'B' || q.pos === 'SP/DH'
                ? select(
                    'pos' + q.id,
                    [['', '自動'], ...Season.positionsFor(q).map((k) => [k, k])],
                    st.positions?.[q.id],
                  ) +
                  '<input style="width:64px" type="number" min="1" max="9" placeholder="棒次" data-bat="' +
                  q.id +
                  '" value="' +
                  ((st.order?.indexOf(q.id) ?? -1) + 1 || '') +
                  '">'
                : '') +
              '</div>',
          )
          .join(''),
    );
    const count = () => {
      const ids = checks('active33');
      $('count33').textContent =
        ids.length + ' / ' + cap + '　投手 ' + ids.filter((i) => O.by(w, i).r === 'P').length;
    };
    document.querySelectorAll('input[name=active33]').forEach((el) => (el.onchange = count));
    count();
  }
  const checks = (k) => Array.from(document.querySelectorAll('input[name=' + k + ']:checked'), (q) => +q.value);
  function live(p) {
    const l = p.live,
      s = l.state,
      g = Season.nextGames(p).find((g) => g.pair.includes(w.me));
    const bench = l.bench.map((id) => O.by(w, id)).filter(Boolean);
    const opts = l.off
      ? [
          ['auto', '教練判斷'],
          ['hit', '代打'],
          ['run', '代跑'],
          ['bunt', '犧牲觸擊'],
          ['steal', '嘗試盜壘'],
        ]
      : [
          ['auto', '教練判斷'],
          ['hold', '續投'],
          ['pitch', '換投'],
          ['def', '守備替換'],
          ['ibb', '故意四壞'],
        ];
    return (
      head(
        s.inning +
          ' 局' +
          (s.side ? '下' : '上') +
          '　·　' +
          s.outs +
          ' 出局　·　' +
          (l.off ? '我方進攻' : '我方防守'),
        g.pair.map((t, i) => code(t) + '　' + s.score[i]).join('　/　'),
      ) +
      '<section class="panel">' +
      line('投手　' + name(l.arm.id), l.arm.pitches + ' 球') +
      line('打擊', name(l.slot.id)) +
      s.bases.map((q, i) => line(i + 1 + ' 壘', name(q?.id))).join('') +
      '<div class="two"><label>本打席戰術' +
      select('call33', opts) +
      '</label><label>替補上場' +
      select('bench33', [[0, '選擇替補'], ...bench.map((q) => [q.id, q.name + ' · ' + q.pos])]) +
      '</label><label>換下球員' +
      select('out33', [
        [0, '代跑或守備替換'],
        ...l.lineup.map((q) => [q.id, O.by(w, q.id).name + ' · ' + q.position]),
      ]) +
      '</label></div><div class="actions">' +
      btn('gm-pa', '下一打席', 'go') +
      btn('gm-half', '完成半局') +
      btn('gm-key', '下一關鍵局面') +
      btn('gm-finish', '交給教練打完') +
      '</div><p>關鍵局面包含七局後一分差內、滿壘、延長賽及投手滿 90 球。' +
      (!l.off && !l.canChange ? '目前尚未符合換投條件。' : '') +
      '</p>' +
      l.events
        .slice()
        .reverse()
        .map(([id, o]) => line(name(id), o))
        .join('') +
      '</section>'
    );
  }
  function command(k) {
    if (Progress.pending) throw Error('進度儲存中，請稍候');
    const [, op, id] = k.split('-');
    if (op === 'fieldBase' || op === 'fieldNow') {
      if ($('fieldStatus')?.textContent && !confirm('切換後會捨棄尚未儲存的調整，確定切換？')) return;
      currentTab=op==='fieldNow';
      $('orgview').innerHTML=field();
      return;
    }
    if (op === 'fieldCoach') return move({op:'fieldCurrent',mode:'coach'});
    if (op === 'fieldRestore') return move({op:'fieldCurrent',mode:'restore'});
    if (op === 'currentSave') return move({op:'fieldCurrent',mode:'manual',picks:picks()});
    if (op === 'fieldReset') return move({ op: 'fieldPlan', positions: null });
    if (op === 'fieldSave') {
      const positions = Object.fromEntries(fieldChoices().filter(el => el.value).map(el => [el.value, el.dataset.field]));
      return move({ op: 'fieldPlan', positions });
    }
    if (op === 'save' || op === 'reset') {
      collect();
      return move({
        op: 'arms',
        plan: op === 'reset' ? null : { order: draft.order, role: draft.role, mode: draft.mode },
      });
    }
    if (op === 'expand' || op === 'auto')
      return move({ op: 'expand', ids: op === 'expand' ? checks('protect33') : null });
    if (op === 'roster') return roster();
    if (op === 'confirm')
      return move({
        op: 'rosterPO',
        ids: checks('active33'),
        size: +$('size33').value,
        pitches: +$('cap33').value,
        style: $('style33').value,
        positions: Object.fromEntries(
          checks('active33')
            .filter((id) => $('pos' + id)?.value)
            .map((id) => [id, $('pos' + id).value]),
        ),
        order: [...document.querySelectorAll('[data-bat]')]
          .filter((e) => +e.value)
          .sort((a, b) => a.value - b.value)
          .map((e) => +e.dataset.bat),
      });
    const call = $('call33')?.value || 'auto';
    return move({
      op: 'playoffs',
      scope: 'day',
      starter: +$('poStarter')?.value || null,
      manual: {
        mode: op,
        decision: {
          op: call,
          id: ['pitch', 'hit', 'run', 'def'].includes(call) ? +$('bench33').value : 0,
          out: +$('out33')?.value || 0,
        },
      },
    });
  }
  function race(s) {
    const b = Season.bracket(s),
      lg = Season.league(w.me, s),
      teams = b.ranked.filter((t) => Season.league(t, s) === lg);
    const field = b.field[lg],
      cut = s.byTeam[field.at(-1)],
      n = Season.games(w.year);
    const division = teams.filter((t) => b.division[t] === b.division[w.me]),
      leader = s.byTeam[division[0]],
      rival = s.byTeam[division[1]];
    const magic = Math.max(0, n + 1 - leader.w - rival.l);
    return (
      '<h3>分區封王與外卡競爭</h3>' +
      line(b.division[w.me] + ' · ' + code(division[0]), magic ? '魔術數字 ' + magic : '確定封王') +
      table6(
        ['球隊', '戰績', '剩餘', '外卡勝差'],
        teams
          .filter((t) => !field.slice(0, field.length === 8 ? 6 : 3).includes(t))
          .map((t) => {
            const a = s.byTeam[t],
              gb = (cut.w - a.w + a.l - cut.l) / 2;
            return (
              '<tr>' + cells6([code(t), a.w + '–' + a.l, n - a.w - a.l, gb < 0 ? '+' + -gb : gb || '—']) + '</tr>'
            );
          })
          .join(''),
      )
    );
  }
  function scout(s) {
    const p = s.post,
      g = Season.nextGames(p).find((x) => x.pair.includes(w.me));
    if (!g) return '';
    const t = g.pair.find((t) => t !== w.me),
      a = s.byTeam[t],
      stats = Object.entries(a.stats);
    const top = stats
      .filter(([, v]) => v.bat.PA > 0)
      .sort(([, x], [, y]) => y.bat.HR - x.bat.HR)
      .slice(0, 5);
    const sp = Season.eligible(w, t, g.day)
      .filter((q) => q.r === 'P' && Season.starter(q))
      .sort((a, b) => b.grade - a.grade)
      .slice(0, 4);
    const vs = s.results.filter((r) => r.pair.includes(t) && r.pair.includes(w.me)),
      wins = vs.filter((r) => r.score[r.pair.indexOf(w.me)] > r.score[r.pair.indexOf(t)]).length;
    return (
      '<details class="panel"><summary>對手球探報告　' +
      esc(teamName(t)) +
      '</summary>' +
      line('例行賽', record6(a)) +
      line('對戰戰績', vs.length ? wins + '–' + (vs.length - wins) : '未交手') +
      line('得分 / 失分', a.r + ' / ' + a.ra) +
      line('團隊 ERA', metric6('ERA', Season.teamERA(a))) +
      '<h3>可能先發</h3>' +
      sp
        .map((q) =>
          line(
            q.name,
            '評分 ' +
              q.grade +
              '　' +
              (p.usage[q.id]?.lastStart != null ? g.day - p.usage[q.id].lastStart - 1 + ' 天休息' : '待命'),
          ),
        )
        .join('') +
      '<h3>長打威脅</h3>' +
      top
        .map(([id, v]) =>
          line(s.names[id], v.bat.HR + ' HR　' + metric6('OPS', Season.rates(v.bat, 'bat').OPS) + ' OPS'),
        )
        .join('') +
      '</details>'
    );
  }
  function recap(s) {
    const p = s.post;
    return (
      '<details class="panel"><summary>逐輪名單與晉級紀錄</summary>' +
      (s.tieGames || [])
        .map((i) => line('例行賽加賽 ' + s.results[i].pair.map(code).join(' @ '), s.results[i].score.join('–')))
        .join('') +
      (p.allStar ? line('明星賽主場權模擬', p.allStar) : '') +
      p.rounds
        .map(
          (r) =>
            '<h3>' +
            Season.roundNames[r.key] +
            '</h3>' +
            Object.entries(r.rosters || {})
              .map(
                ([t, ids]) =>
                  '<details><summary>' +
                  code(t) +
                  '　' +
                  ids.length +
                  ' 人</summary><p>' +
                  ids.map((id) => esc(p.names[id] || s.names[id] || O.by(w, id)?.name || id)).join('、') +
                  '</p></details>',
              )
              .join('') +
            (r.replacements || []).map((q) => line(code(q.t) + ' 傷替', name(q.id) + ' → ' + name(q.to))).join(''),
        )
        .join('') +
      '</details>'
    );
  }
  const cache = new WeakMap();
  // Retain only October statistics for the current career. A season archive
  // also contains thousands of regular-season games, and pre-v33 saves lack brackets.
  let summaries = new Map();
  function history() {
    if (cache.has(w)) return cache.get(w);
    const byId = {},
      clubs = {},
      totals = {};
    function add(s) {
      const p = s.post;
      if (!p) return;
      for (const t of [...p.field.AL, ...p.field.NL]) {
        const a = p.byTeam[t],
          b = (clubs[t] ??= { seasons: 0, w: 0, l: 0, ws: 0, cs: 0, g7: 0, win7: 0 });
        b.seasons++;
        b.w += a.w;
        b.l += a.l;
        b.ws += +(p.winner === t);
        b.cs += +p.rounds.some((r) => r.key === 'WS' && r.series[0].clubs.includes(t));
        for (const r of p.rounds)
          for (const x of r.series)
            if (x.clubs.includes(t) && x.games.length === 7) {
              b.g7++;
              b.win7 += +(x.winner === t);
            }
        for (const [id, stat] of Object.entries(a.stats)) {
          (byId[id] ??= []).push([s.year, t, stat, p.winner === t]);
          const row = (totals[id] ??= { name: p.names[id], HR: 0, RBI: 0, W: 0, SV: 0, SO: 0 });
          for (const k of ['HR', 'RBI']) row[k] += stat.bat[k] || 0;
          for (const k of ['W', 'SV', 'SO']) row[k] += stat.pitch[k] || 0;
        }
      }
    }
    const next = new Map();
    for (const [year, raw] of Object.entries(w.archive)) {
      let item = summaries.get(year);
      if (!item || item.raw !== raw) {
        const p =
          typeof raw !== 'string'
            ? raw?.post
            : raw.includes('"post":')
              ? (O.archiveYear ? O.archiveYear(w, year) : JSON.parse(raw))?.post
              : null;
        item = {
          raw,
          year: Number(year),
          post: p && {
            field: p.field,
            byTeam: p.byTeam,
            winner: p.winner,
            names: p.names,
            rounds: p.rounds,
          },
        };
      }
      next.set(year, item);
      add(item);
    }
    summaries = next;
    add(w.season);
    const result = { byId, clubs, totals };
    cache.set(w, result);
    return result;
  }
  function museum() {
    const { clubs, totals } = history(),
      b = clubs[w.me],
      all = Object.values(totals);
    if (!all.length) return '<p>完整季後賽紀錄將在第一場結束後建立。</p>';
    return (
      '<section class="panel"><h3>球團季後賽履歷</h3>' +
      (b
        ? line('晉級 / 戰績', b.seasons + ' 次　' + b.w + '–' + b.l) +
          line('聯盟冠軍 / 世界冠軍', b.cs + ' / ' + b.ws) +
          line('第七戰', b.win7 + '–' + (b.g7 - b.win7))
        : '本隊尚無紀錄') +
      '<h3>全聯盟生涯紀錄</h3>' +
      ['HR', 'RBI', 'W', 'SO', 'SV']
        .map((k) => {
          const q = all.reduce((a, b) => (a[k] >= b[k] ? a : b));
          return line(k, q.name + '　' + q[k]);
        })
        .join('') +
      '</section>'
    );
  }
  function career(p) {
    const rows = history().byId[p.id];
    if (!rows) return '';
    let body = '';
    for (const role of ['bat', 'pitch']) {
      const totals = {};
      let items = '';
      const display = (a) => {
        const r = Season.rates(a, role);
        return role === 'bat'
          ? r.PA + ' PA　' + r.HR + ' HR　' + metric6('OPS', r.OPS) + ' OPS'
          : r.IP + ' IP　' + r.SO + ' K　' + metric6('ERA', r.ERA) + ' ERA';
      };
      for (const [y, t, stat, win] of rows) {
        const a = stat[role];
        if (!a.G) continue;
        for (const [k, n] of Object.entries(a)) totals[k] = (totals[k] || 0) + n;
        items += line(y + ' ' + franchiseCode(t, y) + (win ? ' 🏆' : ''), display(a));
      }
      if (items) body += items + line('生涯', display(totals));
    }
    return '<details class="panel"><summary>季後賽生涯</summary>' + body + '</details>';
  }
  return { field, rotation, command, expansion, live, scout, recap, race, career, museum };
})();
