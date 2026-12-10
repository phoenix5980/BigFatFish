# BigFatFish Windows 验收

Updated 2026-12-10 14:15 Asia/Shanghai

Checked 2026-12-10 14:15 Asia/Shanghai

## 当前状态

- 基于上游 v0.3.0 的 `feature/antigravity-monitor` 接入 Antigravity 生命周期 hook、Google Gemini 订阅额度及 DSH 原版小鲸鱼的余额账本。
- Mac 上已通过 Antigravity App（Gemini 4 Neon High）和 CLI（Gemini 4 Neon Low）发出真实测试任务，鲸鱼收到了完成事件。CLI 测试期间，鲸鱼同时观察到 Codex 与 Neon 正在运行。
- Claude Code 已接入后台 `/usage`，启动时及每 5 分钟查询订阅，已知窗口重置后在下一次分钟检查再查。Mac 上的 2.1.340 返回 0 模型回合、0 token。12 月 10 日 11:44 和 11:49 两次自动采样均取得新读数，本机最后一次 Claude 回复仍是 12 月 9 日。手动刷新在「额度管理 → 账户 → Claude 订阅」。
- Claude 交互式 Pro 会话已实测完成提示和状态栏额度。DSH 已识别本机任务，原版小鲸鱼 0.4.2 的账本提供了活动账户余额。
- Mac 任务小窗已实测「显示聊天标题」开关。Codex 和 Neon 桌面聊天显示了各自的标题，无标题的 Neon CLI 聊天显示项目名。关闭开关后，无项目的 Neon 显示模型名。Claude 状态栏和 DSH 投影均已读到真实标题和模型。
- 小窗、工作台和额度详情使用 `21h29m`、`1d21h29m` 倒计时，支持只有每周窗口的 Codex 账户。百分比低于 20% 用红色，20% 到不足 50% 用橙色。周重置在 24 小时内（含）用红色，超过 24 小时至 48 小时（含）用橙色。Mac 实际浮窗已核对 Claude 橙色百分比配红色倒计时、Codex 两项橙色和 Gemini 常规字色。
- Mac 的「深海夜光」浮窗已实际显示左栏本机 Codex 和右栏 5 个来自同一 Windows 设备的 Claude Remote Control 会话。设备在本机命名为 `Windows PC`。标题和最近状态来自 Claude 桌面端，已观察到同一会话从处理中转为待处理。两分钟未更新时保留最近状态，一天后移出。
- 任务标题栏的 **Remote** 开关默认开启，分别保存在各设备。Mac 实测关闭后保留本机和额度区，鲸鱼重启后仍是单栏，再开启即恢复 5 个 Windows 会话。Electron 双端模拟核对了折叠计数、工作台任务数和选中详情随开关切换。
- **桌面 → 全屏时隐藏** 初始关闭，已在当前 Mac 开启并经重启保留。实测普通窗口和常规最大化时可见，原生全屏时隐藏，返回桌面自动恢复。另用窗口系统核对了重启后挂件在当前全屏空间持续隐藏。Windows 已通过检测器编译和 PowerShell 语法检查，F11、全屏游戏与普通最大化的区别仍需实机验收。
- 两端鲸鱼也可通过配对的加密共享目录交换 Codex 和 Claude 的主机事件。Mac 已生成公开配对码，Electron 双端模拟已核对来源、分栏和详情。真实 PC 双向同步尚待验收。
- Claude 额度版 `fa29212` 已合入 `phoenix5980/BigFatFish:main`。随后本地加入了 Remote 行跳转，并已在 Mac 加载。5 条真实 Claude 行分别生成 5 个不同的会话链接，系统已注册 Claude 和 ChatGPT 两个处理程序。19 项相关后台测试通过。客户端实际打开结果和 Codex 远程实机样本待验收。
- Claude 额度的 15 项定向测试通过，Mac 任务小窗和额度卡片的数据接口已核对一致。验证额度使用后台单元测试。涉及窗口焦点或模拟输入的桌面测试等用户明确电脑空闲时再运行。
- Windows 已实现 CLI 定位、用户级 hook 配置和安装入口。原生桌面运行、账户授权和登录触发器仍需在 PC 验收。

## Windows 实机验收

1. 在稳定的源码目录使用当前用户安装桌面组件和计划任务。检查已有 hooks，自启动和应用状态。
2. 确定两机实际共用的专用目录，互登公开配对码，核对两端 `online` 和同步时间推进。Windows 实机安装与双向配对仍待完成。
3. 在 Windows 执行 Codex Remote、Claude Remote Control 聊天，两端核对来源、连接状态和标题。用户明确电脑空闲时，点右栏的两个聊天，核对本机客户端打开的会话及「工作台详情」的选中行。
4. 仅在 Windows 使用 Claude Remote 时，对照同一订阅在 Mac 和 PC 的 5 小时和每周额度，核对两次自动采样、周重置时间和「立即刷新」。另核对 Codex、Gemini、DSH 和「深海夜光」的额度颜色。关闭 **Remote** 后重启，核对本机单栏、工作台计数、标题和主题，再打开开关核对远端聊天。
5. 打开 **桌面 → 全屏时隐藏**，用普通窗口、常规最大化、浏览器 F11 和可用的全屏游戏检查鲸鱼与任务小窗。回到普通窗口应自动恢复，重启后开关应保持开启。

配对和解除配对见[任务小窗](../docs/AGENTS.md)。各工具设置见 [Antigravity](../docs/ANTIGRAVITY.md)、[Claude Code](../docs/CLAUDE-USAGE.md) 和 [DeepSeek 余额](../docs/QUOTA.md)。
