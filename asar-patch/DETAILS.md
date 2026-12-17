# `app.asar` 首帧补丁：方式、代码与复现流程（详细说明）

> 本文只讲 **DSH Desktop 启动第一帧** 的 `app.asar` 改造。
> 配套代码在 `asar-patch/code/`，索引见 `asar-patch/README.md`。
> 相关 Mnemon 文档：`803c7fc0-b4ac-4166-aae2-69df1f81a2f0`（首帧补丁）、`d001068b-95db-40db-bffa-0ce1a5ed6bc4`（主界面持久层）、`e3c71942-4c65-4d1c-80c4-3625b67c2a3d`（背景不可见根因）。

---

## 1. 要解决的问题：注入太晚

`serveWebDocument()` 会把 `loadingStyle()` + `APP_BOOT_SCRIPT` 注入打包后的 `index.html`。但插件通过 `webserver/index-inject` 注册的两行（style + body script）要等 `ipcMain.handle(IPC.boot)` 里 `await runtime.startup` 完成后才送到渲染进程。

结果是：整个 Host 启动期间显示的是 `loadingStyle()` 注入的**白色 HARNESS 卡**，MOSS 只在尾巴那一小段出现。用户当时的反馈是「白色闪屏的时间比主题的时间还长」。

原版模块（`code/web-document.original.js`，来自 asar 内 `lib/web-document-xDASl_if.js`）的关键行：

```js
const APP_BOOT_SCRIPT = "<script>globalThis.__DSH_BOOT_READY__ = Promise.withResolvers()<\/script>";

async function serveWebDocument(request, root, waitForHost = true, loadingTheme = "system") {
  ...
  const target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
  ...
  const content = waitForHost && (pathname === "/" || pathname === "/index.html")
    ? body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT)
    : new Uint8Array(body);
  return new Response(request.method === "HEAD" ? null : content,
    { headers: { "content-type": MIME[extname(target)] ?? "application/octet-stream" } });
}
```

`loadingStyle()` 里 `html:has(#root:empty) { background: #fff !important; }` 就是那张白卡。

**约束**：不能改窗口尺寸/布局/交互；不能靠 HMR（client-plugin HMR 只在同时运行 `pnpm run dev:web` 时生效）；桌面端首帧发生在插件加载之前，所以只有改 Electron 侧打包文件这一条路。用户已明确授权修改 `D:\Program Files\DSH NEXT\resources\app.asar`。

---

## 2. 方案总览

不用解包/重打包 asar（会改变所有 offset 和头部大小），而是**等长原地覆写**一个文件：

```
D:/Program Files/DSH NEXT/resources/app.asar
  └─ lib/web-document-xDASl_if.js     ← 原地覆写，字节数严格不变（8708）
        ├─ 插入 3 段代码（helper / 路由 / head 注入）
        ├─ 删掉 JSDoc 注释腾出空间（纯 ballast，不影响行为）
        └─ 末尾补 `\n//` + 空格，凑回 8708 字节

D:/Program Files/DSH NEXT/resources/moss-boot/   ← asar 之外，随时可改，无需重打补丁
  ├─ head.html    注入 <head> 的 CSS + 首帧深色覆盖 + <script defer src="/assets/moss-boot.js">
  └─ boot.js      /assets/moss-boot.js 返回的内容（机械眼 + 持久背景 + HUD 的打包产物）
