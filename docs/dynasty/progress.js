'use strict';
const Progress = (() => {
  let active = null,
    pending = false,
    dirty = false,
    listed = [],
    removal = null,
    preview = null;
  const id = () => crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);
  const state = (label, tone = '') => {
    $('progressLine').dataset.state = tone;
    $('progressText').textContent = label;
  };
  const stamp = (m) =>
    new Date(m.at).toLocaleString('zh-TW', {
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  const label = (m) => (m.name ? m.name + ' · ' : '') + code(m.team) + '　' + m.date + '　' + m.record;
  function message(e) {
    if (e?.name === 'QuotaExceededError') return '裝置空間不足。';
    if (e?.name === 'SyntaxError') return '存檔內容不完整，請試用上一個進度。';
    if (e?.name === 'Error') return e.message;
    return '瀏覽器無法存取進度，請重試。';
  }
  async function load(m) {
    const value = O.migrate(await DynastyStore.load(m), true, d.model);
    if (!Object.hasOwn(value.teams, value.me) || value.me !== m.team)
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
    $('save').disabled = $('load').disabled = $('new').disabled = $('saveNow').disabled = $('localList').disabled = $('restore').disabled = value;
  }
  async function transfer(label, action) {
    if (pending || working) return;
    lock(true);
    $('close').disabled = true;
    try {
      modal(label, '<p role="status">請稍候，完成前請勿關閉頁面。</p>');
      await action();
    } catch (e) {
      modal('存檔操作失敗', '<p>' + esc(message(e)) + ' 原有存檔未變動。</p>');
    } finally {
      $('close').disabled = false;
      lock(false);
    }
  }
  function metadata(world, name = '') {
    const r = world.season.byTeam[world.me];
    return {
      name,
      at: Date.now(),
      team: world.me,
      record: r.w + ' 勝 ' + r.l + ' 敗',
      date: world.phase === 'winter' ? world.year + ' 休季' : world.phase === 'postseason' ? world.year + ' 季後賽 · ' + world.season.post.results.length + ' 場' : O.date(world.year, world.day),
      rev: id(),
    };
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
      const data = metadata(w, target?.name);
      active = await DynastyStore.write(w, target, unchanged, data);
      dirty = false;
      state(
        (manual ? '已儲存' : '已自動儲存') +
          '　' +
          (active.name ? active.name + ' · ' : '') + code(active.team) +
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
      '</small></div><div class="saveButtons">' +
      (here && !dirty
        ? '<strong>遊玩中</strong>'
        : btn('local-' + esc(m.rev), backup ? '還原為新檔' : '繼續遊戲', 'go')) +
      (backup ? '' : btn('deleteSave-' + esc(m.rev), '刪除', 'deleteSave')) +
      '</div></article>'
    );
  }
  const actions = () =>
    '<div class="actions saveTools">' + btn('newSave', '建立新存檔', 'go') +
    btn('importSave', '從檔案匯入') + btn('saveList', '重新整理') + '</div>';
  function loading(text) {
    preview = null;
    modal('我的存檔', '<p id="loadingSave" role="status">' + esc(text) + '</p>');
    const marker = $('loadingSave');
    return () => $('dlg').open && marker.isConnected;
  }
  function newGame(fromList = false) {
    if (pending || working) return;
    const cancel = btn(fromList ? 'saveList' : 'cancel', '取消');
    if (dirty) {
      modal('尚有未儲存的進度', '<p>請先關閉視窗並按「立即儲存」。若無法儲存，請先匯出備份再重新載入。</p>' + cancel);
      return;
    }
    modal(
      '建立新存檔',
      '<p>從 1995 年 4 月 25 日開局。原有存檔會保留在「我的存檔」。</p>' +
        '<label class="saveField">選擇球隊' + sel(Object.entries(d.teams), 'team') + '</label>' +
        '<label class="saveField">存檔名稱（選填）' +
        '<input id="saveName" maxlength="30" placeholder="例如：運動家重建計畫" autocomplete="off"></label>' +
        '<div class="actions">' + btn('restart', '建立並開始遊戲', 'go') + cancel + '</div>',
    );
    $('team').value = w?.me || 'LAN';
  }

  async function create() {
    if (pending || working || dirty || !$('team')) return;
    if (location.search === '?layout-test=1') return problem(Error('版面測試不儲存進度'));
    const team = $('team').value, name = $('saveName').value.trim();
    lock(true);
    $('close').disabled = true;
    $('body').inert = true;
    $('error').textContent = '正在建立新存檔…';
    let value, entry;
    try {
      value = O.start(d, team);
      entry = await DynastyStore.write(value, null, false, metadata(value, name));
    } catch (e) {
      $('error').textContent = '未建立存檔。' + message(e) + ' 原有進度未變動。';
      return;
    } finally {
      $('body').inert = false;
      $('close').disabled = false;
      lock(false);
    }
    active = entry;
    state('已建立 ' + label(active) + '　·　' + stamp(active), 'ok');
    play(value);
  }

  function confirmDelete(rev) {
    if (pending || working) return;
    const target = listed.find((m) => m.rev === rev);
    if (!target) return menu();
    const here = active?.rev === rev;
    if (here && dirty) {
      modal('目前進度尚未儲存', '<p>請先儲存或匯出備份，再管理這筆存檔。</p>' + btn('saveList', '返回我的存檔'));
      return;
    }
    removal = target;
    modal(
      '刪除存檔？',
      '<div class="summary"><b>' + esc(label(target)) + '</b><br>儲存時間　' + stamp(target) + '</div>' +
        (here ? '<p>你正在使用這筆存檔。刪除後會結束本局並返回存檔清單。</p>' : '') +
        '<p class="warn">將永久刪除此存檔' + (target.previous ? '與它的上一個進度' : '') +
        '，無法復原。其他存檔和已匯出的檔案會保留。</p>' +
        '<div class="actions">' + btn('saveList', '取消') + btn('deleteConfirm', '確認刪除', 'confirmRemoval') + '</div>',
    );
    $('body').querySelector('[data-c="saveList"]').focus();
  }

  async function remove() {
    if (!removal || pending || working) return;
    const target = removal;
    removal = null;
    lock(true);
    $('close').disabled = true;
    loading('正在刪除存檔…');
    try {
      await DynastyStore.remove(target.rev);
    } catch (e) {
      modal('無法刪除存檔', '<p>' + esc(message(e)) + '</p>' + btn('saveList', '返回我的存檔'));
      return;
    } finally {
      $('close').disabled = false;
      lock(false);
    }
    if (active?.rev === target.rev) {
      active = w = candidate = imported = undo = current = null;
      dirty = false;
      document.body.classList.add('starting');
      $('launch').hidden = false;
      window.scrollTo(0, 0);
    }
    if (!w) {
      $('progress').textContent = '已刪除存檔';
      $('hint').textContent = '請選擇其他進度，或建立新存檔。';
      $('recoverList').textContent = '我的存檔';
      $('recovery').hidden = false;
    }
    await menu('已刪除 ' + label(target));
  }

  async function menu(notice = '') {
    if (pending || working) return;
    removal = null;
    const current = loading('正在讀取存檔清單…');
    try {
      const entries = await DynastyStore.list();
      if (!current()) return;
      listed = entries;
      modal(
        '我的存檔',
        actions() +
          (notice ? '<p class="saveNotice" role="status">' + esc(notice) + '</p>' : '') +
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
      lock(true);
      let value;
      try {
        value = await load(m);
      } finally {
        lock(false);
      }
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
    if (entry) state('已接續 ' + label(entry) + '　·　' + stamp(entry), 'ok');
    play(value, !entry);
  }
  function play(value, saveCopy = false) {
    dirty = false;
    w = value;
    current = candidate = imported = undo = null;
    resetStats();
    view = october() ? 'october' : 'roster';
    close();
    if (saveCopy) save(true);
    jump('A');
    render();
    showGame();
    window.scrollTo(0, 0);
  }
  $('dlg').addEventListener('close', () => {
    if (!$('dlg').open) preview = removal = null;
  });
  $('dlg').addEventListener('cancel', (e) => {
    if ($('close').disabled) e.preventDefault();
  });
  $('saveNow').onclick = () => {
    if (!working) save(false, true);
  };
  $('localList').onclick = $('recoverList').onclick = $('restore').onclick = () => menu();
  $('new').onclick = $('recoverNew').onclick = () => newGame();
  $('recoverImport').onclick = () => $('load').click();
  return {
    transfer,
    resume,
    save,
    menu,
    newGame,
    create,
    confirmDelete,
    remove,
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
