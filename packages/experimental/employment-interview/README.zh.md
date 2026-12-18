---
description: "面试练习室、本地录音、带时间戳的转写与复盘。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-interview

[English](README.md) | 中文

<a id="summary"></a>
## 概述

Interviewing 分区打开的是 Meet 风格的预览房间，而不是 Apply 首页。房间打开时即启动摄像头预览，提供麦克风与摄像头选择，在没有摄像头时回退到房间模板背景；可添加面试官并关联已申请的职位。所选面试官出现在会议参与者行而非预览画面，并显示关联公司。开启摄像头即进入视频面试，关闭则为纯语音练习。两种模式都在本地录制；已保存的录音可以转写为带时间戳的片段，并在新的 Interviewing 会话中对照职位描述复盘。Host 新增独立的准备服务：练习只在显式导入后读取有界的主记忆事实与精确职位，且没有工具会把练习回答写回主记忆。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

启用 Interview 组合包会以 `toolsEnabled: false` 挂载应用层行，使客户端界面在会话创建前即可加载。Interviewing 预设以默认的 `toolsEnabled: true` 挂载同一工具入口；应用层行不贡献模型工具。

复盘按短语时间戳计算转录语速、估计说话时间、停顿及英文填充词。它还在本地解码已保存的录音/录像，测量音量与削波，并从三个稀疏视频采样点获取亮度及画面差异。复盘会创建包含指标和转录的未发送 Interviewing 草稿；原始媒体及帧留在本地。媒体测量不可用时会明确生成仅基于转录的草稿。这些指标不能证明自信、个性、情绪、眼神交流或真实职业经历。

新建 Interviewing 首页和空闲的已有 Interviewing 会话均显示 Meet 风格的加入前界面。已有会话开始录制后切换到活动房间与对话侧栏，停止后回到加入前界面。这仅改变展示，独立的准备存储和导入上下文仍与主记忆写入分离。

[Employment 组合包](../../bundle/employment/README.zh.md)会安装此私有包。使用 `pnpm run dev:employment` 启动部署，选择 Interviewing，然后使用预览房间：摄像头预览会立即启动，麦克风与摄像头选择位于预览下方。操作系统询问时授予麦克风与摄像头权限。

| 控件 | 作用 |
| --- | --- |
| 摄像头 | 房间打开时启动预览，并在通话结束后恢复预览。关闭后仍可进行语音练习；视频录制保存在本地，未连接实时视频模型。 |
| 麦克风与摄像头选择 | 开始前选择输入或摄像头；默认选项跟随操作系统。房间模板只在摄像头关闭时显示。 |
| 添加面试官 | 通过页面两侧的箭头翻阅面试官列表并选择面试官，将其加入会议参与者行，并关联一个已申请的职位。点击参与者行可更换面试官或申请。 |
| 立即加入 | 以当前模式开始采集，并按每秒一个分片流式写入 Main。录音标题会包含所选面试官与职位。 |
| 停止并保存 | 完成文件，记录时长与哈希，并在会话面板与插件页列出。 |
| 播放 | 将已保存的容器读回浏览器播放。 |
| 转录 | 将录音转换为 16 kHz 单声道 WAV，在本地转写，并把带时间戳的文本保存在音频旁。 |
| 复盘 | 打开新的 Interviewing 会话，将转录文本放入未发送的草稿，并要求对照职位描述复盘。 |
| 删除 | 移除录音目录及其派生转录。 |

练习室一次只问一个问题。Interviewing preset 的指令要求助手只问一个问题、等待回答、给出反馈，然后继续。练习回答与假设不会成为已确认经历，复盘提示也会重申这一点。 保存录音并存储其转录时，如果已挂载 Employment 通知 Remote，会各发送一条去重的通知，链接到录音或转录记录。

<a id="understand-the-implementation"></a>
<details>
<summary>实现细节 — 点击展开</summary>

