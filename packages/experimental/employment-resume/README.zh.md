---
description: "Resume PDF tools"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-resume

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在插件页的申请能力中导入包含文本的原始 PDF。简历工具会将职位描述与来源段落比较、选择及重排已有文字，生成独立的单栏 PDF，并渲染每一页。工具不会编造或改写候选人陈述，导入的原始字节保持不变。定制要求确切的职位、角色、JD 抓取哈希与候选人事实版本；这些绑定会写入产物清单，未绑定的产物不可上传。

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

固定子进程使用 PDF.js 提取文本及渲染，使用 pdf-lib 与嵌入的 Noto Sans 字体按实际宽度换行，并使用 SHA-256 绑定来源及输出。只有通过原文、字形、页数、提取文本及渲染检查，并携带职位/角色/JD/事实清单的产物才可上传；上传时若清单中的角色、JD 哈希或事实版本与请求不一致，会被拒绝。fontSize、maxPages 与 timeoutMs 可限制处理。简历预览要求支持图像的模型。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`resume_inspect` 返回段落 ID 与字面关键词覆盖；`resume_tailor` 和 `resume_verify` 返回不可变产物 ID、哈希、审计以及确切的职位/角色/JD/事实绑定。`resume_preview` 添加有日志记录的图像附件。来源及职位文字均为不受信任数据。

#### Token 影响

工具定义与调用结果通过标准工具管线写入请求及 Session 日志；原始密码和验证码服务密钥不进入结果。

#### KV 缓存影响

稳定的工具定义可复用前缀；新结果追加历史，配置更改可能影响缓存复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 来源引用证明与导入文件一致，不代表事实已独立验证。扫描文件需另行 OCR；不支持的字形或过多内容会明确失败。输出使用新布局，不保留原始设计。提交前需检查渲染页与招聘网站解析字段。之后的事实修正或 JD 变化会拒绝已绑定的上传；应重新定制而不是改写清单。招聘网站解析字段的哈希只证明页面接收到的文件元数据，不代表雇主已接受申请。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
