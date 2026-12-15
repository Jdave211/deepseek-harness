---
description: "Career Harness 预设能力清单"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-policy

[English](README.md) | 中文

<a id="summary"></a>
## 概述

每个 Career Harness 预设在自己的智能体作用域内加载此私有策略。一份清单定义 Apply、Outbound 与 Interviewing 可调度的确切工具目录，作用域守卫在每次执行时检查调用，包括组合完成后注册的工具。此插件没有独立应用入口。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发者说明](#dev-note)

<a id="use-this-package"></a>
## 使用此包

Apply 和 Outbound 还允许有限的本地表格、演示文稿、报告和 OCR 工具。明确列出的云文件编辑及连接器登录操作可执行；Microsoft 邮件/日历写入、GitHub 写入、Drive 共享权限修改及通用 Graph 批处理仍被拒绝。Calendly 可创建单次预约链接，但不能预订或取消会议。Interviewing 允许转录分析，不允许文件或关联账号访问。

Apply 与 Outbound 允许 `pdf_read`、`document_read`、`document_edit` 和 Office 渲染、转换、重算工具；Apply 还允许 `resume_import`。文档路径沿用文件系统读取权限，上传文件必须在当前会话中有引用。编辑通过文件系统写入权限和 Session 当前的隔离策略创建新的 PDF 或 DOCX，不提供 shell 或任意文件写入。Firecrawl 仅允许明确列出的搜索、抓取、目录、职位和人员查询工具，浏览器交互和创建监控仍被拒绝。Interviewing 不允许这些文档或连接器工具。

[Employment 组合](../../bundle/employment/README.zh.md)会为每个预设插入一行，`config.preset` 指定 `apply`、`outbound` 或 `interviewing`。仍加载 `@deepseek-ai/dsh-employment-apply-protected` 的旧配置通过兼容行继续使用 Apply 清单。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

`CAPABILITY_MANIFESTS` 是三个预设的唯一目录。Apply 允许浏览器代理、Apply 记录、主记忆工具、简历工具、研究与只读连接服务操作。Outbound 允许共享记忆、外联与研究工具以及只读连接服务。Interviewing 只允许准备、搜索、导入、上下文与提问工具，不允许任何连接操作。MCP 操作名只要含有变更动词就拒绝该调用，即使同一名称也含有读取动词。

守卫在前置策略之后运行，并绑定到预设作用域，因此委托的智能体通过父作用域继承该决定。守卫在执行时而非注册时运行，动态加载的工具无法绕过清单。拒绝会返回预设的结构化错误码（`APPLY_CAPABILITY_DENIED`、`OUTBOUND_CAPABILITY_DENIED` 或 `INTERVIEW_CAPABILITY_DENIED`）。

</details>

<a id="further-exploration"></a>

Apply 与 Outbound 允许保守识别的 Apollo 读取操作和五个已发布的 Perplexity 研究操作。Apollo 写入操作仍被拒绝，Interviewing 不允许这两个集成。

## 进一步探索

- [Employment](../../bundle/employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

被拒绝的调用返回预设的 `*CapabilityDenied` 身份与原因；被允许的调用保留原工具的结果。此结果不包含隐藏凭据或策略内部信息。

#### Token 影响

工具定义与结果通过标准工具管线进入请求与会话日志。此包不增加自己的请求文本。

#### KV 缓存影响

稳定的工具定义可复用请求前缀；结果会追加历史，预设变更可能降低复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 清单是代码拥有的产品策略，不是按配置变化的配置项。向预设添加工具需要同时修改清单与组合测试。
- MCP 操作名按读取与变更词元保守分类；名称不含可识别动词的提供方会被拒绝，而不是猜测。
- 连接授权仍是独立许可；这里的准入从不授权外部变更或有凭据的账户。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

兼容包 `employment-apply-protected` 委托给此清单，使旧配置继续工作。新增预设工具时，同时更新 `CAPABILITY_MANIFESTS` 与组合测试。

</details>