渲染进程通过 `getUserMedia` 获取麦克风，录制 WebM/Opus；不支持 WebM 时改用 MP4，并通过桌面桥接逐片追加。Main 同时只保留一个进行中的录音，写入 `employment/interviews` 下的新目录，对字节计算哈希，并将元数据保存在音频旁。因崩溃或退出而中断的录音没有元数据，会在下次启动时清除。单个消息与整段录音都有大小上限；录音进行中拒绝删除与回放该录音。参见[存储实现](../../../apps/desktop/src/employment-interview.ts)与[对应测试](../../../apps/desktop/tests/employment-interview.spec.ts)。

转录经 Main 读回已保存的容器，在渲染进程用 `AudioContext.decodeAudioData` 解码、用 `OfflineAudioContext` 重采样，并编码为规范的 PCM16 WAV。随后由 speech Remote 调用组合中的 SenseVoice 提供方，其 Silero VAD 会报告每个识别片段的起止时间。渲染进程把转录写入录音目录；它属于派生数据，删除录音时一并删除。

空白首页的 `conversation.hero.home` 链式插槽提供练习房间，会话作用域的 `useSessionPartition` 钩子让停靠区与会话面板的贡献只在 Interviewing 中出现。房间持有预览流、麦克风与摄像头选择、面试官选择与选择弹窗；共享的采集控制器持有录音、转写与录音库。停靠区显示就绪状态与录音数量；会话面板显示录音库、转录状态与复盘操作。通用输入框录音控件在 Interviewing 中隐藏，使练习界面只有一个录音控件。

Host 包为整个进程打开一次 `employment_interview` 域。一次准备最多指定一个精确职位与雇主、允许的事实类别与观察时间窗。`interview_search` 通过主记忆选择器读取该作用域内当前且为标准保密级别的事实，同时返回允许的情景记录：来自记忆产物与已确认 Apply 提交的已提交简历版本，以及来自 Outbound 并带最新线程回复的选定已发送通信。草稿、被抑制的联系人、凭据与无关消息保持隐藏。`interview_import` 为事实、精确职位、雇主、已提交简历或选定通信消息追加不可变快照；后续来源更正或通信回复会把该快照标记为过期而不重写它，刷新会追加新快照。`interview_context` 报告过期状态以及每个导入是否仍在当前作用域内，上下文抽屉通过 Interview Remote 渲染相同导入。Interviewing preset 只挂载这些工具与 `ask_user_question`；其能力清单拒绝主记忆写入、Apply 工具、文件系统与 shell 访问、连接服务与委托智能体，包括组合完成后注册的工具。

实时能力位于 `src/realtime.ts`，真实适配器位于 `src/realtime-gemini.ts` 与 `src/realtime-openai.ts`，挂载插件位于 `src/realtime-plugin.ts`。`InterviewStore.realtime` 是 `InterviewRealtimeRegistry`，保存能力描述符与适配器，覆盖传输、音频格式、打断/VAD、转写与函数调用事件、令牌签发类型与时限、视频支持、会话时长与保留模式。Gemini Live 适配器签发短期令牌，并通过 WebSocket 传输 16 kHz 输入 / 24 kHz 输出 PCM，支持服务端 VAD、用户插话、转写与函数调用；OpenAI Realtime 适配器为 `gpt-realtime-2.1` 与 mini 签发短期客户端密钥并走 WebSocket 事件协议。`resolveRealTimeAllowance` 让明确禁用或未设置支出上限的授权保持禁用；默认已预填保守的支出上限与每分钟价格及可编辑的价格元数据，同时仍要求提供方/模型、不透明凭据引用、保留模式、摄像头/录制选择与断线回退。在**设置 > 偏好设置 > 实时面试**中配置提供方、模型、凭据引用、同意、上限、保留、摄像头/录制与回退；禁用或未同意时不挂载提供方，且 `employment/tools/examples/realtime.example.json` 在 `maxSpendUSD` 未设置时保持禁用。`InterviewRealtimeSessionRuntime` 签发并校验短期或宿主持有的凭据，且不把令牌或引用持久化到会话状态；它通过计时器及每次提供方调用前检查强制执行宿主时长与支出上限，在上限内转发音频/视频并暴露剩余时间，在显式打断或用户插话时取消播放，断线时保留进度并进入回退，从最后已持久化的最终转写序号恢复且不重复片段，并在断开或退出时只释放一次媒体租约。`realtimeMediaLease` 封装现有采集流的轨道释放生命周期。原有文字练习与本地录制复盘保持可用；真实提供方凭据与端到端音频验证仍属外部。`interview_rubric` 接受可选评分维度 `dimension` 与来自已持久化实时转写片段的答案 `segmentId`，使评分证据关联到精确片段，不会伪造招聘或就绪概率。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md) — 部署与启动。
- [工具栈](../../../employment/tools/STACK.md) — 录音、转写与实时能力的选型。
- [SenseVoice 提供方](../speech-to-text-sensevoice/README.zh.md) — 本地模型准备与校验。

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`interview_prepare` 返回准备作用域。`interview_search` 返回可见事实摘要及其来源与版本，以及已提交简历与选定通信的有界情景摘要。`interview_import` 返回不可变快照，包含 `content.kind`、来源身份与版本。`interview_context` 返回准备信息以及每个导入的 `stale` 与 `inScope` 标记。`interview_practice` 启动、回答、结束并读取关联 DSH Session 与角色的练习会话；`interview_rubric` 保存带证据且可带评分维度与答案片段引用的评分结果，并按结论报告进度。被拒绝的导入会说明原因；被拒绝的非 Interview 工具返回 `InterviewCapabilityDenied`。

