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
  var clockEl = null;
  var waveEl = null;
  var sysEl = null;
  var observer = null;
  var pollTimer = null;
  var scanTimer = null;
  var clockTimer = null;
  var waveTimer = null;
  var wavePhase = 0;
  var reducedMotion = false;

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
    var ticks = '';
    var i, a, x1, y1, x2, y2, major;
    for (i = 0; i < 96; i++) {
      a = (i * 3.75 - 90) * Math.PI / 180;
      major = i % 8 === 0;
      x1 = (260 + Math.cos(a) * 170).toFixed(2);
      y1 = (154 + Math.sin(a) * 170).toFixed(2);
      x2 = (260 + Math.cos(a) * (major ? 160.5 : 165.5)).toFixed(2);
      y2 = (154 + Math.sin(a) * (major ? 160.5 : 165.5)).toFixed(2);
      ticks += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + (major ? 'rgba(225,229,235,.55)' : 'rgba(210,216,225,.26)') + '" stroke-width="' + (major ? '1.05' : '0.65') + '"/>';
    }
    var grooves = '';
    for (i = 0; i < 24; i++) {
      a = (i * 15 - 90) * Math.PI / 180;
      x1 = (260 + Math.cos(a) * 128).toFixed(2);
      y1 = (154 + Math.sin(a) * 128).toFixed(2);
      x2 = (260 + Math.cos(a) * 121).toFixed(2);
      y2 = (154 + Math.sin(a) * 121).toFixed(2);
      grooves += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="rgba(8,9,11,.9)" stroke-width="2.4"/><line x1="' + (Number(x1) + 0.8) + '" y1="' + y1 + '" x2="' + (Number(x2) + 0.8) + '" y2="' + y2 + '" stroke="rgba(255,255,255,.13)" stroke-width=".6"/>';
    }
    var blades = '';
    var fills = ['#2a0909', '#160505', '#360c0a', '#100404', '#260808', '#180505'];
    for (i = 0; i < 12; i++) {
      blades += '<path d="M0 -45 L0 -118 A118 118 0 0 1 67.1 -97.1 L24 -36 Z" transform="translate(260 154) rotate(' + (i * 30) + ')" fill="' + fills[i % fills.length] + '" stroke="rgba(255,128,112,.07)" stroke-width=".75"/>';
    }
    /* diffraction grid inside the front element */
    var lensGrid = '';
    for (i = 1; i <= 12; i++) {
      lensGrid += '<circle cx="260" cy="154" r="' + (i * 9.1).toFixed(1) + '" stroke="rgba(255,72,48,' + (i % 3 === 0 ? '.16' : '.09') + ')" stroke-width=".6"/>';
    }
    for (i = 0; i < 48; i++) {
      a = (i * 7.5 - 90) * Math.PI / 180;
      x1 = (260 + Math.cos(a) * 20).toFixed(2);
      y1 = (154 + Math.sin(a) * 20).toFixed(2);
      x2 = (260 + Math.cos(a) * 112).toFixed(2);
      y2 = (154 + Math.sin(a) * 112).toFixed(2);
      lensGrid += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="rgba(255,66,44,.05)" stroke-width=".55"/>';
    }
    /* machined housing plates, eight sectors with a gap between each */
    var plates = '';
    for (i = 0; i < 8; i++) {
      var c = i * 45 - 90, lo = (c - 15) * Math.PI / 180, hi = (c + 15) * Math.PI / 180;
      var pt = function (r, ang) { return (260 + Math.cos(ang) * r).toFixed(2) + ' ' + (154 + Math.sin(ang) * r).toFixed(2); };
      plates += '<path d="M' + pt(139, lo) + ' A139 139 0 0 1 ' + pt(139, hi) + ' L' + pt(126, hi) + ' A126 126 0 0 0 ' + pt(126, lo) + ' Z" fill="url(#ml-plate)" stroke="rgba(220,228,238,.24)" stroke-width=".8"/>';
      a = c * Math.PI / 180;
      plates += '<circle cx="' + (260 + Math.cos(a) * 132.5).toFixed(2) + '" cy="' + (154 + Math.sin(a) * 132.5).toFixed(2) + '" r="1.7" fill="#0a0b0d" stroke="rgba(226,232,240,.4)" stroke-width=".55"/>';
    }

    return '' +
      '<div class="moss-hero-art" data-moss-skin="hero" aria-hidden="true">' +
        '<svg class="moss-lens-svg" viewBox="0 0 520 386" fill="none" xmlns="http://www.w3.org/2000/svg">' +
          '<defs>' +
             '<radialGradient id="ml-glow" cx="50%" cy="50%" r="50%">' +
               '<stop offset="0%" stop-color="#ff4b39" stop-opacity=".28"/>' +
               '<stop offset="38%" stop-color="#ff2d1e" stop-opacity=".10"/>' +
               '<stop offset="72%" stop-color="#b91f16" stop-opacity=".035"/>' +
               '<stop offset="100%" stop-color="#ff2d1e" stop-opacity="0"/>' +
             '</radialGradient>' +
             '<linearGradient id="ml-metal" x1="0" y1="0" x2="1" y2="1">' +
                '<stop offset="0" stop-color="#5b626c"/><stop offset=".10" stop-color="#2b3037"/><stop offset=".25" stop-color="#171a1f"/><stop offset=".42" stop-color="#0a0b0e"/><stop offset=".58" stop-color="#252a31"/><stop offset=".73" stop-color="#14171b"/><stop offset=".88" stop-color="#454c56"/><stop offset="1" stop-color="#0e1013"/>' +
              '</linearGradient>' +
              '<linearGradient id="ml-plate" x1="0" y1="0" x2="0" y2="1">' +
                '<stop offset="0" stop-color="#2c3138"/><stop offset=".45" stop-color="#14171b"/><stop offset="1" stop-color="#0a0c0e"/>' +
              '</linearGradient>' +
             '<linearGradient id="ml-metal2" x1="0" y1="1" x2="1" y2="0">' +
               '<stop offset="0" stop-color="#0b0c0f"/><stop offset=".2" stop-color="#434851"/><stop offset=".38" stop-color="#16181c"/><stop offset=".56" stop-color="#070809"/><stop offset=".78" stop-color="#2d3138"/><stop offset="1" stop-color="#090a0c"/>' +
             '</linearGradient>' +
            '<linearGradient id="ml-bevel" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0" stop-color="#c4cad3" stop-opacity=".85"/><stop offset=".22" stop-color="#68707a" stop-opacity=".25"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".04"/><stop offset=".78" stop-color="#7a838e" stop-opacity=".4"/><stop offset="1" stop-color="#e4e9f0" stop-opacity=".78"/>' +
            '</linearGradient>' +
             '<radialGradient id="ml-glass" cx="46%" cy="44%" r="62%">' +
                '<stop offset="0" stop-color="#ff3a22" stop-opacity=".10"/><stop offset=".26" stop-color="#c1160b" stop-opacity=".06"/><stop offset=".58" stop-color="#200405" stop-opacity=".74"/><stop offset=".86" stop-color="#090607" stop-opacity=".93"/><stop offset="1" stop-color="#0b0506" stop-opacity=".95"/>' +
             '</radialGradient>' +
             '<radialGradient id="ml-core" cx="50%" cy="50%" r="50%">' +
                '<stop offset="0" stop-color="#ffffff"/><stop offset=".05" stop-color="#ffd6cc"/><stop offset=".12" stop-color="#ff2a18"/><stop offset=".24" stop-color="#ff0a00"/><stop offset=".46" stop-color="#ff0500" stop-opacity=".42"/><stop offset=".76" stop-color="#ff0000" stop-opacity=".1"/><stop offset="1" stop-color="#ff0000" stop-opacity="0"/>' +
             '</radialGradient>' +
             '<linearGradient id="ml-flare" x1="0" y1="0" x2="1" y2="0">' +
                '<stop offset="0" stop-color="#ff1500" stop-opacity="0"/><stop offset=".10" stop-color="#ff1500" stop-opacity=".5"/><stop offset=".28" stop-color="#ff1500" stop-opacity=".75"/><stop offset=".47" stop-color="#ff0a00" stop-opacity="1"/><stop offset=".5" stop-color="#ff1806" stop-opacity="1"/><stop offset=".53" stop-color="#ff0a00" stop-opacity="1"/><stop offset=".72" stop-color="#ff1500" stop-opacity=".75"/><stop offset=".90" stop-color="#ff1500" stop-opacity=".5"/><stop offset="1" stop-color="#ff1500" stop-opacity="0"/>' +
             '</linearGradient>' +
            '<radialGradient id="ml-sheen" cx="33%" cy="23%" r="82%">' +
              '<stop offset="0" stop-color="#ffffff" stop-opacity=".22"/><stop offset=".28" stop-color="#dbe1ea" stop-opacity=".085"/><stop offset=".58" stop-color="#a8b2c0" stop-opacity=".025"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/>' +
            '</radialGradient>' +
            '<linearGradient id="ml-rimlight" x1="0" y1="0" x2="1" y2="1">' +
              '<stop offset="0" stop-color="#ffffff" stop-opacity=".88"/><stop offset=".22" stop-color="#b6c0cc" stop-opacity=".28"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".035"/><stop offset=".76" stop-color="#8e99a8" stop-opacity=".16"/><stop offset="1" stop-color="#eef3f8" stop-opacity=".7"/>' +
            '</linearGradient>' +
            '<filter id="ml-blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="5"/></filter>' +
            '<filter id="ml-blur2" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="1.5"/></filter>' +
             '<clipPath id="ml-glass-clip"><circle cx="260" cy="154" r="118"/></clipPath>' +
          '</defs>' +

          /* atmosphere */
          '<circle cx="260" cy="154" r="186" fill="url(#ml-glow)"/>' +
          '<g stroke="rgba(196,202,211,.52)" stroke-width="1" opacity=".9">' +
            '<path d="M260 -29h-9.5M260 -29v9.5M260 -29h9.5M260 -29v-9.5"/>' +
            '<path d="M260 315h-9.5M260 315v9.5M260 315h9.5M260 315v-9.5"/>' +
            '<path d="M88.5 154h-8M88.5 154v8M88.5 154h8M88.5 154v-8"/>' +
            '<path d="M431 154h-8M431 154v8M431 154h8M431 154v-8"/>' +
            '<path d="M131 -7h18M131 -7v18M409 -7h-18M409 -7v18M131 286h18M131 286v-18M409 286h-18M409 286v-18"/>' +
          '</g>' +

          /* outer calibration circle and red arcs */
          '<circle cx="260" cy="154" r="175" stroke="rgba(225,230,238,.23)" stroke-width=".85" stroke-dasharray="1 6.5" stroke-linecap="round"/>' +
          '<circle cx="260" cy="154" r="178" stroke="#ff4537" stroke-width="2.4" stroke-linecap="round" pathLength="100" stroke-dasharray="8.2 91.8" transform="rotate(-48 260 154)" filter="url(#ml-blur2)"/>' +
          '<circle cx="260" cy="154" r="178" stroke="#ff5546" stroke-width="1.9" stroke-linecap="round" pathLength="100" stroke-dasharray="8.2 91.8" transform="rotate(-48 260 154)"/>' +
          '<circle cx="260" cy="154" r="178" stroke="#ff4537" stroke-width="2.4" stroke-linecap="round" pathLength="100" stroke-dasharray="7.4 92.6" transform="rotate(138 260 154)" filter="url(#ml-blur2)"/>' +
          '<circle cx="260" cy="154" r="178" stroke="#ff5546" stroke-width="1.9" stroke-linecap="round" pathLength="100" stroke-dasharray="7.4 92.6" transform="rotate(138 260 154)"/>' +

          /* outer housing and machined bevels */
          '<g transform="translate(260 154) scale(.965) translate(-260 -154)">' +
          '<circle cx="260" cy="154" r="144" fill="url(#ml-metal)" stroke="rgba(150,158,170,.38)" stroke-width="1.2"/>' +
          '<circle cx="260" cy="154" r="143.2" fill="url(#ml-sheen)"/>' +
           '<path d="M124.7 104.8 A144 144 0 0 1 361.8 52.2" stroke="url(#ml-rimlight)" stroke-width="2.1" stroke-linecap="round" opacity=".95"/>' +
           '<path d="M361.8 255.8 A144 144 0 0 1 222.7 293.1" stroke="url(#ml-rimlight)" stroke-width="1.4" stroke-linecap="round" opacity=".55"/>' +
            '<path d="M170 60 A144 144 0 0 1 300 14" stroke="rgba(240,245,252,.7)" stroke-width="3.2" stroke-linecap="round" opacity=".8"/>' +
            '<path d="M393.5 100 A144 144 0 0 1 393.5 208" stroke="rgba(214,221,231,.5)" stroke-width="2.4" stroke-linecap="round" opacity=".65"/>' +
            '<circle cx="260" cy="154" r="141" fill="none" stroke="url(#ml-rimlight)" stroke-width="2.8" pathLength="100" stroke-dasharray="12 88" transform="rotate(-128 260 154)" opacity=".9"/>' +
            '<circle cx="260" cy="154" r="141" fill="none" stroke="url(#ml-rimlight)" stroke-width="2.2" pathLength="100" stroke-dasharray="7 93" transform="rotate(112 260 154)" opacity=".65"/>' +
           '<circle cx="260" cy="154" r="142.4" stroke="rgba(255,255,255,.08)" stroke-width=".6"/>' +
           '<circle cx="260" cy="154" r="140" stroke="url(#ml-bevel)" stroke-width="2.2" opacity=".55"/>' +
           '<circle cx="260" cy="154" r="135" fill="#0a0b0e" stroke="rgba(255,255,255,.09)" stroke-width=".9"/>' +
           '<circle cx="260" cy="154" r="131" fill="url(#ml-metal2)" stroke="rgba(190,198,210,.2)" stroke-width="1"/>' +
          '<g fill="#1a1d22" stroke="rgba(235,240,247,.30)" stroke-width=".55">' +
            '<circle cx="397" cy="154" r="2.2"/><circle cx="328.5" cy="272.6" r="2.2"/><circle cx="191.5" cy="272.6" r="2.2"/><circle cx="123" cy="154" r="2.2"/><circle cx="191.5" cy="35.4" r="2.2"/><circle cx="328.5" cy="35.4" r="2.2"/>' +
          '</g>' +
          '<g fill="rgba(4,5,6,.72)">' +
            '<circle cx="397" cy="154" r=".9"/><circle cx="328.5" cy="272.6" r=".9"/><circle cx="191.5" cy="272.6" r=".9"/><circle cx="123" cy="154" r=".9"/><circle cx="191.5" cy="35.4" r=".9"/><circle cx="328.5" cy="35.4" r=".9"/>' +
          '</g>' +
          '<g>' + ticks + '</g>' +
          '<g opacity=".9">' + grooves + '</g>' +
           '<g>' + plates + '</g>' +
           '<circle cx="260" cy="154" r="121" fill="#07080a" stroke="rgba(255,255,255,.14)" stroke-width=".9"/>' +
           '<circle cx="260" cy="154" r="116" fill="url(#ml-metal)" stroke="rgba(120,128,140,.28)" stroke-width="1"/>' +
           '<circle cx="260" cy="154" r="112" stroke="url(#ml-bevel)" stroke-width="2.5" opacity=".6"/>' +
           '<path d="M154.8 192.3 A112 112 0 0 1 316 57" stroke="url(#ml-rimlight)" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>' +
           '<path d="M171 79.4 A116 116 0 0 1 349 79.4" stroke="rgba(215,222,232,.5)" stroke-width="3" stroke-linecap="round" opacity=".45"/>' +
           '<circle cx="260" cy="154" r="105" fill="#08090b" stroke="rgba(255,255,255,.1)" stroke-width="1"/>' +
           '<circle cx="260" cy="154" r="99" fill="none" stroke="rgba(255,255,255,.09)" stroke-width=".7" stroke-dasharray="34 8 3 8" opacity=".9"/>' +
           '<circle cx="260" cy="154" r="93" fill="#0b0d10" stroke="rgba(150,158,170,.16)" stroke-width="1.1"/>' +

          /* iris blades behind the front element */
          '<g clip-path="url(#ml-glass-clip)">' + blades + '</g>' +
           '<circle cx="260" cy="154" r="118" fill="url(#ml-glass)"/>' +
           '<g>' + lensGrid + '</g>' +
           '<circle cx="260" cy="154" r="112" stroke="#ff2312" stroke-width="2.2" opacity=".72" stroke-dasharray="176 527" transform="rotate(45 260 154)"/>' +
           '<circle cx="260" cy="154" r="112" stroke="#ff3120" stroke-width="4" opacity=".3" filter="url(#ml-blur2)" stroke-dasharray="176 527" transform="rotate(45 260 154)"/>' +

          /* inner red ring and luminous core */
           '<circle cx="260" cy="154" r="70" stroke="rgba(255,48,30,.2)" stroke-width="1"/>' +
           '<circle cx="260" cy="154" r="48" stroke="rgba(255,82,66,.2)" stroke-width="1.2"/>' +
           '<circle cx="260" cy="154" r="39" stroke="#ff2a14" stroke-width="2" opacity=".35" filter="url(#ml-blur2)"/>' +
           '<circle cx="260" cy="154" r="38.5" stroke="#ff4a34" stroke-width="1.1" opacity=".4"/>' +
           '<circle cx="260" cy="154" r="46" fill="url(#ml-core)"/>' +
            '<circle cx="260" cy="154" r="19" fill="#ff0d00" opacity=".62" filter="url(#ml-blur)"/>' +
            '<circle cx="260" cy="154" r="9" fill="#ff1806" opacity=".9"/>' +
            '<circle cx="260" cy="154" r="9.5" fill="#ffffff" filter="url(#ml-blur2)"/>' +
           '<circle cx="260" cy="154" r="8" fill="#ffffff"/>' +

          /* glass reflections */
          '<g clip-path="url(#ml-glass-clip)">' +
            '<path d="M203 131 A65 65 0 0 1 237 99" stroke="rgba(255,214,204,.48)" stroke-width="2.4" stroke-linecap="round" filter="url(#ml-blur2)"/>' +
            '<path d="M198 150 A66 66 0 0 1 209 122" stroke="rgba(255,255,255,.32)" stroke-width="1.2" stroke-linecap="round"/>' +
            '<path d="M311 186 A66 66 0 0 1 286 210" stroke="rgba(255,102,86,.34)" stroke-width="2" stroke-linecap="round" filter="url(#ml-blur2)"/>' +
            '<ellipse cx="242" cy="128" rx="18" ry="6" transform="rotate(-36 242 128)" fill="rgba(255,255,255,.09)"/>' +
            '<g opacity=".76" transform="rotate(14 289 120)">' +
              '<rect x="282" y="103" width="11" height="17" rx="1.4" fill="rgba(255,226,220,.56)" filter="url(#ml-blur2)"/>' +
              '<rect x="297" y="108" width="7" height="12" rx="1.2" fill="rgba(255,168,152,.34)" filter="url(#ml-blur2)"/>' +
              '<rect x="306" y="112" width="4" height="8" rx="1" fill="rgba(255,136,118,.2)"/>' +
            '</g>' +
            '<path d="M210 173 A61 61 0 0 0 244 214" stroke="rgba(255,72,56,.22)" stroke-width="1.1" stroke-linecap="round"/>' +
          '</g>' +
           '<circle cx="260" cy="154" r="118" stroke="rgba(255,255,255,.24)" stroke-width="1.2"/>' +
          '</g>' +

           /* anamorphic horizontal flare */
            '<rect x="0" y="149" width="520" height="10" fill="url(#ml-flare)" opacity=".4" filter="url(#ml-blur)"/>' +
           '<rect x="0" y="151.5" width="520" height="5" fill="url(#ml-flare)" opacity=".6" filter="url(#ml-blur)"/>' +
           '<rect x="0" y="153.1" width="520" height="1.9" fill="url(#ml-flare)" opacity="1"/>' +
           '<rect x="252" y="153.5" width="16" height="1.1" fill="#fff5f1" opacity=".96"/>' +

          /* callout labels */
          '<g class="moss-anno">' +
            '<text x="-16" y="35">MOSS 550W</text>' +
            '<text x="-16" y="49">CAMERA UNIT</text>' +
            '<path d="M-16 75 H49 L136 108" stroke="rgba(180,187,198,.58)" stroke-width="1" fill="none"/>' +
            '<circle cx="136" cy="108" r="2" fill="#ff4a3b"/>' +
            '<text x="477" y="34">F/1.4</text>' +
            '<text x="477" y="48">50mm</text>' +
            '<text x="477" y="62">IR+VIS</text>' +
            '<path d="M477 75 H445 L397 112" stroke="rgba(180,187,198,.58)" stroke-width="1" fill="none"/>' +
            '<circle cx="397" cy="112" r="2" fill="#ff4a3b"/>' +
            '<text x="477" y="247">SER. NO.</text>' +
            '<text x="477" y="261">MOSS-550W-01</text>' +
            '<path d="M477 239 H447 L404 205" stroke="rgba(180,187,198,.58)" stroke-width="1" fill="none"/>' +
            '<circle cx="404" cy="205" r="2" fill="#ff4a3b"/>' +
          '</g>' +
        '</svg>' +
        '<div class="moss-wordmark">MOSS</div>' +
        '<div class="moss-word-rule"></div>' +
      '</div>';
  }

  /* ---------------------------------------------------------------------
     Floor telemetry strip
     --------------------------------------------------------------------- */
  /* ---------------------------------------------------------------------
     Stage instrumentation: corner brackets, registration marks and the
     SYSTEM ONLINE caption. Purely decorative and never intercepts input.
     --------------------------------------------------------------------- */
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
    var el = qs('.moss-stage-hud');
    if (!el) {
      el = buildStageHud();
      DOC.body.appendChild(el);
    }
    if (el.getAttribute('data-moss-home') !== home) el.setAttribute('data-moss-home', home);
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
          '<span>GPU <b data-moss-gpu>012%</b></span>' +
          '<span class="moss-sep"></span>' +
          '<span>MEM <b data-moss-mem>046%</b></span>' +
          '<span class="moss-sep"></span>' +
          '<span>NET <b data-moss-net>038Mb/s</b></span>' +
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
    clockEl.textContent = d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function drawWave() {
    if (!waveEl) return;
    var pts = [];
    var x, y, base, spike, wobble;
    for (x = 0; x <= 120; x += 1.5) {
      base = 18 + Math.sin(x * 0.13 + wavePhase * 0.4) * 0.32;
      spike = Math.exp(-Math.pow((x - 39 - Math.sin(wavePhase * 0.3) * 1.4) / 3.6, 2)) * (11.7 + Math.sin(wavePhase * 1.2) * 0.7)
            + Math.exp(-Math.pow((x - 48.5) / 4.4, 2)) * 6.8
            + Math.exp(-Math.pow((x - 24) / 3.2, 2)) * (4.1 + Math.cos(wavePhase * 1.5) * 0.55)
            + Math.exp(-Math.pow((x - 17) / 2.4, 2)) * 1.7
            + Math.exp(-Math.pow((x - 72) / 3.7, 2)) * (6.1 + Math.sin(wavePhase * 1.1 + 1) * 0.6)
            + Math.exp(-Math.pow((x - 82) / 3.2, 2)) * 2.5
            + Math.exp(-Math.pow((x - 96) / 4.2, 2)) * 2.1
            + Math.exp(-Math.pow((x - 108) / 4.5, 2)) * 1.1;
      wobble = Math.sin(x * 0.72 + wavePhase * 1.5) * 0.22;
      y = Math.max(1.8, Math.min(21.5, base - spike + wobble));
      pts.push((x === 0 ? 'M' : 'L') + x + ' ' + y.toFixed(2));
    }
    waveEl.setAttribute('d', pts.join(' '));
  }

  function setState(state) {
    if (!sysEl) return;
    var key = String(state || 'idle').toLowerCase();
    sysEl.textContent = STATE_LABELS[key] || STATE_LABELS.idle;
  }

  /* ---------------------------------------------------------------------
     Hero mount / SPA reconciliation
     --------------------------------------------------------------------- */
  function reconcile() {
    if (disposed) return;
    var stack = qs('.an3WzG_composerHero');
    var frame = qs('.mP3x-q_frame');
    if (frame) {
      var home = stack ? '1' : '0';
      if (frame.getAttribute('data-moss-home') !== home) frame.setAttribute('data-moss-home', home);
      mountStageHud(home);
    }
    if (!stack) {
      var stale = qs('.moss-hero-art');
      if (stale && stale.parentNode) stale.parentNode.removeChild(stale);
      return;
    }
    var art = stack.querySelector(':scope > .moss-hero-art');
    if (!art) {
      var holder = DOC.createElement('div');
      holder.innerHTML = buildLensMarkup();
      art = holder.firstElementChild;
      if (art) stack.insertBefore(art, stack.firstChild);
    }
    // Match the mock-up copy while keeping the stock animated whale + preview badge.
    var headline = qs('.WOwLGG_headline', stack);
    if (headline) {
      var spans = headline.querySelectorAll('span');
      for (var i = 0; i < spans.length; i++) {
        var el = spans[i];
        if (el.children.length === 0 && el.textContent === '探索未至之境') el.textContent = '探索未知之境';
      }
    }
    var badge = qs('.WOwLGG_previewBadge', stack);
    if (badge && badge.children.length === 0 && badge.textContent === '预览版') badge.textContent = '探览版';
  }

  function scheduleScan() {
    if (disposed || scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      try { reconcile(); } catch (_) {}
    }, 70);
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
      clockEl = statusEl.querySelector('[data-moss-clock]');
      waveEl = statusEl.querySelector('.moss-wave path');
      try { reducedMotion = !!(WIN.matchMedia && WIN.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { reducedMotion = false; }
      tickClock();
      drawWave();
      clockTimer = setInterval(tickClock, 1000);
      if (!reducedMotion) waveTimer = setInterval(function () { wavePhase += 0.24; drawWave(); }, 130);
      reconcile();
      try {
        observer = new MutationObserver(scheduleScan);
        observer.observe(DOC.body, { childList: true, subtree: true });
      } catch (_) { observer = null; }
      pollTimer = setInterval(function () { try { reconcile(); } catch (_) {} }, 900);
    }
  }

  function create() {
    if (created || disposed) return;
    if (!DOC.body) {
      setTimeout(function () { if (!created && !disposed) create(); }, 100);
      return;
    }
    created = true;
    try { mountApp(); } catch (e) { console.warn('[moss-ui] mount failed', e); }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (observer) { try { observer.disconnect(); } catch (_) {} observer = null; }
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    if (scanTimer) { clearTimeout(scanTimer); scanTimer = null; }
    if (clockTimer) { clearInterval(clockTimer); clockTimer = null; }
    if (waveTimer) { clearInterval(waveTimer); waveTimer = null; }
    if (statusEl && statusEl.parentNode) statusEl.parentNode.removeChild(statusEl);
    statusEl = clockEl = waveEl = sysEl = null;
    var art = qs('.moss-hero-art');
    if (art && art.parentNode) art.parentNode.removeChild(art);
  }

  G.__MOSS_HUD__ = {
    create: safe(create),
    setState: safe(setState),
    dispose: safe(dispose)
  };
})();
