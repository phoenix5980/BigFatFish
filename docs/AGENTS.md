# 任务小窗

任务小窗默认钉在屏幕右上角，每个会话一行。点一行回到会话，左右滑动可移除该行。标题栏的方格按钮打开独立的 **工作台**。鲸鱼菜单的 **桌面 → 任务小窗** 可以关闭小窗。

打开 **桌面 → 全屏时隐藏**，进入全屏应用时鲸鱼和任务小窗一起隐藏，退出全屏自动恢复。普通窗口上仍然可见。此选项初始关闭，每台机器分别记忆，隐藏期间会话和额度继续更新。

## 每一行

任务小窗左栏「本机」显示当前机器上的会话，右栏「Remote」显示其他设备的会话，底部共用额度区。每行显示工具图标、会话名称、来源和状态。点 Remote 行会在本机客户端打开对应聊天。要看鲸鱼记录的状态和时间，鼠标停在该行，再点 **工作台详情**。鲸鱼菜单最上方的 **主题 → 深海夜光** 可以切换深色面板。

标题栏的 **Remote** 开关默认开启。关闭后，小窗缩为本机单栏，任务计数、折叠栏和工作台也只显示本机会话。远端继续同步，再次打开即可看到最新状态。Mac 和 Windows 各自记住选择，重启后仍然生效。

在鲸鱼菜单的 **桌面 → 显示聊天标题** 可以切换会话名称。默认开启时，Codex、Claude、DSH 和 Gemini 优先显示聊天标题，缺少标题时显示项目名，两者都缺少时只显示模型名。关闭后从项目名开始显示。任务小窗、悬停详情和工作台共用这个设置，重启后会保留。

| 状态点 | 状态 | 什么时候 |
| --- | --- | --- |
| 绿，呼吸 | 处理中 6m | 这一轮还在跑，后面是已经跑了多久 |
| 绿，不动 | 完成 | 这一轮正常结束 |
| 黄，闪 | 提问 / 要权限 | 在等你回答问题，或批准一个操作 |
| 红，闪 | 卡住 18m | 处理中，但 15 分钟没有任何新进展 |
| 红，闪 | 出错 / 中断 | 这一轮出错停下，或被中断 |
| 灰 | 空闲 | 开着但没在做事：刚打开还没发消息，或完成已经半小时 |
| 灰 | 待同步 | 远程机器两分钟没有发来新快照，详情里可以查上次状态和同步时间 |

任务使用 Claude、Codex、Antigravity 和 DeepSeek Harness 的应用图标，Codex 桌面会话右下角带有 APP 标记。额度区使用对应产品的标识。

右侧的 token 数是最近一次请求的上下文用量，超过上下文窗口的 80% 时变橙。会话刚开始、尚无 token 统计时，会显示该工具订阅的 5 小时剩余量。只有每周数据时显示 7 天剩余量，两者都缺少时留空。

Antigravity 有聊天标题或项目时，第二行标出实际模型，例如 Gemini 4 Neon (high)。点一行可打开工作台。安装后有新活动的会话会出现在这里，静默两小时后退出列表。

底部按账户实际提供的窗口显示订阅剩余。5 小时和 7 天的百分比分别着色，剩余低于 20% 显示红色，20% 到不足 50% 显示橙色，50% 及以上用常规字色。原始读数略低于分界、四舍五入会碰到分界时，显示 `<20%` 或 `<50%`。

Codex、Claude 和 Gemini 的周额度旁显示重置倒计时。剩余不超过 24 小时（如 `21h29m`）显示红色，超过 24 小时且不超过 48 小时（如 `1d21h29m`）显示橙色，超过 48 小时用常规字色。倒计时独立于剩余百分比。不足一分钟时显示 `<1m`，悬停可看具体重置时间。Google 的两个窗口由 Gemini 模型组共享。[Antigravity 接入](ANTIGRAVITY.md)

