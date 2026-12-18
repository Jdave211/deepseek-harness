---
description: "Google Calendar"
kind: "package-bundle"
---

# @deepseek-ai/dsh-google-calendar

[English](README.md) | 中文

<a id="summary"></a>
## 概述

应用维护者完成一次 Google 桌面 OAuth 注册后，每位用户在插件页连接自己的 Google 日历账号。源码部署会安装此私有组合包，不会复制 Codex 或 CareerOps 令牌。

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

初始权限为 calendar.readonly。只读连接不允许创建事件或邀请。端点、clientId、可选 clientSecretRef、scope 与 toolLoading 均可在配置档设置。扩大权限需要重新取得账号授权。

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
