# Claude 订阅额度接入

接入后，大肥鱼在启动时查询 Claude 订阅的 **5 小时**和**7 天（所有模型）**剩余额度，运行时每 5 分钟再查一次。已知窗口提前重置时，会在重置后的下一次分钟检查查询新周期。Mac 和 Windows 使用同一 Claude 订阅时，只在 Windows 跑 Remote 也能在 Mac 看到账户用量。额度查询独立于任务小窗、Remote 显示开关和两端配对。

## 安装与使用

1. 在运行鲸鱼的机器上安装官方 Claude Code CLI，用订阅账号登录。可以运行 `claude auth status` 核对。macOS 和 Windows 均支持原生 CLI 和带空格的安装路径。
2. 打开 **额度管理 → 账户 → 接入 Claude Code**。已接入的机器升级后会自动开始查询。卡片上的 **立即刷新** 可单独查询 Claude，**移除接入** 会停止后台查询并移除鲸鱼安装的 hooks 和状态栏。
3. 如从命令行配置，在源码目录执行 `node scripts/configure-claude-statusline.mjs install`。已有自定义状态栏时使用 `install-hooks`，在界面接入时会自动保留自定义状态栏。配置器只增删鲸鱼自己的条目。较早的接入可以选择 **更新接入** 以启用任务跟踪。Windows 的 hook 支持 Git Bash 和 PowerShell，未单独安装 Node 时使用桌面应用自带的运行时。

## 额度和更新时间

鲸鱼调用 Claude Code 内置的 `/usage`，读取 CLI 为当前订阅账户写入的两组百分比、重置时间和采样时间。查询在临时目录运行，关闭会话持久化，使用安全模式跳过 hooks 和自定义工具。macOS 已在 Claude Code 2.1.340 验证，查询返回 0 个模型回合、0 token。鉴权由 Claude Code 处理。 [Claude 官方用量说明](https://code.claude.com/docs/en/costs#using-the-usage-command)

任务小窗中将鼠标停在 Claude 额度上可看更新时间，额度管理卡片也会显示采样时间。服务暂时无法返回新值时，鲸鱼可以显示 CLI 为同一账号保存的、最近一小时内有效的读数，并标出「上次」。每个窗口到期后单独隐藏，等查到新周期再给出百分比。服务给出了用量但还没有排定重置时间时，只显示百分比。

本机交互会话仍能通过官方 `statusLine` 提前更新额度。鲸鱼会保留有效的本地状态栏读数作为补充。某个终端重发同一周期较早的用量时，会保留已经查到的较新账户用量。主会话的 `Stop` hook 负责完成提示、音效和切换当前账户。后台额度查询不会触发这些操作。 [状态栏字段](https://code.claude.com/docs/en/statusline#available-data) · [Stop hook](https://code.claude.com/docs/en/hooks#stop) · [当前额度](QUOTA.md#当前额度)

## 本机接口和验证

- `GET /api/claude/subscription` 返回剩余比例、重置时间和采样时间。小窗、工作台和额度管理共用这份数据。`GET /api/quotas?refresh=claude` 立即刷新。
- `scripts/claude-statusline.mjs` 在挂件数据目录写入 `claude-subscription.json`。`scripts/claude-hook.mjs` 在真实回复完成后写入 `claude-last-turn.json`，其中只有时间与随机 ID。`GET /api/claude/last-turn` 供鲸鱼显示完成提示。 [任务小窗的数据来源](AGENTS.md#数据从哪来)
- `node --test tests/claude-quota-poll.test.mjs tests/claude-usage.test.mjs` 在后台验证定时刷新、重置、缓存、手动查询和本机会话推送。实机可通过鲸鱼的本地接口对照两个连续采样时间。
