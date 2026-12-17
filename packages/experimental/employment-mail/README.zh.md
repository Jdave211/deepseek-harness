---
description: "用于出站发送和受限只读入站回复轮询的 AgentMail 与 Gmail 适配器。"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-mail

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在设置 → 偏好设置 → 邮件中选择 AgentMail 或 Gmail，可在 Employment 出站操作账本后挂载生产用 `outboundProvider` 与 `outboundInboundPoller` 适配器。AgentMail 是推荐的默认选项，支持凭据引用中的 API 密钥或连接器 OAuth 授权；Gmail 使用“插件 → Gmail”中连接的授权，若授权缺少 `gmail.readonly` 与 `gmail.send` 则拒绝发送。选择禁用时不会挂载适配器。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延后工作](#known-limitations-and-deferred-work)
- [开发者说明](#dev-note)

<a id="use-this-package"></a>
## 使用此包

在 Employment 桌面应用中打开设置 → 偏好设置 → 邮件。选择 AgentMail（推荐），输入收件箱 ID，然后保存 `AGENTMAIL_API_KEY` 凭据引用，或使用“插件 → AgentMail”的 OAuth 授权。对于 Gmail，在“插件 → Gmail”中连接账号并包含 `https://www.googleapis.com/auth/gmail.readonly`，发送账号还需 `https://www.googleapis.com/auth/gmail.send`；选择 Gmail 并输入 `me` 或账号地址。密钥永远不会写入配置 YAML。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

Host 入口声明会投影到设置中的可变 Schemastery 配置。每次可变配置更新时都会协调 `ctx.outboundProvider` 与 `ctx.outboundInboundPoller`；选择 `none` 时两者都不挂载。AgentMail 使用位于 `https://api.agentmail.to/v0` 的文档化 REST API 与 Bearer 认证，并在受限只读轮询中包含垃圾邮件和回收站。Gmail 使用官方 REST API，发送时将原始邮件编码为 base64url，轮询时使用 `includeSpamTrash=true` 与 `in:anywhere`，并读取或刷新存储在 `mcp-client/gmail` 的连接器 OAuth 授权。两个适配器在查找时校验操作账本中的收件人与正文哈希，从不记录正文或密钥，限制响应大小，仅对幂等读取重试，并在凭据缺失或只读时失败关闭。Outbound 工具会在持久化的 `employment_outbound` 域中保存提供方游标并跨重启去重消息 ID。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [Employment](../../../employment/README.zh.md)
- [Outbound](../employment-outbound/README.zh.md)
- [AgentMail 连接器](../../connector/agentmail/README.zh.md)
- [Gmail 连接器](../../connector/gmail/README.zh.md)

<a id="model-experience"></a>
## 模型体验

无，因为邮件适配器与偏好设置只在 Outbound 工具内部运行，模型可见模式由这些工具拥有。

#### KV 缓存影响

无直接影响；邮件适配器选择不会改变 Outbound 工具架构与提示词。

## 已知限制与延后工作

<a id="known-limitations-and-deferred-work"></a>

- 真实 AgentMail 与 Gmail 凭据、提供方授权、邮件投递、垃圾邮件/回收站行为和速率限制仍为外部验证，列于 [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md)。
- Gmail 回复补全读取已发送线程；该可选读取期间提供方故障不会影响对账证据。
- 未实现提供方侧抑制同步；本地抑制仍为权威来源。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

HTTP 替身覆盖两个适配器、授权刷新与拒绝路径；真实测试保持环境变量门控。

</details>
