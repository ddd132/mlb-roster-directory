'use strict';
const Progress = (() => {
  let active = null,
    pending = false,
    dirty = false,
    preview = null;
  const id = () => crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
  const state = (label, tone = '') => {
    $('progressLine').dataset.state = tone;
    $('progressText').textContent = label;
  };
  const stamp = (m) =>
    new Date(m.at).toLocaleString('zh-TW', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  const label = (m) => code(m.team) + '　' + m.date + '　' + m.record;
  function message(e) {
    if (e?.name === 'QuotaExceededError') return '裝置空間不足。';
    if (e?.name === 'SyntaxError') return '存檔內容不完整，請試用上一個進度。';
    if (e?.name === 'Error') return e.message;
    return '瀏覽器無法存取進度，請重試。';
  }
  async function load(m) {
    const value = O.migrate(await DynastyStore.load(m), true, d.model);
    if (!Object.hasOwn(d.teams, value.me) || value.me !== m.team)
      throw Error('存檔的球隊資料不符，請試用上一個進度。');
    return value;
  }
  async function resume() {
    let m;
    try {
      [m] = await DynastyStore.list();
      if (!m) {
        state('自動存檔已開啟，確認決定後儲存於此瀏覽器');
        return O.start(d);
      }
      $('progress').textContent = '正在讀取 ' + label(m) + '…';
      const value = await load(m);
      active = m;
      state('已接續 ' + label(m) + '　·　' + stamp(m), 'ok');
      return value;
    } catch (e) {
      // Leave the game uninitialized. Only an explicit new game, an import or a
      // confirmed local save may leave this recovery screen.
      $('progress').textContent = m ? '暫時無法讀取 ' + label(m) : '暫時無法開啟存檔清單';
      $('hint').textContent = message(e) + ' 原有存檔未變動。';
      $('recovery').hidden = false;
      $('retry').textContent = '重新嘗試';
      if (m?.previous) $('recoverList').textContent = '我的存檔與上一個進度';
      return null;
    }
  }
  function lock(value) {
    pending = value;
    $('saveNow').disabled = $('localList').disabled = $('restore').disabled = value;
  }
  async function save(fresh = false, manual = false) {
    if (location.search === '?layout-test=1') {
      state('版面測試不儲存進度');
      return;
    }
    if (pending || !w) return;
    if (fresh) active = null;
    const target = active,
      unchanged = target && manual && !dirty;
    dirty = true;
    lock(true);
    state('儲存中，完成前請勿離開…', 'busy');
    try {
      const r = w.season.byTeam[w.me];
      const data = {
        at: Date.now(),
        team: w.me,
        record: r.w + ' 勝 ' + r.l + ' 敗',
        date: w.phase === 'winter' ? w.year + ' 休季' : O.date(w.year, w.day),
        rev: id(),
      };
      active = await DynastyStore.write(w, target, unchanged, data);
      dirty = false;
      state(
        (manual ? '已儲存' : '已自動儲存') +
          '　' +
          code(active.team) +
          ' ' +
          active.date +
          '　·　' +
          stamp(active),
        'ok',
      );
    } catch (e) {
      state('尚未儲存。' + message(e) + ' 請先匯出存檔，勿直接離開。', 'bad');
    } finally {
      lock(false);
    }
  }
  function row(m, backup = false) {
    const here = active?.rev === m.rev;
    return (
      '<article class="saveEntry"><div><b>' +
      esc(label(m)) +
      '</b><small>' +
      (backup ? '上一次備份' : here ? '目前進度' : '已儲存') +
      '　' +
      stamp(m) +
      '</small></div>' +
      (here && !dirty
        ? '<strong>遊玩中</strong>'
        : btn('local-' + esc(m.rev), backup ? '還原為新檔' : '繼續遊戲', 'go')) +
      '</article>'
    );
  }
  const actions = () =>
    '<div class="actions">' + btn('saveList', '重新整理') + btn('importSave', '從檔案匯入') + '</div>';
  function loading(text) {
    preview = null;
    modal('我的存檔', '<p id="loadingSave" role="status">' + esc(text) + '</p>');
    const marker = $('loadingSave');
    return () => $('dlg').open && marker.isConnected;
  }
  async function menu() {
    if (pending || working) return;
    const current = loading('正在讀取存檔清單…');
    try {
      const entries = await DynastyStore.list();
      if (!current()) return;
      modal(
        '我的存檔',
        '<p>接續遊戲會保留原檔。還原上一個進度、接管新球團或匯入檔案才會另建存檔。</p>' +
          actions() +
          (entries
            .map(
              (m) =>
                row(m) +
                (m.previous
                  ? '<details><summary>上一個進度</summary>' + row(m.previous, true) + '</details>'
                  : ''),
            )
            .join('') || '<p>還沒有存檔。</p>') +
          '<p class="muted">只保存在這個裝置的同一瀏覽器。換裝置、使用私密瀏覽或清除網站資料前，請先匯出存檔。</p>',
      );
    } catch (e) {
      if (current()) modal('無法開啟存檔', '<p>' + esc(message(e)) + '</p>' + actions());
    }
  }
  async function choose(rev) {
    if (pending || working) return;
    const current = loading('正在讀取進度並檢查資料…');
    let entry;
    try {
      const entries = await DynastyStore.list();
      if (!current()) return;
      entry = entries.find((a) => a.rev === rev);
      const m = entry || entries.find((a) => a.previous?.rev === rev)?.previous;
      if (!m) throw Error('清單已有更新，請重新整理。');
      const value = await load(m);
      if (!current()) return;
      preview = { value, entry };
      modal(
        entry ? '接續進度' : '還原為新檔',
        '<p>' +
          esc(label(m)) +
          '</p>' +
          (dirty ? '<p class="warn">目前有未存進度，請先取消並匯出備份。</p>' : '') +
          btn('localConfirm', entry ? '確認接續' : '確認另存備份', 'go') +
          btn('cancel', '取消'),
      );
    } catch (e) {
      if (current())
        modal(
          '無法讀取進度',
          '<p>' +
            esc(message(e)) +
            '</p>' +
            btn('local-' + esc(rev), '重試', 'go') +
            btn('saveList', '返回我的存檔') +
            (entry?.previous ? '<h3>上一個進度</h3>' + row(entry.previous, true) : ''),
        );
    }
  }
  async function accept() {
    if (!preview || pending) return;
    const { value, entry } = preview;
    preview = null;
    if (entry) {
      lock(true);
      $('close').disabled = true;
      modal('接續進度', '<p>正在開啟 ' + esc(label(entry)) + '…</p>');
      try {
        active = await DynastyStore.select(entry);
      } catch (e) {
        modal('無法接續', '<p>' + esc(message(e)) + '</p>' + actions());
        return;
      } finally {
        lock(false);
        $('close').disabled = false;
      }
    } else active = null;
    dirty = false;
    w = value;
    candidate = imported = undo = null;
    resetStats();
    view = 'roster';
    close();
    if (entry) state('已接續 ' + label(entry) + '　·　' + stamp(entry), 'ok');
    else save(true);
    jump('A');
    render();
    showGame();
    window.scrollTo(0, 0);
  }
  $('dlg').addEventListener('close', () => {
    if (!$('dlg').open) preview = null;
  });
  $('dlg').addEventListener('cancel', (e) => {
    if ($('close').disabled) e.preventDefault();
  });
  $('saveNow').onclick = () => {
    if (!working) save(false, true);
  };
  $('localList').onclick = $('recoverList').onclick = $('restore').onclick = menu;
  $('recoverNew').onclick = startover;
  $('recoverImport').onclick = () => $('load').click();
  return {
    resume,
    save,
    menu,
    choose,
    accept,
    get pending() {
      return pending;
    },
    get dirty() {
      return dirty;
    },
  };
})();
