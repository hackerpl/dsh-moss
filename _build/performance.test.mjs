import assert from 'node:assert/strict';
import { test, before, after } from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright-core');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
});
after(async () => browser?.close());

async function openPage(t) {
  const page = await browser.newPage({ viewport: { width: 1150, height: 720 }, reducedMotion: 'no-preference' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => { await page.close(); assert.deepEqual(errors, []); });
  return page;
}

test('scheduler starts at the activation timestamp and excludes hidden time', () => {
  let now = 0, next, visibility;
  const document = {
    hidden: false,
    addEventListener(type, fn) { visibility = fn; },
    removeEventListener() { visibility = null; },
  };
  const context = {
    performance: { now: () => now }, document,
    window: { requestAnimationFrame(fn) { next = fn; return 1; }, cancelAnimationFrame() { next = null; } },
  };
  vm.runInNewContext(readFileSync('moss-ui/scheduler.src.js', 'utf8'), context);
  const scheduler = context.__MOSS_SCHEDULER__;
  const times = [];
  scheduler.add('test', { intervalMs: 33, active: false, fn: (_, dt) => times.push(dt) });
  now = 500;
  scheduler.setActive('test', true);
  next(now + 16);
  assert.deepEqual(times, []);
  next(now + 34);
  document.hidden = true;
  visibility();
  assert.equal(next, null);
  now += 8000;
  document.hidden = false;
  visibility();
  next(now + 16);
  next(now + 34);
  assert.deepEqual(times, [0.034, 0.034]);
  scheduler.dispose();
  assert.equal(visibility, null);
  assert.equal(next, null);
});

for (const outcome of ['ready', 'failed', 'replacement', 'retry']) {
  test('boot transition ' + outcome, async t => {
    const page = await openPage(t);
    await page.setContent('<div id="root"><div data-dsh-boot><div class="spinner" style="--dsh-boot-arc:80"></div></div></div>');
    await page.evaluate(() => { window.__MOSS_BOOT_MIN_MS__ = 0; });
    await page.addScriptTag({ path: 'Releases/boot/boot.js' });
    await page.evaluate(mode => {
      const api = window.__MOSS_BOOT__;
      window.phases = [];
      const report = api.report;
      api.report = data => { window.phases.push(data.phase); report(data); };
      const el = document.querySelector('[data-dsh-boot]');
      const failure = '<div class="failed">Failed to load plugins<div>test error</div></div>';
      if (mode === 'ready') el.remove();
      if (mode === 'failed') el.innerHTML = failure;
      if (mode === 'replacement') el.outerHTML = '<div data-dsh-boot>' + failure + '</div>';
      if (mode === 'retry') el.outerHTML = '<div data-dsh-boot>retry</div>';
    }, outcome);
    if (outcome === 'retry') {
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => window.phases.includes('ready')), false);
      await page.locator('[data-dsh-boot]').evaluate(el => el.remove());
    }
    await page.waitForSelector('[data-moss-boot]', { state: 'detached', timeout: 5000 });
    const failed = outcome === 'failed' || outcome === 'replacement';
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-moss-failed')), failed);
    assert.deepEqual(await page.evaluate(() => window.phases.filter(p => ['ready', 'failed'].includes(p))),
      [failed ? 'failed' : 'ready']);
  });
}