#### Token 影响

Interviewing preset 的七个工具定义固定。结果只携带所选作用域、匹配事实与导入快照；选择器的结果上限与配置的职位描述预算限制其大小。

#### KV 缓存影响

工具定义稳定。导入会追加历史，作用域或来源修订变化会改变后续结果，因此由其重建的请求不再复用较早前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 练习会话、答案、带证据的评分结果（可包含评分维度与实时片段引用）与进度持久化在 Interview 领域中，并关联准备、Session、角色与雇主。
- 内置的 Gemini Live 与 OpenAI Realtime 适配器通过 HTTP/WebSocket 协议替身测试；真实凭据、音频设备、提供方计费与网络行为仍属外部，并列于真实环境验证清单。此构建中 OpenAI Realtime 仅声明 WebSocket 传输，尚未提供 WebRTC 传输。
- 选择器对当前事实、已提交简历与已发送通信做词法匹配；没有嵌入索引。简历情景只暴露产物元数据与绑定事实版本，不暴露 PDF 字节。未绑定职位或公司的简历与通信视为通用记录，与事实选择一致，因此在职位或雇主准备作用域内仍然可见。抑制只阻止未来外联；联系人选择退出后，已发送通信仍可导入。
- 面试官与关联申请只是练习通话的房间上下文；对话仍由输入框中选择的 Session 模型驱动；真实实时面试官需在“实时面试”偏好中显式启用。
- 选择器沿用 Employment 概览中预置的申请数据；尚未读取真实的申请跟踪器。
- 首次转写需要下载 SenseVoice 模型，CPU 推理接近实时。实时转写与实时面试官依赖已配置的 Gemini Live 或 OpenAI Realtime 适配器、协议连接与提供方凭据；本地 fixture 不代表真实提供方可用性或音频质量。
- 片段边界来自提供方的 VAD；一段连续回答仍会是一个片段。
- 复盘要求新会话中存在职位描述，缺失时会主动询问。
- 录音不加密存储。文件位于应用数据目录，受操作系统账户保护，而非口令保护。
- Interviewing 会话中其他会话面板分区仍会与练习分区同时出现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文 — 点击展开</summary>

WAV 编码器复制自 `packages/experimental/client-ui-voice-input` 中的辅助函数，因为客户端功能插件不能运行时导入另一个功能插件的值。语音输入格式变化时，两处编码器应保持一致。

房间标题使用 Wikimedia Commons 中处于公有领域的 2020 Google Meet 产品图标；Google 与 Meet 是 Google LLC 的商标。面试官头像来自 DiceBear 的 Personas by Draftbit（CC BY 4.0），保存在本地。

</details>