底部的 DeepSeek 金额来自 DSH 原版小鲸鱼的活动账户余额。[额度来源](QUOTA.md)

## 同时看 Mac 和 Windows

### Codex 桌面端可见的远程聊天

Mac 和 Windows 鲸鱼每 5 秒检查一次当前 Codex 账户在本机同步的远程聊天目录。过去 24 小时内更新或有活动的聊天出现在右栏，包括当前所选设备之外的远程主机。只要 Codex 已同步该聊天，就可以在两台鲸鱼配对前看到它。目录移除的聊天会随下一次读取退出。设备标签显示能识别的平台和主机标识末六位，匹配到配对快照时显示机器名。

聊天标题和执行状态可能在不同时间到达。只有标题时显示「待同步」。Codex 报告状态后，小窗可显示「处理中」「要权限」「提问」或「空闲」等，满两分钟的报告标为「上次…」。悬停可查目录更新时间。配对主机也上报了同一聊天时，小窗合并为一行，优先显示有效的主机状态。

点右栏的 Codex 聊天会将聊天 ID 和目录里的主机 ID 一起交给本机 ChatGPT/Codex。只有配对快照时，客户端用聊天 ID 在已连接设备中查找。接收端需要能在 Codex 中访问该聊天。[Codex 聊天链接](https://learn.chatgpt.com/docs/app/commands#deep-links)

### Claude 桌面端可见的远程会话

点 Claude Remote 行会将该聊天的 `claude://claude.ai/code/<会话 ID>` 交给本机 Claude。来自配对电脑的 CLI 聊天会使用执行端 Claude Code 登记的 Remote Control ID。仅有 CLI 的本地 UUID 时，小窗会提示链接尚未同步。 [Claude 桌面链接](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link) · [Remote Control](https://code.claude.com/docs/en/remote-control)

在本机的 Claude 桌面端打开 **Code**。鲸鱼每 5 秒检查 Claude 保存在本机的会话列表，把其中已连接的 Remote Control 会话放入右栏。Mac 可以直接看到在 Windows 上运行的聊天。断开或归档的聊天在列表更新后移除，能匹配本机 Claude 设备标识的会话由本机 hooks 采集。

鲸鱼按 Claude 报告的状态显示「处理中」「待处理」「完成」或「空闲」。只有连接信息时显示「已连接」。列表超过两分钟未更新，状态变为「上次完成」等，详情可查 Claude 上次更新的时间。超过一天的记录退出列表。Claude 更新桌面缓存的节奏会影响显示时间。

Claude 提供设备标识时，可用 `node scripts/peer-sessions.mjs claude-machines` 查看，再执行 `node scripts/peer-sessions.mjs name-claude-machine --machine <设备标识> --name "Windows PC"`。显示名称只保存在当前鲸鱼，通过设备标识匹配到该机器上的聊天。会话来源使用 Claude 桌面缓存的内部格式，版本变化可能影响识别。

### 两台鲸鱼配对

要直接收取执行主机上的 Codex 或 Claude hook 状态，两台机器各运行一份鲸鱼，通过双方可读写的专用目录交换加密快照。可用已有的私有同步目录或已挂载的文件共享，两端的目录路径可以不同。[Codex Remote](https://learn.chatgpt.com/docs/remote-connections) · [Claude Code Remote Control](https://code.claude.com/docs/en/remote-control)

1. 在两台机器的鲸鱼源码目录分别执行 `node scripts/peer-sessions.mjs identity`，各自取得一个以 `whale1.` 开头的公开配对码。私钥由各自的用户账户保存在本机。
2. 在两台机器分别选定同一共享目录的本机路径。执行下方命令，把路径和配对码分别替换为这台机器上的目录和**另一台机器**的公开配对码。配置在运行中的鲸鱼自动生效。

   ```text
   node scripts/peer-sessions.mjs pair --folder "<本机上的共享目录>" --peer "<对方公开配对码>"
   node scripts/peer-sessions.mjs status
   ```

3. 对于 Claude，在执行 Remote Control 的主机上配置鲸鱼 hooks。使用鲸鱼状态栏时执行 `node scripts/configure-claude-statusline.mjs install`。已使用自己的状态栏时执行 `node scripts/configure-claude-statusline.mjs install-hooks`。新事件会驱动任务状态。无交互状态栏的会话可读取 Claude 自己记录的聊天标题。

两端的 `status` 都显示 `online` 且 `receivedAt` 随后推进，即已双向同步。浮窗显示例如 `本机 · 我的 Mac` 和 `Windows · 我的 PC`。快照包含 Codex、Claude 的会话标识、标题、项目简称、模型、状态、机器名和时间。底部额度仍对应眼前这台机器的账户。同步端每 3 秒检查一次变动，空闲时每 30 秒发送心跳，实际到达时间取决于共享目录的同步速度。上次快照超过 24 小时后，远程行退出列表。在线端发来的空列表会立即清除之前的行。

在一台机器执行 `node scripts/peer-sessions.mjs disable` 可关闭该端的收发。再次配对可继续使用原公开码。

## 顺序与消失

最急的排最上面：红、黄、处理中、完成、空闲。红和黄里等得最久的在前，其余最新的在前。

- 完成 30 分钟后变成灰色的空闲，会话关掉前一直列着。点一行跳过去不会让它消失。
- 本机 Claude Code 会话退出时（`SessionEnd`）这一行消失。本机 Codex 和 DSH 的行在 2 小时没有动静后退出。Codex 桌面远程目录的保留窗口为 24 小时。
- **左右滑动一行**把它移走，直到这个会话有新动静（发了新消息、回复完成、要权限……）。鼠标按住横着拖，或在触控板上两指横扫都可以；拖得不够远会弹回原位，也不算点击。只是时间过去（变成卡住、变成空闲）不算新动静。
- 子代理不单独成行，它们的权限请求算在父会话上。

“卡住”只说明 15 分钟没有新进展：一条跑很久的命令也会显示卡住。

## 操作

- **点本机行**会切到对应应用窗口。macOS 上 Codex App 的会话用 `codex://threads/<id>` 打开对应线程，打不开时只打开 Codex 应用；DSH 会话用 `dsh://open` 聚焦 DSH 桌面窗口（没有逐会话的深链接）。Windows 上 DSH 直接显示/激活已有的 DSH 窗口；Codex 页面在 ChatGPT 窗口里，按钮只切到已打开的 ChatGPT/Codex 窗口，不解析 thread、不新开终端。目标窗口切到最前但不永久置顶，点其他页面时会正常退到后面。其余会话切到 Ghostty 里工作目录等于会话文件夹的那个终端（选中标签并聚焦）；同一文件夹开了几个标签时，优先标题里带 Claude、✳ 或 codex 的；一个都没找到就只把 Ghostty 切到前面。第一次跳转时 macOS 会问是否允许大肥鱼控制 Ghostty，之后在“系统设置 › 隐私与安全性 › 自动化”里可以改。
- **鼠标移到一行上停一下**：旁边弹出详情卡：项目、工具、文件夹、状态和持续时间、token 与上下文占比，以及 **跳过去**。列表变化时滑到静止鼠标下面的行不会弹出卡片。详情卡里没有移除按钮，移除只靠滑动。
- **标题栏的图钉**：在“钉在屏幕上”和“跟着大肥鱼”之间切换。跟着时小窗挂在角色旁边空间更大的一侧。
- **拖动标题栏**：把钉住的小窗挪到别处，位置会记住；跟着大肥鱼时拖动它会改为钉住。钉住的小窗记住离屏幕哪一边多远：在右半边就贴着右边，在左半边就贴着左边。
- **—**：收起成一列点，只留状态点和每个工具的会话数，贴着钉住的那一边；点一下展开。

设置保存在 `dshw-agents`，与其他界面状态一起写入 `ui-state.json`，重启后保留。

## 数据从哪来

任务行来自本机会话文件和 hook 事件。Codex 标题取自 `session_index.jsonl`，有明确归属的项目使用 Codex 保存的项目名。Gemini 标题取自 Antigravity 的本机会话摘要库，Claude 使用状态栏的 `session_name`，DSH 使用会话投影里的 `title`。

**Codex**：额度用的同一个会话监视线程读 `~/.codex/sessions` 里的日志。`session_meta` 给出会话 ID、文件夹（`cwd`）和来源（`originator` 含 desktop 的是 Codex App）；`task_started`、`task_complete`、`turn_aborted` 给出这一轮的状态；`token_count` 的 `last_token_usage` 和 `model_context_window` 给出 token。日志每次变长都算一次进展。这一部分不受“读取本机 Codex 会话记录”开关影响，那个开关只管用量记账。

Codex 的“要权限”来自已有的审批提醒 hook（`scripts/approval-request-hook.mjs`）：它现在把会话 ID 和文件夹一起交给大肥鱼，请求的命令和内容仍然不离开 hook 进程。hook 的命令行没有变，Codex 已经信任的 hook 不需要重新审核。请求两秒以后日志里出现新的 token 记录，或者这一轮结束，就算已经处理。只说了文件夹的请求算在那个文件夹里正在跑的会话上；什么都没说的请求，只有正好一个会话在跑时才算它的。

**Claude Code**：接入时除了状态栏，还给这些事件装上 `scripts/claude-hook.mjs`：`SessionStart`、`UserPromptSubmit`、`Notification`、`PermissionRequest`、`Stop`、`StopFailure`、`SessionEnd`。它什么也不输出（有些事件的输出会进入对话），也从不阻止或改变 Claude 的行为。

| 事件 | 状态 |
| --- | --- |
| `UserPromptSubmit` | 处理中 |
| `PermissionRequest`；`Notification` 的 `permission_prompt` | 要权限 |
| `Notification` 的 `agent_needs_input`、`elicitation_dialog`、`elicitation_url_dialog` | 提问 |
| `Stop` | 完成（同时照旧发出“Claude 回复完成”） |
| `StopFailure` | 出错 |
| `SessionEnd` | 删除这个会话 |

状态栏脚本同时记下每个会话 `context_window.current_usage` 的 token 和 `used_percentage`。提问或权限之后两秒以上 token 又变了，就算已经回答，回到处理中。子代理的事件不记录。

每个 Claude 会话在数据目录的 `agents/` 下有两个小文件。hook 写入 `claude-<会话>.state.json`，状态栏写入 `claude-<会话>.usage.json`。两者合起来提供会话 ID、聊天标题、模型、项目目录、状态、时间和 token 数。一天没有动静的文件自动删除。

早先的接入只有 `Stop` hook。额度管理的 Claude 卡片和任务小窗都会提示 **更新接入**。更新后不用重开会话：已经开着的会话也会用上新的 hooks，在下一次发消息或回复完成时出现。刚打开、还没有任何动静的会话不列出。

**DSH**：只读 `~/.dsh/storages/session_projcache/sessions/*.json` 这组投影缓存（当前 `version: 7`），不读压缩的会话正文。缓存里的 `title`、`workingDirectory`、`sessionStats`、`turnBoundary`、`userQuestions`、`contextPressure` 和 `timeContext` 给出标题、项目、步骤、是否在跑/等你回答、token 和最近活动；`workspace.json` 的 `archivedSessionIds` 用来过滤归档会话。会话 2 小时没有动静就不再显示。DSH 自己要写入磁盘的会话仍由 DSH 管理，大肥鱼不修改它们。

**对话下发的任务**：由 Runner 启动的 Codex/DSH 无人值守任务，也出现在任务小窗。任务行 ID 是 `task:<id>`；Codex 的会话 ID 或 DSH 的会话 ID 出现后，同一会话的观察行会被隐藏，避免重复。工作台任务页顶部还会显示待确认的草稿（草稿不是任务行，确认后才启动）。详见 [工作台与对话下发](WORKBENCH.md)。

## 接口

- `GET /api/agents`：`rows`（每行的 `id`、`tool`、`app`、`name`、`place`、`state`、`color`、`since`、`tokens`、`contextPercent` 等）、`limits`（两个订阅的窗口）、`claude`（接入状态，含 `tracking`）、`dsh`（DSH 缓存是否启用、行数和读取错误）。
- `POST /api/agents/jump` 接受 `{ "id": "<行 ID>" }`。Remote 行交给本机的 Claude 或 Codex 客户端。Windows 本机行沿用已有窗口切换。
- `POST /api/agents/hide`，`{ "id": "codex:<会话>" }`：滑走一行，到有新动静为止。
- `GET /api/workbench/tasks`：工作台窗口用的任务列表、计数、草稿、Runner 队列、DSH 状态和设置。
- `POST /api/workbench/open` 打开工作台。可传 `{ "id": "<行 ID>" }` 直接选中该行。
- `POST /api/workbench/tasks/draft`、`/start`、`/cancel`、`/stop`：创建、确认、放弃、停止下发任务。
- `POST /api/workbench/tasks/summary`：一条任务的摘要；`GET|POST /api/workbench/report`：今日/指定日期的复盘。
- `GET|PUT /api/workbench/settings`：工作台设置（工作目录、摘要内容开关、确认下发、并发数、Codex 沙箱、任务超时、日报时间）。

## 限制

- 本机终端标签的精确跳转需要 macOS 上的 Ghostty 1.3 及以上（AppleScript）。在 tmux 里运行的会话只能跳到 tmux 所在的标签。
- 同一文件夹里同一工具开着几个会话时，可能跳到其中任意一个。
- 在 Claude Code 里按 Esc 拒绝权限不会触发 `Stop`，这一行会保持黄色，直到下一条消息或把它滑走。
- 没有正常退出的 Claude Code 会话（例如直接关掉终端而没有触发 `SessionEnd`）会作为空闲行留着，一天没有动静后自动清掉，也可以滑走。
- DSH 的投影缓存是内部格式；版本变化时这一部分会降级为“DSH 任务暂不可读”，Codex/Claude 行不受影响。
- DSH 的审批请求目前未必进入投影缓存，所以可能显示为“提问”而不是“要权限”；精确识别留到后续。
- 大肥鱼通过 headless 下发的 DSH 会话会写会话文件和投影缓存，但不会写 `workspace.json`，因此未必出现在 DSH GUI 的侧边栏；任务小窗和工作台仍会显示它。
- 下发任务不会注入已有的 Codex/DSH 会话；已结束且带会话 ID 的下发任务可以通过 `work_task continue` 续跑（Codex `exec resume` / DSH `--session-id`），但不会接管 GUI 里活着的会话。
- Windows 本机栏的 Codex 按钮只切换已打开的 ChatGPT/Codex 窗口，不解析 `codex://` thread，也不新开终端；DSH 只能聚焦窗口，不能定位到具体会话；headless 下发任务不会出现在 DSH 侧边栏。

## 验证

`node --test tests/agents.test.mjs tests/workbench.test.mjs tests/runner.test.mjs tests/dispatch.test.mjs tests/claude-usage.test.mjs tests/approval-hook.test.mjs`、`npm test`、`npm run check`、`npm run test:desktop`。测试用合成的会话文件、DSH 投影缓存、假子进程和日志行；桌面测试里的跳转被替换成记录，不会碰任何终端。`scripts/smoke-workbench.cjs` 用真实 Electron 加载工作台页面，需要图形会话。
