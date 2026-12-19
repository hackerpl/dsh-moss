# 红色 MOSS 主题（dsh-moss）

A MOSS-inspired visual theme for DeepSeek Harness (DSH). It turns startup into a mechanical-eye wake-up sequence and keeps a restrained steel-blue / vermilion atmosphere in the main UI.

> 非官方粉丝向视觉作品，灵感来自《流浪地球》系列中的 MOSS / 550W；与相关版权方无隶属或授权关系。

## 你会得到什么

- **启动仪式感**：近黑工程网格、四角定位框、十字标记，机械眼缓缓点亮，带真实加载进度联动。
- **新会话页**：完整的动态机械眼与红色光效，作为界面最具辨识度的名片。
- **普通对话页**：在静态机械眼画作上叠加一层克制的 Three.js/WebGL 透明光学光效层（`moss-ui/chat-optics.src.js`，帧率上限 30 fps、窗口隐藏时自动暂停）；开启 `prefers-reduced-motion`、WebGL 不可用或关闭氛围层时，自动回退为安静的静态背景，文字始终清晰。
- **主界面皮肤**：深钢蓝与朱红贯穿按钮、卡片和状态条，只改颜色/边框/阴影等视觉令牌，不动布局几何。
- **零运行时网络请求**：three.js 与 GSAP 已内联进 `client.js`。
- **可访问性**：尊重 `prefers-reduced-motion`。

## 在 DSH 中安装

包名：`@hackerpl/dsh-moss`（当前版本 `2.0.0`，面向 DSH `0.3.0-rc.3`）

这是一个 DSH Host bundle。插件行已写在随包提供的 [`cordis.patch.yml`](cordis.patch.yml) 中：

```yaml
- insert:
    - id: dsh-moss
      name: '@hackerpl/dsh-moss'
```

在 DSH 的插件管理界面添加该 bundle 并启用即可。若你的 DSH 版本只接受本地目录，先把它装进 profile，再选择安装后的目录：

```sh
npm install @hackerpl/dsh-moss
```

启用后，主界面主题通过 DSH Client 模块实时挂载，关闭插件时实时卸载并恢复原版界面，不修改 `app.asar`。

这里有两件事，作用范围完全不同：

- **主界面主题**：走 DSH Client 模块，禁用即卸载，从不写入 `app.asar`。
- **启动加载页**：只有这一部分会碰桌面安装的 `app.asar`。启用插件时自动做**等长原地补丁**并同步更新 asar 头部 SHA-256，禁用时自动还原；原版备份放在 `~/.dsh/moss-boot-patch/`。

> 在可写的 DSH Desktop 安装上，启用插件时会自动为启动加载页安装 MOSS 机械眼补丁，并在禁用且确认插件已关闭后自动还原原版、有校验地保留备份。改过补丁后必须**完整退出并重启 DSH** 才会生效，单纯刷新窗口只更新主界面。DSH 升级会覆盖 `app.asar`，插件会通过动态扫描 `lib/web-document-*.js` 重新识别；识别不了（锚点/哈希变化）时会**安全跳过**，不影响主界面主题。若你的 DSH 开启了 asar 完整性校验且校验策略拒绝修改，启动屏补丁可能失效，但主界面主题不受影响——补丁失败不会阻塞主题。详情见 [项目仓库](https://github.com/hackerpl/dsh-moss)。

## 查看详情

- [插件详情页文档](https://github.com/hackerpl/dsh-moss/blob/main/Releases/docs/DETAIL.md)
- [项目仓库与源码](https://github.com/hackerpl/dsh-moss)

## 兼容与许可

- **目标版本**：DSH `0.3.0-rc.3`（`engines.dsh: ">=0.3.0-rc.3 <0.4.0-0"`）。`2.0.0` 已将主界面 CSS Module 哈希迁移至 `0.3.0-rc.3`（主版本号递增；不兼容 DSH `0.2.x`）。
- **平台与验证现状**：支持 Windows 与 macOS 上的 DSH Desktop。启动屏补丁通过动态扫描 `lib/web-document-*.js` 定位宿主模块，已在 Windows 以及 macOS（DSH NEXT `2.0.29-next` / DSH `0.3.0-rc.3`）上实测打补丁或识别到已打补丁状态。主界面重构产物已通过离线校验，升级后需重启 DSH NEXT 或重新切换插件启用状态以完成实机视觉确认。
- 纯视觉层，不改动窗口管理、布局、会话内容、模型设置或权限。
- 挂钩的是 DSH 当前前端内部的 `data-dsh-boot` / `__ModuleLoader__` 形状与 CSS Module 哈希，并非公开 API；DSH 升级后可能需要复查。
- **许可说明**：本项目代码采用 `MIT` 许可。three.js（MIT）与 GSAP 随产物内联，版权归各自作者所有并按其原有许可使用。MOSS / 550W 形象出自《流浪地球》系列，本项目为非官方粉丝向致敬。
