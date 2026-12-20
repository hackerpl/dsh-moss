# 红色 MOSS 主题（dsh-moss）

DeepSeek Harness（DSH）的桌面启动屏会随加载进度点亮 MOSS 550W 机械眼。新会话页显示主机运行状态，六个会话标签沿用石墨黑与朱红配色。

当前构建的 **`@hackerpl/dsh-moss` `2.0.0`** 面向 DSH `0.3.0-rc.3`，交付目录为 [`Releases/`](Releases/)。这是非官方粉丝作品，灵感来自《流浪地球》系列，与相关版权方无隶属或授权关系。

A MOSS-inspired theme for DeepSeek Harness with a mechanical-eye startup screen, live host metrics and WebGL effects that pause when the page is hidden.

## 当前项目结构

```text
.
├── Releases/                 # 可发布的 npm 包 / DSH bundle（唯一交付目录）
│   ├── package.json          # @hackerpl/dsh-moss@2.0.0，private: false，license: MIT
│   ├── cordis.patch.yml      # DSH 插件注册
│   ├── index.js              # Host 入口，管理启动屏补丁及只读系统指标接口
│   ├── client.js             # Client 入口，挂载和卸载主题、背景与 HUD
│   ├── desktop-patch.js      # app.asar 启动屏补丁、校验与还原实现
│   ├── boot/head.html        # 启动屏样式与脚本引用
│   ├── boot/boot.js          # 仅启动屏机械眼与真实加载状态
│   ├── icon.svg
│   ├── locale/{en,zh}.json   # 插件标题、简介、详情页路径
│   ├── docs/DETAIL.md        # 插件详情页正文
│   ├── docs/preview.svg      # 详情页预览图
│   ├── LICENSE               # 项目 MIT 许可
│   ├── THIRD_PARTY_NOTICES.md # 内联依赖及其许可
│   └── README.md             # npm 页面说明
├── moss-ui/                  # 常驻主界面层源码
│   ├── scheduler.src.js      # 新会话页 WebGL 与状态栏波形的共享动画调度器
│   ├── ambience.src.js       # Three.js GLSL 新会话页背景
│   ├── chat-optics.src.js    # 普通对话页 Three.js 透明光学光效层（30 fps 上限 + 静态回退）
│   ├── hud.src.js            # HUD 与系统状态联动
│   ├── theme.css             # 共享材质、主界面与新会话页
│   ├── rails.css             # 导航、会话树和右侧工具面板
│   ├── pages.css             # 通用控件、插件、自动化与机器人
│   ├── overlays.css          # 设置、弹窗与菜单
│   ├── analytics.css         # 上下文洞察与 Mnemon 记忆
│   ├── chat.css              # 对话页布局与机械眼画作容器样式
│   ├── chat-controls.css     # 对话页输入与控件皮肤
│   ├── chat-messages.css     # 对话页消息卡片与排版皮肤
│   └── views.css             # 轨迹、上下文、编队、记忆系统和统计的全宽视图
├── design/                   # 视觉设计源文件与画作
│   ├── MOSS-550W-V2.mp4      # 动效参考视频
│   ├── MOSS-550W-V2.svg      # 构建时提取装饰层的矢量画作
│   └── 赤焰机械之眼.png       # 机械眼参考图
├── _scratch/moss-eye/        # 启动屏源码（eye.src.js / eye.css / status.src.js）
├── _build/                   # 构建 / 部署 / 补丁脚本（见「构建与桌面首帧注入」）
└── README.md
```

## 效果概览

- **桌面启动屏** 在工程网格上点亮机械眼。Three.js、GLSL 和 GSAP 驱动光圈、红色核心与信号波形。启动状态根据 `__ModuleLoader__` 和插件清单更新，加载页 DOM 作为后备信号。
- **主界面** 包括新会话页、导航、会话树、右侧工具面板、插件、自动化、机器人和设置。主题调整外观、间距和侧栏宽度，保留宿主的窗口管理、会话内容、模型设置和权限。
- **六个会话标签** 包括对话、轨迹、上下文、编队、记忆系统和统计。可用标签取决于 DSH 启用的功能。标题栏、标签栏和输入框沿用相同样式。切到「对话」之外的标签时，`hud.src.js` 会卸载对话光效并设置 `data-moss-view`，由 [moss-ui/views.css](moss-ui/views.css) 提供全宽视图，保留滚动、缩放与图表的状态配色。
- **对话光效** 由 [chat-optics.src.js](moss-ui/chat-optics.src.js) 在宽屏机械眼插画上叠加，最高 30 fps，设备像素比上限 2，总像素约 140 万以内。页面隐藏时暂停，空间不足时收起插画。WebGL 不可用或关闭氛围层时，宽屏保留静态插画。
- **本地资源** 随包提供。启动屏和主界面都内联了用到的 Three.js 模块。只有启动屏使用 GSAP 和 CSSPlugin。

