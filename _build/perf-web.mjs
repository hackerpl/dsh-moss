// Run from the repository root against a disposable, local DSH web profile.
// Supply the path to the CLI launch log, never print its one-time link.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createTelemetryService } from './telemetry.src.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright-core');
const link = readFileSync(process.env.MOSS_WEB_LOG, 'utf8').match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)?.[0];
if (!link || new URL(link).hostname !== '127.0.0.1') throw Error('Expected a local DSH web launch log');
const clients = new Map([
  ['native', ''],
  ['git', execFileSync('git', ['show', (process.env.MOSS_BASE || 'aff7af3') + ':Releases/client.js'],
    { encoding: 'utf8', maxBuffer: 8e6 })],
  ['current', readFileSync('Releases/client.js', 'utf8')],
]);
if (process.env.MOSS_BEFORE) clients.set('before', readFileSync(process.env.MOSS_BEFORE, 'utf8'));
const priorService = process.env.MOSS_OLD_TELEMETRY
  ? (await import(pathToFileURL(process.env.MOSS_OLD_TELEMETRY))).createTelemetryService : createTelemetryService;

const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-background-networking', '--enable-unsafe-swiftshader'] });
try {
  const system = await browser.newBrowserCDPSession();
  const cpu = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo;
  const gpu = (await system.send('SystemInfo.getInfo')).gpu;
  console.log(JSON.stringify({ chrome: browser.version(), renderer: gpu.auxAttributes.glRenderer }));
  async function sample(name, round) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: 'no-preference' });
    const cd = await page.context().newCDPSession(page);
    const service = (name === 'before' ? priorService : createTelemetryService)();
    try {
      await cd.send('Performance.enable');
      let queries = 0;
      await page.route(new URL('/api/moss.telemetry', link).href, route => {
        ++queries;
        return route.fulfill({ json: service.snapshot() });
      });
      await page.goto(link, { waitUntil: 'domcontentloaded' });
      await page.locator('.sGmPkG_composerHero').waitFor();
      const next = page.getByRole('button', { name: '继续', exact: true });
      if (await next.isVisible()) await next.click();
      await page.waitForTimeout(1200);
      // A fresh profile opens the provider setup over the hero. Its full-screen
      // backdrop filter would measure an open modal instead of an idle home.
      const setup = page.locator('.FY41aW_root').filter({ hasText: '添加 API Key' });
      if (await setup.isVisible()) {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
        if (await setup.isVisible()) {
          await setup.evaluate(el => el.style.setProperty('display', 'none', 'important'));
          console.log(JSON.stringify({name, round, setupHidden: true}));
        }
      }
      if (await page.locator('.FY41aW_mask:visible').count()) throw Error('Unexpected modal over home');
      await page.evaluate(() => {
        const indexed = WebGL2RenderingContext.prototype.drawElements;
        window.frames = 0;
        // The field mesh draws a single indexed quad per ambience frame.
        WebGL2RenderingContext.prototype.drawElements = function (...args) {
          if (args[1] === 6 && this.canvas.hasAttribute('data-moss-ambience-gl')) ++window.frames;
          return indexed.apply(this, args);
        };
        const set = Element.prototype.setAttribute;
        window.waves = 0;
        Element.prototype.setAttribute = function (key, value) {
          if (key === 'd' && this.parentElement?.matches('.moss-wave')) ++window.waves;
          return set.call(this, key, value);
        };
      });
      if (clients.get(name)) {
        // Register a test effect on the live DSH DOM without editing the profile.
        await page.addScriptTag({ content: clients.get(name).replace('window.__ModuleLoader__.load({',
          '((m) => m.factory().apply({ effect(fn) { window.unmount = fn(); } }))({') });
        await page.waitForSelector('[data-moss-ambience-gl]:not([hidden])', { timeout: 8000 });
      }
      const metrics = async () => Object.fromEntries((await cd.send('Performance.getMetrics')).metrics.map(m => [m.name,m.value]));
      const measure = async (mode, ms) => {
        await page.waitForTimeout(1200);
        await cd.send('HeapProfiler.collectGarbage');
        const start = await metrics(), procs = await cpu();
        queries = 0;
        await page.evaluate(() => { window.frames = window.waves = 0; });
        await page.waitForTimeout(ms);
        const end = await metrics(), after = await cpu();
        const elapsed = end.Timestamp - start.Timestamp;
        const rate = type => +((after.filter(p => p.type === type).reduce((sum, p) =>
          sum + p.cpuTime - (procs.find(q => q.id === p.id)?.cpuTime ?? p.cpuTime), 0)) * 100 / elapsed).toFixed(2);
        const counts = await page.evaluate(() => ({ frames: window.frames, waves: window.waves }));
        if (mode === 'home' && name !== 'native' && !counts.frames) throw Error('Expected WebGL frames');
        console.log(JSON.stringify({round, name, mode, seconds: +elapsed.toFixed(2),
          rendererCPU: rate('renderer'), gpuProcessCPU: rate('GPU'),
          taskMsPerSec: +((end.TaskDuration-start.TaskDuration)*1000/elapsed).toFixed(2),
          heapMiB: +(start.JSHeapUsedSize / 1048576).toFixed(2), layouts: end.LayoutCount-start.LayoutCount,
          fps: +(counts.frames / elapsed).toFixed(2), waves: counts.waves, queries }));
      };
      await measure('home', 6500);
      if (round === 1) {
        await page.setViewportSize({ width: 380, height: 720 });
        await measure('narrow', 4500);
        await page.setViewportSize({ width: 1366, height: 768 });
        await page.waitForTimeout(1200);
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { value: true, configurable: true });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await measure('hidden-signal', 4500);
      }
      await page.evaluate(() => window.unmount?.());
    } finally {
      service.dispose();
      await page.close();
    }
  }
  const order = [...clients.keys()];
  for (let round = 1; round <= Number(process.env.ROUNDS || 2); round++) {
    for (const name of order) await sample(name, round);
    order.reverse();
  }
} finally {
  await browser.close();
}
