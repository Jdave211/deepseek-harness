---
description: "Apply capabilities"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-apply

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Use Plugins → Apply capabilities in the desktop app to save optional hidden passwords and import source PDFs. Browser actions and account creation need no per-site setup; the configured weekly, per-run and CAPTCHA budgets still apply. Passwords enter Electron Main through the trusted product renderer and are encrypted with OS safeStorage. The model receives references rather than values. The source deployment installs this private bundle.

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

See the [Employment deployment](../../../employment/README.md) for source launch. The Apply capabilities section on the Plugins page and the pipeline Remote are registered by the [automation package](../employment-automation/README.md), which mounts them once for the whole app; this package owns the tools and the store they read.

The browser tools follow the [opencode-browser](https://github.com/different-ai/opencode-browser) model over the visible inline browser: `browser_list`, `browser_navigate`, `browser_snapshot` (accessibility tree with stable `[uid]` markers), `browser_click` and `browser_fill` by UID, `browser_eval`, and `browser_screenshot` (returned as an image attachment for visual inspection). `browser_click_at` clicks viewport coordinates from a screenshot for canvas/iframe controls such as CAPTCHA challenges. Browsing and `apply_browser` need no per-site setup; `apply_browser` stays the path that fills stored passwords and records dispatches in the Main journal. When an Employment task opens a tab, the native lease carries its task, Session and account identity and the guest uses a persistent partition keyed by account and origin; other tasks and accounts cannot address it.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The apply_browser tool shares the visible native browser. Browser actions, account creation, application edits and submission need no per-site grant. CAPTCHA solving defaults to model vision using `browser_screenshot` and `browser_click_at`; a configured `apply_browser captcha` token solver (paid 2Captcha or local/open-source endpoint) uses the weekly attempt/spend budgets. Password filling requires a password input on the saved origin and never uses the clipboard. A journal reserves clicks and challenges before dispatch; repeated operation IDs or Host action IDs stop for reconciliation. Click and CAPTCHA requests may carry the Host action ID, and a `reconcile` operation reads the Main journal state for that ID. Uncertain outcomes remain unknown. `apply_account` probes Main-owned credential references without returning values, and `correlate` searches fixed read-only mail connector tools for a verification-message reference without returning message bodies or secrets. Browser interruptions (authentication, verification, rate limit, restricted) carry fixed guidance and are recorded as task-local action checkpoints, so only the dependent task pauses; a fresh non-interrupted snapshot clears the browser-phase blocker. Imported passwords, bookmark records and resume bytes never enter tool results or logs. Each CAPTCHA attempt first reserves an attempt-limited and spend-limited weekly budget in the Employment action ledger using the configured solver, weekly USD spend cap, per-attempt price and price source/version; a disabled solver, missing pricing basis, exhausted attempt budget or spend cap that would be exceeded refuses before any solver or provider request. Confirmed attempts settle the actual estimated spend and failed or reconciled attempts release or charge the reservation according to their recorded outcome. `apply_fit` records a role-fit evaluation bound to the posting's current JD capture, the exact role and named candidate fact versions. Every criterion must cite a bound fact or JD excerpt; a save is refused when a cited version is missing, and reading the fit after a correction or JD change reports `stale` and the changed bindings. Resume upload requires the artifact manifest's posting, role, JD hash and fact revisions to match the upload request before Main touches the page. The package resolves the posting's current JD and any draft application binding first. When `parsedSelector` is supplied Main waits for portal-rendered parsed fields; when the portal has no parsed-fields preview it records a non-empty placeholder instead of failing after attaching the file, returns the normalized hash and stores an upload record. A posting change or a stale draft refuses the upload.

The `apply_submit` builds an immutable manifest from an unblocked draft, its application, account, fit, resume and JD, rechecks every binding and the verified upload record, reserves and claims an Employment action, then clicks the submit control with that action ID. A repeated idempotency key returns an existing confirmed submission, while an unconfirmed manifest is revalidated against the current draft, facts, fit, account and posting before reuse. The action reservation checks the weekly and per-run submission budgets atomically before any portal action. Main returns the final URL, visible text hash and receipt text; when `receiptSelector` is omitted it detects common confirmation text on the page. Only receipt text confirms submission and marks the application submitted; a lost or unreadable response stays unknown, and `reconcile` re-reads the page to settle it only when receipt text appears. Drafts also go stale when a saved answer revision changes. When the Employment notification service is mounted, saving a blocked draft, exhausting the weekly CAPTCHA attempt or spend budget and leaving a submission pending reconciliation each emit one deduplicated notification linked to the Session and owning draft, submission or budget identity; a notification store failure is logged without changing the tool outcome.

`employment-apply/journal` attaches the Main journal reader to the shared action ledger and owns a durable one-shot Schedule wakeup titled for Apply recovery. The wakeup is created while an action is unknown or an expired dispatch lease needs recovery, runs recovery from each new Schedule delivery, and is removed once no recoverable action remains. Follow-up wakeups double their delay up to `recoveryMaxDelayMs` and stop after `recoveryMaxDeliveries` deliveries for one pending episode, so an ambiguity that only a provider or user can clear does not spawn an unbounded stream of model Sessions. `apply_submit` with `op: recover` runs the same recovery on demand, and `op: checkpoints` lists blocked task checkpoints. A Schedule delivery marks reconciliation work to inspect, never proof that a submission succeeded. `apply_submit` with `op: reconcile` settles a dispatched action through its lease fencing token or a previously failed action from receipt evidence before confirming the submission.

`employment-apply/store` row mounts once for the whole app and opens the `employment_apply` storage domain; the tools inside the Apply preset read that shared state, so several Apply Sessions never answer from, or write to, separate banks. Answers, postings and records are written durably before a tool reports them. The bank survives restarts, so an answer given once is reused by later scheduled runs. A missing answer pauses only the record that needs it; its question enters the paused backlog and the run continues with other roles.

`apply_jobs` is the sourcing ledger. A run saves each role once with its exact tenant origin, requisition, URL aliases and, when captured, the primary-source JD URL plus either captured text (the host computes the sha256) or an explicit sha256. Canonical URL aliases of the same tenant and requisition keep one posting; a changed JD hash appends an immutable snapshot and marks draft or paused applications built from that posting stale. Every sourcing pass is recorded with `discover` as complete or incomplete, and an incomplete pass requires a reason; coverage stays incomplete until a later pass from the same source completes, so an empty posting list is never presented as evidence that no roles exist. Creating the application record from the same URL or requisition marks the posting applied. The weekly and per-run caps and the weekly CAPTCHA attempt and spend limits from Settings → Apply automation are enforced by the action ledger when a submission or CAPTCHA attempt is dispatched; creating an application record does not consume a submission budget. A submitted record additionally requires the tailored resume artifact and its sha256. Without the automation plugin mounted, no policy exists and the dispatch budgets are uncapped.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`apply_browser` takes an `operation` object and returns canonical JSON under `result`; public state contains secret references, source IDs and dispatch journal entries, a dispatched action is not a confirmed portal receipt, and page content is untrusted data. `browser_list`, `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_fill`, `browser_eval` and `browser_screenshot` drive the inline browser through Chrome DevTools Protocol: a snapshot renders the accessibility tree as `[uid] role "name"` lines, and the next action names one of those UIDs. `apply_answers` looks up, saves, lists, removes and backlogs reusable answers; `apply_jobs` saves, lists and updates sourced postings, records a sourcing pass and reports coverage; `apply_fit` records and reviews evidence-bound role fits; `apply_account` probes Main-owned credential references, correlates verification messages through read-only mail connectors and records per-tenant account state; `apply_draft` saves and resumes form drafts; `apply_submit` submits a verified draft, reports or recovers action reconciliation, and completes the application only with receipt evidence; and `apply_record` creates and updates the application record the pipeline and schedule read: a saved answer is a confirmed value supplied by the user or the profile rather than a model guess, a submission without a portal or email receipt and a tailored resume artifact is refused, and `apply_submit` refuses dispatch when the weekly or per-run submission budget is exhausted before any portal page action.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results. Bank and record results are bounded lists, and an answer is returned only when its scope covers the current employer, role or site.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Supported challenge types are reCAPTCHA v2 and Turnstile through the configured solver: the default model-vision mode uses an image-capable model with `browser_screenshot` and `browser_click_at` (no paid key), 2Captcha uses a saved key and funded credit, and a local/open-source solver endpoint is enabled only by explicit deployment configuration (`DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER=local` and `DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL`). Paid/local token solving stays disabled without a solver and positive weekly USD spend cap/price basis; model vision reports clearly when the selected model cannot view images or the challenge does not clear. A returned token does not establish challenge acceptance. Account verification, MFA and unsupported portals can still need user action. Generic Browser tabs remain workspace-scoped; Employment task tabs bind leases to task, Session and account, and persistent account-and-origin partitions retain that account's login across tasks while excluding other tasks and accounts. Imported bookmarks stay in the Browser settings page and imported credentials or resume bytes are redacted from tool output. This protects the normal tool interface, not against other programs or development tools with access to the same OS account. Distinct action IDs do not provide semantic deduplication of every application.
- The backlog reports questions that block paused applications; nothing in this package prompts the user, resumes a paused application, or schedules a run; `employment-automation` owns scheduled runs. Searching for roles uses available web tools or direct employer/search-results URLs through `browser_navigate`/`browser_snapshot` when search is blocked; `apply_jobs` records what a search found and computes the JD sha256 when text is supplied; the run supplies the primary-source URL and text rather than fetching the page itself. URL aliases differ only by scheme case, default port, fragment, trailing slash and campaign parameters; a different tenant host is a different identity.
- The per-run submission budget is keyed to the current Session and the weekly submission, CAPTCHA attempt and CAPTCHA spend budgets use UTC week buckets, so a scheduled run starts fresh per-run capacity while a long-lived manual Session accumulates against its per-run cap.
- A browser snapshot's UIDs belong to that snapshot; a page change invalidates them, so read again before acting. Snapshots flatten nameless layout wrappers, and password or file inputs are refused by `browser_fill` because stored secrets stay on the `apply_browser` path. Screenshots are saved as PNG files and returned by path rather than as chat images.
- Dispatch budgets are capped only when the automation policy plugin is mounted; a composition that omits it has no quota. Follow-up Apply recovery wakeups require a mounted Schedule service from the base Web composition; a headless composition without Schedule keeps only startup recovery.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