## 系统状态与动画

新会话页的状态栏显示时钟、波形、CPU 与 GPU 占用率、内存占用率和网络收发总速率。数据来自运行 DSH Host 的设备。远程连接时，读数来自服务器。平台不支持或尚未采样的指标显示为 `--`。

指标可见时，Client 约每 2 秒请求一次只读接口 `GET /api/moss.telemetry`。隐藏指标或离开新会话页后，该窗口停止请求。[Host 采集器](_build/telemetry.src.mjs)在最后一次请求约 4 秒后停止采集 GPU 和网络数据。Windows 使用后台 PowerShell 进程，Linux 从 `/proc/net/dev` 读取网络计数。非 Windows 系统尝试通过 `nvidia-smi` 读取 GPU 占用率。

[动画调度器](moss-ui/scheduler.src.js)让新会话背景与状态栏波形共用一个动画循环。页面隐藏时暂停，恢复时排除隐藏期间的时间，准星和呼吸光延续原有进度。波形和时钟各自在不可见时停止更新。流式回复期间，[HUD](moss-ui/hud.src.js) 会过滤仅涉及消息内容的变化，减少重复扫描。

启用主题时，系统的「减少动态效果」设置会让状态栏波形保持静止。启动机械眼、新会话背景与对话光效默认仍会播放。宿主可在加载对应脚本前设置 `globalThis.__MOSS_RESPECT_REDUCED_MOTION__ = true`，让这些动效也遵循系统偏好。

[性能验收报告](MOSS_性能验收_20261220.md)记录了测试环境、原始数据及复测方法。隐藏状态和窄窗口测试通过。当前软件渲染环境下，前台渲染进程 CPU 未达到预期降幅，物理 GPU 和显存占用尚未验证。

## 安装与使用

`@hackerpl/dsh-moss` 2.0.0 要求 Node.js 20 或以上，面向 DSH `0.3.0-rc.3`。包声明的 DSH 范围为 `>=0.3.0-rc.3 <0.4.0-0`，不兼容 DSH 0.2.x。

在 DSH 插件管理中添加此 bundle 并启用。[cordis.patch.yml](Releases/cordis.patch.yml) 随包提供。使用本地构建时，选择 [Releases/](Releases/) 目录。通过 npm 安装时，在 DSH 的 profile 目录执行以下命令，再选择 `node_modules/@hackerpl/dsh-moss`。

```sh
npm install @hackerpl/dsh-moss
```

主界面通过 DSH Client 实时挂载和卸载，禁用后移除主题样式、覆盖层和渲染循环。运行 `dsh web` 等未检测到 `app.asar` 的环境时，插件静默跳过启动屏补丁及其还原步骤。

**桌面端启用插件会尝试修改安装目录中的 `app.asar`。** 启动屏需要可写的安装目录。补丁安装后，请**完整退出并重启 DSH**，仅刷新窗口无法重新加载桌面进程中的模块。安装失败时，主界面主题仍可加载。修改归档可能触发宿主完整性检查，影响下次启动。若无法启动，请用官方安装包恢复应用。

卸载前先禁用插件。确认当前 profile 已禁用后，插件会尝试校验并恢复原版模块，移除启动屏资源。若只是退出 DSH 且 profile 中仍启用该插件，补丁会保留。请保留 `~/.dsh/moss-boot-patch/` 中的原版模块备份和状态文件。

## 构建与桌面首帧注入

在仓库根目录用 Node.js 20 或以上版本构建。请修改 `moss-ui/`、`_scratch/moss-eye/`、`design/MOSS-550W-V2.svg` 或 `_build/` 中的源码。以下命令会生成 `Releases/{index.js,client.js,desktop-patch.js,boot/*}` 并检查脚本语法与资源边界。

```sh
npm ci --prefix _build
node _build/build-boot.mjs
```

### 桌面补丁机制

