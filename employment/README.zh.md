# Employment

[English](README.md) | 中文

此部署从源码运行原 DeepSeek Harness 桌面应用，保留其侧栏、对话、输入框、设置、模型控件、后台任务、浏览器功能与原生外壳。

会话区分为 Apply、Outbound 与 Interviewing 三个分区。所选分区保留名称，其余两个折叠为图标（文档、纸飞机、麦克风），当前工作区始终一目了然。每个分区使用独立且持久化的 DSH 智能体预设，新会话继承所选分区。搜索仅覆盖当前分区。会话日志仍使用 DSH 日志。

使用仓库支持的 Node 版本，通过 `pnpm install --frozen-lockfile` 安装依赖，再运行 `pnpm run dev:employment` 构建与启动。构建后可用 `pnpm run start:employment` 启动现有产物。启动器会准备 DSH 捆绑运行时，因此首次启动需要额外磁盘空间。

已验证源码开发启动器。从此 Desktop 目录源码进行 Finder 冷启动时，macOS 拒绝读取应用清单（`EPERM`）。生成的启动器现已保留主运行时路径，但 Finder 访问源码仍需用户授予文件夹权限，或使用包含全部运行文件的独立打包应用。此处尚未验证发布打包。

Employment 将 home 与浏览器状态保存在 `apps/desktop/.desktop-dev/`。启动器将 [Employment 组合包](../packages/bundle/employment/cordis.patch.yml) 加入桌面配置，保留用户设置，并在迁移时备份原生成的 home 补丁。设置 `DSH_HOME` 或 `DSH_DESKTOP_USER_DATA_DIR` 可覆盖相应路径。

应用直接进入工作区。Employment 组合禁用内置 DeepSeek 供应商账号、其托管 Messages 模型和搜索适配器、充值通知、推荐及遥测。开始使用智能体前，请在 Models 中配置独立模型提供商，无需 Career Harness 账号。跳过供应商欢迎页不会提供模型凭证。原包标识与许可证署名保持不变。

网页搜索同时挂载两种配置的提供方：存在 DeepSeek API Key 时可使用 DeepSeek，Brave Search 从 `BRAVE_SEARCH_API_KEY` 凭据引用（或绑定的 `apiKeyEnv`）读取订阅令牌，不会把密钥写入配置档 YAML。两者都无密钥时，Apply 仍可在可见浏览器中直接打开雇主页面、招聘网站或搜索结果页完成职位获取。多查询研究中有来源失败时，成功结果会保留，结果会把失败查询报告为不完整覆盖；`apply_jobs` 无法访问来源的检索轮次会记录为带原因的不完整覆盖，绝不会作为没有在招职位的证明。

设置中的“申请自动化”保存自主模式、直接提交权限与运行限制。直接提交会在“自动化任务”中保留一个周期性任务，每隔数天启动新的 Apply 会话；提交前审核会删除该任务。Apply 的浏览器操作与创建账号无需按网站设置；模式仍不会提供模型凭据或验证码余额。验证码处理默认使用模型视觉：智能体通过所选图像模型查看浏览器截图并用坐标工具点击验证控件，无需付费密钥。也可改用已保存密钥的 2Captcha 或本地/开源求解端点；将求解器切回禁用即可手动完成。提交前审核模式会阻止提交，直到开启直接提交。

[工具选型](tools/STACK.md)与[真实环境验证清单](tools/LIVE-VALIDATION.md)记录已选集成、授权要求、测试替身覆盖的场景与尚需真实账号验证的项目。运行 `pnpm run tools:employment` 可查看本地源码及凭证环境变量是否存在；该命令不发送外部请求，也不验证授权。`tools/examples/` 中的示例是禁用状态的方案，应用不会加载它们。

各预设组合不同的能力集。Apply 拥有可见浏览器代理与简历工具，并受其保护守卫约束；Outbound 保留研究、文件与调度工具；Interviewing 仅限练习对话及其专属指令。因此 Apply 能力不会出现在 Interviewing 或 Outbound 会话中。早期原型的领域服务保存在 `archive/pre-dsh-prototype`，尚未接入此部署。

在插件页连接自己的 AgentMail、Gmail、Google 日历及 Notion 账号。Google 应用注册由维护者或自部署用户配置一次，此后用户分别授权。申请能力页可输入可选的隐藏密码、验证码服务密钥及导入简历 PDF；其标签把租约绑定到任务、会话与账号，并在账号与来源分区中保留登录，而 `apply_account` 只探测已保存凭据引用并通过只读连接器关联验证消息。具体行为与限制见[申请能力](../packages/experimental/employment-apply/README.zh.md)及[简历工具](../packages/experimental/employment-resume/README.zh.md)。

AgentMail 是推荐默认的邮件发送与只读轮询适配器，通过 OAuth 或 `AGENTMAIL_API_KEY` 凭据引用配置（[AgentMail 设置](../packages/connector/agentmail/README.zh.md)）。当用户为发送而连接账号时，Gmail 也是受支持的发送适配器：其默认权限为只读，只有该账号在授权前把 `scope` 配置为包含发送权限时才会请求 `gmail.send`（[Gmail 设置](../packages/connector/gmail/README.zh.md)）。在**设置 > 偏好设置 > 邮件**中选择服务商与账号；禁用时不会挂载适配器。生产适配器位于 [employment-mail](../packages/experimental/employment-mail/README.zh.md)，获准预设中的连接器工具在模型派发时保持只读，发送通过操作账本对账，受限回复轮询使用持久化游标去重，真实邮箱测试仍属于外部工作。

Interviewing 打开一个默认关闭摄像头的预览房间，每次只问一个问题，并提供本地录制控件；其 preset 不包含 Apply 工具。开启摄像头即进入视频面试，不开启则只录制语音。面试录音保留在本机：排练卡片或输入框旁的控件负责录制，插件页的面试录音或 Interviewing 会话面板可回放、用本地 SenseVoice 模型转录或删除。复盘会根据带时间戳的转录准备一段未发送的审查提示，并将练习回答与已确认经历区分开，详见[面试录音](../packages/experimental/employment-interview/README.zh.md)。本地协议和测试网站验证不代表真实招聘网站或付费验证码服务已验证。打包前运行 `pnpm run tools:release-check` 并按[发布检查清单](tools/RELEASE-CHECKLIST.md)执行；缺少证书凭据时，Apple/Windows 签名与公证仍需外部完成。