```

另外把该文件的 SHA256 在 asar 头部里做**等长十六进制替换**，这样即使某个版本启用了逐文件完整性校验也能通过。

三处好处：
- asar 头部大小、`headerPickleSize`、所有文件的 `offset` 全部不动 → 归档结构完全有效；
- 主题/CSS/脚本改动只落到 `moss-boot/`，刷新窗口即生效，**不再写 asar**；
- 原版字节 + 元数据存了备份，可 `--revert` 精确还原。

---

## 3. asar 结构与偏移计算

`code/patch.mjs:38-49` 直接按 asar 的 pickle 格式读头部，不依赖 `@electron/asar`：

```js
const fd = fs.openSync(ARCHIVE, 'r');
const sizeBuf = Buffer.alloc(8);
fs.readSync(fd, sizeBuf, 0, 8, 0);
const headerPickleSize = sizeBuf.readUInt32LE(4);
const headerBuf = Buffer.alloc(headerPickleSize);
fs.readSync(fd, headerBuf, 0, headerPickleSize, 8);
const jsonLen = headerBuf.readUInt32LE(4);
const json = headerBuf.toString('utf8', 8, 8 + jsonLen);
const header = JSON.parse(json);
const dataStart = 8 + headerPickleSize; // pickle size 是 4 对齐的
```

然后 `for (const part of REL.split('/')) entry = entry.files[part];`，取 `entry.size` / `entry.offset` / `entry.integrity.hash`，绝对偏移 `absolute = dataStart + Number(entry.offset)`。

**当前安装（2026-12-16 09:09 UTC 打补丁时）的实测值**，见 `code/patch.json`：

| 项 | 值 |
|---|---|
| 目标文件 | `lib/web-document-xDASl_if.js` |
| `headerPickleSize` | 11469264 |
| 头部 JSON 长度 | 11469255 字节 |
| `dataStart` | **11469272** |
| `entry.offset` | 369014545 |
| `absolute` | **380483817** |
| `entry.size` | **8708**（原版与补丁版都是这个数） |
| `oldHash` | `86f314e1285ca5ada001ec335f4f5a066b77e8b7a242f3a328ba2fa888c92662` |
| `newHash` | `2f5b283ccbd161bc6ea980209a5fbd5f25e2cda0993351bf8751127f2ead8a01` |

> 这些数字是**构建相关**的，升级 DSH 后会变；`patch.mjs` 每次运行都重新解析头部，不写死偏移。

---

## 4. 要改的代码：三处插入 + 两处腾挪

完整差异见 `code/web-document.patch.diff`。核心逻辑在 `patch.mjs` 的 `patchModule(orig)`（`code/patch.mjs:93-126`），它用字符串锚点定位，锚点缺失就抛错，绝不盲改：

### 4.1 在 `const MIME = {` 前插入读取器

```js
const MOSS_DIR = "D:/Program Files/DSH NEXT/resources/moss-boot";
async function mossRead(file) { return await readFile(MOSS_DIR + "/" + file); }
async function mossHead() { try { return (await mossRead("head.html")).toString(); } catch { return ""; } }
```

`mossHead()` 用 `try/catch` 返回空串：`moss-boot/` 缺失时原版行为完全保留（优雅降级）。锚点：`'const MIME = {'`，否则 `throw new Error('module anchor missing')`。

### 4.2 在 `const target = resolve(...)` 前插入静态资源路由

```js
if (pathname === "/assets/moss-boot.js") {
  try {
    const moss = await mossRead("boot.js");
    return new Response(request.method === "HEAD" ? null : moss,
      { headers: { "content-type": MIME[".js"] } });
  } catch {}
}
```

放在 `target`/目录越界检查之前，所以不受 `root` 限制、也不进 asar；`HEAD` 返回空 body；读失败则继续走原有 404/403 逻辑。锚点：

```js
'\tconst target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));'
```

否则 `throw new Error('target anchor missing')`。

### 4.3 在 `<head>` 注入串末尾追加 `await mossHead()`

```js
// 原
body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT)
// 改
body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT + await mossHead())
```

锚点不匹配时 `throw new Error('inject anchor missing')`。最终 `<head>` 顺序（也是 `verify.mjs` 检查的顺序）：

```
loadingStyle(loadingTheme)              → 上游白卡样式（仍在，但被后面的深色覆盖压住）
APP_BOOT_SCRIPT                         → __DSH_BOOT_READY__ = Promise.withResolvers()
<style data-moss-head="1"> … </style>   → MOSS CSS + 首帧深色覆盖
<script defer src="/assets/moss-boot.js"></script>
<script type="module" …>                 → 原有 app bundle
```

`__DSH_BOOT_READY__` 必须在 `<script type="module">` 之前，MOSS 样式必须在 defer 脚本之前，defer 脚本又必须在 module 脚本之前——`verify.mjs` 的三项 `bootReadyInHead`/`order`/`order2` 就是守这个。

### 4.4 腾空间：删 JSDoc + 等长填充

新增代码净 495 字节，但文件必须保持 8708 字节。实际字节账：原版 8708 → 删 JSDoc 省 1951 → 插 495 → 填充前 7252 → 末尾补 1456 字节空格注释 = **8708**。

```js
// JSDoc 块纯属 ballast：删掉不碰任何行为
out = out.replace(/\/\*\*[\s\S]*?\*\/\n?/g, '');

