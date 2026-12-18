# 红色MOSS主题（dsh-moss）

给 **DeepSeek Harness（DSH Desktop）** 做的纯视觉换肤插件：启动加载页是 MOSS 550W 机械眼，主界面使用红色 MOSS HUD。插件包入口在 `Releases/`，包名 `@hackerpl/dsh-moss`。

- **主界面主题只走 DSH Client 模块**（`Releases/client.js`），启用时挂载，禁用时卸载并清理 DOM / 样式 / WebGL，不写入 `app.asar`。
- **只有启动加载页使用桌面补丁**：DSH Desktop 的 Host 入口（`Releases/index.js`）在插件启用后自动给 `app.asar` 做等长原地补丁，并在禁用且确认 profile 已关闭插件后自动恢复原版；失败不阻塞主界面主题。

## 架构

| 产物 | 作用 |
|---|---|
| `Releases/index.js` | Host 生命周期：确认插件真正启用 → `desktop-patch.js` 自动安装/识别/跳过；`ctx.effect` Dispose 时按 profile 状态恢复。 |
| `Releases/client.js` | DSH Client 模块：theme CSS、ambience、HUD、现有对话页视觉；随插件启停实时生效。 |
| `Releases/boot/{head.html,boot.js}` | 仅启动加载屏资源；head 只含机械眼 CSS，boot.js 只含 eye + status。由桌面补丁写到 `<resources>/moss-boot` 并读取。 |
| `Releases/desktop-patch.js` | 独立可复用的 app.asar 生命周期模块，不依赖 DSH 插件上下文；`patchDesktopBoot()`、`revertDesktopBoot()`、`inspectDesktopBoot()`。 |
| `moss-ui/` | 主界面源码：`hud.src.js`、`theme.css`、`ambience.src.js`、现有对话页视觉相关文件。 |
| `_scratch/moss-eye/` | 启动屏源码：`eye.src.js`、`status.src.js`、`eye.css`。启动页不能引用主界面主题/DOM。 |
| `_build/` | 构建与验证脚本（见下）；另有 `backup-asar.mjs`、`restore-asar.mjs` 手工备份/还原工具。 |
| `_scratch/asar-backup/` | 本次手工任务的备份与原版 asar 快照（已忽略）；自动生命周期使用 `~/.dsh/moss-boot-patch/` 保存首次原版模块和状态。 |

## 构建与验证（仓库根目录，普通 Node 18+，不要用 Electron 写 asar）

```powershell
node _build/build-boot.mjs      # 生成 Releases/index.js、client.js、boot/*、desktop-patch.js；内建语法与产物边界校验
node _build/deploy-main-ui.mjs  # 上一步，并自动更新当前已启用安装的 moss-boot 外部资源（不改 asar）
node _build/verify-desktop.mjs  # 离线校验补丁锚点/原版还原/资源边界，不写安装目录
node _build/patch-desktop.mjs   # 手工命令行补丁；日常由插件 Host 生命周期自动调用
node _build/patch-desktop.mjs --revert  # 手工还原
```

- `_build/make-preview.mjs` 生成独立启动屏预览；`build.mjs`、`validate.mjs`、`inspect.mjs`、`chat-art.mjs` 等属于遗留/辅助脚本，先确认引用路径再使用。
- 修改 `client.js` 相关源码后要重新构建，再刷新当前 Web GUI 页面/重连让 Client 模块重载。修改 Host 入口通常要禁用再启用插件或重启 DSH 才会重新加载。改启动屏资源后要刷新/重开窗口，完整重启才保证新的启动首帧。

## 关键约束

- `Releases/index.js`、`client.js`、`desktop-patch.js`、`boot/*` 是生成物，不手改。
- Host 入口只做生命周期和桌面补丁，**绝不能把主界面 CSS/JS 放回 Host 或启动页**。主界面必须可在禁用插件后干净卸载。
- 启动屏资源不能含主界面主题、Hud、对话页样式，也不含 `</script` / `</style` 字面量。
- 启动屏 DOM/CSS 对灰色加载屏使用自己的 `.moss-*` 命名；保留无资源时原生加载页可用的兜底，不要依赖已删除的全局主界面样式。
- `app.asar` 补丁只允许对匹配到的 `serveWebDocument` 模块做**等长原地覆写**，锚点/哈希随 DSH 版本可能变化。模块运行时每次请求读取 `<resources>/moss-boot` 资源；禁用后资源被删除，即使当前进程还缓存旧补丁模块也不会再注入启动页。
- 自动补丁失败必须不影响 Client 主题；启用时不能因为已有/旧版补丁或备份不可用而卡死加载，禁用只能还原自己安装的补丁。不要删除原版备份；`_scratch/asar-backup` 为本次手工还原保留。
- `app.asar` 修改后必须完整退出并重新启动 DSH 才生效；单刷新窗口不能刷新已加载的主进程模块。DSH 升级会覆盖归档，应由插件自动重新识别并安装。
- 正常退出 DSH 时 profile 仍启用，Dispose 不能撤销启动屏补丁；只有真正关闭插件且 profile 不再启用时才还原（已实现并实测）。
- 自动化验证：`node --check` 各生成 JS、运行 `_build/verify-desktop.mjs`、检查禁用/启用插件后的实时主界面和日志，必要时用截图确认。

## 当前注意

- 工作区还有先前任务的现有对话页视觉改动（`moss-ui/chat-*`、`_build/chat-art.mjs`、`design/`）。本次任务不改动它们，也不把它们并入启动页或 Host。
- 历史 `asar-patch/`、旧 `botanic-moss/` 文档/产物可能过时，冲突时以当前 `Releases/` 和 `_build/build-boot.mjs` 为准。
