/* MOSS ambient background engine — classic script, no module syntax.
   Globals consumed: __MOSS_THREE (three namespace, may be null),
                     __MOSS_GSAP  (optional; state damping does not require it).
   Defines exactly globalThis.__MOSS_AMBIENCE__ = { create, setState, setEnabled, isEnabled }.
   DOM contract (CSS/z-index/HUD belong to a separate stylesheet):
     <div data-moss-ambience aria-hidden="true">
       <canvas data-moss-ambience-gl></canvas>
       <div data-moss-ambience-fallback></div>
     </div>
   Persistent, low-contrast main-UI background: deep-space black, dark-red
   light, precision-engineering texture. Never touches clicks/drag/scroll/text. */
(function () {
  'use strict';

  const G = globalThis;
  const DOC = document;
  const WIN = window;
  const ROOT = DOC.documentElement;

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const damp = (c, t, l, dt) => c + (t - c) * (1 - Math.exp(-l * dt));
  const el = (tag, attrs, parent) => {
    const n = DOC.createElement(tag);
    if (attrs) for (const k in attrs) if (has(attrs, k)) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };

  let warned = false;
  const warnOnce = (e) => {
    if (warned) return;
    warned = true;
    try { if (typeof console !== 'undefined' && console.warn) console.warn('[moss-ambience]', e); } catch (_) { /* noop */ }
  };

  // ---------- state → uniform targets ----------
  // Each uniform has its own time constant, so transitions never snap or flash.
  const STATES = { idle: 1, input: 1, thinking: 1, generating: 1, executing: 1, completed: 1, error: 1 };
  const PRESETS = {
    idle:       { energy: 0.16, flow: 0.14, converge: 0.05, scan: 0.06 },
    input:      { energy: 0.32, flow: 0.24, converge: 0.12, scan: 0.10 },
    thinking:   { energy: 0.46, flow: 0.52, converge: 0.82, scan: 0.18 },
    generating: { energy: 0.62, flow: 0.90, converge: 0.34, scan: 0.24 },
    executing:  { energy: 0.52, flow: 0.72, converge: 0.42, scan: 0.72 },
    completed:  { energy: 0.38, flow: 0.20, converge: 0.10, scan: 0.10 },
    error:      { energy: 0.10, flow: 0.06, converge: 0.02, scan: 0.04 }
  };
  // lambda = 1 / time-constant (per second); slow attack on uWarn avoids flashes.
  const LAMBDA = { energy: 1.7, flow: 1.15, converge: 1.9, scan: 1.45, warn: 2.0, mouse: 3.0, focus: 0.9 };

  let stateName = 'idle';
  let enabled = true;
  try {
    const v = WIN.localStorage && WIN.localStorage.getItem('moss:ambience');
    if (v === '0') enabled = false;
  } catch (_) { /* storage may be blocked */ }
  let live = null;

  // ---------- GLSL ----------
  const VERT = [
    'void main() {',
    '  gl_Position = vec4(position.xy, 0.0, 1.0);',
    '}'
  ].join('\n');

  const FRAG = [
    'precision highp float;',
    'uniform vec2 uRes;',        // drawing buffer size in physical pixels
    'uniform vec2 uFocus;',      // smoothed composition centre offset
    'uniform vec2 uMouse;',      // damped, multi-layer parallax offset
    'uniform float uTime, uEnergy, uFlow, uConverge, uScan, uWarn, uPulse;',
    'uniform float uScanPhase, uPulsePhase, uQuality;',
    'float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453123); }',
    'float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }',
    'vec2 hash22(vec2 p) {',
    '  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453123);',
    '}',
    'float gauss(float x, float w) { float q = x / max(w, 0.00001); return exp(-q * q); }',
    // one dust depth layer: hashed cells, slow drift, mouse parallax by depth
    'float dustLayer(vec2 p, float t, float scale, float seed, float depth) {',
    '  vec2 q = p * scale + vec2(seed * 1.7, seed * 0.9);',
    '  q += t * vec2(0.010, -0.006) * (0.35 + depth);',
    '  q += uMouse * (0.04 + 0.14 * depth);',
    '  vec2 id = floor(q);',
    '  vec2 f = fract(q) - 0.5;',
    '  vec2 h = hash22(id + vec2(seed));',
    '  vec2 off = (h - 0.5) * 0.62;',
    '  float d = length(f - off);',
    '  float w = 0.018 + 0.026 * h.x * depth;',
    '  float b = step(0.52, h.y) * (0.25 + 0.75 * h.x);',
    '  return b * exp(-(d * d) / (w * w));',
    '}',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uRes;',
    '  float ar = uRes.x / max(uRes.y, 1.0);',
    '  float px = 1.0 / max(uRes.y, 1.0);',
    '  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;',
    // composition centre drifts with the window ratio; uRes carries the aspect
    '  vec2 focus = uFocus + vec2(clamp((ar - 1.6) * 0.045, -0.10, 0.10), 0.015) + uMouse * 0.018;',
    '  float t = uTime;',
    '  vec3 col = vec3(0.0);',
    // ---- deep-space black base, cool bias, soft vignette
    '  vec3 base = vec3(0.0055, 0.0068, 0.0092) + vec3(0.0035, 0.0035, 0.0050) * (1.0 - uv.y);',
    '  float vd = length((uv - 0.5) * vec2(min(ar, 2.0), 1.0));',
    '  base *= 1.0 - 0.42 * smoothstep(0.20, 0.85, vd);',
    '  col += base;',
    // ---- slowly moving dark-red ambient light, independent periods + breathing
    '  vec2 c1 = focus + vec2(0.34 * sin(t * 0.1698 + 0.7), 0.16 * cos(t * 0.1186 + 1.9));',
    '  vec2 c2 = focus + vec2(-0.42 * cos(t * 0.1030 + 2.3), -0.20 * sin(t * 0.1461 + 0.4));',
    '  float br1 = 0.72 + 0.28 * sin(t * 0.6756 + 0.8);',
    '  float br2 = 0.70 + 0.30 * sin(t * 0.4274 + 2.1);',
    '  vec2 q1 = (p - c1) * vec2(1.0, 1.6);',
    '  vec2 q2 = (p - c2) * vec2(0.8, 1.4);',
    '  float g1 = exp(-dot(q1, q1) * 5.0);',
    '  float g2 = exp(-dot(q2, q2) * 7.0);',
    '  float amb = (g1 * br1 + 0.7 * g2 * br2) * (0.065 + 0.130 * uEnergy);',
    '  col += vec3(0.52, 0.046, 0.033) * amb;',
    '  col += vec3(0.010, 0.013, 0.017) * g1 * 0.55;',
    '  if (uQuality > 0.55) {',
    '    vec2 q3 = (p - c1) * vec2(2.2, 2.6);',
    '    col += vec3(0.34, 0.030, 0.022) * exp(-dot(q3, q3) * 4.0) * 0.012 * uEnergy;',
    '  }',
    // ---- perspective engineering grid (analytic AA width, no fwidth needed)
    '  float horizon = 0.14;',
    '  vec2 pm = p + uMouse * 0.004;',
    '  float yy = pm.y - horizon;',
    '  float fog = 0.0;',
    '  vec2 gp = vec2(0.0);',
    '  if (yy < -0.006) {',
    '    float depth = 0.30 / (-yy);',
    '    gp = vec2(pm.x * depth, depth);',
    '    fog = exp(-depth * 0.055) * smoothstep(0.0, 0.10, -yy);',
    '    float dDepth = depth * depth / 0.30;',
    '    float gw = clamp((depth + (abs(pm.x) + 1.0) * dDepth) * px * 1.3, 0.0025, 0.26);',
    '    vec2 fa = abs(fract(gp / 0.85 - 0.5) - 0.5) * 0.85;',
    '    vec2 fb = abs(fract(gp / 3.40 - 0.5) - 0.5) * 3.40;',
    '    float minor = 1.0 - smoothstep(0.0, gw, min(fa.x, fa.y));',
    '    float major = 1.0 - smoothstep(0.0, gw * 1.5, min(fb.x, fb.y));',
    '    col += vec3(0.055, 0.063, 0.076) * (0.45 * minor + 0.80 * major) * fog * 0.75;',
    '    col += vec3(0.34, 0.032, 0.024) * major * fog * (0.008 + 0.020 * uEnergy);',
    '    if (uQuality > 0.45) {',
    '      vec2 fc = abs(fract(gp / 0.17 - 0.5) - 0.5) * 0.17;',
    '      float fine = 1.0 - smoothstep(0.0, max(gw * 0.75, 0.002), min(fc.x, fc.y));',
    '      col += vec3(0.045, 0.052, 0.064) * fine * fog * fog * 0.14;',
    '    }',
    '  }',
    // ---- faint flat overlay grid (front-plane precision texture)
    '  vec2 ff = abs(fract((p + vec2(0.0, horizon)) / 0.16 + 0.5) - 0.5) * 0.16;',
    '  float frontGrid = 1.0 - smoothstep(0.0, px * 1.1, min(ff.x, ff.y));',
    '  col += vec3(0.020, 0.024, 0.030) * frontGrid * 0.18 * smoothstep(0.0, 0.40, uv.y);',
    // ---- red data points flowing along grid / circuit cells + random nodes
    '  if (fog > 0.002) {',
    '    vec2 q = gp / 0.85;',
    '    vec2 id = floor(q);',
    '    vec2 f = fract(q);',
    '    float h = hash21(id);',
    '    float dens = 0.08 + 0.52 * uFlow;',
    '    float act = step(1.0 - dens, h);',
    '    float speed = 0.35 + 1.10 * hash21(id + vec2(11.7, 4.3));',
    '    float phase = fract(t * speed * (0.09 + 0.30 * uFlow) + h * 9.0);',
    '    vec2 fp = mix(f, f.yx, step(0.5, hash21(id + vec2(3.3, 8.1))));',
    '    float head = phase * 1.5 - 0.25;',
    '    float across = gauss(fp.y - 0.5, 0.045);',
    '    float flowDot = act * across * (gauss(fp.x - head, 0.075)',
    '      + exp(-max(0.0, head - fp.x) * 9.0) * step(fp.x, head) * 0.22);',
    '    vec2 nid = floor(q + 0.5);',
    '    vec2 nf = fract(q + 0.5) - 0.5;',
    '    float nh = hash21(nid + vec2(5.1, 2.7));',
    '    float cyc = fract(t * (0.045 + 0.085 * nh) + nh * 17.0);',
    '    float blink = pow(1.0 - cyc, 3.0) * step(0.78, hash21(nid + vec2(8.9, 1.3)));',
    '    float node = blink * exp(-dot(nf, nf) * 120.0);',
    '    col += vec3(0.86, 0.075, 0.052) * (flowDot * 0.085 + node * 0.14) * fog * (0.30 + 0.85 * uFlow);',
    '  }',
    // ---- inward flow toward the visual core (uConverge)
    '  vec2 d = p - focus - uMouse * 0.010;',
    '  float r = length(d);',
    '  float a = atan(d.y, d.x);',
    '  float laneW = 6.2831853 / 36.0;',
    '  float laneA = floor(a / laneW);',
    '  float laneC = (laneA + 0.5) * laneW;',
    '  float lateral = abs(sin(a - laneC)) * r;',
    '  float lane = gauss(lateral, 0.0035);',
    '  float ph = fract(t * (0.16 + 0.34 * uFlow) + hash11(laneA * 1.7 + 2.0) * 13.0);',
    '  float rr = mix(1.45, 0.0, ph);',
    '  float conv = lane * gauss(r - rr, 0.014) * step(0.25, hash11(laneA + 4.0));',
    '  col += vec3(0.82, 0.070, 0.050) * conv * uConverge * 0.20;',
    '  col += vec3(0.30, 0.028, 0.020) * lane * exp(-r * 1.5) * uConverge * 0.012;',
    '  col += vec3(0.46, 0.038, 0.028) * exp(-r * r * 90.0) * uConverge * 0.055;',
    // ---- fine floating dust at three depths
    '  float dust = dustLayer(p, t, 9.0, 3.1, 1.0) * 0.90;',
    '  if (uQuality > 0.30) dust += dustLayer(p, t, 17.0, 11.7, 0.55) * 0.60;',
    '  if (uQuality > 0.70) dust += dustLayer(p, t, 29.0, 27.3, 0.25) * 0.40;',
    '  col += vec3(0.42, 0.058, 0.046) * dust * (0.065 + 0.035 * uEnergy);',
    // ---- occasional faint scan beam, reveals hidden texture / data nodes
    '  float s = dot(p - focus, normalize(vec2(0.86, 0.51)));',
    '  float beamX = mix(-1.7, 1.7, clamp(uScanPhase, 0.0, 1.0));',
    '  float band = gauss(s - beamX, 0.075);',
    '  float core = gauss(s - beamX, 0.012);',
    '  vec2 hq = (p + 0.5) * 46.0;',
    '  vec2 hid = hash22(floor(hq));',
    '  float glyph = step(0.86, hid.x) * (1.0 - smoothstep(0.0, 0.35, length(fract(hq) - 0.5)));',
    '  col += vec3(0.055, 0.065, 0.080) * band * uScan * 0.030;',
    '  col += vec3(0.60, 0.075, 0.055) * core * uScan * 0.050;',
    '  col += vec3(0.55, 0.090, 0.070) * glyph * band * uScan * 0.055;',
    // ---- soft outward completion wave: envelope ramps in and out
    '  float waveR = mix(0.02, 1.35, clamp(uPulsePhase, 0.0, 1.0));',
    '  col += vec3(0.66, 0.076, 0.056) * gauss(r - waveR, 0.055) * uPulse * 0.070;',
    '  col += vec3(0.30, 0.040, 0.034) * gauss(r - waveR, 0.22) * uPulse * 0.018;',
    // ---- error: damp other motion, add a slow dark-red warning pulse
    '  col *= 1.0 - 0.30 * uWarn;',
    '  float wp = 0.55 + 0.45 * sin(t * 3.1) * sin(t * 1.7 + 0.6);',
    '  col += vec3(0.44, 0.018, 0.014) * uWarn * wp * (0.050 + 0.035 * exp(-r * r * 2.0));',
    // gentle global gain: the sheet composites this layer at low opacity
    '  col *= 1.55;',
    // ---- soft rolloff + dither (no clipping, no banding, no neon)
    '  col = col / (1.0 + col * 0.75);',
    '  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;',
    '  gl_FragColor = vec4(max(col, vec3(0.0)), 1.0);',
    '}'
  ].join('\n');

  // ---------- public API (available even before create()) ----------
  function create() {
    if (live) return live.handle;
    try {
      live = makeInstance();
      return live.handle;
    } catch (e) {
      warnOnce(e);
      live = null;
      return { dispose: function () { /* noop */ } };
    }
  }
  function setState(name) {
    try {
      if (typeof name !== 'string' || !has(STATES, name)) return;
      stateName = name;
      ROOT.setAttribute('data-moss-state', name);
      if (live) live.onState(name);
    } catch (_) { /* never throw at the host */ }
  }
  function setEnabled(v) {
    const on = (v === undefined) ? true : !!v;
    try { if (WIN.localStorage) WIN.localStorage.setItem('moss:ambience', on ? '1' : '0'); } catch (_) { /* noop */ }
    enabled = on;
    if (live) { try { live.setEnabled(on); } catch (e) { warnOnce(e); } }
    return on;
  }
  function isEnabled() { return !!enabled; }

  const api = { create, setState, setEnabled, isEnabled };
  G.__MOSS_AMBIENCE__ = api;

  // ---------- instance ----------
  function makeInstance() {
    const T3 = G.__MOSS_THREE || null;
    // GSAP is deliberately optional: all easing is hand-rolled exponential damp.
    const born = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    const inst = { handle: null, onState: function () {}, setEnabled: function () {}, dispose: null };

    // ----- exact DOM contract, appended to body -----
    const box = el('div', { 'data-moss-ambience': '', 'aria-hidden': 'true' });
    const canvas = el('canvas', { 'data-moss-ambience-gl': '' }, box);
    el('div', { 'data-moss-ambience-fallback': '' }, box);
    if (DOC.body) DOC.body.appendChild(box);

    // ----- media query / hardware tier -----
    let mql = null;
    try { if (WIN.matchMedia) mql = WIN.matchMedia('(prefers-reduced-motion: reduce)'); } catch (_) { /* noop */ }
    const queryReduced = () => !!(mql && mql.matches);
    let reduced = queryReduced();
    const guessTier = () => {
      const nv = WIN.navigator || {};
      const cores = num(nv.hardwareConcurrency, 0);
      const mem = num(nv.deviceMemory, 0);
      if ((cores >= 8 && mem >= 8) || cores >= 12) return 2;
      if ((cores && cores <= 4 && mem && mem <= 4) || (cores && cores <= 2)) return 0;
      return 1;
    };
    const tierMax = guessTier();
    let tier = tierMax;
    const qualityOf = (k) => (k === 2 ? 1.0 : (k === 1 ? 0.62 : 0.25));
    const pixelRatioFor = (k) => {
      const dpr = clamp(num(WIN.devicePixelRatio, 1), 0.5, 3);
      const cap = (k === 2 ? 1.75 : (k === 1 ? 1.35 : 1.0));
      const w = Math.max(1, num(WIN.innerWidth, 1));
      const h = Math.max(1, num(WIN.innerHeight, 1));
      const maxPix = (k === 2 ? 2600000 : (k === 1 ? 1500000 : 800000));
      return clamp(Math.min(dpr, cap, Math.sqrt(maxPix / (w * h))), 0.5, cap);
    };

    // ----- mutable state -----
    const P0 = PRESETS[stateName] || PRESETS.idle;
    const cur = {
      energy: P0.energy, flow: P0.flow, converge: P0.converge,
      scan: P0.scan, warn: (stateName === 'error' ? 1 : 0)
    };
    let disposed = false;
    let enabledNow = enabled;
    let glOK = false;
    let renderer = null, scene = null, camera = null, geo = null, mat = null, U = null;
    let looping = false, rafId = 0, lastT = 0, acc = 0, frameEMA = 16, tierTimer = 0;
    let mouseTX = 0, mouseTY = 0, mouseX = 0, mouseY = 0;
    let focusX = 0, focusY = 0;
    let pulseT = -1, pulseAmp = 0, pulsePhase = 0;
    let scanActive = false, scanT = 0, scanWait = 9 + Math.random() * 10, scanLen = 2.4, scanPhase = 0;
    let intersecting = true;
    let completionTimer = 0;
    const PULSE_DUR = 2.6;
    const timers = new Set();
    const listeners = [];
    let ro = null, io = null;

    const add = (target, type, fn, opts) => {
      try { target.addEventListener(type, fn, opts); listeners.push([target, type, fn, opts]); } catch (_) { /* noop */ }
    };
    const later = (fn, ms) => {
      const id = setTimeout(() => { timers.delete(id); try { fn(); } catch (_) { /* noop */ } }, ms);
      timers.add(id);
      return id;
    };
    const hideCanvas = () => {
      try { canvas.style.display = 'none'; canvas.setAttribute('hidden', ''); } catch (_) { /* noop */ }
    };
    const showCanvas = () => {
      try { canvas.style.display = ''; canvas.removeAttribute('hidden'); } catch (_) { /* noop */ }
    };

    // ----- WebGL -----
    function destroyGL() {
      glOK = false;
      if (renderer) { try { renderer.dispose(); } catch (_) { /* noop */ } renderer = null; }
      if (geo) { try { geo.dispose(); } catch (_) { /* noop */ } geo = null; }
      if (mat) { try { mat.dispose(); } catch (_) { /* noop */ } mat = null; }
      if (scene && scene.clear) { try { scene.clear(); } catch (_) { /* noop */ } }
      scene = null; camera = null; U = null;
    }
    function initGL() {
      if (!T3 || !T3.WebGLRenderer) throw new Error('three unavailable');
      destroyGL();
      renderer = new T3.WebGLRenderer({
        canvas: canvas, alpha: false, antialias: false, depth: false,
        stencil: false, powerPreference: 'low-power'
      });
      renderer.setClearColor(0x05060a, 1);
      scene = new T3.Scene();
      camera = new T3.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      U = {
        uRes: { value: new T3.Vector2(1, 1) },
        uFocus: { value: new T3.Vector2(0, 0) },
        uMouse: { value: new T3.Vector2(0, 0) },
        uTime: { value: 0 },
        uEnergy: { value: cur.energy }, uFlow: { value: cur.flow },
        uConverge: { value: cur.converge }, uScan: { value: cur.scan },
        uWarn: { value: cur.warn }, uPulse: { value: 0 },
        uPulsePhase: { value: 0 }, uScanPhase: { value: 0 },
        uQuality: { value: qualityOf(tier) }
      };
      geo = new T3.PlaneGeometry(2, 2);
      mat = new T3.ShaderMaterial({
        vertexShader: VERT, fragmentShader: FRAG, uniforms: U,
        transparent: false, depthTest: false, depthWrite: false
      });
      scene.add(new T3.Mesh(geo, mat));
      resize();
      renderer.render(scene, camera);
      const ctx = renderer.getContext && renderer.getContext();
      if (ctx && ctx.isContextLost && ctx.isContextLost()) throw new Error('context lost');
      glOK = true;
    }
    function toFallback() {
      stopLoop();
      destroyGL();
      hideCanvas();
      try { box.setAttribute('data-moss-off', ''); } catch (_) { /* noop */ }
    }

    // ----- sizing / quality -----
    function resize() {
      if (!renderer || !U) return;
      try {
        const w = Math.max(1, num(WIN.innerWidth, 0) || num(ROOT.clientWidth, 1));
        const h = Math.max(1, num(WIN.innerHeight, 0) || num(ROOT.clientHeight, 1));
        const pr = pixelRatioFor(tier);
        renderer.setPixelRatio(pr);
        renderer.setSize(w, h, false); // CSS owns the presentation size
        U.uRes.value.set(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr)));
        U.uQuality.value = qualityOf(tier);
      } catch (e) { warnOnce(e); }
    }

    // ----- uniform advance (all easing is smooth, distinct time constants) -----
    function advance(dt) {
      const P = PRESETS[stateName] || PRESETS.idle;
      cur.energy = damp(cur.energy, P.energy, LAMBDA.energy, dt);
      cur.flow = damp(cur.flow, P.flow, LAMBDA.flow, dt);
      cur.converge = damp(cur.converge, P.converge, LAMBDA.converge, dt);
      cur.warn = damp(cur.warn, stateName === 'error' ? 1 : 0, LAMBDA.warn, dt);

      // pointer target relaxes back to centre, then is damped: natural return
      const relax = Math.exp(-dt * 0.55);
      mouseTX *= relax; mouseTY *= relax;
      mouseX = damp(mouseX, mouseTX, LAMBDA.mouse, dt);
      mouseY = damp(mouseY, mouseTY, LAMBDA.mouse, dt);

      // composition centre follows the window ratio smoothly
      const ar = num(WIN.innerWidth, 1) / Math.max(1, num(WIN.innerHeight, 1));
      focusX = damp(focusX, clamp((ar - 1.5) * 0.028, -0.06, 0.06), LAMBDA.focus, dt);
      focusY = damp(focusY, clamp((0.75 - ar * 0.25) * 0.01, -0.02, 0.02), LAMBDA.focus, dt);

      // randomised scan events (frequent while executing), smooth envelope
      scanT += dt;
      let evt = 0;
      if (!scanActive) {
        scanWait -= dt;
        if (scanWait <= 0) { scanActive = true; scanT = 0; }
      } else if (scanT >= scanLen) {
        scanActive = false;
        scanT = 0;
        scanWait = (stateName === 'executing' ? 2.2 : 11) + Math.random() * (stateName === 'executing' ? 3 : 15);
        scanPhase = 1;
      }
      if (scanActive) {
        scanPhase = clamp(scanT / scanLen, 0, 1);
        evt = Math.pow(Math.max(0, Math.sin(Math.PI * scanPhase)), 1.4);
      }
      const sTarget = P.scan + (1 - P.scan) * evt * (stateName === 'executing' ? 1 : 0.55);
      cur.scan = damp(cur.scan, sTarget, LAMBDA.scan, dt);

      // completion wave: sin envelope, never a step
      pulseAmp = 0; pulsePhase = 0;
      if (pulseT >= 0) {
        pulseT += dt;
        if (pulseT < PULSE_DUR) {
          pulsePhase = pulseT / PULSE_DUR;
          pulseAmp = Math.pow(Math.max(0, Math.sin(Math.PI * pulsePhase)), 1.3);
        }
      }
    }
    function render() {
      if (!glOK || !renderer || !U) return;
      U.uTime.value = ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - born) / 1000;
      U.uEnergy.value = cur.energy;
      U.uFlow.value = cur.flow;
      U.uConverge.value = cur.converge;
      U.uScan.value = cur.scan;
      U.uWarn.value = cur.warn;
      U.uPulse.value = pulseAmp;
      U.uPulsePhase.value = pulsePhase;
      U.uScanPhase.value = scanPhase;
      U.uMouse.value.set(mouseX, mouseY);
      U.uFocus.value.set(focusX, focusY);
      U.uQuality.value = qualityOf(tier);
      renderer.render(scene, camera);
    }
    function renderOnce() {
      try { advance(0.016); render(); } catch (e) { warnOnce(e); toFallback(); }
    }
    const targetInterval = () => {
      if (stateName === 'idle') return 1000 / 24;
      return (tier === 2 ? 1000 / 45 : (tier === 1 ? 1000 / 36 : 1000 / 30));
    };
    function adaptTier(dt) {
      if (frameEMA > 20 && tier > 0) {
        tierTimer += dt;
        if (tierTimer > 2.5) { tier--; tierTimer = 0; resize(); }
      } else if (frameEMA < 7 && tier < tierMax) {
        tierTimer += dt;
        if (tierTimer > 10) { tier++; tierTimer = 0; resize(); }
      } else {
        tierTimer = Math.max(0, tierTimer - dt * 0.5);
      }
    }
    function frame(now) {
      if (!looping) return;
      rafId = WIN.requestAnimationFrame(frame);
      const dt = clamp((now - lastT) / 1000, 0, 0.1);
      lastT = now;
      acc += dt * 1000;
      if (acc < targetInterval()) return;
      const step = acc / 1000;
      acc = 0;
      const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      try { advance(step); render(); } catch (e) { warnOnce(e); toFallback(); return; }
      frameEMA = frameEMA * 0.9 + ((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0) * 0.1;
      adaptTier(step);
    }
    function startLoop() {
      if (looping || disposed || reduced || DOC.hidden || !intersecting || !enabledNow || !glOK) return;
      looping = true;
      lastT = (typeof performance !== 'undefined' ? performance.now() : Date.now());
      acc = 0;
      try { rafId = WIN.requestAnimationFrame(frame); } catch (_) { looping = false; }
    }
    function stopLoop() {
      looping = false;
      if (rafId) { try { WIN.cancelAnimationFrame(rafId); } catch (_) { /* noop */ } }
      rafId = 0;
    }
    function syncLoop() {
      if (disposed || !enabledNow || !glOK || DOC.hidden || !intersecting) { stopLoop(); return; }
      if (reduced) { stopLoop(); renderOnce(); return; }
      startLoop();
    }
    function setOn(on) {
      enabledNow = !!on;
      if (disposed) return;
      if (!enabledNow) {
        stopLoop(); hideCanvas();
        try { box.setAttribute('data-moss-off', ''); } catch (_) { /* noop */ }
        return;
      }
      if (!glOK) { hideCanvas(); try { box.setAttribute('data-moss-off', ''); } catch (_) { /* noop */ } return; }
      try { box.removeAttribute('data-moss-off'); } catch (_) { /* noop */ }
      showCanvas();
      syncLoop();
    }

    // ----- state linkage -----
    function onState(name) {
      if (completionTimer) { try { clearTimeout(completionTimer); } catch (_) { /* noop */ } timers.delete(completionTimer); completionTimer = 0; }
      pulseT = (name === 'completed') ? 0 : -1;
      pulseAmp = 0; pulsePhase = 0;
      if (name === 'completed') {
        completionTimer = later(() => {
          completionTimer = 0;
          if (!disposed && stateName === 'completed') setState('idle');
        }, 2900);
      }
      if (name === 'executing') scanWait = Math.min(scanWait, 0.4);
      syncLoop();
      if (reduced && glOK && enabledNow && !DOC.hidden) renderOnce();
    }

    // ----- events -----
    const onResize = () => {
      resize();
      if (glOK && enabledNow && !DOC.hidden && (reduced || !looping)) renderOnce();
    };
    const onVisibility = () => syncLoop();
    const onPageHide = () => stopLoop();
    const onPageShow = () => syncLoop();
    const onPointer = (e) => {
      const w = Math.max(1, num(WIN.innerWidth, 1)), h = Math.max(1, num(WIN.innerHeight, 1));
      mouseTX = clamp((num(e && e.clientX, w / 2) / w - 0.5) * 2, -1, 1) * 0.9;
      mouseTY = clamp(0.5 - num(e && e.clientY, h / 2) / h, -0.5, 0.5) * 1.8;
    };
    const onReduced = () => { reduced = queryReduced(); syncLoop(); }; // never changes stored preference
    const onIntersect = (entries) => {
      if (entries && entries.length) intersecting = !!entries[entries.length - 1].isIntersecting;
      syncLoop();
    };
    const onCtxLost = (ev) => { try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (_) { /* noop */ } toFallback(); };
    const onCtxRestored = () => {
      if (disposed || !enabledNow) return;
      try {
        initGL();
        showCanvas();
        try { box.removeAttribute('data-moss-off'); } catch (_) { /* noop */ }
        syncLoop();
      } catch (e) { warnOnce(e); toFallback(); }
    };
    const onBody = () => { if (!disposed && DOC.body && !box.isConnected) DOC.body.appendChild(box); };

    add(WIN, 'resize', onResize);
    add(DOC, 'visibilitychange', onVisibility);
    add(WIN, 'pagehide', onPageHide);
    add(WIN, 'pageshow', onPageShow);
    add(WIN, 'pointermove', onPointer, { passive: true });
    add(canvas, 'webglcontextlost', onCtxLost);
    add(canvas, 'webglcontextrestored', onCtxRestored);
    if (!DOC.body) add(DOC, 'DOMContentLoaded', onBody, { once: true });
    if (mql) {
      if (mql.addEventListener) add(mql, 'change', onReduced);
      else if (mql.addListener) { try { mql.addListener(onReduced); } catch (_) { /* noop */ } }
    }
    if (typeof WIN.ResizeObserver === 'function') {
      try { ro = new WIN.ResizeObserver(onResize); ro.observe(ROOT); } catch (_) { ro = null; }
    }
    if (typeof WIN.IntersectionObserver === 'function') {
      try { io = new WIN.IntersectionObserver(onIntersect); io.observe(box); } catch (_) { io = null; }
    }

    // ----- dispose -----
    function dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      for (const id of timers) { try { clearTimeout(id); } catch (_) { /* noop */ } }
      timers.clear();
      for (const L of listeners) { try { L[0].removeEventListener(L[1], L[2], L[3]); } catch (_) { /* noop */ } }
      listeners.length = 0;
      if (mql && !mql.addEventListener && mql.removeListener) { try { mql.removeListener(onReduced); } catch (_) { /* noop */ } }
      if (ro) { try { ro.disconnect(); } catch (_) { /* noop */ } ro = null; }
      if (io) { try { io.disconnect(); } catch (_) { /* noop */ } io = null; }
      if (renderer) { try { renderer.forceContextLoss(); } catch (_) { /* noop */ } }
      destroyGL();
      try { box.remove(); } catch (_) { /* noop */ }
      try { ROOT.removeAttribute('data-moss-state'); } catch (_) { /* noop */ }
      if (live === inst) live = null;
    }
    inst.dispose = dispose;

    // ----- boot -----
    try { initGL(); } catch (e) { warnOnce(e); }
    if (!glOK) toFallback();
    try { ROOT.setAttribute('data-moss-state', stateName); } catch (_) { /* noop */ }
    setOn(enabledNow); // reduced-motion / disabled / hidden paths are handled here

    const handle = {
      create: create, setState: setState, setEnabled: setEnabled, isEnabled: isEnabled, dispose: dispose
    };
    inst.handle = handle;
    inst.onState = onState;
    inst.setEnabled = setOn;
    return inst;
  }
})();
