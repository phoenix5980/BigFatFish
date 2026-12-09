# BigFatFish Windows 验收

Updated 2026-12-09 12:53 Asia/Shanghai

Checked 2026-12-09 12:53 Asia/Shanghai

## 当前状态

- 基于上游 v0.3.0 的 `feature/antigravity-monitor` 接入 Antigravity 生命周期 hook、Google Gemini 订阅额度及 DSH 原版小鲸鱼的余额账本。
- Mac 上已通过 Antigravity App（Gemini 4 Neon High）和 CLI（Gemini 4 Neon Low）发出真实测试任务，鲸鱼收到了完成事件。CLI 测试期间，鲸鱼同时观察到 Codex 与 Neon 正在运行。
- Claude Code 的交互式 Pro 会话已实际产生完成状态和 5 小时、每周额度。DSH 读取器识别了本机既有任务记录，原版小鲸鱼 0.4.2 的活动账本提供了账户余额。
- Mac 任务小窗已实测「显示聊天标题」开关。Codex 和 Neon 桌面聊天显示了各自的标题，无标题的 Neon CLI 聊天显示项目名。关闭开关后，无项目的 Neon 显示模型名。Claude 状态栏和 DSH 投影均已读到真实标题和模型。
- Codex 订阅按时长识别每个窗口。Mac 上已将只有每周窗口的官方账户读数与挂件核对，小窗底部已显示 Codex 周剩余。
- 两端鲸鱼现可通过已配对的加密共享目录交换 Codex 和 Claude 的聊天标题与状态。小窗和工作台显示机器名，快照两分钟未更新时显示「待同步」。Mac 已生成公开配对码，并从既有 Claude 聊天核对了无状态栏时可用的标题记录。
- 跨机版本通过 198 项自动测试、源码检查和 Electron 双端模拟验收，覆盖远程行和点击后选中的工作台详情。原版完整桌面回归在当前 Mac 锁屏时停在原生输入焦点断言，上一版曾通过首次启动与重启。
- Windows 已实现 CLI 定位、用户级 hook 配置和安装入口。原生桌面运行、账户授权和登录触发器仍需在 PC 验收。

## Windows 实机验收

1. 在稳定的源码目录使用当前用户安装桌面组件和计划任务。检查已有 hooks，自启动和应用状态。
2. 确定两机实际共用的专用目录，互登公开配对码，核对两端 `online` 和同步时间推进。Windows 实机安装与双向配对仍待完成。
3. 用 Windows 上真正执行的 Codex Remote、Claude Remote Control 聊天核对 Mac 的标题、状态和来源，反向核对 Mac 行。验证断开两分钟、重连、改名和标题回退。
4. 对照本机 Codex 和 Gemini Neon 的任务与订阅窗口、Claude 订阅和已有 DSH 账本。重启后核对标题开关及配置。

配对和解除配对见[任务小窗](../docs/AGENTS.md)。各工具设置见 [Antigravity](../docs/ANTIGRAVITY.md)、[Claude Code](../docs/CLAUDE-USAGE.md) 和 [DeepSeek 余额](../docs/QUOTA.md)。
