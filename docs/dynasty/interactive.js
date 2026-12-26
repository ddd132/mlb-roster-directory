'use strict';
const Interactive = (() => {
  const SFX_KEY = 'dynasty-sfx-v1';
  let sfxOn = false;
  try {
    sfxOn = localStorage.getItem(SFX_KEY) !== '0';
  } catch {}
  let audioCtx = null;

  function ctx() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!audioCtx) audioCtx = new AC();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function playSound(kind) {
    if (!sfxOn) return;
    const c = ctx();
    if (!c) return;
    const now = c.currentTime;
    const tone = (freq, start, dur, gain = 0.06, type = 'sine', endFreq = null) => {
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + start + dur);
      g.gain.setValueAtTime(0.0001, now + start);
      g.gain.linearRampToValueAtTime(gain, now + start + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    };
    if (kind === 'click') {
      tone(520, 0, 0.045, 0.028, 'triangle', 340);
    } else if (kind === 'win') {
      // Crisp bat-crack pulse + bright ballpark two-note chime
      tone(980, 0, 0.04, 0.05, 'triangle', 260);
      tone(523.25, 0.05, 0.14, 0.055, 'sine');
      tone(659.25, 0.14, 0.22, 0.06, 'sine');
    } else if (kind === 'deal') {
      tone(523.25, 0, 0.12, 0.055, 'sine');
      tone(659.25, 0.09, 0.14, 0.055, 'sine');
      tone(783.99, 0.18, 0.24, 0.065, 'sine');
    } else if (kind === 'alert') {
      tone(698.46, 0, 0.13, 0.05, 'sine');
      tone(880, 0.12, 0.2, 0.055, 'sine');
    } else if (kind === 'warn') {
      tone(330, 0, 0.13, 0.05, 'triangle', 260);
      tone(246.94, 0.12, 0.18, 0.045, 'triangle');
    }
  }

  function gradeTier(n) {
    if (n >= 70) return 'g70';
    if (n >= 60) return 'g60';
    if (n >= 50) return 'g50';
    if (n >= 40) return 'g40';
    return 'g30';
  }

  function shortName(full) {
    if (!full) return '待安排';
    const parts = String(full).trim().split(/\s+/);
    if (parts.length <= 1 || full.length <= 12) return full;
    return parts[0][0] + '. ' + parts.slice(1).join(' ');
  }

  // ── Header Audio Button ──────────────────────────────────────────────
  function mountAudioToggle() {
    const controls = $('controls');
    if (!controls || $('sfxToggle')) return;
    const b = document.createElement('button');
    b.id = 'sfxToggle';
    b.type = 'button';
    b.setAttribute('aria-pressed', String(sfxOn));
    b.dataset.on = sfxOn ? '1' : '0';
    const sync = () => {
      b.textContent = sfxOn ? '🔊 音效開' : '🔇 音效關';
      b.dataset.on = sfxOn ? '1' : '0';
      b.setAttribute('aria-pressed', String(sfxOn));
    };
    sync();
    b.addEventListener('click', () => {
      sfxOn = !sfxOn;
      try {
        localStorage.setItem(SFX_KEY, sfxOn ? '1' : '0');
      } catch {}
      sync();
      if (sfxOn) playSound('deal');
    });
    controls.prepend(b);
  }

  // ── Live MLB Wire Ticker ─────────────────────────────────────────────
  let wireItems = [];
  let wireIdx = 0;
  let wireTimer = null;
  let wirePaused = false;

  function buildWireItems() {
    if (!w || !w.teams || !w.teams[w.me]) return [];
    const items = [];
    const me = w.me;
    const own = my();
    const s = w.season;
    const r = s?.byTeam?.[me];
    const last = s?.results?.slice().reverse().find((g) => g.pair.includes(me));

    if (w.exchange?.offers?.length) {
      items.push({
        tag: '交易熱線',
        tone: 'hot',
        text: '有 ' + w.exchange.offers.length + ' 筆他隊主動交易提案待你回覆，點此立即談判',
        cmd: 'z-nav-desk',
      });
    }
    if (october()) {
      items.push({
        tag: '十月大戰',
        tone: 'hot',
        text: w.year + ' 年季後賽熱戰中！前往季後賽戰情室查看系列賽與調度',
        cmd: 'z-nav-october',
      });
    } else if (Amateur.gate(w)) {
      const label = Amateur.gate(w) === 'draft' ? '新人選秀會' : '國際業餘簽約窗口';
      items.push({
        tag: '重要視窗',
        tone: 'hot',
        text: label + '已開啟，球團球探等你親自挑選未來核心',
        cmd: 'z-nav-recruit',
      });
    }
    if (last) {
      const i = last.pair.indexOf(me);
      const win = last.score[i] > last.score[1 - i];
      const opp = code(last.pair[1 - i]);
      items.push({
        tag: win ? '最新勝報' : '最新戰報',
        tone: win ? 'good' : 'alert',
        text:
          O.date(s.year, last.day).slice(5) +
          ' ' +
          code(me) +
          ' ' +
          last.score[i] +
          '–' +
          last.score[1 - i] +
          ' ' +
          (win ? '擊敗' : '不敵') +
          ' ' +
          opp +
          '（目前 ' +
          r.w +
          ' 勝 ' +
          r.l +
          ' 敗）',
        cmd: 'z-nav-stand',
      });
    } else if (r) {
      const nextGame = next6(s, me)[0];
      items.push({
        tag: '開季前線',
        tone: 'good',
        text:
          w.year +
          ' 年球季蓄勢待發' +
          (nextGame
            ? '，開幕戰將於 ' + O.date(s.year, nextGame.day).slice(5) + ' 迎戰 ' + code(nextGame.pair.find((t) => t !== me))
            : ''),
        cmd: 'z-nav-field',
      });
    }

    const injured = own.filter((p) => p.s === 'I');
    if (injured.length) {
      const top = injured.slice().sort((a, b) => b.grade - a.grade)[0];
      items.push({
        tag: '傷兵觀察',
        tone: 'alert',
        text:
          '目前傷兵名單 ' +
          injured.length +
          ' 人：' +
          top.name +
          '（' +
          top.pos +
          ' · ' +
          top.ilType +
          ' 天 IL）',
        cmd: 'p' + top.id,
      });
    }

    const hotFarm = own.filter((p) => p.recommend && ['M', 'R'].includes(p.s));
    if (hotFarm.length) {
      const top = hotFarm[0];
      items.push({
        tag: '農場焦點',
        tone: 'good',
        text:
          top.name +
          '（' +
          top.pos +
          '）近期表現火燙（' +
          (top.r === 'P' ? 'ERA+ ' : 'OPS+ ') +
          top.plus +
          '），球探建議升上一軍',
        cmd: 'p' + top.id,
      });
    }

    if (w.inbox?.length) {
      const m = w.inbox[0];
      items.push({
        tag: '球團信箱',
        tone: '',
        text: m.from + '：' + m.title,
        cmd: 'z-nav-mail',
      });
    }

    if (s && !winter()) {
      const div = division6(me, s);
      const leaderId = div && members6(s, div)[0];
      if (leaderId && s.byTeam[leaderId]) {
        const lr = s.byTeam[leaderId];
        items.push({
          tag: div + '戰況',
          tone: '',
          text:
            '目前分區領先者：' +
            teamName(leaderId) +
            '（' +
            lr.w +
            ' 勝 ' +
            lr.l +
            ' 敗）',
          cmd: 'z-nav-stand',
        });
      }
    }

    if (winter()) {
      const topFA = w.ps
        .filter((p) => p.s === 'F')
        .sort((a, b) => b.grade - a.grade)[0];
      if (topFA) {
        items.push({
          tag: '自由市場',
          tone: 'hot',
          text: '休季頭號自由球員：' + topFA.name + '（' + topFA.pos + ' · ' + topFA.age + ' 歲），點此洽談報價',
          cmd: 'p' + topFA.id,
        });
      }
    }

    return items;
  }

  function renderWire() {
    const game = $('game');
    if (!game) return;
    let bar = $('wireBar');
    if (!bar) {
      bar = document.createElement('section');
      bar.id = 'wireBar';
      bar.setAttribute('aria-label', 'MLB 即時快訊');
      bar.addEventListener('mouseenter', () => { wirePaused = true; });
      bar.addEventListener('mouseleave', () => { wirePaused = false; });
      game.prepend(bar);
    }
    wireItems = buildWireItems();
    if (!wireItems.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    wireIdx = wireIdx % wireItems.length;
    drawWireSlide();
    if (!wireTimer) {
      wireTimer = setInterval(() => {
        if (wirePaused || document.hidden || wireItems.length <= 1) return;
        wireIdx = (wireIdx + 1) % wireItems.length;
        drawWireSlide();
      }, 5500);
    }
  }

  function drawWireSlide() {
    const bar = $('wireBar');
    if (!bar || !wireItems.length) return;
    const item = wireItems[wireIdx % wireItems.length];
    bar.innerHTML =
      '<span class="wireBadge"><i class="wireDot"></i>MLB WIRE</span>' +
      '<button type="button" class="wireItem" data-ix-cmd="' +
      esc(item.cmd) +
      '"><span class="wireTag ' +
      esc(item.tone) +
      '">' +
      esc(item.tag) +
      '</span><span class="wireText">' +
      esc(item.text) +
      '</span></button>' +
      (wireItems.length > 1
        ? '<div class="wireNav"><span class="wireCount">' +
          (wireIdx + 1) +
          '/' +
          wireItems.length +
          '</span><button type="button" data-ix="wire-prev" aria-label="上一則快訊">‹</button><button type="button" data-ix="wire-next" aria-label="下一則快訊">›</button></div>'
        : '');
  }

  // ── Proactive Alerts & Toast Dock ────────────────────────────────────
  function ensureDock() {
    let dock = $('ixDock');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'ixDock';
      dock.setAttribute('aria-live', 'polite');
      document.body.appendChild(dock);
    }
    return dock;
  }

  function pushToast({ title, body = '', tone = 'neutral', actionLabel = '', actionCmd = '', duration = 6000 }) {
    const dock = ensureDock();
    const el = document.createElement('div');
    el.className = 'ixToast';
    el.dataset.tone = tone;
    el.innerHTML =
      '<div class="ixToastBody"><strong>' +
      esc(title) +
      '</strong>' +
      (body ? '<small>' + esc(body) + '</small>' : '') +
      (actionLabel && actionCmd
        ? '<div class="ixToastAct"><button type="button" class="ghost" data-ix-cmd="' +
          esc(actionCmd) +
          '" data-ix="dismiss-parent">' +
          esc(actionLabel) +
          '</button></div>'
        : '') +
      '</div><button type="button" class="ixToastX" data-ix="dismiss-parent" aria-label="關閉通知">×</button>';
    dock.appendChild(el);
    while (dock.querySelectorAll('.ixToast').length > 3) {
      dock.querySelector('.ixToast')?.remove();
    }
    let timer = setTimeout(() => el.remove(), duration);
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', () => {
      timer = setTimeout(() => el.remove(), 2500);
    });
  }

  function showMajorAlert({ kind, urgent = false, title, body, actions = [] }) {
    const dock = ensureDock();
    dock.querySelector('.gmAlert')?.remove();
    const el = document.createElement('section');
    el.className = 'gmAlert';
    el.setAttribute('role', 'region');
    el.setAttribute('aria-label', title);
    el.innerHTML =
      '<div class="gmAlertTop"><span class="gmAlertKind' +
      (urgent ? ' urgent' : '') +
      '">● ' +
      esc(kind) +
      '</span><button type="button" class="gmAlertClose" data-ix="dismiss-parent" aria-label="關閉卡片">×</button></div>' +
      '<h4>' +
      esc(title) +
      '</h4><p>' +
      esc(body) +
      '</p><div class="actions">' +
      actions
        .map(
          (a) =>
            '<button type="button" class="' +
            (a.primary ? 'go' : '') +
            '" ' +
            (a.cmd ? 'data-ix-cmd="' + esc(a.cmd) + '" ' : '') +
            'data-ix="dismiss-parent">' +
            esc(a.label) +
            '</button>',
        )
        .join('') +
      '</div>';
    dock.prepend(el);
  }

  let lastSnap = null;
  let lastDeltas = null;

  function captureSnap() {
    const info = O.info(w);
    const r = w.season?.byTeam?.[w.me] || { w: 0, l: 0 };
    const own = my();
    return {
      me: w.me,
      year: w.year,
      day: w.day,
      phase: w.phase,
      w: r.w,
      l: r.l,
      n: info.n,
      n40: info.n40,
      pay: info.pay,
      free: info.free,
      offers: w.exchange?.offers?.length || 0,
      inboxLen: w.inbox?.length || 0,
      logTop: w.log?.[0] ? w.log[0][0] + '|' + w.log[0][1] : '',
      gate: Amateur.gate(w) || '',
      hofPending: w.teams[w.me]?.hofPending?.length || 0,
      injured: new Set(own.filter((p) => p.s === 'I').map((p) => p.id)),
      recs: new Set(own.filter((p) => p.recommend && ['M', 'R'].includes(p.s)).map((p) => p.id)),
    };
  }

  function detectEvents() {
    if (!w || !w.teams || !w.teams[w.me]) return;
    const cur = captureSnap();
    if (!lastSnap || lastSnap.me !== cur.me || cur.year < lastSnap.year || (cur.year === lastSnap.year && cur.day < lastSnap.day)) {
      lastSnap = cur;
      lastDeltas = null;
      return;
    }

    const sameTick =
      cur.year === lastSnap.year &&
      cur.day === lastSnap.day &&
      cur.phase === lastSnap.phase &&
      cur.logTop === lastSnap.logTop &&
      cur.offers === lastSnap.offers &&
      cur.n === lastSnap.n &&
      cur.n40 === lastSnap.n40 &&
      cur.pay === lastSnap.pay;

    if (sameTick) return;

    const dW = cur.year === lastSnap.year ? cur.w - lastSnap.w : 0;
    const dL = cur.year === lastSnap.year ? cur.l - lastSnap.l : 0;
    lastDeltas = {
      n: cur.n - lastSnap.n,
      n40: cur.n40 - lastSnap.n40,
      pay: cur.pay - lastSnap.pay,
      free: cur.free - lastSnap.free,
      w: dW,
      l: dL,
    };

    const own = my();
    const newInjured = own.filter((p) => p.s === 'I' && !lastSnap.injured.has(p.id));
    const newRecs = own.filter((p) => p.recommend && ['M', 'R'].includes(p.s) && !lastSnap.recs.has(p.id));
    let majorShown = false;

    // 1. Major Alert: Entered Postseason
    if (cur.phase === 'postseason' && lastSnap.phase !== 'postseason') {
      majorShown = true;
      playSound('deal');
      showMajorAlert({
        kind: 'OCTOBER BASEBALL',
        title: w.year + ' 年季後賽正式點燃！',
        body: teamName(w.me) + ' 進入十月戰場。立即檢視系列賽對戰、安排先發輪值與季後賽名單。',
        actions: [
          { label: '進入季後賽戰情室', cmd: 'z-nav-october', primary: true },
          { label: '稍後處理' },
        ],
      });
    }
    // 2. Major Alert: Amateur Draft / International Signing Gate
    else if (cur.gate && cur.gate !== lastSnap.gate) {
      majorShown = true;
      playSound('alert');
      const isDraft = cur.gate === 'draft';
      showMajorAlert({
        kind: isDraft ? 'MLB DRAFT' : 'INTERNATIONAL',
        title: isDraft ? w.year + ' 年新人選秀會開跑！' : '國際業餘自由球員簽約開啟',
        body: isDraft ? '球探部門已完成全美新秀評比，輪到你為球團挑選未來基石。' : '國際簽約配額已到位，馬上前往檢視頂尖國際新秀。',
        actions: [
          { label: isDraft ? '進入選秀會' : '查看國際新秀', cmd: 'z-nav-recruit', primary: true },
          { label: '稍後處理' },
        ],
      });
    }
    // 3. Major Alert: New Incoming Rival Trade Offer
    else if (cur.offers > lastSnap.offers) {
      majorShown = true;
      playSound('alert');
      const offer = w.exchange.offers[0];
      const fromTeam = offer?.from ? teamName(offer.from) : '聯盟球團';
      showMajorAlert({
        kind: 'INCOMING TRADE OFFER',
        title: fromTeam + ' 主動寄來交易提案',
        body: '對方總經理提出正式交易報價（目前共有 ' + cur.offers + ' 筆待回覆提案），你可以接受、反提案或婉拒。',
        actions: [
          { label: '前往查看報價', cmd: 'z-nav-desk', primary: true },
          { label: '稍後處理' },
        ],
      });
    }
    // 4. Major Alert: New Injury to a Club Player
    else if (newInjured.length) {
      majorShown = true;
      playSound('warn');
      const p = newInjured.slice().sort((a, b) => b.grade - a.grade)[0];
      showMajorAlert({
        kind: 'INJURY REPORT',
        urgent: true,
        title: p.name + '（' + p.pos + '）進入 ' + p.ilType + ' 天傷兵名單',
        body:
          newInjured.length > 1
            ? '本隊共有 ' + newInjured.length + ' 名球員新進傷兵名單。建議檢查先發野手與一軍補位安排。'
            : '防護團隊已將其登錄傷兵名單，教練團會自動嘗試補位，你也可以親自指定代班人選。',
        actions: [
          { label: '查看球員狀態', cmd: 'p' + p.id, primary: true },
          { label: '調整先發陣容', cmd: 'z-nav-field' },
          { label: '知道了' },
        ],
      });
    }
    // 5. Major Alert: HOF Pending Nominations
    else if (cur.hofPending > lastSnap.hofPending) {
      majorShown = true;
      playSound('deal');
      showMajorAlert({
        kind: 'HALL OF FAME',
        title: '有 ' + cur.hofPending + ' 位退役名將獲得隊伍名人堂提名',
        body: '本季球團傳奇球員達入選門檻，前往名人堂決定是否入選並退休背號。',
        actions: [
          { label: '前往名人堂', cmd: 'z-nav-hall', primary: true },
          { label: '稍後處理' },
        ],
      });
    }

    // Lightweight Toasts for Game Results / Hot Prospects / Transactions
    if (dW > 0 || dL > 0) {
      const total = dW + dL;
      const winHeavy = dW > dL;
      const lossHeavy = dL > dW;
      if (!majorShown) playSound(winHeavy ? 'win' : lossHeavy ? 'warn' : 'click');
      pushToast({
        title:
          total === 1
            ? (dW ? '⚾ 單日捷報！拿下勝利' : '本日落敗，調整再戰')
            : '模擬完成：' + dW + ' 勝 ' + dL + ' 敗',
        body: code(w.me) + ' 本季累積 ' + cur.w + ' 勝 ' + cur.l + ' 敗',
        tone: winHeavy ? 'good' : lossHeavy ? 'warn' : 'neutral',
        actionLabel: '查看戰績與賽程',
        actionCmd: 'z-nav-stand',
      });
    } else if (cur.logTop && cur.logTop !== lastSnap.logTop && !majorShown) {
      playSound('deal');
      pushToast({
        title: '球團決定已執行',
        body: w.log[0][1],
        tone: 'good',
        duration: 4500,
      });
    }

    if (newRecs.length) {
      const p = newRecs[0];
      pushToast({
        title: '🔥 農場新星呼喚升上一軍：' + p.name,
        body: p.pos + ' · 球探 ' + M.report(w, p).overall + ' · ' + (p.r === 'P' ? 'ERA+ ' : 'OPS+ ') + p.plus,
        tone: 'gold',
        actionLabel: '檢視球員',
        actionCmd: 'p' + p.id,
      });
    } else if (cur.inboxLen > lastSnap.inboxLen && !majorShown) {
      const mail = w.inbox[0];
      pushToast({
        title: '收到新信件：' + mail.title,
        body: '寄件人：' + mail.from,
        tone: 'gold',
        actionLabel: '打開信箱',
        actionCmd: 'z-nav-mail',
      });
    }

    lastSnap = cur;
  }

  function applyKpiDeltas() {
    if (!lastDeltas) return;
    const cards = document.querySelectorAll('#top .kpis .summary');
    if (cards.length < 4) return;
    const specs = [
      { d: lastDeltas.n, fmt: (v) => (v > 0 ? '+' : '') + v + ' 人', goodUp: true },
      { d: lastDeltas.n40, fmt: (v) => (v > 0 ? '+' : '') + v + ' 人', goodUp: true },
      { d: lastDeltas.pay, fmt: (v) => (v > 0 ? '+' : '−') + '$' + (Math.abs(v) / 1e6).toFixed(2) + 'M', goodUp: false },
      { d: lastDeltas.free, fmt: (v) => (v > 0 ? '+' : '−') + '$' + (Math.abs(v) / 1e6).toFixed(2) + 'M', goodUp: true },
    ];
    specs.forEach((s, idx) => {
      if (!s.d || !cards[idx]) return;
      const b = cards[idx].querySelector('b');
      if (!b) return;
      const cls = s.d > 0 ? (s.goodUp ? 'up' : 'neutral') : s.goodUp ? 'down' : 'up';
      b.insertAdjacentHTML('beforeend', '<span class="kpiDelta ' + cls + '">' + esc(s.fmt(s.d)) + '</span>');
      cards[idx].classList.add('kpiFlash');
    });
    lastDeltas = null;
  }

  // ── Interactive SVG Baseball Diamond ─────────────────────────────────
  let rosterDiamondOpen = false;
  let selectedPos = 'SS';

  const DIAMOND_COORDS = {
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
    CL: [84, 86],
  };

  function resolveLineupForDiamond(liveDom) {
    const slots = {};
    const coverSet = new Set();
    const fieldPositions = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'];

    // 1. Live unsaved edits on the Field view take immediate priority
    const domMap = {};
    if (liveDom) {
      document.querySelectorAll('#fieldBoard select[data-field], #fieldBoard select[data-current]').forEach((selEl) => {
        const pos = selEl.dataset.field || selEl.dataset.current;
        if (pos && +selEl.value) domMap[pos] = +selEl.value;
      });
    }

    // 2. Preview projected starters from Season engine
    let projected = null;
    let base = {};
    try {
      const state = Season.fieldState(w);
      base = state.base || {};
      const fixture = w.phase === 'season' ? next6(w.season, w.me)[0] : null;
      projected = Season.previewField(w, d, Dynasty, fixture)?.byPosition || null;
    } catch {}

    const activeBats = my()
      .filter((p) => Season.isBat(p) && p.s === 'A')
      .sort((a, b) => M.report(w, b).overall - M.report(w, a).overall);
    const usedIds = new Set();

    for (const pos of fieldPositions) {
      const id = domMap[pos] || projected?.[pos] || base[pos] || null;
      let p = id ? O.by(w, id) : null;
      if (!p) {
        p = activeBats.find((q) => !usedIds.has(q.id) && Season.positionsFor(q).includes(pos)) || null;
      }
      if (p) {
        usedIds.add(p.id);
        slots[pos] = p;
        if (base[pos] && base[pos] !== p.id) coverSet.add(pos);
      } else {
        slots[pos] = null;
      }
    }

    // 3. Ace SP & Closer CL
    const arms = w.teams[w.me]?.arms || {};
    const activePitchers = my()
      .filter((p) => p.r === 'P' && p.s === 'A')
      .sort((a, b) => M.report(w, b).overall - M.report(w, a).overall);
    let sp = null;
    if (Array.isArray(arms.order)) {
      for (const id of arms.order) {
        const cand = O.by(w, id);
        if (cand && cand.t === w.me && cand.s === 'A') {
          sp = cand;
          break;
        }
      }
    }
    if (!sp) sp = activePitchers.find((p) => p.pos === 'SP' || p.pos === 'SP/DH') || activePitchers[0] || null;

    let cl = arms.closer ? O.by(w, arms.closer) : null;
    if (!cl || cl.t !== w.me) {
      cl = activePitchers.find((p) => p.id !== sp?.id && p.pos !== 'SP') || activePitchers.find((p) => p.id !== sp?.id) || null;
    }
    slots.SP = sp;
    slots.CL = cl;

    return { slots, coverSet };
  }

  function diamondSvg() {
    return (
      '<svg viewBox="0 0 640 424" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' +
      '<defs>' +
      '<pattern id="turfStripes" width="36" height="36" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
      '<rect width="18" height="36" fill="rgba(255,255,255,0.035)"/>' +
      '</pattern>' +
      '<radialGradient id="fieldGlow" cx="50%" cy="84%" r="72%">' +
      '<stop offset="0%" stop-color="#27875b"/>' +
      '<stop offset="68%" stop-color="#196141"/>' +
      '<stop offset="100%" stop-color="#10402b"/>' +
      '</radialGradient>' +
      '</defs>' +
      '<rect width="640" height="424" fill="url(#fieldGlow)"/>' +
      '<rect width="640" height="424" fill="url(#turfStripes)"/>' +
      // Outfield warning track & wall arc
      '<path d="M 38 228 Q 320 -20 602 228" fill="none" stroke="#9e744c" stroke-width="20" opacity="0.58"/>' +
      '<path d="M 34 224 Q 320 -26 606 224" fill="none" stroke="#e7c073" stroke-width="3" opacity="0.72"/>' +
      // Foul lines
      '<line x1="320" y1="364" x2="38" y2="228" stroke="rgba(255,255,255,0.52)" stroke-width="2"/>' +
      '<line x1="320" y1="364" x2="602" y2="228" stroke="rgba(255,255,255,0.52)" stroke-width="2"/>' +
      // Infield dirt arc
      '<path d="M 164 268 Q 320 128 476 268 L 320 384 Z" fill="#bf9062" opacity="0.88"/>' +
      // Infield grass diamond
      '<polygon points="320,188 424,264 320,342 216,264" fill="#1e724d"/>' +
      // Basepaths
      '<polygon points="320,180 434,264 320,354 206,264" fill="none" stroke="rgba(255,255,255,0.72)" stroke-width="2"/>' +
      // Pitcher's mound
      '<circle cx="320" cy="264" r="22" fill="#c7996b"/>' +
      '<rect x="312" y="262" width="16" height="4" rx="1.5" fill="#ffffff"/>' +
      // Home plate circle & bases
      '<circle cx="320" cy="358" r="22" fill="#c7996b"/>' +
      '<polygon points="320,364 313,358 313,352 327,352 327,358" fill="#ffffff"/>' +
      '<rect x="315" y="174" width="10" height="10" transform="rotate(45 320 179)" fill="#ffffff"/>' +
      '<rect x="429" y="259" width="10" height="10" transform="rotate(45 434 264)" fill="#ffffff"/>' +
      '<rect x="201" y="259" width="10" height="10" transform="rotate(45 206 264)" fill="#ffffff"/>' +
      '</svg>'
    );
  }

  function buildDiamondHtml(mode) {
    const { slots, coverSet } = resolveLineupForDiamond(mode === 'field');
    if (!Object.hasOwn(DIAMOND_COORDS, selectedPos)) selectedPos = 'SS';

    const nodes = Object.entries(DIAMOND_COORDS)
      .map(([pos, [x, y]]) => {
        const p = slots[pos];
        const ovr = p ? M.report(w, p).overall : '—';
        const tier = typeof ovr === 'number' ? gradeTier(ovr) : 'g40';
        const isCover = coverSet.has(pos);
        const subText = !p
          ? '尚未指定'
          : isCover
            ? '暫代先發'
            : p.focusTeam === w.me
              ? '★ 重點培養'
              : p.age + '歲 · ' + p.pos;
        return (
          '<button type="button" class="dNode' +
          (selectedPos === pos ? ' selected' : '') +
          (isCover ? ' cover' : '') +
          '" style="left:' +
          x +
          '%;top:' +
          y +
          '%" data-ix="diamond-pos" data-pos="' +
          pos +
          '" data-mode="' +
          mode +
          '"' +
          (p ? ' data-pid="' + p.id + '"' : '') +
          '>' +
          '<span class="dNodeTop"><span class="dPos">' +
          pos +
          '</span><span class="dGrade ' +
          tier +
          '">' +
          ovr +
          '</span></span>' +
          '<span class="dName">' +
          esc(p ? shortName(p.name) : '教練安排') +
          '</span>' +
          '<span class="dSub' +
          (isCover ? ' warnTag' : '') +
          '">' +
          esc(subText) +
          '</span></button>'
        );
      })
      .join('');

    const fp = slots[selectedPos];
    const focusBar = fp
      ? '<div class="diamondFocus" id="diamondFocus">' +
        '<div><strong>' +
        selectedPos +
        ' · ' +
        esc(fp.name) +
        '</strong> <span class="pill">' +
        M.report(w, fp).overall +
        '</span> <small>' +
        fp.age +
        ' 歲 · ' +
        money(fp.pay) +
        ' · 年資 ' +
        O.service(fp) +
        '</small></div>' +
        '<div class="actions">' +
        btn('p' + fp.id, '檢視球員檔案', 'go') +
        (mode === 'field' && !['SP', 'CL'].includes(selectedPos)
          ? '<button type="button" data-ix="focus-slot" data-pos="' + selectedPos + '">切換此守位先發 ↓</button>'
          : selectedPos === 'SP' || selectedPos === 'CL'
            ? btn('z-nav-arms', '調整投手調度')
            : btn('z-nav-field', '前往排定先發')) +
        '</div></div>'
      : '<div class="diamondFocus" id="diamondFocus"><div><strong>' +
        selectedPos +
        '</strong> <small>此守位目前交由教練團自動安排。</small></div>' +
        (mode === 'field' && !['SP', 'CL'].includes(selectedPos)
          ? '<button type="button" data-ix="focus-slot" data-pos="' + selectedPos + '">指定先發 ↓</button>'
          : '') +
        '</div>';

    return (
      '<section class="diamondCard" id="diamondCard">' +
      '<div class="diamondHead"><div><span class="head">INTERACTIVE LINEUP DIAMOND</span><h3>' +
      esc(code(w.me)) +
      ' 互動先發守備陣容圖</h3></div>' +
      '<div class="diamondLegend">' +
      '<span><i style="background:#d69c35"></i>70+ 明星</span>' +
      '<span><i style="background:#1e9c73"></i>60+ 主力</span>' +
      '<span><i style="background:#2d79a8"></i>50+ 先發</span>' +
      '<span>點選守位即時互動</span></div></div>' +
      '<div class="diamondStage">' +
      diamondSvg() +
      nodes +
      '</div>' +
      focusBar +
      '</section>'
    );
  }

  function mountDiamond() {
    if (!w || w.dismissed) return;
    // 1. Always show interactive diamond at top of "先發野手"
    if (view === 'field' && w.phase !== 'postseason') {
      const org = $('orgview');
      if (!org) return;
      org.querySelector('#diamondCard')?.remove();
      const tabs37 = org.querySelector('.tabs37');
      if (tabs37) tabs37.insertAdjacentHTML('afterend', buildDiamondHtml('field'));
      else org.insertAdjacentHTML('afterbegin', buildDiamondHtml('field'));
      return;
    }
    // 2. Toggleable interactive diamond inside "球員名單"
    if (view === 'roster') {
      const panel = document.querySelector('.cols > section.panel');
      if (!panel) return;
      const headFlex = panel.querySelector(':scope > .flex:first-child');
      if (headFlex) {
        let toggle = headFlex.querySelector('#rosterDiamondBtn');
        if (!toggle) {
          toggle = document.createElement('button');
          toggle.id = 'rosterDiamondBtn';
          toggle.type = 'button';
          toggle.className = 'diamondToggle';
          toggle.dataset.ix = 'toggle-roster-diamond';
          headFlex.appendChild(toggle);
        }
        toggle.textContent = rosterDiamondOpen ? '✕ 收合球場圖' : '⚾ 互動球場陣容';
        toggle.setAttribute('aria-expanded', String(rosterDiamondOpen));
      }
      panel.querySelector('#diamondCard')?.remove();
      if (rosterDiamondOpen && tab !== 'T') {
        const tabsEl = $('tabs');
        if (tabsEl) tabsEl.insertAdjacentHTML('afterend', buildDiamondHtml('roster'));
      }
    }
  }

  // ── Hover Quick-View Player Card (Desktop pointer: fine) ─────────────
  let hoverEl = null;
  let hoverPid = null;

  function ensureHoverCard() {
    if (!hoverEl) {
      hoverEl = document.createElement('div');
      hoverEl.id = 'hoverCard';
      hoverEl.setAttribute('aria-hidden', 'true');
      document.body.appendChild(hoverEl);
    }
    return hoverEl;
  }

  function hideHoverCard() {
    hoverPid = null;
    if (hoverEl) hoverEl.classList.remove('show');
  }

  function renderHoverCard(p) {
    const rep = M.report(w, p);
    const dims = Dynasty.dim[p.r] || [];
    const tier = gradeTier(rep.overall);
    const topBars = dims
      .slice(0, 5)
      .map((label, i) => {
        const g = rep.grades[i] ?? 50;
        const pct = Math.max(8, Math.min(100, ((g - 20) / 60) * 100));
        return (
          '<div class="hcBar"><span>' +
          esc(label) +
          '</span><div class="hcBarTrack"><div class="hcBarFill ' +
          gradeTier(g) +
          '" style="width:' +
          pct +
          '%"></div></div><b>' +
          g +
          '</b></div>'
        );
      })
      .join('');
    const flags = [
      p.focusTeam === w.me ? '★ 重點培養' : '',
      p.s === 'I' ? p.ilType + '天 IL' : '',
      p.recommend && ['M', 'R'].includes(p.s) ? '建議升遷' : '',
      rep.rank ? 'BA #' + rep.rank : '',
    ].filter(Boolean);

    return (
      '<div class="hcHead"><div><strong>' +
      esc(p.name) +
      '</strong><small>' +
      esc(code(p.t)) +
      ' · ' +
      esc(p.pos) +
      ' · ' +
      p.age +
      ' 歲' +
      (flags.length ? ' · ' + esc(flags[0]) : '') +
      '</small></div><div class="hcOvr ' +
      tier +
      '">' +
      rep.overall +
      '</div></div><div class="hcBars">' +
      topBars +
      '</div><div class="hcFoot"><span>' +
      money(p.s === 'F' ? O.ask(p, w, 1, true) : p.pay) +
      '</span><span>年資 ' +
      O.service(p) +
      ' · 選擇權 ' +
      p.opts +
      '</span></div>'
    );
  }

  function positionHoverCard(clientX, clientY) {
    if (!hoverEl) return;
    const pad = 16;
    const rect = hoverEl.getBoundingClientRect();
    const wCard = rect.width || 286;
    const hCard = rect.height || 210;
    let left = clientX + 18;
    let top = clientY - 24;
    if (left + wCard + pad > window.innerWidth) left = clientX - wCard - 18;
    if (left < pad) left = pad;
    if (top + hCard + pad > window.innerHeight) top = window.innerHeight - hCard - pad;
    if (top < pad) top = pad;
    hoverEl.style.left = Math.round(left) + 'px';
    hoverEl.style.top = Math.round(top) + 'px';
  }

  // ── Player Modal Switchable Radar (Scouting / Season / Career) ───────
  let modalPlayer = null;
  let radarMode = 'scout';
  let radarRole = 'B';

  function normScore(val, low, high, invert = false) {
    if (val == null || !Number.isFinite(val)) return 15;
    const t = invert ? (low - val) / (low - high) : (val - low) / (high - low);
    return Math.round(Math.max(12, Math.min(99, 12 + t * 87)));
  }

  function scoreTier(score) {
    if (score >= 82) return 'g70';
    if (score >= 66) return 'g60';
    if (score >= 48) return 'g50';
    if (score >= 32) return 'g40';
    return 'g30';
  }

  function buildRadarSvg({ labels, values, min = 0, max = 100, stroke = '#146c53', fill = 'rgba(20,108,83,0.24)', ghostValues = null }) {
    const n = labels.length;
    const cx = 92;
    const cy = 92;
    const maxR = 62;
    const pt = (i, val) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const r = Math.max(0.12, Math.min(1, (val - min) / (max - min))) * maxR;
      return [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r];
    };
    const ring = (frac) =>
      Array.from({ length: n }, (_, i) => pt(i, min + frac * (max - min)).map((v) => v.toFixed(1)).join(',')).join(' ');
    const axes = Array.from({ length: n }, (_, i) => {
      const [x, y] = pt(i, max);
      return '<line x1="' + cx + '" y1="' + cy + '" x2="' + x.toFixed(1) + '" y2="' + y.toFixed(1) + '" stroke="rgba(19,35,52,0.12)" stroke-width="1"/>';
    }).join('');
    const ghostPoly = ghostValues
      ? '<polygon points="' +
        ghostValues.map((g, i) => pt(i, g).map((v) => v.toFixed(1)).join(',')).join(' ') +
        '" fill="rgba(198,146,54,0.1)" stroke="#c69236" stroke-width="1.5" stroke-dasharray="3.5 3" stroke-linejoin="round"/>'
      : '';
    const dataPts = values.map((g, i) => pt(i, g));
    const poly = dataPts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');
    const dots = dataPts
      .map(([x, y]) => '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3.4" fill="' + stroke + '" stroke="#ffffff" stroke-width="1.4"/>')
      .join('');
    const lbls = labels
      .map((text, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        const rx = cx + Math.cos(ang) * (maxR + 18);
        const ry = cy + Math.sin(ang) * (maxR + 16);
        const anchor = Math.cos(ang) > 0.25 ? 'start' : Math.cos(ang) < -0.25 ? 'end' : 'middle';
        return (
          '<text x="' +
          rx.toFixed(1) +
          '" y="' +
          (ry + 3).toFixed(1) +
          '" text-anchor="' +
          anchor +
          '" font-size="10.5" font-weight="700" fill="#35495c">' +
          esc(text) +
          '</text>'
        );
      })
      .join('');

    return (
      '<svg viewBox="0 0 184 184" aria-label="球員能力與表現雷達圖">' +
      [0.34, 0.67, 1]
        .map(
          (f) =>
            '<polygon points="' +
            ring(f) +
            '" fill="' +
            (f === 1 ? 'rgba(255,255,255,0.65)' : 'none') +
            '" stroke="rgba(19,35,52,' +
            (f === 1 ? '0.16' : '0.1') +
            ')" stroke-width="1"/>',
        )
        .join('') +
      axes +
      ghostPoly +
      '<polygon points="' +
      poly +
      '" fill="' +
      fill +
      '" stroke="' +
      stroke +
      '" stroke-width="2.1" stroke-linejoin="round"/>' +
      dots +
      lbls +
      '</svg>'
    );
  }

  function performanceAxes(bucket, role, seasonsCount = 1) {
    const raw = bucket.raw;
    const x = bucket.rates;
    if (role === 'P') {
      const ipPerSeason = (raw.O / 3) / Math.max(1, seasonsCount);
      return [
        { label: '壓制 ERA', short: 'ERA', score: normScore(x.ERA, 6.2, 2.0, true), val: metric6('ERA', x.ERA), sub: raw.ER + ' ER' },
        { label: '控壘 WHIP', short: 'WHIP', score: normScore(x.WHIP, 1.65, 0.9, true), val: metric6('WHIP', x.WHIP), sub: raw.H + ' H' },
        { label: '三振 K/9', short: 'K/9', score: normScore(x['K/9'], 4.0, 11.5, false), val: metric6('K/9', x['K/9']), sub: raw.SO + ' K' },
        { label: '控球 BB/9', short: '控球', score: normScore(x['BB/9'], 5.5, 1.2, true), val: metric6('BB/9', x['BB/9']), sub: raw.BB + ' BB' },
        { label: '抑轟 HR/9', short: '抑轟', score: normScore(x['HR/9'], 2.1, 0.35, true), val: metric6('HR/9', x['HR/9']), sub: raw.HR + ' HR' },
        { label: '吃局 IP', short: '吃局', score: normScore(ipPerSeason, 15, 210, false), val: x.IP, sub: raw.G + ' G' },
      ];
    }
    const pa = Math.max(1, raw.PA);
    const hrPer600 = (raw.HR / pa) * 600;
    const bbPct = (raw.BB / pa) * 100;
    const sbPer600 = (raw.SB / pa) * 600;
    return [
      { label: '打擊 AVG', short: 'AVG', score: normScore(x.AVG, 0.18, 0.33, false), val: metric6('AVG', x.AVG), sub: raw.H + ' H' },
      { label: '上壘 OBP', short: 'OBP', score: normScore(x.OBP, 0.25, 0.42, false), val: metric6('OBP', x.OBP), sub: raw.PA + ' PA' },
      { label: '長打 SLG', short: 'SLG', score: normScore(x.SLG, 0.3, 0.62, false), val: metric6('SLG', x.SLG), sub: metric6('OPS', x.OPS) },
      { label: '火力 HR', short: '長打', score: normScore(hrPer600, 0, 44, false), val: raw.HR + ' 轟', sub: raw.RBI + ' RBI' },
      { label: '選球 BB%', short: '選球', score: normScore(bbPct, 2.5, 16, false), val: bbPct.toFixed(1) + '%', sub: raw.BB + ' BB' },
      { label: '速度 SB', short: '跑壘', score: normScore(sbPer600, 0, 36, false), val: raw.SB + ' 盜', sub: raw.R + ' R' },
    ];
  }

  function renderRadarCardHtml(p) {
    const dual = p.pos === 'SP/DH';
    const role = dual ? radarRole : p.r;
    const repAll = M.report(w, p);
    const rep = dual && role === 'B' && repAll.batting ? repAll.batting : repAll;
    const metrics = typeof playerCareerMetrics === 'function' ? playerCareerMetrics(p, role) : null;
    const hasSeason = Boolean(metrics && metrics.season.raw.G > 0);
    const hasCareer = Boolean(metrics && metrics.career.raw.G > 0);

    const tabsHtml =
      '<div class="radarTabs" role="tablist">' +
      [
        ['scout', '🔮 球探評分'],
        ['season', '📅 當季表現'],
        ['career', '🏆 生涯表現'],
      ]
        .map(
          ([k, lbl]) =>
            '<button type="button" role="tab" aria-selected="' +
            (radarMode === k) +
            '" class="' +
            (radarMode === k ? 'active' : '') +
            '" data-ix="radar-mode" data-val="' +
            k +
            '">' +
            lbl +
            '</button>',
        )
        .join('') +
      '</div>' +
      (dual
        ? '<div class="radarRoleTabs">' +
          [
            ['B', '⚾ 打擊'],
            ['P', '🔥 投球'],
          ]
            .map(
              ([k, lbl]) =>
                '<button type="button" class="' +
                (role === k ? 'active' : '') +
                '" data-ix="radar-role" data-val="' +
                k +
                '">' +
                lbl +
                '</button>',
            )
            .join('') +
          '</div>'
        : '');

    let bodyHtml = '';
    if (radarMode === 'scout') {
      const dims = Dynasty.dim[role] || [];
      const radarIndices = dims.length >= 6 ? [0, 1, 2, 3, 4, 6] : dims.map((_, i) => i);
      const radarLabels = radarIndices.map((i) => (dims[i] || '').slice(0, 4));
      const radarGrades = radarIndices.map((i) => rep.grades?.[i] ?? 50);
      const bars = dims
        .map((label, i) => {
          const g = rep.grades?.[i] ?? 50;
          const band = rep.bands?.[i] || [g, g];
          const left = Math.max(0, Math.min(100, ((band[0] - 20) / 60) * 100));
          const right = Math.max(left + 4, Math.min(100, ((band[1] - 20) / 60) * 100));
          const pct = Math.max(8, Math.min(100, ((g - 20) / 60) * 100));
          return (
            '<div class="scoutRow"><span>' +
            esc(label) +
            '</span><div class="scoutTrack"><div class="scoutBand" style="left:' +
            left.toFixed(1) +
            '%;width:' +
            (right - left).toFixed(1) +
            '%"></div><div class="scoutMark hcBarFill ' +
            gradeTier(g) +
            '" style="width:' +
            pct.toFixed(1) +
            '%"></div></div><div class="scoutVal"><b>' +
            g +
            '</b>' +
            band[0] +
            '–' +
            band[1] +
            '</div></div>'
          );
        })
        .join('');
      bodyHtml =
        '<div class="scoutVisual"><div class="scoutRadarWrap">' +
        buildRadarSvg({ labels: radarLabels, values: radarGrades, min: 20, max: 80 }) +
        '<small>20–80 球探工具雷達（總評 ' +
        rep.overall +
        '）</small></div><div class="scoutTools">' +
        bars +
        '</div></div>';
    } else if (radarMode === 'season') {
      if (!hasSeason) {
        bodyHtml =
          '<div class="radarEmpty">' +
          w.year +
          ' 年尚無大聯盟' +
          (role === 'P' ? '投球' : '打擊') +
          '出賽紀錄。推進球季日程後將顯示當季表現雷達圖。</div>';
      } else {
        const axes = performanceAxes(metrics.season, role, 1);
        const ghost =
          hasCareer && metrics.career.seasons > 1
            ? performanceAxes(metrics.career, role, metrics.career.seasons).map((a) => a.score)
            : null;
        const bars = axes
          .map(
            (a) =>
              '<div class="scoutRow"><span>' +
              esc(a.label) +
              '</span><div class="scoutTrack"><div class="scoutMark hcBarFill ' +
              scoreTier(a.score) +
              '" style="width:' +
              a.score +
              '%"></div></div><div class="scoutVal"><b>' +
              esc(a.val) +
              '</b></div></div>',
          )
          .join('');
        const sPlusKey = role === 'P' ? 'ERA+' : 'OPS+';
        const sPlusVal = metrics.season.rates[sPlusKey];
        bodyHtml =
          '<div class="radarMeta"><span><b>' +
          w.year +
          ' 當季大聯盟</b> · ' +
          metrics.season.raw.G +
          ' 場 · ' +
          (role === 'P' ? metrics.season.rates.IP + ' 局' : metrics.season.raw.PA + ' 打席') +
          '</span><span>' +
          (sPlusVal != null ? sPlusKey + ' <b>' + metric6(sPlusKey, sPlusVal) + '</b> · ' : '') +
          '當季 WAR <b>' +
          metric6('WAR', metrics.season.war) +
          '</b></span></div>' +
          '<div class="scoutVisual"><div class="scoutRadarWrap">' +
          buildRadarSvg({
            labels: axes.map((a) => a.short),
            values: axes.map((a) => a.score),
            min: 0,
            max: 100,
            stroke: '#146c53',
            fill: 'rgba(20,108,83,0.24)',
            ghostValues: ghost,
          }) +
          '<div class="radarLegend"><span><i style="background:#146c53"></i>' +
          w.year +
          ' 當季</span>' +
          (ghost ? '<span><i style="background:#c69236"></i>生涯平均基準</span>' : '') +
          '</div></div><div class="scoutTools">' +
          bars +
          '</div></div>';
      }
    } else {
      if (!hasCareer) {
        bodyHtml =
          '<div class="radarEmpty">本存檔尚無大聯盟生涯' +
          (role === 'P' ? '投球' : '打擊') +
          '累積紀錄。升上一軍出賽後將自動累積生涯雷達。</div>';
      } else {
        const axes = performanceAxes(metrics.career, role, metrics.career.seasons);
        const bars = axes
          .map(
            (a) =>
              '<div class="scoutRow"><span>' +
              esc(a.label) +
              '</span><div class="scoutTrack"><div class="scoutMark hcBarFill ' +
              scoreTier(a.score) +
              '" style="width:' +
              a.score +
              '%"></div></div><div class="scoutVal"><b>' +
              esc(a.val) +
              '</b></div></div>',
          )
          .join('');
        const cPlusKey = role === 'P' ? 'ERA+' : 'OPS+';
        const cPlusVal = metrics.career.rates[cPlusKey];
        bodyHtml =
          '<div class="radarMeta"><span><b>MLB 生涯累積</b> · ' +
          metrics.career.seasons +
          ' 季 · ' +
          metrics.career.raw.G +
          ' 場（' +
          esc(metrics.career.teams.join(' / ')) +
          '）</span><span>' +
          (cPlusVal != null ? cPlusKey + ' <b>' + metric6(cPlusKey, cPlusVal) + '</b> · ' : '') +
          '生涯 WAR <b>' +
          metric6('WAR', metrics.career.war) +
          '</b></span></div>' +
          '<div class="scoutVisual"><div class="scoutRadarWrap">' +
          buildRadarSvg({
            labels: axes.map((a) => a.short),
            values: axes.map((a) => a.score),
            min: 0,
            max: 100,
            stroke: '#b98122',
            fill: 'rgba(198,146,54,0.24)',
          }) +
          '<div class="radarLegend"><span><i style="background:#b98122"></i>生涯累積表現（' +
          metrics.career.seasons +
          ' 季）</span></div></div><div class="scoutTools">' +
          bars +
          '</div></div>';
      }
    }

    return '<div class="radarCard" id="playerRadarCard"><div class="radarHeader">' + tabsHtml + '</div>' + bodyHtml + '</div>';
  }

  function enhancePlayerModal(p) {
    const body = $('body');
    if (!body || !p) return;
    hideHoverCard();
    modalPlayer = p;
    radarRole = p.r;
    const metrics = typeof playerCareerMetrics === 'function' ? playerCareerMetrics(p, radarRole) : null;
    if (metrics?.season.raw.G > 0) radarMode = 'season';
    else if (metrics?.career.raw.G > 0) radarMode = 'career';
    else radarMode = 'scout';

    const firstSummary = body.querySelector('.summary');
    if (firstSummary) firstSummary.insertAdjacentHTML('beforebegin', renderRadarCardHtml(p));
  }

  // ── Sidebar Payroll Breakdown Visual Bar ─────────────────────────────
  function enhanceSidebar() {
    if (!w || view !== 'roster') return;
    const panels = document.querySelectorAll('#side > section.panel');
    const opsPanel = panels[1];
    if (!opsPanel || opsPanel.querySelector('.payBarWrap')) return;
    const info = O.info(w);
    const tm = w.teams[w.me];
    const total = Math.max(info.budget, info.pay + info.dev + Math.max(0, tm.fees), 1);
    const payPct = Math.max(0, (info.pay / total) * 100);
    const devPct = Math.max(0, ((info.dev + Math.max(0, tm.fees)) / total) * 100);
    const freePct = info.free > 0 ? (info.free / total) * 100 : 0;
    const overPct = info.free < 0 ? Math.min(100, (-info.free / total) * 100) : 0;

    const barHtml =
      '<div class="payBarWrap"><div class="payBar" title="預算分配比例">' +
      '<div class="paySeg roster" style="width:' + payPct.toFixed(1) + '%"></div>' +
      '<div class="paySeg dev" style="width:' + devPct.toFixed(1) + '%"></div>' +
      (freePct > 0
        ? '<div class="paySeg free" style="width:' + freePct.toFixed(1) + '%"></div>'
        : '<div class="paySeg over" style="width:' + overPct.toFixed(1) + '%"></div>') +
      '</div><div class="payLegend">' +
      '<span><i style="background:var(--navy)"></i>薪資 ' + Math.round((info.pay / Math.max(1, info.budget)) * 100) + '%</span>' +
      '<span><i style="background:var(--gold)"></i>養成/選秀</span>' +
      (info.free >= 0
        ? '<span><i style="background:var(--ivy)"></i>餘額 ' + short(info.free) + '</span>'
        : '<span><i style="background:var(--crimson)"></i>超支 ' + short(-info.free) + '</span>') +
      '</div></div>';

    const btnEl = opsPanel.querySelector('button');
    if (btnEl) btnEl.insertAdjacentHTML('beforebegin', barHtml);
  }

  // ── Interactive Season Trajectory Chart on 戰績與賽程 ────────────────
  function mountSeasonChart() {
    if (!w || view !== 'stand') return;
    const org = $('orgview');
    if (!org) return;
    org.querySelector('#seasonChart')?.remove();

    const s = selectedSeason();
    const club = boardClub || w.me;
    const played = (s?.results || []).filter((g) => g.pair.includes(club));
    const recEl = org.querySelector('.rec6');
    const target = recEl || org.querySelector('.report6');
    if (!target) return;
    const insertPos = recEl ? 'afterend' : 'beforebegin';

    if (!played.length) {
      target.insertAdjacentHTML(
        insertPos,
        '<section class="chartCard" id="seasonChart"><div class="chartHead"><div><span class="head">SEASON TRAJECTORY</span><h3>' +
          s.year +
          ' ' +
          esc(code(club)) +
          ' 勝場差走勢圖</h3></div></div><div class="chartEmpty"><span>球季尚未開打，推進日程後將即時繪製本季相對於五成勝率（.500）的逐場走勢圖。</span>' +
          (!winter() && !october() && club === w.me ? '<button type="button" class="go" data-ix-cmd="week">推進 7 天開季</button>' : '') +
          '</div></section>',
      );
      return;
    }

    let wins = 0;
    let losses = 0;
    const points = played.map((g, idx) => {
      const side = g.pair.indexOf(club);
      const win = g.score[side] > g.score[1 - side];
      if (win) wins++;
      else losses++;
      return {
        idx: idx + 1,
        diff: wins - losses,
        w: wins,
        l: losses,
        win,
        date: O.date(s.year, g.day).slice(5),
        opp: code(g.pair[1 - side]),
        score: g.score[side] + '–' + g.score[1 - side],
      };
    });

    const W = 1080;
    const H = 175;
    const padL = 36;
    const padR = 16;
    const padT = 16;
    const padB = 22;
    const maxAbs = Math.max(4, ...points.map((p) => Math.abs(p.diff)));
    const xFor = (i) => padL + (points.length <= 1 ? (W - padL - padR) / 2 : (i / (points.length - 1)) * (W - padL - padR));
    const yFor = (diff) => padT + ((maxAbs - diff) / (2 * maxAbs)) * (H - padT - padB);
    const y0 = yFor(0);

    const coords = points.map((p, i) => [xFor(i), yFor(p.diff)]);
    const linePath = coords.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
    const areaPath =
      linePath +
      ' L' +
      coords[coords.length - 1][0].toFixed(1) +
      ',' +
      y0.toFixed(1) +
      ' L' +
      coords[0][0].toFixed(1) +
      ',' +
      y0.toFixed(1) +
      ' Z';

    const last = points[points.length - 1];
    const strokeCol = last.diff >= 0 ? '#146c53' : '#af3025';
    const fillCol = last.diff >= 0 ? 'rgba(20,108,83,0.16)' : 'rgba(175,48,37,0.14)';

    target.insertAdjacentHTML(
      insertPos,
      '<section class="chartCard" id="seasonChart">' +
        '<div class="chartHead"><div><span class="head">SEASON TRAJECTORY · .500 BASELINE</span><h3>' +
        s.year +
        ' ' +
        esc(code(club)) +
        ' 勝場差走勢（已賽 ' +
        points.length +
        ' 場）</h3></div><div class="chartReadout" id="chartReadout">最新：' +
        last.date +
        ' ' +
        (last.win ? '勝' : '敗') +
        ' ' +
        last.opp +
        '（' +
        last.score +
        '）· ' +
        last.w +
        '–' +
        last.l +
        '（' +
        (last.diff > 0 ? '+' : '') +
        last.diff +
        '）</div></div>' +
        '<div class="chartSvgWrap"><svg viewBox="0 0 ' +
        W +
        ' ' +
        H +
        '" id="trajSvg">' +
        '<line x1="' + padL + '" y1="' + y0.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + y0.toFixed(1) + '" stroke="rgba(19,35,52,0.28)" stroke-dasharray="4 4"/>' +
        '<text x="' + (padL - 6) + '" y="' + (padT + 4) + '" text-anchor="end" font-size="10.5" fill="#617383">+' + maxAbs + '</text>' +
        '<text x="' + (padL - 6) + '" y="' + (y0 + 3).toFixed(1) + '" text-anchor="end" font-size="10.5" font-weight="700" fill="#35495c">.500</text>' +
        '<text x="' + (padL - 6) + '" y="' + (H - padB + 4) + '" text-anchor="end" font-size="10.5" fill="#617383">−' + maxAbs + '</text>' +
        '<path d="' + areaPath + '" fill="' + fillCol + '"/>' +
        '<path d="' + linePath + '" fill="none" stroke="' + strokeCol + '" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<line id="trajGuide" x1="0" y1="' + padT + '" x2="0" y2="' + (H - padB) + '" stroke="rgba(15,34,54,0.22)" stroke-width="1" visibility="hidden"/>' +
        '<circle id="trajDot" cx="' + coords[coords.length - 1][0].toFixed(1) + '" cy="' + coords[coords.length - 1][1].toFixed(1) + '" r="4.5" fill="' + strokeCol + '" stroke="#ffffff" stroke-width="2"/>' +
        '</svg></div></section>',
    );

    const svg = $('trajSvg');
    const readout = $('chartReadout');
    const dot = $('trajDot');
    const guide = $('trajGuide');
    if (!svg || !readout || !dot || !guide) return;

    const updateAt = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((clientX - rect.left) / Math.max(1, rect.width)) * W;
      const frac = Math.max(0, Math.min(1, (relX - padL) / Math.max(1, W - padL - padR)));
      const idx = Math.round(frac * (points.length - 1));
      const pt = points[idx];
      const [cx, cy] = coords[idx];
      dot.setAttribute('cx', cx.toFixed(1));
      dot.setAttribute('cy', cy.toFixed(1));
      dot.setAttribute('fill', pt.win ? '#146c53' : '#af3025');
      guide.setAttribute('x1', cx.toFixed(1));
      guide.setAttribute('x2', cx.toFixed(1));
      guide.setAttribute('visibility', 'visible');
      readout.textContent =
        '第 ' +
        pt.idx +
        ' 場 · ' +
        pt.date +
        ' ' +
        (pt.win ? '勝' : '敗') +
        ' ' +
        pt.opp +
        '（' +
        pt.score +
        '）· ' +
        pt.w +
        '–' +
        pt.l +
        '（' +
        (pt.diff > 0 ? '+' : '') +
        pt.diff +
        '）';
    };

    svg.addEventListener('pointermove', (e) => updateAt(e.clientX));
    svg.addEventListener('pointerleave', () => {
      guide.setAttribute('visibility', 'hidden');
    });
  }

  // ── Master Render Hook ───────────────────────────────────────────────
  function onRender() {
    hideHoverCard();
    mountAudioToggle();
    detectEvents();
    renderWire();
    applyKpiDeltas();
    mountDiamond();
    enhanceSidebar();
    mountSeasonChart();
  }

  // ── Delegated Interactive Event Listeners ────────────────────────────
  document.addEventListener('click', (e) => {
    hideHoverCard();
    const ixCmd = e.target.closest('[data-ix-cmd]');
    if (ixCmd) {
      const c = ixCmd.dataset.ixCmd;
      const box = ixCmd.dataset.ix === 'dismiss-parent' ? ixCmd.closest('.ixToast, .gmAlert') : null;
      if (box) box.remove();
      try {
        cmd(c);
      } catch (err) {
        problem(err);
      }
      return;
    }
    const ix = e.target.closest('[data-ix]');
    if (!ix) return;
    const act = ix.dataset.ix;
    if (act === 'wire-prev' || act === 'wire-next') {
      if (!wireItems.length) return;
      wireIdx = (wireIdx + (act === 'wire-next' ? 1 : -1) + wireItems.length) % wireItems.length;
      drawWireSlide();
      playSound('click');
    } else if (act === 'dismiss-parent') {
      const box = ix.closest('.ixToast, .gmAlert');
      if (box) box.remove();
    } else if (act === 'toggle-roster-diamond') {
      rosterDiamondOpen = !rosterDiamondOpen;
      playSound('click');
      mountDiamond();
    } else if (act === 'diamond-pos') {
      selectedPos = ix.dataset.pos;
      playSound('click');
      const mode = ix.dataset.mode || 'field';
      const card = $('diamondCard');
      if (card) card.outerHTML = buildDiamondHtml(mode);
    } else if (act === 'radar-mode' || act === 'radar-role') {
      if (!modalPlayer) return;
      if (act === 'radar-mode') radarMode = ix.dataset.val;
      else radarRole = ix.dataset.val;
      playSound('click');
      const card = $('playerRadarCard');
      if (card) card.outerHTML = renderRadarCardHtml(modalPlayer);
    } else if (act === 'focus-slot') {
      const pos = ix.dataset.pos;
      const selEl =
        document.querySelector('#fieldBoard select[data-field="' + pos + '"]') ||
        document.querySelector('#fieldBoard select[data-current="' + pos + '"]');
      if (selEl) {
        const lbl = selEl.closest('label') || selEl;
        lbl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        lbl.classList.remove('fieldPulse');
        void lbl.offsetWidth;
        lbl.classList.add('fieldPulse');
        selEl.focus({ preventScroll: true });
        playSound('click');
      }
    }
  });

  // Live-sync SVG Baseball Diamond whenever user edits any starter <select>
  document.addEventListener('change', (e) => {
    if (view === 'field' && (e.target.dataset.field || e.target.dataset.current)) {
      const card = $('diamondCard');
      if (card) card.outerHTML = buildDiamondHtml('field');
      playSound('click');
    }
  });

  // Hover Quick-View Player Card (desktop fine pointer only)
  const finePointer = () => window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  function findHoveredPlayerId(target) {
    if (!target || !w || $('dlg')?.open) return null;
    const node = target.closest('tr[data-id], button[data-pid], .person9[data-c^="p"], .person28[data-c^="p"]');
    if (!node) return null;
    if (node.dataset.id) return +node.dataset.id;
    if (node.dataset.pid) return +node.dataset.pid;
    if (node.dataset.c && /^p\d+$/.test(node.dataset.c)) return +node.dataset.c.slice(1);
    return null;
  }

  document.addEventListener('mouseover', (e) => {
    if (!finePointer()) return;
    const pid = findHoveredPlayerId(e.target);
    if (!pid) {
      hideHoverCard();
      return;
    }
    if (pid === hoverPid) return;
    const p = O.by(w, pid);
    if (!p) return;
    hoverPid = pid;
    const card = ensureHoverCard();
    card.innerHTML = renderHoverCard(p);
    card.classList.add('show');
    positionHoverCard(e.clientX, e.clientY);
  });

  document.addEventListener('mouseout', (e) => {
    if (!hoverPid) return;
    if (!findHoveredPlayerId(e.relatedTarget)) hideHoverCard();
  });

  document.addEventListener('mousemove', (e) => {
    if (!hoverPid || !hoverEl) return;
    const pid = findHoveredPlayerId(e.target);
    if (!pid) {
      hideHoverCard();
      return;
    }
    positionHoverCard(e.clientX, e.clientY);
  });

  document.addEventListener('scroll', hideHoverCard, true);

  // Wrap global hooks non-invasively
  if (typeof window.render === 'function') {
    const origRender = window.render;
    window.render = function (...args) {
      const out = origRender.apply(this, args);
      try {
        onRender();
      } catch (err) {
        console.error('[Interactive.render]', err);
      }
      return out;
    };
  }

  if (typeof window.renderSeason === 'function') {
    const origRenderSeason = window.renderSeason;
    window.renderSeason = function (...args) {
      const out = origRenderSeason.apply(this, args);
      try {
        mountSeasonChart();
      } catch (err) {
        console.error('[Interactive.renderSeason]', err);
      }
      return out;
    };
  }

  if (typeof window.draw === 'function') {
    const origDraw = window.draw;
    window.draw = function (...args) {
      const out = origDraw.apply(this, args);
      try {
        mountDiamond();
      } catch (err) {
        console.error('[Interactive.draw]', err);
      }
      return out;
    };
  }

  if (typeof window.player === 'function') {
    const origPlayer = window.player;
    window.player = function (p, ...rest) {
      const out = origPlayer.call(this, p, ...rest);
      try {
        enhancePlayerModal(p);
      } catch (err) {
        console.error('[Interactive.player]', err);
      }
      return out;
    };
  }

  return { playSound, pushToast, showMajorAlert };
})();
