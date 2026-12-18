---
description: "Career Harness Apply 与 Outbound 的版本化共享记忆"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-memory

[English](README.md) | 中文

<a id="summary"></a>
## 概述

Apply 与 Outbound 共享一个持久存储，包含候选人事实、雇主、精确职位、职位描述修订与产物。事实是不可变版本：更正会追加版本并将较早版本标记为被取代，因此草稿或提交保留其使用的值。面向模型的工具负责组装有界上下文、搜索与提议事实、保存精确职位；Interview 只通过只读选择器读取相同记录。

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

[Employment 组合](../../bundle/employment/README.zh.md)在组合层挂载一次 `@deepseek-ai/dsh-employment-memory/store`，并在 Apply 与 Outbound 预设内挂载工具插件。Interview 存储使用本包导出的只读选择器类型构建读取视图；Interview 的任何行都不挂载工具插件。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

`employment_memory` 域拥有候选人身份、事实、公司、职位、较早职位修订与产物。事实记录携带逻辑身份、单调版本、类别、陈述、信任状态、来源质量、证据、可选的雇主或职位作用域、保密标签、观察时间与取代链接。答案库作为 `answer_bank` 断言以 `unverified` 质量进入；它不会被静默提升为已确认经历。

`memory_context` 为单个任务与精确职位选择一小组当前事实，按配置预算截断职位描述，报告被省略的合格事实数量，并对准入内容与修订计算哈希。其结果就是进入请求的日志；回放读取该结果而不是今天的记录。`memory_fact` 负责搜索、读取、提议或记录已确认输入。提议始终是 `unconfirmed` 与 `model_derived`，且提议不能替换已确认事实。`record_answer` 会核验已记录 `ask_user_question` 回答的 callId 与逐字引文，或在省略 callId 时核验已记录用户消息中的逐字引文，再保存用户确认事实；传入既有提议 id 可确认或更正该事实。`record_document` 保存引用自用户提供简历或产物的原文事实。`MemoryCore.confirmFact` 仍是内部可信确认路径，不是模型工具。新断言会成为独立的逻辑事实；更正需要传入既有事实 id，因此同一键上的两个独立陈述会作为冲突同时可见。`MemoryCore.confirmFact` 是可信确认路径，不是模型工具。`memory_role` 只匹配精确需求编号或规范 URL，描述变化会追加职位修订而不是重写较早版本。`MemoryCore.artifactStaleness` 将产物的绑定事实版本与当前事实比较。

Interview 选择器只返回准备作用域内当前且为标准保密级别的事实。它没有写入方法，排除私有事实，也无法访问 Interview 自有记录，因为那些记录位于不同域。主上下文组装从不调用该选择器。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../bundle/employment/README.zh.md)
- [Interview 准备](../employment-interview/README.zh.md#understand-the-implementation)
- [存储域](../../storage/storage-domain/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`memory_context` 返回 `{ manifest }`，包含所选事实版本、精确职位与描述哈希、公司修订、省略数量与内容哈希。`memory_fact` 返回当前事实、单个版本及其历史，或新的未确认提议。`memory_role` 返回保存的职位或较早修订。结果不包含凭据，私有值不会被标记为可共享。

#### Token 影响

每次调用将其 JSON 结果加入请求与会话日志。`maxContextFacts`、`maxJdChars` 与 `maxSearchResults` 限制返回负载；清单报告因事实上限而省略的数量。

#### KV 缓存影响

预设内工具定义稳定。结果追加历史；更正会改变后续清单内容，从而改变由其构建的请求前缀。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 同一逻辑事实的更正会在单个 Host 进程内串行化，因此并发写入方不会分配相同版本。新版本写入与被取代标记之间发生崩溃仍可能留下两个看似当前的版本，读取方以最高版本为准。不支持第二个进程写入同一域；混合记录原子变更留待动作事务工作。
- 检索基于键与陈述的词法匹配。在检索评估证明有必要之前不引入嵌入索引。
- 与既有键同名的新断言是新的逻辑事实，而不是隐式更正；证据审阅必须选择确认哪一条陈述。
- 模型派生提议不会进入默认上下文或 Interview 选择。调用方明确请求时 `memory_fact search` 仍可返回它们，`includeDerived` 会将它们作为假设纳入。
- 联系人、消息、动作历史与申请记录仍属于各自包；本存储以身份引用它们，不重复存储。
- `MemoryCore.confirmFact` 仍是模型工具目录之外的服务方法；模型工具仅可通过带已记录用户引文的 `record_answer` 或带文档引文的 `record_document` 确认事实。
- `artifactStaleness` 是服务查询；目前没有 Apply 或简历消费者拒绝过期产物。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

保持 Interview 选择器只读。未来若要提升练习故事，需要自己的可信确认流程创建带证据的新候选人断言；不得复用本包的工具目录。

</details>
