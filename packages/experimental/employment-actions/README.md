---
description: "Durable Career Harness action intents, budgets and reconciliation"
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-actions

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The Host owns one durable record for every application submission, outbound message, CAPTCHA attempt or account creation it will perform. Reservation, budget counters, the local outbox and idempotency key commit together atomically. Budgets may cap confirmed-plus-reserved and attempted actions, or be uncapped; one action reserves several budgets together. Task checkpoints and a restart controller reconcile unknown or expired actions with the native dispatcher's journal before retry. Durable one-shot Schedule wakeups track recovery across restarts. Dispatch leases carry fencing tokens, and an unknown outcome keeps its reservation until reconciliation.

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

The `employment_actions` domain stores intents, attempts, budgets, outbox records, idempotency keys, task checkpoints and wakeup ownership.

`reserve` reads every budget named by the action, checks the confirmed-plus-reserved limit and the attempted limit unless either is `null`, and applies one atomic mutation that writes the intent, increments each budget's attempted and reserved counters, adds the outbox record and claims the idempotency key. A repeated key returns the existing intent; two competing reservations cannot both pass either budget. Attempted counts include failed and unknown attempts, while settlement releases the reservation and increments confirmed only for a confirmed outcome. A backend failure leaves every record untouched because the domain updates memory and emits events only after the atomic mutation resolves. `ensureBudget` creates a budget or updates its limits without resetting counters.

`claim` starts an attempt with a monotonic fencing token and a lease deadline. An expired lease can be reclaimed, which increments the token; settlement from the older worker is refused. `settle` records `confirmed`, `failed` or `unknown`. Confirmed and failed release the reservation and remove the outbox record; unknown keeps both. `reconcile` turns an unknown action into a confirmed or failed outcome with provider evidence. Confirmed outcomes require a provider identity or receipt. `serializeAccount` runs dispatch work for one account after earlier work for that account settles.

`ActionRuntime` refuses an action whose task checkpoint is blocked, then claims, runs the native dispatch and settles the reported outcome; a thrown dispatch settles unknown and consults the journal. `saveCheckpoint` persists the task phase, blocked reason and unblock condition, and `blockedCheckpoints` lists checkpoints that forbid dependent dispatch. `recoverableActions` lists unknown actions and dispatch leases that expired. `ActionController` asks Main to cancel each recoverable action: Main durably records a cancellation tombstone and refuses any delayed dispatch with that action ID, and only that acknowledgement releases the reservation. A missing record is not treated as proof that no dispatch can arrive; a recorded dispatch keeps the action in doubt. `resolveWithJournal` performs the same decision for one action. `reconcile` also accepts receipt evidence that turns a previously released `failed` action into `confirmed` and increments the budget's confirmed count. `RecoveryWakeup` owns one durable one-shot Schedule task per recovery key, runs recovery when that task records a new delivery, handles each delivery once, and removes the task once no recoverable work remains. While work stays pending, each delivery increments an episode counter, the next wakeup delay doubles up to `maxDelaySeconds`, and the chain stops after `maxDeliveries` deliveries until pending work clears and a new episode starts. Restarting the Host consumes an unhandled recorded delivery before syncing pending work.

The storage seam supplies `applyMutation`: SQLite uses `BEGIN IMMEDIATE`, the JSON single-document layout rewrites one document with rollback on failure, and the JSON per-record layout rejects the feature as unsupported rather than applying partial writes.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../bundle/employment/README.md)
- [Storage domain](../../storage/storage-domain/README.md)
- [Apply workflow](../employment-apply/README.md)

<a id="model-experience"></a>
## Model Experience

Indirectly, through the task controllers, dispatch consumers and durable Schedule wakeup prompts that instruct reconciliation; this package registers no model-facing tool.

#### KV Cache effect

None; this package assembles no model request.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The action domain is single-process state. Host and Electron Main exchange an action ID, but this package does not claim cross-process atomicity.
- A confirmed outcome requires provider evidence, but binding that evidence to the exact payload bytes is the Phase 3 workflow's responsibility.
- Budget limits are caller-supplied and may be `null` for uncapped application counts; deriving weekly windows and per-run caps from settings remains a consumer responsibility.
- The restart controller accepts a journal reader; the Employment composition attaches the Apply journal and uses durable Schedule wakeups for recovery. A wakeup delivery prompts reconciliation but does not prove that external work completed. Follow-up wakeups require a mounted Schedule service; a headless composition without it still runs startup recovery but leaves later wakeups inert.
- `serializeAccount` orders dispatch inside one Host process; it does not provide cross-process locking.
- Cancellation of a reserved action and follow-up rescheduling are not implemented yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

Keep every transition as one conditional mutation. Do not add a multi-step sequence that writes an intent before its budget reservation or outbox record: that recreates the partial-state failure this package exists to prevent.

</details>
