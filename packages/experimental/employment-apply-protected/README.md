---
description: "Protected Apply mode"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-apply-protected

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The Employment Apply preset mounts this private compatibility row inside its own agent scope. The Apply capability catalog now lives in `@deepseek-ai/dsh-employment-policy`; this row keeps older composed profiles on that catalog. Outbound and Interviewing mount the shared policy directly with their own preset identity. This plugin has no standalone application entrypoint.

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

See the [Employment deployment](../../../employment/README.md) for source launch. Configure the capability in the existing Plugins page.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

Every tool dispatch is checked through the shared Apply manifest in `@deepseek-ai/dsh-employment-policy`. The browser broker, Apply ledger, main-memory tools, resume tools, research helpers and selected read operations from connected services are allowed; arbitrary shell, file editing, unrestricted browser evaluation, subagents and unknown tools are denied. MCP operation names are conservatively checked for read and mutation verbs; provider naming changes can require policy updates.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

Denied calls return `ApplyCapabilityDenied` with `APPLY_CAPABILITY_DENIED`; allowed calls keep the owning tool’s result. No hidden credentials enter this policy.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Live provider access requires user authorization and provider availability. Local protocol tests do not establish production service compatibility or permission to take external actions.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