async function clientPage(t) {
  const page = await openPage(t);
  await page.setContent(`
    <style>body{margin:0}.sGmPkG_root{position:relative;width:100vw;height:100vh}.sGmPkG_body{padding-top:435px}</style>
    <div class="cZt04W_frame"><div class="sGmPkG_root" data-phase="hero">
      <div class="sGmPkG_body"><div class="sGmPkG_composerHero">
        <div class="rLvTMG_headline"><span>探索未至之境</span></div>
      </div></div>
    </div></div>`);
  await page.evaluate(() => {
    window.__ModuleLoader__ = { load(m) {
      window.mount = () => m.factory().apply({ effect(fn) { window.unmount = fn(); } });
    } };
    window.reset = () => { window.counts = { clock: 0, wave: 0, telemetry: 0, gl: 0, scans: 0 }; };
    window.reset();
    window.fetch = async () => {
      counts.telemetry++;
      return { ok: true, json: async () => ({ cpu: 21 }) };
    };
    const query = Document.prototype.querySelector;
    Document.prototype.querySelector = function (s) {
      if (s.includes('data-phase="hero"')) counts.scans++;
      return query.call(this, s);
    };
    const draw = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      counts.gl++;
      return draw.apply(this, args);
    };
    new MutationObserver(list => {
      for (const { target } of list) {
        if (target.matches('[data-moss-clock]')) counts.clock++;
        if (target.matches('.moss-wave path')) counts.wave++;
      }
    }).observe(document.body, { subtree: true, childList: true, attributeFilter: ['d'] });
    window.hide = value => {
      Object.defineProperty(document, 'hidden', { value, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    };
  });
  await page.addScriptTag({ path: 'Releases/client.js' });
  await page.evaluate(() => window.mount());
  return page;
}

test('hidden document and hidden status fields stop work, resume retains CSS animation phase', async t => {
  const page = await clientPage(t);
  await page.waitForFunction(() => counts.gl && counts.wave && counts.telemetry && counts.clock);
  await page.evaluate(() => {
    window.anim = document.getAnimations().find(a => a.animationName === 'moss-reticle-turn');
    hide(true);
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => reset());
  await page.waitForTimeout(2200);
  assert.deepEqual(await page.evaluate(() => counts), { gl: 0, clock: 0, wave: 0, telemetry: 0, scans: 0 });
  assert.equal(await page.evaluate(() => anim.playState), 'paused');
  await page.evaluate(() => hide(false));
  await page.waitForFunction(() => counts.gl && counts.wave && counts.telemetry && counts.clock);
  assert.equal(await page.evaluate(() => document.getAnimations().includes(anim) && anim.playState === 'running'), true);
  await page.setViewportSize({ width: 380, height: 720 });
  await page.waitForTimeout(300);
  await page.evaluate(() => reset());
  await page.waitForTimeout(2300);
  const counts = await page.evaluate(() => window.counts);
  assert.ok(counts.gl > 0);
  assert.equal(counts.wave + counts.telemetry + counts.clock, 0);
  await page.setViewportSize({ width: 1150, height: 720 });
  await page.waitForFunction(() => window.counts.wave && window.counts.clock && window.counts.telemetry);
});

test('streaming and scrolling inside a long chat do not rescan the shell per token', async t => {
  const page = await clientPage(t);
  await page.evaluate(() => {
    window.__MOSS_AMBIENCE__.setEnabled(false);
    const root = document.querySelector('.sGmPkG_root');
    root.dataset.phase = 'active';
    root.innerHTML = '<div class="sGmPkG_body"><div class="rUrhLW_frame" style="height:200px;overflow:auto">' +
      '<p>Message</p>'.repeat(1000) + '<span id="token"></span></div></div>';
  });
  await page.waitForSelector('[data-moss-chat]', { state: 'attached' });
  const result = await page.evaluate(async () => {
    const msg = document.querySelector('#token');
    const start = performance.now();
    reset();
    for (let i = 0; i < 200; i++) {
      msg.textContent = String(i);
      msg.parentNode.scrollTop = i * 120;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    return { ...counts, scrolled: msg.parentNode.scrollTop, elapsed: performance.now() - start };
  });
  assert.ok(result.scrolled > 0);
  // Allow the 900 ms reconciliation timer plus a pending navigation update.
  assert.ok(result.scans <= Math.ceil(result.elapsed / 900) + 1, JSON.stringify(result));
  assert.equal(result.telemetry + result.wave + result.clock, 0);
});

test('detached headlines are collectible and unmount restores host DOM', async t => {
  const page = await clientPage(t);
  await page.evaluate(() => {
    window.__MOSS_AMBIENCE__.setEnabled(false);
    window.refs = [];
  });
  for (let i = 0; i < 10; i++) {
    // An ElementHandle returned by waitForSelector would retain the old span.
    await page.waitForFunction(() => !!document.querySelector('[data-moss-rewritten]'));
    await page.evaluate(() => {
      const title = document.querySelector('.rLvTMG_headline');
      refs.push(new WeakRef(title.firstElementChild));
      title.innerHTML = '<span>探索未至之境</span>';
    });
  }
  await page.waitForFunction(() => !!document.querySelector('[data-moss-rewritten]'));
  const cd = await page.context().newCDPSession(page);
  await cd.send('HeapProfiler.collectGarbage');
  assert.equal(await page.evaluate(() => refs.filter(r => r.deref()).length), 0);
  await page.evaluate(() => {
    unmount();
    for (let i = 0; i < 5; i++) { mount(); unmount(); }
  });
  assert.equal(await page.locator('.rLvTMG_headline').innerText(), '探索未至之境');
  assert.equal(await page.locator('[data-moss-ui],[data-moss-skin],[data-moss-ambience],[data-moss-home],[data-moss-rewritten]').count(), 0);
  assert.equal(await page.evaluate(() => !!(window.__MOSS_SCHEDULER__ || window.__MOSS_THREE || window.__MOSS_GSAP)), false);
});
