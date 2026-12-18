# 红色MOSS主题（dsh-moss）

> 让 DeepSeek Harness（DSH）的每一次开启，都像 MOSS 550W 从休眠中醒来：机械眼启动、深钢蓝／朱红主界面，以及普通对话页里安静的静态背景。灵感来自《流浪地球》系列，为非官方粉丝向视觉作品。

> 插件中文名：**红色MOSS主题**；英文标识：**dsh-moss**；DSH 内部注册 id：`@local/dsh-moss`。仓库中的插件目录仍叫 `botanic-moss/`（历史路径），包名与 bundle id 已改为 `dsh-moss`。

A MOSS-inspired visual theme for DSH. It turns startup into a mechanical-eye wake-up sequence and keeps a restrained steel-blue/vermilion atmosphere in the main UI. Unofficial fan work inspired by *The Wandering Earth*.

## 效果概览

- **启动屏**：近黑工程网格、四角定位框、十字标记；three.js 搭建的机械眼（金属外壳 / 固定环 / 螺丝 / 光圈叶片 / 凸面玻璃）与 GLSL 红色光学核心；SVG 刻度、反向双弧、信号波形；`M O S S` 字标 + `TERMINAL ID 550W` + 中英双语状态。
- **动效**：GSAP Timeline 编排「通电 → 归位 → 点亮 → 自检 → 等待」，约 1.5–2 秒；等待时外环顺时针、内环逆时针旋转，核心呼吸，波形滚动。尊重 `prefers-reduced-motion`。
- **真实状态联动**：挂钩 `__ModuleLoader__.create()`、`entries.start`、`internal/status` 与 `prefetch`，从 `manifest.plugins` 取真实总数，`active/total` 作为进度；`MutationObserver` 观察 `[data-dsh-boot]` 作为兜底。
- **常驻主界面**：Three.js GLSL 深空背景、随系统状态（idle/input/thinking/generating/executing/completed/error）变化的 HUD 与信号波形、设计令牌皮肤；只覆盖颜色/边框/阴影/字体/透明度，不碰布局几何。
- **桌面首帧**：可选的对已安装 `app.asar` 做**等长原地补丁**，让 MOSS 成为桌面启动的第一帧，而不是先闪过白色 HARNESS 卡片。

## 仓库结构

```text
.
├── botanic-moss/                 # DSH 插件包 @local/dsh-moss（目录名是历史路径）
│   ├── index.js                  # 生成物（约 860 KB）：host 半，推送注入行
│   ├── cordis.patch.yml          # bundle patch 注册
│   ├── package.json
│   ├── icon.svg
│   ├── docs/DETAIL.md            # 详细技术说明
│   └── locale/{en,zh}.json
├── moss-ui/                      # 常驻主界面层源码
│   ├── ambience.src.js           # Three.js GLSL 背景
│   ├── hud.src.js                # HUD + 系统状态联动
│   └── theme.css                 # 设计令牌 / UI 皮肤
├── _scratch/moss-eye/            # 启动屏源码（构建输入）
│   ├── eye.src.js                # 机械眼视觉引擎
│   ├── eye.css                   # 覆盖层样式
│   └── status.src.js             # 真实加载状态适配
├── _build/                       # 构建 / 校验 / 部署脚本
│   ├── build-boot.mjs            # 主构建：源码 → botanic-moss/index.js
│   ├── patch-desktop.mjs         # app.asar 首帧补丁 / 资源生成 / 还原
│   ├── verify-desktop.mjs        # 离线校验补丁后的 serveWebDocument
│   ├── deploy-main-ui.mjs        # 链式构建 + 资源检查
│   ├── make-preview.mjs          # 生成独立预览页
│   └── package.json              # three / gsap / esbuild / terser
└── README.md
```

`_scratch/` 下的其他文件（截图、CDP 探针、asar 备份、浏览器配置等）是开发过程的临时产物，不纳入版本管理。

## 工作原理

1. **注入**：插件在 `webserver/index-inject` 事件里推两行——`{kind:'style'}` 与 `{kind:'script', placement:'body'}`。前端 `mw(rows)` 在**插件开始加载之前**把它们写成 `<style>` / `<script>`（textContent）。此时 `[data-dsh-boot]` 已存在，但 `__ModuleLoader__.create()` 还没调用，正好是挂钩真实事件的时机。
2. **隔离**：整屏覆盖层挂在 `document.body` 下、作为 `#root` 的兄弟节点（`position:fixed`），因此 DSH 的 `page.dispose()` 不会删掉它。three.js、gsap 与自研引擎全部内联，无任何网络请求。
3. **降级**：WebGL 不可用时使用 SVG 加载环；加载失败则显示真实错误并恢复原卡片，以保留 DSH 自带的重试/跳过/退出。
4. **首帧补丁（可选）**：桌面端插件注入要等 `IPC.boot` 的 `runtime.startup` 完成后才到 renderer，所以原生白卡会盖住整个 Host 启动阶段。`patch-desktop.mjs` 对 `lib/web-document-xDASl_if.js` 做**等长原地改写**（额外用 `\n//` + 空格补齐字节数），在 `<head>` 追加 `moss-boot/head.html`，并提供 `/assets/moss-boot.js`；同时把该文件在 asar header 里的两处 SHA256 换成新内容的 hash。等长改写保证后续所有条目偏移不失效。

