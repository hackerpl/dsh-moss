/* Ordinary chat, transparent light layer over the unmodified camera artwork.
 * __MOSS_CHAT_OPTICS__.create(stage) -> { refresh, dispose }. The HUD owns
 * sizing and calls refresh after setting --moss-split in CSS pixels.
 * Three.js comes from the Client bundle's globalThis.__MOSS_THREE.
 */
(function () {
  'use strict';
  const G = globalThis;
  const T = G.__MOSS_THREE;
  let warned = false;

  const vertexShader = `
    varying vec2 vUv;
    void main() {
      vUv = vec2(uv.x, 1. - uv.y);
      gl_Position = vec4(position.xy, 0., 1.);
    }
  `;

  // Coordinates in the 1080-high artwork. The lens stays round even when
  // the left pane is cropped; the two rails follow the cut edge independently.
  const fragmentShader = `
    varying vec2 vUv;
    uniform vec2 uSize;
    uniform float uSplit, uPixel, uTime, uFocus, uBreath, uFlash, uSpin;
    const vec3 red = vec3(1., .085, .098);
    const vec3 warm = vec3(1., .91, .84);
    float bell(float x) { return exp(-x*x); }
    // Analytic coverage for marks narrower than a physical pixel.
    float line(float d, float width) {
      return clamp((.5*(width + uPixel) - abs(d))/uPixel, 0., min(width/uPixel, 1.));
    }
    float interval(float x, float lo, float hi) {
      return line(x - .5*(lo+hi), hi-lo);
    }
    float sector(float angle, float center, float width) {
      return line((mod(angle-center+45.,90.)-45.)*2.7, width*2.7);
    }

    // A pair of diametrically opposite lights with tapered trails.
    vec3 sweep(float angle, float radius, float r, float head, float dir) {
      float d = r-radius;
      float a = mod((head-angle)*dir + 90.,180.)-90.;
      float along = radians(a)*radius;
      float hot = bell(along/2.)*bell(d/1.4);
      float aura = bell(along/10.)*bell(d/6.);
      float tail = step(0.,a)*pow(max(0.,1.-a/44.),2.);
      return vec3(1.,.83,.7)*hot +
             vec3(1.,.25,.22)*(aura*.44 + tail*(line(d,2.)*.86 + bell(d/5.)*.27));
    }
    float echo(float r, float age) {
      float radius = 40. + age*(84. - 10.5*age);
      return line(r-radius,1.) * smoothstep(-.05,.03,age) * max(0.,1.-age/3.);
    }

    vec3 dial(vec2 p, float r) {
      float angle = degrees(atan(p.y,p.x));
      float turn = uTime*11.25 + uFocus*16.;
      vec3 c = vec3(0.);
      // Clockwise polished arcs and counter-rotating engraved scale.
      float cw = angle-turn, ccw = angle+turn;
      c += vec3(1.,.28,.24)*line(r-155.,2.5)*sector(cw,59.5,25.)*.9;
      c += warm*line(r-151.,.84)*sector(cw,45.5,59.)*.53;
      c += vec3(1.,.33,.31)*line(r-140.,.75)*sector(ccw,35.,52.)*.51;
      c += vec3(1.,.77,.68)*line(r-184.,.63)*sector(ccw,45.,54.)*.36;
      float tick = mod(ccw,90.);
      float major = 1.-step(1.5,abs(mod(tick+3.,15.)-7.5));
      float d = radians(mod(tick,3.)-1.5)*r;
      float mark = line(d,.85+.45*major)*interval(r-3.*uFocus,164.,167.+5.*major);
      c += vec3(1.,.89,.81)*mark*(.47+.31*major)*step(3.,tick)*step(tick,87.);

      // Fixed fiducials and 30 px focus brackets sliding towards the core.
      vec2 q = abs(p);
      float hi = max(q.x,q.y), lo = min(q.x,q.y);
      c += warm*line(lo,.95)*interval(hi,163.,202.)*.69;
      if (lo < 6.) c = mix(c,vec3(1.,.16,.17),interval(hi,168.+lo*7./6.,175.));
      float corner = 128. - 22.*uFocus;
      c += warm*line(hi-corner,1.3)*interval(lo,corner-30.,corner+.65)*.84;

      // The 8 s loop contains two focus cycles. The spokes turn halfway
      // around in those eight seconds; the inner sweep overtakes them.
      float spoke = mod(angle - 43.5 + .5*uSpin + 2.*uFocus + 90.,180.)-90.;
      c += vec3(1.,.41,.32)*line(radians(mod(spoke+6.5,13.)-6.5)*r,1.6)
           *interval(r,72.,86.)*step(abs(spoke),45.)*(.25+.28*uFocus);
      c += sweep(angle,190.,r,65.+uSpin,1.);
      c += sweep(angle,116.-10.*uFocus,r,90.-2.*uSpin,-1.);
      return c;
    }

    vec3 lens(vec2 p, float t) {
      float r = length(p);
      float power = .65*uBreath + uFlash;
      float core = 15.25 + 2.37*uBreath + 3.35*uFlash;
      vec3 c = vec3(1.)*smoothstep(-.5*uPixel,.5*uPixel,core-r);
      c += red*power*(.168*bell(r/164.) + .20*bell(r/81.));
      c += warm*(.07*uBreath + .24*uFlash)*bell(r/71.);
      float axis = bell(p.x/205.)*bell(p.y/(1.35+2.5*uFlash));
      c += warm*axis*(.085*uBreath + .49*uFlash);
      c += red*power*bell(p.x/250.)*bell(p.y/12.)*.12;
      if (r < 210.) {
        c += warm*(.64*echo(r,t-.7) + .52*echo(r,t-1.34));
        if (r > 68.) c += dial(p,r);
      }
      return c;
    }

    // Travel at constant speed along each bent metal seam. Parameter s
    // is distance along the rail including the diagonal section.
    vec3 rail(vec2 p, float bend, float run, float lengthPx, float progress) {
      if (progress <= 0. || progress >= 1.) return vec3(0.);
      float center = progress*lengthPx;
      float x = clamp(p.y-bend,0.,run);
      float s = p.y + .41421356*x;
      float d = p.x-x;
      if (x > 0. && x < run) { s += .70710678*d; d *= .70710678; }
      float a = s-center;
      float fade = pow(max(0.,sin(progress*3.141593)),.58);
      float light = bell(a/26.)*bell(d/24.)*.74;
      float stripe = bell(a/44.)*bell(d/2.)*.6*interval(s,0.,lengthPx);
      return fade*(red*light + warm*stripe);
    }
    void main() {
      vec2 xy = vUv*uSize;
      float t = mod(uTime,4.);
      vec2 p = xy - vec2(uSplit*.5-.45,438.7);
      vec3 c = vec3(0.);
      float x = xy.x-uSplit+815.;
      // Cropping on small windows can bring the metal edge into the dial.
      float edge = 733. + clamp(xy.y-106.,0.,43.) - clamp(xy.y-755.,0.,41.);
      if (x < edge && (dot(p,p) < 340.*340. || abs(p.y) < 36.)) c = lens(p,t);
      if (x > 700. && x < 850.) {
        c += rail(vec2(x-752.,xy.y-6.),91.,43.,289.81,(t-.38)/1.31);
        c += rail(vec2(x-754.,1016.-xy.y),214.,41.,463.98,(t-.68)/1.06);
      }
      c = min(c,vec3(1.));
      gl_FragColor = vec4(c,max(max(c.r,c.g),c.b));
    }
  `;

  function create(stage) {
    const root = stage.parentElement;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Match the boot eye and home ambience: animate even when Windows animation
    // effects are off unless __MOSS_RESPECT_REDUCED_MOTION__ opts back in.
    const reduced = () => G.__MOSS_RESPECT_REDUCED_MOTION__ === true && motion.matches;
    const events = new AbortController();
    const options = { signal: events.signal };
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:absolute;left:0;top:0;height:100%;z-index:2;pointer-events:none;mix-blend-mode:screen';
    const U = {
      uSize: { value: null }, uSplit: { value: 0 }, uPixel: { value: 1 },
      uTime: { value: 0 }, uFocus: { value: 0 }, uBreath: { value: 0 },
      uFlash: { value: 0 }, uSpin: { value: 0 }
    };
    let renderer, scene, camera, mesh;
    let raf = 0, start = 0, next = 0, stopped = false;

    function pause() {
      cancelAnimationFrame(raf);
      raf = 0;
      canvas.hidden = true;
      stage.removeAttribute('data-moss-motion');
      root.removeAttribute('data-moss-chat-motion');
    }

    function dispose(error) {
      if (stopped) return;
      stopped = true;
      events.abort();
      pause();
      canvas.remove();
      if (error && !warned) {
        warned = true;
        console.warn('[moss-chat-optics] Using static artwork', error);
      }
      try {
        mesh?.geometry.dispose();
        mesh?.material.dispose();
        renderer?.dispose();
        renderer?.forceContextLoss();
      } catch (_) {}
      renderer = scene = camera = mesh = null;
    }

    function init() {
      renderer = new T.WebGLRenderer({ canvas, alpha: true, depth: false,
        stencil: false, antialias: false, powerPreference: 'low-power' });
      renderer.debug.onShaderError = (gl, program, vert, frag) => {
        throw new Error(gl.getShaderInfoLog(vert) || gl.getShaderInfoLog(frag) || gl.getProgramInfoLog(program));
      };
      canvas.addEventListener('webglcontextlost', () => dispose(new Error('WebGL context lost')), options);
      scene = new T.Scene();
      camera = new T.OrthographicCamera(-1,1,1,-1,0,1);
      U.uSize.value = new T.Vector2();
      mesh = new T.Mesh(new T.PlaneGeometry(2,2), new T.ShaderMaterial({
        uniforms: U, vertexShader, fragmentShader, depthTest: false, depthWrite: false,
        blending: T.NoBlending
      }));
      mesh.frustumCulled = false;
      scene.add(mesh);
      stage.appendChild(canvas);
    }

    function frame(now) {
      try {
        if (stopped || document.hidden || !stage.isConnected) return pause();
        if (now >= next - 1) {
          const time = (now-start)*.001 % 8;
          const t = time % 4;
          const phase = t*Math.PI/2;
          const smooth = T.MathUtils.smoothstep;
          const pulse = (center, width) => Math.exp(-(((t-center)/width)**2));
          U.uTime.value = time;
          U.uSpin.value = time*45 + 19*Math.sin(phase);
          U.uFocus.value = smooth(t,.24,1.28) - smooth(t,2.69,3.87);
          U.uBreath.value = .5 - .5*Math.cos(phase);
          U.uFlash.value = pulse(1.34,.31) + .31*pulse(1.82,.15);
          renderer.render(scene,camera);
          next = Math.max(next+1000/30, now+12);
        }
        raf = requestAnimationFrame(frame);
      } catch (error) { dispose(error); }
    }

    function refresh() {
      if (stopped) return;
      try {
        const split = parseFloat(stage.style.getPropertyValue('--moss-split'));
        const height = stage.clientHeight;
        if (!T || !stage.isConnected || document.hidden || reduced() || !(split > 0)
            || height <= 0 || G.__MOSS_AMBIENCE__?.isEnabled?.() === false) {
          if (raf) pause();
          return;
        }
        if (!renderer) init();
        const k = height/1080;
        const width = split+35*k;
        const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(1400000/(width*height)));
        const w = Math.round(width*dpr), h = Math.round(height*dpr);
        U.uSplit.value = split/k;
        U.uSize.value.set(width/k,1080);
        U.uPixel.value = 1080/h;
        canvas.style.width = width+'px';
        if (canvas.width !== w || canvas.height !== h) renderer.setSize(w,h,false);
        if (!raf) {
          start = next = performance.now();
          frame(start);
          if (!raf) return;
          canvas.hidden = false;
          stage.setAttribute('data-moss-motion','');
          root.setAttribute('data-moss-chat-motion','');
        }
      } catch (error) { dispose(error); }
    }

    document.addEventListener('visibilitychange',refresh,options);
    motion.addEventListener('change',refresh,options);
    refresh();
    return { refresh, dispose };
  }

  G.__MOSS_CHAT_OPTICS__ = { create };
})();
