---
description: "AgentMail and Gmail adapters for outbound sends and bounded read-only inbound reply polling."
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-mail

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Select AgentMail or Gmail in Settings → Preferences → Mail to mount the production `outboundProvider` and `outboundInboundPoller` adapters behind the Employment outbound action ledger. AgentMail is the recommended default and supports a credential-reference API key or the connector OAuth grant; Gmail uses the connected Plugins → Gmail grant and refuses sends unless the grant carries `gmail.readonly` and `gmail.send`. Disabled selection mounts no adapter.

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

Open Settings → Preferences → Mail in the Employment desktop app. Choose AgentMail (recommended), enter the inbox id, then either save an `AGENTMAIL_API_KEY` credential reference or rely on the Plugins → AgentMail OAuth grant. For Gmail, connect the account in Plugins → Gmail with `https://www.googleapis.com/auth/gmail.readonly` and, for sending accounts, `https://www.googleapis.com/auth/gmail.send`; select Gmail and enter `me` or the account address. Secrets are never written into profile YAML.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The Host entry declares a volatile Schemastery config projected into Settings. On every volatile update it reconciles `ctx.outboundProvider` and `ctx.outboundInboundPoller`; `none` mounts neither. AgentMail uses the documented REST API at `https://api.agentmail.to/v0` with Bearer authentication and includes spam and trash in bounded read-only polls. Gmail uses the official REST API, encodes a base64url raw message for sends, includes `includeSpamTrash=true` with `in:anywhere` for polls, and reads or refreshes the connector OAuth grant stored at `mcp-client/gmail`. Both adapters check the action-ledger recipient and body hash during lookup, never log bodies or secrets, bound responses, retry only idempotent reads, and fail closed on missing or read-only credentials. The outbound tool persists the provider cursor and deduplicates message ids in the durable `employment_outbound` domain across restarts.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [Outbound](../employment-outbound/README.md)
- [AgentMail connector](../../connector/agentmail/README.md)
- [Gmail connector](../../connector/gmail/README.md)

<a id="model-experience"></a>
## Model Experience

None, as mail provider adapters and preferences only run inside outbound tools that own the model-facing schemas.

#### KV Cache effect

No direct effect; outbound tool schemas and prompts remain unchanged by mail provider selection.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Live AgentMail and Gmail credentials, provider consent, message delivery, spam/trash behavior and rate limits remain external and are listed in [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md).
- Gmail reply enrichment reads the sent thread; a provider outage during that optional read leaves reconciliation evidence intact.
- Provider-side suppression synchronization is not implemented; local suppression remains authoritative.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

HTTP doubles exercise both adapters, grant refresh and refusal paths; live tests stay environment-gated.

</details>
