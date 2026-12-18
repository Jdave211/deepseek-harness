---
description: "Resume PDF tools"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-resume

[English](README.md) | 中文

<a id="summary"></a>
## 概述

使用 `pdf_read` 读取提供的 PDF，使用 `document_read` 读取 Word 或文本文档；输入可以是文件系统路径，也可以是当前聊天中的 `attachment:<attachmentId>`。读取不需要手动导入。`resume_import` 为现有的检查、定制、验证和预览工具暂存 PDF，保留原始字节。定制只选择与重排来源段落，不编造或改写候选人陈述。它要求确切的角色、JD 抓取哈希与候选人事实版本；这些绑定会写入产物清单，未绑定的产物不可上传。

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

`document_edit` 通过文件系统写入权限保存新的 PDF 或 DOCX。先读取来源并传入其 SHA-256。`preserve` 模式按精确文字替换，保留 PDF 几何布局，或 Word 的样式、表格、页眉、页脚和图片；Word 替换文字继承首个匹配文本段的格式。`clean` 模式接收完整修订后的标题、小标题、段落和列表，生成新的单栏 PDF 或可编辑 Word。现有文件不会被覆盖。发送或上传前，应使用 `document_render` 检查结果。

本地生产力工具可读取和编辑 XLSX/UTF-8 CSV、创建可编辑的 PPTX 演示文稿、保存静态 HTML/Markdown 报告，并识别扫描 PDF 和图片中的英文。Office 操作使用 `primaryRuntime` 中的 openpyxl 和 python-pptx；桌面部署提供该运行时。未配置时会明确报告缺少 Office 运行时。OCR 使用随包提供的 Tesseract 英文数据，无需下载模型。原始文件保持不变，所有输出均需检查。

源码部署说明见 [Employment](../../../employment/README.zh.md)。请在现有插件页进行配置。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

固定子进程使用 PDF.js 提取文本及渲染，使用 pdf-lib 与嵌入的 Noto Sans 字体按实际宽度换行，并使用 SHA-256 绑定来源及输出。只有通过原文、字形、页数、提取文本及渲染检查，并携带职位/角色/JD/事实清单的产物才可上传；上传时若清单中的角色、JD 哈希或事实版本与请求不一致，会被拒绝。fontSize、maxPages 与 timeoutMs 可限制处理。简历预览要求支持图像的模型。

编辑工作进程使用 MuPDF.js 真正移除 PDF 原文并验证渲染，使用 pdf-lib 按实际宽度写入替换文字，通过 XML 感知的 Word 包编辑跨格式文本段进行替换。它检查周边 PDF 字符的位置不变，且替换字形数量相符。只有处理成功后才通过“仅不存在时创建”的原子写入发布输出。失败的编辑不会改动来源或现有目标。[第三方声明](THIRD_PARTY_NOTICES.md) 说明编辑引擎的 AGPL 许可证及其他依赖。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`resume_inspect` 返回段落 ID 与字面关键词覆盖；`resume_tailor` 和 `resume_verify` 返回不可变产物 ID、哈希、审计以及确切的职位/角色/JD/事实绑定。`resume_preview` 添加有日志记录的图像附件。来源及职位文字均为不受信任数据。 文档编辑返回保存路径、输出和来源的精确哈希、替换数量、适用时的 PDF 页数、警告及必须检查的标记。它不认证候选人陈述，也不将文件标为可上传。匹配缺失或歧义、来源哈希过期、几何布局不支持、文字溢出或写入被拒绝时，会返回可操作的错误，不发布文档。 表格读取返回有限范围的单元格、公式表达式及源文件哈希。编辑支持单元格值、显式公式、样式、追加行、完整记录排序/去重、筛选以及柱状图/折线图/饼图。输出保留受支持的工作簿功能；检测到功能丢失警告时拒绝发布。CSV 仅导出一个指定工作表，对类似公式的文本进行转义，不包含样式或图表。依赖计算值前应使用 `document_recalculate`。演示文稿读取包含幻灯片文本和备注。OCR 返回页面文本、置信度和续读偏移，均作为不可信证据。HTML 报告转义源文本且不加载外部资源。

#### Token 影响

工具定义与调用结果通过标准工具管线写入请求及 Session 日志；原始密码和验证码服务密钥不进入结果。

#### KV 缓存影响

稳定的工具定义可复用前缀；新结果追加历史，配置更改可能影响缓存复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 来源引用证明与导入文件一致，不代表事实已独立验证。扫描文件需另行 OCR；不支持的字形或过多内容会明确失败。输出使用新布局，不保留原始设计。提交前需检查渲染页与招聘网站解析字段。之后的事实修正或 JD 变化会拒绝已绑定的上传；应重新定制而不是改写清单。招聘网站解析字段的哈希只证明页面接收到的文件元数据，不代表雇主已接受申请。
- PDF 保留模式支持未旋转、未裁切页面上样式一致的水平单行文字。替换保持原字号，且必须适合原区域。标准字体保留字体族与样式；自定义嵌入字体使用明确报告的标准字体替代。原文会被移除，而非被不透明矩形覆盖。扫描件、复杂改写及不支持的字符需使用新布局或其他编辑器。
- 较长替换或字体替代可能改变 Word 分页。编辑工作进程不计算 DOCX 分页；请使用 Office 渲染检查分页。PDF 生成受 `maxOutputPages` 限制。新布局使用 Letter 纸张，不复刻来源设计。修改不会保留数字签名；带签名的 Word 包会被拒绝。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
