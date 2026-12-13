---
description: "Durable Career Harness action intents, budgets and reconciliation"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-actions

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The Host owns one durable action record for every application submission, outbound message or account creation it intends to perform. Reservation, budget counters, the local outbox and the business idempotency key are written in one atomic conditional mutation. A count budget may be explicitly uncapped. Task checkpoints and a restart controller reconcile expired or unknown actions against the native dispatcher's journal before any retry. Dispatch leases carry a fencing token, so a stale worker cannot finalize a newer attempt, and an unknown outcome keeps its reservation until reconciliation.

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

The [Employment bundle](../../bundle/employment/README.md) mounts `@deepseek-ai/dsh-employment-actions` once at composition level. Task controllers reserve and claim actions through `ctx.employmentActions.core`; no model-facing tool is registered by this package yet.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The `employment_actions` domain stores intents, attempts, budgets, outbox records and idempotency keys.

`reserve` reads the budget, checks `reserved + confirmed < limit` unless the limit is `null`, and applies one atomic mutation that writes the intent, increments the budget reservation, adds the outbox record and claims the idempotency key. A repeated key returns the existing intent; two competing reservations cannot both pass the cap. A backend failure leaves every record untouched because the domain updates memory and emits events only after the atomic mutation resolves.

`claim` starts an attempt with a monotonic fencing token and a lease deadline. An expired lease can be reclaimed, which increments the token; settlement from the older worker is refused. `settle` records `confirmed`, `failed` or `unknown`. Confirmed and failed release the reservation and remove the outbox record; unknown keeps both. `reconcile` turns an unknown action into a confirmed or failed outcome with provider evidence. Confirmed outcomes require a provider identity or receipt.

`ActionRuntime` refuses an action whose task checkpoint is blocked, then claims, runs the native dispatch and settles the reported outcome; a thrown dispatch settles unknown and consults the journal. `saveCheckpoint` persists the task phase, blocked reason and unblock condition. `recoverableActions` lists unknown actions and dispatch leases that expired. `ActionController` asks Main to cancel each recoverable action: Main durably records a cancellation tombstone and refuses any delayed dispatch with that action ID, and only that acknowledgement releases the reservation. A missing record is not treated as proof that no dispatch can arrive; a recorded dispatch keeps the action in doubt. `resolveWithJournal` performs the same decision for one action.

The storage seam supplies `applyMutation`: SQLite uses `BEGIN IMMEDIATE`, the JSON single-document layout rewrites one document with rollback on failure, and the JSON per-record layout rejects the feature as unsupported rather than applying partial writes.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../bundle/employment/README.md)
- [Storage domain](../../storage/storage-domain/README.md)
- [Apply workflow](../employment-apply/README.md)

<a id="model-experience"></a>
## Model Experience

Indirectly, through the task controllers and dispatch consumers that reserve and settle actions; this package registers no model-facing tool.

#### KV Cache effect

None; this package assembles no model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The action domain is single-process state. Host and Electron Main exchange an action ID, but this package does not claim cross-process atomicity.
- A confirmed outcome requires provider evidence, but binding that evidence to the exact payload bytes is the Phase 3 workflow's responsibility.
- Budget limits are caller-supplied and may be `null` for uncapped application counts; deriving weekly windows and per-run caps from settings remains a consumer responsibility.
- The restart controller accepts a journal reader; the Employment composition attaches the Apply journal and runs recovery at startup and on a timer. A scheduler-delivered recovery report and the first full Apply workflow are still pending.
- Cancellation of a reserved action and follow-up rescheduling are not implemented yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Keep every transition as one conditional mutation. Do not add a multi-step sequence that writes an intent before its budget reservation or outbox record: that recreates the partial-state failure this package exists to prevent.

</details>