function pad(text, length) {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length > length) throw new Error('patched module too long: ' + bytes.length + ' > ' + length);
  if (bytes.length === length) return bytes;
  // 结尾行注释（纯空格）保持 ESM 合法且尺寸精确
  const filler = '\n//' + ' '.repeat(length - bytes.length - 3);
  return Buffer.concat([bytes, Buffer.from(filler, 'utf8')]);
}
```

所以 `code/web-document.patched.js` 最后一行是一长串空格——那是**故意的尺寸填充**，不要手工"清理"，否则 asar 里后续所有文件的偏移都会错位。

---

## 5. 资产是怎么来的

`patch.mjs:65-90` 的 `extractPluginStrings()` / `buildAssets()`：

```js
const css = text.match(/const BOOT_CSS = ("(?:\\.|[^"\\])*");\n/);
const js  = text.match(/const BOOT_SCRIPT = ("(?:\\.|[^"\\])*");\n/);
```

从 `D:/Project/dsh-moss/botanic-moss/index.js`（**唯一真源**）里取出 `BOOT_CSS` 和 `BOOT_SCRIPT`，然后：

```js
const head = [
  '<style data-moss-head="1">',
  css,
  // 覆盖 loadingStyle() 的 #fff，只在 boot 阶段生效（root 为空 / 官方 boot 卡存在）
  'html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: dark; background: #0b0c0e !important; }',
  'body:has(#root:empty), body:has([data-dsh-boot]) { background: #0b0c0e !important; }',
  '</style>',
  '<script defer src="/assets/moss-boot.js"><\/script>',
  '',
].join('\n');
```

`boot.js` 就是 `BOOT_SCRIPT` 原文。当前 `head.html` 39487 字节、`boot.js` 825676 字节。

`botanic-moss/index.js` 由 `_build/build-boot.mjs` 生成（esbuild IIFE，`target: es2020`，`minify:true`），输入依次是 `_scratch/moss-eye/eye.css` + `moss-ui/theme.css` → `BOOT_CSS`，以及 `eye.src.js` / `status.src.js` / `moss-ui/ambience.src.js` / `moss-ui/hud.src.js` / `glue` / `uiGlue` → `BOOT_SCRIPT`。同一个 `index.js` 还被插件 `apply(ctx)` 用于 `ctx.on('webserver/index-inject', ...)`，所以**一次构建同时覆盖 Web GUI 与 Desktop 首帧**。

---

## 6. 打补丁的完整执行流程（`patch.mjs`）

1. 读 asar 头部，定位 `lib/web-document-xDASl_if.js`，拿到 `absolute` / `originalLength` / `oldHash`（第 3 节）。
2. `fs.mkdirSync(BACKUP_DIR)`；若 `web-document.original.js` 不存在，把原版 8708 字节写进去（`_scratch/asar-backup/`，存档副本在 `asar-patch/code/`）。
3. **防重复/防错版本**：`sha256(original) !== oldHash` 就 `throw new Error('original content hash != asar header hash (already patched or different build?)')`。
4. 参数分支：
   - `--assets-only` → 只 `buildAssets()`，`asar untouched`，退出。
   - `--revert` → 从备份文件（`_scratch/asar-backup/web-document.original.js`，回退到 `asar-patch/code/web-document.original.js`）读取原版 8708 字节，校验其 sha256 等于 `patch.json.oldHash`，再 `writeAt(absolute, backup)` + `replaceHash(meta.oldHash)` + `verify(backup)`。**注意**：`original` 和 `oldHash` 这两个变量描述的是"当前 asar 里的内容"，在已打补丁的安装上它们就是补丁版；早期版本直接用它们回滚，结果是把补丁字节原样写回、hash 也不变，是静默空操作。
   - 默认 → `buildAssets()` → `patched = pad(patchModule(original.toString('utf8')), originalLength)` → 写 `web-document.patched.js` 与 `patch.json` → `writeAt(absolute, patched)` → `replaceHash(newHash)` → `verify(patched)`。
5. `writeAt(position, buffer)`：`fs.openSync(ARCHIVE, 'r+')` + `fs.writeSync(fd, buffer, 0, buffer.length, position)` —— 直接以**外部 Node 进程**打开 app.asar 文件本身，走普通文件系统而非 Electron 的 asar 虚拟层。
6. `replaceHash(newHash)`（`:143-158`）：重读头部 buffer，用 `indexOf(oldBuf)` 找全部出现位置，逐个 `newBuf.copy(hdr, at)`；**必须恰好 2 处**（`integrity.hash` 和 `integrity.blocks[0]`，因为 8708 字节小于一个 block），否则 `throw new Error('expected 2 header hash occurrences, found ' + count)`；两个十六进制串等长，所以头部长度不变；最后 `writeAt(8, hdr)`。
7. `verify(patched)`：从 asar 重读 8708 字节逐字节比对，再确认头部含新 hash，打印 `verify : OK, sha256 ...`。

关于完整性校验：当前安装的可执行文件 `D:/Program Files/DSH NEXT/DSH NEXT.exe`（246710784 字节）里搜不到 `ElectronAsarIntegrity` / `EnableEmbeddedAsarIntegrityValidation` / `dL7pKGdnNlr796tbb22QoadS`（`_scratch/check-fuses.mjs` 结果均为 `-1`），即**没有启用嵌入的 asar 完整性 fuse**；头部 hash 替换是防御性的，为的是升级到可能启用逐文件校验的版本时仍能通过。

---

## 7. 回滚

```powershell
& $NODE asar-patch/code/patch.mjs --revert
```

从备份读回原版 8708 字节写回 `absolute`，把头部两处 hash 换回 `patch.json.oldHash`，然后跑 `verify(backup)`。不需要重装 DSH。`moss-boot/` 目录会留着但不再被引用（原版模块不读它）。

验证是否真正回滚（原版 hash `86f314e1...`，补丁版 `2f5b283c...`）：

```powershell
& $NODE -e "const fs=require('fs'),c=require('crypto');const p='D:/Program Files/DSH NEXT/resources/app.asar';const fd=fs.openSync(p,'r');const sb=Buffer.alloc(8);fs.readSync(fd,sb,0,8,0);const hp=sb.readUInt32LE(4);const hb=Buffer.alloc(hp);fs.readSync(fd,hb,0,hp,8);const j=JSON.parse(hb.toString('utf8',8,8+hb.readUInt32LE(4)));const e=j.files.lib.files['web-document-xDASl_if.js'];const b=Buffer.alloc(e.size);fs.readSync(fd,b,0,e.size,8+hp+Number(e.offset));fs.closeSync(fd);console.log(c.createHash('sha256').update(b).digest('hex'),e.integrity.hash)"
```

两者应同为 `86f314e1285ca5ada001ec335f4f5a066b77e8b7a242f3a328ba2fa888c92662`。**改的是 Electron 主进程启动时加载的模块，必须重启 DSH 才生效**，单纯刷新窗口不够。

---

## 8. DSH 升级后重放

升级会换掉 `app.asar`，新构建的文件大小/偏移/hash 都不同，**不要复用 `patch.json` 里的数字**：

```powershell
& $NODE _build/build-boot.mjs          # 重建 botanic-moss/index.js
& $NODE _build/deploy-main-ui.mjs      # build-boot + patch-desktop --assets-only（只更新 head.html/boot.js）
& $NODE asar-patch/code/patch.mjs      # 对新 app.asar 重新等长打补丁（运行时重新解析头部）
& $NODE asar-patch/code/verify.mjs
```

`patch.mjs` 顶部有 4 个硬编码路径，换安装位置时改它们：

```js
const ARCHIVE    = 'D:/Program Files/DSH NEXT/resources/app.asar';
const ASSET_DIR  = 'D:/Program Files/DSH NEXT/resources/moss-boot';
const BACKUP_DIR = 'D:/Project/dsh-moss/_scratch/asar-backup';
const PLUGIN_INDEX = 'D:/Project/dsh-moss/botanic-moss/index.js';
```

如果上游改了模块，`patchModule()` 的锚点或尺寸检查会明确失败（`module anchor missing` / `target anchor missing` / `inject anchor missing` / `patched module too long: N > 8708`），此时需要重新看新版 `web-document-*.js` 并调整插入点，而不是放宽检查。

---

## 9. 验证

```powershell
& $NODE asar-patch/code/verify.mjs
```

不重启 DSH：把 `code/web-document.patched.js` 复制到一个临时目录（自动生成 `code/verify-tmp/`，可删），补一个 `desktop-contract-2kCRj8Bl.js` 桩，造一个最小 web root，然后 `import()` 这个模块并直接调用 `serveWebDocument()`。17 项检查：

- 文档：`status 200`、`contentType text/html; charset=utf-8`、`bootReadyInHead`、`mossStyleInHead`、`darkFirstPaint`、`deferredBootScript`、`order`、`order2`
- 资源：`assetStatus 200`、`assetContentType text/javascript; charset=utf-8`、`assetBytes 825676`、`assetHasEye`、`assetHasGuard`、`assetHasMinHold`、`assetAnimatesUnderReducedMotion`、`assetScansCssModuleSpinner`、`assetHooksLateLoader`
- 边界：`unknownAsset404`（无关路径仍 404）

其它相关验证：`_build/verify-desktop.mjs`（同一套检查，读 `_scratch/asar-backup/`）、`_scratch/verify-main-ui.mjs`（headless Chrome 布局/交互/状态联动）、`_scratch/verify-bg-visible.mjs`（背景像素级 A/B）。

---

## 10. 坑与限制（踩过的）

- **必须等长**：asar 的所有 `offset` 是绝对字节位置，任何长度变化都会让后续文件内容错位。填充空格行注释是刻意的，不要"清理"。
- **不能重复打补丁**：第 3 步的 hash 断言会让第二次默认执行直接抛错；这是保护，不是 bug。想只更新资源用 `--assets-only`。
- **外部 Node**：`patch.mjs` 用 `fs.openSync('r+')` 直接写归档文件；不要用 DSH 自带 Electron 的 Node 去写（它装了 asar 补丁的 `fs`）。
- **首帧深色覆盖有作用域**：`html:has(#root:empty)` / `:has([data-dsh-boot])` 只在 boot 阶段命中，正常 UI 起来后由 `moss-ui/theme.css` 接管，不会把界面永久染黑。
- **验证 harness 要移除 boot 卡**：真实环境由 boot-complete 移除 `[data-moss-boot]`；离线 harness 若不移除，不透明遮罩会让像素 A/B 结果几乎一样。
- **改主题不需要重打补丁**：`mossHead()` 每次请求都 `readFile`，所以 `_build/deploy-main-ui.mjs` + 刷新窗口即可；Web GUI 路径还需插件重载或重启（HMR 依赖 `pnpm run dev:web`）。
- **哈希出现次数是 2**：`replaceHash()` 用 `count !== 2` 兜底；若新版头部只有 1 处或多处，会明确报错，需要按新结构改。

---

## 11. 路径速查

| 用途 | 路径 |
|---|---|
| 归档 | `D:/Program Files/DSH NEXT/resources/app.asar` |
| 目标文件（归档内） | `lib/web-document-xDASl_if.js` |
| 资源目录（归档外） | `D:/Program Files/DSH NEXT/resources/moss-boot/head.html`、`boot.js` |
| 补丁程序 | `asar-patch/code/patch.mjs`（工作副本 `_build/patch-desktop.mjs`） |
| 备份 | `_scratch/asar-backup/web-document.original.js`、`web-document.patched.js`、`patch.json` |
| 打包真源 | `botanic-moss/index.js`（由 `_build/build-boot.mjs` 生成） |
| 一键重建+部署 | `_build/deploy-main-ui.mjs` |
| 验证 | `asar-patch/code/verify.mjs`、`_build/verify-desktop.mjs` |
