---
description: "ctx.web 的 Brave Search API 提供方：直接、通过凭据引用解析密钥的网页搜索适配器，支持本地化描述与显式的不完整覆盖报告。"
kind: "package-reference"
---

# @deepseek-ai/dsh-web-search-brave

[English](README.md) | 中文

## 概述

`dsh-web-search-brave` 使用 Brave Search API 在 [`ctx.web`](../web/README.zh.md) 上注册 `brave-search` 搜索提供方。每次搜索只发起一次直接 HTTPS GET，不计入辅助模型请求，费用由 Brave 订阅令牌承担。令牌在每次操作时通过凭据引用解析（默认 `BRAVE_SEARCH_API_KEY`），因此轮换密钥无需重启，也不会把密钥字面量写入 profile YAML。该提供方会以 **Brave Search** 出现在[网页搜索与获取设置页](../../client/ui-settings-web-search/README.zh.md)中；当所选提供方无法完成鉴权时，`web_search` 会从该请求中撤下自身。

## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [模型体验](#model-experience)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用此包

[基础组合](../../bundle/base/cordis.patch.yml)会在 DeepSeek 搜索提供方旁挂载该行。在 **插件 > 网页搜索与获取 > 网页搜索提供方** 中选择 **Brave Search** 可将 `web.searchProvider` 固定为 `brave-search`；保留 **自动** 则沿用 DeepSeek 的模型路由偏好。Employment 组合也已启用该设置页并使用同一行。

请在凭据存储或启动环境中把订阅令牌设为 `BRAVE_SEARCH_API_KEY`（或让 `apiKeyEnv` 指向另一个引用）。不要将令牌字面量写入 profile。凭据缺失或格式错误会在发起任何网络请求前以结构化 `WebError` 报告。

```yaml
- name: '@deepseek-ai/dsh-web-search-brave'
  config:
    apiKeyEnv: BRAVE_SEARCH_API_KEY
    count: 10
    safesearch: moderate
```

| 字段 | 默认值 | 含义 |
|---|---|---|
| `apiKeyEnv` | `BRAVE_SEARCH_API_KEY` | 保存 Brave Search 订阅令牌的凭据引用 |
| `baseURL` | `https://api.search.brave.com/res/v1` | API 基础地址，追加 `/web/search`；无效 URL 或内嵌凭据会使提供方不可用 |
| `count` | `10` | 每次搜索请求的结果数，1 到 20；更小的 `maxResults` 优先 |
| `safesearch` | `moderate` | 安全搜索过滤：`off`、`moderate` 或 `strict` |

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节 — 点击展开</summary>

插件在每次操作时读取实时 Config 引用，并注册一个 `WebSearchProvider`：id 为 `brave-search`，标题为 `Brave Search`，描述本地化为八种语言。`ready()` 只检查凭据是否存在且不发起网络请求；`available()` 只检查端点与结果数，不读取密钥。每次搜索发送 `q`、受限的 `count` 与 `safesearch` 查询参数以及 `X-Subscription-Token` 请求头，不跟随重定向，遵守调用方的取消信号，并把 `web.results[]`（`url`、可选 `title`、作为 `snippet` 的 `description` 以及作为 `publishedAt` 的 `page_age`）映射为 seam 的 `WebSearchSource`，同时按 URL 去重。响应格式错误、HTTP 失败与传输失败抛出 `WEB_PROVIDER_ERROR`；取消抛出 `WEB_ABORTED`；缺少凭据抛出 `WEB_PROVIDER_CREDENTIAL_MISSING`。多查询 `web_search` 会保留成功的兄弟查询结果，并在 `incomplete` 中报告失败查询文本，使职位来源覆盖仍明确显示为不完整。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Web 包地图](../README.zh.md)
- [dsh-web](../web/README.zh.md) — 提供方选择、就绪状态与错误
- [dsh-tool-web](../tool-web/README.zh.md) — 面向模型的搜索/获取工具
- [dsh-web-search-deepseek](../web-search-deepseek/README.zh.md) — 按 DeepSeek 路由优先的搜索提供方
- [网页搜索与获取设置](../../client/ui-settings-web-search/README.zh.md)

<a id="model-experience"></a>
## 模型体验

通过 `dsh-tool-web` 间接影响模型：搜索结果成为模型可见的来源列表，多查询部分失败会在保留成功来源的同时追加明确的不完整覆盖说明。提供方注册本身不添加上下文。

#### KV 缓存影响

无；结果追加在可复用的请求前缀之后。

## 已知限制与后续工作

<a id="known-limitations-and-deferred-work"></a>

- Brave Search API 的计费、速率限制与地区可用性取决于用户的 Brave 订阅；真实账户验证属于外部工作。
- `web_search` 请求仅携带查询文本、结果上限以及提供方配置的安全搜索/结果数设置；时间范围、站点过滤与本地化参数尚未暴露。
- 此适配器不会把 Brave 的回答摘要传给模型，只返回来源与摘要片段。
- 多查询部分失败会在单个工具结果中以 `incomplete` 呈现；通用 web seam 尚未暴露提供方健康状态或逐来源失败计数。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护上下文</summary>

提供方只使用原生 `fetch` 传输与凭据引用辅助函数，无需 Brave SDK 依赖。

</details>
