---
description: "Durable Career Harness notifications and user attention."
kind: "package-reference"
---

# @deepseek-ai/dsh-employment-notifications

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Own the durable user-attention seam for Career Harness events. Each notification carries a typed event kind, severity, a structured deep link to its owning Session, task or record, enabled delivery channels, a deterministic identity derived from its business dedupe key, and a durable acknowledgement time. Apply emits unknown-submission, blocked-draft and CAPTCHA-budget-exhausted notifications; Outbound emits unknown-send notifications; Automation emits scheduled-run delivery outcomes; Interview emits completed recording and transcript notifications. Copy is owned by locale dictionaries and appears in an in-app toast inbox or an optional desktop notification.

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

The [Employment bundle](../../bundle/employment/README.md) mounts the root row once at composition level with `inApp: true` and `desktop: false`. Because the package declares `dsh.client` and exports `./client`, the same Loader row serves the browser toast through the in-app channel. Change the row configuration to enable or disable each channel or list `mutedKinds`: a muted kind or a composition with no channel enabled emits no record and no delivery.

The browser half shows the oldest unacknowledged in-app notification through `shell.overlay`. **Open** acknowledges it and selects its linked Session when the notification carries a `sessionId`; **Acknowledge** clears it durably; letting the toast fade only skips it locally until the next browser load. In the packaged desktop app, unfocused desktop delivery goes through the trusted preload/Main bridge: Main validates and dedupes by notification id, skips focused windows, shows an Electron `Notification`, and focuses the window to route the deep link on click. Without that bridge the browser `Notification` API fallback still shows only while permission is granted.

The service exposes `publish`, `list`, `acknowledge` and `watch` through its generated Remote namespace. `publish` accepts only client-owned interview completion kinds; Host producers use `emitNotification` or the service's emit path, and client attempts to publish Host-owned kinds are refused. Host producers use the exported `emitNotification` helper with a typed `NotificationInput`; the helper does nothing in a composition that omits this row and logs a store failure without turning a completed action into an error.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The `employment_notifications` storage domain stores one record per deterministic notification identity, derived from the SHA-256 prefix of the dedupe key. Emitting an existing key returns the stored record with `duplicate: true` and delivers no channels again, including after an acknowledgement or Host restart; acknowledged records remain stored so the same business event cannot be resurrected by a retry. `channels` lists on a record are the channels enabled when that notification was first created. Acknowledgement keeps the first timestamp and is idempotent.

The Host service opens the domain once, registers the `notifications` Remote namespace and publishes a `watch` stream of unacknowledged notifications in creation order. Every durable emission and first acknowledgement wakes the stream with a fresh snapshot. The client mounts the generated Remote contribution, mirrors the stream into a store, tracks local skips and shown desktop notifications, opens linked Sessions through `uiWorkspace.openSession`, and registers its localized toast in `shell.overlay`.

Producer dedupe keys name the business event: an Apply draft uses its draft identity and form revision; a pending submission uses its submission and action identity; a CAPTCHA exhaustion uses the weekly budget identity; an outbound unknown send uses its message and action identity; scheduled-run delivery and completed, failed or blocked outcomes use the Schedule task, delivered message and outcome identities; interview completions use the recording identity with the recording or transcript creation time. Scheduled outcomes prefer blocked checkpoints for the run Session, then read the last turn end through the asynchronous Session event API.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../bundle/employment/README.md)
- [Apply](../employment-apply/README.md)
- [Outbound](../employment-outbound/README.md)
- [Automation](../employment-automation/README.md)
- [Interview](../employment-interview/README.md)

<a id="model-experience"></a>
## Model Experience

None, as durable user-facing notifications and their browser toast register no model context, tools or Session events.

#### KV Cache effect

None.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The in-app surface presents one unacknowledged notification at a time in the overlay toast; there is no separate full notification-history page.
- Deep-link navigation opens the owning Session when the link carries a `sessionId`. Task and record identities are stored in the payload, but dedicated navigation to a Schedule task, draft or recording page is not implemented.
- Desktop delivery depends on the operating-system/browser notification permission and shows only while the browser surface is open.
- The store is single-process Host state; concurrent writers from separate processes are unsupported.
- Notification producers cover the listed Career Harness events only; no live provider, portal, mailbox or scheduled-run verification exercises them end to end.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

The generated `lib/typert.*` host and Remote client artifacts are produced by the repository Typert generator; run it after changing Remote methods or wire types.

</details>
