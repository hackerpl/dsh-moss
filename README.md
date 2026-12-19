# 红色 MOSS 主题（dsh-moss）

> 让 DeepSeek Harness（DSH）的每一次开启，都像 MOSS 550W 从休眠中醒来：机械眼启动、深钢蓝／朱红主界面，以及普通对话页里带静态回退的轻量光学背景。

> 当前发布包：**`@hackerpl/dsh-moss` `2.0.0`**（目标 DSH `0.3.0-rc.3`），交付目录为本仓库的 [`Releases/`](Releases/)。这是非官方粉丝向视觉作品，灵感来自《流浪地球》系列，与相关版权方无隶属或授权关系。

A MOSS-inspired visual theme for DeepSeek Harness (DSH). It turns startup into a mechanical-eye wake-up sequence and keeps a restrained steel-blue / vermilion atmosphere in the main UI.

## 当前项目结构

```text
.
├── Releases/                 # 可发布的 npm 包 / DSH bundle（唯一交付目录）
│   ├── package.json          # @hackerpl/dsh-moss@2.0.0，private: false，license: MIT
│   ├── cordis.patch.yml      # 插件注册行：name: '@hackerpl/dsh-moss'
│   ├── index.js              # 生成物：Host half，只管理启动屏补丁的生命周期
│   ├── client.js             # 生成物：Client half，主题、背景与 HUD（随插件实时启停）
│   ├── desktop-patch.js      # app.asar 启动屏补丁、校验与还原实现
│   ├── boot/head.html        # 仅启动屏样式
│   ├── boot/boot.js          # 仅启动屏机械眼与真实加载状态
│   ├── icon.svg
│   ├── locale/{en,zh}.json   # 插件标题、简介、详情页路径
│   ├── docs/DETAIL.md        # 插件详情页正文
│   ├── docs/preview.svg      # 详情页预览图
│   └── README.md             # npm 页面说明
├── moss-ui/                  # 常驻主界面层源码
│   ├── ambience.src.js       # Three.js GLSL 新会话页背景
│   ├── chat-optics.src.js    # 普通对话页 Three.js 透明光学光效层（30 fps 上限 + 静态回退）
│   ├── hud.src.js            # HUD 与系统状态联动
│   ├── theme.css             # 设计令牌 / 主界面 UI 皮肤
│   ├── chat.css              # 对话页布局与机械眼画作容器样式
│   ├── chat-controls.css     # 对话页输入与控件皮肤
│   └── chat-messages.css     # 对话页消息卡片与排版皮肤
├── design/                   # 视觉设计源文件与画作
│   ├── MOSS-550W-V2.mp4      # 动效参考视频
│   ├── MOSS-550W-V2.svg      # 构建时提取装饰层的矢量画作
│   └── 赤焰机械之眼.png       # 机械眼参考图
├── _scratch/moss-eye/        # 启动屏源码（eye.src.js / eye.css / status.src.js）
├── _build/                   # 构建 / 部署 / 补丁脚本（见「构建与桌面首帧注入」）
└── README.md
```

原 `botanic-moss/`（本地插件包）与 `asar-patch/`（app.asar 补丁归档）已从工作树移除；发布产物与插件资源统一由 `Releases/` 承载。

## 效果概览

- **启动屏**：近黑工程网格、四角定位框、十字标记；three.js 机械眼（金属外壳 / 固定环 / 螺丝 / 光圈叶片 / 凸面玻璃）与 GLSL 红色核心；SVG 刻度、反向双弧、信号波形；`M O S S` 字标 + `TERMINAL ID 550W` + 中英双语状态。
- **动效**：GSAP Timeline 编排「通电 → 归位 → 点亮 → 自检 → 等待」，约 1.5–2 秒；等待时外环顺时针、内环逆时针旋转，核心呼吸，波形滚动。尊重 `prefers-reduced-motion`。
- **真实状态联动**：挂钩 `__ModuleLoader__.create()`、`entries.start`、`internal/status` 与 `prefetch`，从 `manifest.plugins` 取真实总数，`active/total` 作为进度；`MutationObserver` 观察 `[data-dsh-boot]` 作为兜底。
- **常驻主界面**：通过真正的 DSH Client 模块挂载 Three.js 背景、随系统状态变化的 HUD 与信号波形、设计令牌皮肤和聊天视觉层；启停插件时由 DSH 的模块图实时挂载或卸载，不写进 `app.asar`。
- **普通对话页**：在静态机械眼画作上叠加一层克制的 Three.js/WebGL 透明光学光效层（`moss-ui/chat-optics.src.js`），帧率上限 30 fps、按屏幕像素比与总像素上限（DPR ≤ 2、≤ 1.4M 像素）限制分辨率，窗口隐藏时自动暂停；当 `prefers-reduced-motion` 开启、WebGL 不可用或关闭氛围层时，自动回退为安静的静态画面，文字始终清晰。
- **零运行时网络请求**：three.js 与 GSAP 已内联进 `Releases/client.js`。

