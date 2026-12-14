---
description: "外联联系人与草稿"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-outbound

[English](README.md) | 中文

<a id="summary"></a>
## 概述

管理 Outbound 任务共享的持久状态：包含已观察职责的联系人、抑制记录、带修订号的消息草稿以及服务商会话关联。起草不会发送；在加入服务商适配器与发送授权之前，外部投递始终是独立动作。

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

在组合层挂载一次存储，并在 Outbound preset 内挂载工具。联系人、抑制、消息与会话在重启后保留。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节</summary>

地址统一为小写，每个地址只有一条联系人记录。抑制地址会阻止起草并关闭其打开会话。草稿绑定联系人与可选角色/公司/会话，保存正文哈希，每次编辑递增修订号。发送尚未实现；后续适配器记录已发送服务商消息后，该消息不可修改。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [Employment](../../../employment/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`outbound_contact` 保存、读取、列出并抑制联系人；`outbound_message` 起草并编辑消息；`outbound_thread` 关联并读取服务商会话。回复不代表已投递或已建立人际关系。

#### Token 影响

工具定义与结果通过标准工具管线进入请求及 Session 日志；结果只包含已存储记录。

#### KV 缓存影响

稳定定义可复用请求前缀；结果追加到历史。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 尚无服务商发送、投递回执、回复分类或后续跟进调度。此包只管理本地外联状态。
- 联系人职责与关系是调用方提供的观察值，未独立验证。
- 抑制仅限本领域；服务商侧拦截与跨活动抑制尚未同步。当前只在起草时检查，尚未在服务商派发前立即复查。
- 地址只做小写与去空格；Gmail 点号与加号标签仍视为不同身份。服务商特定规范化尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
