![Moss brand mark preview](preview.svg)

# MOSS 550W · 启动界面

按 [改造方案](C:/Users/优优汇联/Desktop/DeepSeek-Harness-MOSS启动界面改造方案.md)
把 DSH 自带的加载屏（`HARNESS` + 转圈 + `Loading plugins…`）完整替换为 MOSS 550W
机械眼启动界面。客户端原有的窗口管理、布局、缩放和启动逻辑一概不动。

## 注入方式

Host 侧通过 `webserver/index-inject` 事件推送两行：`{kind:'style'}` 与
`{kind:'script', placement:'body'}`。前端 `mw(rows)` 会在**插件开始加载之前**
把它们变成 `<style>` / `<script>`（textContent），此时 `[data-dsh-boot]` 已经存在，
但 `__ModuleLoader__.create()` 还没被调用 —— 正好是挂钩真实事件的时机。
内置的 `@deepseek-ai/dsh-client-ui-theme`（`include:ui-theme`）保持启用，两者互不干扰。

CSS 隐藏原加载卡片、把 `[data-dsh-boot]` 背景置为透明；整屏覆盖层是
`document.body` 下、`#root` 的兄弟节点（`position:fixed`），因此 DSH 的
`page.dispose()` 不会把它一起删掉。三项技术全部本地打包进一个内联脚本：
three.js 0.180、gsap 3.15.1、以及下面的自研引擎，无任何网络请求。

## 视觉与渲染

- 近黑背景 + 低对比工程网格、噪点、四角定位框、十字标记；左上 `deepseek` 与红色 `HARNESS` 徽标。
- 机械眼：three.js 分别建金属外壳、固定环、螺丝、光圈叶片和凸面玻璃；车削纹理与粗糙度用程序化 CanvasTexture。
- 红色光学核心：GLSL ShaderMaterial 生成放射状虹膜、同心纹理、白红核心与向两侧衰减的水平光束；辉光只作用于发光部件。
- SVG 绘制静态刻度、定位框、两段反向旋转的红色弧线、底部信号波形；`TERMINAL ID 550W` 与 `SYSTEM BOOT` 常驻。
- `M O S S` 宽体字标、红色分隔线、中文状态 + 闪烁光标、英文等宽状态、当前任务的 monospace 明细行。

## 启动动效

GSAP Timeline 编排通电 → 归位 → 点亮 → 自检 → 等待，约 1.5–2 秒，阶段允许交叠：
网格/边框渐显与金属高光扫过、各环差速转动停稳、光圈叶片展开回弹、核心暗红转白红、
光束展开、刻度依次亮起、定位框内收 16–24px、字标逐字显现。等待阶段外环持续旋转
（顺时针 2.8s/周，内环逆时针 5.6s/周）、核心 ±5% / 2.5s 呼吸、波形向左滚动。
尊重 `prefers-reduced-motion`，WebGL 不可用时降级为 SVG 加载环，文字与错误处理照常。

## 真实状态联动

`status.src.js` 优先订阅真实初始化事件：防御性地包装 `__ModuleLoader__.create`、
`n.entries.start`（拿到 Cordis loader 后监听 `internal/status`）与 `n.prefetch`，
从 `n.manifest.plugins` 取真实总数；同时用 `MutationObserver` 观察 `[data-dsh-boot]`
作为兜底，从 `--dsh-boot-arc` 反推进度、识别失败卡片与根节点移除。
真实插件名映射到方案中的候选文案（中/英双行），真实插件 id 显示在明细行；
`active/total` 作为进度，不显示百分比。事件密集时合并，阶段切换核心轻微脉冲，
加载失败显示真实错误并恢复原卡片以保留 DSH 自带的重试/跳过/退出。

## 进入主界面

收到就绪（boot 根节点移除）后：旋转环减速归位、核心短暂提亮、状态切为
`SYSTEM ONLINE`，机械眼与字标平滑移动缩放，主界面淡入，覆盖层在 0.6–0.8 秒内
淡出并释放 WebGL 资源。

## 性能

DPR 上限 2，ResizeObserver 保持镜头正圆；窗口隐藏/最小化暂停渲染；
启动 60 FPS 目标、等待阶段降至约 30 FPS；限制辉光范围，不做全屏后处理。
`dispose()` 取消 rAF、tween 与 observer，销毁 WebGL 上下文并移除覆盖层。

## 维护

源码在 `_scratch/moss-eye/`（`eye.src.js`、`eye.css`、`status.src.js`），
用 `node _build/build-boot.mjs` 重新生成 `index.js`。挂钩的是当前前端 bundle 的
`data-dsh-boot` 属性与 `__ModuleLoader__` 形状，**不是公开 API**，DSH 升级后需复查。
