---
description: "Career Harness 持久动作意图、预算与对账"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-actions

[English](README.md) | 中文

<a id="summary"></a>
## 概述

Host 为每个申请提交、外联消息、验证码尝试或账户创建保留一份持久记录。预留、预算、outbox 与幂等键一起原子提交。预算可限制已确认加预留动作或已尝试动作，也可不设上限；费用预算以微美元记录上限、单次价格及价格来源/版本，在服务商支出前预留估算费用，并按结果结算或释放。检查点与重启恢复会把未知或过期动作与原生派发日志对账。Schedule 唤醒任务跟踪恢复；派发租约携带 fencing token，未知结果保留预留直到对账完成。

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

`employment_actions` 域保存意图、尝试、预算、outbox 记录、幂等键、任务检查点与唤醒任务归属。

`reserve` 读取动作指定的每个预算，在限制不为 `null` 时检查已确认加预留上限和已尝试上限，并用一次原子变更写入意图、增加每个预算的 attempted 与 reserved 计数、添加 outbox 记录并占用幂等键。重复键返回既有意图；两个并发预留不可能同时通过任一预算。attempted 计数包含失败与未知尝试；结算会释放预留，且只有已确认结果才增加 confirmed。后端失败时所有记录保持不变，因为域只在原子变更完成后更新内存并发送事件。`ensureBudget` 创建预算或更新其限制，不重置计数。

`claim` 以单调 fencing token 和租约截止时间开始一次尝试。过期租约可被重新领取并递增 token；旧 worker 的结算会被拒绝。`settle` 记录 `confirmed`、`failed` 或 `unknown`。已确认与失败会释放预留并删除 outbox 记录；未知结果保留两者。`reconcile` 依据提供方证据把未知动作转为已确认或失败。已确认结果必须提供提供方身份或回执。`serializeAccount` 让同一账号的派发工作等待更早的同账号工作结算后执行。

`ActionRuntime` 会拒绝任务检查点处于阻塞状态的动作；否则领取动作、执行原生派发并结算报告的结果；派发抛错会结算为未知并查询日志。`saveCheckpoint` 持久化任务阶段、阻塞原因与解除条件，`blockedCheckpoints` 列出禁止后续派发的检查点。`recoverableActions` 列出未知动作与租约过期的派发。`ActionController` 会请求 Main 取消每个可恢复动作：Main 持久记录取消墓碑，并拒绝携带该动作 ID 的延迟派发；只有该确认才会释放预留。缺失记录不被视为“不会再有派发”的证据，已记录的派发会让动作保持存疑。`resolveWithJournal` 对单个动作执行同一判断。`reconcile` 也接受回执证据，把此前已释放的 `failed` 动作改为 `confirmed`，并增加预算的已确认计数。`RecoveryWakeup` 为每个恢复键持有一个持久的一次性 Schedule 任务，在该任务记录新投递时运行恢复，每次投递只处理一次，并在没有可恢复工作时删除任务。只要工作仍待处理，每次投递都会递增本阶段计数，下一次唤醒延迟逐次翻倍直到 `maxDelaySeconds`，达到 `maxDeliveries` 次投递后停止创建新任务，直到待处理工作清空后开始新阶段。Host 重启时会先处理已记录但未处理的投递，再同步待处理工作。

存储层提供 `applyMutation`：SQLite 使用 `BEGIN IMMEDIATE`，JSON 单文档布局在一次文档重写失败时回滚，JSON 按记录布局拒绝该能力，而不是执行部分写入。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../bundle/employment/README.zh.md)
- [存储域](../../storage/storage-domain/README.zh.md)
- [Apply 流程](../employment-apply/README.zh.md)

<a id="model-experience"></a>
## 模型体验

间接通过预留与结算动作的任务控制器、派发消费者以及提示对账的持久 Schedule 唤醒提示进入模型上下文；本包不注册面向模型的工具。

#### KV 缓存影响

无；本包不组装模型请求。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 动作域是单进程状态。Host 与 Electron Main 交换动作 ID，但本包不声称跨进程原子性。
- 已确认结果需要提供方证据，但把证据绑定到确切载荷字节属于 Phase 3 流程的职责。
- 预算上限由调用方提供，可为 `null` 表示申请数量不设上限；从设置推导每周窗口与每次运行上限仍由消费者负责。
- 重启控制器接受日志读取器；Employment 组合会挂载 Apply 日志，并使用持久的 Schedule 唤醒任务进行恢复。唤醒投递会提示对账，但不证明外部工作已经完成。后续唤醒需要已挂载 Schedule 服务；没有该服务的无界面组合仍会执行一次启动恢复，但后续唤醒不会生效。
- `serializeAccount` 只在单个 Host 进程内排序派发，不提供跨进程锁定。
- 已预留动作的取消与后续重新调度尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

保持每次状态转换都是一次条件变更。不要新增先写意图、再写预算预留或 outbox 记录的多步序列；那会重新引入本包要避免的部分状态失败。

</details>