## 安装与使用

包名：`@hackerpl/dsh-moss`（`2.0.0`，`engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`）。它是一个 DSH Host bundle，插件行已写在 [`Releases/cordis.patch.yml`](Releases/cordis.patch.yml) 中：

```yaml
- insert:
    - id: dsh-moss
      name: '@hackerpl/dsh-moss'
```

任选一种方式：

- 在 DSH 插件管理界面添加该 bundle 并启用；
- 若 DSH 版本只接受本地目录，先把包装进 profile，再选择安装后的目录：

  ```sh
  npm install @hackerpl/dsh-moss
  ```

启用插件后，主界面主题通过 DSH Client 模块实时加载；关闭插件时主题实时卸载并恢复原版界面，不需要刷新。若是首次加载新的启动屏结构，重载一次 Web GUI 窗口即可看到主题。

> 桌面端加载页由插件自动管理：**启用时**对已安装的 `app.asar` 做等长注入并安装仅含机械眼／加载状态的启动屏资源，**禁用时**恢复首次补丁前保存的原版模块并移除启动屏资源。补丁状态与原始模块备份默认保存在 `~/.dsh/moss-boot-patch/`；本仓库的整包备份仍在 `_scratch/asar-backup/`（被 git 忽略）。

要看到改写后的启动首帧，应在启用插件后**完整退出并重新启动 DSH**；仅刷新窗口只会更新主界面，不会重绘已经加载的启动页。自动补丁需要当前 DSH Host 进程能定位 profile 并写入桌面安装目录；失败时只记录警告，主界面主题仍可使用。

## 构建与桌面首帧注入

[`Releases/index.js`](Releases/index.js)、[`Releases/client.js`](Releases/client.js)、[`Releases/desktop-patch.js`](Releases/desktop-patch.js) 与 `Releases/boot/*` 均为生成物，不要手改。源码在 `moss-ui/`、`design/MOSS-550W-V2.svg` 与 `_scratch/moss-eye/`，在仓库根目录用普通 Node 执行：

```sh
node _build/build-boot.mjs                   # 源码 → Releases/{index.js,client.js,desktop-patch.js,boot/*}
node _build/deploy-main-ui.mjs               # 上一步 + 若启动屏已启用则刷新 resources/moss-boot 资源 + 边界检查
node _build/backup-asar.mjs                  # 整包备份已安装 app.asar → _scratch/asar-backup/app.asar.original
node _build/patch-desktop.mjs                # 手动执行与启用插件相同的启动屏注入（正常无需执行）
node _build/patch-desktop.mjs --assets-only  # 只刷新 resources/moss-boot 里的 head.html / boot.js，不碰 asar
node _build/verify-desktop.mjs               # 离线校验补丁后的 serveWebDocument 与首帧资源
node _build/patch-desktop.mjs --revert       # 手动执行与禁用插件相同的启动屏还原（正常无需执行）
node _build/restore-asar.mjs                 # 紧急兜底：用整包备份还原 app.asar（原地覆写 + SHA-256 校验）
```

要点：

- **跨平台路径**：
  - `_build/deploy-main-ui.mjs` 已跨平台（基于 `import.meta.url` 定位仓库根目录，支持 `MOSS_ASSET_DIR` 覆盖；macOS 默认 `/Applications/DSH NEXT.app/Contents/Resources/moss-boot`，Windows 默认 `D:/Program Files/DSH NEXT/resources/moss-boot`）。
  - `_build/desktop-patch.src.mjs` / `Releases/desktop-patch.js` 优先从 `DSH_ASAR` 环境变量或进程 `argv` 中解析 `app.asar` 路径；仅手动 CLI 兜底常量 `DEFAULT_ARCHIVE` 仍指向 `D:/Program Files/DSH NEXT/resources/app.asar`。
  - `_build/patch-desktop.mjs` 复用 `resolveInstallPaths`；手动辅助脚本 `_build/{backup-asar,restore-asar,verify-desktop}.mjs` 仍使用 `D:/Program Files/DSH NEXT/resources/app.asar` 作为默认路径（可用 `DSH_ASAR` 覆盖），且 `backup-asar.mjs` / `verify-desktop.mjs` 仍写死了旧文件名 `lib/web-document-xDASl_if.js`，在 macOS 或新版本 DSH 上需按需调整。
