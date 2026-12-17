---
description: "Career Harness 评估清单、确定性套件检查、语义基线与发布记录。"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-evals

[English](README.md) | 中文

<a id="summary"></a>
## 概述

负责 Career Harness 的评估契约：显式记录令牌用量、价格来源与遥测披露的运行清单；规范 DSH 会话日志与快照轨迹加载；Apply、Outbound 与 Interview 的确定性硬性检查；带版本的语义裁判校验与基线；失败用例重放；主流程与 Interview 独立的发布决策及回滚目标；以及在相同模型、输入、访问权限与预算下与原生 DSH 的比较。

<a id="table-of-contents"></a>
## 目录

- [使用此包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [进一步探索](#further-exploration)
- [已知限制与后续工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="use-this-package"></a>
## 使用此包

在 Host 或测试工具中导入本模块。`buildRunManifest` 校验运行身份、配置档/剧本/模型/工具版本、上下文修订、动作与产物身份、耗时、用量、错误及遥测，仅在明确配置价格来源、版本及两项令牌单价时记录数值成本；否则成本保持 `null` 并附带原因。`inspectTelemetry` 会在启用任何外部导出器前展示解析后的本地或外部披露；外部导出必须显式接受该披露。

`resolveJudgeSettings` 让缺失或禁用的语义裁判保持禁用，并在显式启用时要求提供方/模型/版本、不透明凭据引用与评分规则版本，且不会把密钥写入配置档 YAML。`readSessionLog`、`parseSessionLog`、`selectSnapshotSessionLog` 与 `loadSnapshotTrace` 读取规范 DSH 会话 JSONL 及已提交的 `snapshots/session` 夹具，无需重放模型提供方。`evaluateEvalCase` 与 `evaluateEvalSuite` 根据结构化的 Apply、Outbound 与 Interview 轨迹证据运行确定性硬性检查与可选语义评估；语义裁判决定必须匹配请求的模型与评分规则版本并保留证据引用，且裁判通过永远不能覆盖失败的硬性检查。

`decideRelease` 绑定已测试清单、回滚目标、数据集哈希、结果与语义基线，要求硬性检查 100% 通过，将语义结果与记录的带版本基线比较并保存完整证据。`runReleaseEvaluation` 先评估调优用例，仅用修订后的模型/裁判选项重放失败用例，再评估留出用例后作出决策。主流程与 Interview 决策相互独立，可存入 `ReleaseLedger`。`compareAgainstStockDsh` 拒绝模型、输入、访问权限或预算不一致的比较，并给出指标与成本差值，同时声明合成成功并不证明招聘优势。

<a id="understand-the-implementation"></a>
## 了解实现

<details>
<summary>实现细节</summary>

| 文件 | 职责 |
|---|---|
| [`src/manifest.ts`](src/manifest.ts) | 运行清单校验、遥测披露检查与未知成本记账 |
| [`src/trace.ts`](src/trace.ts) | 会话 JSONL 解析器与最高版本快照夹具选择 |
| [`src/judge.ts`](src/judge.ts) | 套件证据类型、语义要求与裁判契约校验 |
| [`src/checks.ts`](src/checks.ts) | Apply、Outbound 与 Interview 确定性硬性检查及用例/套件评估 |
| [`src/release.ts`](src/release.ts) | 语义基线、失败用例重放、留出集发布评估、发布账本与原生 DSH 比较 |

未知价格下的成本保持 null 而非零。语义裁判输出会校验模型、评分规则版本、身份、理由与保留的证据引用。轨迹默认留在本地；外部遥测目标会被展示并要求显式确认。此包不注册 Cordis 插件、工具、提示词段落或 Session 事件。

</details>

<a id="further-exploration"></a>
## 进一步探索

- [Employment](../../../employment/README.zh.md) — 部署、工作流与仅真实环境验证。
- [测试策略](../../../docs/testing.zh.md) — 快照、覆盖率与测试通道归属。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与后续工作

- **不内置真实裁判或评估执行** — 此包负责清单、确定性检查、语义契约与发布记录；部署方需显式配置裁判与模型凭据。
- **输入为结构化证据** — 轨迹加载器暴露 DSH 会话工具调用/结果，Apply、Outbound 与 Interview 行为则依据规范化领域回执证据评估，而非驱动真实求职网站、邮箱或实时提供方。
- **语义基线是带版本输入** — 模型、评分规则或裁判变化需要重新审阅基线；缺失、重复或版本不匹配的条目会使比较失败。
- **原生 DSH 比较是合成证据** — 即使统一模型、输入、访问权限与预算，也不能证明真实招聘或面试优势。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者上下文</summary>

类型导入让此包不依赖运行时插件。未知价格在清单与比较中始终保持 null，避免缺失计费数据被当作免费。

</details>
