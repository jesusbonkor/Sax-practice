/* ─────────────────────────────────────────────────────────────
   색소폰 롱톤·음정 연습 — app.js
   로그인·서버 없음. 모든 소리·기록은 이 기기 안에서만.
   ───────────────────────────────────────────────────────────── */
(function () {
  'use strict';

  /* ═══════════ 1. 음악 상수 ═══════════ */
  /* 색소폰 악보에서 익숙한 표기: 낮은 시♭·미♭은 플랫, 높은 파♯은 샤프 */
  var KO = ['도', '레♭', '레', '미♭', '미', '파', '파♯', '솔', '라♭', '라', '시♭', '시'];
  var NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

  var INSTS = {
    soprano: { name: '소프라노', acc: 'B♭', off: 2, deg: '장2도', lowC: 56, highC: 88 },
    alto:    { name: '알토',    acc: 'E♭', off: 9, deg: '장6도', lowC: 49, highC: 81 },
    tenor:   { name: '테너',    acc: 'B♭', off: 14, deg: '장9도', lowC: 44, highC: 76 },
    bari:    { name: '바리톤',  acc: 'E♭', off: 21, deg: '장13도', lowC: 37, highC: 69 }
  };
  var INST_KEYS = ['soprano', 'alto', 'tenor', 'bari'];
  var WRITTEN_LOW = 58;    /* 기보 B♭3 */
  var WRITTEN_HIGH = 90;   /* 기보 F♯6 */
  var CENTER_NOTE = 67;    /* 기보 G4 */

  function pc(m) { return ((m % 12) + 12) % 12; }
  function octOf(m) { return Math.floor(m / 12) - 1; }
  function enName(m) { return NAMES[pc(m)] + octOf(m); }
  function koName(m) { return KO[pc(m)]; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  /* ═══════════ 2. 상태 ═══════════ */
  var KEY = 'saxPractice.v1';
  var state = {
    inst: 'alto', hold: 8, bpm: 72, meter: 4, a4: 442,
    countIn: true, drone: false, metro: true, vol: 70, target: CENTER_NOTE
  };

  function loadState() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return;
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return;
      if (INSTS[s.inst]) state.inst = s.inst;
      if ([4, 8, 12, 16, 0].indexOf(+s.hold) >= 0) state.hold = +s.hold;
      if (+s.bpm >= 40 && +s.bpm <= 160) state.bpm = Math.round(+s.bpm);
      if ([2, 3, 4, 6].indexOf(+s.meter) >= 0) state.meter = +s.meter;
      if (+s.a4 === 440 || +s.a4 === 442) state.a4 = +s.a4;
      if (typeof s.countIn === 'boolean') state.countIn = s.countIn;
      if (typeof s.drone === 'boolean') state.drone = s.drone;
      if (typeof s.metro === 'boolean') state.metro = s.metro;
      if (+s.vol >= 0 && +s.vol <= 100) state.vol = Math.round(+s.vol);
      if (+s.target >= WRITTEN_LOW && +s.target <= WRITTEN_HIGH) state.target = Math.round(+s.target);
    } catch (e) {}
  }
  function saveState() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {}
  }

  function freqOf(m) { return state.a4 * Math.pow(2, (m - 69) / 12); }
  function instLabel() { var i = INSTS[state.inst]; return i.name + '(' + i.acc + ')'; }
  function concertOf(written) { return written - INSTS[state.inst].off; }
  function targetConcert() { return concertOf(state.target); }

  /* ═══════════ 3. 작은 도우미 ═══════════ */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function sign(v) { return (v > 0 ? '+' : (v < 0 ? '−' : '±')) + Math.abs(Math.round(v)); }

  /* ═══════════ 4. 오디오 ═══════════ */
  var audio = { ctx: null, master: null, metroBus: null };

  function ensureAudio() {
    if (audio.ctx) return audio.ctx;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    var ctx = new Ctx();
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.knee.value = 22; comp.ratio.value = 3;
    comp.attack.value = 0.006; comp.release.value = 0.28;
    comp.connect(ctx.destination);
    var master = ctx.createGain(); master.gain.value = 0.9;
    master.connect(comp);
    var metroBus = ctx.createGain(); metroBus.gain.value = 1;
    metroBus.connect(master);
    audio.ctx = ctx; audio.master = master; audio.metroBus = metroBus;
    return ctx;
  }
  /* 첫 터치에서 오디오 잠금을 반드시 풉니다.
     click 핸들러 안에서 동기적으로 ① 컨텍스트 생성 ② resume() ③ 1샘플 무음 재생.
     이렇게 해야 안드로이드·인앱 브라우저에서도 첫 소리가 납니다. */
  function beginAudio() {
    var ctx = ensureAudio();
    if (!ctx) return null;
    try {
      var src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
    } catch (e) {}
    if (ctx.state !== 'running') {
      try { ctx.resume(); } catch (e) {}
    }
    return ctx;
  }

  /* 이미 running이면 바로, 아직 suspended면 resume 뒤에 시작합니다. */
  function whenRunning(ctx, fn) {
    if (!ctx) return;
    if (ctx.state === 'running') { fn(); return; }
    var called = false;
    var go = function () { if (called) return; called = true; fn(); };
    try { ctx.resume().then(go).catch(go); } catch (e) { go(); }
    setTimeout(go, 400);
  }

  /* 표지에서 한 번: master 파이프라인을 통해 무음/초저음으로 그래프를 데웁니다. */
  function warmAudio() {
    var ctx = ensureAudio();
    if (!ctx) return;
    try {
      var src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.master);
      src.start(0);
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      g.gain.value = 0.0001;
      o.frequency.value = 220;
      o.connect(g); g.connect(ctx.master);
      o.start(); o.stop(ctx.currentTime + 0.06);
    } catch (e) {}
    if (ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} }
  }

  function resumeAudio() {
    var ctx = beginAudio();
    if (!ctx) return Promise.resolve(null);
    if (ctx.state === 'running') return Promise.resolve(ctx);
    return ctx.resume().then(function () { return ctx; }).catch(function () { return ctx; });
  }

  /* ── 메트로놈 클릭 ── */
  function playClick(when, accent, vol) {
    var ctx = audio.ctx;
    if (!ctx || !(vol > 0)) return;
    var t = Math.max(when, ctx.currentTime + 0.005);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.6 * vol * (accent ? 1 : 0.66), t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (accent ? 0.09 : 0.062));
    g.connect(audio.metroBus);
    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(accent ? 1661 : 1108, t);
    o.connect(g); o.start(t); o.stop(t + 0.13);

    var g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t);
    g2.gain.exponentialRampToValueAtTime(0.2 * vol, t + 0.004);
    g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    g2.connect(audio.metroBus);
    var o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.setValueAtTime(accent ? 196 : 147, t);
    o2.connect(g2); o2.start(t); o2.stop(t + 0.08);
  }

  /* ── 기준음(드론) ── */
  var drone = { on: false, osc: [], gain: null, timer: null };

  function droneTone(f, dur, vol) {
    var ctx = audio.ctx;
    if (!ctx) return null;
    var g = ctx.createGain();
    var lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.min(7000, f * 11 + 500);
    lp.Q.value = 0.5;
    g.connect(lp); lp.connect(audio.master);

    var parts = [[1, 0.52], [2, 0.22], [3, 0.115], [4, 0.055], [5, 0.028], [6, 0.014]];
    var oscs = [];
    parts.forEach(function (p) {
      var o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * p[0];
      var og = ctx.createGain(); og.gain.value = p[1];
      o.connect(og); og.connect(g);
      o.start();
      oscs.push(o);
    });
    var now = ctx.currentTime;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.2 * vol, now + 0.12);
    if (dur) {
      var off = now + dur;
      g.gain.setValueAtTime(0.2 * vol, Math.max(now + 0.13, off - 0.35));
      g.gain.exponentialRampToValueAtTime(0.0001, off);
      oscs.forEach(function (o) { try { o.stop(off + 0.05); } catch (e) {} });
      setTimeout(function () {
        try { g.disconnect(); lp.disconnect(); } catch (e) {}
      }, (dur + 0.4) * 1000);
    }
    return { g: g, osc: oscs, lp: lp };
  }

  function startDrone() {
    var ctx = ensureAudio();
    if (!ctx) return;
    stopDrone(true);
    var tone = droneTone(freqOf(targetConcert()), null, 1);
    if (!tone) return;
    drone.on = true; drone.gain = tone.g; drone.osc = tone.osc; drone.lp = tone.lp;
    syncToggles();
  }
  function stopDrone(quiet) {
    if (drone.timer) { clearTimeout(drone.timer); drone.timer = null; }
    if (!drone.on) { return; }
    var ctx = audio.ctx;
    var g = drone.gain, osc = drone.osc, lp = drone.lp;
    drone.on = false; drone.gain = null; drone.osc = [];
    if (ctx && g) {
      var now = ctx.currentTime;
      try {
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value || 0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
      } catch (e) {}
      osc.forEach(function (o) { try { o.stop(now + 0.2); } catch (e) {} });
      setTimeout(function () { try { g.disconnect(); lp.disconnect(); } catch (e) {} }, 500);
    }
    if (!quiet) syncToggles();
  }
  function playRefShot() {
    var ctx = ensureAudio();
    if (!ctx) return;
    var tone = droneTone(freqOf(targetConcert()), 2.1, 0.95);
    if (!tone) return;
    /* 기준음 버튼은 짧게 울리고, 계속 켜 두는 것은 🎵 기준음 토글이 맡습니다. */
  }

  /* ═══════════ 5. 시계(메트로놈·롱톤 공용) ═══════════ */
  var clock = {
    running: false, timer: null, next: 0, beat: 0, lastBeat: Infinity,
    startBeat: 0, bpm: 72, meter: 4, vol: 0.7,
    events: [], finishAt: 0, onEvent: null, onDone: null, mode: null
  };

  function clockStart(opts) {
    var ctx = ensureAudio();
    if (!ctx) return;
    clockStop();
    clock.running = true;
    clock.bpm = opts.bpm;
    clock.meter = opts.meter;
    clock.vol = opts.vol == null ? 0.7 : opts.vol;
    clock.startBeat = opts.startBeat || 0;
    clock.beat = clock.startBeat;
    clock.lastBeat = (opts.beats == null) ? Infinity : (clock.startBeat + opts.beats - 1);
    clock.events = [];
    clock.finishAt = 0;
    clock.onEvent = opts.onEvent || null;
    clock.onDone = opts.onDone || null;
    clock.mode = opts.mode || null;
    clock.next = ctx.currentTime + 0.14;
    clockPump();
    clock.timer = setInterval(clockPump, 25);
  }

  function clockPump() {
    if (!clock.running || !audio.ctx) return;
    var ctx = audio.ctx;
    var horizon = ctx.currentTime + 0.16;
    var beatDur = 60 / clock.bpm;
    while (clock.running && clock.next < horizon) {
      var b = clock.beat;
      var accent = (b < 0) ? (b === clock.startBeat) : (b % clock.meter === 0);
      playClick(clock.next, accent, clock.vol);
      clock.events.push({ t: clock.next, b: b });
      if (clock.events.length > 64) clock.events.splice(0, clock.events.length - 64);
      if (b >= clock.lastBeat) {
        clock.running = false;
        clock.finishAt = clock.next + beatDur * 0.92;
        if (clock.timer) { clearInterval(clock.timer); clock.timer = null; }
        break;
      }
      clock.beat = b + 1;
      clock.next += beatDur;
    }
  }

  function clockStop() {
    clock.running = false;
    clock.finishAt = 0;
    clock.events = [];
    if (clock.timer) { clearInterval(clock.timer); clock.timer = null; }
    clock.onEvent = null;
    clock.onDone = null;
  }

  /* ═══════════ 6. 마이크·음정 검출 (YIN) ═══════════ */
  var mic = {
    on: false, stream: null, ctx: null, analyser: null, buf: null,
    hist: [], lastShow: 0, lastPitch: null, goodSince: 0, lastBurst: 0, silentSince: 0
  };
  var ltPts = [];   /* 롱톤 화면 궤적: 목표음 대비 센트 */
  var tnPts = [];   /* 튜너 화면 궤적: 가장 가까운 음 대비 센트 */

  function micSupported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  async function enableMic(quiet) {
    if (mic.on) return true;
    if (!micSupported()) {
      setMicStatus('이 브라우저는 마이크를 지원하지 않아요. 크롬·사파리 최신 버전에서 열어 주세요.', true);
      return false;
    }
    try {
      setMicStatus('마이크를 준비하고 있어요…', false);
      var stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
        video: false
      });
      mic.stream = stream;
      var Ctx = window.AudioContext || window.webkitAudioContext;
      mic.ctx = new Ctx();
      if (mic.ctx.state === 'suspended') { try { await mic.ctx.resume(); } catch (e) {} }
      var src = mic.ctx.createMediaStreamSource(stream);
      var an = mic.ctx.createAnalyser();
      an.fftSize = 2048;
      an.smoothingTimeConstant = 0;
      src.connect(an);
      mic.analyser = an;
      mic.buf = new Float32Array(an.fftSize);
      mic.hist = [];
      mic.on = true;
      mic.lastShow = 0;
      setMicStatus('마이크가 켜졌습니다.', false);
      syncMicButtons();
      syncToggles();
      return true;
    } catch (err) {
      var name = (err && err.name) || '';
      var msg = '마이크를 켤 수 없어요.';
      if (name === 'NotAllowedError' || name === 'SecurityError') msg = '마이크 사용을 허용하지 않았어요. 브라우저 주소창 옆 자물쇠에서 마이크를 허용해 주세요.';
      else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') msg = '마이크를 찾지 못했어요. 마이크가 있는 기기인지 확인해 주세요.';
      else if (name === 'NotReadableError') msg = '다른 앱이 마이크를 쓰고 있어요. 그 앱을 닫고 다시 눌러 주세요.';
      setMicStatus(msg, true);
      if (!quiet) showMicHelp(msg);
      return false;
    }
  }

  function stopMic(quiet) {
    mic.on = false;
    if (mic.stream) { mic.stream.getTracks().forEach(function (t) { t.stop(); }); mic.stream = null; }
    if (mic.ctx) { try { mic.ctx.close(); } catch (e) {} mic.ctx = null; }
    mic.analyser = null; mic.hist = [];
    ltPts = []; tnPts = [];
    if (!quiet) setMicStatus('마이크를 껐습니다.', false);
    syncMicButtons();
    syncToggles();
    resetPitchDisplay();
  }

  function setMicStatus(msg, warn) {
    var el = $('#tnState');
    if (el && !mic.on) { el.textContent = msg; el.className = 'state' + (warn ? ' bad' : ''); }
    var l = $('#ltState');
    if (l && !mic.on && !sess.on) { l.textContent = msg; l.className = 'state' + (warn ? ' bad' : ''); }
  }

  function showMicHelp(msg) {
    var box = $('#tnHelp');
    if (!box) return;
    box.textContent = msg;
    box.hidden = false;
  }

  /* YIN 피치 검출 — 55~1700Hz */
  function detectPitch(buf, sampleRate) {
    var N = buf.length, i, rms = 0, mean = 0;
    for (i = 0; i < N; i++) { rms += buf[i] * buf[i]; mean += buf[i]; }
    rms = Math.sqrt(rms / N); mean /= N;
    if (rms < 0.0020) return null;

    var ds = 2, M = Math.floor(N / ds);
    var y = new Float32Array(M);
    for (i = 0; i < M; i++) y[i] = ((buf[i * ds] - mean) + (buf[i * ds + 1] - mean)) / 2;

    var srr = sampleRate / ds;
    var minLag = Math.max(4, Math.floor(srr / 1700));
    var maxLag = Math.min(M - 3, Math.ceil(srr / 55));
    var d = new Float32Array(maxLag + 3);
    var tau, sum, diff;

    for (tau = minLag; tau <= maxLag + 1; tau++) {
      sum = 0;
      for (i = 0; i < M - tau; i++) { diff = y[i] - y[i + tau]; sum += diff * diff; }
      d[tau] = sum;
    }

    var cm = new Float32Array(maxLag + 3), running = 0;
    for (tau = minLag; tau <= maxLag; tau++) {
      running += d[tau];
      cm[tau] = running <= 0 ? 1 : d[tau] * (tau - minLag + 1) / running;
    }

    var TH = 0.15, pick = -1;
    for (tau = minLag + 1; tau < maxLag; tau++) {
      if (cm[tau] < TH) {
        while (tau + 1 < maxLag && cm[tau + 1] < cm[tau]) tau++;
        pick = tau; break;
      }
    }
    if (pick < 0) {
      var bm = 1e9;
      for (tau = minLag + 1; tau < maxLag; tau++) { if (cm[tau] < bm) { bm = cm[tau]; pick = tau; } }
      if (pick < 0) return null;
    }

    var shift = 0;
    if (pick > minLag + 1 && pick < maxLag - 1) {
      var y1 = d[pick - 1], y2 = d[pick], y3 = d[pick + 1];
      var den = (y1 - 2 * y2 + y3);
      if (den !== 0) {
        shift = 0.5 * (y1 - y3) / den;
        if (shift > 0.5) shift = 0.5;
        if (shift < -0.5) shift = -0.5;
      }
    }
    var period = (pick + shift) / srr;
    if (period <= 0) return null;
    return { freq: 1 / period, rms: rms, clarity: 1 - cm[pick] };
  }

  function median(arr) {
    var s = arr.slice().sort(function (a, b) { return a - b; });
    return s[Math.floor(s.length / 2)];
  }

  function processPitch(ts) {
    if (!mic.on || !mic.analyser) return;
    mic.analyser.getFloatTimeDomainData(mic.buf);
    var res = detectPitch(mic.buf, mic.ctx.sampleRate);
    if (!res || !res.freq || !isFinite(res.freq) || res.freq < 50 || res.freq > 1800) {
      mic.silentSince = mic.silentSince || ts;
      mic.level = (mic.level || 0) * 0.9;
      if (mic.hist.length) mic.hist = [];
      mic.lastPitch = null;
      if (ts - mic.silentSince > 260) showSilence();
      return;
    }
    mic.silentSince = 0;
    mic.level = Math.min(1, res.rms * 9);
    mic.hist.push(res.freq);
    if (mic.hist.length > 5) mic.hist.shift();
    var f = median(mic.hist);
    mic.lastPitch = f;

    var now = ts / 1000;

    /* ── 정밀 튜너: 가장 가까운 음 ── */
    var nearest = Math.round(69 + 12 * Math.log2(f / state.a4));
    var centsNote = 1200 * Math.log2(f / freqOf(nearest));
    var written = nearest + INSTS[state.inst].off;

    tnPts.push({ t: now, c: centsNote });
    trimPts(tnPts, 6.5);
    var tnBox = $('#tnTraceBox'); if (tnBox) tnBox.classList.add('has-data');

    $('#tnKo').textContent = koName(written);
    $('#tnKo').className = '';
    $('#tnSci').textContent = enName(written, false);
    $('#tnReal').textContent = '실음 ' + enName(nearest);
    $('#tnHz').textContent = f.toFixed(1);
    var cTxt = (Math.abs(centsNote) < 0.55 ? '±0' : sign(centsNote)) + '¢';
    $('#tnCents').textContent = cTxt;

    var ac = Math.abs(centsNote);
    var cls = ac <= 5 ? 'good' : (ac <= 18 ? 'near' : 'bad');
    $('#tnCents').className = 'tn-cents ' + cls;
    setGauge('tn', centsNote, cls);

    var st = $('#tnState');
    if (ac <= 5) st.textContent = '정확함';
    else if (ac <= 12) st.textContent = '거의 맞음';
    else st.textContent = centsNote < 0 ? (ac <= 30 ? '조금 낮음' : '낮음') : (ac <= 30 ? '조금 높음' : '높음');
    st.className = 'state ' + (ac <= 5 ? 'good' : (ac <= 12 ? 'near' : (centsNote < 0 ? 'low' : 'high')));

    var stab = stability(tnPts, 2.6);
    $('#tnStab').textContent = stab == null ? '흔들림 —' : '흔들림 ±' + Math.round(stab) + '¢';

    if (ac <= 5) {
      if (!mic.goodSince) mic.goodSince = ts;
      if (ts - mic.goodSince > 500) { $('#tnCard').classList.add('hit'); }
      if (ts - mic.goodSince > 700 && ts - mic.lastBurst > 4000) { mic.lastBurst = ts; }
    } else {
      mic.goodSince = 0;
      $('#tnCard').classList.remove('hit');
    }

    /* ── 롱톤 화면 ── */
    var centsTarget = 1200 * Math.log2(f / freqOf(targetConcert()));
    ltPts.push({ t: now, c: centsTarget });
    trimPts(ltPts, 8.5);
    var ltBox = $('#ltTraceBox'); if (ltBox) ltBox.classList.add('has-data');

    if (sess.on) {
      if (sess.holding && Math.abs(centsTarget) <= 250) {
        sess.samples.push(centsTarget);
        if (sess.samples.length > 3000) sess.samples.splice(0, 1500);
      }
      var s2 = stability2(sess.samples, 3);
      if (s2 != null) $('#ltStab').textContent = '흔들림 ±' + Math.round(s2) + '¢';
    }

    setGauge('lt', centsTarget, ac2cls(centsTarget));
    var lst = $('#ltState');
    var at = Math.abs(centsTarget);
    if (at > 150) {
      lst.textContent = '다른 음이에요 — ' + koName(written) + '(' + enName(written, false) + ')';
      lst.className = 'state bad';
    } else if (at <= 5) {
      lst.textContent = '정확함'; lst.className = 'state good';
      if (!mic.happyAt || ts - mic.happyAt > 2400) {
        mic.happyAt = ts;
        var mini = $('#miniSax');
        if (mini) { mini.classList.remove('happy'); void mini.offsetWidth; mini.classList.add('happy'); }
      }
    }
    else if (at <= 12) { lst.textContent = '거의 맞음'; lst.className = 'state near'; }
    else if (at <= 30) { lst.textContent = centsTarget < 0 ? '조금 낮음' : '조금 높음'; lst.className = 'state ' + (centsTarget < 0 ? 'low' : 'high'); }
    else { lst.textContent = centsTarget < 0 ? '낮음' : '높음'; lst.className = 'state ' + (centsTarget < 0 ? 'low' : 'high'); }
  }

  function ac2cls(c) { var a = Math.abs(c); return a <= 5 ? 'good' : (a <= 18 ? 'near' : 'bad'); }

  function trimPts(arr, secs) {
    var now = performance.now() / 1000;
    while (arr.length && now - arr[0].t > secs) arr.shift();
  }

  /* 최근 창 안에서 센트 범위의 절반 = 흔들림 */
  function stability(pts, secs) {
    var now = performance.now() / 1000;
    var lo = Infinity, hi = -Infinity, n = 0;
    for (var i = pts.length - 1; i >= 0; i--) {
      if (now - pts[i].t > secs) break;
      var c = pts[i].c;
      if (lo > c) lo = c;
      if (hi < c) hi = c;
      n++;
    }
    if (n < 4) return null;
    return (hi - lo) / 2;
  }
  function stability2(samples, n) {
    if (!samples.length) return null;
    var arr = samples.slice(-Math.max(4, n));
    if (arr.length < 4) return null;
    var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr);
    return (hi - lo) / 2;
  }

  function showSilence() {
    $('#tnKo').textContent = '♪';
    $('#tnKo').className = 'idle';
    $('#tnSci').textContent = '';
    $('#tnReal').textContent = '실음 —';
    $('#tnHz').textContent = '0.0';
    $('#tnCents').textContent = '—';
    $('#tnCents').className = 'tn-cents';
    setGauge('tn', 0, '');
    var st = $('#tnState');
    st.textContent = mic.on ? '소리를 내 보세요' : '마이크를 켜 주세요';
    st.className = 'state';
    $('#tnStab').textContent = '흔들림 —';
    $('#tnCard').classList.remove('hit');
    if (!sess.on) {
      var l = $('#ltState');
      l.textContent = mic.on ? '소리를 내 보세요' : '마이크를 켜 주세요';
      l.className = 'state';
      setGauge('lt', 0, '');
    }
  }

  function resetPitchDisplay() {
    showSilence();
    ['#tnTraceBox', '#ltTraceBox'].forEach(function (s) { var b = $(s); if (b) b.classList.remove('has-data'); });
    $('#ltStab').textContent = '흔들림 —';
    if (sess.on) { $('#ltState').textContent = '소리를 내 보세요'; $('#ltState').className = 'state'; }
  }

  function setGauge(which, cents, cls) {
    var mark = $('#' + which + 'Mark');
    var fill = $('#' + which + 'Fill');
    if (!mark) return;
    var p = 50 + clamp(cents, -50, 50);
    mark.style.left = p + '%';
    mark.className = 'g-mark ' + (cls || '');
    if (fill) {
      var w = Math.abs(clamp(cents, -50, 50));
      fill.style.left = (cents < 0 ? p : 50) + '%';
      fill.style.width = w + '%';
    }
  }

  /* ═══════════ 7. 궤적 그리기 ═══════════ */
  function drawWave(canvas, c, w, h, level) {
    var t = performance.now() / 1000;
    var mid = h / 2;
    var amp = Math.min(h / 2 - 3, 3.5 + (level || 0) * (h / 2 - 5));
    for (var k = 0; k < 2; k++) {
      c.beginPath();
      for (var x = 0; x <= w; x += 3) {
        var ph = x / w * Math.PI * 4 + t * (k ? 2.1 : 1.5) + k * 1.2;
        var y = mid + Math.sin(ph) * amp * (0.55 + 0.45 * Math.sin(t * 0.8 + x / w * 3));
        if (x === 0) c.moveTo(x, y); else c.lineTo(x, y);
      }
      c.strokeStyle = k ? 'rgba(240,180,41,.35)' : 'rgba(13,122,104,.32)';
      c.lineWidth = k ? 1.6 : 2;
      c.stroke();
    }
  }

  function drawTrace(canvas, pts, secs) {
    if (!canvas) return;
    var dpr = window.devicePixelRatio || 1;
    var w = canvas.clientWidth || canvas.parentNode.clientWidth || 300;
    var h = canvas.clientHeight || 40;
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
    var c = canvas.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    if (pts.length < 2) { drawWave(canvas, c, w, h, mic.on ? (mic.level || 0) : 0); return; }

    var mid = h / 2, half = h / 2 - 3;
    var band = (5 / 50) * half;
    c.fillStyle = 'rgba(77,122,69,.15)';
    c.fillRect(0, mid - band, w, band * 2);
    c.strokeStyle = 'rgba(70,58,40,.14)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(0, mid + 0.5); c.lineTo(w, mid + 0.5); c.stroke();
    c.strokeStyle = 'rgba(70,58,40,.07)';
    c.beginPath(); c.moveTo(0, mid - half + 0.5); c.lineTo(w, mid - half + 0.5);
    c.moveTo(0, mid + half - 0.5); c.lineTo(w, mid + half - 0.5); c.stroke();

    if (pts.length > 1) {
      var now = performance.now() / 1000;
      c.beginPath();
      var started = false, lastX = 0, lastY = mid;
      for (var i = 0; i < pts.length; i++) {
        var x = w - ((now - pts[i].t) / secs) * w;
        if (x < -4) continue;
        var y = mid - clamp(pts[i].c, -70, 70) / 50 * half;
        y = clamp(y, 2, h - 2);
        if (!started) { c.moveTo(x, y); started = true; }
        else c.lineTo(x, y);
        lastX = x; lastY = y;
      }
      c.strokeStyle = 'rgba(180,71,46,.55)';
      c.lineWidth = 2;
      c.lineJoin = 'round';
      c.stroke();
      if (started) {
        c.beginPath(); c.arc(lastX, lastY, 3.2, 0, Math.PI * 2);
        var lc = pts[pts.length - 1].c;
        c.fillStyle = Math.abs(lc) <= 5 ? '#4d7a45' : (Math.abs(lc) <= 18 ? '#c08a34' : '#b4472e');
        c.fill();
      }
    }
  }

  /* ═══════════ 8. 롱톤 세션 ═══════════ */
  var sess = {
    on: false, holding: false, holdingSince: 0, samples: [],
    countIn: 0, holdBeats: 8, free: false, lastBeat: -99
  };

  function buildBeats(box, meter, cls) {
    if (!box) return;
    box.innerHTML = '';
    for (var i = 0; i < meter; i++) {
      var d = document.createElement('span');
      d.className = cls + (i === 0 ? ' bar' : '');
      box.appendChild(d);
    }
  }

  function lightBeats(box, idx) {
    if (!box) return;
    var kids = box.children;
    for (var i = 0; i < kids.length; i++) {
      var on = (i === idx);
      if (kids[i].classList.contains('on') !== on) kids[i].classList.toggle('on', on);
    }
  }

  function clearBeats(box) { lightBeats(box, -1); }

  async function startLongTone() {
    if (sess.on) { stopLongTone(false); return; }
    var ctx = ensureAudio();
    if (!ctx) { setResult('이 브라우저에서는 소리를 낼 수 없어요.', true); return; }

    if (!mic.on) await enableMic(true);

    sess.on = true;
    sess.holding = false;
    sess.samples = [];
    sess.lastBeat = -99;
    sess.free = (state.hold === 0);
    sess.holdBeats = state.hold;
    sess.countIn = state.countIn ? 4 : 0;
    $('#ltResult').hidden = true;
    $('#ltStart').classList.add('is-on');
    $('#ltStart').setAttribute('aria-pressed', 'true');
    $('#ltStartIco').textContent = '■';
    $('#ltStartTxt').textContent = '멈춤';
    $('#ltFill').style.width = '0%';
    $('#ltBeatTxt').textContent = sess.countIn ? '예비 ' + sess.countIn + '박' : '준비';
    $('#ltStab').textContent = '흔들림 —';
    clearBeats($('#ltBeats'));

    if (state.drone) startDrone();

    var beats = sess.free ? null : (sess.countIn + sess.holdBeats);
    clockStart({
      bpm: state.bpm, meter: state.meter,
      vol: state.metro ? state.vol / 100 : 0,
      startBeat: -sess.countIn,
      beats: beats,
      onEvent: onLongEvent,
      onDone: finishLongTone,
      mode: 'lt'
    });
  }

  function onLongEvent(b, t) {
    if (!sess.on) return;
    var meter = state.meter;
    var idx = ((b % meter) + meter) % meter;
    lightBeats($('#ltBeats'), idx);

    if (b < 0) {
      $('#ltBeatTxt').textContent = '예비 ' + (b + sess.countIn + 1) + '박';
      return;
    }
    sess.lastBeat = b;
    if (b === 0) {
      sess.holding = true;
      sess.holdingSince = performance.now();
      $('#ltResult').hidden = true;
    }
    if (sess.free) {
      var secs = (performance.now() - sess.holdingSince) / 1000;
      $('#ltBeatTxt').textContent = secs.toFixed(1) + '초';
      $('#ltFill').style.width = Math.min(100, secs / 20 * 100) + '%';
    } else {
      $('#ltBeatTxt').textContent = (b + 1) + ' / ' + sess.holdBeats + '박';
      $('#ltFill').style.width = ((b + 1) / sess.holdBeats * 100) + '%';
    }
  }

  function finishLongTone() {
    if (!sess.on) return;
    sess.holding = false;
    var n = sess.samples.length;
    if (n < 6) {
      setResult(mic.on
        ? '롱톤을 마쳤어요. 마이크에 소리가 잘 잡히지 않아 음정은 기록하지 못했어요.'
        : '롱톤을 마쳤어요. 마이크를 켜면 음정 안정도를 기록할 수 있어요.', true);
    } else {
      var arr = sess.samples;
      var sum = 0, lo = Infinity, hi = -Infinity, good = 0;
      for (var i = 0; i < arr.length; i++) {
        var c = arr[i];
        sum += c;
        if (c < lo) lo = c;
        if (c > hi) hi = c;
        if (Math.abs(c) <= 10) good++;
      }
      var mean = sum / arr.length;
      var pct = Math.round(good / arr.length * 100);
      var head = (sess.free ? '자유 롱톤' : sess.holdBeats + '박') + ' 완주 · ' + koName(state.target) + '(' + enName(state.target, false) + ')';
      var verdict = pct >= 80 ? '아주 좋아요' : (pct >= 50 ? '좋아요' : '조금 더 힘을 빼 보세요');
      setResult(head + ' · 평균 ' + sign(mean) + '¢ · 흔들림 ±' + Math.round((hi - lo) / 2) + '¢ · 정확 ' + pct + '% — ' + verdict, pct < 50);
    }
    stopLongTone(true, true);
    $('#ltStartTxt').textContent = '다시 시작';
  }

  function stopLongTone(quiet, keepResult) {
    var was = sess.on;
    sess.on = false;
    sess.holding = false;
    clockStop();
    if (state.drone || drone.on) stopDrone(true);
    $('#ltStart').classList.remove('is-on');
    $('#ltStart').setAttribute('aria-pressed', 'false');
    $('#ltStartIco').textContent = '▶';
    $('#ltStartTxt').textContent = was ? '롱톤 시작' : '롱톤 시작';
    clearBeats($('#ltBeats'));
    $('#ltBeatTxt').textContent = '대기';
    $('#ltFill').style.width = '0%';
    if (!keepResult && !quiet) {
      if (sess.samples.length >= 8 && was) {
        var arr = sess.samples;
        var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr);
        var good = arr.filter(function (c) { return Math.abs(c) <= 10; }).length;
        setResult('중간 결과 · ' + arr.length + '개 측정 · 흔들림 ±' + Math.round((hi - lo) / 2) + '¢ · 정확 ' + Math.round(good / arr.length * 100) + '%', false);
      }
    }
    syncToggles();
  }

  function setResult(txt, warn) {
    var el = $('#ltResult');
    el.textContent = txt;
    el.className = 'result' + (warn ? ' warn' : '');
    el.hidden = false;
  }

  /* ═══════════ 9. 메트로놈 탭 ═══════════ */
  var metro = { on: false };
  var taps = [];

  async function startMetro() {
    if (metro.on) { stopMetro(); return; }
    var ctx = ensureAudio();
    if (!ctx) { return; }
    metro.on = true;
    $('#mtStart').classList.add('is-on');
    $('#mtStart').setAttribute('aria-pressed', 'true');
    $('#mtStartIco').textContent = '■';
    $('#mtStartTxt').textContent = '멈춤';
    clockStart({
      bpm: state.bpm, meter: state.meter, vol: state.vol / 100,
      startBeat: 0, beats: null,
      onEvent: onMetroBeat, mode: 'metro'
    });
  }

  function onMetroBeat(b) {
    var meter = state.meter;
    var idx = ((b % meter) + meter) % meter;
    lightBeats($('#mtBeats'), idx);
    $('#mtBeatTxt').textContent = (idx + 1) + '박' + (idx === 0 ? ' · 강박' : '');
  }

  function stopMetro() {
    if (!metro.on) return;
    metro.on = false;
    clockStop();
    $('#mtStart').classList.remove('is-on');
    $('#mtStart').setAttribute('aria-pressed', 'false');
    $('#mtStartIco').textContent = '▶';
    $('#mtStartTxt').textContent = '메트로놈 시작';
    clearBeats($('#mtBeats'));
    $('#mtBeatTxt').textContent = '준비';
  }

  /* ═══════════ 10. 화면 갱신 ═══════════ */
  function renderTarget() {
    var w = state.target;
    var c = targetConcert();
    $('#tgtKo').textContent = koName(w);
    $('#tgtSci').textContent = '(' + enName(w, false) + ')';
    $('#tgtReal').textContent = enName(c, true);
    $('#tgtHz').textContent = freqOf(c).toFixed(1) + ' Hz';

    var ih = INSTS[state.inst];
    $('#setNoteKo').textContent = koName(w);
    $('#setNoteSci').textContent = '(' + enName(w, false) + ')';
    $('#setNoteReal').textContent = '실음 ' + enName(c, true) + ' · ' + freqOf(c).toFixed(1) + ' Hz';
    $('#tnInstLbl').textContent = instLabel() + ' 기보음 · 실음은 아래';
    $('#instHint').textContent = instLabel() + ': 기보음이 실음보다 ' + ih.deg + ' 위 · 기보 ' + enName(WRITTEN_LOW, false) + ' ~ ' + enName(WRITTEN_HIGH, false) + ' (실음 ' + enName(ih.lowC, true) + ' ~ ' + enName(ih.highC, true) + ')';
  }

  function renderSummary() {
    var holdTxt = state.hold === 0 ? '자유 롱톤' : state.hold + '박 롱톤';
    $('#sumMain').textContent = instLabel() + ' · ' + holdTxt;
    $('#sumSub').textContent = state.bpm + ' BPM · ' + state.meter + '/4 · A=' + state.a4 + 'Hz';
    $('#setBpm').textContent = state.bpm;
    $('#mtBpmNum').textContent = state.bpm;
    $('#holdHint').textContent = state.bpm + ' BPM이면 ' + (state.hold === 0 ? '멈출 때까지 계속합니다.' : state.hold + '박은 약 ' + (state.hold * 60 / state.bpm).toFixed(1) + '초입니다.') + ' 자유는 멈출 때까지 계속합니다.';
    $('#noteHint').textContent = '기보 ' + enName(WRITTEN_LOW, false) + ' ~ ' + enName(WRITTEN_HIGH, false) + ' 안에서 고를 수 있습니다. 반음씩 올리며 롱톤하면 음역 전체를 고르게 단련할 수 있습니다.';
    var note = $('#noteReset');
    if (note) note.textContent = '가운데 음(기보 ' + enName(CENTER_NOTE, false) + ')으로';
  }

  function syncSetup() {
    $$('.inst').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-inst') === state.inst); });
    $$('.chip[data-inst]').forEach(function (b) { b.classList.toggle('is-on', b.getAttribute('data-inst') === state.inst); });
    $$('.seg-btn[data-hold]').forEach(function (b) { b.classList.toggle('is-on', +b.getAttribute('data-hold') === state.hold); });
    $$('.seg-btn[data-meter]').forEach(function (b) { b.classList.toggle('is-on', +b.getAttribute('data-meter') === state.meter); });
    $$('.seg-btn[data-a4]').forEach(function (b) { b.classList.toggle('is-on', +b.getAttribute('data-a4') === state.a4); });
    $$('.preset[data-bpm]').forEach(function (b) { b.classList.toggle('is-on', +b.getAttribute('data-bpm') === state.bpm); });
    $('#setCountIn').checked = state.countIn;
    $('#setDrone').checked = state.drone;
    $('#tnA4').textContent = 'A=' + state.a4;
    $('#mtVol').value = state.vol;
    $('#mtVolTxt').textContent = state.vol;
  }

  function syncToggles() {
    var qm = $('#qMetro');
    if (qm) { qm.setAttribute('aria-pressed', state.metro ? 'true' : 'false'); qm.classList.toggle('is-on', state.metro); qm.textContent = '🔊 메트로놈'; }
    var qd = $('#qDrone');
    if (qd) { qd.setAttribute('aria-pressed', drone.on ? 'true' : 'false'); qd.classList.toggle('is-on', drone.on); }
    syncMicButtons();
  }

  function syncMicButtons() {
    var lt = $('#ltMic'), tn = $('#tnMic');
    if (lt) {
      lt.textContent = mic.on ? '🎤 마이크 켜짐' : '🎤 마이크';
      lt.setAttribute('aria-pressed', mic.on ? 'true' : 'false');
      lt.classList.toggle('is-on', mic.on);
    }
    if (tn) {
      tn.innerHTML = mic.on ? '<span aria-hidden="true">🎤</span> 마이크 끄기' : '<span aria-hidden="true">🎤</span> 마이크 켜기';
      tn.setAttribute('aria-pressed', mic.on ? 'true' : 'false');
      tn.classList.toggle('is-on', mic.on);
    }
  }

  function setBpm(v) {
    state.bpm = clamp(Math.round(v), 40, 160);
    saveState();
    renderSummary();
    syncSetup();
    if (clock.running) clock.bpm = state.bpm;
    if (metro.on) { /* 다음 박부터 새 빠르기 */ }
  }

  function setMeter(v) {
    state.meter = v;
    saveState();
    buildBeats($('#ltBeats'), state.meter, 'beat');
    buildBeats($('#mtBeats'), state.meter, 'mt-beat');
    renderSummary();
    syncSetup();
    if (clock.running) clock.meter = state.meter;
    if (sess.on) stopLongTone(true);
    if (metro.on) { stopMetro(); startMetro(); }
  }

  function setInst(name) {
    if (!INSTS[name]) return;
    state.inst = name;
    saveState();
    renderTarget();
    syncSetup();
    syncToggles();
    ltPts = []; tnPts = [];
    if (drone.on) startDrone();
  }

  function setTarget(w) {
    state.target = clamp(Math.round(w), WRITTEN_LOW, WRITTEN_HIGH);
    saveState();
    renderTarget();
    ltPts = [];
    if (sess.on) stopLongTone(true);
    if (drone.on) startDrone();
  }

  function setA4(v) {
    state.a4 = v;
    saveState();
    renderTarget();
    syncSetup();
    tnPts = [];
    if (sess.on) stopLongTone(true);
    if (drone.on) startDrone();
  }

  function setVol(v) {
    state.vol = clamp(Math.round(v), 0, 100);
    saveState();
    $('#mtVolTxt').textContent = state.vol;
    if (clock.running) clock.vol = state.vol / 100;
  }

  /* ═══════════ 11. 표지 화면 ═══════════ */
  var coverEl = null;
  function coverNode() { if (!coverEl) coverEl = $('#coverScreen'); return coverEl; }

  function showCover() {
    var el = coverNode();
    if (!el) return;
    if (sess.on) stopLongTone(true);
    stopMetro();
    stopMic(true);
    stopDrone(true);
    el.hidden = false;
    void el.offsetWidth;
    el.classList.remove('is-hiding');
    document.body.classList.add('cover-open');
    var wrap = document.querySelector('.wrap');
    if (wrap) wrap.setAttribute('aria-hidden', 'true');
    var b = $('#coverStart');
    if (b) setTimeout(function () { try { b.focus({ preventScroll: true }); } catch (e) {} }, 60);
  }

  function hideCover() {
    var el = coverNode();
    if (!el || el.classList.contains('is-hiding')) return;
    stopLongTone(true);
    stopMetro();
    stopMic(true);
    stopDrone(true);
    el.classList.add('is-hiding');
    document.body.classList.remove('cover-open');
    var wrap = document.querySelector('.wrap');
    if (wrap) wrap.removeAttribute('aria-hidden');
    setTimeout(function () { el.hidden = true; }, 420);
  }

  function playChime() {
    var ctx = audio.ctx;
    if (!ctx) return;
    var now = ctx.currentTime + 0.03;
    [[784, 0], [1046.5, 0.1], [1318.5, 0.2]].forEach(function (n) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = n[0];
      var t = now + n[1];
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.14, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.26);
      o.connect(g); g.connect(audio.master);
      o.start(t); o.stop(t + 0.3);
    });
  }

  function bindCover() {
    $('#coverStart').addEventListener('click', function () {
      var ctx = beginAudio();
      warmAudio();
      whenRunning(ctx, function () { playChime(); });
      hideCover();
      showTab('lt');
    });
    $$('#coverScreen [data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        var ctx = beginAudio();
        whenRunning(ctx, function () { playChime(); });
        hideCover();
        showTab(b.getAttribute('data-go'));
      });
    });
    $('#homeBtn').addEventListener('click', function () { showCover(); });
  }

  /* ═══════════ 12. 탭 ═══════════ */
  var currentTab = 'lt';
  function showTab(name) {
    if (!name || name === currentTab) return;
    if (name !== 'lt') stopLongTone(true);
    if (name !== 'metro') stopMetro();
    if (name !== 'lt' && name !== 'tuner') stopMic(true);

    currentTab = name;
    document.body.className = 'tab-' + name;
    $$('.tab').forEach(function (t) {
      var on = t.getAttribute('data-tab') === name;
      t.classList.toggle('is-on', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    $$('.panel').forEach(function (p) { p.hidden = (p.id !== 'panel-' + name); });
    window.scrollTo(0, 0);
  }

  /* ═══════════ 13. 이벤트 연결 ═══════════ */
  function bindTabs() {
    $$('.tab').forEach(function (t) {
      t.addEventListener('click', function () { showTab(t.getAttribute('data-tab')); });
      t.addEventListener('keydown', function (ev) {
        var tabs = $$('.tab'), i = tabs.indexOf(t), n = null;
        if (ev.key === 'ArrowRight') n = tabs[(i + 1) % tabs.length];
        else if (ev.key === 'ArrowLeft') n = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (ev.key === 'Home') n = tabs[0];
        else if (ev.key === 'End') n = tabs[tabs.length - 1];
        if (n) { ev.preventDefault(); n.focus(); showTab(n.getAttribute('data-tab')); }
      });
    });
  }

  function bindSetup() {
    $('#openSetup').addEventListener('click', function () {
      $('#ltPractice').hidden = true;
      $('#ltSetup').hidden = false;
      $('#openSetup').setAttribute('aria-expanded', 'true');
      window.scrollTo(0, 0);
      var h = $('#ltSetup .setup-head h2');
      if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
    });
    function closeSetup() {
      $('#ltSetup').hidden = true;
      $('#ltPractice').hidden = false;
      $('#openSetup').setAttribute('aria-expanded', 'false');
      window.scrollTo(0, 0);
      $('#openSetup').focus({ preventScroll: true });
    }
    $('#closeSetupTop').addEventListener('click', closeSetup);
    $('#closeSetupBottom').addEventListener('click', closeSetup);

    $$('.inst').forEach(function (b) {
      b.addEventListener('click', function () { setInst(b.getAttribute('data-inst')); });
    });
    $$('.seg-btn[data-hold]').forEach(function (b) {
      b.addEventListener('click', function () {
        state.hold = +b.getAttribute('data-hold');
        saveState(); renderSummary(); syncSetup();
        if (sess.on) stopLongTone(true);
      });
    });
    $$('.seg-btn[data-meter]').forEach(function (b) {
      b.addEventListener('click', function () { setMeter(+b.getAttribute('data-meter')); });
    });
    $$('.seg-btn[data-a4]').forEach(function (b) {
      b.addEventListener('click', function () { setA4(+b.getAttribute('data-a4')); });
    });
    $$('.preset[data-bpm]').forEach(function (b) {
      b.addEventListener('click', function () { setBpm(+b.getAttribute('data-bpm')); });
    });
    $('#setBpmMinus').addEventListener('click', function () { setBpm(state.bpm - 5); });
    $('#setBpmPlus').addEventListener('click', function () { setBpm(state.bpm + 5); });
    $('#setCountIn').addEventListener('change', function (e) { state.countIn = e.target.checked; saveState(); });
    $('#setDrone').addEventListener('change', function (e) { state.drone = e.target.checked; saveState(); });
    $('#setNoteMinus').addEventListener('click', function () { setTarget(state.target - 1); });
    $('#setNotePlus').addEventListener('click', function () { setTarget(state.target + 1); });
    $('#noteReset').addEventListener('click', function () { setTarget(CENTER_NOTE); });
  }

  function bindPractice() {
    $('#ltStart').addEventListener('click', function () {
      /* 첫 터치에서 동기적으로 오디오 잠금 해제 → 그 뒤에 시작 */
      var ctx = beginAudio();
      whenRunning(ctx, function () { startLongTone(); });
    });
    $('#noteMinus').addEventListener('click', function () { setTarget(state.target - 1); });
    $('#notePlus').addEventListener('click', function () { setTarget(state.target + 1); });
    $('#refPlay').addEventListener('click', function () {
      var ctx = beginAudio();
      whenRunning(ctx, function () { playRefShot(); });
    });
    $('#qDrone').addEventListener('click', function () {
      var ctx = beginAudio();
      if (drone.on) { stopDrone(false); }
      else { whenRunning(ctx, function () { startDrone(); }); }
    });
    $('#qMetro').addEventListener('click', function () {
      state.metro = !state.metro;
      saveState();
      clock.vol = state.metro ? state.vol / 100 : 0;
      syncToggles();
    });
    $('#ltMic').addEventListener('click', function () {
      if (mic.on) stopMic(false); else enableMic(false);
    });
    $('#tnMic').addEventListener('click', function () {
      if (mic.on) stopMic(false); else enableMic(false);
    });
  }

  function bindTuner() {
    $$('.chip[data-inst]').forEach(function (b) {
      b.addEventListener('click', function () { setInst(b.getAttribute('data-inst')); });
    });
    $('#tnA4').addEventListener('click', function () { setA4(state.a4 === 442 ? 440 : 442); });
  }

  function bindMetro() {
    $('#mtStart').addEventListener('click', function () {
      var ctx = beginAudio();
      whenRunning(ctx, function () { startMetro(); });
    });
    $('#mtMinus').addEventListener('click', function () { setBpm(state.bpm - 1); });
    $('#mtPlus').addEventListener('click', function () { setBpm(state.bpm + 1); });
    $('#mtVol').addEventListener('input', function (e) { setVol(+e.target.value); });
    $$('#mtMeter .seg-btn').forEach(function (b) {
      b.addEventListener('click', function () { setMeter(+b.getAttribute('data-meter')); });
    });
    $('#mtTap').addEventListener('click', function () {
      var t = performance.now();
      if (taps.length && t - taps[taps.length - 1] > 2400) taps = [];
      taps.push(t);
      if (taps.length > 5) taps.shift();
      if (taps.length >= 2) {
        var d = (taps[taps.length - 1] - taps[0]) / (taps.length - 1);
        setBpm(60000 / d);
        $('#mtTapHint').textContent = state.bpm + ' BPM';
      } else {
        $('#mtTapHint').textContent = '한 번 더!';
      }
      setTimeout(function () {
        if (performance.now() - taps[taps.length - 1] > 2400 && taps.length) {
          taps = [];
          $('#mtTapHint').textContent = '(두 번 이상 두드리기)';
        }
      }, 2500);
    });
  }

  function buildRangeMap() {
    var box = $('#rangeMap');
    if (!box) return;
    box.innerHTML = '';
    INST_KEYS.forEach(function (k) {
      var it = INSTS[k];
      var row = document.createElement('div');
      row.className = 'rm-row';
      row.innerHTML =
        '<div class="rm-name">' + it.name + ' <small>' + it.acc + ' · 실음 ' + enName(it.lowC, true) + '~' + enName(it.highC, true) + '</small></div>' +
        '<div class="rm-bar" role="img" aria-label="' + it.name + ' 음역: 낮은 음은 처지기 쉽고, 가운데는 안정, 높은 음은 뜨기 쉽습니다">' +
        '<span class="rm-z flat">낮음 처짐</span><span class="rm-z mid">안정</span><span class="rm-z sharp">높음 뜸</span></div>';
      box.appendChild(row);
    });
  }

  /* ═══════════ 14. 메인 루프 ═══════════ */
  var lastDraw = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    var ctx = audio.ctx;

    if (ctx) {
      if (clock.events.length) {
        while (clock.events.length && clock.events[0].t <= ctx.currentTime + 0.022) {
          var ev = clock.events.shift();
          if (clock.onEvent) clock.onEvent(ev.b, ev.t);
        }
      }
      if (clock.finishAt && ctx.currentTime >= clock.finishAt) {
        clock.finishAt = 0;
        var done = clock.onDone;
        clock.onEvent = null;
        clock.onDone = null;
        if (done) done();
      }
    }

    if (mic.on && mic.analyser && ts - mic.lastShow > 45) {
      mic.lastShow = ts;
      processPitch(ts);
    }

    if (ts - lastDraw > 90) {
      lastDraw = ts;
      if (!$('#panel-lt').hidden) drawTrace($('#ltTrace'), ltPts, 8);
      if (!$('#panel-tuner').hidden) drawTrace($('#tnTrace'), tnPts, 6);
    }
  }

  /* ═══════════ 15. 시작 ═══════════ */
  function init() {
    loadState();
    /* 첫 터치 전에 컨텍스트를 만들어 두고(잠금 상태), 표지 버튼에서 resume+웜업 */
    ensureAudio();
    /* 유효값 보정 */
    state.target = clamp(state.target, WRITTEN_LOW, WRITTEN_HIGH);
    state.bpm = clamp(state.bpm, 40, 160);

    buildBeats($('#ltBeats'), state.meter, 'beat');
    buildBeats($('#mtBeats'), state.meter, 'mt-beat');
    renderTarget();
    renderSummary();
    syncSetup();
    syncToggles();
    syncMicButtons();
    buildRangeMap();

    bindTabs();
    bindSetup();
    bindPractice();
    bindTuner();
    bindMetro();
    bindCover();

    /* 표지 화면이 열려 있는 동안 본문은 읽어 주지 않음 */
    var wrapEl = document.querySelector('.wrap');
    if (wrapEl) wrapEl.setAttribute('aria-hidden', 'true');

    /* 첫 손가락에 오디오 깨우기 */
    document.addEventListener('pointerdown', function () { resumeAudio(); }, { once: true, passive: true });

    window.addEventListener('resize', function () { lastDraw = 0; });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (sess.on) stopLongTone(true);
        stopMetro();
      }
    });

    requestAnimationFrame(loop);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
