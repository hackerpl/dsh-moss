/* MOSS new-session optics. Classic script, uses globalThis.__MOSS_THREE.
 * __MOSS_AMBIENCE__.create() returns a persistent controller. The HUD calls
 * setHome(root, lens) on mount and setHome(null) on exit. setEnabled(),
 * isEnabled(), setState() and dispose() remain available to the host.
 * All positions are CSS pixels relative to the isolated conversation root.
 */
(function () {
  'use strict';
  const G = globalThis;
  const T = G.__MOSS_THREE;
  let current = null;
  let enabled = true;
  let warned = false;
  let state = 'idle';
  const speed = { idle: 1, input: 1.16, thinking: 1.28, generating: 1.5,
    executing: 1.35, completed: 1.1, error: .7 };
  try { enabled = localStorage.getItem('moss:ambience') !== '0'; } catch (_) {}

  function warnOnce(error) {
    if (warned) return;
    warned = true;
    try { console.warn('[moss-ambience]', error); } catch (_) {}
  }

  const uniforms = `
    uniform vec2 uSize, uPointer;
    uniform vec3 uEye;
    uniform float uTime, uDpr, uPulse;
    const float TAU = 6.2831853;
    const float INV_TAU = 0.15915494;
    vec4 toClip(vec2 p) {
      return vec4(p / uSize * vec2(2., -2.) + vec2(-1., 1.), 0., 1.);
    }
    vec4 light(vec3 rgb) {
      return vec4(rgb, max(max(rgb.r, rgb.g), rgb.b));
    }
  `;

  // Two counter-rotating scan heads, outward echo and grid contacts. The
  // existing CSS grid remains visible through the transparent drawing buffer.
  const fieldVertex = `
    varying vec2 vUv;
    void main() {
      vUv = vec2(uv.x, 1. - uv.y);
      gl_Position = vec4(position.xy, 0., 1.);
    }
  `;
  const fieldFragment = uniforms + `
    uniform vec2 uSweepP, uFlash, uBeatAmp, uGridSpan;
    uniform vec3 uEcho;
    uniform vec4 uEyeInvW;
    varying vec2 vUv;
    float glowInv(float x, float invWidth) {
      float d = x * invWidth;
      return 1. / (1. + d * d);
    }
    float sweep(float angle, float dist, float radius, float phase) {
      float tail = fract((phase - angle) * INV_TAU);
      float delta = dist - radius;
      float line = glowInv(delta, 1.0204082);
      return (line + .23 * glowInv(delta, .2))
           * (exp(-tail * 17.) + .9 * exp(-tail * 185.));
    }
    void main() {
      vec2 p = vUv * uSize;
      vec3 red = vec3(1., .045, .068);
      vec3 color = vec3(0.);

      // White-hot signals run in opposite directions along the etched grid.
      // Skip 55% of rows that never emit a signal.
      float row = floor((p.y - 14.5) * .03125 + .5);
      float seed = fract(row * .618034);
      float slot = fract(seed * 37.71);
      if (slot >= .55) {
        float line = p.y - 14.5 - row * 32.;
        float dir = sign(seed - .5);
        float travel = fract(uTime * (.105 + slot * .16) + seed * 17.);
        float x = (p.x - uGridSpan.x) * dir - (travel - .5) * uGridSpan.y;
        float contact = glowInv(x, .4347826) * glowInv(line, .6896552);
        float trace = glowInv(line, 1.3333333) * exp(-abs(x) * (x > 0. ? .28 : .018));
        float margin = smoothstep(.15, .40, abs(vUv.x - .5));
        color += (.15 + margin * .8)
          * (red * (.68 * trace + .13 * glowInv(line, .1666667) * glowInv(x, .0454545)) + vec3(1., .56, .37) * contact);
      }

      if (uEye.z > 0.) {
        float k = max(uEye.z, .25);
        vec2 d = p - uEye.xy;
        // mask = 1. - smoothstep(145., 222., d.y / k) is strictly 0 for d.y >= 222. * k.
        if (d.y < 222. * k) {
          float r = length(d);
          float angle = atan(d.y, d.x);
          float ring = sweep(angle, r, 153. * k, uSweepP.x) + .85 * sweep(-angle, r, 134. * k, uSweepP.y);
          float echo = glowInv(r - uEcho.x, uEcho.y) * uEcho.z;
          float flash = uFlash.y > 0. ? glowInv(r - uFlash.x, .25) * uFlash.y : 0.;
          float haze = glowInv(r - 135. * k, uEyeInvW.x) * uBeatAmp.x;
          float axis = glowInv(d.y, uEyeInvW.y) * glowInv(d.x, uEyeInvW.z);
          float mask = 1. - smoothstep(145., 222., d.y * uEyeInvW.w);
          color += mask * (red * (haze + echo + flash + axis * uBeatAmp.y)
                        + vec3(1., .155, .10) * ring);
        }
      }
      gl_FragColor = light(color);
    }
  `;

  // Each ribbon is a triangle strip. Its two vertices at a station share
  // the same wave and perspective, so even subpixel strands keep a soft edge.
  const strandVertex = uniforms + `
    varying vec3 vRay;
    void main() {
      float s = position.x;
      float side = sign(position.z);
      float id = abs(position.z) - 1.;
      float seed = fract(id * .618034 + side * .15);
      float depth = .68 + .32 * cos(id * 2.32 + uTime * .39);
      float t = uTime * (.85 + .34 * seed) + side * 1.9;
      float run = (side > 0. ? uSize.x - uEye.x : uEye.x) - 108. * uEye.z;
      float x = uEye.x + side * (108. * uEye.z + s * run);
      float wave = sin(s * 5.8 + t + id * .24) * (.6 + .4 * depth)
                 + .32 * sin(s * 10.4 - 1.5 * t + id * .38);
      float width = min(84. * uEye.z, .16 * run);
      float spread = smoothstep(0., .58, s);
      float y = uEye.y + spread * (width * wave + depth * uPointer.y * 28.);
      x += uPointer.x * 14. * sin(s * 3.14) * depth;
      float pixel = 1. / uDpr;
      vRay = vec3(s, position.y, seed);
      gl_Position = toClip(vec2(x, y + position.y * (3. + pixel)));
    }
  `;
  const strandFragment = uniforms + `
    varying vec3 vRay;
    void main() {
      float s = vRay.x;
      float d = abs(vRay.y);
      float seed = vRay.z;
      float head = fract(s + uTime * (.32 + .20 * seed) + seed * 11.) - .2;
      float train = exp(-abs(head) * (head > 0. ? 19. : 240.));
      float spark = exp(-abs(head) * 180.);
      float fade = smoothstep(.045, .27, s) * (1. - smoothstep(.76, 1., s));
      // Integrate the narrow core over a pixel as a strand changes slope.
      float footprint = fwidth(vRay.y);
      float variance = .012 + .16 * footprint * footprint;
      float line = sqrt(.012 / variance) * exp(-d * d / variance);
      float bloom = exp(-d * d * 4.);
      vec3 beam = vec3(1., .048, .062) * (line + .13 * bloom)
                * (.12 + seed * .14 + .88 * train);
      beam += vec3(1., .64, .40) * spark * (line + bloom * .46);
      gl_FragColor = light(beam * fade);
    }
  `;

  // The nearer motes drift faster and have more pointer parallax.
  const dustVertex = uniforms + `
    varying vec3 vTint;
    void main() {
      float z = position.z;
      float phase = position.x * 79. + position.y * 59.;
      vec2 p = position.xy * uSize;
      p.y -= uTime * (6. + 23. * z);
      p.x += 21. * sin(.62 * uTime + phase) + uTime * (z - .5) * 12.;
      p += uPointer * (6. + 32. * z * z);
      p = mod(p + 8., uSize + 16.) - 8.;
      float edge = smoothstep(.11, .4, abs(p.x / uSize.x - .5));
      float twinkle = .55 + .45 * sin(phase + uTime * (1.1 + z));
      vTint = mix(vec3(1., .095, .06), vec3(.72, .82, .98), step(.73, fract(phase)))
            * (.18 + .7 * twinkle) * (.26 + .74 * edge) * (.32 + .68 * z);
      gl_Position = toClip(p);
      gl_PointSize = (4. + z * z * 9.) * uDpr;
    }
  `;
  const dustFragment = uniforms + `
    varying vec3 vTint;
    void main() {
      vec2 p = gl_PointCoord - .5;
      float d = dot(p, p);
      if (d > .35) discard;
      gl_FragColor = light(vTint * (exp(-d * 170.) + .27 * exp(-d * 19.)));
    }
  `;

  function makeStrands() {
    const vertices = [];
    const indices = [];
    const steps = 112;
    for (const side of [-1, 1]) {
      for (let id = 1; id <= 15; id++) {
        for (let i = 0; i <= steps; i++) {
          const v = vertices.length / 3;
          vertices.push(i / steps, -1, side * id, i / steps, 1, side * id);
          if (i) indices.push(v - 2, v - 1, v, v, v - 1, v + 1);
        }
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
    geo.setIndex(indices);
    return geo;
  }

  function makeDust() {
    const points = new Float32Array(3 * 440);
    for (let i = 0; i < points.length; i++) points[i] = Math.random();
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(points, 3));
    return geo;
  }

  function mount(root, lens) {
    const box = document.createElement('div');
    box.setAttribute('data-moss-ambience', '');
    box.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('data-moss-ambience-gl', '');
    box.appendChild(canvas);
    root.appendChild(box);

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // The user explicitly requested ambient motion even with Windows animation
    // effects off. The existing MOSS accessibility override and off switch win.
    const reduced = () => G.__MOSS_RESPECT_REDUCED_MOTION__ === true && motion.matches;
    const listeners = new AbortController();
    const listen = (target, event, fn) => target.addEventListener(event, fn, {
      passive: true, signal: listeners.signal
    });
    let observer, visibility, renderer, scene, camera, rays, dust, U, bounds;
    let raf = 0, running = false, visible = true, disposed = false, failed = false;
    let time = 0, lastFrame = 0, pulse = 0, velocity = 1, tx = 0, ty = 0;
    let initialized = false;
    const sched = G.__MOSS_SCHEDULER__;
    const useSched = !!(sched && typeof sched.add === 'function');
    const TASK_ID = 'ambience-gl';
    const FRAME_MS = 1000 / 30 - 1;
    const active = () => !disposed && enabled && !document.hidden && visible
      && root.isConnected && bounds?.width > 0 && bounds?.height > 0;

    function stopLoop() {
      running = false;
      if (useSched) sched.setActive(TASK_ID, false);
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
    }

    function release() {
      stopLoop();
      if (useSched) sched.remove(TASK_ID);
      if (scene) {
        for (const obj of scene.children) {
          obj.geometry.dispose();
          obj.material.dispose();
        }
        scene.clear();
      }
      if (renderer) {
        renderer.dispose();
        renderer.forceContextLoss();
      }
      renderer = scene = camera = rays = dust = U = null;
    }

    function fallback(error) {
      if (disposed || failed) return;
      failed = true;
      warnOnce(error);
      try { release(); } catch (_) {}
      canvas.hidden = true;
      box.setAttribute('data-moss-fallback', '');
    }

    function init() {
      renderer = new T.WebGLRenderer({ canvas, alpha: true, depth: false,
        stencil: false, antialias: false, powerPreference: 'low-power' });
      renderer.setClearColor(0, 0);
      renderer.debug.onShaderError = (gl, program, vert, frag) => {
        throw new Error(gl.getShaderInfoLog(vert) || gl.getShaderInfoLog(frag) || gl.getProgramInfoLog(program));
      };
      scene = new T.Scene();
      scene.matrixWorldAutoUpdate = false;
      camera = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      camera.matrixAutoUpdate = false;
      camera.updateMatrixWorld();
      U = {
        uSize: { value: new T.Vector2() }, uEye: { value: new T.Vector3() },
        uPointer: { value: new T.Vector2() }, uTime: { value: time },
        uDpr: { value: 1 }, uPulse: { value: pulse },
        uSweepP: { value: new T.Vector2() }, uFlash: { value: new T.Vector2() },
        uBeatAmp: { value: new T.Vector2() }, uGridSpan: { value: new T.Vector2() },
        uEcho: { value: new T.Vector3() }, uEyeInvW: { value: new T.Vector4() },
      };
      function add(Kind, geometry, vertexShader, fragmentShader) {
        const material = new T.ShaderMaterial({
          uniforms: U, vertexShader, fragmentShader, depthTest: false, depthWrite: false,
          transparent: true, blending: T.AdditiveBlending, premultipliedAlpha: true,
          side: T.DoubleSide, forceSinglePass: true
        });
        const obj = new Kind(geometry, material);
        obj.frustumCulled = false; // vertices are projected entirely by the shader
        obj.matrixAutoUpdate = false;
        scene.add(obj);
        return obj;
      }
      add(T.Mesh, new T.PlaneGeometry(2, 2), fieldVertex, fieldFragment);
      rays = add(T.Mesh, makeStrands(), strandVertex, strandFragment);
      dust = add(T.Points, makeDust(), dustVertex, dustFragment);
      if (useSched) {
        sched.add(TASK_ID, {
          intervalMs: FRAME_MS,
          active: false,
          fn: (now, dt) => renderStep(now, dt),
          onError: (err) => fallback(err),
        });
      }
    }

    function updateFieldUniforms() {
      const k = Math.max(U.uEye.value.z, 0.25);
      const t = time;
      const beat = 0.5 + 0.5 * Math.cos(t * 2.55);
      const wave = (t * 0.305 + 0.08) % 1;
      const wNorm = wave < 0 ? wave + 1 : wave;
      const sEdge = wNorm <= 0 ? 0 : (wNorm >= 0.12 ? 1 : (wNorm / 0.12) * (wNorm / 0.12) * (3 - 2 * (wNorm / 0.12)));
      U.uSweepP.value.set(1.08 * t, 0.79 * t - 1.7);
      U.uEcho.value.set((136 + wNorm * 322) * k, 1 / (1.5 + 2.5 * wNorm), 0.19 * (1 - wNorm) * sEdge);
      U.uFlash.value.set((134 + 380 * pulse) * k, pulse >= 1 ? 0 : 0.62 * (1 - pulse));
      U.uBeatAmp.value.set(0.075 + 0.08 * beat, 0.15 + 0.14 * beat);
      const invK = 1 / k;
      const w = U.uSize.value.x;
      U.uEyeInvW.value.set(invK / 62, invK / 16, w > 0 ? 1 / (w * 0.29) : 0, invK);
    }

    function renderStep(now, dt) {
      if (!active() || !renderer || reduced()) {
        stopLoop();
        return;
      }
      lastFrame = now;
      velocity += (speed[state] - velocity) * (1 - Math.exp(-dt * 4));
      time += dt * velocity;
      pulse = Math.min(1, pulse + dt / 1.2);
      U.uTime.value = time;
      U.uPulse.value = pulse;
      const p = U.uPointer.value;
      const ease = 1 - Math.exp(-dt * 5);
      p.x += (tx - p.x) * ease;
      p.y += (ty - p.y) * ease;
      updateFieldUniforms();
      renderer.render(scene, camera);
    }

    function frame(now) {
      raf = 0;
      if (!active() || !renderer || reduced()) return;
      try {
        const ms = now - lastFrame;
        if (ms >= FRAME_MS) {
          renderStep(now, Math.min(ms * 0.001, 0.08));
        }
        raf = requestAnimationFrame(frame);
      } catch (error) { fallback(error); }
    }

    function refresh() {
      if (disposed) return;
      try {
        // Retain CSS animation objects and the last rendered frame during suspension.
        const paused = document.hidden || !visible;
        if (paused) {
          stopLoop();
          root.toggleAttribute('data-moss-paused', true);
          return;
        }
        // Batch layout reads before any DOM writes to avoid forced synchronous reflow.
        const nextBounds = box.getBoundingClientRect();
        const rect = lens.getBoundingClientRect();
        bounds = nextBounds;
        const animate = active() && !reduced();
        root.removeAttribute('data-moss-paused');
        root.toggleAttribute('data-moss-motion', !!animate);
        if (!animate) {
          stopLoop();
          canvas.hidden = true;
          return;
        }
        if (failed) return;
        if (!renderer) init();
        const { width: w, height: h } = bounds;
        // The SVG's axis is at (0,0) in its -320 -174 640 378 viewBox.
        const k = rect.width / 640;
        rays.visible = k > 0;
        U.uEye.value.set(rect.left + rect.width / 2 - bounds.left,
          rect.top + 174 * k - bounds.top, k);
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(1600000 / (w * h)));
        if (U.uSize.value.x !== w || U.uSize.value.y !== h || U.uDpr.value !== dpr) {
          U.uDpr.value = dpr;
          U.uSize.value.set(w, h);
          U.uGridSpan.value.set(w * 0.5, w + 280);
          renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false);
          dust.geometry.setDrawRange(0, Math.min(440, Math.round(w * h / 3000)));
        }
        canvas.hidden = false;
        if (!running) {
          running = true;
          const now = performance.now();
          renderStep(now, initialized ? 0 : 0.034);
          initialized = true;
          if (useSched) sched.setActive(TASK_ID, true);
          else if (!raf) { lastFrame = now; raf = requestAnimationFrame(frame); }
        }
      } catch (error) { fallback(error); }
    }

    function dispose() {
      disposed = true;
      listeners.abort();
      observer?.disconnect();
      visibility?.disconnect();
      root.removeAttribute('data-moss-motion');
      root.removeAttribute('data-moss-paused');
      box.remove();
      release();
    }

    try {
      listen(root, 'pointermove', e => {
        if (!running || !bounds || !bounds.width || !bounds.height) return;
        tx = (e.clientX - bounds.left) / bounds.width * 2 - 1;
        ty = (e.clientY - bounds.top) / bounds.height * 2 - 1;
      });
      listen(root, 'pointerleave', () => { tx = ty = 0; });
      listen(root, 'pointerdown', () => { pulse = 0; });
      listen(document, 'visibilitychange', refresh);
      listen(window, 'resize', refresh);
      listen(motion, 'change', refresh);
      listen(canvas, 'webglcontextlost', () => fallback(new Error('WebGL context lost')));
      observer = new ResizeObserver(refresh);
      observer.observe(box);
      observer.observe(lens);
      observer.observe(lens.parentElement);
      visibility = new IntersectionObserver(entries => {
        visible = entries[entries.length - 1].isIntersecting;
        refresh();
      });
      visibility.observe(box);
      refresh();
    } catch (error) {
      fallback(error);
      refresh();
    }
    return { root, lens, box, refresh, dispose };
  }

  function detach() {
    const old = current;
    current = null;
    try { old?.dispose(); } catch (error) { warnOnce(error); }
  }

  function setHome(root, lens) {
    if (current && current.root === root && current.lens === lens && current.box.isConnected) return;
    detach();
    if (!root || !lens) return;
    try { current = mount(root, lens); } catch (error) { warnOnce(error); }
  }

  function setEnabled(value = true) {
    enabled = !!value;
    try { localStorage.setItem('moss:ambience', enabled ? '1' : '0'); } catch (_) {}
    current?.refresh();
    return enabled;
  }

  let completion;
  function setState(name) {
    if (!Object.hasOwn(speed, name)) return;
    clearTimeout(completion);
    state = name;
    try { document.documentElement.setAttribute('data-moss-state', state); } catch (_) {}
    if (state === 'completed') completion = setTimeout(() => setState('idle'), 2900);
  }

  function dispose() {
    clearTimeout(completion);
    detach();
    try { document.documentElement.removeAttribute('data-moss-state'); } catch (_) {}
  }

  try { G.__MOSS_AMBIENCE__?.dispose?.(); } catch (_) {}
  const api = { create: () => api, setHome, setEnabled, isEnabled: () => enabled, setState, dispose };
  G.__MOSS_AMBIENCE__ = api;
})();
