---
description: "提供统一的插件目录，包含官方集成和通过凭据服务认证的自定义 MCP 连接。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-client-ui-connectors

[English](README.md) | 中文

## 概述

开启本包后，插件页显示可搜索的统一目录，包含已安装工具侧栏、按文档与跟踪表、联系人与外联、研究与作品、面试与日程分组的集成，以及本地品牌图标。内置配置和组合包管理位于**高级插件设置**中。连接表单及已安装组合包的详情沿用管理器的现有操作；主目录不再划分插件与连接器标签。

## 目录

- [使用本包](#use-this-package)
- [实现原理](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

Firecrawl 使用官方托管的 OAuth 连接。账号授权后，MCP 工具支持网页搜索与抓取，以及已发布的 `jobs_search`、`people_company_search` 和 `people_company_enrich` 操作。可用性、覆盖范围、速率限制和积分由 Firecrawl 及连接账号决定。集成不会把账号令牌存入聊天或端点 URL。

连接模板包含 Google Workspace（Drive、Docs、Sheets 和通讯录）、Microsoft 365（Outlook、日历、OneDrive 和 Excel）、只读 GitHub、Hunter 邮箱查找/验证以及 Calendly 空闲时间/预约链接。Google 通过 uvx 使用固定版本的 `workspace-mcp`，需要应用的一次性 Google OAuth 客户端注册。Microsoft 通过 npx 使用固定版本的 Softeria 适配器及设备码登录。托管服务使用厂商端点；GitHub 需要访问令牌，Hunter 和 Calendly 使用 OAuth。保存模板不等于完成账号连接或授权任务：启用后完成账号同意并检查连接。Sheets 支持范围读取、更新和追加行，可按请求同步跟踪表；不会自动运行无人值守的双向同步。

打开**插件**，在**实验性插件**下启用**连接器**。也可在目标 [profile](../../boot/app-boot/README.zh.md#profiles) 的 `package.json` 中，将 `@deepseek-ai/dsh-client-ui-connectors` 加入 `dsh.profile.bundles`。之后“已安装”旁会出现“连接器”标签；关闭这个 bundle 会移除标签。

每个集成显示品牌图标、名称与简介。目录与已安装侧栏使用统一的图标处理方式：均衡尺寸、可用时采用透明矢量图、圆角应用图标以及适应主题的单色符号。未安装组合包的添加操作打开共用安装确认；已安装条目打开组合包设置。启用组合包与连接账号仍为独立步骤。目录不会把已保存配置标为已验证连接。

当 profile 运行 [MCP 管理器](../../mcp/mcp-manager/README.zh.md)、配置编辑器和凭据服务时，目录将已保存的自定义服务器与已安装插件一同列出。已保存仅表示已配置，不代表已认证或连接；状态与测试位于详情页。

已知集成从目录和已安装侧栏打开引导式配置页面，自动填写厂商 URL、连接方式、命令参数和凭据引用。OAuth 集成沿用共用账号控件；GitHub 和 Perplexity 只要求密钥或访问令牌。原生连接器组合包在同一页面安装或启用，并显示各自的账号控件。**高级设置**打开已有连接的技术编辑器。没有已知配置方式的自定义集成仍可使用**添加 MCP 服务器**。目录排除飞书、企业微信和钉钉，也不显示其已安装条目。厂商和图标来源见 `THIRD_PARTY_NOTICES.md`。

Google Workspace 将一次性客户端注册放在 **Google 应用配置**中。保存后，用户输入 Google 邮箱并选择**登录**。Microsoft 365 在**启用**时安装固定版本的连接助手，并提供**登录**和**检查账号**操作。设备验证码和厂商登录页面直接显示在引导页中。已有的自定义连接方式、认证模式或本地命令保留不变，需要通过**高级设置**修改，不会被静默覆盖。

**LinkedIn** 打开专用的 Unipile User MCP 页面。**启用 LinkedIn** 保存官方 `https://api.unipile.com/mcp` 服务器，使用 OAuth 和 `mcp:read mcp:write` 权限；**连接**沿用共用授权控件、凭据存储和管理器生命周期，无需开发者 API 密钥。用户需要具有目标 LinkedIn 账号 User MCP 访问权限的 Unipile 账号；[厂商指南](https://developer.unipile.com/v2.0/docs/user-mcp)说明如何授予访问权限，并通过 **My MCP accounts** 关联账号。仅授权 Unipile 不会关联 LinkedIn。**测试连接**检查 MCP 工具可用性，不检查 LinkedIn 账号归属；可让助手列出已连接的 LinkedIn 账号，单独确认关联。页面支持退出登录、重试、重新启用已停用服务器以及打开连接设置。

已知的固定版本 Google 和 Microsoft 连接助手仅在用户选择引导式配置操作后启动。自定义本地命令以用户权限在这台电脑上运行，不经过沙箱，所以在它启动之前，技术编辑器会先请用户确认：保存本地命令时（服务器处于关闭状态的除外），以及打开本地命令的开关时。保存之后，已开启的服务器必须在运行：它的行用保存的配置无法启动时，Host 恢复 profile 补丁并报告原因。关闭的服务器保存时不会启动，所以其中被 MCP 管理器拒绝的内容，要到开启服务器时才显示。打开开关后未能启动的服务器保持开启状态，并在它的行和页面上显示原因。

已保存服务器的页面在服务器已开启且使用 OAuth 时显示账号区块，其中有**连接**、**退出登录**和**重试**。**测试连接**在服务器开启期间出现；它对已保存的行运行管理器的探测，所以表单有未保存的修改时不可用，结果显示工具数量或失败原因。页面打开期间，它的服务器在别处被删除，或者它的行变成表单无法读取的行时，一条提示会取代表单和其中未保存的修改，面包屑回到标签中的列表。

页面上的**删除**会移除 profile 补丁添加的行，同时删除服务器的 OAuth 授权和为它保存的密钥。其他组合层添加的行可以编辑或关闭，但不能删除。编辑时去掉 OAuth 会先删除授权，每次保存编辑都会删除这一行不再引用的密钥。删除和编辑都不会删除其他行仍在引用的密钥，无论那一行是开启还是关闭。每次保存、删除和开关都由 Host 作为一次操作执行，遇到第一个被拒绝的步骤即停止。

-----

<a id="understand-the-implementation"></a>
## 实现原理

<details>
<summary>实现细节 — 点击展开</summary>

bundle patch 插入本包的一行。Host 入口提供 `connectors`，浏览器入口贡献 `plugins.catalogue`。`ConnectorsController` 通过 `pluginManager.listBundles`、Host 变更和连接重置跟随组合包状态。未安装的组合包按当前版本安装，已安装条目打开组合包详情。目录负责搜索与分组，管理器保留安装对话框、故障恢复和高级配置。

`integrationSignIn` Remote 仅通过标准执行管线调用固定版本连接助手的登录和账号检查工具，不进入模型请求或 Session 历史。它只返回已验证的厂商 URL、设备验证码和账号状态，不转发原始连接助手载荷或令牌。每个厂商同一时间只运行一个请求，并拒绝并发请求。离开配置页面或卸载插件会取消未完成的请求。生成登录链接后，浏览器回调和过期仍由连接助手管理。Google 验证只读取一个 Drive 条目并丢弃文件详情；Microsoft 使用 `verify-login`。

浏览器入口挂载生成的 `connectors` Remote，并让目录和服务器编辑器共用一个 `CustomServersController`。服务器详情键为 `server:<row id>`；新表单键为 `new`、`new:apollo` 或 `new:perplexity`。控制器订阅 `watchServers`，写入携带已接受的版本。失败的流仅在**重试**后恢复。卸载 Remote 前会关闭流。

Host 服务从 [`ctx.configEditor.configuration()`](../../boot/config-editor/README.zh.md) 读取行：模块为 `@deepseek-ai/dsh-mcp-manager/server` 的每一行，连同它是否关闭、是否在运行或为什么没有运行、是否由 profile 补丁添加，以及表单能读取时它按原样写出的配置。`watchServers` 在订阅时发送列表，并在每次 `app-boot/config-reload`、每次 `plugin-manager/changed` 以及每次经本服务做出的修改之后再次发送。列表的 revision 是一个摘要，涵盖各行的 id、配置和开关，以及哪些行由 profile 补丁添加。配置编辑器、插件管理器、凭据服务或 MCP 管理器缺失期间，服务返回 `{ available: false }`，区块不渲染任何内容。

Host 服务一次只执行一个修改。它对过期的 revision 返回 `connectors/conflict`，区块报告冲突后重新打开流；遇到第一个被拒绝的步骤时返回 `connectors/refused`。保存时，服务用表单自己的规则和行插件的 `Config` 校验草稿，删除被去掉的 OAuth 授权，用编辑器的 `insert()` 或 `editRow()` 写入行，保存密钥，再删除这一行不再使用的密钥。写入被拒绝时不保存任何密钥；行引用的密钥保存之后，管理器会重新连接已写入的行。删除时，服务删除授权，调用编辑器的 `remove()`，再删除服务器的密钥。开关调用 `pluginManager.setPluginEnabled`，由它把开关写入 profile 补丁；`applied` 之外的任何结果都是拒绝。已开启的服务器的授权通过 `mcpManager.signOut` 删除。对于关闭或未能启动的服务器，服务从凭据服务中删除它的 `oauth.credentialKey` 所指的记录，除非另一个服务器行指向同一条记录，或者管理器中某个服务器的名称构成了这条记录的键：连接器的服务器把授权保存在 `mcp-client/<名称>` 下。

MCP 账号服务和配置编辑器运行期间，Host 服务把每个已开启的 OAuth 服务器行以键 `mcp:<名称>` 登记到 `ctx.mcpAccounts`，文案中写出服务器名，并跟随与流相同的变化。每个这样的行以 `status` 形式渲染 [`ui-connector-account`](../../client/ui-connector-account/README.zh.md) 的 `connector.account` 组件工厂，它的页面以 `section` 形式渲染。只在大小写、`-` 和 `_` 上不同的服务器名会共用同一个凭据引用，因此会被拒绝；同一个服务器中对应到同一个引用的请求头名或环境变量名同样会被拒绝。以下情况的保存也会被拒绝：其中两个密钥行会把值存到同一个引用下；另一个行使用了它自身的某个 `MCP_<名称>_` 引用；草稿把一个已保存的密钥留在保存后的行不使用的引用下；或者某个请求头或环境变量行名为 `__jsExpr`，Loader 会把它当作 `!!js` 表达式求值。

- [bundle 补丁](cordis.patch.yml)
- [Host 源码](src/index.ts)
- [浏览器源码](src/client/index.ts)
- [测试](tests/)

</details>

-----

<a id="further-exploration"></a>
## 延伸阅读

- [插件页](../../client/ui-plugin-manager/README.zh.md) — 页面标签和安装对话框。
- [MCP 管理器](../../mcp/mcp-manager/README.zh.md) — 自定义区块写入的服务器行和它运行的探测。
- [配置编辑器](../../boot/config-editor/README.zh.md) — 写入 profile 补丁的行操作。
- [插件管理器](../../boot/plugin-manager/README.zh.md) — 行的开关，以及 profile 如何应用它。
- [MCP 账号](../../mcp/mcp-account/README.zh.md) — 使用 OAuth 授权的服务器的账号。
- [连接器账号界面](../../client/ui-connector-account/README.zh.md) — 显示账号区块或状态的组件工厂。

-----

<a id="model-experience"></a>
## 模型体验

间接影响来自“安装”添加的连接器 bundle、开关启用或停用的连接器 bundle，以及保存的自定义 MCP 服务器：每个连接器负责自己面向模型的内容，每个已启用的自定义服务器通过 MCP 管理器提供工具，标签本身不增加工具或提示词。

#### KV Cache 效果

标签不增加模型上下文。安装连接器，或者开启、关闭连接器，会按该连接器的说明改变后续请求。添加、开关或删除自定义服务器会按管理器的说明改变后续请求的工具。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 名单只包含 DSH 发布的连接器；新增连接器时，要在这里加上它的包名、文案和图标。每一行的名称和简介是本包的文案，须跟随连接器自身的显示名称，没有检查比对两者。
- 已安装条目仅表示已配置；认证和实时连接状态位于各自详情页。
- 内置插件开关和账号引导仍可在高级组合包详情中使用。
- 安装要求连接器包已按当前 DSH 版本发布；开发构建改用 `dsh plugin add` 安装连接器。
- 自定义服务器不能与已加载连接器注册的服务器同名，因为管理器拒绝同一个名称的第二次注册：以这个名称保存会被拒绝；这样的连接器与已有的自定义服务器一同加载时，两者中后注册的那个无法启动。两者的 OAuth 授权也都会保存在 `mcp-client/<名称>` 下。
- 区块按原样显示行的配置，所以组合文件中以明文而不是凭据引用保存的密钥会出现在表单中。
- 配置被 home 补丁或命令行覆盖文件覆盖的行无法保存；由这类组合层决定的开关也不会改变。
- 在没有启用热重载（HMR）的 profile 中，开关保存到 profile 补丁，下次启动时生效；标签会报告这一点，并继续显示运行中的状态。
- 服务器页面保留打开时的值：页面打开期间这一行在别处发生变化时，保存会用页面上的值替换表单所编辑的字段。
- 在标签之外做出的修改（例如手工编辑 profile 补丁）引入了无法启动的行时，Host 会应用这次修改，但不发送列表，因为 `app-boot/config-reload` 只在没有引入失败行的重新组合之后发出。已打开的标签要到下一次列表才显示这次修改。
- 行没有写凭据键的 OAuth 服务器，名称只能包含小写字母、数字和 `-`，并以字母开头，因为这时名称构成其授权的凭据键。
- 本地命令以用户权限在 Host 上运行，不经过沙箱。

-----

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
