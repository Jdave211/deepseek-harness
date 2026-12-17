---
description: "Career Harness evaluation manifests, deterministic suite checks, semantic baselines and release records."
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-evals

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Own the evaluation contract for Career Harness: run manifests with explicit token usage, price source/version and telemetry disclosure; canonical DSH session-log and snapshot trace loading; deterministic Apply, Outbound and Interview hard checks; versioned semantic judge validation and baselines; failed-case replay; independent main and Interview release decisions with rollback targets; and stock-DSH comparison under the same model, inputs, access and budget.

<a id="table-of-contents"></a>
## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

Import the library from a Host or test harness. `buildRunManifest` validates run identities, profile/playbook/model/tool versions, context revisions, action and artifact identities, elapsed time, usage, errors and telemetry, then records a numeric cost only when an explicit price source, version and both token rates are configured; otherwise cost stays `null` with a reason. `inspectTelemetry` shows the resolved local or external disclosure before any exporter enables, and external export requires explicit disclosure acceptance.

`resolveJudgeSettings` keeps an absent or disabled semantic judge disabled and requires an explicitly enabled provider/model/version, opaque credential reference and rubric version without putting secrets in profile YAML. `readSessionLog`, `parseSessionLog`, `selectSnapshotSessionLog` and `loadSnapshotTrace` read canonical DSH session JSONL and committed `snapshots/session` fixtures without replaying a provider. `evaluateEvalCase` and `evaluateEvalSuite` run deterministic hard checks and optional semantic evaluation against structured Apply, Outbound and Interview trace evidence; a semantic judge decision must match the requested model and rubric version and retain evidence references, and a failed hard check can never be approved by a judge.

`decideRelease` binds a tested manifest, rollback target, dataset hash, results and semantic baseline, requires 100% hard-check pass, compares semantic results with the recorded versioned baseline and records the full evidence. `runReleaseEvaluation` evaluates tuning cases, replays only failed cases with revised model/judge options, then evaluates held-out cases before deciding. Main and Interview decisions are independent and can be held in `ReleaseLedger`. `compareAgainstStockDsh` rejects mismatched model, inputs, access or budget and reports metric and cost deltas with the caveat that synthetic success does not demonstrate a hiring advantage.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

| File | Role |
|---|---|
| [`src/manifest.ts`](src/manifest.ts) | Run manifest validation, telemetry disclosure inspection and null-cost accounting |
| [`src/trace.ts`](src/trace.ts) | Session JSONL parser and highest-generation snapshot fixture selector |
| [`src/judge.ts`](src/judge.ts) | Suite evidence types, semantic requirement and judge contract validation |
| [`src/checks.ts`](src/checks.ts) | Apply, Outbound and Interview deterministic hard checks and case/suite evaluation |
| [`src/release.ts`](src/release.ts) | Semantic baselines, failed-case replay, held-out release evaluation, release ledger and stock-DSH comparison |

Costs without a known price remain null rather than zero. Semantic judge output is validated for model, rubric version, identity, rationale and retained evidence references. Traces stay local by default; external telemetry destinations are inspected and require explicit acknowledgement. The package registers no Cordis plugin, tool, prompt section or Session event.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md) — deployment, workflows and live-only validation.
- [Testing policy](../../../docs/testing.md) — snapshot, coverage and test-lane ownership.

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- **No live judge or evaluator execution is bundled** — this package owns the manifest, deterministic checks, semantic contract and release records; deployments supply a configured judge and model credentials explicitly.
- **Structured evidence is the input** — trace loaders expose DSH session tool calls/results, while Apply, Outbound and Interview behavior is evaluated from normalized domain receipt evidence rather than by driving live portals, mailboxes or realtime providers.
- **Semantic baselines are versioned inputs** — a model, rubric or judge change requires a new reviewed baseline; comparison fails on missing, duplicate or mismatched entries.
- **Stock-DSH comparison is synthetic evidence** — it normalizes model, inputs, access and budget but does not demonstrate a real hiring or interview advantage.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Type-only imports keep the package free of runtime plugin dependencies. Unknown prices stay null throughout manifests and comparisons so missing billing data cannot look free.

</details>
