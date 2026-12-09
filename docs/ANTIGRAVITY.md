# Antigravity 任务与 Google Gemini 订阅

任务小窗把每个 Antigravity 会话单列一行。✦ 旁边优先显示聊天标题，其次是项目名，二者都没有时只显示模型。右侧显示运行、提问、完成、出错或中断。与 Codex 同时运行时，两边各占一行。鲸鱼菜单的「桌面 → 显示聊天标题」同时控制任务小窗和工作台。

## 安装

1. 安装 Antigravity 和支持 `agy usage --json` 的官方 CLI（1.5.22 或更新版本）。使用自己的订阅账户登录，运行 `agy usage --json` 确认有 Gemini 模型组。[Google 安装说明](https://antigravity.google/download)
2. 将本仓库保存在固定目录，使用 Node.js 24 或更新版本。在 macOS 运行 `npm run install:mac`。在 Windows 的 PowerShell 中依次运行 `node scripts/install-desktop.mjs` 和 `pwsh -NoProfile -File .\scripts\install-windows.ps1`。
3. 在 Antigravity 开一个新会话或继续工作。在鲸鱼右上方的任务小窗看状态，菜单里的「桌面 → 任务小窗」可以重新打开它。

安装器在检测到 Antigravity 后会把 `bigfatfish-task-monitor` 加到用户主目录下的 `.gemini/config/hooks.json`。如果先装了鲸鱼，再装 Antigravity，重新运行鲸鱼安装器即可。App、CLI 和独立 IDE 共用这个全局 hook 位置。保留其他 hook 和用户对本组的停用设置。[Google 生命周期 hook](https://antigravity.google/docs/hooks/)

## 额度与状态

- 任务小窗底部有 `Gemini 5h` 和 `7d`。点角色下方的 ▾ 可以看「Google Gemini」账户。需要马上更新时，打开「额度管理 → 账户 → Google Gemini 订阅 → 立即刷新」。
- 挂件约每五分钟调用一次 `agy usage --json`。两个百分比对应当前 Google 账户的 Gemini 模型组。Google 给出重置时间时按本地时间显示，某个窗口过期后会等待新读数。查询失败时在额度管理里查看提示。[Google 额度命令](https://antigravity.google/docs/cli/commands/usage/)
- 任务状态来自新收到的 hook。挂件只保存会话标识、模型、工作目录、状态和时间。关闭挂件时也会记录状态，下次启动可看到近期会话。完成半小时后显示空闲，两小时无活动后移出小窗。
- 在仓库中运行 `node scripts/control.mjs agents` 检查任务行，`node scripts/control.mjs quotas` 检查挂件实际显示的额度。交接或反馈时只需提供状态、百分比和时间。

## 移除

macOS 运行 `npm run uninstall:mac`，Windows 运行 `pwsh -NoProfile -File .\scripts\uninstall-windows.ps1`，可停用挂件及自启动并移除本组 hook。仅移除 Antigravity 接入时，在仓库中运行 `node scripts/manage-antigravity.mjs uninstall` 并重启挂件。
