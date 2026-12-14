---
description: "外联联系人与草稿"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-outbound

[English](README.md) | 中文

<a id="summary"></a>
## 概述

管理 Outbound 任务共享的持久状态：包含已观察职责的联系人、抑制记录、带修订号的消息草稿以及服务商会话关联。起草不会发送。`outbound_send` 会预留并认领 Employment 动作，在派发前立即复查抑制状态，再交给已配置的服务商适配器。服务商消息/会话身份与接受证据会被记录；不明确的响应保持未知，并按服务商身份核对。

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

在组合层挂载一次存储，并在 Outbound preset 内挂载工具。包构建会输出工具插件和组合层使用的 `./store` 入口。联系人、抑制、消息与会话在重启后保留。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节</summary>

地址统一为小写，每个地址只有一条联系人记录。抑制地址会阻止起草并关闭其打开会话。草稿绑定联系人与可选角色/公司/会话，保存正文哈希，每次编辑递增修订号。`outbound_send` 在动作账本后调用可选的 `outboundProvider` 适配器，接受后记录服务商身份。按本地消息与服务商身份核对会校验收件人与正文绑定，结算动作成功或失败，并记录回复。`recoverOutbound` 在启动时与配置的间隔运行，用于结算已终态消息并在回执丢失时向适配器查询接受情况；已发送消息不可修改。

</details>

<a id="further-exploration"></a>
## 延伸阅读

- [Employment](../../../employment/README.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`outbound_contact` 保存、读取、列出并抑制联系人；`outbound_message` 起草并编辑消息；`outbound_thread` 关联并读取服务商会话；`outbound_send` 通过已配置的服务商适配器发送或核对。回复不代表已投递或已建立人际关系。

#### Token 影响

工具定义与结果通过标准工具管线进入请求及 Session 日志；结果只包含已存储记录。

#### KV 缓存影响

稳定定义可复用请求前缀；结果追加到历史。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 发送接口已实现，但默认未挂载生产服务商适配器，也未执行真实发送。回复分类与后续跟进调度仍待实现。
- 联系人职责与关系是调用方提供的观察值，未独立验证。
- 抑制仅限本领域；服务商侧拦截与跨活动抑制尚未同步。当前只在起草时检查，尚未在服务商派发前立即复查。
- 地址只做小写与去空格；Gmail 点号与加号标签仍视为不同身份。服务商特定规范化尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
