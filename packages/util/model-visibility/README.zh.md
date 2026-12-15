---
description: "由 Models 设置页与模型选择器共用、保存在 localStorage 中的浏览器端模型选择器可见性。"
kind: "package-reference"
---

# @deepseek-ai/dsh-util-model-visibility

[English](README.md) | 中文

## 概述

`dsh-util-model-visibility` 决定 Web 客户端模型选择器提供哪些目录模型。Models 设置页把每个提供商启用的模型 ID 写入 `localStorage`；输入区模型入口与 `/model` 弹窗读取同一记录，隐藏用户关闭的模型。该设置只影响展示：不会改动提供商的模型目录、请求路由，也不会改动会话已保存的模型选择。

本包是浏览器端安全库：不含 Cordis 插件、服务或会话事件。多个分别打包的副本通过 `localStorage` 和一个同标签页窗口事件收敛到同一值。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

每个插件创建一个数据源，并随插件生命周期释放：

```ts
import type { Context } from '@deepseek-ai/cordis'
import { createModelVisibilitySource, modelEnabled } from '@deepseek-ai/dsh-util-model-visibility'

function register(ctx: Context, provider: { id: string }, models: readonly { id: string }[]): void {
  const visibility = createModelVisibilitySource()
  ctx.effect(() => () => { visibility.dispose() }, 'feature: model visibility')

  const shown = models.filter(model => modelEnabled(visibility.getSnapshot(), provider.id, model.id))
}
```

Models 设置页通过 `setModelEnabled(provider, model, enabled, allModelIds)` 写入。`allModelIds` 是提供商当前目录的显示顺序；因为缺省或空列表表示“全部启用”，关闭第一个模型时必须从完整列表出发。关闭最后一个启用的模型不会生效，因为存储格式无法表达空选择器。

通过 `source.subscribe` 订阅并读取 `source.getSnapshot()`；记录不变时快照对象保持不变。快照是只读记录，把提供商路由 ID 映射到按目录顺序排列的启用模型 ID。

`enabledModelIds(visibility, provider, allModelIds)` 为渲染单个提供商分组的设置页解析同一规则。`modelEnabled(visibility, provider, model)` 回答选择器每一行的问题。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

`MODEL_VISIBILITY_STORAGE_KEY` 下的一条 JSON 记录保存 `{ "<provider>": ["<model id>", ...] }`。损坏或非对象记录按全部启用读取，并由下一次写入替换。列表为空或缺失的提供商，以及目录已不再提供的 ID，都不会隐藏模型。

每个数据源缓存解析后的快照。本地写入更新该快照、持久化记录、通知本地订阅者，并派发 `MODEL_VISIBILITY_EVENT`，让其他打包副本重新读取存储。存储拒绝写入时，值只留在写入实例中且不派发事件，因为唤醒读不到该记录的其他副本会让它们回退。其他标签页的 `storage` 事件会刷新缓存并通知订阅者。

</details>

-----

<a id="further-exploration"></a>
## 进一步探索

- [工具包地图](../README.zh.md) — 相邻的浏览器端安全辅助包。
- [ui-settings-models](../../client/ui-settings-models/README.zh.md) — 写入该记录的 Models 页面。
- [ui-model-selection](../../client/ui-model-selection/README.zh.md) — 通过它过滤的模型选择器。

-----

<a id="model-experience"></a>
## 模型体验

无。本包保存只由模型选择器读取的浏览器设置；不注册任何面向模型的内容，也不改变请求内容。

#### KV Cache 影响

无；该设置决定选择器列出哪些模型，而不是任何请求发送的内容。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **一个浏览器配置一份记录** — 可见性不是会话或 Host 设置，因此其他浏览器不会同步；同一来源下的两个部署共享该记录。
- **目录变化会静默裁剪** — 提供商已不再提供的启用 ID 会在解析时被丢弃；后来出现的 ID 如果在提供商的显式选择中不存在，会以关闭状态开始。
- **最后一个启用的模型无法隐藏** — 空选择表示“全部启用”，因此设置页不会保存空选择器。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
