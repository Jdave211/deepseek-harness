---
description: "AgentMail"
kind: "package-bundle"
---

# @deepseek-ai/dsh-agentmail

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Connect your own AgentMail account from Plugins, or enter your API key in the optional account section. The source deployment installs this private bundle; no personal credentials are imported. The manager owns OAuth, token refresh, tool loading and disconnect.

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

Configuration selects the endpoint, OAuth client, permissions, tool-loading policy and OAuth or API-key authentication. The API-key path resolves AGENTMAIL_API_KEY from the credential store. Account authorization and permission to send messages are separate.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

Indirectly, through the shared MCP client: connected providers supply namespaced tools and account-connection guidance.

#### KV Cache effect

Stable server catalogs preserve prefix reuse; connection and tool-catalog changes can reduce it.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Live provider access requires user authorization and provider availability. Local protocol tests do not establish production service compatibility or permission to take external actions.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
