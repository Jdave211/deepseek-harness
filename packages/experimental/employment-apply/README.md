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

See the [Employment deployment](../../../employment/README.md) for source launch. The Apply capabilities section on the Plugins page and the pipeline Remote are registered by the [automation package](../employment-automation/README.md), which mounts them once for the whole app; this package owns the tools and the store they read.

The browser tools follow the [opencode-browser](https://github.com/different-ai/opencode-browser) model over the visible inline browser: `browser_list`, `browser_navigate`, `browser_snapshot` (accessibility tree with stable `[uid]` markers), `browser_click` and `browser_fill` by UID, `browser_eval`, and `browser_screenshot`. Browsing needs no standing grant; the grant-scoped `apply_browser` stays the only path that fills stored passwords and submits under a saved permission.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The apply_browser tool shares the visible native browser. Saved grants admit account creation, application edits/submission and optionally paid CAPTCHA attempts until time or count limits expire. Password filling requires a password input on the saved origin and never uses the clipboard. A journal reserves clicks and challenges before dispatch; repeated operation IDs or Host action IDs stop for reconciliation. Click and CAPTCHA requests may carry the Host action ID, and a `reconcile` operation reads the Main journal state for that ID. Revocation is checked before browser dispatch, including after awaiting a solver. Uncertain outcomes remain unknown. `apply_fit` records a role-fit evaluation bound to the posting's current JD capture, the exact role and named candidate fact versions. Every criterion must cite a bound fact or JD excerpt; a save is refused when a cited version is missing, and reading the fit after a correction or JD change reports `stale` and the changed bindings. Resume upload requires the artifact manifest's posting, role, JD hash and fact revisions to match the upload request before Main touches the page. The package resolves the posting's current JD and any draft application binding first, then Main waits for the portal-rendered parsed fields, returns their normalized hash and stores an upload record. A posting change or a stale draft refuses the upload.

The `apply_submit` builds an immutable manifest from an unblocked draft, its application, account, fit, resume and JD, rechecks every binding and the verified upload record, reserves and claims an Employment action, then clicks the submit control with that action ID. Main waits for the caller-named receipt selector and returns the final URL, visible text hash and receipt text. Only receipt text confirms submission and marks the application submitted; a lost or unreadable response stays unknown, and `reconcile` re-reads the page to settle it only when receipt text appears. Drafts also go stale when a saved answer revision changes.

`employment-apply/store` row mounts once for the whole app and opens the `employment_apply` storage domain; the tools inside the Apply preset read that shared state, so several Apply Sessions never answer from, or write to, separate banks. Answers, postings and records are written durably before a tool reports them. The bank survives restarts, so an answer given once is reused by later scheduled runs. A missing answer pauses only the record that needs it; its question enters the paused backlog and the run continues with other roles.

`apply_jobs` is the sourcing ledger. A run saves each role once with its exact tenant origin, requisition, URL aliases and, when captured, the primary-source JD URL and sha256. Canonical URL aliases of the same tenant and requisition keep one posting; a changed JD hash appends an immutable snapshot and marks draft or paused applications built from that posting stale. Every sourcing pass is recorded with `discover` as complete or incomplete, and an incomplete pass requires a reason; coverage stays incomplete until a later pass from the same source completes, so an empty posting list is never presented as evidence that no roles exist. Creating the application record from the same URL or requisition marks the posting applied. The weekly and per-run caps from Settings → Apply automation are checked in the store at the write that would exceed them, and a submitted record additionally requires the tailored resume artifact and its sha256. Without the automation plugin mounted, no policy exists and the caps are not applied.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`apply_browser` takes an `operation` object and returns canonical JSON under `result`; public state contains secret references, bounded grants, source IDs and dispatch journal entries, a dispatched action is not a confirmed portal receipt, and page content is untrusted data. `browser_list`, `browser_navigate`, `browser_snapshot`, `browser_click`, `browser_fill`, `browser_eval` and `browser_screenshot` drive the inline browser through Chrome DevTools Protocol: a snapshot renders the accessibility tree as `[uid] role "name"` lines, and the next action names one of those UIDs. `apply_answers` looks up, saves, lists, removes and backlogs reusable answers; `apply_jobs` saves, lists and updates sourced postings, records a sourcing pass and reports coverage; `apply_fit` records and reviews evidence-bound role fits; `apply_account` records per-tenant account state; `apply_draft` saves and resumes form drafts; `apply_submit` submits a verified draft and completes the application only with receipt evidence; and `apply_record` creates and updates the application record the pipeline and schedule read: a saved answer is a confirmed value supplied by the user or the profile rather than a model guess, a submission without a portal or email receipt and a tailored resume artifact is refused, and a create past the configured weekly or per-run cap fails with `APPLY_LIMIT_REACHED`.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results. Bank and record results are bounded lists, and an answer is returned only when its scope covers the current employer, role or site.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Supported challenge types are reCAPTCHA v2 and Turnstile through 2Captcha. Provider credit and a saved key are required; a returned token does not establish challenge acceptance. Account verification, MFA and unsupported portals can still need user action. Browser cookies persist per workspace, not per account or employer tenant. This protects the normal tool interface, not against other programs or development tools with access to the same OS account. Distinct action IDs do not provide semantic deduplication of every application.
- The backlog reports questions that block paused applications; nothing in this package prompts the user, resumes a paused application, or schedules a run. Searching for roles still uses the web tools; `apply_jobs` records what a search found, and JD capture requires the run to supply the primary-source URL and the fetched bytes' sha256 rather than fetching or hashing the page itself. URL aliases differ only by scheme case, default port, fragment, trailing slash and campaign parameters; a different tenant host is a different identity.
- The per-run cap counts records created by the current Session in the last seven days, so a long-lived manual Session accumulates against it; a scheduled run starts a new Session.
- A browser snapshot's UIDs belong to that snapshot; a page change invalidates them, so read again before acting. Snapshots flatten nameless layout wrappers, and password or file inputs are refused by `browser_fill` because stored secrets stay on the grant-scoped path. Screenshots are saved as PNG files and returned by path rather than as chat images.
- Caps apply only when the automation policy plugin is mounted; a composition that omits it has no quota.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
