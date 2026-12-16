---
description: "AgentMail"
kind: "package-bundle"
---

# @deepseek-ai/dsh-agentmail

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在插件页连接自己的 AgentMail 账号，或在可选账号设置中输入 API 密钥。源码部署会安装此私有组合包，不会导入个人凭据。管理器负责 OAuth、令牌刷新、工具加载与断开连接。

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

源码部署说明见 [Employment](../../../employment/README.zh.md)。在 **插件 > AgentMail** 中连接自己的 AgentMail 账号。托管端点为 `https://mcp.agentmail.to/mcp`。默认使用 OAuth（`authMode: oauth`）；插件设置区域也接受个人 API 密钥（`authMode: api-key`），它保存为凭据引用 `AGENTMAIL_API_KEY`，不会写入配置档 YAML。

AgentMail 是求职外联推荐默认的发送适配器：它把申请邮件放在独立邮箱中，使交付物与回执可路由到用户账号邮箱。连接账号后，其工具在获准预设中仅以只读方式参与模型派发；连接器邮件变更工具会在派发时被拒绝，对外发送经 Employment outbound 动作账本与已配置的发送适配器执行。本地 OAuth 与 MCP 协议测试使用提供方替身；真实访问需要用户自己的 AgentMail 授权或 API 密钥。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

配置决定服务端点、OAuth 客户端、权限、工具加载策略与 OAuth 或 API 密钥认证。API 密钥模式从凭据存储读取 AGENTMAIL_API_KEY。账号授权与发送消息许可分别管理。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

通过共享 MCP 客户端间接影响模型：连接后提供带命名空间的工具与账号连接指导。

#### KV 缓存影响

稳定的服务目录可复用前缀；连接和工具目录更改可能影响复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 实际访问需要用户授权及服务商可用。本地协议测试不代表生产服务兼容，也不授予外部操作权限。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
