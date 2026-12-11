---
description: "Apply 自动化的自主模式、直接提交权限与运行限制。"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-automation

[English](README.md) | 中文

<a id="summary"></a>
## 概述

设置 → 申请自动化保存 Apply 可以自主执行到哪一步：提交前审核或直接提交。直接提交的权限是独立开关并带有限制：创建账号、验证码花费、运行间隔、每次申请数量、每周上限与每周验证码尝试数。策略保存在部署配置中，本身不授予浏览器权限。模型与服务商密钥仍在“模型”中配置。此包不新增工具。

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

在 Employment 桌面应用中打开设置 → 申请自动化。选择自主模式，然后决定直接提交是否可以在预算内创建账号和处理验证码。页面会通过配置文档保存每次修改。

这些值只是策略，不是权限：Apply 仍需要已连接的模型、支持工具调用的模型，以及针对确切网站来源的持续浏览器授权。

<a id="understand-the-implementation"></a>
<details>
<summary>实现细节</summary>

Host 入口声明可变的 Schemastery 配置，设置服务因此会投影它。浏览器端注册 `settings.section` 页面，并通过 `configForms` 写入字段。定时运行器与 Apply 工具读取同一个命名空间；此包刻意不包含执行逻辑。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [Apply 能力](../employment-apply/README.zh.md)

<a id="model-experience"></a>
## 模型体验

无；此包不组装模型请求，也不注册工具。

#### KV 缓存影响

无。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 此包只保存策略。定时运行器、问题答案库、申请数据模型与工具执行约束会分别落地。
- 直接提交模式不会创建浏览器授权或模型凭据。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

配置字段必须保持可变。设置服务会排除普通配置，非可变字段会使页面消失。

</details>
