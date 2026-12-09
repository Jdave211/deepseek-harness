---
description: "Gmail"
kind: "package-bundle"
---

# @deepseek-ai/dsh-gmail

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Connect each user’s Gmail account in Plugins. The app maintainer configures a Google Desktop OAuth registration once in advanced setup; end users then complete their own consent. Without a registered client the page displays App setup required.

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

The default endpoint is Google’s hosted Gmail MCP server and the initial scope is gmail.readonly. Configure clientId and optional clientSecretRef through the plugin page or profile. The secret is saved through the credential service, not inline configuration. Disconnect locally removes the saved grant; revoke access at Google to remove provider-side consent.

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