## 环境要求

- Node.js 18+（开发与验证环境为 Node 22），npm；
- 已安装的 DSH Desktop（Windows），以及一个 DSH 用户 profile；
- 依赖 `three@0.180`、`gsap@3.15.1`、`esbuild@0.25`、`terser@5.51`，全部由 `_build/package.json` 管理并内联进产物。

> ⚠️ `_build` 下的脚本目前把路径写死为本机环境：`D:\Project\dsh-moss`（仓库根）与 `D:\Program Files\DSH NEXT`（DSH 安装目录）。换机器或换安装位置时，请先修改这些常量。

## 安装与启用

仓库中的 `botanic-moss/` 是一个标准的本地 DSH 插件包，注册 id 为 `@local/dsh-moss`。任选一种方式：

- **Junction 链接（开发时即时同步）**：把 `C:\Users\<用户>\.dsh\profiles\desktop\node_modules\@local\dsh-moss` 指向 `<仓库>\botanic-moss`；
- **pnpm 本地安装**：在 profile 中执行 `pnpm add @local/dsh-moss@link:<仓库>\botanic-moss`（会显示 `+ @local/dsh-moss 1.0.0`）。

然后在 DSH 的插件管理界面启用 `@local/dsh-moss`（或由 bundle patch `cordis.patch.yml` 自动插入）。Web GUI 重载窗口即可看到新效果；`moss-boot/` 资源由 `serveWebDocument()` 每次从磁盘读取，无需重启。

## 构建

```powershell
cd _build
npm install
cd ..
node _build/build-boot.mjs
```

该命令把 `moss-ui/`、`_scratch/moss-eye/` 的源码与依赖打包进 `botanic-moss/index.js`（约 860 KB），并打印 CSS / script / index 的字节数。**改源码后重新构建，不要直接编辑 `index.js`。** 构建时会拒绝 CSS/脚本中出现字面量 `</script` / `</style`，避免注入路径被截断。

可选：生成一个模拟 DSH 启动序列的独立预览页 `_scratch/moss-eye/preview.html`：

```powershell
node _build/make-preview.mjs
# URL 参数：?hold 保持启动屏；?fail 模拟失败卡片；?early 提前移除 boot 根
```

## 桌面首帧补丁（高级 / 可选）

```powershell
node _build/patch-desktop.mjs           # 打补丁：写 app.asar + 生成 resources/moss-boot/
node _build/verify-desktop.mjs          # 离线校验（无需重启 DSH）
node _build/patch-desktop.mjs --assets-only   # 只从 index.js 重新生成 head.html / boot.js
node _build/patch-desktop.mjs --revert        # 还原原始模块与 hash
```

注意事项：

- **DSH 升级会覆盖 `app.asar`**，升级后需重新执行完整三步；已打过补丁的安装**不能直接重跑无参数版**（`inject anchor missing` 会失败）。
- 写 asar 必须用**普通 node**（如 `D:\Program Files\nodejs\node.exe`）；用 Electron 的 exe 会被 asar-patched fs 拦成 `ENOENT`。
- 补丁完成后需**完全退出并重启 DSH Desktop**（asar header 在进程启动时缓存，刷新页面无效）。不要由 agent 自行 kill 桌面进程，否则会结束当前会话。
- 资源缺失时 `mossHead()` 返回空串、`/assets/moss-boot.js` 落 404，会自动退化为原白卡行为。

## 兼容性与维护

- 挂钩的是当前前端 bundle 的 `data-dsh-boot` 属性与 `__ModuleLoader__` 形状，**不是公开 API**；DSH 升级后需复查 `patch-desktop.mjs` 里的锚点与 `status.src.js` 的事件钩子。
- 只做视觉替换，不改动窗口管理、布局、缩放和启动逻辑；常驻主题只覆盖颜色/边框/阴影/字体/透明度。
- `dispose()` 会取消 rAF、tween 与 observer，销毁 WebGL 上下文并移除覆盖层；DPR 上限 2，窗口隐藏/最小化时暂停渲染。
- 详细实现说明见 [`botanic-moss/docs/DETAIL.md`](botanic-moss/docs/DETAIL.md)。

## 依赖许可

`three.js`（MIT）与 `gsap` 连同本项目代码一起打包进 `index.js`；其版权归各自作者所有。本项目仅在本地视觉效果层使用它们，不修改其源码。
