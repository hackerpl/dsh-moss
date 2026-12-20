/* status.src.js — MOSS 550W real loading status linkage (classic script).
 * No imports/require/ESM; injected as an inline <script> once [data-dsh-boot]
 * exists but before plugin loading starts. Contract: __MOSS_STATUS__ = { start }.
 * Verified hooks: __ModuleLoader__.create -> facade n; n.manifest.plugins.length
 * = real total; n.prefetch(id) = immediate tier; n.entries.start(loader,
 * manifest) -> Cordis loader.on('internal/status'); Qk spinner
 * --dsh-boot-arc = 72+216*p (CSS-module class _spinner_so0he_45, no
 * [data-dsh-boot-spinner] attribute), failed card from page.fail(msg),
 * dispose removes root. On desktop the facade arrives with the late
 * IPC.boot injection rows, so a configurable accessor captures it.
 */
(function () {
  'use strict';

  const G = globalThis;
  const COALESCE_MS = 120, ARC_MIN = 72, ARC_SPAN = 216;
  // Candidate copy from plan §4; ORDER follows real events, not this table.
  const STAGES = {
    init: ['正在初始化系统…', 'INITIALIZING SYSTEM'],
    core: ['正在加载核心模块…', 'LOADING CORE MODULES'],
    config: ['正在读取配置文件…', 'READING CONFIGURATION'],
    plugins: ['正在加载插件…', 'LOADING PLUGINS'],
    workspace: ['正在初始化工作区…', 'INITIALIZING WORKSPACE'],
    session: ['正在恢复会话…', 'RESTORING SESSIONS'],
    model: ['正在连接模型服务…', 'CONNECTING MODEL SERVICE'],
    online: ['系统准备就绪', 'SYSTEM ONLINE']
  };
  // Qe/Bg in the frontend bundle: fiber.state -> name.
  const STATE_NAMES = ['pending', 'loading', 'active', 'failed', 'disposed', 'unloading'];

  let started = false, stopped = false, readyDone = false, failed = false;
  let warned = false, haveEvent = false, hadFirst = false, subscribed = false, sawRoot = false;
  let total = 0, stage = 'plugins', detail = '', arcProgress = 0;
  let timer = null, lastKey = '', failureHint = '';
  let rootObserver = null, bodyObserver = null, bootRoot = null;
  let spinnerEl = null, inspectHandle = null, inspectNeedsText = true;
  let capturedLoader = null;
  const disposers = [], active = new Set();

  function warnOnce(e) {
    if (warned) return; warned = true;
    try { console.warn('[MOSS status] degraded:', e); } catch (_) {}
  }
  function api() {
    const b = G.__MOSS_BOOT__;
    return b && typeof b === 'object' ? b : null;
  }
  function findRoot() {
    try { return document.querySelector('[data-dsh-boot]'); } catch (_) { return null; }
  }
  /* The shipped frontend uses a CSS-module spinner class and sets the arc on
     its inline style: --dsh-boot-arc. Scan candidate nodes for that property
     instead of relying on a hash-suffixed class or a stock attribute. */
  function bootArc(root) {
    if (spinnerEl && spinnerEl.isConnected) {
      try {
        const deg = parseFloat(spinnerEl.style.getPropertyValue('--dsh-boot-arc'));
        if (isFinite(deg)) return deg;
      } catch (_) {}
      spinnerEl = null;
    }
    let nodes = [];
    try { nodes = root.querySelectorAll('[style*="--dsh-boot-arc"], [class*="spinner"], [data-dsh-boot-spinner]'); }
    catch (_) { return NaN; }
    for (let i = 0; i < nodes.length; i++) {
      try {
        const deg = parseFloat(nodes[i].style.getPropertyValue('--dsh-boot-arc'));
        if (isFinite(deg)) { spinnerEl = nodes[i]; return deg; }
      } catch (_) {}
    }
    return NaN;
  }
  function clearTimer() {
    if (timer !== null) { try { clearTimeout(timer); } catch (_) {} timer = null; }
  }
  function shortId(name) {
    let s = String(name == null ? '' : name);
    const i = s.lastIndexOf('/');                 // @deepseek-ai/dsh-... -> dsh-...
    if (i >= 0) s = s.slice(i + 1);
    return s.length > 36 ? s.slice(0, 33) + '…' : s;
  }
  function shortText(s) {
    const t = String(s == null ? '' : s).split(/\r?\n/)[0].trim();
    return t.length > 80 ? t.slice(0, 77) + '…' : t;
  }

  // ---- real plugin id -> candidate stage (specific rules first) -----------
  function stageFor(name) {
    const id = String(name == null ? '' : name).toLowerCase();
    if (!id) return 'plugins';
    // session controller / projection / bootstrap / lifecycle
    if (/controller|projection|bootstrap|lifecycle|(^|-)dsh-runtime(-|$)/.test(id)) return 'init';
    // dsh-client-modules / dsh-client-store and core module facades
    if (/client-modules|client-store|client-loader|client-registry|core-modules?/.test(id)) return 'core';
    // config / settings / storage / preferences
    if (/config|settings?|storage|preference|profile|manifest/.test(id)) return 'config';
    // dsh-llm-* / dsh-agent-* / model providers / connectors
    if (/(^|-)llm(-|$)|(^|-)agent(-|$)|model|provider|connector/.test(id)) return 'model';
    // dsh-client-ui-* / workspace / renderer / layout / theme
    if (/client-ui|client-window|workspace|renderer|layout|sidebar|(^|-)ui(-|$)|theme/.test(id)) return 'workspace';
    // dsh-session-* / conversations / restore
    if (/session|conversation|history|restore|chat/.test(id)) return 'session';
    return 'plugins';
  }

  // ---- reporting / coalescing ---------------------------------------------
  function progressNow() {
    const real = (haveEvent && total > 0) ? active.size / total : 0;
    return Math.min(1, Math.max(0, real, arcProgress));
  }
  function phaseNow() {
    if (failed) return 'failed';
    if (readyDone) return 'ready';
    if (!haveEvent) return 'boot';
    return progressNow() >= 1 ? 'active' : 'loading';
  }
  // report() pulses the core itself; dedupe so bursts never repeat a stage.
  function emit(payload) {
    const b = api();
    if (!b || typeof b.report !== 'function') return;
    const key = [payload.phase, payload.zh, payload.en, payload.detail,
                 Math.round((payload.progress || 0) * 100)].join('|');
    if (key === lastKey) return;
    lastKey = key;
    try { b.report(payload); } catch (_) {}
  }
  function flush() {
    if (stopped || readyDone || failed) return;
    const copy = STAGES[stage] || STAGES.plugins;
    emit({ zh: copy[0], en: copy[1], progress: progressNow(),
           phase: phaseNow(), detail: detail });
  }
  function queue(immediate) {
    if (stopped || readyDone || failed) return;
    if (!hadFirst || immediate) {      // first event: text now, no animation wait
      hadFirst = true;
      clearTimer();
      flush();
      return;
    }
    if (timer !== null) return;        // newest state wins on flush
    timer = setTimeout(() => { timer = null; flush(); }, COALESCE_MS);
  }

  // ---- real event intake --------------------------------------------------
  function readTotal(manifest) {
    try {
      const n = manifest && manifest.plugins ? Number(manifest.plugins.length) : 0;
      if (isFinite(n) && n > 0) total = Math.floor(n);
    } catch (_) {}
  }
  function noteEvent(name, state) {
    if (!name || stopped || readyDone || failed) return;
    const id = String(name), st = state || 'loading';
    if (st === 'active') active.add(id);
    else if (st === 'disposed' || st === 'unloading' || st === 'failed') active.delete(id);
    haveEvent = true;
    stage = stageFor(id);
    detail = shortId(id);
    queue();
  }
  // Cordis emits (fiber, previousState); fiber.entry is the Cordis Entry with
  // options.name and fiber.state. Also accept a plain { entry } wrapper.
  function onStatus(a) {
    if (!a || (typeof a !== 'object' && typeof a !== 'function')) return;
    const entry = a.entry || a;
    const name = (entry && entry.options && entry.options.name) || (a.options && a.options.name);
    if (!name) return;
    const fiber = (entry && entry.fiber) || a.fiber || a;
    const raw = (fiber && fiber.state !== undefined) ? fiber.state : a.state;
    let st = typeof raw === 'number' ? STATE_NAMES[raw] : (typeof raw === 'string' ? raw : 'loading');
    if (typeof st !== 'string') st = 'loading';
    if (st === 'failed') {
      // Fibers may recover; the authoritative error is page.fail()'s card.
      failureHint = String(name);
      scheduleInspect(true);
    }
    noteEvent(name, st);
  }

  // ---- terminal transitions ----------------------------------------------
  function onFailure(msg) {
    if (failed || readyDone) return;
    failed = true;
    clearTimer();
    const real = String(msg || 'Failed to load plugins');
    lastKey = '';
    // Failure copy is not in the plan's candidate table; the real error goes
    // into detail (short) and unchanged into __MOSS_BOOT__.fail().
    emit({ zh: '启动失败', en: 'BOOT FAILED', progress: progressNow(),
           phase: 'failed', detail: shortText(real) });
    const b = api();
    if (b && typeof b.fail === 'function') { try { b.fail(real); } catch (_) {} }
    stop();
  }
  function finishReady() {
    if (readyDone || failed) return;          // ready() once, never after fail()
    readyDone = true;
    clearTimer();
    stage = 'online';
    detail = lastKey = '';
    emit({ zh: STAGES.online[0], en: STAGES.online[1], progress: 1,
           phase: 'ready', detail: '' });
    const b = api();
    if (b && typeof b.ready === 'function') { try { b.ready(); } catch (_) {} }
    stop();
  }

  // ---- DOM fallback -------------------------------------------------------
  // CSS-module classes are hash-suffixed (_failed_so0he_73), so match by the
  // word "failed" and fall back to the stock title text.
  function failureMessage(root) {
    let card = null;
    try { card = root.querySelector('[class*="failed"]'); } catch (_) {}
    if (!card) try { if (/Failed to load plugins/i.test(root.textContent || '')) card = root; } catch (_) {}
    if (!card) return null;
    const items = [];
    try {
      const nodes = card.querySelectorAll('div');
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i], s = el.children.length ? '' : String(el.textContent || '').trim();
        if (s && !/^Failed to load plugins$/i.test(s)) items.push(s);
      }
    } catch (_) {}
    if (items.length) return items[items.length - 1];   // real page.fail() text
    let text = '';
    try { text = String(card.textContent || '').replace(/Failed to load plugins/gi, '').trim(); } catch (_) {}
    return text || (failureHint ? 'plugin failed: ' + shortId(failureHint) : 'Failed to load plugins');
  }
  function appMounted() {
    try {
      const root = findRoot();
      const host = document.getElementById('root') ||
                   (bootRoot && bootRoot.parentElement) || (root && root.parentElement);
      if (!host || !host.children) return false;
      for (let i = 0; i < host.children.length; i++) {
        if (!host.children[i].hasAttribute('data-dsh-boot')) return true;
      }
      return false;
    } catch (_) { return false; }
  }
  function inspectBoot() {
    if (stopped || readyDone || failed) return;
    const root = findRoot();
    if (!root) { if (sawRoot) finishReady(); return; }
    if (inspectNeedsText) {
      inspectNeedsText = false;
      const msg = failureMessage(root);
      if (msg !== null) { onFailure(msg); return; }
    }
    try {
      const deg = bootArc(root);
      if (isFinite(deg)) {
        const p = Math.min(1, Math.max(0, (deg - ARC_MIN) / ARC_SPAN));
        if (p > arcProgress) { arcProgress = p; queue(); }
      }
    } catch (_) {}
    if (appMounted() && progressNow() >= 1) finishReady();
  }
  function scheduleInspect(checkText) {
    if (stopped || readyDone || failed) return;
    if (checkText) inspectNeedsText = true;
    if (inspectHandle !== null) return;
    const run = () => {
      inspectHandle = null;
      if (stopped || readyDone || failed) return;
      try { inspectBoot(); } catch (_) {}
    };
    inspectHandle = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : setTimeout(run, 16);
  }
  function attachRoot(root) {
    bootRoot = root; sawRoot = true; spinnerEl = null; inspectNeedsText = true;
    try {
      if (rootObserver) rootObserver.disconnect();
      rootObserver = new MutationObserver((mutations) => {
        let needsText = false;
        for (let i = 0; i < mutations.length; i++) {
          if (mutations[i].type === 'childList') { needsText = true; break; }
        }
        scheduleInspect(needsText);
      });
      rootObserver.observe(root, { subtree: true, attributes: true,
                                   attributeFilter: ['style'], childList: true });
    } catch (_) { rootObserver = null; }
  }
  function installDomFallback() {
    try {
      if (typeof MutationObserver !== 'function' || !document || !document.body) return;
      const root = findRoot();
      if (root) attachRoot(root);
      // Body observer also catches a late boot root, root removal and app mount.
      bodyObserver = new MutationObserver(() => {
        try {
          // DSH can replace the entire loading card with a failure card.
          // Rebind and inspect the replacement before declaring success.
          if (!bootRoot || !bootRoot.isConnected) {
            const found = findRoot();
            if (!found) { if (sawRoot) finishReady(); return; }
            attachRoot(found);
            inspectBoot();
            return;
          }
          scheduleInspect(true);
        } catch (_) {}
      });
      bodyObserver.observe(document.body, { childList: true, subtree: true });
      inspectBoot();
    } catch (_) {}
  }

  // ---- defensive hooks into DSH -------------------------------------------
  // Original called with the same this/arguments; its value returned unchanged;
  // all of OUR work isolated in try/catch. If the original throws, rethrow it
  // untouched so DSH startup semantics and its own error handling survive.
  function wrapFn(host, key, after) {
    try {
      if (!host || typeof host[key] !== 'function' || host[key].__moss) return;
      const original = host[key];
      const wrapped = function () {
        let out;
        try { out = original.apply(this, arguments); } catch (e) { throw e; }
        try { after.call(this, out, arguments); } catch (_) {}
        return out;
      };
      wrapped.__moss = true;
      host[key] = wrapped;
      disposers.push(() => { try { if (host[key] === wrapped) host[key] = original; } catch (_) {} });
    } catch (_) {}
  }
  function subscribeStatus(loader) {
    if (subscribed || !loader) return;
    // Cordis Loader service exposes .on directly (or via .ctx / .context).
    const candidates = [loader, loader.ctx, loader.context, loader.events];
    let host = null;
    for (let i = 0; i < candidates.length; i++) {
      if (candidates[i] && typeof candidates[i].on === 'function') { host = candidates[i]; break; }
    }
    if (!host) return;
    subscribed = true;
    try {
      const off = host.on('internal/status', (a) => { try { onStatus(a); } catch (_) {} });
      if (typeof off === 'function') disposers.push(() => { try { off(); } catch (_) {} });
    } catch (_) { subscribed = false; }
  }
  function captureFacade(n) {
    if (!n || (typeof n !== 'object' && typeof n !== 'function')) return;
    try { readTotal(n.manifest); } catch (_) {}
    try {
      if (n.entries && typeof n.entries.start === 'function') {
        wrapFn(n.entries, 'start', function (out, args) {
          subscribeStatus(args[0]);
          readTotal(args[1]);
        });
      }
      if (typeof n.prefetch === 'function') {
        wrapFn(n, 'prefetch', function (out, args) { noteEvent(args[0], 'loading'); });
      }
    } catch (_) {}
  }
  /* Desktop: our classic script runs at first paint, but window.__ModuleLoader__
     is created by the IPC.boot injection rows AFTER runtime.startup. Hook both
     the already-present case and the late assignment, then replay the queue
     and watch `load()` for real plugin ids (stage copy + detail). */
  function hookLoader(loader) {
    if (!loader || capturedLoader === loader) return;
    capturedLoader = loader;
    try {
      if (typeof loader.create === 'function') {
        wrapFn(loader, 'create', function (f) { captureFacade(f); });
      }
      if (typeof loader.load === 'function') {
        wrapFn(loader, 'load', function (out, args) {
          try { noteEvent(args[0] && args[0].id, 'loading'); } catch (_) {}
        });
        const pending = loader.pendingQueue;
        if (Array.isArray(pending)) {
          for (let i = 0; i < pending.length; i++) {
            try { noteEvent(pending[i] && pending[i].id, 'loading'); } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }
  function installLoaderHook() {
    try { if (G.__ModuleLoader__) { hookLoader(G.__ModuleLoader__); return; } }
    catch (_) {}
    const holder = { value: undefined };
    try {
      Object.defineProperty(G, '__ModuleLoader__', {
        configurable: true,
        get() { return holder.value; },
        set(v) { holder.value = v; hookLoader(v); },
      });
    } catch (_) { return; }
    // Restore a plain data property when the boot screen exits, so the facade
    // stays a normal global instead of an accessor owned by a disposed module.
    disposers.push(() => {
      try {
        const d = Object.getOwnPropertyDescriptor(G, '__ModuleLoader__');
        if (!d || typeof d.get !== 'function') return;
        Object.defineProperty(G, '__ModuleLoader__', {
          configurable: true, writable: true, enumerable: true, value: holder.value,
        });
      } catch (_) {}
    });
  }

  // ---- cleanup / public entry --------------------------------------------
  function stop() {
    if (stopped) return;
    stopped = true; clearTimer();
    spinnerEl = bootRoot = capturedLoader = null;
    active.clear();
    if (inspectHandle !== null) {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(inspectHandle);
      else clearTimeout(inspectHandle);
      inspectHandle = null;
    }
    const obs = [rootObserver, bodyObserver];
    rootObserver = bodyObserver = null;
    for (let i = 0; i < obs.length; i++) { try { if (obs[i]) obs[i].disconnect(); } catch (_) {} }
    for (let i = disposers.length - 1; i >= 0; i--) { try { disposers[i](); } catch (_) {} }
    disposers.length = 0;
  }
  function start() {
    if (started) return;
    started = true;
    if (!api()) warnOnce('__MOSS_BOOT__ is missing');
    try {
      installLoaderHook();
    } catch (_) {}
    installDomFallback();
  }

  G.__MOSS_STATUS__ = { start };
})();
