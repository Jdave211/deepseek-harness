---
description: "Career Harness 持久动作意图、预算与对账"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-actions

[English](README.md) | 中文

<a id="summary"></a>
## 概述

Host 为每个准备执行的申请提交、外联消息或账户创建保留一份持久动作记录。预留、预算计数、本地 outbox 与业务幂等键在一次原子条件变更中写入。计数预算可以显式设为不设上限。任务检查点与重启控制器会在任何重试前，将过期或未知动作与原生派发日志对账。派发租约携带 fencing token，过期 worker 无法结算更新的一次尝试；未知结果会保留预留，直到对账完成。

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

[Employment 组合](../../bundle/employment/README.zh.md)在组合层挂载一次 `@deepseek-ai/dsh-employment-actions`。任务控制器通过 `ctx.employmentActions.core` 预留与领取动作；本包尚未注册面向模型的工具。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

`employment_actions` 域保存意图、尝试、预算、outbox 记录与幂等键。

`reserve` 读取预算；除非上限为 `null`，否则检查 `reserved + confirmed < limit`，并用一次原子变更写入意图、增加预算预留、添加 outbox 记录并占用幂等键。重复键返回既有意图；两个并发预留不可能同时通过上限。后端失败时所有记录保持不变，因为域只在原子变更完成后更新内存并发送事件。

`claim` 以单调 fencing token 和租约截止时间开始一次尝试。过期租约可被重新领取并递增 token；旧 worker 的结算会被拒绝。`settle` 记录 `confirmed`、`failed` 或 `unknown`。已确认与失败会释放预留并删除 outbox 记录；未知结果保留两者。`reconcile` 依据提供方证据把未知动作转为已确认或失败。已确认结果必须提供提供方身份或回执。

`ActionRuntime` 会拒绝任务检查点处于阻塞状态的动作；否则领取动作、执行原生派发并结算报告的结果；派发抛错会结算为未知并查询日志。`saveCheckpoint` 持久化任务阶段、阻塞原因与解除条件。`recoverableActions` 列出未知动作与租约过期的派发。`ActionController` 会请求 Main 取消每个可恢复动作：Main 持久记录取消墓碑，并拒绝携带该动作 ID 的延迟派发；只有该确认才会释放预留。缺失记录不被视为“不会再有派发”的证据，已记录的派发会让动作保持存疑。`resolveWithJournal` 对单个动作执行同一判断。

存储层提供 `applyMutation`：SQLite 使用 `BEGIN IMMEDIATE`，JSON 单文档布局在一次文档重写失败时回滚，JSON 按记录布局拒绝该能力，而不是执行部分写入。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../bundle/employment/README.zh.md)
- [存储域](../../storage/storage-domain/README.zh.md)
- [Apply 流程](../employment-apply/README.zh.md)

<a id="model-experience"></a>
## 模型体验

间接通过预留与结算动作的任务控制器和派发消费者进入模型上下文；本包不注册面向模型的工具。

#### KV 缓存影响

无；本包不组装模型请求。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 动作域是单进程状态。Host 与 Electron Main 交换动作 ID，但本包不声称跨进程原子性。
- 已确认结果需要提供方证据，但把证据绑定到确切载荷字节属于 Phase 3 流程的职责。
- 预算上限由调用方提供，可为 `null` 表示申请数量不设上限；从设置推导每周窗口与每次运行上限仍由消费者负责。
- 重启控制器接受日志读取器；Employment 组合会挂载 Apply 日志，并在启动时及定时运行恢复。调度投递的恢复报告与首个完整 Apply 流程仍待实现。
- 已预留动作的取消与后续重新调度尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

保持每次状态转换都是一次条件变更。不要新增先写意图、再写预算预留或 outbox 记录的多步序列；那会重新引入本包要避免的部分状态失败。

</details>
