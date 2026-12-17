---
description: "外联联系人与草稿"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-outbound

[English](README.md) | 中文

<a id="summary"></a>
## 概述

管理 Outbound 任务共享的持久状态：包含已观察职责的联系人、抑制记录、带修订号的草稿以及服务商会话关联。起草不会发送。`outbound_send` 会预留并认领 Employment 动作，复查抑制状态，交给已配置的服务商适配器，并把不明确的发送保留为未知以便核对；`./recovery` 持有一次性 Schedule 唤醒任务。回复先用带版本证据的确定性规则分类，可选带评分规则版本的模型裁判；回复与退订会取消排队跟进，退订跨活动抑制地址，`outbound_followup` 通过 DSH Schedule 排队且不写入服务商，有界只读收件轮询可接服务商替身。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [延伸阅读](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

在组合层挂载一次存储、在其旁边挂载 `./recovery` 服务，并在 Outbound preset 内挂载工具。包构建会输出工具插件以及组合层使用的 `./store` 与 `./recovery` 入口。联系人、抑制、消息与会话在重启后保留。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节</summary>

地址统一为小写，每个地址只有一条联系人记录。抑制地址会阻止起草并关闭其打开会话。草稿绑定联系人与可选角色/公司/会话，保存正文哈希，每次编辑递增修订号。`outbound_send` 按服务商账号串行化派发，在该账号轮次内复查当前消息与抑制状态，在动作账本后调用可选的 `outboundProvider` 适配器，并在接受后记录服务商身份。发送响应不明确时，工具会把消息保持为未知，并在挂载 Employment 通知服务时发送一条去重的 `outbound_send_unknown` 通知，链接到该消息记录。按本地消息与服务商身份核对会校验收件人与正文绑定，结算动作成功或失败，并记录回复。`recoverOutbound` 结算已终态消息，并在回执丢失时向适配器查询接受情况；已发送消息不可修改。`./recovery` 在启动时运行一次恢复，在存在待处理动作或消息差异时为 outbound 恢复键保留一个持久的一次性 Schedule 唤醒任务，在每次新的 Schedule 投递时运行恢复，并在没有剩余工作时删除唤醒任务。后续唤醒会把延迟逐次翻倍直到 `recoveryMaxDelayMs`，并在一个待处理阶段达到 `recoveryMaxDeliveries` 次投递后停止；后续调度需要基础 Web 组合挂载的 Schedule 服务，没有 Schedule 的无界面组合只保留启动恢复。`outbound_send` 的 `op: recover` 可按需运行同一恢复。`outbound_thread` 的 `op: reply` 或 `op: poll` 记录收到的文本，先运行确定性回复规则，存储包含 `ruleVersion` 及可选 `judge.id`/`version`/`rubricVersion` 的分类证据，取消该地址跨活动排队的跟进，并在明确退订时全局抑制该地址。可选的 `outboundReplyJudge` 服务必须提供 id、版本与正数评分规则版本；仅在规则无法分类时调用。`outbound_followup` 创建一个 DSH Schedule 任务和持久跟进记录且不写入外部，在派发前取消 Schedule 任务与持久记录，并在复查回复与抑制后才通过动作账本派发。`pollOutboundInbound` 通过可选的 `outboundInboundPoller` 适配器执行一次有界只读轮询，每页最多 50 条消息、每条正文最多 20,000 字符。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [Employment](../../../employment/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`outbound_contact` 保存、读取、列出并抑制联系人；`outbound_message` 起草并编辑消息；`outbound_thread` 关联并读取服务商会话、记录并分类回复并轮询一页有界收件；`outbound_send` 通过已配置的服务商适配器发送、核对或恢复；`outbound_followup` 排队、取消、列出或派发一条定时跟进，规划阶段不会写入外部服务商。回复不代表已投递或已建立人际关系。

#### Token 影响

工具定义与结果通过标准工具管线进入请求及 Session 日志；结果只包含已存储记录。

#### KV 缓存影响

稳定定义可复用请求前缀；结果追加到历史。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 发送、回复分类与跟进接口已实现，但默认未挂载生产服务商或收件轮询适配器，也未执行真实发送、回复轮询或 Schedule 投递；这些路径由服务商替身覆盖。可选裁判仅在配置正数评分规则版本后运行，确定性规则始终先分类。
- 联系人职责与关系是调用方提供的观察值，未独立验证。
- 抑制仅在本领域内生效，覆盖共享同一地址的联系人与活动；服务商侧拦截尚未同步。跟进调度需要 DSH Schedule 服务，收件轮询需要实现有界只读适配器。
- 地址只做小写与去空格；Gmail 点号与加号标签仍视为不同身份。服务商特定规范化尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
