/* 夜航电台 · 界面渲染与交互
 * 负责：调音台推子（大类型推子 / 小通道推子 / 水平增益推子）、电平表、热键墙、待播队列、
 *       音乐库、大时钟、进度条拖拽、序列锁定、时间设置弹窗、提示
 */
(function () {
  'use strict';

  const FM = window.FM;
  const util = FM.audioUtil;
  const CATS = FM.CATEGORIES;
  const $ = (id) => document.getElementById(id);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const pad2 = (n) => String(n).padStart(2, '0');
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtTime = (sec) => {
    if (!isFinite(sec) || sec < 0) sec = 0;
    const s = Math.floor(sec + 0.0001);
    return Math.floor(s / 60) + ':' + pad2(s % 60);
  };

  FM.util = { clamp, pad2, esc, fmtTime };

  let handlers = {};
  const faderRefs = {};       // 'mic' | 'pc' | 'cart' | 'master' | 'cat:<key>' | 'gain:mic'
  let micState = 'pending';   // 'pending' | 'connected' | 'failed'
  let musicList = [];
  let musicQuery = '';
  let masterMeter = null;
  let micMeter = null;
  let clipUntil = 0;
  const miniSegs = {};        // 通道 id → 8 段方块 LED

  let nowDuration = 0;
  let seeking = false;
  let seekPreview = null;
  let lastHour = 0;

  /* ================= 推子 ================= */

  function createFader(opts) {
    const el = document.createElement('div');
    el.className = 'fader' + (opts.big ? ' big' : '') + (opts.horizontal ? ' h' : '');
    el.tabIndex = 0;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', opts.ariaLabel);
    el.setAttribute('aria-valuemin', '0');
    el.setAttribute('aria-valuemax', '100');
    el.title = '拖动调节 · 滚轮微调 · 双击归零（0 dB）';
    if (opts.kind === 'cat') el.dataset.catFader = opts.id;
    else if (opts.kind === 'gain') el.dataset.gainFader = opts.id;
    else el.dataset.fader = opts.id;
    el.innerHTML =
      '<div class="fader-slot"></div><div class="fader-cap"></div>' +
      (opts.horizontal ? '' : '<div class="fader-zero"></div>');

    const resetValue = opts.reset == null ? 0.75 : opts.reset;   // 0 dB
    let value = opts.value;

    function apply(v, fire) {
      value = clamp(v, 0, 1);
      el.style.setProperty('--pos', value.toFixed(4));
      el.setAttribute('aria-valuenow', String(Math.round(value * 100)));
      if (fire) onFaderChange(opts.kind, opts.id, value);
    }

    function posFromEvent(e) {
      const r = el.getBoundingClientRect();
      if (opts.horizontal) {
        const capW = parseFloat(getComputedStyle(el).getPropertyValue('--cap-w')) || 18;
        const usable = Math.max(1, r.width - capW);
        const x = e.clientX - r.left - capW / 2;
        return clamp(x / usable, 0, 1);
      }
      const capH = parseFloat(getComputedStyle(el).getPropertyValue('--cap-h')) || 20;
      const usable = Math.max(1, r.height - capH);
      const y = e.clientY - r.top - capH / 2;
      return clamp(1 - y / usable, 0, 1);
    }

    let dragging = false;

    /* 序列锁定期间，类型推子由系统驱动，禁止手动操作 */
    function blocked() {
      return opts.kind === 'cat' && document.body.classList.contains('is-locked');
    }

    el.addEventListener('pointerdown', (e) => {
      if (blocked()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      el.focus({ preventScroll: true });
      dragging = true;
      el.classList.add('active');
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      apply(posFromEvent(e), true);
    });
    el.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      apply(posFromEvent(e), true);
    });
    const endDrag = (e) => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('active');
      try { el.releasePointerCapture(e.pointerId); } catch (err) {}
    };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);

    /* 双击推子帽：该推子归零（0 dB） */
    el.addEventListener('dblclick', (e) => {
      if (blocked()) return;
      e.preventDefault();
      apply(resetValue, true);
    });

    el.addEventListener('wheel', (e) => {
      if (blocked()) return;
      e.preventDefault();
      const step = e.shiftKey ? 0.01 : 0.02;
      apply(value + (e.deltaY < 0 ? step : -step), true);
    }, { passive: false });

    el.addEventListener('keydown', (e) => {
      if (blocked()) return;
      let handled = true;
      const step = e.shiftKey ? 0.1 : 0.02;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') apply(value + step, true);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') apply(value - step, true);
      else if (e.key === 'PageUp') apply(value + 0.1, true);
      else if (e.key === 'PageDown') apply(value - 0.1, true);
      else if (e.key === 'Home') apply(0, true);
      else if (e.key === 'End') apply(1, true);
      else if (e.key === 'Enter') apply(resetValue, true);
      else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopPropagation();
      }
    });

    apply(value, false);
    return {
      el,
      get value() { return value; },
      set(v, fire) { apply(v, !!fire); },
    };
  }

  function onFaderChange(kind, id, value) {
    if (kind === 'ch') {
      updateChannelDisplay(id, value);
      if (handlers.onFader) handlers.onFader(id, value);
    } else if (kind === 'gain') {
      const db = value * FM.MIC_GAIN_RANGE[1];
      const valEl = $('gainVal');
      if (valEl) valEl.textContent = (db > 0.05 ? '+' : '') + db.toFixed(1) + ' dB';
      if (handlers.onMicKnob) handlers.onMicKnob(db);
    } else {
      const db = util.faderToDb(value);
      const dbEl = document.querySelector('[data-cat-db="' + id + '"]');
      if (dbEl) {
        dbEl.textContent = util.formatDb(db);
        dbEl.classList.toggle('off', db === -Infinity);
      }
      if (handlers.onCatFader) handlers.onCatFader(id, value);
    }
  }

  function updateChannelDisplay(id, pos) {
    const db = util.faderToDb(pos);
    const dbEl = document.querySelector('[data-db="' + id + '"]');
    if (dbEl) {
      dbEl.textContent = util.formatDb(db) + ' dB';
      dbEl.classList.toggle('off', db === -Infinity);
    }
    const wrap = document.querySelector('.channel[data-ch="' + id + '"]');
    if (!wrap) return;
    const lampText = wrap.querySelector('.ch-lamp-text');
    if (id === 'mic' && micState !== 'connected') {
      wrap.classList.remove('is-on');
      wrap.classList.add('is-muted');
      lampText.textContent = micState === 'pending' ? '连接中' : '未连接';
    } else if (pos > 0.02) {
      wrap.classList.add('is-on');
      wrap.classList.remove('is-muted');
      lampText.textContent = '通道开';
    } else {
      wrap.classList.remove('is-on', 'is-muted');
      lampText.textContent = '通道关';
    }
  }

  /* ================= LED 电平表 ================= */

  const peakToDb = (p) => (p > 0 ? 20 * Math.log10(p) : -Infinity);

  class LedMeter {
    constructor(canvas, opts) {
      opts = opts || {};
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.rows = opts.rows || 2;
      this.minDb = -30;
      this.maxDb = 3;
      this.segH = opts.segH || 10;
      this.gap = 3;
      this.labelH = 13;
      this.pad = 2;
      this.placeholder = opts.placeholder || '';
      this.w = 0;
      this.h = 0;
      this.n = 0;
      this.segW = 0;
      this.disp = new Array(this.rows).fill(-Infinity);
      this.hold = new Array(this.rows).fill(-Infinity);
      this.holdUntil = new Array(this.rows).fill(0);
      this.connected = true;
      this.lastT = performance.now();
      this.labels = [-30, -20, -10, -6, -3, 0, 3];
    }

    resize() {
      const cssW = Math.max(140, this.canvas.clientWidth || 320);
      const cssH = this.pad * 2 + this.rows * this.segH + (this.rows - 1) * this.gap + this.labelH;
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.canvas.style.height = cssH + 'px';
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.w = cssW;
      this.h = cssH;
      const avail = cssW - this.pad * 2;
      this.n = Math.max(18, Math.floor(avail / 9));
      this.segW = (avail - (this.n - 1) * 2) / this.n;
      this.draw();
    }

    segDb(i) {
      return this.minDb + (this.maxDb - this.minDb) * (i + 0.5) / this.n;
    }

    colorFor(i) {
      const db = this.segDb(i);
      if (db >= -3) return '#ff3b30';
      if (db >= -12) return '#ffd60a';
      return '#2fd158';
    }

    setLevels(dbs, connected) {
      this.connected = connected !== false;
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastT) / 1000);
      this.lastT = now;
      for (let r = 0; r < this.rows; r++) {
        const target = dbs[r] == null ? -Infinity : dbs[r];
        const decayed = this.disp[r] - 26 * dt;
        this.disp[r] = target > decayed ? target : decayed;
        if (this.disp[r] < -60) this.disp[r] = -Infinity;
        if (target >= this.hold[r]) {
          this.hold[r] = target;
          this.holdUntil[r] = now + 900;
        } else if (now > this.holdUntil[r]) {
          this.hold[r] = Math.max(target, this.hold[r] - 18 * dt);
        }
        if (this.hold[r] < -60) this.hold[r] = -Infinity;
      }
      this.draw();
    }

    litCount(db) {
      if (!isFinite(db)) return 0;
      return clamp(Math.ceil((db - this.minDb) / (this.maxDb - this.minDb) * this.n), 0, this.n);
    }

    draw() {
      const ctx = this.ctx;
      if (!ctx || !this.w) return;
      ctx.clearRect(0, 0, this.w, this.h);
      const totalW = this.n * this.segW + (this.n - 1) * 2;

      const showPlaceholder = !this.connected && !!this.placeholder;
      for (let r = 0; r < this.rows && !showPlaceholder; r++) {
        const y = this.pad + r * (this.segH + this.gap);
        const lit = this.litCount(this.disp[r]);
        const holdLit = this.litCount(this.hold[r]);
        for (let i = 0; i < this.n; i++) {
          const x = this.pad + i * (this.segW + 2);
          ctx.fillStyle = i < lit ? this.colorFor(i) : '#2a2a2a';
          ctx.fillRect(x, y, this.segW, this.segH);
          if (i < holdLit && i >= lit) {
            ctx.fillStyle = this.colorFor(i);
            ctx.globalAlpha = 0.85;
            ctx.fillRect(x, y, this.segW, this.segH);
            ctx.globalAlpha = 1;
          }
        }
      }

      if (showPlaceholder) {
        ctx.fillStyle = '#606060';
        ctx.font = '11px "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.placeholder, this.w / 2, this.pad + (this.rows * this.segH + (this.rows - 1) * this.gap) / 2);
      }

      ctx.fillStyle = '#666';
      ctx.font = '9px "SF Mono", Menlo, Consolas, monospace';
      ctx.textBaseline = 'alphabetic';
      this.labels.forEach((db) => {
        const x = this.pad + (db - this.minDb) / (this.maxDb - this.minDb) * totalW;
        ctx.textAlign = db >= 3 ? 'right' : (db <= -30 ? 'left' : 'center');
        ctx.fillText(String(db > 0 ? '+' + db : db), clamp(x, 0, this.w), this.h - 2);
      });
    }
  }

  /* ================= 初始化 ================= */

  const MINI_COLORS = ['#35d06a', '#35d06a', '#35d06a', '#35d06a', '#35d06a', '#ffd60a', '#ffd60a', '#ff3b30'];

  function buildMiniMeter(el) {
    const segs = [];
    MINI_COLORS.forEach((c) => {
      const s = document.createElement('i');
      s.className = 'seg';
      s.style.setProperty('--c', c);
      el.appendChild(s);
      segs.push(s);
    });
    return segs;
  }

  function init(h) {
    handlers = h || {};

    /* 通道推子（辅推子，小一号） */
    const channelsEl = $('channels');
    FM.CHANNELS.forEach((ch) => {
      const wrap = document.createElement('div');
      wrap.className = 'channel';
      wrap.dataset.ch = ch.id;
      wrap.innerHTML =
        '<div class="ch-head"><div class="ch-name">' + ch.label + '</div><div class="ch-sub">' + ch.sub + '</div></div>' +
        '<div class="ch-lamp" data-lamp="' + ch.id + '"><i></i><span class="ch-lamp-text">通道关</span></div>' +
        '<div class="ch-body">' +
          '<div class="ch-meter" data-meter="' + ch.id + '"></div>' +
        '</div>' +
        '<div class="ch-db" data-db="' + ch.id + '">-∞ dB</div>';
      channelsEl.appendChild(wrap);

      const fader = createFader({
        id: ch.id,
        kind: 'ch',
        value: FM.DEFAULT_FADERS[ch.id],
        ariaLabel: ch.label + ' 推子',
        reset: 0.75,
      });
      const body = wrap.querySelector('.ch-body');
      body.insertBefore(fader.el, body.firstChild);
      faderRefs[ch.id] = fader;
      miniSegs[ch.id] = buildMiniMeter(wrap.querySelector('.ch-meter'));
    });

    /* 话筒增益（水平小推子） */
    const gainSlot = $('gainFaderSlot');
    if (gainSlot) {
      const gainFader = createFader({
        id: 'mic',
        kind: 'gain',
        horizontal: true,
        value: FM.DEFAULT_MIC_GAIN_DB / FM.MIC_GAIN_RANGE[1],
        ariaLabel: '话筒增益',
        reset: 0,
      });
      gainSlot.appendChild(gainFader.el);
      faderRefs['gain:mic'] = gainFader;
    }

    /* 话筒通道「未连接」可点击重试 */
    const micLamp = document.querySelector('[data-lamp="mic"]');
    if (micLamp) {
      micLamp.style.cursor = 'pointer';
      micLamp.title = '点击重新连接麦克风';
      micLamp.addEventListener('click', () => {
        if (micState !== 'connected' && handlers.onMicRetry) handlers.onMicRetry();
      });
    }

    /* 类型推子（主推子，放大） */
    const catEl = $('catFaders');
    Object.keys(CATS).forEach((cat) => {
      const info = CATS[cat];
      const wrap = document.createElement('div');
      wrap.className = 'cat-fader';
      wrap.style.setProperty('--cat', info.color);
      wrap.innerHTML =
        '<div class="cat-name">' + info.label + '</div>' +
        '<div class="cat-db" data-cat-db="' + cat + '">0.0</div>';
      const fader = createFader({
        id: cat,
        kind: 'cat',
        big: true,
        value: FM.DEFAULT_FADERS.cats[cat],
        ariaLabel: info.label + ' 类型推子',
        reset: 0.75,
      });
      wrap.insertBefore(fader.el, wrap.querySelector('.cat-db'));
      catEl.appendChild(wrap);
      faderRefs['cat:' + cat] = fader;
    });

    /* 电平表 */
    masterMeter = new LedMeter($('masterMeter'), { rows: 2, segH: 10 });
    micMeter = new LedMeter($('micMeter'), { rows: 1, segH: 10, placeholder: '正在连接麦克风' });

    /* 热键墙：点卡片叠加播出；「＋」入队；播放中变成「■」可切掉 */
    $('hotkeys').addEventListener('click', (e) => {
      const card = e.target.closest('.hotkey');
      if (!card) return;
      const btn = e.target.closest('.hk-plus');
      if (btn) {
        if (btn.dataset.act === 'cut') {
          if (handlers.onHotkeyCut) handlers.onHotkeyCut(card.dataset.id);
        } else if (handlers.onHotkeyQueue) {
          handlers.onHotkeyQueue(card.dataset.id);
        }
        return;
      }
      if (handlers.onHotkey) handlers.onHotkey(card.dataset.id);
    });

    /* 队列：▶ 立即播 / ↑ ↓ / × */
    $('queueList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const item = btn.closest('.q-item');
      if (!item) return;
      if (handlers.onQueueAct) handlers.onQueueAct(Number(item.dataset.idx), btn.dataset.act);
    });
    $('clearQueueBtn').addEventListener('click', () => {
      if (handlers.onClearQueue) handlers.onClearQueue();
    });

    /* 切歌按钮 */
    $('cutBtn').addEventListener('click', () => {
      if (handlers.onCut) handlers.onCut();
    });

    /* 进度条拖拽跳转 */
    const bar = $('nowBar');
    if (bar) {
      const fracFromEvent = (e) => {
        const r = bar.getBoundingClientRect();
        return clamp((e.clientX - r.left) / Math.max(1, r.width), 0, 1);
      };
      let dragBar = false;
      bar.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (document.body.classList.contains('is-locked')) return;
        e.preventDefault();
        dragBar = true;
        bar.classList.add('dragging');
        try { bar.setPointerCapture(e.pointerId); } catch (err) {}
        seeking = true;
        seekPreview = fracFromEvent(e);
        applySeekPreview();
      });
      bar.addEventListener('pointermove', (e) => {
        if (!dragBar) return;
        seekPreview = fracFromEvent(e);
        applySeekPreview();
      });
      const endSeek = (e) => {
        if (!dragBar) return;
        dragBar = false;
        bar.classList.remove('dragging');
        try { bar.releasePointerCapture(e.pointerId); } catch (err) {}
        const frac = seekPreview == null ? 0 : seekPreview;
        seeking = false;
        seekPreview = null;
        if (handlers.onSeek) handlers.onSeek(frac);
      };
      bar.addEventListener('pointerup', endSeek);
      bar.addEventListener('pointercancel', endSeek);
    }

    /* 音乐库 */
    $('libraryList').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-act]');
      if (!btn) return;
      const item = btn.closest('.lib-item');
      if (!item) return;
      if (handlers.onLibraryAct) handlers.onLibraryAct(item.dataset.id, btn.dataset.act);
    });
    $('pickFolderBtn').addEventListener('click', () => {
      if (handlers.onPickFolder) handlers.onPickFolder();
    });
    $('pickFilesBtn').addEventListener('click', () => {
      if (handlers.onPickFiles) handlers.onPickFiles();
    });
    $('folderInput').addEventListener('change', (e) => {
      const files = e.target.files;
      if (files && files.length && handlers.onFiles) handlers.onFiles(files, 'folder');
      e.target.value = '';
    });
    $('filesInput').addEventListener('change', (e) => {
      const files = e.target.files;
      if (files && files.length && handlers.onFiles) handlers.onFiles(files, 'files');
      e.target.value = '';
    });
    $('musicSearch').addEventListener('input', (e) => {
      musicQuery = e.target.value;
      if (handlers.onSearch) handlers.onSearch(musicQuery);
    });

    /* 电台设置弹窗 */
    $('settingsBtn').addEventListener('click', () => {
      if (handlers.onOpenSettings) handlers.onOpenSettings();
    });
    $('settingsClose').addEventListener('click', closeSettings);
    $('settingsCancel').addEventListener('click', closeSettings);
    $('settingsReset').addEventListener('click', () => {
      fillSettingsForm(FM.DEFAULT_SETTINGS);
    });
    $('settingsSave').addEventListener('click', () => {
      const s = {
        stationName: $('setStation').value.trim() || FM.DEFAULT_SETTINGS.stationName,
        frequency: $('setFreq').value.trim() || FM.DEFAULT_SETTINGS.frequency,
        callsign: $('setCallsign').value.trim(),
        hostName: $('setHost').value.trim(),
        showName: $('setShow').value.trim(),
      };
      if (handlers.onSaveSettings) handlers.onSaveSettings(s);
    });
    $('settingsModal').addEventListener('click', (e) => {
      if (e.target === $('settingsModal')) closeSettings();
    });

    /* 时间设置弹窗 */
    $('timeBtn').addEventListener('click', () => {
      if (handlers.onOpenTime) handlers.onOpenTime();
    });
    $('timeClose').addEventListener('click', closeTimeModal);
    $('timeCancel').addEventListener('click', closeTimeModal);
    $('timeModal').addEventListener('click', (e) => {
      if (e.target === $('timeModal')) closeTimeModal();
    });
    $('virtJump29').addEventListener('click', () => {
      $('virtToggle').checked = true;
      $('virtTime').value = pad2(lastHour) + ':29:38';
    });
    $('virtJump59').addEventListener('click', () => {
      $('virtToggle').checked = true;
      $('virtTime').value = pad2(lastHour) + ':59:38';
    });
    $('timeApply').addEventListener('click', () => {
      const info = { enabled: $('virtToggle').checked, time: $('virtTime').value };
      if (handlers.onApplyTime) handlers.onApplyTime(info);
    });

    const loaderRetry = $('loaderRetry');
    if (loaderRetry) loaderRetry.addEventListener('click', () => location.reload());

    window.addEventListener('resize', resizeMeters);
  }

  function resizeMeters() {
    if (masterMeter) masterMeter.resize();
    if (micMeter) micMeter.resize();
  }

  /* ================= 显示更新 ================= */

  function setFader(id, pos, fire) {
    const ref = faderRefs[id];
    if (ref) ref.set(pos, fire !== false);
  }

  function setCatFader(cat, pos, fire) {
    const ref = faderRefs['cat:' + cat];
    if (!ref) return;
    ref.set(pos, fire !== false);
    if (fire === false) {
      const db = util.faderToDb(ref.value);
      const dbEl = document.querySelector('[data-cat-db="' + cat + '"]');
      if (dbEl) {
        dbEl.textContent = util.formatDb(db);
        dbEl.classList.toggle('off', db === -Infinity);
      }
    }
  }

  function setGain(db, fire) {
    const ref = faderRefs['gain:mic'];
    if (ref) ref.set(db / FM.MIC_GAIN_RANGE[1], fire !== false);
  }

  function setMicState(s) {
    micState = s;
    if (micMeter) micMeter.placeholder = s === 'pending' ? '正在连接麦克风' : '未连接麦克风';
    updateChannelDisplay('mic', faderRefs.mic ? faderRefs.mic.value : 0);
  }

  function setSoundRunning(running) {
    $('soundHint').classList.toggle('hidden', !!running);
  }

  function setVirtual(on) {
    $('virtBadge').classList.toggle('hidden', !on);
    $('timeBtn').classList.toggle('on', !!on);
  }

  function setLocked(locked, text) {
    document.body.classList.toggle('is-locked', !!locked);
    const banner = $('lockBanner');
    if (locked) {
      $('lockText').textContent = text || '整点序列进行中 · 所有点播已锁定';
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function applySettings(s) {
    const showLine = () => {
      const parts = [];
      if (s.callsign) parts.push('呼号 ' + s.callsign);
      if (s.hostName) parts.push('主播 ' + s.hostName);
      if (s.showName) parts.push('《' + s.showName + '》');
      return parts.join(' · ');
    };
    $('brandFreq').textContent = s.frequency || '';
    $('brandStation').textContent = s.stationName || '';
    $('brandShow').textContent = showLine();
    document.title = (s.stationName || '电台') + ' · 直播间';
    const lf = $('loaderFreq');
    const ls = $('loaderStation');
    if (lf) lf.textContent = s.frequency || '';
    if (ls) ls.textContent = (s.stationName || '') + ' · 直播间';
  }

  function fillSettingsForm(s) {
    $('setStation').value = s.stationName || '';
    $('setFreq').value = s.frequency || '';
    $('setCallsign').value = s.callsign || '';
    $('setHost').value = s.hostName || '';
    $('setShow').value = s.showName || '';
  }

  function openSettings(s) {
    fillSettingsForm(s);
    $('settingsModal').classList.remove('hidden');
    $('setStation').focus();
  }

  function closeSettings() {
    $('settingsModal').classList.add('hidden');
  }

  function openTimeModal(info) {
    $('virtToggle').checked = !!(info && info.enabled);
    $('virtTime').value = (info && info.timeStr) || '';
    $('timeModal').classList.remove('hidden');
  }

  function closeTimeModal() {
    $('timeModal').classList.add('hidden');
  }

  function isModalOpen() {
    return !$('settingsModal').classList.contains('hidden') || !$('timeModal').classList.contains('hidden');
  }

  /* seq: { nextAt: 时间戳, locked: bool } */
  function updateClock(now, startedAt, seq) {
    lastHour = now.getHours();
    $('clock').textContent = pad2(now.getHours()) + ':' + pad2(now.getMinutes()) + ':' + pad2(now.getSeconds());
    const week = ['日', '一', '二', '三', '四', '五', '六'][now.getDay()];
    $('clockDate').textContent = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + ' 周' + week;

    const b = $('seqCountdown');
    const label = $('seqLabel');
    if (seq && seq.locked) {
      b.textContent = '进行中';
      b.classList.add('soon');
    } else if (seq && seq.nextAt) {
      const left = Math.max(0, Math.floor((seq.nextAt - now.getTime()) / 1000));
      b.textContent = pad2(Math.floor(left / 60)) + ':' + pad2(left % 60);
      b.classList.toggle('soon', left <= 10);
      if (label) label.textContent = new Date(seq.nextAt).getMinutes() === 29 ? '半点序列' : '整点序列';
    }

    if (startedAt) {
      const el = Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
      $('onairTime').textContent = pad2(Math.floor(el / 3600)) + ':' + pad2(Math.floor(el / 60) % 60) + ':' + pad2(el % 60);
    }
  }

  function renderHotkeys(elements) {
    $('hotkeys').innerHTML = elements.map((el, i) => {
      const cat = CATS[el.cat] || { label: '', color: '#888' };
      return '<div class="hotkey" data-id="' + el.id + '" style="--cat:' + cat.color + '">' +
        '<span class="hk-key">' + (FM.HOTKEY_LABELS[i] || '') + '</span>' +
        '<span class="hk-main">' +
          '<span class="hk-title">' + esc(el.title) + '</span>' +
          '<span class="hk-meta"><i class="hk-cat">' + cat.label + '</i><span>' + fmtTime(el.duration) + '</span></span>' +
        '</span>' +
        '<button class="hk-plus" data-act="queue" title="加入待播队列">＋</button>' +
        '<span class="hk-progress"></span>' +
      '</div>';
    }).join('');
  }

  function flashHotkey(id) {
    const el = document.querySelector('.hotkey[data-id="' + id + '"]');
    if (!el) return;
    el.classList.add('pressed');
    setTimeout(() => el.classList.remove('pressed'), 150);
  }

  /* ids: 正在热键通道播放的元素 id 数组（可多路同时） */
  function setHotkeyPlaying(ids) {
    const set = new Set(ids || []);
    document.querySelectorAll('.hotkey').forEach((el) => {
      const on = set.has(el.dataset.id);
      el.classList.toggle('playing', on);
      const btn = el.querySelector('.hk-plus');
      if (btn) {
        if (on) {
          btn.dataset.act = 'cut';
          btn.classList.add('cut');
          btn.textContent = '■';
          btn.title = '切掉这个（立即停止）';
        } else {
          btn.dataset.act = 'queue';
          btn.classList.remove('cut');
          btn.textContent = '＋';
          btn.title = '加入待播队列';
        }
      }
      if (!on) {
        const bar = el.querySelector('.hk-progress');
        if (bar) bar.style.width = '0%';
      }
    });
  }

  function updateHotkeyProgress(id, frac) {
    const el = document.querySelector('.hotkey[data-id="' + id + '"] .hk-progress');
    if (el) el.style.width = (clamp(frac, 0, 1) * 100).toFixed(1) + '%';
  }

  /* info: { element, sourceLabel, flag, count } | null */
  function setNow(info) {
    const idle = $('nowIdle');
    const live = $('nowLive');
    const card = $('nowCard');
    if (!info) {
      idle.classList.remove('hidden');
      live.classList.add('hidden');
      card.style.setProperty('--cat', '#333');
      nowDuration = 0;
      return;
    }
    const el = info.element;
    const cat = CATS[el.cat] || { label: '', color: '#2fd158' };
    idle.classList.add('hidden');
    live.classList.remove('hidden');
    card.style.setProperty('--cat', cat.color);
    const chip = $('nowChip');
    chip.textContent = cat.label;
    chip.style.setProperty('--cat', cat.color);
    $('nowFlag').textContent = info.flag || '正在播出';
    $('nowSource').textContent = info.sourceLabel || '';
    const multi = $('nowMulti');
    if (info.count && info.count > 1) {
      multi.textContent = '同时 ' + info.count + ' 路';
      multi.classList.remove('hidden');
    } else {
      multi.classList.add('hidden');
    }
    $('nowTitle').textContent = el.title;
    nowDuration = el.duration;
    $('nowFill').style.width = '0%';
    $('nowElapsed').textContent = '0:00';
    $('nowTotal').textContent = '共 ' + fmtTime(el.duration);
    $('nowRemain').textContent = '剩余 ' + fmtTime(el.duration);
  }

  function updateNowProgress(elapsed, duration) {
    if (seeking) return;
    nowDuration = duration;
    const frac = duration > 0 ? clamp(elapsed / duration, 0, 1) : 0;
    $('nowFill').style.width = (frac * 100).toFixed(2) + '%';
    $('nowElapsed').textContent = fmtTime(elapsed);
    $('nowRemain').textContent = '剩余 ' + fmtTime(Math.max(0, duration - elapsed));
  }

  function applySeekPreview() {
    const frac = seekPreview == null ? 0 : seekPreview;
    $('nowFill').style.width = (frac * 100).toFixed(2) + '%';
    const t = frac * nowDuration;
    $('nowElapsed').textContent = fmtTime(t);
    $('nowRemain').textContent = '剩余 ' + fmtTime(Math.max(0, nowDuration - t));
  }

  function renderQueue(queue) {
    const list = $('queueList');
    $('queueCount').textContent = String(queue.length);
    if (!queue.length) {
      list.innerHTML = '<div class="q-empty">队列是空的<br>点热键卡片上的「＋」或音乐库里的「＋」把元素排进来<br>当前一项播完会自动接下一项</div>';
      return;
    }
    list.innerHTML = queue.map((el, i) => {
      const cat = CATS[el.cat] || { label: '', color: '#888' };
      return '<div class="q-item" data-idx="' + i + '" style="--cat:' + cat.color + '">' +
        '<span class="q-idx">' + (i + 1) + '</span>' +
        '<span class="q-main">' +
          '<span class="q-title">' + esc(el.title) + '</span>' +
          '<span class="q-meta"><i class="q-cat">' + cat.label + '</i><span>' + fmtTime(el.duration) + '</span></span>' +
        '</span>' +
        '<span class="q-actions">' +
          '<button data-act="play" title="立即播放（切掉当前队列项）">▶</button>' +
          '<button data-act="up" title="上移">↑</button>' +
          '<button data-act="down" title="下移">↓</button>' +
          '<button data-act="del" title="移出队列">×</button>' +
        '</span>' +
      '</div>';
    }).join('');
  }

  function setMusic(list) {
    musicList = list || [];
    renderLibrary();
    $('musicCount').textContent = musicList.length ? musicList.length + ' 首' : '未载入';
  }

  function setLibraryProgress(text) {
    if (text == null) {
      renderLibrary();
      return;
    }
    $('libraryList').innerHTML = '<div class="lib-progress">' + esc(text) + '</div>';
  }

  function renderLibrary() {
    const list = $('libraryList');
    if (!musicList.length) {
      list.innerHTML = '<div class="lib-empty">还没有载入音乐<br>点上方「选择音乐文件夹」或「选择音乐文件」<br>文件夹只读取当前这一层，不含子文件夹</div>';
      return;
    }
    const q = musicQuery.trim().toLowerCase();
    const items = q ? musicList.filter((m) => m.title.toLowerCase().includes(q)) : musicList;
    if (!items.length) {
      list.innerHTML = '<div class="lib-empty">没有匹配「' + esc(q) + '」的歌曲</div>';
      return;
    }
    list.innerHTML = items.map((el) =>
      '<div class="lib-item" data-id="' + el.id + '">' +
        '<span class="lib-main">' +
          '<span class="lib-title" title="' + esc(el.title) + '">' + esc(el.title) + '</span>' +
          '<span class="lib-dur">' + fmtTime(el.duration) + '</span>' +
        '</span>' +
        '<button class="lib-btn" data-act="play">播放</button>' +
        '<button class="lib-btn plus" data-act="queue" title="加入待播队列">＋</button>' +
      '</div>'
    ).join('');
  }

  function updateMeters(levels, micConn) {
    if (!masterMeter) return;
    const mL = peakToDb(levels.masterL);
    const mR = peakToDb(levels.masterR);
    masterMeter.setLevels([mL, mR]);
    micMeter.setLevels([micConn ? peakToDb(levels.mic) : -Infinity], micConn);

    const peak = Math.max(levels.masterL, levels.masterR);
    const now = performance.now();
    if (peak > 1.0) clipUntil = now + 1200;
    $('clipLamp').classList.toggle('on', now < clipUntil);

    setMiniMeter('mic', levels.micPost);
    setMiniMeter('pc', levels.pc);
    setMiniMeter('cart', levels.cart);
    setMiniMeter('master', peak);
  }

  function setMiniMeter(id, peak) {
    const segs = miniSegs[id];
    if (!segs) return;
    const db = peakToDb(peak);
    const pct = isFinite(db) ? clamp((db + 40) / 43 * 100, 0, 100) : 0;
    const lit = Math.round(pct / 100 * segs.length);
    for (let i = 0; i < segs.length; i++) segs[i].classList.toggle('on', i < lit);
  }

  /* ================= 加载进度（站点自己的进度条，走完才开放主页面） ================= */

  const loader = { target: 0, shown: 0, raf: 0, completeCb: null, revealing: false };

  function loaderRender() {
    const pct = Math.round(loader.shown * 100);
    const fill = $('loaderFill');
    const pctEl = $('loaderPct');
    const el = $('loader');
    if (fill) fill.style.width = (loader.shown * 100).toFixed(2) + '%';
    if (pctEl) pctEl.textContent = pct + '%';
    if (el) el.setAttribute('aria-valuenow', String(pct));
  }

  /* 进度按帧逼近目标值：目标跳变时条也是平滑走过去的，不会一格一格闪 */
  function loaderFrame() {
    loader.raf = 0;
    const diff = loader.target - loader.shown;
    if (diff > 0) {
      loader.shown = Math.min(loader.target, loader.shown + Math.max(diff * 0.16, 0.0015));
      loaderRender();
    }
    const remain = loader.target - loader.shown;
    if (remain > 0.0002) {
      loader.raf = requestAnimationFrame(loaderFrame);
      return;
    }
    if (loader.target >= 1) {
      /* 到 100%：先钉在 1 再触发完成回调，避免浮点残差卡在 99.98% */
      if (loader.shown < 1) {
        loader.shown = 1;
        loaderRender();
      }
      if (loader.completeCb) {
        const cb = loader.completeCb;
        loader.completeCb = null;
        cb();
      }
    }
  }

  function loaderKick() {
    if (!loader.raf) loader.raf = requestAnimationFrame(loaderFrame);
  }

  function loaderStart() {
    const el = $('loader');
    if (!el) return;
    el.classList.remove('hidden', 'is-done', 'is-error');
    document.body.classList.add('is-loading');
    const app = $('app');
    if (app) app.setAttribute('inert', '');
    const hint = $('loaderHint');
    if (hint) hint.classList.remove('hidden');
    const st = $('loaderStatus');
    if (st) st.textContent = '正在启动音频引擎…';
    loader.target = 0.02;
    loader.shown = 0;
    loader.completeCb = null;
    loader.revealing = false;
    loaderRender();
    loaderKick();
  }

  function loaderSet(frac, text) {
    if (loader.revealing) return;
    const f = clamp(frac, 0, 0.97);
    if (f > loader.target) loader.target = f;
    if (text != null) {
      const st = $('loaderStatus');
      if (st) st.textContent = text;
    }
    loaderKick();
  }

  /* 进度走到 100% 后解除主页面锁定并淡出进度条，Promise 在开放的那一刻 resolve */
  function loaderComplete() {
    return new Promise((resolve) => {
      const el = $('loader');
      const app = $('app');
      const reveal = () => {
        const stDone = $('loaderStatus');
        if (stDone) stDone.textContent = '就绪 · 正在开放直播间';
        if (el) el.classList.add('is-done');
        document.body.classList.remove('is-loading');
        if (app) app.removeAttribute('inert');
        resizeMeters();
        resolve();
        if (el) setTimeout(() => el.classList.add('hidden'), 240);
      };
      if (!el) { reveal(); return; }
      const st = $('loaderStatus');
      if (st) st.textContent = '正在完成载入…';
      loader.revealing = true;
      loader.target = 1;
      loader.completeCb = reveal;
      loaderKick();
    });
  }

  function loaderError(msg) {
    const el = $('loader');
    const st = $('loaderStatus');
    if (st) st.textContent = msg || '载入失败';
    if (el) el.classList.add('is-error');
    const hint = $('loaderHint');
    if (hint) hint.classList.add('hidden');
    if (loader.raf) { cancelAnimationFrame(loader.raf); loader.raf = 0; }
    loader.completeCb = null;
    loader.revealing = true;
  }

  function toast(text, warn) {
    const box = $('toasts');
    const t = document.createElement('div');
    t.className = 'toast' + (warn ? ' warn' : '');
    t.textContent = text;
    box.appendChild(t);
    setTimeout(() => {
      t.style.transition = 'opacity .25s';
      t.style.opacity = '0';
    }, 2000);
    setTimeout(() => t.remove(), 2350);
  }

  FM.UI = {
    init,
    setFader,
    setCatFader,
    setGain,
    setMicState,
    setSoundRunning,
    setVirtual,
    setLocked,
    applySettings,
    updateClock,
    renderHotkeys,
    flashHotkey,
    setHotkeyPlaying,
    updateHotkeyProgress,
    setNow,
    updateNowProgress,
    renderQueue,
    setMusic,
    setLibraryProgress,
    updateMeters,
    loaderStart,
    loaderSet,
    loaderComplete,
    loaderError,
    toast,
    openSettings,
    closeSettings,
    openTimeModal,
    closeTimeModal,
    isModalOpen,
    resizeMeters,
  };
})();
