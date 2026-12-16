---
description: "Outbound contacts and drafts"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-outbound

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Own the durable outbound state shared by Outbound tasks: contacts with observed remit, suppressions, versioned message drafts and provider thread links. Drafting never sends. `outbound_send` reserves and claims an Employment action, rechecks suppression immediately before dispatch, and delegates to a configured provider adapter. Provider message/thread identities and acceptance are recorded; an ambiguous response stays unknown and is reconciled by provider identity. The `./recovery` Host service runs recovery at startup and owns a durable one-shot Schedule wakeup while in-doubt work remains.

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

Mount the store once at composition level, the `./recovery` service beside it, and the tools inside the Outbound preset. The package builds the tool plugin plus the `./store` and `./recovery` entries used by the composition. Contacts, suppressions, messages and threads survive restarts.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

Addresses are normalized to lower case and one contact exists per address. Suppressing an address blocks drafting and closes its open threads. A draft is bound to a contact and optional role/company/thread, carries a body hash and increments its revision on every edit. `outbound_send` serializes dispatch per provider account, rechecks the current message and suppression inside that account turn, delegates to the optional `outboundProvider` adapter behind the action ledger and records provider identities on acceptance. When a send response is ambiguous, the tool leaves the message unknown and emits one deduplicated `outbound_send_unknown` notification linked to the message record when the Employment notification service is mounted. Reconciliation by local message and provider identity verifies the recipient/body binding, settles the action confirmed or failed, and records replies. `recoverOutbound` settles terminal messages and asks the adapter for acceptance when a receipt was lost; a sent message is immutable. `./recovery` runs one recovery pass at startup, keeps a durable one-shot Schedule wakeup for an outbound recovery key while pending action or message divergence exists, runs recovery from each new Schedule delivery, and removes the wakeup when nothing remains. Follow-up wakeups double their delay up to `recoveryMaxDelayMs` and stop after `recoveryMaxDeliveries` deliveries for one pending episode; follow-up scheduling requires the Schedule service mounted by the base Web composition, while a headless composition without Schedule keeps only startup recovery. `outbound_send` with `op: recover` runs the same recovery pass on demand.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`outbound_contact` saves, reads, lists and suppresses contacts; `outbound_message` drafts and edits a message; `outbound_thread` links and reads provider threads; `outbound_send` sends, reconciles or recovers through the configured provider adapter. A reply never proves delivery or a human relationship.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline. Results are bounded to the stored records.

#### KV Cache effect

Stable definitions reuse the request prefix; results append history.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The send seam is implemented, but no production provider adapter is mounted by default and no live send was exercised. Reply classification and follow-up scheduling remain deferred.
- Contact remit and relationship are observed values supplied by the caller, not independently verified.
- Suppression is local to this domain; provider-side blocks and cross-campaign suppression are not synchronized.
- Address normalization is lowercase and trim only; Gmail dots and plus-tags remain distinct identities. Provider-specific canonicalization is deferred.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