- **动态扫描与备份**：补丁运行时会动态扫描 `lib/web-document-*.js`（例如 macOS DSH NEXT `2.0.29-next` / DSH `0.3.0-rc.3` 中为 `lib/web-document-PPqAyZP8.js`，`8874` 字节；较早 Windows 构建中为 `lib/web-document-xDASl_if.js`，`8708` 字节）。插件自动补丁将原版模块保存为 `~/.dsh/moss-boot-patch/module.original` 并在 `state.json` 记录状态，禁用时按哈希校验后还原，避免整包复制开销；手动整包备份位于 `_scratch/asar-backup/app.asar.original`（约 380 MB）。
- **等长原地替换**：补丁只原地改写匹配到的 `lib/web-document-*.js`（保持字节长度完全一致）及 asar 头部该文件的 SHA-256，不改归档大小与任何偏移，因此兼容带 asar integrity 校验的安装。
- **职责隔离**：`Releases/index.js`（Host half）只负责启动屏补丁的启停；`Releases/client.js`（Client half）承载主界面主题。只有 `Releases/boot/{head.html,boot.js}` 会被复制到 `resources/moss-boot` 并由 `app.asar` 注入，主界面主题永远不写入归档。
- 禁用插件后，生命周期适配器会在确认 profile 已关闭它后恢复 `app.asar` 并删除 `resources/moss-boot` 资源；当前进程即使还缓存着注入过的 `serveWebDocument`，它读不到 `head.html` 也会停止注入，新窗口同样回到原版加载页。反过来，启用插件时当前进程已经加载了原版模块，新的 MOSS 启动首帧要等下一次完整启动才出现；仅刷新窗口只更新主界面。
- 正常关机也会触发插件 `dispose`；生命周期适配器会先确认 profile 中该插件确实已被禁用，才会还原本地归档，因此关机不会误还原。
- DSH 升级或重装会覆盖 `app.asar`：先在未打补丁的新版本上运行 `node _build/backup-asar.mjs --force` 刷新备份（或先确认 `DSH_ASAR` 与模块名）；若原版启动屏资源路径或补丁状态失效，可先运行 `node _build/restore-asar.mjs` 或 `node _build/patch-desktop.mjs --revert` 清理，再启用插件让它在干净的归档上重新自动补丁。若宿主模块锚点变化，脚本会明确报错而不会盲写。
- `_build/build.mjs`、`_build/validate.mjs`、`_build/make-preview.mjs` 等仍引用已删除的旧 `botanic-moss/`、`asar-patch/`，属于遗留脚本，不在首帧注入链路内。

## 发布 npm

在 `Releases/` 目录执行（发布前先完成本地校验与打包演练，正式发布由维护者手动执行 `npm publish`）：

```sh
cd Releases

# 联网后确认包名/版本可用；返回 404 表示可发
npm view @hackerpl/dsh-moss@2.0.0 version

# 打包演练（不上传）
npm pack --dry-run

npm login
npm publish
```

当前版本为 **`2.0.0`**（因迁移主界面 CSS Module 哈希至 DSH `0.3.0-rc.3` 破坏了对 `0.2.x` 的兼容性，按 SemVer 执行主版本递增）。`package.json` 已设置 `private: false`、`publishConfig.access: public`、`license: MIT` 与 `engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`。npm 不允许重复发布同一版本号，升级时先递增 `version`。详细说明见 [`Releases/README.md`](Releases/README.md)。

## 兼容与许可

- **目标版本与平台**：面向 DSH `0.3.0-rc.3`（`engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`），支持 Windows 与 macOS 上的 DSH Desktop。启动屏补丁通过动态 `lib/web-document-*.js` 扫描已在 Windows 与 macOS（DSH NEXT `2.0.29-next` / DSH `0.3.0-rc.3`）上实测；主界面重构产物已通过离线检查，升级到 `2.0.0` 后需重启 DSH NEXT 或重新切换插件以完成实机视觉确认。
- 纯视觉层，不改动窗口管理、布局、缩放、会话内容、模型设置或权限。
- 挂钩的是 DSH 当前前端内部的 `data-dsh-boot` / `__ModuleLoader__` 形状与 CSS Module 哈希，并非公开 API；DSH 升级后可能需要复查。
- `dispose()` 会取消 rAF、tween 与 observer，销毁 WebGL 上下文并移除覆盖层；DPR 上限 2（对话页光学层另限总像素 ≤ 1.4M、30 fps 上限），窗口隐藏/最小化时暂停渲染。
- 插件详情页见 [`Releases/docs/DETAIL.md`](Releases/docs/DETAIL.md)。
- 本项目代码采用 `MIT` 许可；three.js（MIT）与 GSAP 随产物内联，版权归各自作者所有。MOSS / 550W 形象出自《流浪地球》系列，本项目为非官方粉丝向致敬。

## 链接

- [Releases 发布目录](Releases/)
- [npm 页面说明](Releases/README.md)
- [插件详情页文档](Releases/docs/DETAIL.md)
- [项目仓库](https://github.com/hackerpl/dsh-moss)
