/* MOSS 550W — main interface layer (v2).
 * Injects the camera-unit hero stage and the floor telemetry strip, and keeps
 * the stage mounted across SPA navigation. Styling lives in moss-ui/theme.css.
 * Public contract: globalThis.__MOSS_HUD__ = { create, setState, dispose }.
 */
(function () {
  'use strict';

  var G = globalThis;
  var DOC = document;
  var WIN = window;

  var created = false;
  var disposed = false;
  var statusEl = null;
  var stageHudEl = null;
  var heroArtEl = null;
  var lastHome = null;
  var lastClockText = '';
  var lastCpuText = '';
  var lastGpuText = '';
  var lastMemText = '';
  var lastNetText = '';
  var lastHeadlineEl = null;
  var lastHeadlineText = '';
  var clockEl = null;
  var waveEl = null;
  var sysEl = null;
  var cpuEl = null;
  var gpuEl = null;
  var memEl = null;
  var netEl = null;
  var observer = null;
  var statusObserver = null;
  var visibleItems = new Set();
  var frameEl = null;
  var pollTimer = null;
  var scanTimer = null;
  var clockTimer = null;
  var waveTimer = null;
  var waveActive = false;
  var telemetryTimer = null;
  var telemetryAbort = null;
  var telemetryBusy = false;
  var telemetryActive = false;
  var waveLoad = 1;
  var wavePhase = 0;
  var reducedMotion = false;
  var chat = null;
  var originalDarkTheme = null;
  var originalDarkThemeRead = false;

  var WAVE_COUNT = 81;
  var WAVE_X = new Array(WAVE_COUNT);
  var WAVE_BASE_SIN = new Float64Array(WAVE_COUNT);
  var WAVE_BASE_COS = new Float64Array(WAVE_COUNT);
  var WAVE_WOB_SIN = new Float64Array(WAVE_COUNT);
  var WAVE_WOB_COS = new Float64Array(WAVE_COUNT);
  var WAVE_STATIC_SPIKE = new Float64Array(WAVE_COUNT);
  var WAVE_PTS = new Array(WAVE_COUNT);
  (function initWaveTables() {
    for (var i = 0; i < WAVE_COUNT; i++) {
      var x = i * 1.5;
      WAVE_X[i] = (i === 0 ? 'M' : 'L') + x + ' ';
      var ba = x * 0.13;
      var wa = x * 0.72;
      WAVE_BASE_SIN[i] = Math.sin(ba);
      WAVE_BASE_COS[i] = Math.cos(ba);
      WAVE_WOB_SIN[i] = Math.sin(wa);
      WAVE_WOB_COS[i] = Math.cos(wa);
      var d48 = (x - 48.5) / 4.4;
      var d17 = (x - 17) / 2.4;
      var d82 = (x - 82) / 3.2;
      var d96 = (x - 96) / 4.2;
      var d108 = (x - 108) / 4.5;
      WAVE_STATIC_SPIKE[i] =
        Math.exp(-(d48 * d48)) * 6.8 +
        Math.exp(-(d17 * d17)) * 1.7 +
        Math.exp(-(d82 * d82)) * 2.5 +
        Math.exp(-(d96 * d96)) * 2.1 +
        Math.exp(-(d108 * d108)) * 1.1;
    }
  })();

  var STATE_LABELS = {
    idle: 'SYSTEM NOMINAL',
    input: 'INPUT DETECTED',
    thinking: 'NEURAL COMPUTE',
    generating: 'DATA STREAM',
    executing: 'TASK EXECUTION',
    completed: 'CYCLE COMPLETE',
    error: 'SYSTEM ALERT'
  };

  function safe(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (_) { return undefined; }
    };
  }

  function qs(sel, root) { return (root || DOC).querySelector(sel); }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  /* ---------------------------------------------------------------------
     Lens artwork: a layered SVG optical unit. Geometry is generated here so
     the tick marks and iris blades stay perfectly even.
     --------------------------------------------------------------------- */
  function buildLensMarkup() {
    // The optical axis is (0,0). Keep the reticle, callouts and wordmark on
    // one scale, including when a growing draft reduces the available height.
    const rings = (count, pitch, radius) => Array.from({ length: count }, (_, i) =>
      `<circle r="${radius + pitch * i}"/>`).join('');
    const mounts = Array.from({ length: 6 }, (_, i) => `
      <g transform="rotate(${60 * i})">
        <path d="M-25-111 Q0-117 25-111 L23-98 Q0-104-23-98Z" fill="#060709" stroke="#010203" stroke-width="2"/>
        <path d="M-23-109 Q0-114 23-109 L21-99 Q0-104-21-99Z" fill="url(#ml-plate)" stroke="#959496" stroke-width=".55"/>
        <path d="M-21-108 Q0-113 21-108" stroke="#fff" stroke-opacity=".5"/>
        <circle cy="-106" r="2" fill="#0b0b0c" stroke="#989494" stroke-width=".6"/>
        <path d="M-1-107l2 2" stroke="#5b5c60" stroke-width=".8"/>
        <path d="M-2-121h4v8h-4z" transform="rotate(30)" fill="#0a0a0d" stroke="#898a8d" stroke-width=".5"/>
      </g>`).join('');
    const iris = Array.from({ length: 24 }, (_, i) =>
      `<path transform="rotate(${15 * i})" d="M0-44L-18-78A80 80 0 0 1 3-80L11-43Z"/>`).join('');

    return `<div class="moss-hero-art" data-moss-skin="hero" aria-hidden="true">
      <svg class="moss-lens-svg" viewBox="-320 -174 640 378" fill="none" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id="ml-steel" x1="0" y1="0" x2=".31" y2="1">
            <stop stop-color="#242528"/><stop offset=".14" stop-color="#141417"/>
            <stop offset=".27" stop-color="#46464a"/><stop offset=".38" stop-color="#242427"/>
            <stop offset=".68" stop-color="#141417"/><stop offset=".83" stop-color="#08090b"/>
            <stop offset="1" stop-color="#151518"/>
          </linearGradient>
          <linearGradient id="ml-edge" x1=".08" y1=".1" x2=".91" y2=".9">
            <stop stop-color="#58575c"/><stop offset=".22" stop-color="#131417"/>
            <stop offset=".4" stop-color="#747476"/><stop offset=".56" stop-color="#f2f0ec"/>
            <stop offset=".68" stop-color="#37373c"/><stop offset="1" stop-color="#06070a"/>
          </linearGradient>
          <linearGradient id="ml-plate">
            <stop stop-color="#2c2c30"/><stop offset=".45" stop-color="#69696e"/>
            <stop offset=".83" stop-color="#c0bebe"/><stop offset="1" stop-color="#8a898b"/>
          </linearGradient>
          <radialGradient id="ml-shade" cx=".66" cy=".04" r=".78">
            <stop stop-color="#07070a" stop-opacity="0"/><stop offset=".38" stop-color="#07070a" stop-opacity=".52"/>
            <stop offset="1" stop-color="#090a0c" stop-opacity=".89"/>
          </radialGradient>
          <radialGradient id="ml-glass">
            <stop stop-color="#800308"/><stop offset=".34" stop-color="#4d0104"/>
            <stop offset=".6" stop-color="#1a0507"/><stop offset=".82" stop-color="#100a0c"/>
            <stop offset=".89" stop-color="#24080a"/><stop offset=".94" stop-color="#0d0406"/>
            <stop offset="1" stop-color="#050507"/>
          </radialGradient>
          <radialGradient id="ml-core">
            <stop stop-color="#fff"/><stop offset=".14" stop-color="#ff4847"/>
            <stop offset=".31" stop-color="#ff0506"/><stop offset=".65" stop-color="#f70006" stop-opacity=".32"/>
            <stop offset="1" stop-color="#f60000" stop-opacity="0"/>
          </radialGradient>
          <linearGradient id="ml-flare">
            <stop stop-color="#ff0811" stop-opacity="0"/><stop offset=".22" stop-color="#ff3032"/>
            <stop offset=".35" stop-color="#ff0307" stop-opacity=".46"/><stop offset=".5" stop-color="#ff1d1c"/>
            <stop offset=".65" stop-color="#ff0307" stop-opacity=".46"/><stop offset=".78" stop-color="#ff3032"/>
            <stop offset="1" stop-color="#ff0811" stop-opacity="0"/>
          </linearGradient>
          <filter id="ml-soft" x="-50%" y="-100%" width="200%" height="300%"><feGaussianBlur stdDeviation="3"/></filter>
        </defs>

        <!-- Calibration scale and targeting marks -->
        <g stroke="#e3e2e0" stroke-width="1">
          <circle r="145" pathLength="144" stroke-width="5" stroke-dasharray=".14 .86" opacity=".39"/>
          <circle r="145" pathLength="36" stroke-width="8" stroke-dasharray=".035 .965" opacity=".29"/>
          <path d="M-116-140h14m-14 0v14 M139-140h-14m14 0v14 M-117 120h14m-14 0v-14 M139 120h-14m14 0v-14
            M0-172v31m-9-18H9 M0 128v23m-10-13h20 M-160 0h26m-10-7V7 M137 0h25m-17-7V7" opacity=".83"/>
          <path class="moss-reticle" d="M73-144Q96-133 116-113M-73 144Q-96 133-116 113" stroke="#ff1017" stroke-width="1.5"/>
          <path d="M-139 27l-6 1m8 6-6 1m8 6-6 2m8 5-6 2m9 5-6 3m9 4-6 3 M-172 23l-5 1m6 6-5 1m6 6-5 1m7 6-5 1m7 6-5 2m7 5-5 2"
            stroke="#d24738" opacity=".78"/>
        </g>

        <!-- Blackened steel housing, recessed fasteners and turned edges -->
        <circle cy="5" r="127" fill="#020205" opacity=".65" filter="url(#ml-soft)"/>
        <circle r="122" fill="url(#ml-steel)" stroke="#414044"/>
        <circle r="118" stroke="url(#ml-edge)" stroke-width="7"/>
        <circle r="113" stroke="#020306" stroke-width="3"/>
        <circle r="110" stroke="url(#ml-edge)" stroke-width="1.1"/>
        <g stroke="#08090b" stroke-width=".55" opacity=".53">${rings(7, 1, 102)}</g>
        ${mounts}
        <circle r="122" fill="url(#ml-shade)"/>
        <path d="M-23-120A122 122 0 0 1 98-73 M-121-12A122 122 0 0 1-105-62" stroke="url(#ml-edge)" stroke-width="1.2"/>
        <path d="M-60-99A116 116 0 0 1 70-92" stroke="#f9f7f5" stroke-opacity=".4"/>
        <circle r="98" fill="#050508" stroke="#000" stroke-width="3"/>
        <circle r="95" stroke="url(#ml-edge)" stroke-width="3"/>
        <circle r="92.5" stroke="#3b3a3c"/>
        <circle r="90" stroke="#171719" stroke-width="2.5"/>
        <path d="M-12 93A94 94 0 0 1-89 30" stroke="#e2dddc" stroke-opacity=".65"/>
        <path d="M-75 50A90 90 0 0 1-86-26" stroke="#838184" stroke-width=".7"/>

        <!-- Curved glass, iris and diffraction rings -->
        <circle r="87" fill="url(#ml-glass)" stroke="#371719"/>
        <g fill="#2a0607" stroke="#c83c31" stroke-width=".45" opacity=".2">${iris}</g>
        <g stroke="#ff2929" stroke-width=".55" opacity=".23">${rings(5, 8, 40)}</g>
        <path d="M-74 22A78 78 0 0 0-32 70 M19-76A78 78 0 0 1 73-27"
          stroke="#d10c11" stroke-width="5" filter="url(#ml-soft)"/>
        <path d="M-73 27A78 78 0 0 0-31 72 M26-74A78 78 0 0 1 71-33" stroke="#ef171c"/>
        <path d="M-66 34A74 74 0 0 0-40 62" stroke="#ff4036" stroke-width="1.3"/>
        <g fill="#ffdfe2">
          <path d="M15-64Q22-63 30-59L27-54L13-58Z M32-58Q42-53 48-45L44-41Q38-48 29-53Z" opacity=".75"/>
          <path d="M13-56L26-52L20-37L9-40Z M28-51Q37-46 42-39L31-29Q26-34 22-36Z" opacity=".61"/>
          <path d="M50-33L56-37L60-30L54-26Z M57-23L63-26L65-19L59-16Z" opacity=".14"/>
          <path d="M-59-38L-52-33L-58-21L-66-24Z M-50-31L-42-25L-46-16L-56-20Z M-58-40L-49-50L-44-43L-51-35Z" opacity=".12"/>
        </g>
        <circle r="38" stroke="#d60004" stroke-width="18" stroke-dasharray=".7 1.6" opacity=".48"/>
        <g stroke="#f01113" stroke-width=".68" opacity=".67">${rings(12, 2.6, 11)}</g>
        <circle r="25" stroke="#ff1114" stroke-width="16" stroke-dasharray=".75 1.5" opacity=".73"/>
        <circle r="22" stroke="#ff2929" stroke-opacity=".84"/>
        <circle r="44" fill="url(#ml-core)"/>
        <g class="moss-flare">
          <ellipse rx="299" ry="9" fill="url(#ml-flare)" filter="url(#ml-soft)" opacity=".24"/>
          <rect x="-289" y="-.8" width="578" height="1.6" fill="url(#ml-flare)"/>
          <path d="M-161 0h30M-27 0h54M136 0h25" stroke="#ffb3a1" stroke-width="1.2"/>
          <circle r="31" fill="url(#ml-core)"/>
        </g>
        <circle r="7" fill="#fff" stroke="#ffdddc"/>

        <g class="moss-anno">
          <path d="M-243-75h79l24 24 M140-64l27-27h21 M139 61l28 27h21" stroke="#bbbabc"/>
          <text x="-243" y="-98">MOSS 550W</text><text x="-243" y="-83">CAMERA UNIT</text>
          <text x="196" y="-104">F/1.4</text><text x="196" y="-89">50mm</text><text x="196" y="-74">IR+VIS</text>
          <text x="196" y="89">SER. NO.</text><text x="196" y="104">MOSS-550W-01</text>
        </g>
        <!-- Outlined lettering avoids font-dependent stretching and spacing. -->
        <g fill="#f8f8f8" transform="translate(-120 155)">
          <path d="M0 22V0H5L19 15 33 0H38V22H33V7L20 21H18L5 7V22Z"/>
          <rect x="78" y="2.5" width="26" height="17" rx="3" stroke="#f8f8f8" stroke-width="5" fill="none"/>
          <path id="ml-s" d="M173 0H150Q144 0 144 6V7Q144 13 150 13H167Q169 13 169 15V16Q169 18 167 18H145V22H168Q174 22 174 16V15Q174 9 168 9H151Q149 9 149 7V6Q149 4 151 4H173Z"/>
          <use href="#ml-s" x="67"/>
        </g>
        <path d="M-19 198H19" stroke="#fa0815" stroke-width="2.4"/>
      </svg>
    </div>`;
  }

  /* Stage instrumentation is entirely decorative. */
  function buildStageHud() {
    var el = DOC.createElement('div');
    el.className = 'moss-stage-hud';
    el.setAttribute('data-moss-skin', 'stage');
    el.setAttribute('aria-hidden', 'true');
    var bracket = function (cls, d) {
      return '<svg class="moss-corner ' + cls + '" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="' + d + '" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/></svg>';
    };
    var plus = function (cls) {
      return '<svg class="moss-plus ' + cls + '" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M6 0V12M0 6H12" stroke="currentColor" stroke-width="1.2"/></svg>';
    };
    el.innerHTML = '' +
      bracket('moss-corner-tl', 'M1 23V10L10 1H23') +
      bracket('moss-corner-bl', 'M1 1V14L10 23H23') +
      bracket('moss-corner-br', 'M23 1V14L14 23H1') +
      '<span class="moss-online"><i class="moss-online-dot"></i>SYSTEM ONLINE</span>' +
      plus('moss-plus-ml') + plus('moss-plus-mr') +
      plus('moss-plus-bl') + plus('moss-plus-br');
    return el;
  }

  function mountStageHud(home) {
    if (!stageHudEl || !stageHudEl.isConnected) {
      stageHudEl = qs('.moss-stage-hud');
      if (!stageHudEl) {
        stageHudEl = buildStageHud();
        DOC.body.appendChild(stageHudEl);
      }
    }
    if (lastHome !== home) {
      lastHome = home;
      if (stageHudEl.getAttribute('data-moss-home') !== home) stageHudEl.setAttribute('data-moss-home', home);
      if (statusEl && statusEl.getAttribute('data-moss-home') !== home) statusEl.setAttribute('data-moss-home', home);
    }
  }

  function buildStatusbar() {
    var el = DOC.createElement('div');
    el.className = 'moss-statusbar';
    el.setAttribute('data-moss-skin', 'status');
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '' +
      '<div class="moss-status-inner">' +
        '<span class="moss-status-item moss-term">TERMINAL ID <b>550W</b></span>' +
        '<span class="moss-sep"></span>' +
        '<span class="moss-status-item moss-sys">SYSTEM NOMINAL</span>' +
        '<span class="moss-sep moss-metrics-sep"></span>' +
        '<span class="moss-status-item moss-metrics">' +
          '<span>CPU <b data-moss-cpu>--%</b></span>' +
          '<span class="moss-sep"></span>' +
          '<span>GPU <b data-moss-gpu>--%</b></span>' +
          '<span class="moss-sep"></span>' +
          '<span>MEM <b data-moss-mem>--%</b></span>' +
          '<span class="moss-sep"></span>' +
          '<span>NET <b data-moss-net>--Mb/s</b></span>' +
        '</span>' +
        '<span class="moss-sep moss-metrics-sep"></span>' +
        '<svg class="moss-wave" viewBox="0 0 120 24" preserveAspectRatio="none" aria-hidden="true"><path d=""/></svg>' +
        '<span class="moss-sep moss-metrics-sep"></span>' +
        '<span class="moss-status-item moss-clock"><span data-moss-clock>----</span></span>' +
      '</div>';
    return el;
  }

  function tickClock() {
    if (!clockEl) return;
    var d = new Date();
    var text = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    if (text !== lastClockText) {
      lastClockText = text;
      clockEl.textContent = text;
    }
  }

  function fmtPct(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '--%';
    var n = Math.max(0, Math.min(100, Math.round(v)));
    return (n < 10 ? '00' : n < 100 ? '0' : '') + n + '%';
  }

  function fmtNet(v) {
    if (typeof v !== 'number' || !isFinite(v) || v < 0) return '--Mb/s';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'Gb/s';
    if (v >= 10) {
      var n = Math.round(v);
      return (n < 100 ? '0' : '') + n + 'Mb/s';
    }
    return v.toFixed(1) + 'Mb/s';
  }

  function applyTelemetry(data) {
    if (!data || typeof data !== 'object') return;
    var cpu = fmtPct(data.cpu);
    var gpu = fmtPct(data.gpu);
    var mem = fmtPct(data.mem);
    var net = fmtNet(data.netMbps);
    if (cpuEl && cpu !== lastCpuText) { lastCpuText = cpu; cpuEl.textContent = cpu; }
    if (gpuEl && gpu !== lastGpuText) { lastGpuText = gpu; gpuEl.textContent = gpu; }
    if (memEl && mem !== lastMemText) { lastMemText = mem; memEl.textContent = mem; }
    if (netEl && net !== lastNetText) { lastNetText = net; netEl.textContent = net; }
    if (typeof data.cpu === 'number' && isFinite(data.cpu)) {
      waveLoad = 0.72 + Math.max(0, Math.min(1, data.cpu / 100)) * 0.6;
    }
  }

  function pollTelemetry() {
    if (disposed || !telemetryActive || telemetryBusy || DOC.hidden || typeof fetch !== 'function') return;
    telemetryBusy = true;
    var ac = typeof AbortController === 'function' ? new AbortController() : null;
    telemetryAbort = ac;
    fetch('api/moss.telemetry', {
      cache: 'no-store',
      signal: ac ? ac.signal : undefined
    }).then(function (res) {
      if (!res || !res.ok) return null;
      return res.json();
    }).then(function (data) {
      if (!disposed && telemetryActive && telemetryAbort === ac && data) applyTelemetry(data);
    }).catch(function () {}).finally(function () {
      if (telemetryAbort !== ac) return;
      telemetryAbort = null;
      telemetryBusy = false;
    });
  }

  function setTelemetryActive(active) {
    telemetryActive = !!active;
    if (telemetryActive && !DOC.hidden) {
      if (!telemetryTimer) {
        pollTelemetry();
        telemetryTimer = setInterval(pollTelemetry, 2000);
      }
    } else {
      if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
      if (telemetryAbort) { try { telemetryAbort.abort(); } catch (_) {} telemetryAbort = null; }
      telemetryBusy = false;
    }
  }

  function syncStatus() {
    var home = !disposed && !DOC.hidden && lastHome === '1';
    var shown = function (el) { return home && el && (!statusObserver || visibleItems.has(el)); };
    setWaveActive(shown(waveEl?.ownerSVGElement));
    setTelemetryActive(shown(cpuEl));
    if (shown(clockEl) && !clockTimer) {
      tickClock();
      clockTimer = setInterval(tickClock, 1000);
    } else if (!shown(clockEl) && clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }
  }

  function observeStatus() {
    if (typeof IntersectionObserver !== 'function') return;
    statusObserver = new IntersectionObserver(function (entries) {
      if (disposed) return;
      for (var entry of entries) {
        if (entry.isIntersecting && entry.intersectionRect.width > 0 && entry.intersectionRect.height > 0) {
          visibleItems.add(entry.target);
        } else {
          visibleItems.delete(entry.target);
        }
      }
      syncStatus();
    });
    for (var el of [waveEl?.ownerSVGElement, cpuEl, clockEl]) {
      if (el) statusObserver.observe(el);
    }
  }

  function startBackgroundTimers() {
    if (disposed || DOC.hidden) return;
    if (!pollTimer) {
      pollTimer = setInterval(function () {
        if (!DOC.hidden) { try { reconcile(); } catch (_) {} }
      }, 900);
    }
  }

  function stopBackgroundTimers() {
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (DOC.hidden) {
      stopBackgroundTimers();
      syncStatus();
    } else {
      startBackgroundTimers();
      try { reconcile(); } catch (_) {}
    }
  }

  function drawWave() {
    if (!waveEl) return;
    var p04 = wavePhase * 0.4;
    var p15 = wavePhase * 1.5;
    var cosB = Math.cos(p04), sinB = Math.sin(p04);
    var cosW = Math.cos(p15), sinW = Math.sin(p15);
    var c39 = 39 + Math.sin(wavePhase * 0.3) * 1.4;
    var a39 = 11.7 + Math.sin(wavePhase * 1.2) * 0.7;
    var a24 = 4.1 + cosW * 0.55;
    var a72 = 6.1 + Math.sin(wavePhase * 1.1 + 1) * 0.6;
    var load = waveLoad;
    var inv36 = 1 / 3.6;
    var inv32 = 1 / 3.2;
    var inv37 = 1 / 3.7;
    for (var i = 0; i < WAVE_COUNT; i++) {
      var x = i * 1.5;
      var base = 18 + (WAVE_BASE_SIN[i] * cosB + WAVE_BASE_COS[i] * sinB) * 0.32;
      var d39 = (x - c39) * inv36;
      var d24 = (x - 24) * inv32;
      var d72 = (x - 72) * inv37;
      var spike = (Math.exp(-(d39 * d39)) * a39
                 + Math.exp(-(d24 * d24)) * a24
                 + Math.exp(-(d72 * d72)) * a72
                 + WAVE_STATIC_SPIKE[i]) * load;
      var wobble = (WAVE_WOB_SIN[i] * cosW + WAVE_WOB_COS[i] * sinW) * 0.22;
      var y = base - spike + wobble;
      if (y < 1.8) y = 1.8;
      else if (y > 21.5) y = 21.5;
      WAVE_PTS[i] = WAVE_X[i] + y.toFixed(2);
    }
    waveEl.setAttribute('d', WAVE_PTS.join(' '));
  }

  function setState(state) {
    if (!sysEl) return;
    var key = String(state || 'idle').toLowerCase();
    sysEl.textContent = STATE_LABELS[key] || STATE_LABELS.idle;
  }

  function findConversationShell() {
    const root = qs('.sGmPkG_root:is([data-phase="active"],[data-phase="settling"])');
    const body = root && qs('.sGmPkG_body:not(.sGmPkG_embeddedBody)', root);
    if (!body) return null;
    // DSH reuses this same shell for trajectory, context, fleet, memory, stats
    // and other full-width views. Keep the camera-eye split on Chat only, and
    // tag the other views so the MOSS header, tab rail and composer stay matched.
    const tabs = qs('.sGmPkG_viewTabs', root);
    if (tabs) {
      return { root, mode: qs('.sGmPkG_tabActive:first-child', tabs) ? 'chat' : 'view' };
    }
    if (qs('.sGmPkG_viewArea', body) &&
        !qs('.rUrhLW_frame, [data-slot="conversation.chat.flow"]', body)) {
      return { root, mode: 'view' };
    }
    return { root, mode: 'chat' };
  }

  function detachChat() {
    if (!chat) return;
    const { root, stage, observer, optics, raf } = chat;
    chat = null;
    if (observer) observer.disconnect();
    if (raf) cancelAnimationFrame(raf);
    try { optics?.dispose(); } catch (_) {}
    if (stage) stage.remove();
    root.removeAttribute('data-moss-chat');
    root.removeAttribute('data-moss-view');
    root.removeAttribute('data-moss-chat-motion');
    root.style.removeProperty('--moss-split');
  }

  function setChat(target) {
    if (!target) {
      detachChat();
      return;
    }
    const { root, mode } = target;
    if (mode === 'view') {
      if (chat && chat.mode === 'view' && chat.root === root) return;
      detachChat();
      root.setAttribute('data-moss-view', '1');
      root.style.setProperty('--moss-split', '0px');
      chat = { root, mode: 'view' };
      return;
    }
    if (chat && chat.mode === 'chat' && chat.root === root && chat.stage && chat.stage.isConnected) {
      if (chat.enabled !== G.__MOSS_AMBIENCE__?.isEnabled?.()) chat.resize();
      return;
    }
    detachChat();

    const stage = DOC.createElement('div');
    stage.className = 'moss-chat-stage';
    stage.setAttribute('data-moss-skin', 'chat');
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = '<div class="moss-chat-camera"></div><div class="moss-chat-panel"></div>';

    function resize() {
      if (chat?.stage !== stage) return;
      // The artboard splits at 815 / 1920. Crop equally on either side of
      // the optical axis and leave at least 640 CSS pixels for the terminal.
      const width = stage.clientWidth;
      const height = stage.clientHeight;
      const fit = Math.min(width * 815 / 1920, height * 815 / 1080, width - 640);
      const split = height >= 400 && fit >= Math.max(240, height * .29) ? Math.round(fit) : 0;
      if (chat.split !== split) {
        chat.split = split;
        root.style.setProperty('--moss-split', split + 'px');
        stage.style.setProperty('--moss-split', split + 'px');
        root.setAttribute('data-moss-chat', split ? 'split' : 'compact');
      }
      chat.enabled = G.__MOSS_AMBIENCE__?.isEnabled?.();
      chat.optics?.refresh?.();
    }

    // --moss-split changes the root's padding, which resizes the stage again.
    // Apply it on the next frame so the observer never loops.
    const observer = new ResizeObserver(safe(function () {
      if (chat?.stage !== stage || chat.raf) return;
      chat.raf = requestAnimationFrame(function () {
        if (chat?.stage !== stage) return;
        chat.raf = 0;
        resize();
      });
    }));
    chat = { root, mode: 'chat', stage, observer, resize };
    root.prepend(stage);
    resize();
    observer.observe(stage);
    chat.optics = G.__MOSS_CHAT_OPTICS__?.create(stage);
  }

  function syncWaveTimer() {
    var run = waveActive && !DOC.hidden && !reducedMotion && !disposed;
    var sched = G.__MOSS_SCHEDULER__;
    if (sched && typeof sched.setActive === 'function') {
      if (waveTimer) { clearInterval(waveTimer); waveTimer = null; }
      sched.setActive('hud-wave', run);
      return;
    }
    if (run && !waveTimer) {
      waveTimer = setInterval(function () { wavePhase += 0.24; drawWave(); }, 130);
    } else if (!run && waveTimer) {
      clearInterval(waveTimer);
      waveTimer = null;
    }
  }

  function setWaveActive(active) {
    var next = !!active;
    if (next === waveActive) {
      syncWaveTimer();
      return;
    }
    waveActive = next;
    if (waveActive) drawWave();
    syncWaveTimer();
  }

  /* ---------------------------------------------------------------------
     Hero mount / SPA reconciliation
     --------------------------------------------------------------------- */
  /* DSH stores its active palette on <body>.  Ask the stock design system
     for its dark tokens, then let the MOSS alias overrides refine them.
     Remember the stock state so disabling the plugin restores the original
     palette rather than leaving the host body forced dark. */
  function ensureDarkTheme() {
    if (!DOC.body) return;
    if (!originalDarkThemeRead) {
      originalDarkThemeRead = true;
      originalDarkTheme = DOC.body.hasAttribute('data-ds-dark-theme');
    }
    if (!DOC.body.hasAttribute('data-ds-dark-theme')) {
      DOC.body.setAttribute('data-ds-dark-theme', '');
    }
  }

  function reconcile() {
    if (disposed) return;
    ensureDarkTheme();
    var stack = qs('.sGmPkG_root[data-phase="hero"] .sGmPkG_body:not(.sGmPkG_embeddedBody) .sGmPkG_composerHero');
    var frame = qs('.cZt04W_frame');
    if (frameEl !== frame) {
      frameEl?.removeAttribute('data-moss-home');
      frameEl = frame;
    }
    var home = stack ? '1' : '0';
    if (frame) {
      if (frame.getAttribute('data-moss-home') !== home) frame.setAttribute('data-moss-home', home);
      mountStageHud(home);
    } else if (statusEl && lastHome !== home) {
      lastHome = home;
      statusEl.setAttribute('data-moss-home', home);
    }
    syncStatus();
    if (!stack) {
      G.__MOSS_AMBIENCE__?.setHome?.(null);
      if (heroArtEl && heroArtEl.parentNode) heroArtEl.parentNode.removeChild(heroArtEl);
      else {
        var stale = qs('.moss-hero-art');
        if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
      }
      heroArtEl = null;
      lastHeadlineEl = null;
      lastHeadlineText = '';
      setChat(findConversationShell());
      return;
    }
    detachChat();
    var art = (heroArtEl && heroArtEl.parentNode === stack) ? heroArtEl : stack.querySelector(':scope > .moss-hero-art');
    if (!art) {
      var holder = DOC.createElement('div');
      holder.innerHTML = buildLensMarkup();
      art = holder.firstElementChild;
      if (art) stack.insertBefore(art, stack.firstChild);
    }
    heroArtEl = art;
    G.__MOSS_AMBIENCE__?.setHome?.(stack.closest('.sGmPkG_root'), qs('.moss-lens-svg', art));
    // Match the mock-up copy while keeping the stock animated whale + preview badge.
    var headline = qs('.rLvTMG_headline', stack);
    if (headline) {
      var ht = headline.textContent;
      if (headline !== lastHeadlineEl || ht !== lastHeadlineText) {
        if (ht && ht.indexOf('探索未至之境') >= 0) {
          var spans = headline.querySelectorAll('span');
          for (var i = 0; i < spans.length; i++) {
            var el = spans[i];
            if (el.children.length === 0 && el.textContent === '探索未至之境') {
              el.textContent = '探索未知之境';
              el.setAttribute('data-moss-rewritten', '');
            }
          }
        }
        lastHeadlineEl = headline;
        lastHeadlineText = headline.textContent;
      }
    }
    /* Keep the stock preview badge copy verbatim. */
  }

  function isOwnNode(node) {
    if (!node) return false;
    var el = node.nodeType === 1 ? node : node.parentNode;
    if (!el || el.nodeType !== 1) return false;
    if (statusEl && (el === statusEl || statusEl.contains(el))) return true;
    if (stageHudEl && (el === stageHudEl || stageHudEl.contains(el))) return true;
    if (heroArtEl && (el === heroArtEl || heroArtEl.contains(el))) return true;
    if (chat && chat.stage && (el === chat.stage || chat.stage.contains(el))) return true;
    return false;
  }

  function isStreamingSubtree(node) {
    if (!chat || !chat.root || !chat.root.isConnected) return false;
    var el = node && (node.nodeType === 1 ? node : node.parentNode);
    if (!el || el.nodeType !== 1 || typeof el.closest !== 'function') return false;
    return !!(el.closest('.rUrhLW_frame, [data-slot="conversation.chat.flow"]'));
  }

  function isRelevantMutationList(mutations) {
    if (!mutations || !mutations.length) return false;
    for (var i = 0; i < mutations.length; i++) {
      var m = mutations[i];
      if (!m) continue;
      if (isOwnNode(m.target)) continue;
      if (m.type === 'attributes') return true;
      if (m.type === 'childList') {
        if (isStreamingSubtree(m.target)) {
          // Ignore pure message/token streaming mutations while already attached to chat shell.
          var added = m.addedNodes;
          var removed = m.removedNodes;
          var shellTouched = false;
          for (var a = 0; added && a < added.length; a++) {
            var an = added[a];
            if (an.nodeType === 1 && an.matches && an.matches('.sGmPkG_root, .sGmPkG_composerHero, .sGmPkG_viewTabs, .cZt04W_frame, [data-phase]')) {
              shellTouched = true; break;
            }
          }
          if (!shellTouched) {
            for (var r = 0; removed && r < removed.length; r++) {
              var rn = removed[r];
              if (rn.nodeType === 1 && rn.matches && rn.matches('.sGmPkG_root, .sGmPkG_composerHero, .sGmPkG_viewTabs, .cZt04W_frame, [data-phase]')) {
                shellTouched = true; break;
              }
            }
          }
          if (!shellTouched) continue;
        }
        return true;
      }
    }
    return false;
  }

  function scheduleScan(mutations) {
    if (disposed || DOC.hidden || scanTimer) return;
    if (mutations && !isRelevantMutationList(mutations)) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      if (!DOC.hidden) { try { reconcile(); } catch (_) {} }
    }, 70);
  }

  function onKeyDown(e) {
    if (disposed || !e || e.key !== 'F11' || e.repeat || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    try {
      if (DOC.fullscreenElement) {
        e.preventDefault();
        var exit = DOC.exitFullscreen && DOC.exitFullscreen();
        if (exit && typeof exit.catch === 'function') exit.catch(function () {});
      } else if (DOC.fullscreenEnabled && DOC.documentElement && DOC.documentElement.requestFullscreen) {
        e.preventDefault();
        var enter = DOC.documentElement.requestFullscreen();
        if (enter && typeof enter.catch === 'function') enter.catch(function () {});
      }
    } catch (_) {}
  }

  function mountApp() {
    if (disposed) return;
    if (DOC.body) {
      statusEl = DOC.querySelector('.moss-statusbar');
      if (!statusEl) {
        statusEl = buildStatusbar();
        DOC.body.appendChild(statusEl);
      }
      sysEl = statusEl.querySelector('.moss-sys');
      cpuEl = statusEl.querySelector('[data-moss-cpu]');
      gpuEl = statusEl.querySelector('[data-moss-gpu]');
      memEl = statusEl.querySelector('[data-moss-mem]');
      netEl = statusEl.querySelector('[data-moss-net]');
      clockEl = statusEl.querySelector('[data-moss-clock]');
      waveEl = statusEl.querySelector('.moss-wave path');
      try { reducedMotion = !!(WIN.matchMedia && WIN.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { reducedMotion = false; }
      if (G.__MOSS_SCHEDULER__ && typeof G.__MOSS_SCHEDULER__.add === 'function') {
        G.__MOSS_SCHEDULER__.add('hud-wave', {
          intervalMs: 130,
          active: false,
          fn: function () { wavePhase += 0.24; drawWave(); }
        });
      }
      observeStatus();
      reconcile();
      startBackgroundTimers();
      try {
        observer = new MutationObserver(scheduleScan);
        observer.observe(DOC.body, { childList: true, subtree: true, attributeFilter: ['data-phase', 'aria-selected'] });
      } catch (_) { observer = null; }
      DOC.addEventListener('visibilitychange', onVisibilityChange);
      WIN.addEventListener('keydown', onKeyDown, true);
    }
  }

  function create() {
    if (created || disposed) return;
    if (!DOC.body) {
      setTimeout(function () { if (!created && !disposed) create(); }, 100);
      return;
    }
    created = true;
    ensureDarkTheme();
    try { mountApp(); } catch (e) { console.warn('[moss-ui] mount failed', e); }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    G.__MOSS_AMBIENCE__?.setHome?.(null);
    if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
    statusObserver?.disconnect();
    statusObserver = null;
    visibleItems.clear();
    frameEl?.removeAttribute('data-moss-home');
    frameEl = null;
    try { DOC.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) {}
    try { WIN.removeEventListener('keydown', onKeyDown, true); } catch (_) {}
    setTelemetryActive(false);
    stopBackgroundTimers();
    waveActive = false;
    if (G.__MOSS_SCHEDULER__ && typeof G.__MOSS_SCHEDULER__.remove === 'function') {
      G.__MOSS_SCHEDULER__.remove('hud-wave');
    }
    if (waveTimer) { clearInterval(waveTimer); waveTimer = null; }
    if (statusEl && statusEl.parentNode) statusEl.parentNode.removeChild(statusEl);
    statusEl = clockEl = waveEl = sysEl = cpuEl = gpuEl = memEl = netEl = null;
    detachChat();
    if (heroArtEl && heroArtEl.parentNode) heroArtEl.parentNode.removeChild(heroArtEl);
    else {
      var art = qs('.moss-hero-art');
      if (art && art.parentNode) art.parentNode.removeChild(art);
    }
    heroArtEl = null;
    if (stageHudEl && stageHudEl.parentNode) stageHudEl.parentNode.removeChild(stageHudEl);
    else {
      var stage = qs('.moss-stage-hud');
      if (stage && stage.parentNode) stage.parentNode.removeChild(stage);
    }
    stageHudEl = null;
    lastHome = null;
    lastHeadlineEl = null;
    lastHeadlineText = '';
    lastClockText = lastCpuText = lastGpuText = lastMemText = lastNetText = '';
    for (var node of DOC.querySelectorAll('[data-moss-rewritten]')) {
      if (node.textContent === '探索未知之境') node.textContent = '探索未至之境';
      node.removeAttribute('data-moss-rewritten');
    }
    try {
      if (originalDarkThemeRead && DOC.body) {
        if (originalDarkTheme) DOC.body.setAttribute('data-ds-dark-theme', '');
        else DOC.body.removeAttribute('data-ds-dark-theme');
      }
    } catch (_) {}
  }

  // A desktop first-frame bundle may already own the lens and its timers.
  // Hand off once so the injected version can update the artwork in place.
  try { G.__MOSS_HUD__?.dispose?.(); } catch (_) {}
  G.__MOSS_HUD__ = {
    create: safe(create),
    setState: safe(setState),
    dispose: safe(dispose)
  };
})();
