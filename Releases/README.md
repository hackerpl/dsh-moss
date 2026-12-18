# 红色 MOSS 主题（dsh-moss）

A MOSS-inspired visual theme for DeepSeek Harness (DSH). It turns startup into a mechanical-eye wake-up sequence and keeps a restrained steel-blue / vermilion atmosphere in the main UI.

> 非官方粉丝向视觉作品，灵感来自《流浪地球》系列中的 MOSS / 550W；与相关版权方无隶属或授权关系。

## 你会得到什么

- **启动仪式感**：近黑工程网格、四角定位框、十字标记，机械眼缓缓点亮，带真实加载进度联动。
- **新会话页**：完整的动态机械眼与红色光效，作为界面最具辨识度的名片。
- **普通对话页**：只保留一层静态淡背景，不播放动画，不占用 WebGL，文字始终清晰。
- **主界面皮肤**：深钢蓝与朱红贯穿按钮、卡片和状态条，只改颜色/边框/阴影等视觉令牌，不动布局几何。
- **零运行时网络请求**：three.js 与 GSAP 已内联进 `index.js`。
- **可访问性**：尊重 `prefers-reduced-motion`。

## 在 DSH 中安装

包名：`@hackerpl/dsh-moss`

这是一个 DSH Host bundle。插件行已写在随包提供的 [`cordis.patch.yml`](cordis.patch.yml) 中：

```yaml
- insert:
    - id: dsh-moss
      name: '@hackerpl/dsh-moss'
```

在 DSH 的插件管理界面添加该 bundle 并启用即可。若你的 DSH 版本只接受本地目录，先把它装进 profile，再选择安装后的目录：

```powershell
npm install @hackerpl/dsh-moss
```

启用后重载 Web GUI 窗口：新会话页显示完整动态机械眼，普通对话页保持静态背景。

> 桌面首帧的 `app.asar` 补丁属于源码仓库中的高级可选步骤，**不包含在本 npm 包内**。需要时见 [项目仓库](https://github.com/hackerpl/dsh-moss)。

## 查看详情

- [插件详情页文档](https://github.com/hackerpl/dsh-moss/blob/main/botanic-moss/docs/DETAIL.md)
- [项目仓库与源码](https://github.com/hackerpl/dsh-moss)

## 兼容与许可

- 适用于 Windows 上的 DSH Desktop；纯视觉层，不改动窗口管理、布局、会话内容、模型设置或权限。
- 挂钩的是 DSH 当前前端内部的 `data-dsh-boot` / `__ModuleLoader__` 形状，并非公开 API；DSH 升级后可能需要复查。
- three.js（MIT）与 GSAP 随产物内联，版权归各自作者所有。MOSS / 550W 形象出自《流浪地球》系列，本项目为非官方粉丝向致敬。
