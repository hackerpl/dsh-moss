# 红色 MOSS 主题（dsh-moss）

为 DeepSeek Harness（DSH）换上石墨黑与朱红配色。桌面端启动时，机械眼随加载进度点亮。进入工作台后，侧栏、会话、插件、自动化、机器人和设置页沿用相同的金属面板与朱红选中标记。

Red MOSS Theme for DeepSeek Harness adds a mechanical eye at desktop startup, a live system monitor on the new session page and a graphite and vermilion palette across six conversation tabs. Background effects pause when the page is hidden. This unofficial fan project draws inspiration from *The Wandering Earth*.

## 新会话页与系统状态

新会话页底部显示时钟、波形和运行 DSH Host 的设备状态。CPU、GPU 和内存显示占用率，NET 显示收发合计速率。远程连接时，读数来自服务器。平台不支持某项指标或尚未取得样本时，该项显示 `--`。

指标可见时，主题约每 2 秒向 DSH Host 请求一次读数。窗口变窄时，隐藏的指标、波形和时钟分别停止更新。页面隐藏时，背景动画和状态栏更新暂停。回到新会话页后，准星和呼吸光从暂停处继续。

## 会话标签

**对话、轨迹、上下文、编队、记忆系统、统计** 共用标题栏、标签栏和输入框样式。可用标签取决于 DSH 启用的功能。

- **对话** 在宽屏下展示机械眼插画与最高 30 fps 的 WebGL 光效，空间不足时收起插画。页面隐藏时光效暂停。关闭氛围层或 WebGL 不可用时，宽屏保留静态插画。
- **其余五个标签** 使用全宽内容区，保留时间线、图表、表格的滚动和状态配色。切换到这些标签时，对话光效停止渲染。

流式回复期间，主题会跳过仅涉及消息内容的更新，减少反复检查页面布局的次数。图像、脚本和样式均随包提供。

**减少动态效果**　启用主题时，系统的「减少动态效果」设置会让状态栏波形保持静止。启动机械眼、新会话背景与对话光效默认仍会播放。若宿主在加载主题脚本前设置 `globalThis.__MOSS_RESPECT_REDUCED_MOTION__ = true`，这些动效也会遵循系统偏好。

## 安装与启停

`@hackerpl/dsh-moss` 2.0.0 面向 DSH `0.3.0-rc.3`，要求 Node.js 20 或以上。包声明的 DSH 版本范围为 `>=0.3.0-rc.3 <0.4.0-0`，不兼容 DSH 0.2.x。

在 DSH 插件管理中添加该 bundle 并启用。若只接受本地目录，在 DSH 的 profile 目录安装后，选择 `node_modules/@hackerpl/dsh-moss`。插件注册信息随包放在 [cordis.patch.yml](cordis.patch.yml)。

```sh
npm install @hackerpl/dsh-moss
```

主界面主题随插件启停实时加载和卸载。主题会调整布局、间距和侧栏宽度，保留会话内容、模型设置与权限。运行 `dsh web` 等未检测到 `app.asar` 的环境时，插件会静默跳过桌面启动屏补丁。

## 桌面启动屏会修改安装文件

在 Windows 或 macOS 的 DSH Desktop 上，启用插件会尝试修改安装目录中的 `app.asar`。插件会备份原版加载模块，等长替换该模块、更新归档头部的 SHA-256，并将启动资源放入归档旁的 `moss-boot/`。主界面主题由 DSH Client 加载，独立于启动屏。

- **生效**　补丁安装后，请完整退出并重新启动 DSH。仅刷新窗口无法重新加载桌面进程中的模块。
- **还原**　卸载前先禁用插件。确认当前 profile 已禁用后，插件会尝试校验并恢复原版模块、移除启动资源。保留 `~/.dsh/moss-boot-patch/` 中的备份与状态文件。正常退出 DSH 时若插件仍启用，补丁会保留。
- **兼容性**　安装目录不可写或宿主模块无法识别时，补丁可能失败，主界面主题仍可加载。修改归档可能触发宿主的完整性检查，影响下次启动。若无法启动，请用官方安装包恢复应用。DSH 更新可能覆盖补丁或改变界面样式，升级后请检查显示效果。

## 许可与链接

项目原创代码采用 [MIT 许可](LICENSE)。内联的 Three.js 和 GSAP 各自适用原有许可，详见 [第三方声明](THIRD_PARTY_NOTICES.md)。本主题灵感来自《流浪地球》系列中的 MOSS / 550W，与相关版权方无隶属或授权关系。

[插件详情](https://github.com/hackerpl/dsh-moss/blob/main/Releases/docs/DETAIL.md) · [项目仓库](https://github.com/hackerpl/dsh-moss)
