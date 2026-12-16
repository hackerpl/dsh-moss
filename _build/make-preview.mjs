// Build a standalone preview page that mimics the DSH boot sequence.
// Usage: node _build/make-preview.mjs   (after _build/build-boot.mjs)
// URL params: ?hold  -> never remove the boot root (steady-state shots)
//             ?fail  -> simulate the DSH failure card instead of readiness
//             ?early -> remove the boot root at 600ms (exercise the minimum hold)
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outFile = path.join(root, '_scratch', 'moss-eye', 'preview.html');
const pluginIndex = fs.readFileSync(path.join(root, 'botanic-moss', 'index.js'), 'utf8');

// Evaluate the plugin module with a fake context and capture the injected rows.
const rows = [];
const fn = new Function('captured', pluginIndex.replace(/^export\s+/gm, '') + '\napply({on:(e,cb)=>{if(e==="webserver/index-inject")cb(captured);}});');
fn(rows);
if (!rows.length) throw new Error('no injections captured');
const css = rows.find(r => r.kind === 'style')?.text || '';
const script = rows.find(r => r.kind === 'script')?.text || '';
if (!css || !script) throw new Error('missing style/script row');

const stockCss = `
@font-face{font-family:Montserrat;font-style:normal;font-weight:400;font-display:swap;src:local("Arial")}
._boot_so0he_3{--dsh-boot-label-primary:#0f1115;--dsh-boot-label-secondary:#61666b;--dsh-boot-label-tertiary:#81858c;--dsh-boot-border:rgb(0 0 0 / 10%);--dsh-boot-brand:#0f1115;height:100%;display:grid;place-items:center;background:var(--dsw-alias-bg-base,var(--dsh-boot-bg,Canvas))}
body[data-ds-dark-theme] ._boot_so0he_3{--dsh-boot-label-primary:#f9fafb;--dsh-boot-label-secondary:#cfd3d6;--dsh-boot-label-tertiary:#adb2b8;--dsh-boot-border:rgb(255 255 255 / 12%);--dsh-boot-brand:#f9fafb}
._card_so0he_24{display:flex;flex-direction:column;align-items:center;gap:16px}
._wordmark_so0he_31{font-size:16px;line-height:24px;font-weight:600;letter-spacing:.08em;color:var(--dsw-alias-label-primary,var(--dsh-boot-label-primary))}
._hint_so0he_39{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary,var(--dsh-boot-label-tertiary))}
._spinner_so0he_45{position:relative;width:20px;height:20px;border-radius:50%;border:2px solid var(--dsw-alias-border-l2,var(--dsh-boot-border));animation:_spin_so0he_45 .8s linear infinite}
._spinner_so0he_45:after{content:"";position:absolute;inset:-2px;border-radius:50%;background:conic-gradient(var(--dsw-alias-brand-primary,var(--dsh-boot-brand)) var(--dsh-boot-arc,72deg),transparent 0);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 0);mask:radial-gradient(farthest-side,transparent calc(100% - 2px),#000 0)}
@keyframes _spin_so0he_45{to{transform:rotate(360deg)}}
._failed_so0he_73{display:flex;flex-direction:column;align-items:center;gap:8px;color:#f9fafb;font-size:13px}
html,body,#root{height:100%;margin:0}
`;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>MOSS boot preview</title><style>${stockCss}</style><style>${css}</style></head>
<body data-ds-dark-theme><div id="root"><div class="_boot_so0he_3" data-dsh-boot=""><div class="_card_so0he_24"><div class="_wordmark_so0he_31">HARNESS</div><div class="_spinner_so0he_45" data-dsh-boot-spinner=""></div><div class="_hint_so0he_39">Loading plugins…</div></div></div></div>
<script>
// Minimal stand-ins for the DSH boot runtime so the status adapter has real events.
(function(){
  const NAMES = ['dsh-runtime','dsh-client-modules','dsh-client-store','dsh-settings','dsh-llm-deepseek','dsh-agent','dsh-client-ui-theme','dsh-client-ui-layout','dsh-session-store','dsh-workspace','dsh-client-ui-chat','dsh-plugin-manager'];
  const listeners = [];
  const loader = {
    manifest: {plugins: NAMES.map(n=>({name:n}))},
    on(ev, cb){ if(ev==='internal/status') listeners.push(cb); return ()=>{}; },
  };
  const emit = (fiber, prev) => { for (const fn of listeners.slice()) { try { fn(fiber, prev); } catch(e) { console.error('listener error', e); } } };
  const facade = {
    manifest: loader.manifest,
    entries: {
      start(l, m){
        return new Promise(res=>{
          let i = 0;
          const tick = () => {
            const name = NAMES[i];
            const fiber = {entry:{options:{name}}, state:1};
            emit(fiber, 0);                       // loading
            setTimeout(()=>{ fiber.state = 2; emit(fiber, 1); }, 90); // active
            // mirror DSH's own arc progress on the stock spinner
            const p = (i+1)/NAMES.length;
            const sp = document.querySelector('[data-dsh-boot-spinner]');
            if (sp) sp.style.setProperty('--dsh-boot-arc', (72+216*p)+'deg');
            i++;
            if (i < NAMES.length) setTimeout(tick, 180); else setTimeout(res, 120);
          };
          setTimeout(tick, 250);
        });
      },
    },
    prefetch(id){ return Promise.resolve(); },
  };
  globalThis.__ModuleLoader__ = { create(){ return facade; } };
  globalThis.__DSH_BOOT__ = {};
  globalThis.__PREVIEW_LOADER__ = loader;
})();
</script>
<script>
window.__errors = [];
window.addEventListener('error', e => { window.__errors.push(String(e.message)); document.title = 'JS ERROR: ' + e.message; console.error('PREVIEW ERROR', e.message); });
window.addEventListener('unhandledrejection', e => { window.__errors.push(String(e.reason)); document.title = 'REJECTION: ' + e.reason; console.error('PREVIEW REJECTION', e.reason); });
</script>
<script>${script}</script>
<script>
// Drive the boot like the real frontend does: create() then entries.start().
(function(){
  const params = new URLSearchParams(location.search);
  try {
    const n = globalThis.__ModuleLoader__.create({});
    n.entries.start(globalThis.__PREVIEW_LOADER__, n.manifest);
  } catch (e) { window.__errors.push('drive: ' + e.message); }
  if (params.has('fail')) {
    setTimeout(()=>{
      const card = document.querySelector('[data-dsh-boot] > div');
      if (card) card.outerHTML = '<div class="_failed_so0he_73"><div>Failed to load plugins</div><div>web boot: 1 required entry did not activate</div></div>';
    }, 1600);
  } else if (!params.has('hold')) {
    // Simulate readiness: the app removes the boot root once plugins are up.
    setTimeout(()=>{ const b=document.querySelector('[data-dsh-boot]'); if(b) b.remove(); }, 3200);
  }
  if (params.has('early')) {
    setTimeout(()=>{ const b=document.querySelector('[data-dsh-boot]'); if(b) b.remove(); }, 600);
  }
  setTimeout(()=>{
    const o = document.querySelector('[data-moss-boot]');
    window.__t1500 = {
      overlay: !!o,
      opacity: o ? getComputedStyle(o).opacity : null,
      zh: (document.querySelector('[data-moss-zh-text]')||{}).textContent || (document.body.innerText||'').slice(0, 80),
    };
  }, 1500);
  // Verification snapshot for --dump-dom runs.
  setTimeout(()=>{
    const api = globalThis.__MOSS_BOOT__;
    const overlay = document.querySelector('[data-moss-eye], [data-moss-boot-layer], [class*="moss"]');
    const bootOverlay = document.querySelector('[data-moss-boot]');
    const cs = bootOverlay ? getComputedStyle(bootOverlay) : null;
    const grid = document.querySelector('[data-moss-grid]');
    const canvases = document.querySelectorAll('canvas');
    let glOK = false;
    canvases.forEach(c => { try { if (c.getContext('webgl2') || c.getContext('webgl')) glOK = true; } catch(e){} });
    const report = {
      errors: window.__errors,
      eyeGlobal: typeof globalThis.__MOSS_EYE__,
      bootAPI: api ? Object.keys(api) : null,
      statusGlobal: typeof globalThis.__MOSS_STATUS__,
      overlayFound: !!overlay,
      canvasCount: canvases.length,
      webglOK: glOK,
      bootRootPresent: !!document.querySelector('[data-dsh-boot]'),
      overlayBg: cs ? cs.backgroundColor : null,
      overlayOpacity: cs ? cs.opacity : null,
      overlayMode: bootOverlay ? bootOverlay.getAttribute('data-moss-mode') : null,
      overlayState: bootOverlay ? bootOverlay.getAttribute('data-moss-state') : null,
      cornerVar: cs ? cs.getPropertyValue('--moss-corner-inset') : null,
      eyeVar: cs ? cs.getPropertyValue('--moss-eye-d') : null,
      overlayMatches: bootOverlay ? bootOverlay.matches('[data-moss-boot]') : null,
      overlayOuter: bootOverlay ? bootOverlay.outerHTML.slice(0, 160) : null,
      overlayRuleFound: (()=>{ for (const sh of document.styleSheets) { try { for (const r of sh.cssRules) if (r.selectorText === '[data-moss-boot]') return r.cssText.slice(0,160); } catch(e){} } return null; })(),
      overlayInline: bootOverlay ? bootOverlay.getAttribute('style') : null,
      cornerPos: (()=>{ const n=document.querySelector('[data-moss-corner="tl"]'); if(!n) return null; const s=getComputedStyle(n); return {top:s.top,left:s.left,right:s.right,bottom:s.bottom,pos:s.position,w:s.width,h:s.height}; })(),
      gridBg: grid ? getComputedStyle(grid).backgroundImage.slice(0, 90) : null,
      parts: (()=>{
        const out = {};
        for (const sel of ['[data-moss-corner="tl"]','[data-moss-cross="t"]','[data-moss-rings]','[data-moss-letter]','[data-moss-bottom]','[data-moss-gl]','[data-moss-name]']) {
          const n = document.querySelector(sel);
          if (!n) { out[sel] = 'MISSING'; continue; }
          const s = getComputedStyle(n); const r = n.getBoundingClientRect();
          out[sel] = {op:s.opacity, disp:s.display, vis:s.visibility, rect:[Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)], border:s.borderTopWidth, btc:s.borderTopColor, bts:s.borderTopStyle, inline:n.getAttribute('style'), stroke:s.stroke};
        }
        return out;
      })(),
      bootCardDisplay: (()=>{ const c=document.querySelector('[data-dsh-boot] > div'); return c ? getComputedStyle(c).display : null; })(),
      t1500: window.__t1500 || null,
      bodyText: (document.body.innerText||'').replace(/\\s+/g,' ').slice(0,400),
    };
    const pre = document.createElement('pre');
    pre.id = '__verify';
    pre.textContent = JSON.stringify(report, null, 1);
    if (params.has('verify')) {
      pre.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;margin:0;padding:10px;background:#000;color:#0f0;font:12px/1.4 monospace;max-width:700px;white-space:pre-wrap';
    } else {
      pre.style.display = 'none';
    }
    document.body.appendChild(pre);
    if (!window.__errors.length) document.title = 'VERIFY OK';
  }, 4200);
})();
</script>
</body></html>`;

fs.writeFileSync(outFile, html, 'utf8');
console.log('wrote', outFile, html.length, 'bytes; rows:', rows.map(r=>r.kind).join(','));
