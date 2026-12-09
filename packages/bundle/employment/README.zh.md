---
description: "Show employment-specific identity in the existing desktop and conversation layout."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment

[English](README.md) | 中文

## 概述

Employment 在原桌面中提供 Apply、Outbound 与 Interviewing 会话。源码启动器在 base 与 Web 层之后加载此私有组合包。内置账号引导、供应商计费提示、推荐与托管供应商路由均被禁用。领域流程引擎仍是独立工作。

## 目录

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## 使用本包

从仓库根目录构建后运行 `pnpm run start:employment`。启动器将此源码组合包加入独立桌面配置并保留用户补丁。先决条件与状态路径参见[部署指南](../../../employment/README.zh.md)。此私有包不承诺注册表安装。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>Implementation internals — click to expand</summary>

[补丁](cordis.patch.yml)插入三个持久化智能体预设，配置现有会话分区、提供 Employment 标识并禁用供应商专属配置行。后续用户配置补丁可覆盖这些设置。[启动辅助代码](../../../employment/deployment.mjs)在迁移到组合包配置前备份原生成的 home 配置层。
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
- 完整领域任务与事实引擎仍需单独完成。已安装的连接插件需要每位用户自行授权。
- 已验证源码开发应用；发布打包、签名、更新源与分发仍需单独完成。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>Working context for maintainers — click to expand</summary>

无。

</details>
