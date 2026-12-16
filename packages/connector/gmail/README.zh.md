---
description: "Gmail"
kind: "package-bundle"
---

# @deepseek-ai/dsh-gmail

[English](README.md) | 中文

<a id="summary"></a>
## 概述

每位用户在插件页连接自己的 Gmail 账号。应用维护者先在高级设置中配置 Google 桌面 OAuth 注册，之后用户分别完成授权。未配置客户端时，页面显示需要应用设置。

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

源码部署说明见 [Employment](../../../employment/README.zh.md)。应用维护者先配置一次 Google 桌面 OAuth 客户端（`clientId` 及可选 `clientSecretRef`，经凭据服务保存，不内联写入），此后用户在 **插件 > Gmail** 中连接自己的账号，端点为 `https://gmailmcp.googleapis.com/mcp/v1`。

默认权限为 `https://www.googleapis.com/auth/gmail.readonly`：账号可搜索、读取申请回执与招聘者回复，但不允许发送或更改邮件。只有用户为发送而连接账号时，Gmail 才作为额外的受支持发送适配器启用；对此账号，请在授权前把 `scope` 配置为同时包含 `https://www.googleapis.com/auth/gmail.readonly` 与 `https://www.googleapis.com/auth/gmail.send`，然后重新连接以请求发送权限。以默认权限连接的账号保持只读。连接器邮件变更工具在模型派发时会被拒绝，对外发送经 Employment outbound 动作账本与已配置的发送适配器执行。真实访问需要运营方完成 Google OAuth 注册并获得用户同意；本地 OAuth 与 MCP 协议测试使用提供方替身。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

默认端点为 Google 托管的 Gmail MCP 服务，初始权限为 gmail.readonly。通过插件页或配置档设置 clientId 及可选 clientSecretRef。密钥通过凭据服务保存，不写入内联配置。本地断开会移除已保存授权；如需撤销服务商侧授权，请在 Google 中撤销访问。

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
