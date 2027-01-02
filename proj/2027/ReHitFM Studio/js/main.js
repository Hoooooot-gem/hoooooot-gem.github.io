/* 夜航电台 · 主逻辑：直接进入直播间、叠加点播、切歌、进度条跳转、待播队列、
 * 半点/整点序列（29:43、59:43）、虚拟时间、音乐库、键盘与主循环
 */
(function () {
  'use strict';

  const FM = window.FM;
  const UI = FM.UI;
  const $ = (id) => document.getElementById(id);

  const SEQ_MINUTES = [29, 59];   // 每小时 29 分（半点）、59 分（整点）
  const SEQ_SECOND = 41;          // 41 秒开始：3 秒内把类型推子拉到 -∞
  const SEQ_FADE = 3.0;           // 推子渐弱时长（秒），到 :44 立刻播「0九点」
  const SEQ_MUTE_CATS = Object.keys(FM.CATEGORIES).filter((c) => c !== 'time');   // 除报时外的所有类型推子

  /* 虚拟时间：开启后 baseMs 从 setAtMs 起按真实速率继续走 */
  const timeState = { virtual: false, baseMs: 0, setAtMs: 0 };
  function nowMs() {
    return timeState.virtual ? timeState.baseMs + (Date.now() - timeState.setAtMs) : Date.now();
  }

  const state = {
    settings: loadSettings(),
    engine: null,
    elements: new Map(),        // id → 元素
    hotkeys: [],                // 热键顺序的元素 id
    queue: [],                  // 待播元素（排队中）
    queueCurrent: null,         // 队列当前项 { element, voice, channel, source: 'queue' }
    overlays: [],               // 点播叠加项 { element, voice, channel, source: 'cart' | 'library' }
    seqRec: null,               // 序列当前项 { element, voice, channel, source: 'seq', seqLabel }
    seqOld: [],                 // 序列渐弱期间仍在出声、到点被静默停掉的旧声音
    seqSavedCats: null,         // 序列开始前各类型推子的位置，播完还原
    lock: { active: false, phase: '', label: '' },
    faders: {
      mic: FM.DEFAULT_FADERS.mic,
      pc: FM.DEFAULT_FADERS.pc,
      cart: FM.DEFAULT_FADERS.cart,
      master: FM.DEFAULT_FADERS.master,
      cats: Object.assign({}, FM.DEFAULT_FADERS.cats),
    },
    micGainDb: FM.DEFAULT_MIC_GAIN_DB,
    music: [],
    musicSeq: 0,
    micState: 'pending',        // 'pending' | 'connected' | 'failed'
    startedAt: 0,
    ready: false,               // 加载进度走完、主页面开放后才为 true（期间所有操作无效）
  };

  let pttActive = false;
  let seqTweenTimer = null;
  let nextSeqAt = 0;
  let nowUpcoming = false;
  let recSeq = 0;   // 播放记录序号：决定「正在播出」显示哪一路（跳转进度不改变序号）

  /* ================= 设置 ================= */

  function loadSettings() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(FM.STORAGE_KEY) || 'null');
    } catch (e) {}
    return Object.assign({}, FM.DEFAULT_SETTINGS, saved && typeof saved === 'object' ? saved : {});
  }

  function persistSettings() {
    try {
      localStorage.setItem(FM.STORAGE_KEY, JSON.stringify(state.settings));
    } catch (e) {}
  }

  /* ================= 播出：当前所有正在播放的声音 ================= */

  function activeRecs() {
    const arr = [];
    if (state.queueCurrent) arr.push(state.queueCurrent);
    for (let i = 0; i < state.overlays.length; i++) arr.push(state.overlays[i]);
    if (state.seqRec) arr.push(state.seqRec);
    return arr;
  }

  function primaryRec(arr) {
    let p = arr[0];
    for (let i = 1; i < arr.length; i++) {
      if (arr[i].order >= p.order) p = arr[i];
    }
    return p;
  }

  const SOURCE_LABEL = {
    queue: '播出电脑 · 队列',
    library: '播出电脑 · 点播',
    cart: '热键通道',
  };

  function refreshNow() {
    if (!state.engine) {
      nowUpcoming = false;
      UI.setNow(null);
      return;
    }
    const arr = activeRecs();
    if (!arr.length) {
      nowUpcoming = false;
      UI.setNow(null);
      return;
    }
    const p = primaryRec(arr);
    const t = state.engine.ctx.currentTime;
    const upcoming = p.voice.startedAt > t + 0.05;
    nowUpcoming = upcoming;
    const seqLabel = p.seqLabel || '整点序列';
    UI.setNow({
      element: p.element,
      sourceLabel: p.source === 'seq' ? (seqLabel + ' · 自动') : (SOURCE_LABEL[p.source] || ''),
      flag: upcoming ? '即将播出' : (p.source === 'seq' ? seqLabel : '正在播出'),
      count: arr.length,
    });
  }

  function syncHotkeyPlaying() {
    const ids = [];
    state.overlays.forEach((o) => {
      if (o.source === 'cart') ids.push(o.element.id);
    });
    UI.setHotkeyPlaying(ids);
  }

  /* 给一条播放记录挂上「自然播完」的处理（切歌/跳转/停止不会触发） */
  function attachVoice(rec, voice) {
    voice.onEnded = () => {
      if (rec.source === 'queue') {
        if (state.queueCurrent !== rec) return;
        state.queueCurrent = null;
        refreshNow();
        nextFromQueue();
      } else if (rec.source === 'cart' || rec.source === 'library') {
        const i = state.overlays.indexOf(rec);
        if (i >= 0) state.overlays.splice(i, 1);
        if (rec.source === 'cart') syncHotkeyPlaying();
        refreshNow();
      }
    };
  }

  /* 队列：按顺序逐条播放，不打断任何点播 */
  function nextFromQueue() {
    if (!state.engine || state.queueCurrent) return;
    if (state.lock.active) return;
    if (!state.queue.length) {
      refreshNow();
      return;
    }
    const el = state.queue.shift();
    UI.renderQueue(state.queue);
    startQueueItem(el);
  }

  function startQueueItem(el) {
    const voice = state.engine.playElement(el, 'pc');
    const rec = { element: el, voice, channel: 'pc', source: 'queue', order: ++recSeq };
    attachVoice(rec, voice);
    state.queueCurrent = rec;
    refreshNow();
  }

  /* 热键：直接叠加播放，不打断任何正在播放的声音 */
  function hotkeyPlay(id) {
    if (!state.engine) return;
    const el = state.elements.get(id);
    if (!el) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    const voice = state.engine.playElement(el, 'cart');
    const rec = { element: el, voice, channel: 'cart', source: 'cart', order: ++recSeq };
    attachVoice(rec, voice);
    state.overlays.push(rec);
    UI.flashHotkey(id);
    syncHotkeyPlaying();
    refreshNow();
  }

  /* 音乐库「播放」：同样叠加播放，不打断任何正在播放的声音 */
  function playNow(element) {
    if (!state.engine) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    const voice = state.engine.playElement(element, 'pc');
    const rec = { element, voice, channel: 'pc', source: 'library', order: ++recSeq };
    attachVoice(rec, voice);
    state.overlays.push(rec);
    refreshNow();
  }

  function enqueue(element) {
    if (!state.engine) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    const idle = !state.queueCurrent;
    state.queue.push(element);
    UI.renderQueue(state.queue);
    if (idle) {
      nextFromQueue();
      UI.toast('开始播出：' + element.title);
    } else {
      UI.toast('已加入待播队列：' + element.title);
    }
  }

  /* ================= 切歌 / 立即播放 / 进度条跳转 ================= */

  /* 切歌：切掉当前最主要的那一路（音乐、飞镖、广告、台呼、报时都有效） */
  function cutPrimary() {
    if (!state.engine) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    const arr = activeRecs();
    if (!arr.length) {
      UI.toast('当前没有正在播放的');
      return;
    }
    const p = primaryRec(arr);
    if (p.source === 'queue') {
      state.engine.stopVoice(p.voice, 0.04);
      state.queueCurrent = null;
      refreshNow();
      nextFromQueue();
    } else {
      state.engine.stopVoice(p.voice, 0.04);
      const i = state.overlays.indexOf(p);
      if (i >= 0) state.overlays.splice(i, 1);
      if (p.source === 'cart') syncHotkeyPlaying();
      refreshNow();
    }
  }

  /* 切掉某个热键元素的所有在播实例 */
  function cutHotkey(id) {
    if (!state.engine || state.lock.active) return;
    let hit = false;
    for (let i = state.overlays.length - 1; i >= 0; i--) {
      const o = state.overlays[i];
      if (o.source === 'cart' && o.element.id === id) {
        state.engine.stopVoice(o.voice, 0.04);
        state.overlays.splice(i, 1);
        hit = true;
      }
    }
    if (hit) {
      syncHotkeyPlaying();
      refreshNow();
    }
  }

  /* 队列里点 ▶：切掉当前队列项，立即播这一项 */
  function playQueueItemNow(idx) {
    if (!state.engine) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    if (idx < 0 || idx >= state.queue.length) return;
    const el = state.queue.splice(idx, 1)[0];
    UI.renderQueue(state.queue);
    if (state.queueCurrent) {
      state.engine.stopVoice(state.queueCurrent.voice, 0.04);
      state.queueCurrent = null;
    }
    startQueueItem(el);
  }

  /* 进度条拖拽：把当前最主要的一路跳到 frac 位置 */
  function seekPrimary(frac) {
    if (!state.engine || state.lock.active) return;
    const arr = activeRecs();
    if (!arr.length) return;
    const p = primaryRec(arr);
    const dur = p.voice.duration;
    if (!(dur > 0)) return;
    const offset = Math.max(0, Math.min(dur - 0.05, frac * dur));
    const eng = state.engine;
    const old = p.voice;
    const v = eng.playElement(p.element, p.channel, { offset, fadeIn: 0.012 });
    attachVoice(p, v);
    p.voice = v;
    eng.stopVoice(old, 0.02);
    refreshNow();
  }

  function handleQueueAct(idx, act) {
    const q = state.queue;
    if (act === 'play') {
      playQueueItemNow(idx);
      return;
    }
    if (idx < 0 || idx >= q.length) return;
    if (act === 'del') {
      q.splice(idx, 1);
    } else if (act === 'up' && idx > 0) {
      const tmp = q[idx - 1];
      q[idx - 1] = q[idx];
      q[idx] = tmp;
    } else if (act === 'down' && idx < q.length - 1) {
      const tmp = q[idx + 1];
      q[idx + 1] = q[idx];
      q[idx] = tmp;
    } else {
      return;
    }
    UI.renderQueue(q);
  }

  function handleLibraryAct(id, act) {
    const el = state.elements.get(id);
    if (!el) return;
    if (act === 'play') playNow(el);
    else if (act === 'queue') enqueue(el);
  }

  /* ================= 半点 / 整点序列：每小时 29:43 与 59:43 触发 ================= */

  function computeNextSeq(ts) {
    const d = new Date(ts);
    const list = [];
    for (let i = 0; i < 2; i++) {
      const base = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + i, 0, 0, 0);
      for (let k = 0; k < SEQ_MINUTES.length; k++) {
        const t = new Date(base.getFullYear(), base.getMonth(), base.getDate(), base.getHours(), SEQ_MINUTES[k], SEQ_SECOND, 0).getTime();
        if (t > ts) list.push(t);
      }
    }
    return Math.min.apply(null, list);
  }

  function checkSequence() {
    if (!state.engine || !state.ready || state.lock.active) return;
    const now = nowMs();
    if (now < nextSeqAt) return;
    const scheduled = nextSeqAt;
    nextSeqAt = computeNextSeq(now);
    /* 页面被挂起导致错过太久（超过 20 秒）就跳过这一轮 */
    if (now - scheduled > 20000) return;
    const label = new Date(scheduled).getMinutes() === 29 ? '半点序列' : '整点序列';
    startSequence(label);
  }

  /* 类型推子补间：把除报时外的类型推子从 from 线性移动到 to（界面推子 + 引擎增益同步，50ms 一步） */
  function tweenSeqCats(from, to, durationMs, onDone) {
    const eng = state.engine;
    const t0 = performance.now();
    const timer = setInterval(() => {
      const k = Math.min(1, (performance.now() - t0) / durationMs);
      SEQ_MUTE_CATS.forEach((cat) => {
        const v = from[cat] + (to[cat] - from[cat]) * k;
        state.faders.cats[cat] = v;
        UI.setCatFader(cat, v, false);
        if (eng) eng.setCategoryFader(cat, v);
      });
      if (k >= 1) {
        clearInterval(timer);
        if (typeof onDone === 'function') onDone();
      }
    }, 50);
    return timer;
  }

  /* 3 秒内把除报时外的类型推子从当前位置拉到 -∞：推子运动即渐弱 */
  function fadeDownSeqFaders() {
    const from = {};
    const to = {};
    SEQ_MUTE_CATS.forEach((cat) => {
      from[cat] = state.faders.cats[cat];
      to[cat] = 0;
    });
    state.seqSavedCats = from;
    if (seqTweenTimer) clearInterval(seqTweenTimer);
    seqTweenTimer = tweenSeqCats(from, to, SEQ_FADE * 1000);
  }

  /* 序列一开始（0九点出声）就把类型推子从 -∞ 推回原位 */
  function restoreSeqFaders() {
    const saved = state.seqSavedCats;
    state.seqSavedCats = null;
    if (!saved) return;
    const from = {};
    SEQ_MUTE_CATS.forEach((cat) => {
      from[cat] = state.faders.cats[cat];
    });
    if (seqTweenTimer) clearInterval(seqTweenTimer);
    seqTweenTimer = tweenSeqCats(from, saved, 500);
  }

  function startSequence(label) {
    const eng = state.engine;
    if (!eng || state.lock.active) return;
    const seqLabel = label || '整点序列';

    state.lock.active = true;
    state.lock.phase = 'fade';
    state.lock.label = seqLabel;

    /* 若正按住空格说话，先收起话筒，避免压住序列 */
    if (pttActive) {
      pttActive = false;
      UI.setFader('mic', 0, true);
    }

    /* 旧声音继续播，但类型推子会在 3 秒内把它们拉到 -∞；锁定点播 */
    const recs = activeRecs();
    state.seqOld = recs.slice();
    state.queueCurrent = null;
    state.overlays = [];
    state.seqRec = null;
    syncHotkeyPlaying();
    refreshNow();

    fadeDownSeqFaders();
    UI.setLocked(true, seqLabel + ' · 3 秒推子渐弱，所有点播已锁定');

    const el9 = state.elements.get('id9');
    const elTime = state.elements.get('time1');
    const startAt = eng.ctx.currentTime + SEQ_FADE;

    /* 3 秒到点：推子已在 -∞，静默停掉旧声音，立刻播「0九点」（绕过类型推子）
     * 序列一开始（0九点出声）就把类型推子复位，不必等到整段播完 */
    setTimeout(() => {
      if (!state.lock.active) return;
      if (seqTweenTimer) { clearInterval(seqTweenTimer); seqTweenTimer = null; }
      state.seqOld.forEach((r) => eng.stopVoice(r.voice, 0.02));
      state.seqOld = [];
      SEQ_MUTE_CATS.forEach((cat) => {
        state.faders.cats[cat] = 0;
        UI.setCatFader(cat, 0, false);
        eng.setCategoryFader(cat, 0);
      });
      restoreSeqFaders();
      if (state.lock.phase === 'fade') {
        state.lock.phase = 'id';
        UI.setLocked(true, seqLabel + ' · 九点台呼播出中，所有点播已锁定');
      }
    }, SEQ_FADE * 1000);

    if (!el9) {
      finishSequence();
      return;
    }

    const voice9 = eng.playElement(el9, 'pc', { when: startAt, fadeIn: 0.01, bypassCat: true });
    const rec9 = { element: el9, voice: voice9, channel: 'pc', source: 'seq', seqLabel, order: ++recSeq };
    state.seqRec = rec9;

    voice9.onEnded = () => {
      if (state.seqRec !== rec9) return;
      state.seqRec = null;
      if (!elTime) {
        finishSequence();
        return;
      }
      const vt = eng.playElement(elTime, 'pc', { fadeIn: 0.01, bypassCat: true });
      const rect = { element: elTime, voice: vt, channel: 'pc', source: 'seq', seqLabel, order: ++recSeq };
      state.seqRec = rect;
      state.lock.phase = 'time';
      UI.setLocked(true, seqLabel + ' · 整点报时中，所有点播已锁定');
      refreshNow();
      vt.onEnded = () => {
        if (state.seqRec !== rect) return;
        state.seqRec = null;
        finishSequence();
      };
    };

    refreshNow();
  }

  function finishSequence() {
    state.seqRec = null;
    if (state.seqOld.length) {
      state.seqOld.forEach((r) => state.engine.stopVoice(r.voice, 0.02));
      state.seqOld = [];
    }
    state.lock.active = false;
    state.lock.phase = '';
    state.lock.label = '';
    UI.setLocked(false);
    restoreSeqFaders();   // 正常已在 0九点 开始时复位，这里只是兜底（已复位则为空操作）
    refreshNow();
    nextFromQueue();
  }

  /* ================= 虚拟时间 ================= */

  function pad2(n) { return String(n).padStart(2, '0'); }

  function openTimeModal() {
    const d = new Date(nowMs());
    UI.openTimeModal({
      enabled: timeState.virtual,
      timeStr: pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()),
    });
  }

  function applyTimeSetting(info) {
    const wasLocked = state.lock.active;
    if (info && info.enabled) {
      const cur = new Date(nowMs());
      let h = cur.getHours(), m = cur.getMinutes(), s = cur.getSeconds();
      const raw = String((info && info.time) || '').trim();
      if (raw) {
        const parts = raw.split(':').map((x) => parseInt(x, 10));
        if (parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
          h = Math.max(0, Math.min(23, parts[0]));
          m = Math.max(0, Math.min(59, parts[1]));
          s = Math.max(0, Math.min(59, isNaN(parts[2]) ? 0 : parts[2]));
        }
      }
      const base = new Date(cur.getFullYear(), cur.getMonth(), cur.getDate(), h, m, s, 0).getTime();
      timeState.virtual = true;
      timeState.baseMs = base;
      timeState.setAtMs = Date.now();
      UI.setVirtual(true);
      UI.toast('虚拟时间已开启：' + pad2(h) + ':' + pad2(m) + ':' + pad2(s));
    } else {
      timeState.virtual = false;
      UI.setVirtual(false);
      UI.toast('已回到系统真实时间');
    }
    if (!wasLocked) nextSeqAt = computeNextSeq(nowMs());
    UI.closeTimeModal();
  }

  /* ================= 音乐库载入 ================= */

  function isAudioFile(file) {
    const m = /\.([a-z0-9]+)$/i.exec(file.name || '');
    return !!m && FM.AUDIO_EXTENSIONS.indexOf(m[1].toLowerCase()) >= 0;
  }

  async function loadMusicFiles(fileList, mode) {
    if (!state.engine) return;
    const all = Array.from(fileList);
    /* 选择文件夹时只取当前这一层，子文件夹里的文件全部忽略 */
    let candidates = all;
    let skipped = 0;
    if (mode === 'folder') {
      candidates = all.filter((f) => {
        const rel = f.webkitRelativePath || '';
        return !rel || rel.split('/').length === 2;
      });
      skipped = all.length - candidates.length;
    }
    const files = candidates.filter(isAudioFile);
    if (!files.length) {
      UI.toast('当前文件夹里没有可用的音频文件', true);
      return;
    }
    files.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true }));

    let done = 0;
    let ok = 0;
    const failed = [];
    UI.setLibraryProgress('正在载入音乐 0/' + files.length);
    for (const file of files) {
      try {
        const arr = await file.arrayBuffer();
        const buffer = await state.engine.decodeArrayBuffer(arr);
        const el = {
          id: 'music-' + (++state.musicSeq),
          title: (file.name || '').replace(/\.[^.]+$/, ''),
          cat: 'music',
          file: file.name,
          source: 'music',
          buffer,
          duration: buffer.duration,
        };
        state.elements.set(el.id, el);
        state.music.push(el);
        ok++;
      } catch (err) {
        failed.push(file.name);
      }
      done++;
      UI.setLibraryProgress('正在载入音乐 ' + done + '/' + files.length);
    }
    UI.setLibraryProgress(null);
    UI.setMusic(state.music);
    if (skipped > 0) UI.toast('已忽略子文件夹里的 ' + skipped + ' 个文件');
    if (failed.length) UI.toast('有 ' + failed.length + ' 个文件无法解码，已跳过', true);
    if (ok) UI.toast('已载入 ' + ok + ' 首音乐');
  }

  /* ================= 麦克风 ================= */

  async function retryMic() {
    if (!state.engine || state.micState === 'connected') return;
    UI.toast('正在重新连接麦克风…');
    await connectMic(true);
  }

  async function connectMic(isRetry) {
    if (!state.engine || state.micState === 'connected') return;
    state.micState = 'pending';
    UI.setMicState('pending');
    try {
      await state.engine.connectMicrophone();
      state.engine.setMicTrim(state.micGainDb);
      state.micState = 'connected';
      UI.setMicState('connected');
      UI.toast('麦克风已连接');
    } catch (err) {
      state.micState = 'failed';
      UI.setMicState('failed');
      if (isRetry) {
        UI.toast('麦克风仍未授权：' + (err && err.message ? err.message : '未知错误'), true);
      } else {
        UI.toast('没有拿到麦克风：点话筒通道的「未连接」可重试', true);
      }
    }
  }

  /* ================= 推子归位 ================= */

  function applyFaders() {
    ['mic', 'pc', 'cart', 'master'].forEach((id) => UI.setFader(id, state.faders[id], true));
    Object.keys(state.faders.cats).forEach((cat) => UI.setCatFader(cat, state.faders.cats[cat], true));
    UI.setGain(state.micGainDb, true);
  }

  /* ================= 主循环 ================= */

  function frame() {
    requestAnimationFrame(frame);
    const now = new Date(nowMs());
    const eng = state.engine;
    const running = !!(eng && eng.ctx.state === 'running');
    UI.setSoundRunning(running);
    UI.updateClock(now, state.startedAt, { nextAt: nextSeqAt, locked: state.lock.active });
    if (!eng) return;

    UI.updateMeters(eng.readLevels(), state.micState === 'connected');

    const arr = activeRecs();
    if (arr.length) {
      const p = primaryRec(arr);
      const t = eng.ctx.currentTime;
      if (nowUpcoming && p.voice.startedAt <= t) refreshNow();
      const elapsed = Math.min(p.voice.duration, Math.max(0, t - p.voice.startedAt));
      UI.updateNowProgress(elapsed, p.voice.duration);
      for (let i = 0; i < arr.length; i++) {
        const r = arr[i];
        if (r.source === 'cart') {
          const e = Math.min(r.voice.duration, Math.max(0, t - r.voice.startedAt));
          UI.updateHotkeyProgress(r.element.id, r.voice.duration > 0 ? e / r.voice.duration : 0);
        }
      }
    }
  }

  /* ================= 按住空格说话 ================= */

  function pttDown() {
    if (pttActive || !state.engine) return;
    if (state.lock.active) {
      UI.toast('序列进行中，所有点播已锁定', true);
      return;
    }
    if (state.micState !== 'connected') {
      UI.toast('麦克风未连接，点话筒通道的「未连接」重试', true);
      return;
    }
    if (state.faders.mic >= 0.05) return;
    pttActive = true;
    UI.setFader('mic', FM.PTT_POSITION, true);
  }

  function pttUp() {
    if (!pttActive) return;
    pttActive = false;
    UI.setFader('mic', 0, true);
  }

  /* ================= 事件绑定 ================= */

  const handlers = {
    onFader(id, pos) {
      state.faders[id] = pos;
      if (state.engine) state.engine.setFader(id, pos);
    },
    onCatFader(cat, pos) {
      state.faders.cats[cat] = pos;
      if (state.engine) state.engine.setCategoryFader(cat, pos);
    },
    onMicKnob(db) {
      state.micGainDb = db;
      if (state.engine) state.engine.setMicTrim(db);
    },
    onMicRetry() {
      retryMic();
    },
    onHotkey(id) {
      hotkeyPlay(id);
    },
    onHotkeyQueue(id) {
      const el = state.elements.get(id);
      if (el) enqueue(el);
    },
    onHotkeyCut(id) {
      cutHotkey(id);
    },
    onQueueAct(idx, act) {
      handleQueueAct(idx, act);
    },
    onLibraryAct(id, act) {
      handleLibraryAct(id, act);
    },
    onCut() {
      cutPrimary();
    },
    onSeek(frac) {
      seekPrimary(frac);
    },
    onClearQueue() {
      if (!state.queue.length) return;
      state.queue = [];
      UI.renderQueue(state.queue);
    },
    onSearch() {
      UI.setMusic(state.music);
    },
    onPickFolder() {
      $('folderInput').click();
    },
    onPickFiles() {
      $('filesInput').click();
    },
    onFiles(files, mode) {
      loadMusicFiles(files, mode);
    },
    onOpenSettings() {
      UI.openSettings(state.settings);
    },
    onSaveSettings(s) {
      state.settings = s;
      persistSettings();
      UI.applySettings(s);
      UI.closeSettings();
      UI.toast('设置已保存');
    },
    onOpenTime() {
      openTimeModal();
    },
    onApplyTime(info) {
      applyTimeSetting(info);
    },
  };

  window.addEventListener('keydown', (e) => {
    if (!state.engine || !state.ready) return;
    if (e.key === 'Escape') {
      if (UI.isModalOpen()) {
        UI.closeSettings();
        UI.closeTimeModal();
      }
      return;
    }
    if (UI.isModalOpen()) return;
    const tag = e.target && e.target.tagName ? e.target.tagName : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.code === 'Space') {
      e.preventDefault();
      if (!e.repeat) pttDown();
      return;
    }
    if (e.repeat) return;
    if (e.key === 'x' || e.key === 'X') {
      cutPrimary();
      return;
    }
    const idx = '1234567890'.indexOf(e.key);
    if (idx >= 0) {
      const id = state.hotkeys[idx];
      if (id) hotkeyPlay(id);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code !== 'Space') return;
    if (state.engine && state.ready && !UI.isModalOpen()) e.preventDefault();
    if (state.ready) pttUp();
  });

  /* 浏览器要求用户手势后才能出声：第一次点击/按键时恢复音频上下文 */
  function unlockAudio() {
    if (!state.engine) return;
    state.engine.resume().then(() => {
      if (state.engine && state.engine.ctx.state === 'running') UI.setSoundRunning(true);
    }).catch(() => {});
  }
  window.addEventListener('pointerdown', unlockAudio, true);
  window.addEventListener('keydown', unlockAudio, true);

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && state.engine) {
      state.engine.resume().catch(() => {});
    }
  });

  /* ================= 启动：直接进入主页面 ================= */

  async function start() {
    state.startedAt = Date.now();
    nextSeqAt = computeNextSeq(nowMs());

    UI.init(handlers);
    UI.applySettings(state.settings);
    UI.setMusic(state.music);
    UI.renderQueue(state.queue);
    UI.setMicState('pending');
    UI.setLocked(false);
    UI.setSoundRunning(false);
    UI.setVirtual(false);
    UI.resizeMeters();
    requestAnimationFrame(() => UI.resizeMeters());

    /* 先亮出站点自己的进度条：主页面锁定，进度走完才开放 */
    UI.loaderStart();

    requestAnimationFrame(frame);
    setInterval(checkSequence, 250);

    try {
      state.engine = new FM.AudioEngine();
      await state.engine.init();
    } catch (err) {
      UI.loaderError('音频系统启动失败：' + (err && err.message ? err.message : err));
      return;
    }

    UI.loaderSet(0.04, '正在连接音频…');
    const result = await state.engine.loadBuiltin((done, total, item) => {
      UI.loaderSet(0.04 + 0.92 * (done / total), '正在载入 ' + item.title + ' · ' + done + ' / ' + total);
    });
    if (!result.elements.length) {
      UI.loaderError('音频文件读取失败，请检查网络后重新载入');
      return;
    }

    result.elements.forEach((el) => state.elements.set(el.id, el));
    state.hotkeys = result.elements.map((el) => el.id);
    UI.renderHotkeys(result.elements);
    UI.renderQueue(state.queue);
    applyFaders();

    /* 调试钩子：供自动化测试读取内部状态与触发序列 */
    FM.debug = {
      state,
      timeState,
      activeRecs,
      startSequence,
      setNextSeqAt(ts) { nextSeqAt = ts; },
      nowMs,
    };

    /* 进度走到 100% 后淡出进度条、开放主页面 */
    await UI.loaderComplete();
    state.ready = true;
    UI.resizeMeters();

    if (result.errors.length) {
      UI.toast('有 ' + result.errors.length + ' 个音频读取失败：' + result.errors.map((e) => e.file).join('、'), true);
    }

    /* 麦克风后台请求，不阻塞界面 */
    connectMic(false);
  }

  start();
})();
