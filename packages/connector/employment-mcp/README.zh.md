---
description: "Employment MCP helper"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-mcp

[English](README.md) | 中文

<a id="summary"></a>
## 概述

提供商插件通过此私有库共用 MCP 注册与账号展示。该库不会单独注册服务。所属连接器插件使用自身身份及已验证配置调用 mountMcpConnector。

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

源码部署说明见 [Employment](../../../employment/README.zh.md)。请在现有插件页进行配置。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

管理器与提示词注册由调用插件的生命周期管理。可选账号服务添加账号控件，不作为无界面使用的必需条件。要求应用客户端的提供商在缺少客户端 ID 时显示不可用的设置状态。该辅助库在 OAuth 与 API 密钥模式中均不接收原始凭据。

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
