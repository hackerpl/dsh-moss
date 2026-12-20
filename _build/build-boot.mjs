/**
 * Build the two separate halves of @hackerpl/dsh-moss:
 *
 *   boot  -> Releases/boot/{head.html,boot.js} + Releases/desktop-patch.js
 *            The MOSS 550W mechanical-eye loading screen only. The Host plugin
 *            installs/removes this Desktop-only patch as it is enabled/disabled.
 *
 *   UI    -> Releases/index.js + Releases/client.js
 *            index.js is the Host half and owns ONLY the Desktop boot-patch
 *            lifecycle. client.js is a real DSH Client module: the main-UI
 *            theme CSS, WebGL ambience and HUD are mounted in its apply() and
 *            cleaned up on disposal, so DSH's live plugin graph follows the
 *            plugin's enabled/disabled state without touching app.asar.
 *
 * Sources: _scratch/moss-eye/{eye.src.js,eye.css,status.src.js},
 *          moss-ui/{ambience.src.js,hud.src.js,*.css,chat-*},
 *          design/MOSS-550W-V2.svg (decoration layers only),
 *          _build/desktop-patch.src.mjs (copied verbatim to Releases).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chatArt } from './chat-art.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC = path.join(ROOT, '_scratch', 'moss-eye');
const UI = path.join(ROOT, 'moss-ui');
const OUT = path.join(ROOT, 'Releases');
function read(file) {
  // Shared volumes can return a zero-padded final block past the file's EOF.
  // Never embed that padding in a CSS string or silently truncate a source.
  const size = fs.statSync(file).size;
  const data = fs.readFileSync(file);
  if (data.length < size || data.subarray(size).some(byte => byte !== 0)
      || data.subarray(0, size).includes(0) || fs.statSync(file).size !== size) {
    throw new Error(`[moss-build] invalid or incomplete text read: ${file}`);
  }
  return data.toString('utf8', 0, size);
}

const eyeCss = read(path.join(SRC, 'eye.css'));
const themeCss = [
  ...['theme', 'rails', 'pages', 'overlays', 'analytics'].map(name => read(path.join(UI, name + '.css'))),
  chatArt(read(path.join(ROOT, 'design', 'MOSS-550W-V2.svg'))),
  read(path.join(UI, 'chat.css')),
  read(path.join(UI, 'chat-controls.css')),
  read(path.join(UI, 'chat-messages.css')),
  read(path.join(UI, 'views.css')),
].join('\n');
const eye = read(path.join(SRC, 'eye.src.js'));
const status = read(path.join(SRC, 'status.src.js'));
const scheduler = read(path.join(UI, 'scheduler.src.js'));
const ambience = read(path.join(UI, 'ambience.src.js'));
const optics = read(path.join(UI, 'chat-optics.src.js'));
const hud = read(path.join(UI, 'hud.src.js'));

const bootGlue = `
/* integration glue (lead): mount the eye, then start real-status reporting */
(() => {
  try {
    const eye = globalThis.__MOSS_EYE__;
    if (!eye || typeof eye.create !== 'function') {
      console.warn('[moss-boot] eye engine missing');
      return;
    }
    /* The patched Desktop document loads this bundle once before plugins.
       Never mount a second eye when plugin rows arrive later. */
    if (globalThis.__MOSS_BOOT__ && typeof globalThis.__MOSS_BOOT__.report === 'function') return;
    const root = document.getElementById('root') || document.body;
    const api = eye.create(root);
    globalThis.__MOSS_BOOT__ = api;
    if (!api || typeof api.report !== 'function') {
      console.warn('[moss-boot] eye API incomplete');
      return;
    }
    globalThis.__MOSS_STATUS__?.start?.();
  } catch (e) {
    console.warn('[moss-boot] init failed', e);
  }
})();
`;

const uiGlue = `
/* main-UI layer (lead): background + HUD live past the boot screen.
   The Client module owns this bundle's lifetime through ctx.effect(): the
   graph unloads it on disable and mounts it again on enable. */
