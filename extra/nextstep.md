# BigFatFish Windows 验收

Updated 2026-12-09 11:25 Asia/Shanghai

Checked 2026-12-09 11:25 Asia/Shanghai

## 当前状态

- 基于上游 v0.3.0 的 `feature/antigravity-monitor` 接入 Antigravity 生命周期 hook、Google Gemini 订阅额度及 DSH 原版小鲸鱼的余额账本。
- Mac 上已通过 Antigravity App（Gemini 4 Neon High）和 CLI（Gemini 4 Neon Low）发出真实测试任务，鲸鱼收到了完成事件。CLI 测试期间，鲸鱼同时观察到 Codex 与 Neon 正在运行。
- Claude Code 的交互式 Pro 会话已实际产生完成状态和 5 小时、每周额度。DSH 读取器识别了本机既有任务记录，原版小鲸鱼 0.4.2 的活动账本提供了账户余额。
- Mac 任务小窗已实测「显示聊天标题」开关。Codex 和 Neon 桌面聊天显示了各自的标题，无标题的 Neon CLI 聊天显示项目名。关闭开关后，无项目的 Neon 显示模型名。Claude 状态栏和 DSH 投影均已读到真实标题和模型。
- Codex 订阅按时长识别每个窗口。Mac 上已将只有每周窗口的官方账户读数与挂件核对，小窗底部已显示 Codex 周剩余。
- 193 项自动测试、源码检查、Electron 首次启动及进程重启测试均已通过。Mac 工作台与小窗已显示同一聊天标题。
- Windows 已实现 CLI 定位、用户级 hook 配置和安装入口。原生桌面运行、账户授权和登录触发器仍需在 PC 验收。

## Windows 实机验收

1. 在稳定的源码目录使用当前用户安装桌面组件和计划任务。检查已有 hooks，自启动和应用状态。
2. 用同一时间的 Codex 和 Gemini Neon 任务验证浮窗。对照各应用的聊天标题，验证项目名、模型名回退，以及关闭开关后重启的效果。
3. 对照 Codex 的实际订阅窗口和 Google 官方 `agy usage --json`，检查小窗底部与额度管理。
4. 启用已安装的 Claude Code 接入，对照真实订阅快照。有 DSH 时确认最近任务和原版小鲸鱼账本。重启挂件后核对配置仍有效。

接入和移除步骤见 [Antigravity](../docs/ANTIGRAVITY.md)、[Claude Code](../docs/CLAUDE-USAGE.md) 和 [DeepSeek 余额](../docs/QUOTA.md)。
