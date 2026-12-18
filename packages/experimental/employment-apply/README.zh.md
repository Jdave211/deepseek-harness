---
description: "Apply capabilities"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-apply

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在桌面应用的插件页打开申请能力，可保存可选的隐藏密码并导入原始 PDF。浏览器操作与创建账号无需按网站设置；已配置的每周、每次运行与验证码预算仍然生效。密码由受信任产品界面送入 Electron 主进程，使用操作系统 safeStorage 加密。模型收到引用而非密码值。源码部署会安装此私有组合包。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发说明](#dev-note)

<a id="use-this-package"></a>
## 使用此包

源码部署说明见 [Employment](../../../employment/README.zh.md)。插件页中的“申请能力”区块与流水线 Remote 由[自动化包](../employment-automation/README.zh.md)注册，并整个应用只挂载一次；此包负责工具及其读取的存储。

浏览器工具按 [opencode-browser](https://github.com/different-ai/opencode-browser) 的方式驱动可见的内联浏览器：`browser_list`、`browser_navigate`、`browser_snapshot`（带稳定 `[uid]` 的无障碍树）、按 UID 操作的 `browser_click` 与 `browser_fill`、`browser_eval` 及 `browser_screenshot`（作为图像附件返回以供视觉检查）。`browser_click_at` 可按截图中的视口坐标点击画布或 iframe 控件（例如验证码）。普通浏览与 `apply_browser` 都不需要按网站设置；`apply_browser` 仍是填写已保存密码并在 Main 日志中记录派发的路径。Employment 任务打开标签时，原生租约携带其任务、会话与账号身份，访客使用按账号与来源持久化的分区；其他任务与账号无法访问它。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

apply_browser 工具操作可见的原生浏览器。浏览器操作、创建账号、填写或提交申请无需按网站授权；验证码处理默认通过 `browser_screenshot` 与 `browser_click_at` 使用模型视觉；已配置的 `apply_browser captcha` 令牌求解器（付费 2Captcha 或本地/开源端点）仍使用每周尝试/费用预算。密码仅能填入已保存来源的密码输入框，且不使用剪贴板。日志在点击或验证码调用前记录意图；重复操作 ID 会停止并要求核对。不确定结果保留为未知。`apply_account` 检查 Main 持有的凭据引用而不返回其值，`correlate` 通过固定的只读邮件连接器工具搜索并只记录验证消息引用，不返回消息正文或密钥。浏览器中断（登录、验证、限流、受限）附带固定指引并记录为任务局部的动作检查点，因此只暂停相关任务；无中断的新快照会清除浏览器阶段的阻塞。导入的密码、书签记录与简历字节不会进入工具结果或日志。每次验证码尝试会先按已配置的求解器、每周美元费用上限、单次价格及价格来源/版本，在 Employment 动作账本中预留一个有尝试与费用上限的每周预算；求解器禁用、定价依据缺失、尝试预算耗尽或会超出费用上限时，都会在任何求解器或服务商请求前拒绝。已确认尝试按实际估算费用结算，失败或对账后的尝试则按记录结果释放或计入预留费用。`apply_fit` 把职位匹配评估绑定到职位当前 JD 抓取、确切角色与指定候选人事实版本。每条标准必须引用已绑定事实或 JD 摘录；引用版本缺失时保存会被拒绝，事实修正或 JD 变化后再次读取会报告 `stale` 与变化的绑定。简历上传前，Main 要求产物清单中的职位、角色、JD 哈希与事实版本与上传请求一致；此包先解析职位当前 JD 与草稿申请绑定，Main 再等待招聘网站渲染出的解析字段，返回其规范化哈希并保存上传记录。仅在提供 `parsedSelector` 时等待招聘网站渲染的解析字段；网站没有解析预览时会记录非空占位并在附上文件后继续，返回规范化哈希并保存上传记录。职位变化或草稿过期仍会拒绝上传。

`apply_submit` 从未阻塞的草稿、申请、账号、匹配、简历与 JD 构建不可变清单，重新核对所有绑定与已核验的上传记录，预留并认领 Employment 动作，再携带该动作 ID 点击提交控件。重复幂等键会返回已确认的既有提交；未确认的清单在复用前会针对当前草稿、事实、匹配、账号与职位重新校验。动作预留会在任何页面操作前原子地检查每周与每次运行提交预算。Main 等待调用方指定的回执选择器，返回最终 URL、可见文本哈希与回执文本。只有回执文本能确认提交并把申请标记为已提交；丢失或不可读的响应保持未知，`reconcile` 会重新读取页面，只有出现回执文本时才结算。已保存答案修订号变化也会使草稿过期。挂载 Employment 通知服务时，保存阻塞草稿、用尽每周验证码尝试或费用预算以及让提交保持待对账，都会各发送一条去重通知，链接到所属 Session 以及对应的草稿、提交或预算身份；通知存储失败只记录日志，不改变工具结果。

`employment-apply/journal` 将 Main 日志读取器挂载到共享动作账本，并持有一个用于 Apply 恢复的持久一次性 Schedule 唤醒任务。当存在未知动作或需要恢复的过期派发租约时创建该唤醒任务；每次新的 Schedule 投递都会运行恢复；没有可恢复动作时删除任务。后续唤醒会将延迟逐次翻倍直到 `recoveryMaxDelayMs`，并在一个待处理阶段达到 `recoveryMaxDeliveries` 次投递后停止，因此只有服务商或用户才能澄清的不确定状态不会无界地创建模型会话。`apply_submit` 的 `op: recover` 可按需执行同一恢复，`op: checkpoints` 列出阻塞的任务检查点。Schedule 投递只提示需要检查对账工作，绝不证明提交已经成功。`apply_submit` 的 `op: reconcile` 会先通过租约 fencing token 结算已派发动作，或依据回执证据确认此前失败的动作，再确认提交。

`employment-apply/store` 行在整个应用中只挂载一次并打开 `employment_apply` 存储域；Apply preset 内的工具读取这份共享状态，因此多个 Apply 会话不会各自读写独立答案库。答案、职位与申请记录在工具报告成功前已持久化。答案库跨重启保留，用户给过一次的答案可被之后的定时运行复用。缺少答案时只暂停需要它的那条申请，问题进入暂停清单，运行继续处理其他职位。

`apply_jobs` 是职位获取台账。一次运行把每个职位连同确切租户来源、招聘编号、URL 别名以及（抓取到时）主来源 JD 的 URL 保存一次；可提供抓取文本由宿主计算 sha256，或显式提供 sha256。同一租户与招聘编号的规范化 URL 别名合并为一条职位；JD 哈希发生变化时会追加不可变快照，并把由该职位建立的草稿或暂停申请标记为过期。每次来源检索都通过 `discover` 记录为完整或不完整，不完整的检索必须给出原因；在相同来源的下一次完整检索之前，覆盖状态保持不完整，因此空的职位列表绝不会被当作“没有职位”的证据。用相同 URL 或招聘编号创建申请记录会把该职位标记为已申请。`apply_account` 为每个租户保存一条账号状态，只包含凭据与验证消息引用。`apply_draft` 保存表单草稿的字段清单与取值哈希、答案 ID、绑定的简历产物与事实版本，以及单调递增的表单修订号；未回答的问题只阻塞该草稿，恢复时必须提供当前表单修订号、JD 哈希与可选简历哈希。设置 → 申请自动化中的每周上限、每次运行上限与每周验证码尝试及费用上限由动作账本在派发提交或验证码尝试时强制检查；创建申请记录不会消耗提交预算。已提交记录还必须带有定制简历的产物 ID 与 sha256。若未挂载自动化插件，则不存在策略，派发预算不设上限。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`browser_list`、`browser_navigate`、`browser_snapshot`、`browser_click`、`browser_fill`、`browser_eval` 与 `browser_screenshot` 通过 Chrome DevTools Protocol 驱动内联浏览器：快照把无障碍树渲染为 `[uid] role "name"` 行，后续操作引用这些 UID。`apply_browser` 接收 `operation` 对象，在 `result` 中返回规范 JSON；公开状态包含密钥引用、来源 ID 及操作日志，已派发操作不代表招聘网站已确认接收，网页内容属于不受信任数据。`apply_answers` 查找、保存、列出、删除可复用答案并列出待补答案；`apply_jobs` 保存、列出并更新已获取职位，记录一次来源检索并报告覆盖状态；`apply_fit` 记录并复查有证据绑定的职位匹配；`apply_account` 探测 Main 持有的凭据引用、通过只读邮件连接器关联验证消息并记录各租户账号状态；`apply_draft` 保存并恢复表单草稿；`apply_submit` 提交已验证草稿、报告或恢复动作对账，并仅在回执证据下完成申请；`apply_record` 创建并更新流水线及定时运行读取的申请记录：已保存答案是由用户或档案提供的已确认值而非模型猜测，缺少招聘网站或邮件回执与定制简历的提交会被拒绝，每周或每次运行提交预算耗尽时 `apply_submit` 会在任何招聘网站页面操作前拒绝派发；省略 `receiptSelector` 时会从页面检测常见确认文本。

#### Token 影响

工具定义与调用结果通过标准工具管线写入请求及 Session 日志；原始密码和验证码服务密钥不进入结果。答案库与申请记录结果均为有界列表，只有作用范围覆盖当前公司、职位或网站的答案才会返回。

#### KV 缓存影响

稳定的工具定义可复用前缀；新结果追加历史，配置更改可能影响缓存复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 通过已配置的求解器支持 reCAPTCHA v2 与 Turnstile：默认模型视觉使用图像模型配合 `browser_screenshot` 与 `browser_click_at`（无需付费密钥），2Captcha 需要已保存密钥和账户余额，也可选择仅在明确部署配置下启用的本地/开源求解端点（`DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER=local` 与 `DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL`）。付费/本地令牌求解在没有求解器及正的每周美元费用上限、价格依据时保持禁用；模型视觉会在所选模型无法查看图片或挑战未通过时明确报告。返回令牌不代表验证码已通过。账号验证、多重认证或不支持的网站仍可能需要用户操作。普通浏览器标签仍按工作区隔离；Employment 任务标签把租约绑定到任务、会话与账号，按账号与来源持久化的分区在任务间保留该账号登录，同时排除其他任务与账号。导入的书签仅保存在浏览器设置页，导入的凭据或简历字节会从工具输出中脱敏。此机制保护正常工具接口，无法防御能访问同一操作系统账号的其他程序或开发工具。不同操作 ID 无法保证所有申请的语义去重。
- 待补清单只列出阻塞暂停申请的问题；此包不会提示用户、恢复暂停的申请或调度运行；计划运行由 `employment-automation` 负责。搜索职位使用可用的网页工具，搜索受阻时可通过 `browser_navigate`/`browser_snapshot` 直接打开雇主页面或搜索结果页；`apply_jobs` 记录搜索结果，并在提供 JD 文本时由宿主计算 sha256，此包本身不抓取页面。URL 别名只忽略协议大小写、默认端口、片段、末尾斜杠与推广参数；不同租户主机的 URL 属于不同身份。上传时会检查简历事实版本与职位 JD。招聘网站解析文本由调用方指定的选择器在有限等待后捕获；它证明页面渲染了什么，不代表雇主已接受申请。表单草稿只保存哈希与引用，不保存字段值；填写与上传仍通过 `apply_browser` 执行。提交确认可依赖调用方指定选择器，也可在省略选择器时由页面常见确认文本检测；页面文本哈希只证明渲染内容，不代表雇主端已接受。
- 每次运行的提交预算按当前 Session 记录，每周提交、验证码尝试与验证码费用预算按 UTC 周划分，因此定时运行每次都有全新的每次运行额度，而长期复用的手动会话会持续累计其每次运行上限。
- 浏览器快照中的 UID 只属于该次快照；页面变化后需重新读取。快照会展开无名称的布局容器，`browser_fill` 拒绝密码或文件输入，已保存密钥仍走 `apply_browser` 路径。截图保存为 PNG 文件并按路径返回，而不是聊天图片。
- 仅在挂载自动化策略插件时才会限制派发预算；未挂载时没有配额。后续 Apply 恢复唤醒需要基础 Web 组合挂载的 Schedule 服务；没有 Schedule 的无界面组合只保留启动恢复。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
