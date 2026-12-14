---
description: "Outbound contacts and drafts"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-outbound

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Own the durable outbound state shared by Outbound tasks: contacts with observed remit, suppressions, versioned message drafts and provider thread links. Drafting never sends; external delivery stays a separate action until a provider adapter and send authority are added.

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

Mount the store once at composition level and the tools inside the Outbound preset. Contacts, suppressions, messages and threads survive restarts.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

Addresses are normalized to lower case and one contact exists per address. Suppressing an address blocks drafting and closes its open threads. A draft is bound to a contact and optional role/company/thread, carries a body hash and increments its revision on every edit. Sending is not implemented; a sent provider message is immutable once a later adapter records it.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`outbound_contact` saves, reads, lists and suppresses contacts; `outbound_message` drafts and edits a message; `outbound_thread` links and reads provider threads. A reply never proves delivery or a human relationship.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline. Results are bounded to the stored records.

#### KV Cache effect

Stable definitions reuse the request prefix; results append history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- No provider send, delivery receipt, reply classification or follow-up scheduling exists yet. This package owns local outbound state only.
- Contact remit and relationship are observed values supplied by the caller, not independently verified.
- Suppression is local to this domain; provider-side blocks and cross-campaign suppression are not synchronized. It is checked when drafting, not yet immediately before provider dispatch.
- Address normalization is lowercase and trim only; Gmail dots and plus-tags remain distinct identities. Provider-specific canonicalization is deferred.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
