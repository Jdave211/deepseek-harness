---
description: "在本地录制、回放并删除面试音频。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-interview

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在 Employment 桌面版输入框旁录制面试，然后在“插件 → 面试录音”中回放或删除。音频由 Electron Main 写入应用数据目录；录音字节不会进入聊天消息、剪贴板或模型请求。此包不提供转写。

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

[Employment 组合包](../../bundle/employment/README.zh.md)会安装此私有包。使用 `pnpm run dev:employment` 启动部署，然后使用输入框旁的录音控件。操作系统询问时授予麦克风权限。

| 控件 | 作用 |
| --- | --- |
| 录制面试 | 开始采集，并按每秒一个分片流式写入 Main。 |
| 停止并保存 | 完成文件，记录时长与哈希，并在插件页列出。 |
| 播放 | 将已保存的容器读回浏览器播放。 |
| 删除 | 移除录音目录。 |

<a id="understand-the-implementation"></a>
<details>
<summary>实现细节 — 点击展开</summary>

渲染进程通过 `getUserMedia` 获取麦克风，录制 WebM/Opus；不支持 WebM 时改用 MP4，并通过桌面桥接逐片追加。Main 同时只保留一个进行中的录音，写入 `employment/interviews` 下的新目录，对字节计算哈希，并将元数据保存在音频旁。因崩溃或退出而中断的录音没有元数据，会在下次启动时清除。单个消息与整段录音都有大小上限；录音进行中拒绝删除与回放该录音。参见[存储实现](../../../apps/desktop/src/employment-interview.ts)与[对应测试](../../../apps/desktop/tests/employment-interview.spec.ts)。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md) — 部署与启动。
- [工具栈](../../../employment/tools/STACK.md) — 录音、转写与实时能力的选型。

<a id="model-experience"></a>
## 模型体验

无，因为此包没有读取录音的工具，智能体不会收到音频、转写文本或文件路径。

#### KV 缓存影响

无；此包不组装模型请求。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 仅音频；摄像头采集仍作为后续显式选项。
- 没有转写、时间戳或复盘。本地 SenseVoice 准备与复盘流程仍为独立工作。
- 录音不加密存储。文件位于应用数据目录，受操作系统账户保护，而非口令保护。
- 该控件在此部署的所有会话中都可用，而不仅限于 Interviewing 分区。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文 — 点击展开</summary>

无。

</details>
