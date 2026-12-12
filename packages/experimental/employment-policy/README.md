---
description: "Career Harness preset capability manifests"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-policy

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Each Career Harness preset mounts this private policy inside its own agent scope. One manifest defines the exact tool catalog Apply, Outbound and Interviewing may dispatch, and a scoped guard checks every call at execution time, including tools registered after composition. This plugin has no standalone application entrypoint.

<a id="table-of-contents"></a>
## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

The [Employment bundle](../../bundle/employment/README.md) inserts one row per preset with `config.preset` naming `apply`, `outbound` or `interviewing`. Existing profiles that still mount `@deepseek-ai/dsh-employment-apply-protected` keep the Apply manifest through a compatibility row.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

`CAPABILITY_MANIFESTS` is the single catalog for the three presets. Apply admits the browser broker, Apply ledger, main-memory tools, resume tools, research and read-only connected-service operations. Outbound admits shared memory, outreach and research tools plus read-only connected services. Interviewing admits only preparation, search, import, context and question tools; it admits no connector operation. A mutation verb in an MCP operation name always refuses that call, even when the same name also names a read.

The guard runs after pre-execute policy and is attached to the preset scope, so a delegated agent inherits the decision through its parent scope. Because the guard runs at dispatch rather than registration, a dynamically loaded tool cannot escape the manifest. A denial returns the preset's structured error code (`APPLY_CAPABILITY_DENIED`, `OUTBOUND_CAPABILITY_DENIED` or `INTERVIEW_CAPABILITY_DENIED`).

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../bundle/employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

Denied calls return the preset's `*CapabilityDenied` identity and reason; allowed calls keep the owning tool's result. No hidden credentials or policy internals enter this result.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline. This package adds no request text of its own.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and preset changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The manifests are code-owned product policy, not per-profile configuration. Adding a tool to a preset requires a manifest change and its composition row together.
- MCP operation names are classified conservatively by read and mutation tokens; a provider whose naming carries no recognized verb is refused rather than guessed.
- Connector authority remains a separate grant; admission here never authorizes an external mutation or a credentialed account.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

The compatibility package `employment-apply-protected` delegates to this manifest so older profiles keep working. Add new preset tools to `CAPABILITY_MANIFESTS` and the composition test together.

</details>