(() => {
  try {
    globalThis.__MOSS_AMBIENCE__?.create?.();
    globalThis.__MOSS_HUD__?.create?.();
  } catch (e) {
    console.warn('[moss-ui] init failed', e);
  }
})();
`;

async function bundleVisuals(entry, sourcefile, boot = false) {
  // Export only the primitives used by the two classic-script engines.
  const primitives = [
    'AdditiveBlending', 'Mesh', 'OrthographicCamera', 'PlaneGeometry',
    'Scene', 'ShaderMaterial', 'Vector2', 'WebGLRenderer',
  ];
  if (!boot) primitives.push('BufferAttribute', 'BufferGeometry', 'DoubleSide',
    'Float32BufferAttribute', 'MathUtils', 'NoBlending', 'Points', 'Vector3', 'Vector4');
  const names = primitives.join(', ');
  const result = await build({
    stdin: {
      contents: [
        `import { ${names} } from 'three';`,
        boot ? `import { gsap } from 'gsap';` : '',
        `const previousThree = globalThis.__MOSS_THREE;`,
        boot ? `const previousGsap = globalThis.__MOSS_GSAP;` : '',
        'try {',
        `globalThis.__MOSS_THREE = { ${names} };`,
        boot ? 'globalThis.__MOSS_GSAP = gsap;' : '',
        entry,
        '} finally {',
        'globalThis.__MOSS_THREE = previousThree;',
        boot ? 'globalThis.__MOSS_GSAP = previousGsap;' : '',
        '}',
      ].join('\n'),
      resolveDir: path.join(ROOT, '_build'),
      sourcefile,
      loader: 'js',
    },
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: ['es2020'],
    minify: true,
    legalComments: 'eof',
    write: false,
    logLevel: 'warning',
  });
  return result.outputFiles[0].text;
}

function assertSafe(label, text) {
  if (text.includes('</script')) throw new Error(`[moss-build] ${label} contains a literal </script sequence`);
  if (text.includes('</style')) throw new Error(`[moss-build] ${label} contains a literal </style sequence`);
}

// ---- boot-only bundle (the only payload that goes anywhere near app.asar) ----
const bootScript = await bundleVisuals([eye, status, bootGlue].join('\n'), 'moss-eye-entry.js', true);
assertSafe('eye.css', eyeCss);
assertSafe('boot.js', bootScript);
if (!bootScript.includes('__MOSS_EYE__') || !bootScript.includes('__MOSS_STATUS__')) {
  throw new Error('[moss-build] boot.js missing eye/status modules');
}
for (const forbidden of ['__MOSS_HUD__', '__MOSS_AMBIENCE__', '__MOSS_CHAT_OPTICS__', '__MOSS_SCHEDULER__', 'moss-stage-hud']) {
  if (bootScript.includes(forbidden)) throw new Error(`[moss-build] boot.js unexpectedly contains ${forbidden}`);
}

const bootHead = [
  '<style data-moss-head="1">',
  eyeCss,
  /* Override loadingStyle()'s #fff so the very first paint is MOSS dark,
     scoped to the boot phase only (root empty / stock boot card present). */
  'html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: dark; background: #0b0c0e !important; }',
  'body:has(#root:empty), body:has([data-dsh-boot]) { background: #0b0c0e !important; }',
  '</style>',
  '<script defer src="/assets/moss-boot.js"></script>',
  '',
].join('\n');

// ---- main-UI bundle: a real DSH Client module, never baked into app.asar ----
const uiScript = await bundleVisuals([scheduler, ambience, optics, hud, uiGlue].join('\n'), 'moss-ui-entry.js');
assertSafe('theme.css', themeCss);
assertSafe('ui.js', uiScript);
if (!uiScript.includes('__MOSS_HUD__') || !uiScript.includes('__MOSS_AMBIENCE__') || !uiScript.includes('__MOSS_CHAT_OPTICS__') || !uiScript.includes('__MOSS_SCHEDULER__')) {
  throw new Error('[moss-build] UI bundle missing HUD/ambience/chat/scheduler modules');
}
for (const forbidden of ['__MOSS_EYE__', '__MOSS_BOOT__']) {
  if (uiScript.includes(forbidden)) throw new Error(`[moss-build] UI bundle unexpectedly contains ${forbidden}`);
}

/* DSH's Client module system owns lazy factories. Returning a Cordis plugin
   whose apply() registers one effect gives us both live enable (mount into the
   already-open page) and live disable (dispose HUD/ambience, remove our style).
   The UI bundle itself remains a self-contained classic script. */
const clientScript = [
  '/**',
  ' * @hackerpl/dsh-moss — Web Client half (generated by _build/build-boot.mjs).',
  ' * Registered as a real DSH Client module; never injected into app.asar.',
  ' */',
  'window.__ModuleLoader__.load({',
  "  id: '@hackerpl/dsh-moss',",
  '  factory() {',
  '    return {',
  '      apply(ctx) {',
  '        ctx.effect(() => {',
  '          const style = document.createElement("style");',
  '          style.setAttribute("data-moss-ui", "1");',
  '          style.textContent = ' + JSON.stringify(themeCss) + ';',
  '          document.head.appendChild(style);',
  '          const G = globalThis;',
  '          try {',
  uiScript,
  '          } catch (error) {',
  '            console.warn("[moss-ui] client apply failed", error);',
  '          }',
  '          const hud = G.__MOSS_HUD__;',
  '          const optics = G.__MOSS_CHAT_OPTICS__;',
  '          const ambience = G.__MOSS_AMBIENCE__;',
  '          const scheduler = G.__MOSS_SCHEDULER__;',
  '          return () => {',
  '            try {',
  '              if (G.__MOSS_HUD__ === hud) {',
  '                G.__MOSS_HUD__?.dispose?.();',
  '                G.__MOSS_HUD__ = undefined;',
  '                if (G.__MOSS_CHAT_OPTICS__ === optics) G.__MOSS_CHAT_OPTICS__ = undefined;',
  '              }',
  '            } catch (error) { console.warn("[moss-ui] HUD dispose failed", error); }',
  '            try {',
  '              if (G.__MOSS_AMBIENCE__ === ambience) {',
  '                G.__MOSS_AMBIENCE__?.dispose?.();',
  '                G.__MOSS_AMBIENCE__ = undefined;',
  '              }',
  '            } catch (error) { console.warn("[moss-ui] ambience dispose failed", error); }',
  '            try {',
  '              if (G.__MOSS_SCHEDULER__ === scheduler) {',
  '                G.__MOSS_SCHEDULER__?.dispose?.();',
  '                G.__MOSS_SCHEDULER__ = undefined;',
  '              }',
  '            } catch (error) { console.warn("[moss-ui] scheduler dispose failed", error); }',
  '            try { style.remove(); } catch (_) {}',
  '          };',
  '        }, "dsh-moss: main UI");',
  '      },',
  '    };',
  '  },',
  '});',
  '',
].join('\n');
assertSafe('client.js', clientScript);
if (!clientScript.includes('__ModuleLoader__.load') || !clientScript.includes('__MOSS_HUD__')) {
  throw new Error('[moss-build] client.js missing module registration or UI bundle');
}

// ---- write generated artifacts (all under Releases/, the installed package) ----
const bootDir = path.join(OUT, 'boot');
fs.mkdirSync(bootDir, { recursive: true });
fs.writeFileSync(path.join(bootDir, 'head.html'), bootHead);
fs.writeFileSync(path.join(bootDir, 'boot.js'), bootScript);
fs.copyFileSync(path.join(ROOT, '_build', 'desktop-patch.src.mjs'), path.join(OUT, 'desktop-patch.js'));
fs.writeFileSync(path.join(OUT, 'client.js'), clientScript);

const header = `/**
 * @hackerpl/dsh-moss — Host half (generated by _build/build-boot.mjs).
 *
 * This Host half owns the Desktop boot-patch lifecycle and a lazy read-only
 * /api/moss.telemetry endpoint for the home statusbar. The main-UI
 * theme/ambience/HUD lives in the Client half (client.js), which DSH's module
 * graph mounts and disposes as the plugin is enabled or disabled. The Desktop
 * first-frame eye is installed separately in app.asar by desktop-patch.js,
 * using ONLY the boot-only assets in boot/.
 */
