---
description: "Protected Apply mode"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-apply-protected

[English](README.md) | 中文

<a id="summary"></a>
## 概述

Employment 的 Apply 预设在自己的智能体作用域加载此私有兼容行。Apply 能力目录现位于 `@deepseek-ai/dsh-employment-policy`；此行让较早的组合配置继续使用该目录。Outbound 与 Interviewing 直接以各自预设身份加载共享策略。此插件没有独立应用入口。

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

每次工具调用都会通过 `@deepseek-ai/dsh-employment-policy` 中的共享 Apply 清单检查。允许浏览器代理、Apply 记录、主记忆工具、简历工具、研究辅助工具及已连接服务中的部分读取操作；拒绝任意 shell、文件编辑、不受限浏览器代码执行、子智能体及未知工具。MCP 操作名称会按读取与修改动词进行保守检查；提供商更改名称可能需要更新策略。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

被拒绝的调用返回 `ApplyCapabilityDenied` 与 `APPLY_CAPABILITY_DENIED`；允许的调用保留所属工具的结果。该策略不会接收隐藏凭据。

#### Token 影响

工具定义与调用结果通过标准工具管线写入请求及 Session 日志；原始密码和验证码服务密钥不进入结果。

#### KV 缓存影响

稳定的工具定义可复用前缀；新结果追加历史，配置更改可能影响缓存复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 实际访问需要用户授权及服务商可用。本地协议测试不代表生产服务兼容，也不授予外部操作权限。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
