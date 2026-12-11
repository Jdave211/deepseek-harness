---
description: "在现有桌面与对话布局中显示求职应用标识。"
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-employment

[English](README.md) | 中文

## 概述

Employment 在现有侧栏与对话首页显示配置的名称；monogram 为空时隐藏文字标记。它在**会话**标题上方贡献申请流程概览。部署可以修改身份配置，无需替换界面。插件不会新增模型调用。

## 目录

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## 使用本包

Employment 组合包挂载此插件并禁用上游装饰。已验证的配置为：

```yaml
- id: ui-employment
  name: '@deepseek-ai/dsh-client-ui-employment'
  config:
    productName: the harness for your next role
    monogram: ''
```

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `productName` | `Employment` | 侧栏应用名称、客户端字典中的 `{productName}` 与 `{productShortName}` 词条，以及启动器导出 `DSH_PRODUCT_NAME` 时的桌面外壳名称。 |
| `monogram` | `E` | 侧栏与对话首页的文字标记；为空时隐藏该标记。 |

**会话**标题上方的流程卡片以紧凑的桑基图显示本地申请流向；打开后显示占满宽度的交互图表。阶段条按申请数量缩放，流带沿用来源阶段的颜色，每条阶段条都显示名称与数量。悬停流带会高亮该流带并强调其来源与目标阶段名称；点击或双击流带可选择它到达的阶段。点击或双击阶段条可选择该阶段并列出对应公司（含公司标志）与职位；在横向选择栏上滚轮可滚动；拖动画布可平移，使用右下角的缩放控件；时间线下拉框可按日历月份筛选。图表直接由本包的阶段数据绘制，不内嵌第三方图表构建器。种子数据包含一个季度内的 32 份申请，覆盖回复、面试、任务、终面、录用与一次接受；在有持久跟踪器之前，这些数据仅保存在本地。

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节 — 点击展开</summary>

同步配置为现有品牌槽位提供实时值。插件还通过 `ctx.locale.provideTerms` 提供 `productName` 与 `productShortName`，让每个功能字典都能命名该部署而无需硬编码；内置语言默认值保证未加载此插件的组合仍显示上游文案。槽位与词条注册管理各自的生命周期，插件卸载会同时移除两者。桌面启动器通过 `DSH_PRODUCT_NAME` 同步 Electron 自有菜单的名称，Employment 连接器则将其用作 MCP OAuth 客户端名称。参见[浏览器注册](src/client/index.ts)与[组合测试](tests/branding.client.spec.tsx)。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment 部署](../../bundle/employment/README.zh.md) — 桌面组合。
- [侧栏](../ui-sidebar/README.zh.md) — 应用标识位置。
- [对话](../ui-conversation/README.zh.md) — 首页展示。

<a id="model-experience"></a>
## 模型体验

None，此包仅提供浏览器展示，不添加模型指令或工具。

#### KV Cache 影响

无；此包不组装模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 标记是文字，不是原生应用图标。
- 流程图为本地种子数据，不是持久候选人跟踪器；尚无编辑或导入能力。
- 提供商连接与求职流程由独立组件负责。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文 — 点击展开</summary>

无。

</details>
