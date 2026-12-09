# BigFatFish Windows 验收

Updated 2026-12-09 16:40 Asia/Shanghai

Checked 2026-12-09 16:40 Asia/Shanghai

## 当前状态

- 基于上游 v0.3.0 的 `feature/antigravity-monitor` 接入 Antigravity 生命周期 hook、Google Gemini 订阅额度及 DSH 原版小鲸鱼的余额账本。
- Mac 上已通过 Antigravity App（Gemini 4 Neon High）和 CLI（Gemini 4 Neon Low）发出真实测试任务，鲸鱼收到了完成事件。CLI 测试期间，鲸鱼同时观察到 Codex 与 Neon 正在运行。
- Claude Code 的交互式 Pro 会话已实际产生完成状态和 5 小时、每周额度。DSH 读取器识别了本机既有任务记录，原版小鲸鱼 0.4.2 的活动账本提供了账户余额。
- Mac 任务小窗已实测「显示聊天标题」开关。Codex 和 Neon 桌面聊天显示了各自的标题，无标题的 Neon CLI 聊天显示项目名。关闭开关后，无项目的 Neon 显示模型名。Claude 状态栏和 DSH 投影均已读到真实标题和模型。
- 小窗、工作台和额度详情使用 `21h29m`、`1d21h29m` 倒计时，也支持只有每周窗口的 Codex 账户。Mac 浮窗的共用额度区已看到 Claude、Codex、Gemini 与 DeepSeek。
- Mac 的「深海夜光」浮窗已实际显示左栏本机 Codex 和右栏 5 个来自同一 Windows 设备的 Claude Remote Control 会话。设备在本机命名为 `Windows PC`。标题和最近状态来自 Claude 桌面端，已观察到同一会话从处理中转为待处理。两分钟未更新时保留最近状态，一天后移出。
- 两端鲸鱼也可通过配对的加密共享目录交换 Codex 和 Claude 的主机事件。Mac 已生成公开配对码，Electron 双端模拟已核对来源、分栏和详情。真实 PC 双向同步尚待验收。
- 当前版本通过 202 项自动测试、171 个 JavaScript 文件的源码检查和 Mac Electron 首次启动及重启回归。
- Windows 已实现 CLI 定位、用户级 hook 配置和安装入口。原生桌面运行、账户授权和登录触发器仍需在 PC 验收。

## Windows 实机验收

1. 在稳定的源码目录使用当前用户安装桌面组件和计划任务。检查已有 hooks，自启动和应用状态。
2. 确定两机实际共用的专用目录，互登公开配对码，核对两端 `online` 和同步时间推进。Windows 实机安装与双向配对仍待完成。
3. 在 Windows 执行 Codex Remote、Claude Remote Control 聊天，核对 Mac 收到的配对主机事件并反向核对 PC。对照 PC 的 Claude 桌面端和鲸鱼两栏，验证断开、重连、改名和标题回退。
4. 对照三种订阅各自的周重置时间、额度和已有 DSH 账本，并核对 Codex 与 Gemini Neon 的任务。选择「深海夜光」，重启后核对主题和标题开关。

配对和解除配对见[任务小窗](../docs/AGENTS.md)。各工具设置见 [Antigravity](../docs/ANTIGRAVITY.md)、[Claude Code](../docs/CLAUDE-USAGE.md) 和 [DeepSeek 余额](../docs/QUOTA.md)。
