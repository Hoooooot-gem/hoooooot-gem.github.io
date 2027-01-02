/* 夜航电台 · Web Audio 引擎
 *
 * 信号链：
 *   元素播放源 → 元素淡入淡出增益 → 类别总线(类型子推子) → 设备通道推子 → 通道电平分析器
 *     → 主输出汇总 → 主推子 → 左右声道分析器(限幅前) → 限幅器 → 输出
 *   话筒 → 话筒增益旋钮 → 话筒输入分析器(推子前) → 话筒通道推子 → 主输出汇总
 */
(function () {
  'use strict';

  const FM = window.FM;

  function dbToGain(db) {
    if (db === -Infinity) return 0;
    return Math.pow(10, db / 20);
  }

  /* 推子行程 → dB：分段线性插值 */
  function faderToDb(pos) {
    const curve = FM.FADER_CURVE;
    if (pos <= 0) return -Infinity;
    if (pos >= 1) return curve[curve.length - 1][1];
    for (let i = 1; i < curve.length; i++) {
      if (pos <= curve[i][0]) {
        const p0 = curve[i - 1][0], d0 = curve[i - 1][1];
        const p1 = curve[i][0], d1 = curve[i][1];
        if (d0 === -Infinity) {
          // 从 -∞ 到 -70 dB 用线性振幅过渡，避免数学上无法插值
          const t = (pos - p0) / (p1 - p0);
          return 20 * Math.log10(Math.max(1e-6, t * dbToGain(d1)));
        }
        const t = (pos - p0) / (p1 - p0);
        return d0 + (d1 - d0) * t;
      }
    }
    return curve[curve.length - 1][1];
  }

  function faderToGain(pos) {
    return dbToGain(faderToDb(pos));
  }

  /* dB → 推子行程（faderToDb 的逆运算），用于刻度线与初始定位 */
  function dbToFader(db) {
    const curve = FM.FADER_CURVE;
    if (db === -Infinity) return 0;
    const first = curve[1][1];
    if (db <= first) {
      const t = dbToGain(db) / dbToGain(first);
      return curve[0][0] + (curve[1][0] - curve[0][0]) * Math.min(1, Math.max(0, t));
    }
    for (let i = 2; i < curve.length; i++) {
      if (db <= curve[i][1]) {
        const p0 = curve[i - 1][0], d0 = curve[i - 1][1];
        const p1 = curve[i][0], d1 = curve[i][1];
        return p0 + (p1 - p0) * ((db - d0) / (d1 - d0));
      }
    }
    return 1;
  }

  function formatDb(db) {
    if (db === -Infinity || db < -60) return '-∞';
    const rounded = Math.round(db * 10) / 10;
    if (rounded === 0) return '0.0';
    return (rounded > 0 ? '+' : '') + rounded.toFixed(1);
  }

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.ready = false;
      this.faderNodes = {};        // mic / pc / cart / master
      this.catNodes = {};          // 类别 → { pc, cart }
      this.chAnalysers = {};       // pc / cart / mic（推子后）
      this.masterAnalysers = [];   // 主输出 L / R（限幅前）
      this.micPreAnalyser = null;  // 话筒输入（推子前）
      this.micTrim = null;
      this.micSource = null;
      this.micStream = null;
      this.micConnected = false;
      this.limiter = null;
      this.masterOut = null;
      this._levelBuf = null;
    }

    async init() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error('当前浏览器不支持 Web Audio');
      this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;

      const mkGain = (v) => {
        const g = ctx.createGain();
        g.gain.value = v;
        return g;
      };
      const mkAnalyser = (fftSize) => {
        const a = ctx.createAnalyser();
        a.fftSize = fftSize || 1024;
        a.smoothingTimeConstant = 0.2;
        return a;
      };

      this.faderNodes.mic = mkGain(0);
      this.faderNodes.pc = mkGain(1);
      this.faderNodes.cart = mkGain(1);
      this.faderNodes.master = mkGain(1);

      /* 类别总线：每个类别在两条播出通道上各有一个增益节点，由同一个类型子推子同步控制 */
      Object.keys(FM.CATEGORIES).forEach((cat) => {
        const pc = mkGain(1);
        const cart = mkGain(1);
        pc.connect(this.faderNodes.pc);
        cart.connect(this.faderNodes.cart);
        this.catNodes[cat] = { pc, cart };
      });

      /* 通道电平分析器（推子后） */
      this._masterSum = mkGain(1);
      this.chAnalysers.pc = mkAnalyser(1024);
      this.chAnalysers.cart = mkAnalyser(1024);
      this.chAnalysers.mic = mkAnalyser(1024);
      this.faderNodes.pc.connect(this.chAnalysers.pc).connect(this._masterSum);
      this.faderNodes.cart.connect(this.chAnalysers.cart).connect(this._masterSum);
      this.faderNodes.mic.connect(this.chAnalysers.mic).connect(this._masterSum);

      /* 主推子 → 左右声道电平（限幅前） + 限幅器 → 输出 */
      this._masterSum.connect(this.faderNodes.master);

      const splitter = ctx.createChannelSplitter(2);
      this.faderNodes.master.connect(splitter);
      const anL = mkAnalyser(1024);
      const anR = mkAnalyser(1024);
      splitter.connect(anL, 0);
      splitter.connect(anR, 1);
      this.masterAnalysers = [anL, anR];

      this.limiter = ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3;
      this.limiter.knee.value = 0;
      this.limiter.ratio.value = 20;
      this.limiter.attack.value = 0.002;
      this.limiter.release.value = 0.12;
      this.masterOut = mkGain(1);
      this.faderNodes.master.connect(this.limiter);
      this.limiter.connect(this.masterOut);
      this.masterOut.connect(ctx.destination);

      this.ready = true;
      return ctx;
    }

    async resume() {
      if (this.ctx && this.ctx.state !== 'running') {
        await this.ctx.resume();
      }
    }

    /* ---------- 推子 ---------- */

    setFader(id, pos) {
      const node = this.faderNodes[id];
      if (!node) return;
      const now = this.ctx.currentTime;
      node.gain.setTargetAtTime(faderToGain(pos), now, 0.012);
    }

    setCategoryFader(cat, pos) {
      const pair = this.catNodes[cat];
      if (!pair) return;
      const now = this.ctx.currentTime;
      const g = faderToGain(pos);
      pair.pc.gain.setTargetAtTime(g, now, 0.012);
      pair.cart.gain.setTargetAtTime(g, now, 0.012);
    }

    setMicTrim(db) {
      if (!this.micTrim) return;
      const now = this.ctx.currentTime;
      this.micTrim.gain.setTargetAtTime(dbToGain(db), now, 0.02);
    }

    /* ---------- 麦克风 ---------- */

    async connectMicrophone() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('当前浏览器不支持麦克风采集');
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });
      this.disconnectMicrophone();
      const ctx = this.ctx;
      this.micStream = stream;
      this.micSource = ctx.createMediaStreamSource(stream);
      this.micTrim = ctx.createGain();
      this.micTrim.gain.value = dbToGain(FM.DEFAULT_MIC_GAIN_DB);
      this.micPreAnalyser = ctx.createAnalyser();
      this.micPreAnalyser.fftSize = 1024;
      this.micPreAnalyser.smoothingTimeConstant = 0.2;

      this.micSource.connect(this.micTrim);
      this.micTrim.connect(this.micPreAnalyser);
      this.micTrim.connect(this.faderNodes.mic);
      this.micConnected = true;
      return true;
    }

    disconnectMicrophone() {
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
      }
      if (this.micSource) {
        try { this.micSource.disconnect(); } catch (e) {}
      }
      if (this.micTrim) {
        try { this.micTrim.disconnect(); } catch (e) {}
      }
      if (this.micPreAnalyser) {
        try { this.micPreAnalyser.disconnect(); } catch (e) {}
      }
      this.micStream = null;
      this.micSource = null;
      this.micTrim = null;
      this.micPreAnalyser = null;
      this.micConnected = false;
    }

    /* ---------- 播放 ---------- */

    playElement(element, channel, opts) {
      opts = opts || {};
      const ctx = this.ctx;
      const src = ctx.createBufferSource();
      src.buffer = element.buffer;
      const gain = ctx.createGain();
      src.connect(gain);
      /* bypassCat：跳过类型推子总线，直接进设备通道（整点序列用，不受类型推子拉低影响） */
      if (opts.bypassCat) gain.connect(this.faderNodes[channel]);
      else gain.connect(this.catNodes[element.cat][channel]);

      const now = ctx.currentTime;
      const when = typeof opts.when === 'number' && opts.when > now ? opts.when : now;
      const fadeIn = opts.fadeIn == null ? 0.025 : Math.max(0, opts.fadeIn);
      const dur = element.buffer.duration;
      const offset = Math.max(0, Math.min(opts.offset || 0, Math.max(0, dur - 0.02)));
      if (fadeIn > 0) {
        gain.gain.setValueAtTime(0, when);
        gain.gain.linearRampToValueAtTime(1, when + fadeIn);
      } else {
        gain.gain.setValueAtTime(1, when);
      }
      src.start(when, offset);

      const voice = {
        element,
        channel,
        src,
        gain,
        startedAt: when - offset,   // 已播放时长 = currentTime - startedAt
        duration: dur,
        stopping: false,
        onEnded: null,
      };
      src.onended = () => {
        if (voice.stopping) return;
        voice.stopping = true;
        if (typeof voice.onEnded === 'function') voice.onEnded(voice);
      };
      return voice;
    }

    stopVoice(voice, fade) {
      if (!voice || voice.stopping) return;
      voice.stopping = true;
      const f = Math.max(0.02, fade == null ? 0.08 : fade);
      const now = this.ctx.currentTime;
      const g = voice.gain.gain;
      try {
        if (typeof g.cancelAndHoldAtTime === 'function') {
          g.cancelAndHoldAtTime(now);
        } else {
          g.cancelScheduledValues(now);
          g.setValueAtTime(g.value, now);
        }
      } catch (e) {
        g.cancelScheduledValues(now);
      }
      g.linearRampToValueAtTime(0, now + f);
      try {
        voice.src.stop(now + f + 0.04);
      } catch (e) {}
    }

    /* ---------- 电平 ---------- */

    _readPeak(analyser) {
      if (!analyser) return 0;
      const n = analyser.fftSize;
      if (!this._levelBuf || this._levelBuf.length !== n) {
        this._levelBuf = new Float32Array(n);
      }
      const buf = this._levelBuf;
      analyser.getFloatTimeDomainData(buf);
      let peak = 0;
      for (let i = 0; i < n; i++) {
        const a = Math.abs(buf[i]);
        if (a > peak) peak = a;
      }
      return peak;
    }

    /* 返回各表头的峰值线性值：主 L/R、话筒输入（推子前）、各通道（推子后） */
    readLevels() {
      return {
        masterL: this._readPeak(this.masterAnalysers[0]),
        masterR: this._readPeak(this.masterAnalysers[1]),
        mic: this._readPeak(this.micPreAnalyser),
        pc: this._readPeak(this.chAnalysers.pc),
        cart: this._readPeak(this.chAnalysers.cart),
        micPost: this._readPeak(this.chAnalysers.mic),
      };
    }

    /* ---------- 解码 ---------- */

    async decodeArrayBuffer(arrayBuffer) {
      // 回调式写法兼容较老的 Safari
      return await new Promise((resolve, reject) => {
        const p = this.ctx.decodeAudioData(arrayBuffer, resolve, reject);
        if (p && typeof p.catch === 'function') p.catch(reject);
      });
    }

    /* 并行加载全部内置音频：每个文件独立 fetch/decode，最后按清单顺序组装 */
    async loadBuiltin(onProgress) {
      const list = FM.BUILTIN;
      let done = 0;
      const results = await Promise.all(list.map(async (item) => {
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = ctrl ? setTimeout(() => ctrl.abort(), 60000) : 0;
        try {
          const res = await fetch('audio/' + encodeURIComponent(item.file), ctrl ? { signal: ctrl.signal } : undefined);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const arr = await res.arrayBuffer();
          const buffer = await this.decodeArrayBuffer(arr);
          return {
            element: {
              id: item.id,
              title: item.title,
              cat: item.cat,
              file: item.file,
              source: 'builtin',
              buffer,
              duration: buffer.duration,
            },
          };
        } catch (err) {
          return { error: { file: item.file, message: err && err.message ? err.message : String(err) } };
        } finally {
          if (timer) clearTimeout(timer);
          done++;
          if (typeof onProgress === 'function') onProgress(done, list.length, item);
        }
      }));
      const elements = [];
      const errors = [];
      results.forEach((r) => {
        if (r.element) elements.push(r.element);
        else if (r.error) errors.push(r.error);
      });
      return { elements, errors };
    }
  }

  FM.AudioEngine = AudioEngine;
  FM.audioUtil = { dbToGain, faderToDb, faderToGain, dbToFader, formatDb };
})();
