---
description: "Apply capabilities"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-apply

[English](README.md) | 中文

<a id="summary"></a>
## 概述

在桌面应用的插件页打开申请能力，可保存隐藏密码、导入原始 PDF，并按精确网站来源授权有限操作。密码由受信任产品界面送入 Electron 主进程，使用操作系统 safeStorage 加密。模型收到引用而非密码值。源码部署会安装此私有组合包。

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

apply_browser 工具操作可见的原生浏览器。已保存授权允许创建账号、填写或提交申请，并可选择付费验证码处理，在时限或次数用尽后失效。密码仅能填入已保存来源的密码输入框，且不使用剪贴板。日志在点击或验证码调用前记录意图；重复操作 ID 会停止并要求核对。浏览器操作前会检查撤销状态，包括等待验证码服务之后。不确定结果保留为未知。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md)
- [MCP](../../../docs/subsystems/mcp.zh.md)

<a id="model-experience"></a>
## 模型体验

### 工具调用与结果

#### 模型看到的内容

`apply_browser` 接收 `operation` 对象，在 `result` 中返回规范 JSON。公开状态包含密钥引用、有限授权、来源 ID 及操作日志。已派发操作不代表招聘网站已确认接收。网页内容属于不受信任数据。

#### Token 影响

工具定义与调用结果通过标准工具管线写入请求及 Session 日志；原始密码和验证码服务密钥不进入结果。

#### KV 缓存影响

稳定的工具定义可复用前缀；新结果追加历史，配置更改可能影响缓存复用。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- 目前通过 2Captcha 支持 reCAPTCHA v2 与 Turnstile，需服务商余额和已保存密钥；返回令牌不代表验证码已通过。账号验证、多重认证或不支持的网站仍可能需要用户操作。浏览器 Cookie 按工作区保存，不按账号或雇主租户隔离。此机制保护正常工具接口，无法防御能访问同一操作系统账号的其他程序或开发工具。不同操作 ID 无法保证所有申请的语义去重。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护说明</summary>

无。

</details>