[Host 入口](Releases/index.js) 管理启动屏补丁并注册只读系统指标接口。[补丁模块](_build/desktop-patch.src.mjs) 从环境变量 `DSH_ASAR` 或进程参数查找归档，动态扫描 `lib/web-document-*.js`，将原版模块保存为 `~/.dsh/moss-boot-patch/module.original`，在同目录下的 `state.json` 记录归档、模块路径和哈希。

插件等长替换匹配到的模块，更新归档头部对应的 SHA-256，保持其余文件的偏移不变。`boot/head.html` 和 `boot/boot.js` 写到归档旁的 `moss-boot/`。主界面主题只由 [Client 入口](Releases/client.js) 加载，不写入归档。

DSH 升级或重装可能覆盖归档。再次启用插件时，插件会重新识别宿主模块。如果无法识别，检查 Host 日志中的 `[moss-desktop]` 警告。请勿用旧版本归档覆盖新安装。

### 手动维护

正常启停插件无需运行以下脚本。手动工具支持通过 `DSH_ASAR` 显式指定目标归档。macOS 默认查找 `/Applications/DSH NEXT.app/Contents/Resources/app.asar`。Windows 或自定义安装请先指定 `DSH_ASAR`。可用 `MOSS_ASSET_DIR` 指定启动资源目录。

```sh
node _build/verify-desktop.mjs               # 离线检查已安装的补丁和首帧资源
node _build/deploy-main-ui.mjs               # 重新构建并刷新已启用的启动屏资源
node _build/patch-desktop.mjs                # 向目标归档安装或刷新补丁
node _build/patch-desktop.mjs --assets-only  # 只刷新启动资源
node _build/patch-desktop.mjs --revert       # 还原原版加载模块
```

另有 `_build/backup-asar.mjs` 和 `_build/restore-asar.mjs` 用于手动备份与恢复整个归档，备份位于 `_scratch/asar-backup/`。这两个旧工具默认使用 Windows 路径，备份脚本还依赖旧版模块名。使用前请核对目标路径、模块名与宿主版本。整包恢复会覆盖备份之后的其他改动。

## 发布 npm

在仓库根目录使用 Node.js 20 或以上版本，浏览器回归测试需要本机 Chrome。[打包脚本](_build/pack-release.mjs)先核对 `Releases/` 下的 15 个交付文件。缺失文件、多余目录、符号链接和隐藏元数据（如 `._*`）都会中止打包，并列出相关路径。脚本不会删除这些文件。检查通过后，脚本在临时目录打包，再核对包内清单和 `0644` 权限，将压缩包写入 `output/npm/`。

```sh
node _build/build-boot.mjs
node --test _build/desktop-patch.test.mjs _build/performance.test.mjs _build/pack-release.test.mjs
node _build/pack-release.mjs
npm publish --dry-run --offline --ignore-scripts --access public ./output/npm/hackerpl-dsh-moss-2.0.0.tgz
```

以上步骤不会发布。正式发布前，在桌面端确认启动屏、会话各标签和插件启停，核对 npm 账号的作用域权限及版本可用性。确认后使用 `npm publish --access public ./output/npm/hackerpl-dsh-moss-2.0.0.tgz` 上传同一个已验收的压缩包。版本号变化时同步调整文件名。

当前版本为 **`2.0.0`**（因迁移主界面 CSS Module 哈希至 DSH `0.3.0-rc.3` 破坏了对 `0.2.x` 的兼容性，按 SemVer 执行主版本递增）。`package.json` 已设置 `private: false`、`publishConfig.access: public`、`license: MIT` 与 `engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`。npm 不允许重复发布同一版本号，升级时先递增 `version`。详细说明见 [`Releases/README.md`](Releases/README.md)。

## 兼容与许可

桌面启动屏面向 Windows 与 macOS。主题依赖宿主内部的 `data-dsh-boot`、`__ModuleLoader__` 和 CSS Module 类名，DSH 更新后可能需要重新适配。

项目原创代码采用 [MIT 许可](LICENSE)。内联的 Three.js 与 GSAP 各自适用原有许可，详见 [第三方声明](Releases/THIRD_PARTY_NOTICES.md)。MOSS 与 550W 形象来自《流浪地球》系列，本项目为非官方粉丝作品。

## 链接

- [Releases 发布目录](Releases/)
- [npm 页面说明](Releases/README.md)
- [插件详情页文档](Releases/docs/DETAIL.md)
- [项目仓库](https://github.com/hackerpl/dsh-moss)
