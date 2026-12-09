---
description: "Apply capabilities"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-apply

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Use Plugins → Apply capabilities in the desktop app to save hidden passwords, import source PDFs and grant bounded actions for exact site origins. Passwords enter Electron Main through the trusted product renderer and are encrypted with OS safeStorage. The model receives references rather than values. The source deployment installs this private bundle.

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

The apply_browser tool shares the visible native browser. Saved grants admit account creation, application edits/submission and optionally paid CAPTCHA attempts until time or count limits expire. Password filling requires a password input on the saved origin and never uses the clipboard. A journal reserves clicks and challenges before dispatch; repeated operation IDs stop for reconciliation. Revocation is checked before browser dispatch, including after awaiting a solver. Uncertain outcomes remain unknown.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`apply_browser` takes an `operation` object and returns canonical JSON under `result`. Public state contains secret references, bounded grants, source IDs and dispatch journal entries. A dispatched action is not a confirmed portal receipt. Page content is untrusted data.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Supported challenge types are reCAPTCHA v2 and Turnstile through 2Captcha. Provider credit and a saved key are required; a returned token does not establish challenge acceptance. Account verification, MFA and unsupported portals can still need user action. Browser cookies persist per workspace, not per account or employer tenant. This protects the normal tool interface, not against other programs or development tools with access to the same OS account. Distinct action IDs do not provide semantic deduplication of every application.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
