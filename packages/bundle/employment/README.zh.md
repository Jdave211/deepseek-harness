---
description: "Show employment-specific identity in the existing desktop and conversation layout."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment

[English](README.md) | 中文

## 概述

Employment 在原桌面中提供 Apply、Outbound 与 Interviewing 会话。源码启动器在 base 与 Web 层之后加载此私有组合包。内置账号引导、供应商计费提示、推荐与托管供应商路由均被禁用。Apply 与 Outbound 共享一个在组合层挂载的版本化主记忆存储；每个预设保留自己的指令与能力清单。Host 动作存储负责预留、预算、派发租约与对账。Interviewing 挂载独立的准备服务以及主记忆的只读选择器。部署组合包通过 `listedByDefault: false` 隐藏在主插件目录之外，高级组合包管理仍可使用。

## 目录

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## 使用本包

Apply 与 Outbound 挂载直接读取 PDF、DOCX 和文本的工具，并立即提供 Office 渲染与转换工具。无需打开插件页，即可读取提供的路径和当前聊天附件；Apply 可在定制前通过 `resume_import` 暂存 PDF。Interviewing 保留独立的导入上下文权限，并为新建和空闲的已有会话使用 Meet 加入前界面。

从仓库根目录构建后运行 `pnpm run start:employment`。启动器将此源码组合包加入独立桌面配置并保留用户补丁。先决条件与状态路径参见[部署指南](../../../employment/README.zh.md)。此私有包不承诺注册表安装。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>Implementation internals — click to expand</summary>

[补丁](cordis.patch.yml)插入三个持久化智能体预设，配置现有会话分区、提供 Employment 标识并禁用供应商专属配置行。后续用户配置补丁可覆盖这些设置。Apply 与 Outbound 挂载共享主记忆工具及各自的 `employment-policy` 清单；Interviewing 只挂载面试准备工具与 interviewing 清单。组合层的 `employment-memory-store`、`employment-actions-store`、`employment-apply-journal`、`employment-outbound-store`、`employment-outbound-recovery`、`employment-notifications` 与 `employment-interview-store` 行为整个进程各打开一个域、持有恢复唤醒任务或投递用户通知。Employment 桌面部署在 Web 应用组合包之后加载此组合包，由基础 Web 组合包提供 Apply 与 Outbound 恢复唤醒使用的 `schedule` 服务。[启动辅助代码](../../../employment/deployment.mjs)在迁移到组合包配置前备份原生成的 home 配置层。
</details>

<a id="further-exploration"></a>
## 进一步探索

- [部署指南](../../../employment/README.zh.md) — 启动与状态路径。
- [工具选型](../../../employment/tools/STACK.md) — 连接状态与下一工程阶段。
- [标识](../../client/ui-employment/README.zh.md) — 现有界面槽位。

<a id="model-experience"></a>
## 模型体验

Indirectly，通过插入的智能体预设与工具包影响模型。预设共享基于已确认候选人事实及精确职位身份的求职角色指令。

#### KV Cache 影响

共享角色指令改变请求前缀；各工具包负责其参数定义与返回结果。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 模型提供商需在 Models 中独立配置。
- 主记忆覆盖候选人事实、雇主、精确职位与产物。动作存储负责预留、预算、租约、对账与持久的 Schedule 恢复唤醒任务；将每周与每次运行派发配额应用到更多未来动作类型仍待完成。
- 联系人、消息、动作回执与申请生命周期仍属于各自包。
- Interview 准备持久化作用域与导入；练习会话与评分结果仍保留在现有对话与录音库中。
- 已安装的连接插件需要每位用户自行授权。已连接账户不构成常驻动作权限。
- 已验证源码开发应用；发布打包、签名、更新源与分发仍需单独完成。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>Working context for maintainers — click to expand</summary>

无。

</details>
