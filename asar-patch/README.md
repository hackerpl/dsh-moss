# asar-patch — `app.asar` 首帧补丁（代码与说明分开放）

这个文件夹只管一件事：**DSH Desktop 启动第一帧的 `app.asar` 改造方式**。
主界面主题（Three.js 背景、HUD、令牌）的代码在 `moss-ui/`、`botanic-moss/`、`_build/`，不在这里。

- [README.md](README.md) — 本页，索引与常用命令
- [DETAILS.md](DETAILS.md) — 详细说明：原理、asar 结构、逐段代码、偏移与哈希、回滚、升级重放、验证、坑
- `code/` — 要改/已改的代码与可执行脚本，不含说明文字

## `code/` 内容

| 文件 | 作用 |
|---|---|
| `patch.mjs` | **补丁程序本体**（`_build/patch-desktop.mjs` 的存档副本）。等长改写 `app.asar`、生成 `head.html`/`boot.js`、更新头部 SHA256、备份与回滚 |
| `verify.mjs` | 离线验证器，不重启 DSH，直接加载存档的 patched 模块跑 17 项检查 |
| `web-document.original.js` | 从 asar 中读出的**原版** `lib/web-document-xDASl_if.js`（8708 字节，备份） |
| `web-document.patched.js` | **实际写入 asar 的字节**（同样 8708 字节，末尾是填充注释） |
| `web-document.patch.diff` | 上面两者的精确差异，即"要改的代码"最小集合 |
| `patch.json` | 当前安装的偏移/长度/哈希/时间元数据 |

## 常用命令

在 `D:\Project\dsh-moss` 下，用 bundled Node 执行：

```powershell
$NODE = "C:\Users\优优汇联\.dsh\dsh-runtimes\dsh-next-primary-runtime\dependencies\node\bin\node.exe"

# 只重新生成资源（改了主题/CSS 后用这个，不碰 asar）
& $NODE _build/deploy-main-ui.mjs

# 从零重建 bundle（升级 DSH 后先做这步）
& $NODE _build/build-boot.mjs

# 重新打补丁 / 回滚（会写 app.asar）
& $NODE asar-patch/code/patch.mjs
& $NODE asar-patch/code/patch.mjs --revert
& $NODE asar-patch/code/patch.mjs --assets-only

# 验证
& $NODE asar-patch/code/verify.mjs
& $NODE _build/verify-desktop.mjs
```

改完主题只需刷新桌面窗口（`head.html`/`boot.js` 每次请求都重新读盘），**不需要再动 `app.asar`**。