`;
const telemetryBundle = await build({
  entryPoints: [path.join(ROOT, '_build', 'telemetry.src.mjs')],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  logLevel: 'silent',
});
const telemetryCode = telemetryBundle.outputFiles[0].text
  .replace(/\bexport\s*\{[^}]*\}\s*;?\s*$/, '');
const body = [
  header,
  `import { activateDesktopBoot } from './desktop-patch.js';`,
  telemetryCode.trim(),
  `export function apply(ctx) {`,
  `  ctx.effect(() => {`,
  `    const guard = activateDesktopBoot();`,
  `    return () => { try { guard.dispose(); } catch (error) { console.warn('[moss-desktop] dispose failed', error); } };`,
  `  }, 'dsh-moss: desktop boot patch');`,
  `  ctx.inject(['connection'], (c) => {`,
  `    const telemetry = createTelemetryService();`,
  `    c.effect(() => {`,
  `      const off = c.connection.fetch.register({`,
  `        path: '/api/moss.telemetry',`,
  `        methods: ['GET'],`,
  `        requestBody: 'buffered',`,
  `        fetch: async () => new Response(JSON.stringify(telemetry.snapshot()), {`,
  `          status: 200,`,
  `          headers: {`,
  `            'content-type': 'application/json; charset=utf-8',`,
  `            'cache-control': 'no-store',`,
  `          },`,
  `        }),`,
  `      });`,
  `      return () => {`,
  `        try { if (typeof off === 'function') off(); } catch (_) {}`,
  `        try { telemetry.dispose(); } catch (_) {}`,
  `      };`,
  `    }, 'dsh-moss: telemetry route');`,
  `  });`,
  `}`,
].join('\n');
try {
  await build({ stdin: { contents: body, loader: 'js' }, bundle: false, format: 'esm', write: false, logLevel: 'silent' });
} catch (error) {
  throw new Error(`[moss-build] generated index.js is not valid ESM: ${error.message}`);
}
fs.writeFileSync(path.join(OUT, 'index.js'), body);

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log('boot head.html =', kb(Buffer.byteLength(bootHead)), '(eye.css only)');
console.log('boot boot.js   =', kb(Buffer.byteLength(bootScript)), '(eye + status only)');
console.log('client.js      =', kb(Buffer.byteLength(clientScript)), '(theme CSS + ambience + HUD, DSH Client module)');
console.log('index.js       =', kb(Buffer.byteLength(body)));
