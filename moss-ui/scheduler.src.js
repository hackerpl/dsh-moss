/* MOSS unified animation scheduler.
 * Shares a single requestAnimationFrame loop across main-UI animations while
 * letting each task keep its own update cadence. Automatically suspends when
 * document.hidden is true or when no tasks are active, and resets task deltas
 * on resume so animations never jump or run catch-up bursts.
 * Public contract: globalThis.__MOSS_SCHEDULER__ = { add, remove, setActive, wake, dispose }.
 */
(function () {
  'use strict';

  const G = globalThis;
  const DOC = document;
  const WIN = window;

  const tasks = new Map();
  let raf = 0;
  let disposed = false;

  function hasActive() {
    for (const task of tasks.values()) {
      if (task.active) return true;
    }
    return false;
  }

  function stopLoop() {
    if (raf) {
      WIN.cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function step(now) {
    raf = 0;
    if (disposed || DOC.hidden || !hasActive()) return;
    for (const task of tasks.values()) {
      if (!task.active) continue;
      const elapsed = now - task.lastRun;
      if (task.intervalMs <= 0 || elapsed >= task.intervalMs) {
        const dt = Math.min(Math.max(elapsed, 0) * 0.001, 0.08);
        task.lastRun = now;
        try { task.fn(now, dt); } catch (error) {
          if (task.onError) {
            try { task.onError(error); } catch (_) {}
          }
        }
      }
    }
    if (!disposed && !DOC.hidden && hasActive() && !raf) {
      raf = WIN.requestAnimationFrame(step);
    }
  }

  function ensureLoop() {
    if (disposed || DOC.hidden || raf || !hasActive()) return;
    raf = WIN.requestAnimationFrame(step);
  }

  function onVisibilityChange() {
    if (disposed) return;
    if (DOC.hidden) {
      stopLoop();
    } else {
      const now = performance.now();
      for (const task of tasks.values()) task.lastRun = now;
      ensureLoop();
    }
  }

  DOC.addEventListener('visibilitychange', onVisibilityChange, { passive: true });

  function add(id, opts) {
    if (disposed || !id || !opts || typeof opts.fn !== 'function') return;
    const intervalMs = typeof opts.intervalMs === 'number' && opts.intervalMs > 0 ? opts.intervalMs : 0;
    const active = opts.active !== false;
    const now = performance.now();
    tasks.set(id, {
      id,
      fn: opts.fn,
      onError: typeof opts.onError === 'function' ? opts.onError : null,
      intervalMs,
      active,
      lastRun: now,
    });
    if (active) ensureLoop();
  }

  function setActive(id, active, resetClock) {
    const task = tasks.get(id);
    if (!task || disposed) return;
    const next = !!active;
    if (task.active === next && !resetClock) return;
    task.active = next;
    if (next) {
      if (resetClock !== false) {
        task.lastRun = performance.now();
      }
      ensureLoop();
    } else if (!hasActive()) {
      stopLoop();
    }
  }

  function wake(id) {
    const task = tasks.get(id);
    if (!task || !task.active || disposed || DOC.hidden) return;
    task.lastRun = performance.now() - task.intervalMs;
    ensureLoop();
  }

  function remove(id) {
    if (!tasks.delete(id)) return;
    if (!hasActive()) stopLoop();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    stopLoop();
    tasks.clear();
    try { DOC.removeEventListener('visibilitychange', onVisibilityChange); } catch (_) {}
  }

  try { G.__MOSS_SCHEDULER__?.dispose?.(); } catch (_) {}
  G.__MOSS_SCHEDULER__ = { add, remove, setActive, wake, dispose };
})();
