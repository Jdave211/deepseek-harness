---
description: "持久的 Career Harness 通知与用户关注点。"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-notifications

[English](README.md) | 中文

<a id="summary"></a>
## 概述

管理 Career Harness 事件的持久用户关注机制。每条通知携带类型化的事件种类、严重级别、指向所属 Session、任务或记录的结构化深链接、启用的投递渠道、由业务去重键派生的确定身份以及持久的确认时间。Apply 发送未知提交、阻塞草稿与验证码预算耗尽通知；Outbound 发送未知外发通知；Automation 发送定时运行投递结果；Interview 发送完成的录音与转录通知。文案由语言字典负责，并显示在应用内 toast 通知箱或可选的桌面通知中。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

[Employment 组合包](../../bundle/employment/README.zh.md) 在组合层挂载一次根行，配置为 `inApp: true` 与 `desktop: false`。由于此包声明 `dsh.client` 并导出 `./client`，同一个 Loader 行会通过应用内渠道提供浏览器 toast。修改该行配置可启用或禁用各渠道，或列出 `mutedKinds`：被静默的事件种类，或未启用任何渠道的组合，都不会写入记录或投递。

浏览器半侧通过 `shell.overlay` 显示最旧的未确认应用内通知。**打开** 会确认通知，并在通知带有 `sessionId` 时选中关联的 Session；**确认** 会持久清除通知；让 toast 自动淡出只在本地跳过该通知，直到下次加载浏览器。在打包桌面应用中，窗口未聚焦时的桌面投递经可信 preload/Main 桥接：Main 校验并按通知身份去重、跳过聚焦窗口、显示 Electron `Notification`，点击时聚焦窗口并转发深链接。没有该桥接时继续回退到浏览器 `Notification` API，且仅在已有权限时显示。

服务通过生成的 Remote 命名空间提供 `publish`、`list`、`acknowledge` 与 `watch`。`publish` 只接受客户端拥有的面试完成通知类型；Host 生产方直接使用 `emitNotification` 或服务发送路径，客户端尝试发布 Host 拥有的类型会被拒绝。Host 生产方使用导出的 `emitNotification` 辅助函数和类型化的 `NotificationInput`；未挂载此行时该辅助函数不执行操作，存储失败只记录日志，不会把已完成动作变成错误。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

`employment_notifications` 存储域按确定的通知身份保存一条记录，身份取自去重键的 SHA-256 前缀。发送已存在的键会返回已保存记录并带有 `duplicate: true`，且不会再次投递到任何渠道，确认后或 Host 重启后也是如此；已确认记录仍会保留，使重试无法复活同一业务事件。记录上的 `channels` 列表是首次创建该通知时启用的渠道。确认会保留第一次的时间戳，并且是幂等的。

Host 服务只打开一次数据域，注册 `notifications` Remote 命名空间，并发布按创建顺序排列的未确认通知 `watch` 流。每次持久发送与首次确认都会用新快照唤醒该流。客户端挂载生成的 Remote 贡献，把流镜像到存储，跟踪本地跳过与已显示的桌面通知，通过 `uiWorkspace.openSession` 打开关联 Session，并将本地化 toast 注册到 `shell.overlay`。

生产方去重键命名业务事件：Apply 草稿使用草稿身份与表单修订号；待对账提交使用提交与动作身份；验证码耗尽使用每周预算身份；Outbound 未知发送使用消息与动作身份；定时运行投递及完成、失败或阻塞结果分别使用 Schedule 任务、已投递消息与结果身份；面试完成使用录音身份以及录音或转录创建时间。定时结果优先检查该运行 Session 的阻塞检查点，否则通过异步 Session 事件 API 读取最后一个回合结束原因。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../bundle/employment/README.zh.md)
- [Apply](../employment-apply/README.zh.md)
- [Outbound](../employment-outbound/README.zh.md)
- [Automation](../employment-automation/README.zh.md)
- [Interview](../employment-interview/README.zh.md)

<a id="model-experience"></a>
## 模型体验

无，因为持久化的用户通知与浏览器 toast 不注册模型上下文、工具或 Session 事件。

#### KV 缓存影响

无。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 应用内界面在覆盖层 toast 中一次显示一条未确认通知；没有单独完整的通知历史页面。
- 深链接在带有 `sessionId` 时打开所属 Session。任务与记录身份保存在载荷中，但尚未实现跳转到 Schedule 任务、草稿或录音页面的专用导航。
- 桌面投递依赖操作系统或浏览器通知权限，且只在浏览器界面打开时显示。
- 存储属于单进程 Host 状态；不支持来自不同进程的并发写入。
- 通知生产方仅覆盖列出的 Career Harness 事件；端到端验证尚未使用真实服务商、招聘网站、邮箱或定时运行执行它们。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

生成的 `lib/typert.*` Host 与 Remote 客户端产物由仓库 Typert 生成器输出；修改 Remote 方法或传输类型后需要重新运行该生成器。

</details>
