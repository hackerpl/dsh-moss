/* hud.src.js — MOSS 550W persistent HUD decoration + system-state linkage.
 * Classic script, IIFE, no module syntax, no injected styles, no inline styles.
 * Defines exactly globalThis.__MOSS_HUD__ = { create, setState, dispose }.
 * Consumed globals (all optional): __MOSS_AMBIENCE__ = { create, setState,
 *   setEnabled, isEnabled }; __MOSS_BOOT__ / __MOSS_EYE__ / __MOSS_STATUS__
 * are never touched. Visual styling comes from moss-ui/theme.css.
 * The boot overlay [data-moss-boot] owns the first ~3s; this layer stays
 * hidden until the app has mounted (or a single 8s fallback expires).
 */
(function () {
  'use strict';

  const G = globalThis;
  const DOC = document;
  const WIN = window;
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- constants ----------------------------------------------------
  const STATES = {
    idle: 'SYSTEM NOMINAL',
    input: 'INPUT DETECTED',
    thinking: 'NEURAL COMPUTE',
    generating: 'DATA STREAM',
    executing: 'TASK EXECUTION',
    completed: 'CYCLE COMPLETE',
    error: 'SYSTEM ALERT'
  };
  const MIN_DWELL = 300;        // 250-400ms shortest dwell / debounce
  const TERMINAL_HOLD = 3200;   // 2.5-4s auto return to idle
  const SCAN_THROTTLE = 500;    // 400-600ms mutation-scan throttle
  const INPUT_HOLD = 900;       // short 'input' dwell
  const SEND_HOLD = 1200;       // 'thinking' dwell after a send gesture
  const EXTERNAL_HOLD = 1200;   // external setState() wins over heuristics
  const FALLBACK_MS = 8000;     // one-shot boot wait fallback
  const WAVE_MS = 110;          // 90-140ms polyline refresh
  const LENS_MS = 42;           // ~24fps low-frequency transform writes
  const CLOCK_MS = 1000;
  const TELEMETRY_MS = 1200;
  const WAVE_W = 360, WAVE_H = 22, WAVE_N = 90;
  const EDITABLE_SEL = '[contenteditable], textarea, input';
  const SEND_SEL = '[class*="send"], [aria-label*="发送"], [type="submit"]';
  const SCAN_SELECTORS = [
    ['error', '[class*="error"],[class*="failed"],[data-state="error"],[data-state="failed"]'],
    ['generating', '[class*="generating"],[class*="streaming"],[data-state="generating"],[data-state="streaming"]'],
    ['executing', '[class*="executing"],[class*="running"],[data-state="executing"],[data-state="running"]'],
    ['thinking', '[class*="thinking"],[aria-busy="true"],[data-state="thinking"]'],
    ['executing', '[class*="tool"]'],
    ['completed', '[class*="complete"],[class*="success"],[data-state="completed"],[data-state="complete"]']
  ];
  const IRIS_ID = 'moss-hud-lens-iris';
  const CORE_ID = 'moss-hud-lens-core-glow';

  // ---------- tiny helpers -------------------------------------------------
  function safe(fn) {
    return function () { try { return fn.apply(this, arguments); } catch (_) {} };
  }
  function el(tag, attrs, parent) {
    const n = DOC.createElement(tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function sv(tag, attrs, parent) {
    const n = DOC.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function pad3(n) { const s = String(Math.round(n)); return s.length >= 3 ? s : ('000' + s).slice(-3); }
  let warned = false;
  function warnOnce(msg) {
    if (warned) return; warned = true;
    try { console.warn('[moss-hud] degraded:', msg); } catch (_) {}
  }
  function ambience() {
    try { const a = G.__MOSS_AMBIENCE__; return a && typeof a === 'object' ? a : null; }
    catch (_) { return null; }
  }
  function ambCall(method, args) {
    try {
      const a = ambience();
      if (!a || typeof a[method] !== 'function') return undefined;
      return a[method].apply(a, args || []);
    } catch (_) { return undefined; }
  }

  // ---------- instance state -----------------------------------------------
  let created = false, disposed = false, isReady = false, bodyRetry = 0;
  let reducedMotion = false, blurred = false;
  let hudEl = null, stateEl = null, gpuEl = null, memEl = null, netEl = null;
  let clockEl = null, polyEl = null, toggleEl = null, ticksG = null, coreG = null;
  let waitObserver = null, rootObserver = null;
  let rafId = null, stateTimer = null, terminalTimer = null, inputTimer = null;
  let scanTimer = null, fallbackTimer = null;
  const timers = new Set();
  const listeners = [];

  let current = 'idle', pending = null, pendingSource = 'auto';
  let lastAppliedAt = 0, seq = 0, inputToken = 0;
  let externalHoldUntil = 0, autoHoldUntil = 0, inputHoldUntil = 0;
  let ambienceCreated = false, bgOn = null;
  let gpu = 12, mem = 46, net = 38;
  let lastWaveAt = 0, lastLensAt = 0, lastClockAt = 0, lastTeleAt = 0;

  // ---------- timer / listener registry ------------------------------------
  function later(fn, ms) {
    const id = setTimeout(function () { timers.delete(id); safe(fn)(); }, ms);
    timers.add(id);
    return id;
  }
  function clearLater(id) {
    if (id === null || id === undefined) return;
    try { clearTimeout(id); } catch (_) {}
    timers.delete(id);
  }
  function on(target, type, fn, opts) {
    try { target.addEventListener(type, fn, opts); listeners.push([target, type, fn, opts]); }
    catch (_) {}
  }
  function stopLoop() {
    if (rafId !== null) { try { WIN.cancelAnimationFrame(rafId); } catch (_) {} rafId = null; }
  }

  // ---------- decorative telemetry / waveform ------------------------------
  function updateClock() {
    try {
      const d = new Date();
      clockEl.textContent = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' +
        pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) +
        ':' + pad2(d.getSeconds());
    } catch (_) {}
  }
  function walk(v, step, mid, lo, hi) {
    return clamp(v + (Math.random() - 0.5) * 2 * step + (mid - v) * 0.06, lo, hi);
  }
  function updateTelemetry() {
    try {
      gpu = walk(gpu, 4, 24, 4, 82);
      mem = walk(mem, 2.2, 48, 28, 86);
      net = walk(net, 7, 40, 2, 128);
      gpuEl.textContent = pad3(gpu) + '%';
      memEl.textContent = pad3(mem) + '%';
      netEl.textContent = pad3(net) + 'Mb/s';
    } catch (_) {}
  }
  /* Deterministic-ish decorative waveform: sine superposition + noise +
     occasional spike. State changes amplitude/frequency; error gets regular
     pulses, idle stays calm. This is ornament, NOT real system monitoring. */
  function wavePoints(ts) {
    const s = current;
    const t = ts / 1000;
    const active = (s === 'generating' || s === 'executing') ? 1.75 :
      (s === 'thinking' ? 1.35 : (s === 'error' ? 1.2 : (s === 'input' ? 1.12 : 1)));
    const amp = (s === 'idle' ? 2.3 : 4.4) * active;
    const f = s === 'idle' ? 0.9 : 1.7;
    const spikeIdx = Math.random() < 0.04 ? Math.floor(Math.random() * WAVE_N) : -1;
    const pulse = s === 'error' ? Math.pow(Math.max(0, Math.sin(t * 3.2)), 10) : 0;
    const parts = [];
    for (let i = 0; i < WAVE_N; i++) {
      const x = (i / (WAVE_N - 1)) * WAVE_W;
      const p = (i / (WAVE_N - 1)) * Math.PI * 2;
      let y = WAVE_H / 2 +
        Math.sin(p * f * 2 + t * 1.6) * amp * 0.55 +
        Math.sin(p * f * 5 - t * 2.3) * amp * 0.30 +
        Math.sin(p * f * 9 + t * 0.7) * amp * 0.15 +
        (Math.random() - 0.5) * amp * 0.25;
      if (i === spikeIdx) y -= amp * 1.7;
      if (pulse && i % 12 === 0) y -= pulse * amp * 2;
      parts.push(x.toFixed(1) + ',' + clamp(y, 1, WAVE_H - 1).toFixed(1));
    }
    return parts.join(' ');
  }
  function updateWave(ts) {
    try { polyEl.setAttribute('points', wavePoints(ts)); } catch (_) {}
  }
  function updateLens(ts) {
    const t = ts / 1000;
    try { ticksG.setAttribute('transform', 'rotate(' + ((t * 6) % 360).toFixed(2) + ')'); }
    catch (_) {}
    try { coreG.setAttribute('transform', 'scale(' + (1 + 0.08 * Math.sin(t * 1.4)).toFixed(3) + ')'); }
    catch (_) {}
  }

  function frame(ts) {
    rafId = null;
    if (disposed || !isReady || DOC.hidden) return;
    const slow = blurred ? 2 : 1;
    if (!reducedMotion && ts - lastWaveAt >= WAVE_MS * slow) { lastWaveAt = ts; updateWave(ts); }
    if (!reducedMotion && ts - lastLensAt >= LENS_MS * slow) { lastLensAt = ts; updateLens(ts); }
    if (ts - lastClockAt >= CLOCK_MS) { lastClockAt = ts; updateClock(); }
    if (ts - lastTeleAt >= TELEMETRY_MS * slow) {
      lastTeleAt = ts; updateTelemetry(); syncBg();
    }
    ensureLoop();
  }
  const loop = safe(frame);
  function ensureLoop() {
    if (disposed || !isReady || DOC.hidden || rafId !== null) return;
    try { rafId = WIN.requestAnimationFrame(loop); } catch (_) { rafId = null; }
  }

  // ---------- lens badge SVG ------------------------------------------------
  function buildLens(host) {
    const svg = sv('svg', { viewBox: '-60 -60 120 120', 'aria-hidden': 'true' }, host);
    const defs = sv('defs', null, svg);
    const iris = sv('radialGradient', { id: IRIS_ID }, defs);
    sv('stop', { offset: '0%', 'stop-color': '#6b0f0a' }, iris);
    sv('stop', { offset: '55%', 'stop-color': '#2a0706' }, iris);
    sv('stop', { offset: '100%', 'stop-color': '#080304' }, iris);
    const glow = sv('radialGradient', { id: CORE_ID }, defs);
    sv('stop', { offset: '0%', 'stop-color': '#ff6a55' }, glow);
    sv('stop', { offset: '60%', 'stop-color': '#8e140d' }, glow);
    sv('stop', { offset: '100%', 'stop-color': '#280605', 'stop-opacity': '0' }, glow);

    // concentric shell
    sv('circle', { r: '56', fill: 'none', stroke: 'currentColor', 'stroke-width': '1', opacity: '0.32' }, svg);
    sv('circle', { r: '49', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.7', opacity: '0.22' }, svg);

    // 72 precision ticks in a slowly rotating ring (CSS may also target this)
    ticksG = sv('g', { 'data-moss-hud-lens-ticks': '' }, svg);
    for (let i = 0; i < 72; i++) {
      const a = i * Math.PI / 36;
      const major = i % 6 === 0;
      const r1 = major ? 38 : 42, r2 = 46;
      const ca = Math.cos(a), sa = Math.sin(a);
      sv('line', {
        x1: (ca * r1).toFixed(2), y1: (sa * r1).toFixed(2),
        x2: (ca * r2).toFixed(2), y2: (sa * r2).toFixed(2),
        stroke: 'currentColor', 'stroke-width': major ? '1.2' : '0.6',
        opacity: major ? '0.75' : '0.38'
      }, ticksG);
    }

    // dark red gradient iris
    sv('circle', { r: '32', fill: 'url(#' + IRIS_ID + ')', opacity: '0.92' }, svg);
    sv('circle', { r: '32', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.6', opacity: '0.35' }, svg);
    sv('circle', { r: '20', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.5', opacity: '0.18' }, svg);

    // breathing core (CSS may also target this)
    coreG = sv('g', { 'data-moss-hud-lens-core': '' }, svg);
    sv('circle', { r: '12', fill: 'url(#' + CORE_ID + ')' }, coreG);
    sv('circle', { r: '4.5', fill: '#ff5a48', opacity: '0.8' }, coreG);
    sv('circle', { r: '12', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.5', opacity: '0.4' }, coreG);

    // 8 screws
    const screws = sv('g', null, svg);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4 + 0.3;
      const x = Math.cos(a) * 52, y = Math.sin(a) * 52;
      sv('circle', { cx: x.toFixed(2), cy: y.toFixed(2), r: '2.6', fill: 'none',
        stroke: 'currentColor', 'stroke-width': '0.8', opacity: '0.6' }, screws);
      sv('line', {
        x1: (x - 1.4).toFixed(2), y1: (y - 1.2).toFixed(2),
        x2: (x + 1.4).toFixed(2), y2: (y + 1.2).toFixed(2),
        stroke: 'currentColor', 'stroke-width': '0.6', opacity: '0.45'
      }, screws);
    }
  }

  // ---------- DOM contract --------------------------------------------------
  function buildHud() {
    hudEl = el('div', { 'data-moss-hud': '', 'aria-hidden': 'true', hidden: '' }, DOC.body);
    const corners = el('div', { 'data-moss-hud-corners': '' }, hudEl);
    ['tl', 'tr', 'bl', 'br'].forEach(function (k) {
      el('div', { 'data-moss-hud-cross': k }, corners);
    });
    el('div', { 'data-moss-hud-meta': '' }, hudEl).textContent =
      'MOSS 550W / CAMERA UNIT / F 1.4 50mm IR+VIS';
    buildLens(el('div', { 'data-moss-hud-lens': '' }, hudEl));

    const bar = el('div', { 'data-moss-hud-bar': '' }, hudEl);
    const term = el('span', { 'data-moss-hud-term': '' }, bar);
    term.appendChild(DOC.createTextNode('TERMINAL ID '));
    el('b', null, term).textContent = '550W';
    el('span', { 'data-moss-hud-sep': '' }, bar).textContent = '|';
    stateEl = el('span', { 'data-moss-hud-state': '' }, bar);
    stateEl.textContent = STATES[current] || STATES.idle;

    const metrics = el('span', { 'data-moss-hud-metrics': '' }, bar);
    metrics.appendChild(DOC.createTextNode('GPU '));
    gpuEl = el('b', { 'data-moss-hud-gpu': '' }, metrics); gpuEl.textContent = '012%';
    metrics.appendChild(DOC.createTextNode(' '));
    el('span', { 'data-moss-hud-sep': '' }, metrics).textContent = '|';
    metrics.appendChild(DOC.createTextNode(' MEM '));
    memEl = el('b', { 'data-moss-hud-mem': '' }, metrics); memEl.textContent = '046%';
    metrics.appendChild(DOC.createTextNode(' '));
    el('span', { 'data-moss-hud-sep': '' }, metrics).textContent = '|';
    metrics.appendChild(DOC.createTextNode(' NET '));
    netEl = el('b', { 'data-moss-hud-net': '' }, metrics); netEl.textContent = '038Mb/s';

    const waveSpan = el('span', { 'data-moss-hud-wave': '' }, bar);
    const waveSvg = sv('svg', { viewBox: '0 0 360 22', preserveAspectRatio: 'none' }, waveSpan);
    polyEl = sv('polyline', { points: wavePoints(0) }, waveSvg);
    clockEl = el('span', { 'data-moss-hud-clock': '' }, bar);
    clockEl.textContent = '2025-01-27 14:32:08';
    toggleEl = el('button', {
      'data-moss-hud-toggle': '', type: 'button',
      'aria-label': '切换动态背景',
      'data-moss-hud-bg': bgOn === false ? 'off' : 'on'
    }, bar);
    toggleEl.textContent = 'BG';
    hudEl.setAttribute('data-moss-hud-bg', bgOn === false ? 'off' : 'on');
  }

  // ---------- background toggle / ambience integration ---------------------
  function ensureAmbience() {
    if (ambienceCreated) return;
    const a = ambience();
    if (a && typeof a.create === 'function') { ambCall('create'); ambienceCreated = true; }
  }
  function setBgAttr(onFlag) {
    const v = onFlag ? 'on' : 'off';
    try { if (toggleEl) toggleEl.setAttribute('data-moss-hud-bg', v); } catch (_) {}
    try { if (hudEl) hudEl.setAttribute('data-moss-hud-bg', v); } catch (_) {}
  }
  function syncBg() {
    ensureAmbience();                     // late-loading engine is fine
    const a = ambience();
    if (!a || typeof a.isEnabled !== 'function') return;
    let onFlag;
    try { onFlag = !!a.isEnabled(); } catch (_) { return; }
    if (onFlag !== bgOn) { bgOn = onFlag; setBgAttr(onFlag); }
  }
  function onToggle() {
    const a = ambience();
    if (!a || typeof a.setEnabled !== 'function' || typeof a.isEnabled !== 'function') return;
    let onFlag;
    try { onFlag = !!a.isEnabled(); } catch (_) { return; }
    try { a.setEnabled(!onFlag); } catch (_) { /* engine owns localStorage */ }
    let now = onFlag;
    try { now = !!a.isEnabled(); } catch (_) {}
    bgOn = now; setBgAttr(now);           // text stays "BG", attribute drives CSS
  }

  // ---------- state machine -------------------------------------------------
  function applyPending(now) {
    if (pending === null || disposed) return;
    const name = pending;
    pending = null;
    if (name === current) return;
    current = name;
    lastAppliedAt = now;
    try { if (stateEl) stateEl.textContent = STATES[name]; } catch (_) {}
    ambCall('setState', [name]);
    clearLater(terminalTimer); terminalTimer = null;
    if (name === 'completed' || name === 'error') {
      const mySeq = seq;
      terminalTimer = later(function () {
        terminalTimer = null;
        if (disposed || mySeq !== seq) return;
        request('idle', 'auto');
      }, TERMINAL_HOLD);
    }
  }
  function request(name, source) {
    if (disposed || !Object.prototype.hasOwnProperty.call(STATES, name)) return;
    const now = Date.now();
    seq++;
    pending = name; pendingSource = source;
    if (source === 'external') externalHoldUntil = now + EXTERNAL_HOLD;
    const wait = MIN_DWELL - (now - lastAppliedAt);
    if (wait <= 0) {
      clearLater(stateTimer); stateTimer = null;
      applyPending(now);
    } else if (stateTimer === null) {
      stateTimer = later(function () { stateTimer = null; applyPending(Date.now()); }, wait);
    }
  }
  function setState(name) { request(name, 'external'); }

  // ---------- heuristic detection ------------------------------------------
  function noteInput() {
    const now = Date.now();
    inputHoldUntil = now + INPUT_HOLD;
    autoHoldUntil = Math.max(autoHoldUntil, now + INPUT_HOLD);
    request('input', 'auto');
    const token = ++inputToken;
    clearLater(inputTimer);
    inputTimer = later(function () {
      inputTimer = null;
      if (disposed || token !== inputToken) return;
      if (current === 'input' && pending === null) request('idle', 'auto');
    }, INPUT_HOLD);
  }
  function noteSend() {
    ++inputToken;                         // invalidate pending input fallback
    clearLater(inputTimer); inputTimer = null;
    autoHoldUntil = Date.now() + SEND_HOLD;
    request('thinking', 'auto');
  }
  function onActivity(e) {
    if (disposed || !isReady || DOC.hidden) return;
    const t = e.target;
    const node = t && t.nodeType === 1 ? t : (t && t.parentElement);
    if (!node || typeof node.closest !== 'function') return;
    const isEnter = e.type === 'keydown' && (e.key === 'Enter' || e.keyCode === 13);
    if (isEnter || e.type === 'pointerdown') {
      if (node.closest(SEND_SEL)) { noteSend(); return; }
    }
    if (node.closest(EDITABLE_SEL)) noteInput();
  }
  function dataStateValue(v) {
    const s = String(v || '').toLowerCase();
    if (/error|fail/.test(s)) return 'error';
    if (/generat|stream/.test(s)) return 'generating';
    if (/execut|running|tool/.test(s)) return 'executing';
    if (/think|busy|pending|load/.test(s)) return 'thinking';
    if (/complete|success|done/.test(s)) return 'completed';
    return null;
  }
  /* Short-circuit querySelector scan, capped at 200 [data-state] nodes. */
  function scanState() {
    const host = DOC.getElementById('root');
    if (!host) return 'idle';
    try {
      // error / failed always wins
      if (host.querySelector(SCAN_SELECTORS[0][1])) return 'error';
      const ds = host.querySelectorAll('[data-state]');
      const n = Math.min(ds.length, 200);
      const rank = { error: 5, generating: 4, executing: 3, thinking: 2, completed: 1 };
      let best = 'idle', bestRank = 0;
      for (let i = 0; i < n; i++) {
        const mapped = dataStateValue(ds[i].getAttribute('data-state'));
        if (mapped && rank[mapped] > bestRank) { best = mapped; bestRank = rank[mapped]; }
      }
      if (best !== 'idle') return best;
      for (let i = 0; i < SCAN_SELECTORS.length; i++) {
        if (host.querySelector(SCAN_SELECTORS[i][1])) return SCAN_SELECTORS[i][0];
      }
    } catch (_) {}
    return 'idle';
  }
  function runScan() {
    scanTimer = null;
    if (disposed || !isReady || DOC.hidden || blurred) return;
    const now = Date.now();
    if (now < externalHoldUntil || now < autoHoldUntil || now < inputHoldUntil) return;
    if (current === 'completed' || current === 'error') return;  // let terminal hold finish
    const s = scanState();
    if (s !== current || pending !== null) request(s, 'auto');
  }
  function scheduleScan() {
    if (scanTimer !== null || disposed || !isReady || DOC.hidden) return;
    scanTimer = later(runScan, SCAN_THROTTLE);
  }
  function attachRootObserver() {
    try {
      const host = DOC.getElementById('root');
      if (!host || typeof MutationObserver !== 'function') return;
      rootObserver = new MutationObserver(safe(scheduleScan));
      rootObserver.observe(host, {
        childList: true, subtree: true, attributes: true,
        attributeFilter: ['class', 'data-state', 'aria-busy']
      });
    } catch (_) { rootObserver = null; }
  }

  // ---------- visibility / focus -------------------------------------------
  function onVisibility() {
    if (DOC.hidden) { stopLoop(); clearLater(scanTimer); scanTimer = null; }
    else { ensureLoop(); scheduleScan(); }
  }
  function onBlur() { blurred = true; }
  function onFocus() { blurred = false; }

  // ---------- boot waiting --------------------------------------------------
  function bootLayerPresent() {
    try { return !!DOC.querySelector('[data-moss-boot]'); } catch (_) { return false; }
  }
  function appMounted() {
    try {
      const host = DOC.getElementById('root');
      if (!host || !host.children || !host.children.length) return false;
      for (let i = 0; i < host.children.length; i++) {
        const c = host.children[i];
        if (!c.hasAttribute || !c.hasAttribute('data-dsh-boot')) return true;
      }
      return false;
    } catch (_) { return false; }
  }
  function checkReady() {
    if (disposed || isReady || !created) return;
    if (!bootLayerPresent() && appMounted()) ready();
  }
  function installWaitObserver() {
    try {
      if (typeof MutationObserver !== 'function') { warnOnce('MutationObserver unavailable'); return; }
      waitObserver = new MutationObserver(safe(checkReady));
      waitObserver.observe(DOC.body || DOC.documentElement, { childList: true, subtree: true });
    } catch (_) { warnOnce('boot wait observer failed'); }
  }

  // ---------- lifecycle -----------------------------------------------------
  function attachInteractions() {
    const passiveCapture = { passive: true, capture: true };
    on(DOC, 'input', safe(onActivity), passiveCapture);
    on(DOC, 'keydown', safe(onActivity), passiveCapture);
    on(DOC, 'pointerdown', safe(onActivity), passiveCapture);
    on(DOC, 'compositionstart', safe(onActivity), passiveCapture);
    on(toggleEl, 'click', safe(onToggle), { passive: true });
    on(DOC, 'visibilitychange', safe(onVisibility), { passive: true });
    on(WIN, 'blur', safe(onBlur), { passive: true });
    on(WIN, 'focus', safe(onFocus), { passive: true });
    attachRootObserver();
  }
  function ready() {
    if (isReady || disposed) return;
    isReady = true;
    try { if (waitObserver) waitObserver.disconnect(); } catch (_) {}
    waitObserver = null;
    clearLater(fallbackTimer); fallbackTimer = null;
    try { hudEl.removeAttribute('hidden'); } catch (_) {}
    try { hudEl.setAttribute('data-moss-live', ''); } catch (_) {}
    ensureAmbience();
    syncBg();
    attachInteractions();
    updateClock();
    if (reducedMotion) { try { polyEl.setAttribute('points', wavePoints(0)); } catch (_) {} }
    ensureLoop();
    scheduleScan();
  }
  function create() {
    if (disposed) return;
    if (created) return;
    if (!DOC.body) {
      if (bodyRetry++ < 20) later(function () { if (!disposed && !created) create(); }, 100);
      else warnOnce('document.body unavailable');
      return;
    }
    created = true;
    try {
      reducedMotion = !!(WIN.matchMedia && WIN.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (_) { reducedMotion = false; }
    try { buildHud(); } catch (_) { warnOnce('HUD build failed'); return; }
    ensureAmbience();
    syncBg();
    checkReady();
    if (!isReady) {
      installWaitObserver();
      fallbackTimer = later(function () {
        fallbackTimer = null;
        if (!isReady) { warnOnce('boot wait timed out'); ready(); }
      }, FALLBACK_MS);
    }
  }
  function dispose() {
    if (disposed) return;
    disposed = true; isReady = false;
    stopLoop();
    for (const id of timers) { try { clearTimeout(id); } catch (_) {} }
    timers.clear();
    stateTimer = terminalTimer = inputTimer = scanTimer = fallbackTimer = null;
    const observers = [waitObserver, rootObserver];
    waitObserver = rootObserver = null;
    for (let i = 0; i < observers.length; i++) {
      try { if (observers[i]) observers[i].disconnect(); } catch (_) {}
    }
    for (let i = listeners.length - 1; i >= 0; i--) {
      const l = listeners[i];
      try { l[0].removeEventListener(l[1], l[2], l[3]); } catch (_) {}
    }
    listeners.length = 0;
    try { if (hudEl && hudEl.parentNode) hudEl.parentNode.removeChild(hudEl); } catch (_) {}
    hudEl = stateEl = gpuEl = memEl = netEl = clockEl = polyEl = toggleEl = null;
    ticksG = coreG = null;
    pending = null; pendingSource = 'auto';
  }

  G.__MOSS_HUD__ = {
    create: safe(create),
    setState: safe(setState),
    dispose: safe(dispose)
  };
})();
