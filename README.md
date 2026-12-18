# 红色 MOSS 主题（dsh-moss）

> 让 DeepSeek Harness（DSH）的每一次开启，都像 MOSS 550W 从休眠中醒来：机械眼启动、深钢蓝／朱红主界面，以及普通对话页里安静的静态背景。

> 当前发布包：**`@hackerpl/dsh-moss`**，交付目录为本仓库的 [`Releases/`](Releases/)。这是非官方粉丝向视觉作品，灵感来自《流浪地球》系列，与相关版权方无隶属或授权关系。

A MOSS-inspired visual theme for DeepSeek Harness (DSH). It turns startup into a mechanical-eye wake-up sequence and keeps a restrained steel-blue / vermilion atmosphere in the main UI.

## 当前项目结构

```text
.
├── Releases/                 # 可发布的 npm 包 / DSH bundle（唯一交付目录）
│   ├── package.json          # @hackerpl/dsh-moss，private: false
│   ├── cordis.patch.yml      # 插件注册行：name: '@hackerpl/dsh-moss'
│   ├── index.js              # 生成物：内联 three / gsap 与 host 插件逻辑
│   ├── icon.svg
│   ├── locale/{en,zh}.json   # 插件标题、简介、详情页路径
│   ├── docs/DETAIL.md        # 插件详情页正文
│   ├── docs/preview.svg      # 详情页预览图
│   └── README.md             # npm 页面说明
├── moss-ui/                  # 常驻主界面层源码
│   ├── ambience.src.js       # Three.js GLSL 背景
│   ├── hud.src.js            # HUD 与系统状态联动
│   └── theme.css             # 设计令牌 / UI 皮肤
├── _scratch/moss-eye/        # 启动屏源码（eye.src.js / eye.css / status.src.js）
├── _build/                   # 构建 / 部署 / 补丁脚本（见「构建现状」）
└── README.md
```

原 `botanic-moss/`（本地插件包）与 `asar-patch/`（app.asar 补丁归档）已从工作树移除；发布产物与插件资源统一由 `Releases/` 承载。

## 效果概览

- **启动屏**：近黑工程网格、四角定位框、十字标记；three.js 机械眼（金属外壳 / 固定环 / 螺丝 / 光圈叶片 / 凸面玻璃）与 GLSL 红色核心；SVG 刻度、反向双弧、信号波形；`M O S S` 字标 + `TERMINAL ID 550W` + 中英双语状态。
- **动效**：GSAP Timeline 编排「通电 → 归位 → 点亮 → 自检 → 等待」，约 1.5–2 秒；等待时外环顺时针、内环逆时针旋转，核心呼吸，波形滚动。尊重 `prefers-reduced-motion`。
- **真实状态联动**：挂钩 `__ModuleLoader__.create()`、`entries.start`、`internal/status` 与 `prefetch`，从 `manifest.plugins` 取真实总数，`active/total` 作为进度；`MutationObserver` 观察 `[data-dsh-boot]` 作为兜底。
- **常驻主界面**：Three.js GLSL 深空背景、随系统状态（idle/input/thinking/generating/executing/completed/error）变化的 HUD 与信号波形、设计令牌皮肤；只覆盖颜色/边框/阴影/字体/透明度，不碰布局几何。
- **普通对话页**：只保留一层静态淡背景，不播放动画、不占用 WebGL，文字始终清晰。
- **零运行时网络请求**：three.js 与 GSAP 已内联进 `Releases/index.js`。

## 安装与使用

包名：`@hackerpl/dsh-moss`。它是一个 DSH Host bundle，插件行已写在 [`Releases/cordis.patch.yml`](Releases/cordis.patch.yml) 中：

```yaml
- insert:
    - id: dsh-moss
      name: '@hackerpl/dsh-moss'
```

任选一种方式：

- 在 DSH 插件管理界面添加该 bundle 并启用；
- 若 DSH 版本只接受本地目录，先把包装进 profile，再选择安装后的目录：

  ```powershell
  npm install @hackerpl/dsh-moss
  ```

启用后重载 Web GUI 窗口：新会话页显示完整动态机械眼与光效，普通对话页保持静态背景。

> 桌面首帧的 `app.asar` 等长补丁属于旧仓库中的高级可选步骤，**不包含在本 npm 包内**；相关归档已删除，当前不要直接运行补丁脚本。

## 构建现状（重要）

[`Releases/index.js`](Releases/index.js) 是生成物，不要手改。源码仍在 `moss-ui/` 与 `_scratch/moss-eye/`，但 `_build/` 下的脚本是按已删除的旧目录写的，**当前不能原样运行**：

- `_build/build-boot.mjs` 输出仍指向 `botanic-moss/index.js`；
- `_build/deploy-main-ui.mjs`、`_build/make-preview.mjs` 与 `_scratch/verify-*.mjs` 仍从 `botanic-moss/index.js` 读取；
- `_build/validate.mjs` 仍检查 `botanic-moss/client.src.js`、`client.js` 等历史文件；
- `_build/patch-desktop.mjs` 仍引用 `botanic-moss/index.js`，且回退路径依赖已删除的 `asar-patch/code/web-document.original.js`。

若要重新构建，需要先把这些路径改为 `Releases/`，并重新准备补丁备份与回退依据。发布 npm 包本身不依赖这些脚本：`Releases/` 目录已经是可发布状态。

## 发布 npm

在 `Releases/` 目录执行：

```powershell
Set-Location 'D:\Project\dsh-moss\Releases'

# 联网后确认包名/版本可用；返回 404 表示可发
npm view @hackerpl/dsh-moss version

npm login
npm publish
```

`package.json` 已设置 `private: false` 与 `publishConfig.access: public`。npm 不允许重复发布同一版本号，升级时先递增 `version`。详细说明见 [`Releases/README.md`](Releases/README.md)。

## 兼容与许可

- 适用于 Windows 上的 DSH Desktop；纯视觉层，不改动窗口管理、布局、缩放、会话内容、模型设置或权限。
- 挂钩的是 DSH 当前前端内部的 `data-dsh-boot` / `__ModuleLoader__` 形状，并非公开 API；DSH 升级后可能需要复查。
- `dispose()` 会取消 rAF、tween 与 observer，销毁 WebGL 上下文并移除覆盖层；DPR 上限 2，窗口隐藏/最小化时暂停渲染。
- 插件详情页见 [`Releases/docs/DETAIL.md`](Releases/docs/DETAIL.md)。
- three.js（MIT）与 GSAP 随产物内联，版权归各自作者所有。MOSS / 550W 形象出自《流浪地球》系列，本项目为非官方粉丝向致敬。

## 链接

- [Releases 发布目录](Releases/)
- [npm 页面说明](Releases/README.md)
- [插件详情页文档](Releases/docs/DETAIL.md)
- [项目仓库](https://github.com/hackerpl/dsh-moss)
