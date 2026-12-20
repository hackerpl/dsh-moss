/* MOSS 550W boot visual engine — classic script, no module syntax.
   Globals consumed: __MOSS_THREE (three namespace), __MOSS_GSAP (gsap).
   Defines exactly globalThis.__MOSS_EYE__ = { create }. */
(() => {
  'use strict';

  const G = globalThis;
  const DOC = document;
  const WIN = window;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TAU = Math.PI * 2;

  let live = null; // single instance per page; create() is idempotent
  const noop = () => {};
  const finished = { report: noop, ready: noop, fail: noop, dispose: noop };

  // ---------- tiny DOM helpers ----------
  const el = (tag, attrs, parent) => {
    const n = DOC.createElement(tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const sv = (tag, attrs, parent) => {
    const n = DOC.createElementNS(SVG_NS, tag);
    if (attrs) for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const clamp01 = (v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
  const polar = (r, deg) => {
    const a = (deg * Math.PI) / 180;
    return [r * Math.cos(a), r * Math.sin(a)];
  };

  // ---------- GLSL ----------
  const VERT = [
    'void main() {',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  const FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;',
    'uniform float uEyeR, uTime, uWake, uIris, uBeam, uCore;',
    'uniform float uFail, uSpin, uScan;',
    'uniform float uBoost, uInvGlow2, uCoreScale, uBladeIn, uBeamLen, uSweepMask, uSweepPos;',
    '#define PI 3.14159265359',
    'float annulus(float r, float a, float b, float w) {',
    '  return smoothstep(a - w, a, r) * (1.0 - smoothstep(b, b + w, r));',
    '}',
    'void main() {',
    '  if (uWake <= 0.001) { gl_FragColor = vec4(0.0); return; }',
    '  vec2 p = (gl_FragCoord.xy - uRes * 0.5) / uEyeR;',
    '  float r = length(p);',
    '  float ang = atan(p.y, p.x);',
    '  float boost = uBoost;',
    '  vec3 col = vec3(0.0);',
    // convex glass + radial red iris (drawn first, blades cover it)
    '  float glassM = 1.0 - smoothstep(0.585, 0.60, r);',
    '  if (glassM > 0.001) {',
    '    vec3 g = vec3(0.012, 0.016, 0.022);',
    '    float conc = 0.5 + 0.5 * sin(r * 95.0 - uTime * 1.2);',
    '    float fine = 0.5 + 0.5 * sin(r * 260.0 + uTime * 0.4);',
    '    float streak = pow(0.5 + 0.5 * sin(ang * 24.0 + sin(r * 34.0) * 2.2), 3.0);',
    '    float radial = 1.0 - smoothstep(0.10, 0.58, r);',
    '    float irisAmt = uIris * radial * (0.30 + 0.34 * conc + 0.18 * fine + 0.30 * streak) * boost;',
    '    g += vec3(1.0, 0.10, 0.07) * irisAmt;',
    '    g += vec3(1.0, 0.16, 0.10) * exp(-r * r * uInvGlow2) * 0.55 * uIris * boost;',
    '    float hot = 1.0 - smoothstep(0.0, 1.0, r * uCoreScale);',
    '    vec3 coreCol = mix(vec3(0.55, 0.05, 0.03), vec3(1.0, 0.93, 0.88), clamp(uCore, 0.0, 1.0));',
    '    g += coreCol * hot * (0.85 + 0.45 * min(uCore, 1.3)) * uIris;',
    '    vec2 q = (p - vec2(-0.28, 0.36)) * vec2(1.0, 1.7);',
    '    g += vec3(0.55, 0.62, 0.70) * exp(-dot(q, q) * 9.0) * 0.10;',
    '    g += vec3(1.0, 0.20, 0.15) * smoothstep(0.42, 0.595, r) * 0.10 * uIris;',
    '    col += g * glassM;',
    '  }',
    // aperture blades (8 sectors, polygonal opening, slight per-blade shading)
    '  float ba = ang + uSpin;',
    '  float segW = PI * 0.25;',
    '  float seg = mod(ba, segW);',
    '  float idx = floor(ba / segW);',
    '  float inner = uBladeIn + 0.05 * (seg / segW);',
    '  float bladeM = annulus(r, inner, 0.80, 0.008);',
    '  if (bladeM > 0.001) {',
    '    float shade = 0.085 + 0.030 * mod(idx, 2.0) + 0.02 * (0.5 + 0.5 * cos(ang - 0.8));',
    '    float edge = 1.0 - smoothstep(0.0, 0.035, seg);',
    '    float edge2 = 1.0 - smoothstep(0.0, 0.02, abs(r - inner));',
    '    vec3 b = vec3(shade) * vec3(0.95, 0.97, 1.0);',
    '    b += vec3(0.35, 0.38, 0.42) * edge * 0.35;',
    '    b += vec3(1.0, 0.25, 0.18) * edge2 * 0.12 * uIris;',
    '    col = mix(col, b, bladeM);',
    '  }',
    // fixed ring with 8 evenly-spaced screws (O(1) nearest-sector lookup)
    '  float ringM = annulus(r, 0.80, 0.90, 0.006);',
    '  if (ringM > 0.001) {',
    '    float ca = 0.5 + 0.5 * cos(ang - 0.8);',
    '    float m = 0.10 + 0.05 * ca * ca;',
    '    vec3 rc = vec3(m) * vec3(0.9, 0.95, 1.0);',
    '    float si = floor((ang - 0.35 + segW * 0.5) / segW);',
    '    float sa = si * segW + 0.35;',
    '    vec2 sp = vec2(cos(sa), sin(sa)) * 0.85;',
    '    float d = length(p - sp);',
    '    if (d < 0.034) {',
    '      float head = 1.0 - smoothstep(0.024, 0.030, d);',
    '      float rim = (1.0 - smoothstep(0.028, 0.034, d)) - head;',
    '      vec2 dirv = vec2(cos(sa + 0.7), sin(sa + 0.7));',
    '      float slot = (1.0 - smoothstep(0.003, 0.006, abs(dot(p - sp, dirv)))) * head;',
    '      rc = mix(rc, vec3(0.16, 0.17, 0.19), head * 0.9);',
    '      rc += vec3(0.3) * rim * 0.5;',
    '      rc = mix(rc, vec3(0.03), slot * 0.9);',
    '    }',
    '    col = mix(col, rc, ringM);',
    '  }',
    // outer metal shell: brushed texture, scan highlight, one-time wake sweep
    '  float shellM = annulus(r, 0.90, 1.0, 0.005);',
    '  if (shellM > 0.001) {',
    '    float brush = 0.012 * sin(ang * 220.0);',
    '    float ca = 0.5 + 0.5 * cos(ang - 0.8);',
    '    float m = 0.17 + 0.11 * ca * ca + brush;',
    '    m *= 0.75 + 0.25 * smoothstep(0.90, 0.95, r);',
    '    vec3 sc = vec3(m) * vec3(0.92, 0.95, 1.0);',
    '    float scan = pow(0.5 + 0.5 * cos(ang - uScan), 24.0);',
    '    sc += vec3(1.0, 0.22, 0.15) * scan * 0.22;',
    '    if (uSweepMask > 0.0) {',
    '      float bd = (p.x + p.y) - uSweepPos;',
    '      float band = exp(-bd * bd * 3.0);',
    '      sc += vec3(0.9, 0.95, 1.0) * band * 0.30 * uSweepMask;',
    '    }',
    '    col = mix(col, sc, shellM);',
    '  }',
    // horizontal beam: ~2px white-hot core, ~12px red halo, expands on wake
    '  if (uBeam > 0.001 && uIris > 0.001) {',
    '    float byPx = abs(p.y) * uEyeR;',
    '    float cTerm = byPx * 1.1111111;',
    '    float hTerm = byPx * 0.2;',
    '    float coreL = exp(-cTerm * cTerm);',
    '    float halo = exp(-hTerm * hTerm);',
    '    float env = 1.0 - smoothstep(uBeamLen * 0.45, uBeamLen, abs(p.x));',
    '    float inside = 1.0 + 0.7 * (1.0 - smoothstep(0.0, 0.62, abs(p.x)));',
    '    vec3 beam = (vec3(1.0, 0.22, 0.15) * halo * 0.5 + vec3(1.0, 0.82, 0.76) * coreL * 0.85) * env * inside;',
    '    col += beam * uBeam * uIris * boost;',
    '  }',
    '  col *= uWake;',
    '  col = mix(col, col * vec3(0.45, 0.18, 0.16), clamp(uFail, 0.0, 1.0));',
    '  gl_FragColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  // ---------- create ----------
  function create(rootEl) {
    if (live) return live.api;

    const T3 = G.__MOSS_THREE || null;
    const GS = G.__MOSS_GSAP || null;
    /* This boot screen is a finite (~3s) intro, not persistent UI motion:
       animate it even when Windows "reduce motion" is on. Only this screen
       opts out; DSH's own theme and other apps still honor the OS setting.
       Set __MOSS_RESPECT_REDUCED_MOTION__ = true before boot to opt back in. */
    const reduced = G.__MOSS_RESPECT_REDUCED_MOTION__ === true &&
      !!(WIN.matchMedia && WIN.matchMedia('(prefers-reduced-motion: reduce)').matches);

    // ----- state -----
    const S = {
      wake: 0, iris: 0, blade: 0, beam: 0, core: 0, sweep: 0,
      breath: 1, pulse: 0, boost: 0, fail: 0, ringSpeed: 0, progress: 0,
      spinO: -40, spinI: 70, scan: 0, bladeSpin: 0
    };
    let disposed = false;
    let failedFlag = false;
    let readyStarted = false;
    let lastReport = performance.now();
    const born = lastReport;
    let boostTimer = 0;
    let fadeTimer = 0;
    let holdTimer = 0;
    let wakeTl = null;
    let readyTl = null;

    // ----- overlay DOM (sibling of #root, directly under body) -----
    const overlay = el('div', { 'data-moss-boot': '', 'aria-hidden': 'true' }, DOC.body);
    const grid = el('div', { 'data-moss-grid': '' }, overlay);
    ['tl', 'tr', 'bl', 'br'].forEach((k) => el('div', { 'data-moss-corner': k }, overlay));
    ['t', 'b', 'l', 'r'].forEach((k) => el('div', { 'data-moss-cross': k }, overlay));

    const brand = el('div', { 'data-moss-brand': '' }, overlay);
    el('span', { 'data-moss-brand-name': '' }, brand).textContent = 'deepseek';
    el('span', { 'data-moss-brand-badge': '' }, brand).textContent = 'HARNESS';

    const center = el('div', { 'data-moss-center': '' }, overlay);
    const eyeWrap = el('div', { 'data-moss-eye': '' }, center);
    const canvas = el('canvas', { 'data-moss-gl': '' }, eyeWrap);

    // ----- SVG rings / ticks / progress / fallback eye -----
    const rings = sv('svg', {
      'data-moss-rings': '', viewBox: '-170 -170 340 340',
      'aria-hidden': 'true', focusable: 'false'
    }, eyeWrap);

    const defs = sv('defs', {}, rings);
    const irisG = sv('radialGradient', { id: 'mossIrisG', cx: '50%', cy: '50%', r: '50%' }, defs);
    [['0%', '#fff1ec'], ['18%', '#ff5a4d'], ['55%', '#a11208'], ['100%', '#200503']]
      .forEach(([o, c]) => sv('stop', { offset: o, 'stop-color': c }, irisG));
    const beamG = sv('linearGradient', { id: 'mossBeamG', x1: '0', y1: '0', x2: '1', y2: '0' }, defs);
    [['0', '0'], ['0.5', '0.9'], ['1', '0']]
      .forEach(([o, a]) => sv('stop', { offset: o, 'stop-color': '#ffb4a8', 'stop-opacity': a }, beamG));

    // fallback eye (shown only when WebGL is unavailable)
    const fb = sv('g', { 'data-moss-fallback-eye': '' }, rings);
    sv('circle', { r: 100, fill: 'none', stroke: '#3d434b', 'stroke-width': 9 }, fb);
    sv('circle', { r: 94, fill: 'none', stroke: '#171a1f', 'stroke-width': 3 }, fb);
    for (let i = 0; i < 8; i++) {
      const [sx, sy] = polar(85, i * 45 + 20);
      sv('circle', { cx: sx.toFixed(2), cy: sy.toFixed(2), r: 3, fill: '#22262c', stroke: '#4a5158', 'stroke-width': 0.8 }, fb);
    }
    sv('circle', { r: 78, fill: '#0d0f12' }, fb);
    const fbIris = sv('circle', { r: 56, fill: 'url(#mossIrisG)', opacity: 0.95 }, fb);
    sv('circle', { r: 22, fill: '#ff3b30', opacity: 0.25 }, fb);
    sv('circle', { 'data-moss-fb-core': '', r: 12, fill: '#fff7f2' }, fb);
    sv('rect', { x: -170, y: -6, width: 340, height: 12, fill: 'url(#mossBeamG)', opacity: 0.35 }, fb);
    sv('rect', { x: -170, y: -1, width: 340, height: 2, fill: 'url(#mossBeamG)', opacity: 0.9 }, fb);

    // two counter-rotating arcs: bright head, fading tail (segment opacity ramp)
    const buildArc = (r, spanDeg, segs) => {
      const g = sv('g', {}, rings);
      const a0 = -spanDeg / 2;
      for (let i = 0; i < segs; i++) {
        const s = a0 + (spanDeg * i) / segs;
        const e = a0 + (spanDeg * (i + 1)) / segs + 0.4;
        const [x1, y1] = polar(r, s);
        const [x2, y2] = polar(r, e);
        const op = 0.05 + 0.9 * Math.pow(i / (segs - 1), 1.8);
        sv('path', {
          d: 'M ' + x1.toFixed(2) + ' ' + y1.toFixed(2) +
             ' A ' + r + ' ' + r + ' 0 0 1 ' + x2.toFixed(2) + ' ' + y2.toFixed(2),
          fill: 'none', stroke: '#ff3b30', 'stroke-width': 2.5,
          'vector-effect': 'non-scaling-stroke', opacity: op.toFixed(3)
        }, g);
      }
      const [hx, hy] = polar(r, spanDeg / 2);
      sv('circle', { cx: hx.toFixed(2), cy: hy.toFixed(2), r: 5.5, fill: '#ff3b30', opacity: 0.3 }, g);
      sv('circle', { cx: hx.toFixed(2), cy: hy.toFixed(2), r: 2.6, fill: '#ffd9d2' }, g);
      return g;
    };
    const outerG = buildArc(124, 210, 26); // clockwise 2.8s / rev
    const innerG = buildArc(112, 150, 20); // counter-clockwise 5.6s / rev

    // static tick ring with a rotating local red highlight
    const ticks = [];
    for (let i = 0; i < 72; i++) {
      const a = i * 5 - 90;
      const major = i % 6 === 0;
      const [x1, y1] = polar(132, a);
      const [x2, y2] = polar(major ? 142 : 137, a);
      const ln = sv('line', {
        x1: x1.toFixed(2), y1: y1.toFixed(2), x2: x2.toFixed(2), y2: y2.toFixed(2),
        stroke: '#454b52', 'stroke-width': major ? 1.4 : 1,
        'vector-effect': 'non-scaling-stroke', opacity: major ? 0.9 : 0.55
      }, rings);
      ticks.push({ el: ln, a: ((a % 360) + 360) % 360, major, k: -1 });
    }

    // real progress arc (only shown when progress > 0; rings keep spinning regardless)
    const PROG_R = 106;
    const PROG_C = TAU * PROG_R;
    const progArc = sv('circle', {
      r: PROG_R, fill: 'none', stroke: '#ff3b30', 'stroke-width': 2,
      'vector-effect': 'non-scaling-stroke', 'stroke-linecap': 'round',
      transform: 'rotate(-90)', 'stroke-dasharray': '0 ' + PROG_C.toFixed(1), opacity: 0
    }, rings);
    let lastProgShown = -1;

    // ----- wordmark / divider / status / bottom bar -----
    const name = el('div', { 'data-moss-name': '' }, center);
    const letters = ['M', 'O', 'S', 'S'].map((ch) => {
      const s = el('span', { 'data-moss-letter': '' }, name);
      s.textContent = ch;
      return s;
    });
    const divider = el('div', { 'data-moss-divider': '' }, center);
    const zhLine = el('div', { 'data-moss-zh': '' }, center);
    const zhText = el('span', { 'data-moss-zh-text': '' }, zhLine);
    zhText.textContent = '正在加载插件…';
    el('span', { 'data-moss-cursor': '' }, zhLine);
    const enLine = el('div', { 'data-moss-en': '' }, center);
    enLine.textContent = 'LOADING PLUGINS';
    const detailLine = el('div', { 'data-moss-detail': '' }, center);
    const errorLine = el('div', { 'data-moss-error': '' }, center);

    const bottom = el('div', { 'data-moss-bottom': '' }, overlay);
    const term = el('div', { 'data-moss-term': '' }, bottom);
    term.textContent = 'TERMINAL ID ';
    el('span', {}, term).textContent = '550W';
    const waveWrap = el('div', { 'data-moss-wave': '' }, bottom);
    const waveSvg = sv('svg', { viewBox: '0 0 720 22', preserveAspectRatio: 'none', 'aria-hidden': 'true' }, waveWrap);
    let pts = '';
    for (let x = 0; x <= 720; x += 3) {
      const u = x % 360;
      const y = 11 - (Math.sin((u / 360) * TAU * 3) * 3 +
                      Math.sin((u / 360) * TAU * 7 + 1.3) * 2.2 +
                      (u % 45 < 3 ? 5 : 0));
      pts += x + ',' + y.toFixed(2) + ' ';
    }
    sv('polyline', {
      points: pts.trim(), fill: 'none', stroke: 'rgba(255,59,48,0.55)',
      'stroke-width': 1.2, 'vector-effect': 'non-scaling-stroke'
    }, waveSvg);
    const sys = el('div', { 'data-moss-sys': '' }, bottom);
    el('span', { 'data-moss-dot': '' }, sys);
    el('span', {}, sys).textContent = 'SYSTEM BOOT';

    // ----- WebGL eye -----
    let renderer = null, scene = null, camera = null, geo = null, mat = null, U = null;
    const initGL = () => {
      if (!T3 || !T3.WebGLRenderer) throw new Error('three unavailable');
      renderer = new T3.WebGLRenderer({ canvas, antialias: true, alpha: true, depth: false, stencil: false, powerPreference: 'low-power' });
      renderer.setClearColor(0x000000, 0);
      scene = new T3.Scene();
      scene.matrixWorldAutoUpdate = false;
      camera = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      camera.matrixAutoUpdate = false;
      camera.updateMatrixWorld();
      U = {
        uRes: { value: new T3.Vector2(1, 1) },
        uEyeR: { value: 100 }, uTime: { value: 0 },
        uWake: { value: 0 }, uIris: { value: 0 },
        uBeam: { value: 0 }, uCore: { value: 0 },
        uFail: { value: 0 }, uSpin: { value: 0 }, uScan: { value: 0 },
        uBoost: { value: 1 }, uInvGlow2: { value: 1 / (2 * 0.15 * 0.15) },
        uCoreScale: { value: 1 / 0.085 }, uBladeIn: { value: 0.14 },
        uBeamLen: { value: 0.05 }, uSweepMask: { value: 0 }, uSweepPos: { value: -2.4 }
      };
      geo = new T3.PlaneGeometry(2, 2);
      mat = new T3.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, uniforms: U,
        transparent: true, depthTest: false, depthWrite: false,
        blending: T3.AdditiveBlending
      });
      const mesh = new T3.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      scene.add(mesh);
      renderer.compile(scene, camera);
      resize();
      renderer.render(scene, camera); // throws / context-lost => fallback below
      if (renderer.getContext().isContextLost()) throw new Error('context lost');
    };
    const toFallback = () => {
      overlay.setAttribute('data-moss-mode', 'fallback');
      if (renderer) { try { renderer.dispose(); } catch (_) { /* noop */ } renderer = null; }
      U = null;
    };
    try { initGL(); } catch (_) { toFallback(); }
    const onCtxLost = (ev) => {
      ev.preventDefault();
      if (!disposed) toFallback();
    };
    canvas.addEventListener('webglcontextlost', onCtxLost);

    // ----- sizing: keep the eye a perfect circle -----
    function resize() {
      const d = eyeWrap.clientWidth || 300;
      if (renderer) {
        const pr = Math.min(WIN.devicePixelRatio || 1, 2);
        const cw = canvas.clientWidth || d * 2.6;
        const ch = canvas.clientHeight || d * 1.06;
        renderer.setPixelRatio(pr);
        renderer.setSize(cw, ch, false);
        U.uRes.value.set(cw * pr, ch * pr);
        U.uEyeR.value = (d / 2) * pr;
        const glowR = Math.min(0.3, Math.max(0.05, 18 / (d / 2)));
        U.uInvGlow2.value = 1 / (2 * glowR * glowR);
      }
      if (reduced) render();
    }
    let ro = null;
    if (typeof WIN.ResizeObserver === 'function') {
      ro = new WIN.ResizeObserver(resize);
      ro.observe(eyeWrap);
    }
    WIN.addEventListener('resize', resize);

    function smooth01(a, b, x) {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    }

    // ----- render -----
    function render() {
      const t = performance.now() / 1000;
      if (renderer && U) {
        U.uTime.value = t;
        U.uWake.value = S.wake;
        U.uIris.value = S.iris;
        U.uBeam.value = S.beam;
        U.uCore.value = S.core;
        U.uFail.value = S.fail;
        U.uSpin.value = S.bladeSpin;
        U.uScan.value = (S.scan * Math.PI) / 180;
        U.uBoost.value = 1 + 0.5 * S.pulse;
        U.uCoreScale.value = 1 / Math.max(0.085 * S.breath * (1 + 0.30 * S.pulse), 0.0001);
        U.uBladeIn.value = 0.14 + (0.56 - 0.14) * clamp01(S.blade);
        U.uBeamLen.value = 0.05 + (2.55 - 0.05) * clamp01(S.beam);
        U.uSweepMask.value = smooth01(0, 0.08, S.sweep) * (1 - smooth01(0.92, 1, S.sweep));
        U.uSweepPos.value = -2.4 + 4.8 * S.sweep;
        renderer.render(scene, camera);
      } else {
        fbIris.setAttribute('opacity', (0.75 + 0.2 * Math.min(1, S.pulse + 0.3)).toFixed(2));
      }
      outerG.setAttribute('transform', 'rotate(' + (S.spinO % 360).toFixed(2) + ')');
      innerG.setAttribute('transform', 'rotate(' + (S.spinI % 360).toFixed(2) + ')');
      // tick scan highlight (quantized so we only touch changed ticks)
      for (let i = 0; i < ticks.length; i++) {
        const tk = ticks[i];
        let d = Math.abs(tk.a - (S.scan % 360));
        if (d > 180) d = 360 - d;
        const k = Math.round(Math.max(0, 1 - d / 26) * 10) / 10;
        if (k !== tk.k) {
          tk.k = k;
          if (k > 0) {
            tk.el.setAttribute('stroke', '#ff3b30');
            tk.el.setAttribute('opacity', (0.35 + 0.65 * k).toFixed(2));
          } else {
            tk.el.setAttribute('stroke', '#454b52');
            tk.el.setAttribute('opacity', tk.major ? 0.9 : 0.55);
          }
        }
      }
      const p = clamp01(S.progress);
      if (Math.abs(p - lastProgShown) > 0.002) {
        lastProgShown = p;
        progArc.setAttribute('stroke-dasharray', (PROG_C * p).toFixed(1) + ' ' + PROG_C.toFixed(1));
        progArc.setAttribute('opacity', p > 0 ? 1 : 0);
      }
    }

    // ----- loop: 60fps during wake, ~30fps waiting, ~20fps idle, paused hidden -----
    let rafId = 0, looping = false, lastT = 0, acc = 0;
    function advance(dt) {
      if (!reduced && !failedFlag) {
        const spd = S.ringSpeed * (1 + 0.6 * S.boost);
        S.spinO += (dt * 360 * spd) / 2.8;
        S.spinI -= (dt * 360 * spd) / 5.6;
        S.scan = (S.scan + dt * 46) % 360;
        S.bladeSpin += dt * 0.05 * spd;
        S.breath = 1 + 0.05 * Math.sin((performance.now() / 1000) * TAU / 2.5);
      }
      S.pulse = Math.max(0, S.pulse - dt * 1.6);
      S.boost = Math.max(0, S.boost - dt * 1.4);
    }
    function frame(now) {
      if (!looping) return;
      rafId = WIN.requestAnimationFrame(frame);
      const dt = Math.min(0.1, Math.max(0, (now - lastT) / 1000));
      lastT = now;
      const age = now - born;
      const idle = now - lastReport > 8000;
      const interval = age < 2200 ? 1000 / 60 : (idle ? 1000 / 20 : 1000 / 30);
      acc += dt * 1000;
      if (acc < interval) return;
      const step = acc / 1000;
      acc = 0;
      advance(step);
      render();
    }
    const startLoop = () => {
      if (looping || disposed || reduced) return;
      looping = true;
      lastT = performance.now();
      acc = 0;
      rafId = WIN.requestAnimationFrame(frame);
    };
    const stopLoop = () => {
      looping = false;
      if (rafId) WIN.cancelAnimationFrame(rafId);
      rafId = 0;
    };
    const onVis = () => {
      if (DOC.hidden) stopLoop();
      else startLoop();
    };
    DOC.addEventListener('visibilitychange', onVis);

    // ----- wake timeline (~1.8s, overlapping stages) -----
    const finalizeWake = () => {
      S.wake = 1; S.iris = 1; S.blade = 1; S.beam = 1; S.core = 1;
      S.sweep = 1; S.ringSpeed = reduced ? 0 : 1;
    };
    if (GS && !reduced) {
      wakeTl = GS.timeline({ defaults: { ease: 'power2.out' } });
      wakeTl
        .to(S, { wake: 1, duration: 0.45 }, 0)
        .fromTo(grid, { opacity: 0 }, { opacity: 1, duration: 0.5 }, 0)
        .fromTo('[data-moss-corner]', { opacity: 0, scale: 1.35 }, { opacity: 1, scale: 1, duration: 0.9, ease: 'power3.inOut', stagger: 0.06 }, 0.05)
        .fromTo('[data-moss-cross]', { opacity: 0 }, { opacity: 0.55, duration: 0.4 }, 0.3)
        .fromTo(brand, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.4 }, 0.3)
        .to(S, { ringSpeed: 1, duration: 0.8 }, 0.3)
        .to(S, { sweep: 1, duration: 0.9, ease: 'power1.inOut' }, 0.2)
        .to(S, { blade: 1, duration: 0.7, ease: 'back.out(1.4)' }, 0.25)
        .to(S, { iris: 1, duration: 0.6 }, 0.45)
        .to(S, { core: 1, duration: 0.5 }, 0.6)
        .to(S, { beam: 1, duration: 0.6 }, 0.7)
        .fromTo(rings, { opacity: 0, scale: 0.92 }, { opacity: 1, scale: 1, duration: 0.6 }, 0.5)
        .fromTo(letters, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.09 }, 0.8)
        .fromTo(divider, { scaleX: 0 }, { scaleX: 1, duration: 0.5 }, 1.0)
        .fromTo([zhLine, enLine, detailLine], { opacity: 0 }, { opacity: 1, duration: 0.4, stagger: 0.08 }, 1.1)
        .fromTo(bottom, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.4 }, 1.2);
      // sweep uniform starts at 0 for the metallic pass
      S.sweep = 0;
    } else {
      finalizeWake();
    }
    if (reduced) {
      // static frame: no spin, no breathing, no timeline; text still updates
      S.breath = 1;
      render();
    }

    // ----- text updates: 4px / 180ms crossfade -----
    const textTargets = [zhText, enLine, detailLine];
    const setText = (node, txt) => {
      if (node.textContent === txt) return;
      node.textContent = txt;
      if (GS && !reduced) {
        GS.fromTo(node, { y: 4, opacity: 0 }, { y: 0, opacity: 1, duration: 0.18, ease: 'power1.out', overwrite: true });
      }
    };
    let lastStageKey = '';
    const stagePulse = () => {
      S.pulse = 1;
      S.boost = 1;
      overlay.setAttribute('data-moss-boost', '');
      if (boostTimer) clearTimeout(boostTimer);
      boostTimer = setTimeout(() => overlay.removeAttribute('data-moss-boost'), 650);
      if (reduced) render();
    };

    // ----- app fade helpers for ready() -----
    const appRoot = (rootEl && rootEl.id === 'root' && rootEl) ||
      DOC.getElementById('root') ||
      (rootEl && rootEl.querySelector && rootEl.querySelector('#root')) || null;
    const faded = [];
    const appFadeIn = () => {
      if (!appRoot) return;
      DOC.documentElement.setAttribute('data-moss-appfade', '');
      const kids = appRoot.children;
      for (let i = 0; i < kids.length; i++) {
        const k = kids[i];
        faded.push({ el: k, o: k.style.opacity, t: k.style.transition });
        k.style.transition = 'opacity 0.55s ease';
        k.style.opacity = '0';
      }
      void appRoot.offsetWidth; // reflow so the transition runs
      for (let i = 0; i < faded.length; i++) faded[i].el.style.opacity = '1';
    };
    const appFadeRestore = () => {
      for (let i = 0; i < faded.length; i++) {
        const f = faded[i];
        f.el.style.opacity = f.o;
        f.el.style.transition = f.t;
      }
      faded.length = 0;
      DOC.documentElement.removeAttribute('data-moss-appfade');
    };

    // ----- dispose -----
    function dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      if (boostTimer) clearTimeout(boostTimer);
      if (fadeTimer) clearTimeout(fadeTimer);
      if (holdTimer) clearTimeout(holdTimer);
      if (wakeTl) wakeTl.kill();
      if (readyTl) readyTl.kill();
      if (GS) {
        GS.killTweensOf(S);
        GS.killTweensOf(overlay);
        GS.killTweensOf(center);
        for (let i = 0; i < textTargets.length; i++) GS.killTweensOf(textTargets[i]);
      }
      if (ro) ro.disconnect();
      canvas.removeEventListener('webglcontextlost', onCtxLost);
      WIN.removeEventListener('resize', resize);
      DOC.removeEventListener('visibilitychange', onVis);
      if (safety) safety.disconnect();
      appFadeRestore();
      if (renderer) {
        try {
          if (geo) geo.dispose();
          if (mat) mat.dispose();
          renderer.dispose();
          renderer.forceContextLoss();
        } catch (_) { /* noop */ }
        renderer = null;
      }
      geo = mat = scene = camera = U = null;
      ticks.length = 0;
      overlay.remove();
      // Leave the single-instance guard in place without retaining the detached DOM.
      if (live?.api === api) {
        live = { api: finished };
        if (G.__MOSS_BOOT__ === api) G.__MOSS_BOOT__ = live.api;
      }
      // keep html[data-moss-failed] after a failure so DSH's failed card stays visible
    }

    // ----- fail: show the real error, hand the screen back to DSH -----
    function fail(message) {
      if (disposed || failedFlag) return;
      failedFlag = true;
      if (safety) safety.disconnect();
      errorLine.textContent = String(message || 'BOOT FAILURE');
      overlay.setAttribute('data-moss-state', 'failed');
      DOC.documentElement.setAttribute('data-moss-failed', '');
      S.ringSpeed = 0;
      S.breath = 1;
      if (GS && !reduced) {
        GS.to(S, { fail: 1, duration: 0.4, overwrite: 'auto' });
        GS.to(overlay, { opacity: 0, duration: 0.6, delay: 0.5, ease: 'power1.inOut', onComplete: dispose });
      } else {
        S.fail = 1;
        render();
        fadeTimer = setTimeout(dispose, 900);
      }
    }

    // ----- ready: hold the screen long enough to be seen, then converge into the app -----
    // `window.__MOSS_BOOT_MIN_MS__` lets a build tune this without rebuilding the bundle.
    function ready() {
      if (disposed || readyStarted || failedFlag) return;
      readyStarted = true;
      if (safety) safety.disconnect();
      setText(zhText, '系统在线');
      setText(enLine, 'SYSTEM ONLINE');
      setText(detailLine, '');
      S.progress = 1;
      stagePulse();
      const override = Number(WIN.__MOSS_BOOT_MIN_MS__);
      const minMs = Number.isFinite(override) && override >= 0 ? override : 3200;
      const wait = Math.max(0, minMs - (performance.now() - born));
      if (wait > 0) holdTimer = setTimeout(startExit, wait);
      else startExit();
    }

    function startExit() {
      if (disposed || failedFlag) return;
      holdTimer = 0;
      appFadeIn();
      if (GS && !reduced) {
        const tx = 84 - WIN.innerWidth / 2;
        const ty = 60 - WIN.innerHeight / 2;
        readyTl = GS.timeline({ defaults: { ease: 'power2.inOut' } });
        readyTl
          .to(S, { ringSpeed: 0, duration: 0.7, ease: 'power2.in' }, 0)
          .to(S, { core: 1.25, iris: 1.15, duration: 0.25, ease: 'power2.out' }, 0)
          .to(S, { core: 1, iris: 1, duration: 0.5 }, 0.3)
          .to(center, { x: tx, y: ty, scale: 0.16, opacity: 0, duration: 0.75 }, 0)
          .to(overlay, { opacity: 0, duration: 0.7, ease: 'power1.inOut', onComplete: dispose }, 0.1);
      } else {
        S.ringSpeed = 0;
        overlay.style.transition = 'opacity 0.6s ease';
        overlay.style.opacity = '0';
        fadeTimer = setTimeout(dispose, 700);
      }
    }

    // ----- report: real status from the status module -----
    function report(payload) {
      if (disposed || failedFlag || readyStarted) return;
      const p = payload || {};
      lastReport = performance.now();
      if (typeof p.zh === 'string' && p.zh) setText(zhText, p.zh);
      if (typeof p.en === 'string' && p.en) setText(enLine, p.en);
      setText(detailLine, typeof p.detail === 'string' ? p.detail : '');
      if (typeof p.progress === 'number' && Number.isFinite(p.progress)) {
        const target = clamp01(p.progress);
        if (GS && !reduced) GS.to(S, { progress: target, duration: 0.45, ease: 'power1.out', overwrite: 'auto' });
        else S.progress = target;
      }
      const key = (p.phase || '') + '|' + (p.zh || '');
      if (key !== lastStageKey) {
        lastStageKey = key;
        stagePulse();
      }
      if (p.phase === 'failed') {
        fail(p.detail || p.zh || 'BOOT FAILURE');
      } else if (p.phase === 'ready') {
        ready(); // status may also call ready() directly; guarded above
      }
      if (reduced) render();
    }

    // ----- safety net: if the boot root disappears without status telling us -----
    let safety = null;
    let bootRoot = DOC.querySelector('[data-dsh-boot]');
    if (bootRoot && typeof WIN.MutationObserver === 'function') {
      safety = new WIN.MutationObserver(() => {
        if (disposed || readyStarted || failedFlag) { safety.disconnect(); return; }
        if (bootRoot.isConnected) return;
        bootRoot = DOC.querySelector('[data-dsh-boot]');
        if (!bootRoot) { safety.disconnect(); ready(); }
      });
      safety.observe(DOC.documentElement, { childList: true, subtree: true });
    }

    resize();
    startLoop();
    if (!GS || reduced) render();

    const api = { report, ready, fail, dispose };
    live = { api, disposed: false };
    return api;
  }

  G.__MOSS_EYE__ = { create };
})();
