# Career Harness implementation progress

Tracking the [implementation plan](IMPLEMENTATION-PLAN.md) against the [diagram](../../diagrams/careerops-final-design.excalidraw) and [diagram-to-implementation mapping](diagram-to-implementation.json). Planning baseline: the audited checkout; this record covers the first vertical slice only.

## Status summary

| Phase | Status | Live verification |
| --- | --- | --- |
| 0 — composition and isolation | Implemented and fixture-verified | None; no live account or portal |
| 1 — shared main memory and logged context | Implemented and fixture-verified | None |
| 2 — durable actions, grants and recovery | Implemented: atomic storage, action state, Main journal join, automatic recovery | No live external action |
| 3 — one complete Apply workflow | Complete: slices 3.1–3.4, verified submission, reconciliation and keyless Apply replay | No live portal |
| 4 — Outbound | Complete locally: durable state, action-ledger send seam, reconciliation, recovery, production AgentMail/Gmail send and bounded inbound polling adapters, durable cursor/dedupe and Mail preferences UI | No live mailbox; see [live-validation checklist](../../../employment/tools/LIVE-VALIDATION.md) |
| 5 — Interview service | Complete for the planned local scope: preparations/imports, practice and rubric state, episodic selector, context drawer and keyless Interview replay | None |
| 6 — integration scaffolding and pre-realtime readiness | Slices 6.1–6.7 complete locally: provider sign-in/Ollama, document and productivity tools, Interview media analysis, connector and settings UI, browser imports, dispatch quotas with UTC-week copy, bounded Schedule recovery wakeups, reconcile hardening, durable notifications with acknowledgement/dedupe, independent Brave Search beside DeepSeek with incomplete-coverage reporting, hardened read-only connector admission and credential setup docs, account/origin browser ownership, deterministic reply classification with optional rubric-versioned judge, Schedule follow-ups with cancellation, cross-campaign suppression and bounded read-only inbound polling, plus credential/live-validation checklist and refreshed records. Four keyless replays green | No live account or provider; see [live-validation checklist](../../../employment/tools/LIVE-VALIDATION.md) |
| 7 — realtime Interview | Complete locally: provider-agnostic scaffolding plus shipped Gemini Live and OpenAI Realtime adapters, ephemeral credential issuance, Host caps, Live interview preferences UI and env-gated live tests | Live credentials, audio transport and billing remain external; see [live-validation checklist](../../../employment/tools/LIVE-VALIDATION.md) |
| 8 — evaluation and releases | Complete locally: evaluation package with run manifests, cost/telemetry disclosure, deterministic suites, live semantic judge adapter, failed-case replay, held-out release gates, release artifacts and paired stock-DSH benchmark; CAPTCHA monetary spend reservation/settlement and local solver seam; runnable live-check and release-check scripts, Schedule service check, packaging/disabled-state/secret checklist and safeStorage tests | No live judge/model credentials, signed/notarized package or live portal outcomes; real hiring outcomes remain external |

## Recorded product decisions

User decisions recorded 15–16 December 2026 (full list in [implementation plan §2.1](IMPLEMENTATION-PLAN.md#21-recorded-product-decisions)):

- The existing inline in-harness browser (Electron sidebar webview driven by Main over CDP) is the single Employment browser runtime; Playwright is test-only and no external browser process or fallback provider is planned.
- AgentMail and Gmail can both send when connected by the user; AgentMail is the recommended default dedicated job-application mailbox so deliverables/receipts route to the user's account email, and Gmail gains send scopes only when the user connects it for sending.
- Brave Search is the first independent search adapter (Firecrawl optional later); reply classification is deterministic rules first with an optional versioned model judge behind recorded evidence/rubric.
- Phase 7 ships no fake realtime provider: provider-agnostic lifecycle and built-in Gemini Live (first) and OpenAI gpt-realtime-2.1/mini (second, WebSocket) adapters are tested through boundary doubles; xAI remains optional (gpt-live-1.1 not first because of two-system billing).
- Phase 8 configures judge model/key through settings, requires 100% pass on deterministic hard checks, and compares semantic quality to recorded versioned baselines.
- Notifications: in-app default, desktop opt-in via Electron Main when unfocused (browser fallback), global and per-kind mute, durable acknowledge, local-only fade skip.
- Browser isolation (6.5): tab leases bound to task + session + account; persistent partitions keyed by account + origin.

## Phase 0 — composition and isolation

Diagram: `mode`, `policy`, both agent-loop boxes.

Implemented:

- `packages/experimental/employment-policy` defines one capability manifest per durable preset (`apply`, `outbound`, `interviewing`). Each manifest names its exact tool catalog, whether read-only connected services are admitted, and the structured denial identity.
- The guard runs at dispatch in the preset scope, so dynamically loaded MCP tools and delegated agent scopes hit the same decision.
- `employment-apply-protected` is now a compatibility row delegating to the Apply manifest, so older composed profiles keep working.
- The Apply manifest admits `apply_answers`, `apply_record` and `apply_jobs`, which the scheduled runner names. It still refuses shell, filesystem, unrestricted page evaluation, mutation-capable connected-service operations, delegated agents and unknown tools.
- Interviewing admits only `interview_prepare`, `interview_search`, `interview_import`, `interview_context` and `ask_user_question`. It admits no connector operation.
- Outbound admits shared memory, outreach/research/document tools and read-only connectors; it refuses shell, filesystem, Apply tools, delegated agents and connector mutations.
- Fixed the three Apply tools' argument parsing: their declared parameter schema wraps the operation object, but their handlers parsed the top level directly. The new tool test dispatches the real tools through the protected guard.
- Employment composition mounts `employment-memory-store` and `employment-interview-store` once at composition level and gives each preset its policy and scoped tools.
- A Loader-mounted preset test composes the shipped `preset-apply` and `preset-interviewing` rows with the real stores, dispatches `memory_fact`, and proves a tool registered after composition is denied.
- A separate application smoke boots the real `dsh --profile headless` process with the Employment stores and policy over a mock model.

Checks:

```sh
corepack pnpm exec vitest run \
  packages/experimental/employment-policy/tests/policy.spec.ts \
  packages/experimental/employment-apply-protected/tests/guard.spec.ts \
  packages/experimental/employment-apply/tests/tools.spec.ts \
  packages/experimental/employment-apply/tests/account-draft.spec.ts \
  packages/experimental/employment-apply/tests/submission.spec.ts \
  packages/experimental/employment-resume/tests/worker.spec.ts \
  packages/experimental/employment-resume/tests/tool.spec.ts \
  packages/experimental/employment-outbound/tests \
  packages/bundle/employment/tests/composition.spec.ts
```

- Policy: 4 tests. Apply, Interviewing and Outbound dispatch their manifests; a tool registered after composition is denied; a child scope inherits the Interviewing denial; an unscoped context remains unrestricted.
- Legacy guard: 1 test, unchanged behavior through the compatibility row.
- Apply tools: 1 test covering answer put/find, posting save, application create/get through the real store and guard.
- Composition: 4 tests reading the shipped `cordis.patch.yml`, parsing each policy row with its Loader schema, checking the scheduled-runner tool set against the Apply manifest, and asserting Interviewing has no main-harness tool row.
- Booted preset: 2 tests mounting the shipped preset rows through Loader with the real stores; Apply exposes memory/ledger tools and denies a late tool, while Interviewing has no main-memory writer or Apply tool.
- Application boot: 1 test starting the real headless application with the Employment stores and policy.

Not verified: a booted desktop window, a real scheduled run, a live portal, and any connected account. The preset rows are booted through Loader in-process, not inside the Electron renderer.

## Phase 1 — shared main memory and logged context

Diagram: `playbooks`, `facts`, `events`, `context`, `review`.

Implemented:

- `packages/experimental/employment-memory` owns the `employment_memory` domain: candidates, versioned facts, companies, roles, earlier role revisions and artifacts.
- Corrections append a fact version and mark the previous one `supersededBy`; history remains readable. Model proposals are always `unconfirmed` with `model_derived` quality, create a distinct logical fact when no id is given, and cannot replace a confirmed fact. `MemoryCore.confirmFact` is the trusted promotion path and is not a model tool.
- Answer-bank assertions enter with `answer_bank` source and `unverified` quality.
- Roles match only by exact requisition or canonical URL inside an employer. A changed job description appends a role revision and keeps the earlier one.
- The composition-level `memoryStore` is the single owner of the `employment_memory` domain.
- `memory_context` assembles a bounded manifest with fact versions, exact role revision, job-description excerpt, company revision, omitted count and a canonical content hash. The tool result is the logged record of what entered the request; replay reads it instead of today's records.
- Concurrent corrections are serialized per logical fact, company and role identity within the Host process, so two writers cannot allocate the same version. `MemoryCore.artifactStaleness` reports whether a bound artifact became stale after a correction, but no production Apply/resume consumer enforces that result yet.
- Default context excludes both `derived` status and `model_derived` source quality. Interview selection excludes them unconditionally. A role-scoped manifest derives the employer from the role and applies that employer to the fact filter.

Checks: `packages/experimental/employment-memory/tests/memory.spec.ts` and `tests/tools.spec.ts`, 17 tests covering concurrent corrections, the proposal/confirmation race, concurrent employer updates by id and name, history, supersession, proposal/confirmation separation, model-derivation exclusion, role-employer scoping, answer-bank quality, cold restart, exact role matching and revision history, context bounds and hash changes, staleness, selector scope/private/other-role behavior, and the real tools' refusal to replace a confirmed fact.

Not verified: UI evidence review, contexts built by a real model request, and mixed-record atomic writes.

## Memory intake loop (Apply profile gap closure)

- `memory_fact` now supports `record_answer`: it verifies a prior `ask_user_question` call ID in the session log and a verbatim quote from the logged answer, then stores the fact as confirmed with user source/evidence.
- `record_document` stores a fact quoted from a user-supplied resume or artifact as confirmed with primary source evidence.
- Model proposals remain unconfirmed/model-derived and stay out of default context.
- The scheduled Apply prompt now starts with `memory_context`, asks the smallest set of gap questions, records answers/documents, and blocks instead of inventing facts when a resume is missing.
- Tests: `packages/experimental/employment-memory/tests/tools.spec.ts` covers verified answer intake, fabricated-quote refusal, document intake, and both facts appearing in the next context manifest.

## Phase 2 — durable actions, grants and recovery

Diagram: `policy`, `verify`, `events`, `review`.

Implemented:

- The storage contract now has `KvUnit.applyMutation`: exact-value conditions and multi-record puts/deletes applied in one atomic step. SQLite uses `BEGIN IMMEDIATE`; the JSON single-document layout publishes one document with rollback on failure; the JSON per-record layout omits the method, and the domain rejects it with `unsupported-mutation` instead of applying partial writes.
- `Domain.applyMutation` queues on the domain write chain, applies memory changes and emits events only after the backend resolves durability. A failed backend write leaves the readable state unchanged.
- Added `packages/experimental/employment-actions` with durable intents, attempts, budgets, outbox and idempotency records.
- `reserve` writes the intent, budget reservation, outbox record and business idempotency key in one conditional mutation. Competing reservations cannot exceed the cap; a repeated key returns the existing intent.
- `claim` assigns a lease and monotonic fencing token. An expired lease can be reclaimed; settlement from the older worker is refused.
- `settle` records confirmed, failed or unknown. Confirmed/failed release the reservation and remove the outbox; unknown keeps both and blocks a new claim.
- `reconcile` resolves an unknown action into confirmed or failed with provider evidence. Confirmed outcomes require a provider identity or receipt.
- The Employment composition mounts `employment-actions-store` once at composition level.
- Count budgets accept `null` as explicitly uncapped while still supporting reserved/confirmed counters.
- The Main protocol accepts a Host `actionId` on click and CAPTCHA dispatch, stores it in the Main journal, rejects a repeated Host action ID for reconciliation, and exposes a `reconcile` query returning `missing`, `reserved`, `dispatched` or `unknown`.
- The Main broker rechecks the grant origin/purpose and revocation immediately before executing page work; an expired or revoked grant refuses the click before dispatch.
- `saveCheckpoint` persists task phase, blocked reason and unblock condition. `recoverableActions` lists unknown actions and expired dispatch leases. `ActionController` asks Main to cancel each recoverable action: Main durably records a cancellation tombstone, refuses a later dispatch with that action ID, and only then may Host release the reservation. A dispatched or unknown journal entry remains in doubt.
- The delayed-dispatch acceptance test waits for a lease to expire, recovers the action, resumes the delayed request and verifies zero effects, released capacity and a cancelled Main journal.
- `ActionRuntime` refuses an action whose task checkpoint is blocked, then claims, executes and settles one action; a thrown dispatch settles unknown and consults the journal before returning.
- `employment-apply/journal` attaches the Main journal reader to the action service, runs recovery at startup and on a configurable interval, and logs contained recovery failures.
- The Employment composition mounts the action store and journal adapter once; the real headless boot includes both.

Acceptance evidence:

- Two competing reservations for a cap of one: exactly one succeeds; the budget, intent and outbox counts stay at one.
- An injected backend failure during reservation leaves no intent, budget reservation, outbox record or idempotency key.
- An injected backend failure during settlement leaves the intent dispatched, the budget reserved and the attempt/outbox unchanged.
- A duplicate idempotency key returns the existing action without a second reservation.
- A stale worker cannot settle after a newer claim; the newer attempt can settle.
- Unknown outcomes retain the reservation and outbox; reconciliation releases them.

Not implemented yet: scheduler-delivered recovery reports, action tools, and the full Apply workflow. Recovery currently runs at startup and on a timer rather than as a task-controller job.

### Phase 2 failure gate

The focused gate exercises the real Main queue, persisted vault and Host action store:

- delayed dispatch after recovery cancellation → Main refuses the action ID with zero effects;
- dispatch admitted before cancellation → journal stays `dispatched` and the action remains uncertain with no retry;
- restart after acceptance → the journal remains `dispatched` and a repeated submission is refused;
- two workers racing one Host action ID → one effect only;
- grant revocation while work waits in the Main queue → the waiting dispatch is refused;
- failed journal write during reservation → journal and grant usage roll back together;
- blocked task → only that task’s action is refused;
- a seeded randomized sequence of reserve, claim, timeout, cancellation, settlement and recovery checks: capacity equals held intents, unknown outcomes retain capacity, cancelled IDs never dispatch or confirm, confirmed outcomes carry evidence, and failed outcomes leave no outbox.

Main marks dispatch admitted before touching the page, so cancellation can no longer race an executing page effect. `settle` refuses a cancelled journal entry, and recovery releases capacity only after Main writes a cancellation tombstone.

### Phase 3 slice 3.1 — exact role identity and JD evidence

Implemented in `employment-apply`:

- A posting now carries immutable `jdSnapshots` (primary-source URL, sha256, capture time, optional title and source), canonical `aliases`, and `jdChangedAt`. The `employment_apply` domain moved to version 2 with version-1 compatibility; older postings read with empty aliases and snapshots.
- `savePosting` canonicalizes scheme case, default ports, fragments, trailing slashes and campaign parameters. A requisition match wins; URL and explicit aliases merge only when they do not contradict a recorded requisition, so two requisitions on one tenant stay distinct. An alias or JD URL outside the posting origin is refused.
- Application deduplication uses the resolved posting identity, with the canonical URL as the fallback: another URL alias of one posting is refused, while distinct requisitions that share one URL remain separate roles and each can create a record.
- `savePosting` and `createApplication` run through the same per-core write chain as accounts and drafts. Concurrent saves for one requisition leave one posting, one application and one rejection rather than two rows.
- A JD capture whose sha256 differs from the latest one appends a snapshot instead of overwriting. The first capture is new evidence; a replacement sets `jdChanged` and marks draft or paused applications from that posting with `staleReason: 'jd-changed'`, preserving the JD hash they were created against. Submitted records are not rewritten. A retry reconciles remaining marks, and a JD restored to the record's captured hash clears the flag; `isApplicationStale` also derives the comparison from `postingJdSha256`.
- New `discover` and `coverage` operations record each sourcing pass. An incomplete pass requires a reason, unknown posting IDs are refused, and coverage stays incomplete until the same source records a later complete pass. `list` returns coverage with the postings, so an empty list is never presented as proof that no roles exist.
- The model-facing `apply_jobs` description and schema now name aliases, JD capture, discovery and coverage.

Checks: `packages/experimental/employment-apply/tests/postings.spec.ts` (11 tests over the real domain, including restart, JD restoration, a version-1 reopen, alias deduplication and shared-URL requisitions) and the extended `tests/tools.spec.ts` through the protected guard. Gate outcomes: aliases resolve to one tenant/requisition identity; a changed JD appends a snapshot and stales dependent drafts; a failed discovery records incomplete coverage with no “no roles” result.

Limitations of this slice:

- JD capture requires the caller to supply the primary-source URL and the fetched bytes' sha256; this package does not fetch or hash the page.
- Staleness currently marks draft and paused application records. Fit, resume and form-draft records arrive in slices 3.2–3.3 and must consume `postingJdSha256` to receive the same mark.
- Coverage is keyed by the run's source string; recording a pass is the caller's responsibility, so no automatic search integration exists yet.

### Phase 3 slice 3.2 — fit evidence and resume binding

Implemented across `employment-apply`, Main and `employment-resume`:

- The `employment_apply` domain moved to version 4 (compatible with 1–3) with `fits` and `uploads` tables. A fit binds a posting, optional role, the posting's current JD snapshot hash, exact fact revisions, a rubric version and criteria.
- `apply_jobs save` retains optional primary-source JD text with each snapshot. `apply_fit` refuses a fit without evidence: every criterion must carry at least one fact ID or JD excerpt, every cited fact ID must appear in the bound revisions, every bound fact version must exist in main memory, and every JD excerpt must be a normalized substring of the retained JD text. Criteria copy their evidence; model prose alone cannot enter a fit.
- Reading a fit recomputes staleness. A changed posting JD or a fact version that moved or disappeared reports `stale` with each changed binding; no fit record is silently rewritten.
- `resume_tailor` now requires the exact posting, role, JD capture hash and fact versions. The parser validates them, the worker hashes them into the artifact identity and writes a `binding` manifest, and `resume_verify` refuses an artifact without one or with a different binding. A registered-tool test drives the real worker and asserts the manifest matches the tool request.
- Before Main is called, upload resolves the posting, requires its current JD hash, rejects a stale draft application binding, and compares every fact revision with current main memory. Main then requires the same posting, role, JD hash and fact revisions in the artifact manifest, refusing an unbound or mismatched artifact with `APPLY_RESUME_BINDING_MISMATCH`.
- Main waits for the caller-named portal-parsed field element after attaching the file, normalizes its rendered text, returns its hash and rejects a page that never renders fields. The Apply tool persists the observed fields in an `uploads` record; a wrong rendered value produces a different hash rather than being treated as the bound artifact.
- The Apply capability manifest admits `apply_fit`.

Checks: the extended `packages/experimental/employment-apply/tests/tools.spec.ts` fit test over real memory and Apply stores, including fabricated-quote, corrected-fact and old-artifact-after-JD-change refusals; `packages/experimental/employment-apply/tests/postings.spec.ts` upload persistence and restart; `packages/experimental/employment-resume/tests/worker.spec.ts` and `tests/tool.spec.ts` for the required binding and registered-tool/worker agreement; and `apps/desktop/tests/employment-phase2-gate.spec.ts` for matching, mismatched-role/JD/fact and delayed or incorrect parsed fields. Gate outcomes: corrected facts and changed JD evidence invalidate the fit; a fabricated excerpt is refused; an artifact without the manifest is refused; an old artifact plus old JD cannot upload after the posting changes; a stale application draft refuses upload; parsed fields are normalized, hashed and persisted.

Limitations of this slice:

- JD excerpts are validated against retained posting text, but a posting without retained text cannot support excerpt evidence.
- A fit is not recomputed automatically; callers must read it again after corrections.
- Resume fact revisions and the posting JD are checked at upload. There is no scheduled re-verification of already uploaded files.
- Portal-parsed text proves what the page rendered, not employer acceptance; submission receipts remain in slice 3.4.

### Phase 3 slice 3.3 — account access and saved form drafts

Implemented in `employment-apply`:

- The `employment_apply` domain moved to version 5 (compatible with 1–4) with `accounts` and `drafts` tables.
- `apply_account` keeps one account record per exact tenant origin. Core writes are serialized and keyed by tenant, so concurrent saves leave one row: `unknown`, `existing`, `created` or `needs_user`, with only a Main credential reference, an optional verification-message reference and a reason. A `needs_user` state requires a reason; a later observation updates the same tenant row.
- `apply_draft` saves a form draft bound to the posting's current JD capture. Core writes are serialized and keyed by posting, so concurrent saves leave one current draft and a monotonic form revision. The core validates bound fact versions, the exact role and the account tenant before writing, and rechecks facts on resume, so callers outside the tool cannot skip those decisions. the resume artifact id and hash, the exact fact revisions and answer IDs used, a normalized field inventory with value hashes, and a monotonic form revision. One current draft exists per posting.
- Unanswered questions set `status: blocked` with an optional blocker and unblock condition without affecting any other posting's draft. Saving again increments the form revision.
- `resume` returns a draft only when the posting JD still matches, the form revision matches and any supplied resume hash matches. A changed posting JD, superseded fact or changed form revision reports stale or refuses before refilling.
- The Apply capability manifest admits `apply_account` and `apply_draft`, and both Apply and Outbound admit the mounted goal tools (`get_goal`, `create_goal`, `update_goal`).

Checks: `packages/experimental/employment-apply/tests/account-draft.spec.ts` (7 tests over the real domain, including canonical tenant origin across restart, field-inventory normalization, invalid bindings, restart content and JD change) and the extended `tests/tools.spec.ts` through the protected guard with real memory, covering tool-level tenant keying, `needs_user` without a reason, unknown fact versions or roles, a foreign-tenant account and a blocked resume. `packages/experimental/employment-policy/tests/policy.spec.ts` names the three admitted Apply tools, and `apps/desktop/tests/employment-phase2-gate.spec.ts` adds the mid-form revocation gate over the real Main broker, persisted vault and Apply domain. Gate outcomes: one account per canonical tenant; a draft survives restart with its facts, answers and field inventory; an old form revision or resume hash is refused; only the blocked draft is blocked; a corrected fact or changed JD reports stale and refuses resume; a revoked grant refuses the next fill without changing the saved draft.

Limitations of this slice:

- Account state is caller-reported metadata. Automatic existing-account probing and verification-message correlation remain caller-driven through the browser and read-only connector tools.
- A draft stores hashes, answer IDs and references, not field values; filling and uploading still run through `apply_browser`.
- Drafts do not yet name a tailoring playbook version. The brainstormed versioned playbook and run journal are deferred to Phase 8 so automatic learning does not precede outcome evidence.
- Submission, receipt evidence and final application completion remain slice 3.4.

3.4 entry conditions, recorded before implementation:

- Verify a draft's resume artifact against the worker manifest rather than trusting the caller-supplied id and hash.
- Add answer-bank revisions (or an equivalent content hash) so an edited answer stales the draft instead of leaving identical answer IDs valid.
- Constrain account transitions: probe before `created`, and require a credential reference or an explicit SSO note for `existing`.
- Link a blocked draft to the employment-actions task/checkpoint so the runner, not only the draft table, sees it.
- Record the Apply-preset keyless scenario. Done: `snapshots/session/employment-apply/` records the Apply preset through the pi-ai `openai` route and replays with no provider key set. The replay harness layers a placeholder `OPENAI_API_KEY` beside the existing DeepSeek one so the recorded route can be prepared.
- Reconcile or explicitly accept pre-fix duplicate account/draft rows before importing real data. The new keys update the first matching row but do not merge earlier duplicates; no production data exists yet.

### Phase 3 slice 3.4 — verified submission and receipt (partial)

Implemented in `employment-apply` and Electron Main:

- The `employment_apply` domain moved to version 6 (compatible with 1–5) with a `submissions` table.
- `prepareSubmission` reuses `resumeDraft` for facts, role, blocked state, JD, form revision, answer revisions and resume hash, then requires the equal application, account, fit, posting JD, resume binding, answers and field hash, plus a portal upload record for the same posting, JD and artifact hash. A repeated idempotency key returns the existing manifest.
- Drafts store answer revisions and go stale when an answer is edited. Accounts enforce legal transitions: `created` cannot follow `existing`/`created`, created accounts require a credential reference, and existing accounts require a password reference or an SSO note.
- A draft carrying a task ID writes an employment-actions checkpoint: blocked for unanswered questions, active when cleared, completed when a submission confirms.
- Startup reconciliation collapses legacy duplicate account rows (keeping the newest per tenant and repointing drafts) and draft rows (keeping the highest form revision and repointing submissions).
- A submission manifest records the application, draft, fit, posting, account, JD, resume artifact and hash, fact revisions, answers, form revision, field hash and idempotency key.
- `apply_submit` reserves and claims an Employment action, marks the submission dispatched with the Main action ID, and clicks the submit control carrying that action ID. The Main journal ID is recorded only after the click returns; it is never fabricated on the unknown path.
- Main captures post-click evidence when requested: final URL, title, normalized visible text, text hash, receipt selector text and capture time.
- Only portal receipt text confirms the submission. Confirmation settles the action and marks the application `submitted` with the receipt evidence and resume binding; the portal receipt text, not the internal journal ID, is the receipt evidence.
- `reconcile` reads the current page through the Main evidence operation. With receipt text it confirms the unknown action and application; without it the submission stays unknown with the new evidence. A missing receipt after a click leaves the submission dispatched, and a thrown dispatch leaves it unknown with the application still a draft.

Checks: `packages/experimental/employment-apply/tests/submission.spec.ts` (manifest idempotency, verified-upload requirement, receipt-bound completion, altered evidence refusal, unknown outcome, stale fit), `account-draft.spec.ts` (answer revision staleness, account transitions), the tool suite (reconcile routing, task checkpoint), and the Main gate (click and standalone receipt evidence). Gate outcomes: one manifest per key; an unuploaded or unverified artifact is refused; confirmation without receipt text or with an altered text hash is refused; unknown leaves the application incomplete; a changed posting JD or edited answer refuses resume.

Additional verification:

- `snapshots/session/employment-apply/` now mounts the Apply preset, records the Apply tool calls, and replays keylessly; it pins every `apply_*` model-visible schema and the protected-tool denial.
- Live portal, account and receipt behavior are not exercised; the Main gate uses a loopback fake page.

## Phase 4 — Outbound on shared memory (first slice)

Implemented `packages/experimental/employment-outbound`:

- Durable `employment_outbound` domain with contacts, suppressions, messages and threads.
- Addresses normalize to lower case; one contact exists per address, preserving the first identity.
- Suppressing an address blocks drafting and closes its open threads.
- Message drafts bind a contact and optional role/company/thread, store a body hash and increment a revision on every edit. Sent messages remain immutable for a future provider adapter.
- Provider threads link by provider identity; suppressed contacts cannot gain a new open thread.
- `outbound_send` reserves and claims an Employment action, rechecks suppression immediately before dispatch, and delegates to an optional `outboundProvider` adapter. Provider acceptance stores message/thread identities; an ambiguous response stays `unknown` with the action identity. `reconcile` takes the local message and provider identity, verifies the provider's recipient and body hash against the message, settles the action confirmed or failed before writing the terminal message, and releases budget/outbox; replies and text land on the linked thread. `recoverOutbound` runs at startup and on a configured interval to repair terminal-message/in-doubt-action divergence and ask the adapter for acceptance when a receipt was lost.
- `outbound_contact`, `outbound_message` and `outbound_thread` are mounted in the Outbound preset; the store is composition-level.

Checks: `packages/experimental/employment-outbound/tests/outbound.spec.ts` (contact identity, suppression, revisions, restart), `tests/tools.spec.ts` through the protected Outbound policy including fake-provider send, dispatch-time suppression, lost-receipt reconciliation, rejected-lookup failure, idempotent double reconcile, budget release and startup recovery and the Loader-booted shipped `preset-outbound` row in `packages/bundle/employment/tests/preset-composition.spec.ts` with a late-tool denial.

Not implemented yet: a production provider adapter and live-account tests, reply classification, follow-up cancellation, cross-campaign suppression, and calendar invitations. The send/reconcile seam is tested with a fake adapter. Address normalization is lowercase/trim only, and suppression remains local to this domain rather than synchronized with provider-side blocks or cross-campaign suppression; both are recorded as limitations. `snapshots/session/employment-outbound` records the Outbound preset and replays keylessly, pinning `outbound_contact`, `outbound_message`, `outbound_thread` and `outbound_send`.

## Phase 5 (slice) — Interview preparation and one-way imports

Diagram: `selector`, `provided`, `import`, `interview-context`, `interview-policy`.

Implemented:

- `employment-interview/store` owns `employment_interview`: preparation scopes and immutable import snapshots. It opens once for the process.
- A preparation names at most one exact role and employer, admitted fact categories and an observation window; starting a new preparation closes the previous active one.
- `interview_search` reads only current standard-confidentiality facts inside the scope through `MemorySelector`, which has no write method.
- `interview_import` appends a snapshot with source identity, version and content. Repeat imports of the same source version return the existing snapshot. A later correction marks it stale without rewriting it; refresh appends a new snapshot.
- `interview_context` returns the preparation and each import's `stale` and `inScope` flags.
- Practice data cannot flow into main memory: there is no write route from the Interview store to `employment-memory`, main retrieval never reads the Interview domain, and the Interviewing manifest denies `memory_*` tools.

Checks: `packages/experimental/employment-interview/tests/practice.spec.ts`, 3 tests booting the real stores and tools: scoped import, staleness after correction, refresh, no added main-memory facts, scope narrowing, and refusal of an out-of-scope import.

Not verified: a rendered context drawer, practice/rubric persistence, and episodic history imports.

### Phase 5 remainder — practice and rubric persistence

- `employment_interview` moved to version 2 with `practices`, `practice_answers` and `rubric_results` tables.
- `interview_practice` starts a session linked to preparation, DSH Session, role and employer; answers carry optional transcript/recording references and revisions; active sessions close on restart or explicit completion.
- `interview_rubric` stores append-only evidence-linked results requiring an answer or literal evidence quote, and reports progress counts by verdict; main memory is never written.
- Interviewing capability manifest admits `interview_practice` and `interview_rubric`.

### Phase 5 remainder — episodic selector and context drawer

- The preparation selector now exposes scoped episodic records: submitted resume versions from memory artifacts and confirmed Apply submissions, and selected sent Outbound messages with the latest thread reply. Drafts, failed sends, suppressed contacts, credentials and unrelated messages stay hidden.
- `ImportedContent` adds immutable `resume` and `correspondence` snapshots, validated by the Interview domain schema. Scope narrowing hides future retrieval, a later correspondence reply marks its snapshot stale, and refresh appends a new snapshot.
- `interview_search` returns bounded episodes beside facts; `interview_import` imports resume and correspondence snapshots by source identity and version.
- `InterviewStore` exposes the active preparation and import views through an Interview Remote; the Interviewing Session panel renders a context drawer with kind, title, summary, freshness and scope status.
- Suppression blocks future outreach only: drafts and failed sends stay hidden, while previously sent correspondence remains searchable and importable after a contact opts out. Unbound resumes and correspondence count as general, matching fact selection, so they stay visible inside a role or employer preparation.
- `snapshots/session/employment-interview/` records the Interviewing composition over the OpenAI route and replays keylessly, pinning all seven Interview tool schemas (including `interview_analyze`) plus the `InterviewCapabilityDenied` denial text.
- Checks: `practice.spec.ts` covers resume/correspondence selection, import, reply staleness, refresh, drawer projection, suppression history, unbound records, an invalid draft import and out-of-scope refusal; `context.client.spec.tsx` covers drawer rendering, loading/empty/failure states and controller refresh failures. The new `employment-interview` snapshot scenario replays keylessly at committed HEAD.


## Phase 6.1 — integration scaffolding landed

Landed in six reviewable slices: connectors and LinkedIn sign-in, provider sign-in and Ollama, document/productivity tools and resume import, Interview media analysis, settings workspace/browser controls/home preset, and catalogs/integration gates.

- Provider sign-in is generic for installed OAuth routes, the models UI uses one Connect flow with an API-key fallback, and the built-in keyless `ollama` route discovers local models from `/api/tags`.
- Apply and Outbound admit the document, spreadsheet, presentation, report and OCR tools; the memory fixture pins their schemas. The Apply fixture also pins `resume_import`, `resume_inspect`, `resume_tailor`, `resume_verify` and `resume_preview` beside the document tools. Interviewing pins `interview_analyze` beside the six practice tools.
- The connector catalogue, LinkedIn/Unipile authorization fixture, settings workspace, browser password import/login fill/interruption classification and interview room UI are committed.
- The notices gate records the narrowly scoped MuPDF AGPL use in the private document editing worker; package manifests publish their third-party notices.
- The former compiler outputs under `employment-actions/src`, the stale catalogs and the unclassified `integrationSignIn` endpoint are gone.

Verification on Node 24.22.3:

```sh
pnpm run typecheck
pnpm run build
pnpm run doc-sync
pnpm run constraints
pnpm run verify-client-ui-i18n
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t employment-
corepack pnpm exec vitest run --config vitest.web.config.ts \
  apps/web/tests/settings-workspace.e2e.ts apps/web/tests/plugins-catalogue.e2e.ts \
  apps/web/tests/document-edit.e2e.ts apps/web/tests/interview-media.e2e.ts \
  apps/web/tests/interview-meet.e2e.ts apps/web/tests/linkedin-connection.e2e.ts
```

Result: typecheck includes Host Typert, host and client compilers and both aggregate checks; `build` reports all 10 gates passing and records 454 client artifacts; `doc-sync` reports 43 of 43 gates passing; `constraints` and the client UI i18n gate pass; all four keyless preset replays pass; the new Web scenarios pass. The full keyless snapshot suite passes 327 tests with 2 skipped. One concurrent Employment run had one failure in the Apply package that did not reproduce in repeated isolated or parallel runs (45 of 45 passed); if it recurs, capture the failing test name and assertion and treat the repeat as a blocker.

Not verified: a booted desktop application, a live portal, a connected account, an external send, a real scheduled run or any paid provider.

## Phase 6.2 — dispatch quotas, scheduled instruction and recovery wakeups

Implemented across `employment-actions`, `employment-apply`, `employment-outbound` and `employment-automation`:

- The `employment_actions` domain moved to version 2 (compatible with version 1) with attempt-limited budgets, multi-budget intents and a `wakeups` table. `reserve` checks and increments every named budget in one atomic mutation; counters track attempted actions permanently, active reservations and confirmed actions. `ensureBudget` updates limits without resetting counters, and version 1 records are read with absent optional fields and normalized on their first write.
- Action dispatch is serialized per account without blocking other accounts. Apply submission and CAPTCHA attempts use this serialization and ledger budgets before browser or provider work.
- Apply weekly submission budgets use the UTC Monday week bucket, per-run submission budgets key the executing Session, and CAPTCHA attempts use an attempt-limited UTC week budget. `createApplication` no longer enforces caps and `ApplyLimitError` is removed; the Apply store no longer reads `applyPolicy` on record creation. `apply_browser` reserves the CAPTCHA budget before calling Main or the solver and refuses an exhausted budget before provider spend.
- `apply_submit` revalidates an unconfirmed idempotent manifest against current draft, facts, fit, account, upload and posting bindings; a confirmed key returns the existing submission. A click response without receipt text settles the action unknown and records the submission as dispatched, and `reconcile` accepts both unknown and dispatched submissions, confirming through the action ledger only with receipt text. `apply_submit` also exposes `recover` for the attached Main journal recovery and `checkpoints` for blocked task checkpoints.
- The scheduled Apply instruction is rewritten around the current workflow tools (`apply_jobs`, `apply_account`, `apply_fit`, `resume_import`, `resume_tailor`, `apply_browser`, `apply_answers`, `apply_draft`, `apply_submit`, `memory_context`, `memory_fact`, `ask_user_question`), and the composition test asserts every named Apply/resume/memory tool is admitted by `CAPABILITY_MANIFESTS.apply`.
- `RecoveryWakeup` owns one durable one-shot Schedule task per recovery key, consumes each new delivery once, recreates the wakeup while work remains pending and removes it when recovery clears work. The Apply journal service and the new `@deepseek-ai/dsh-employment-outbound/recovery` service use it; the outbound recovery row is mounted at composition level. Restart consumes an unhandled recorded delivery, and recovery work is triggered by observed action or outbound-message domain changes.
- `outbound_send` rechecks the current message and suppression inside its per-account turn, supports `op: recover`, and uses the same durable Schedule wakeup service.
- Apply and Outbound tool schemas, READMEs, generated catalogs and tool-schema fixtures were updated for the new operations and descriptions.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run \
  packages/bundle/employment/tests/application-boot.spec.ts \
  packages/experimental/employment-actions/tests \
  packages/experimental/employment-apply/tests \
  packages/experimental/employment-outbound/tests \
  packages/experimental/employment-automation/tests \
  packages/bundle/employment/tests/composition.spec.ts \
  packages/bundle/employment/tests/preset-composition.spec.ts
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t employment-
corepack pnpm run build
corepack pnpm run doc-sync
corepack pnpm run constraints
corepack pnpm run verify-client-ui-i18n
```

Result: focused Employment suite passes 18 files and 117 tests, including concurrent per-run and weekly submission-cap refusals, CAPTCHA refusal before any broker request, stale prepared-manifest refusal, dispatched-without-receipt reconciliation, restart reconciliation from a Schedule delivery, version 1 action-domain compatibility, bounded wakeup backoff, and receipt reconciliation of dispatched and previously failed actions; all four Employment keyless snapshots pass; build reports 10 gates passing and 454 client artifacts; `doc-sync` reports 43 of 43 gates; `constraints` and the client UI i18n gate pass.

Review follow-up folded into this phase:

- Weekly submission and CAPTCHA settings copy now says UTC weeks (Monday to Sunday) and matches the UTC Monday bucket implementation; the automation settings comments and README state the same rule.
- `RecoveryWakeup` now doubles the delay for each follow-up wakeup up to `recoveryMaxDelayMs` and stops after `recoveryMaxDeliveries` deliveries per pending episode, persisted in the wakeup record; a new episode starts once pending work clears. Apply journal and Outbound recovery validate both bounds in their `Config` schemas, with bundle defaults explicit.
- `apply_submit reconcile` now confirms a `dispatched` action through its lease owner and fencing token, or turns a previously released `failed` action into `confirmed` with receipt evidence, incrementing the budget's confirmed count; other action states report a clear recovery instruction.
- The Schedule dependency is verified and documented: `@deepseek-ai/dsh-web-app` and `@deepseek-ai/dsh-sdk-app` mount `schedule`, and the Employment desktop deployment layers after Web app; headless compositions without Schedule still run startup recovery once while follow-up wakeups remain inert.

Changed files added or updated in this slice:

- `packages/experimental/employment-actions/{src,tests,README*,package.json,tsconfig.json}` — multi-budget and attempt counters, wakeups, `RecoveryWakeup`, domain version 2 and tests.
- `packages/experimental/employment-apply/{src,tests,README*,tsconfig.host.json}` — `budgets.ts`, ledger-enforced submission and CAPTCHA dispatch, journal wakeups, manifest revalidation, reconcile/recovery operations and tests.
- `packages/experimental/employment-outbound/{src,tests,README*,package.json,tsdown.config.ts}` — `recovery.ts` service, per-account dispatch serialization, `recover` operation, recovery tests and package entry.
- `packages/experimental/employment-automation/{src/runner.ts,tests/runner.spec.ts,README*}` — current workflow prompt and tests.
- `packages/bundle/employment/{cordis.patch.yml,README*,tests}` — outbound recovery row, boot/composition coverage.
- `snapshots/session/employment-{apply,outbound}/tool-schemas.expected.json`, `tsconfig.base.json`, generated catalogs/graphs, and the related scripts/constraint classification.

Not verified: live provider, portal, CAPTCHA spend, mailbox send, or a real scheduled run; the outbound production adapter remains external.

## Phase 6.3 — notifications and user attention

Implemented in new `packages/experimental/employment-notifications` plus producer hooks in Apply, Outbound, Automation and Interview:

- The `employment_notifications` storage domain (version 1) stores one record per deterministic identity derived from the SHA-256 prefix of the business dedupe key. Each notification carries event kind, severity, a structured deep link (`sessionId`, `taskId`, `recordKind`, `recordId`), the channels enabled when it was created, creation time and optional acknowledgement time. A repeated dedupe key returns the stored record with `duplicate: true` and delivers no channel again, even after acknowledgement or restart; acknowledged records remain stored. Acknowledgement keeps the first timestamp and is idempotent.
- `EmploymentNotifications` is a composition-level `TypertRemoteService` and `employmentNotifications` service exposing the `notifications` Remote namespace with `publish`, `list`, `acknowledge` and a coalescing `watch` stream. Its `inApp` and `desktop` config values control delivery; when no channel is enabled, emission writes no record and returns no delivery. The exported `emitNotification` helper lets producers emit when the service is mounted and logs a store failure without changing a completed action's outcome.
- The browser half mounts the generated Remote, mirrors the unacknowledged stream, registers English and Chinese copy through the locale dictionary, and shows one unacknowledged notification at a time in `shell.overlay`. Open acknowledges and navigates to the linked Session when present; Acknowledge clears it durably; a faded toast is skipped locally until the next load. The optional desktop channel uses the browser `Notification` API while permission is already granted.
- Apply emits one deduplicated notification for a saved blocked draft (draft identity and form revision), an exhausted weekly CAPTCHA attempt budget (weekly budget identity) and a submission pending reconciliation (submission and action identity, covering failed dispatch, dispatched-without-receipt and reconcile-without-receipt). Outbound emits for an unknown send awaiting reconciliation (message and action identity). Automation observes the managed Schedule task's latest delivery receipt and emits for each scheduled-run delivery (task and delivered message identity, linking the target Session), including on restart. Interview's browser controller reports completed recordings and stored transcripts through the notification Remote (recording identity plus creation time).
- A keyless fixture at `packages/experimental/employment-notifications/tests/fixtures/notification-payload.json` pins the deterministic payload; service tests cover deduplication, acknowledgement and restart persistence, disabled channels, enabled-channel records and the watch stream; toast client tests cover localized copy and actions; producer tests cover every event kind and its deep link.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run \
  packages/bundle/employment/tests \
  packages/experimental/employment-actions/tests \
  packages/experimental/employment-apply/tests \
  packages/experimental/employment-outbound/tests \
  packages/experimental/employment-automation/tests \
  packages/experimental/employment-interview/tests \
  packages/experimental/employment-memory/tests \
  packages/experimental/employment-policy/tests \
  packages/experimental/employment-notifications/tests
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t employment-
corepack pnpm run build
corepack pnpm run doc-sync
corepack pnpm run constraints
corepack pnpm run verify-client-ui-i18n
```

Result: focused Employment suite passes 29 files and 188 tests; generated catalogs, graphs, persistence data, README pairs and the Employment bundle composition test include the notification row; `build` reports 10 of 10 gates passing and 456 client artifacts; `doc-sync` reports 43 of 43 gates; `constraints` and the client UI i18n gate pass; all four keyless Employment replays pass unchanged.

Not verified: live provider, portal, CAPTCHA spend, mailbox send, real scheduled run, or operating-system desktop notification permission; the desktop channel is exercised through its payload and browser-API contract only.

## Phase 6.4 — providers, search and connector readiness

Implemented:

- New `packages/web/web-search-brave` registers `brave-search` on `ctx.web` as an independent direct HTTPS GET provider beside DeepSeek. It reads the subscription token from the live credential reference `BRAVE_SEARCH_API_KEY` (or configured `apiKeyEnv`) without writing secrets into profile YAML, supports live `baseURL`, `count` (1–20) and `safesearch` config, rejects redirects and malformed responses, maps Brave web results (`url`, `title`, `description`, `page_age`) into seam sources with URL deduplication, and exposes localized picker metadata in all eight shipped locales. Base composition mounts it beside the DeepSeek providers; generated config, dependency, module, capability-seam and composition catalogs include it.
- The Employment composition keeps the Brave provider enabled while disabling the hosted DeepSeek Messages search adapter, and enables the **Web search and fetch** Plugins settings card so Brave Search and DeepSeek providers are selectable. Controller tests cover the Brave provider option, description and saved selection.
- `web_search` multi-query failures no longer abort or discard successful sibling results: the result carries an explicit `incomplete` list of failed queries with bounded reasons, rendered output appends the coverage-incomplete line, and a call with no successful sources does not report `No results found.` when coverage is incomplete. A call whose queries all fail still returns the first failure as an error. The model-facing output schema, tool READMEs and PTC/SDK/Web system-prompt snapshots were updated; `apply_jobs discover` already records failed passes as incomplete coverage with a reason.
- Connector read-only admission now also rejects mail mutation verbs (`draft`, `reply`, `forward`, `mark`, `unmark`, `archive`, `trash`, `star`, `snooze`, `pin`, `label`, `flag`, `mute`, `block`, `report` and their reversed forms), and policy tests pin Gmail and AgentMail read names as admitted and send/mutation names as denied in Apply and Outbound. Connector mutation tools remain refused at model dispatch.
- Live credential setup is documented in the AgentMail, Gmail and Employment READMEs and the tool stack: AgentMail is the recommended default send adapter using OAuth or an `AGENTMAIL_API_KEY` credential reference; Gmail stays on the `gmail.readonly` scope by default and requests `gmail.send` only when the user configures that account's scope for sending and reconnects. A Gmail plugin test pins the default consent scope without send access and the explicit send-scope opt-in. Both providers remain supported send adapters through the outbound action ledger, with production send wiring and live mailbox validation still external.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run \
  packages/web/web-search-brave/tests packages/web/tool-web/tests packages/web/web/tests \
  packages/bundle/base/tests packages/bundle/employment/tests \
  packages/experimental/employment-policy/tests \
  packages/experimental/employment-apply/tests/postings.spec.ts \
  packages/experimental/employment-apply/tests/tools.spec.ts \
  packages/connector/gmail/tests packages/connector/agentmail/tests \
  packages/client/ui-settings-web-search/tests
corepack pnpm exec vitest run \
  packages/api/settings-controller/tests/provider-sign-in.host.spec.ts \
  packages/client/ui-settings-models/tests/provider-sign-in.client.spec.tsx \
  packages/llm/llm-pi-ai/tests/login.spec.ts \
  packages/llm/llm-pi-ai/tests/native-auth.spec.ts \
  packages/llm/llm-pi-ai/tests/discovery.spec.ts
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "ptc"
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "tool-error-details|web-search|employment-|desktop-ptc"
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run doc-sync
corepack pnpm run constraints
corepack pnpm run verify-client-ui-i18n
```

Result: focused web/bundle/policy/connector/settings suite passes 19 files and 341 tests; provider sign-in host/client and llm route suite passes 5 files and 74 tests; PTC snapshots pass 53 tests and focused web-search/employment/tool-error-details snapshots pass 14 tests; full keyless snapshot suite passes 327 tests with 2 skipped; `typecheck` reports 5 gates passing; `build` reports 10 gates passing and 456 client artifacts; `doc-sync` reports 43 of 43 gates; `constraints` and the client UI i18n gate pass; the new Brave provider meets the per-file 100% coverage gate, and the changed `tool-web` search and `employment-policy` files pass their coverage thresholds.

Not verified: live Brave or DeepSeek search credentials, live Gmail/AgentMail authorization or sending, production send-adapter wiring, live provider sign-in against real accounts, or any external action.

## Gate-debt cleanup after 6.4

Fixed the four repo-wide static gates identified in review and added them to the slice verification list in the implementation plan:

- `verify-package-dependencies`: `employment-automation` now reads its live `Volatile` config references directly and no longer imports `isVolatile` from cosmokit. `dsh-storage-domain#domainTable` is classified beside `defineDomain`, and the new shared helper subpaths `@deepseek-ai/dsh-employment-memory/values` and `@deepseek-ai/dsh-employment-notifications/emit` are classified as peer-required service exports. Running the gate's `--fix` repaired the selected client-host manifests (including removing stale peer declarations and moving safe runtime dependencies to `dependencies`).
- `verify-plugin-entry-exports`: moved cross-package runtime helpers to internal modules or dedicated subpaths with tsdown entries and tsconfig paths (`employment-actions/wakeup`, `employment-memory/values`, `employment-notifications/emit`), updated production and test consumers, and removed the remaining extra root runtime exports (`ActionCore`/`ActionController`/`ActionRuntime`/`actionsDomain`/`attemptKey`, `currentPolicy`, `INTERVIEW_TOOL_NAMES`, `MemoryCore` and source helpers, `MEMORY_TOOL_NAMES`, `NotificationCore`/`notificationInputSchema`/`notificationsDomain`/named `Config`, `recoverOutbound`, and policy manifest/helper exports) from plugin entries.
- `verify-locale-metadata` and `verify-package-meta`: added all eight shipped-language locale files for the Employment packages, `ui-employment`, and AgentMail/Gmail/Google Calendar connectors, with locale exports and publication entries; translated the connector Chinese metadata. All package locale metadata now passes both gates.
- `verify-official-bundle-catalog`: removed `@deepseek-ai/dsh-notion` from the `apps/cli` and Employment bundle installation dependencies and from the Employment profile additions so the official connector catalog installs it on demand; updated the deployment test expectation.
- Added `verify-package-dependencies`, `verify-plugin-entry-exports`, `verify-locale-metadata`, `verify-package-meta`, `verify-official-bundle-catalog`, `constraints` and `test:docs` to the per-slice verification instructions in [IMPLEMENTATION-PLAN.md](IMPLEMENTATION-PLAN.md), with a reminder to run the `ciSharedStaticGates` set explicitly before landing each slice.

Checks on Node 24.22.3:

```sh
corepack pnpm run verify-package-dependencies
corepack pnpm run verify-plugin-entry-exports
corepack pnpm run verify-locale-metadata
corepack pnpm run verify-package-meta
corepack pnpm run verify-official-bundle-catalog
corepack pnpm run constraints
corepack pnpm run verify-cordis-config
corepack pnpm exec vitest run \
  packages/experimental/employment-actions/tests \
  packages/experimental/employment-automation/tests \
  packages/experimental/employment-apply/tests \
  packages/experimental/employment-interview/tests \
  packages/experimental/employment-memory/tests \
  packages/experimental/employment-notifications/tests \
  packages/experimental/employment-outbound/tests \
  packages/experimental/employment-policy/tests \
  packages/bundle/employment/tests \
  apps/desktop/tests/employment-action-recovery.spec.ts
node --test employment/tests/deployment.test.mjs
corepack pnpm run typecheck
corepack pnpm run build
```

Result: all four gates pass; focused Employment/desktop suite passes 30 files and 191 tests; deployment test passes 2 tests; `typecheck` reports 5 gates passing; build reports 10 gates passing and 456 client artifacts. Full `hygiene` and `check:i18n` were also attempted and exposed remaining pre-existing branch debt outside these four gates (nested conditionals, unknown casts, product-isolation/classification, CSS selector, client-route naming, rescope residue, publint publication entries and missing shipped-language client dictionaries); those are recorded for follow-up before merge.

## Hygiene and i18n gate cleanup after 6.4

Cleared the remaining branch-wide hygiene and i18n gate debt before Slice 6.5:

- Client locale dictionaries now cover all eight shipped languages for Employment automation (settings and Apply setup), Interview, Notifications and the Employment pipeline, with registrations updated and Japanese product-name placeholders restored in conversation, creation recommendations, plugin manager and sidebar browser copy.
- `publint` publication entries now include `employment-apply` `lib/native-client.js` and `employment-resume` `lib/documents-*.js`; `claude-code-mods` no longer exports a nonexistent `./examples/*` path. `rescope-vendor` skips the product-name fixtures in Employment policy/apply-protected tests, `SEARCH_ENDPOINT` became `SEARCH_URL`, and the sidebar header selector is keyed as an explicit CSS-selector exception.
- Removed the remaining `as unknown` test/desktop casts and refactored every new nested conditional expression into statements or extracted values; three retired baseline entries were pruned without adding allowances. Updated `InterviewRoom` to accept the capture-control subset of its controller and gave the interview room tests typed media/controller doubles.
- Classified the six private Employment packages as `optional` in `product-package-policy.ts` and added a narrowly scoped `PRIVATE_DEPLOYMENT_DEPENDENCIES` allowlist in `verify-default-product-isolation.ts` for the source desktop profile's Employment edges; these remain builds from this checkout outside the default product closure.
- Removed the unnecessary `async` from `EmploymentNotifications.list()` and regenerated the Cordis catalog and tool docs, and cleared residual branch lint errors in desktop/browser and Brave/tool-web tests.

Checks on Node 24.22.3:

```sh
corepack pnpm run hygiene
corepack pnpm run check:i18n
corepack pnpm run lint
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run doc-sync
corepack pnpm run test:docs
corepack pnpm exec vitest run \
  packages/experimental/employment-notifications/tests packages/web/web-search-brave/tests \
  packages/web/tool-web/tests apps/desktop/tests/browser-interruption.spec.ts \
  packages/experimental/employment-interview/tests packages/experimental/employment-apply/tests \
  packages/experimental/employment-memory/tests packages/experimental/employment-outbound/tests \
  packages/experimental/client-ui-connectors/tests packages/client/ui-settings-general/tests \
  packages/client/ui-workspace/tests packages/client/ui-sidebar/tests
```

Result: `hygiene` reports 31 of 31 gates passing, `check:i18n` 3 of 3, `lint` passes, `typecheck` 5 of 5, `build` 10 of 10 with 456 client artifacts, `doc-sync` 43 of 43, `test:docs` 21 of 21, and the focused client/Employment/web/desktop suite passes 80 files and 1332 tests. The four Playwright browser tests in `employment-apply-browser.spec.ts` could not run because the Playwright Chromium binary is not installed on this machine; the test file change was linted and typechecked.

## Phase 6.5 — browser ownership, imports and account verification

Implemented:

- Main broker envelopes now carry trusted `taskId`, `sessionId`, optional `accountId` and `origin`. `ApplyNativeClient` sends the context on each request; Host tools derive Session identity from `exec.agent`, bind a drafted task through the Session task map, and resolve account identity from the Apply store or the lease-to-account map learned from `tabs`/`browser-list` results. Non-browser Host operations use the explicit `host` identity.
- `DesktopBrowserGuests` binds every Employment tab lease to task + session + account and selects a persistent partition keyed by account + origin, so the same account keeps its login across tasks while another task or account cannot list or address the tab. Generic Browser tabs keep the workspace-scoped behavior. The Main-requested visible browser opening carries the context through `ApplyDesktopBridge.onOpen` and Sidebar Browser tab params into `DesktopBrowserBridge.acquire`; the broker filters all guest operations by context and rejects cross-task or cross-account targets.
- `EmploymentVault.probeAccount` checks Main-owned credential references without returning plaintext, usernames or ciphertext. `apply_account` gains `probe`, which records an existing account state from that reference, and `correlate`, which invokes only fixed read-only Gmail/AgentMail search tools through the tool pipeline, returns bounded message references without message bodies, and records `needs_user` with a read-only `verificationRef`.
- Browser interruptions are returned as structured `ApplyBrowserInterruption` values on snapshots and broker errors. Host `apply_browser` and `browser_snapshot` record a task-local `employment-actions` checkpoint (`phase: 'browser'`, blocked reason with kind, unblock condition from Main guidance); `apply_submit` errors record the same blocker for the submission task. A fresh non-interrupted snapshot clears only the browser-phase blocker, so unrelated tasks and non-browser blockers remain unchanged.
- Imported passwords, bookmarks and resume bytes stay outside tool results and logs: account probing and correlation return references/counts only, existing vault redaction still covers page output, and tests pin the secret, username and body exclusions.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run \
  packages/experimental/employment-apply/tests packages/experimental/employment-resume/tests \
  packages/experimental/employment-automation/tests packages/experimental/employment-policy/tests \
  apps/desktop/tests/employment-vault.spec.ts apps/desktop/tests/employment-phase2-gate.spec.ts \
  apps/desktop/tests/employment-resume-import.spec.ts apps/desktop/tests/employment-browser-ownership.spec.ts \
  apps/desktop/tests/keyboard.spec.ts packages/client/ui-sidebar-browser/tests
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-apply"
DSH_SNAPSHOT=refresh corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-apply"
corepack pnpm run typecheck
corepack pnpm run lint
```

Result: focused host/desktop/sidebar suite passes 34 files and 224 tests; the employment-apply recorded snapshot was refreshed for the new `apply_account` schema and replays unchanged; the full keyless snapshot suite passed 325 tests and skipped 2, while two `cua-native` loader snapshots timed out under parallel load and passed when rerun alone (6 passed); `typecheck` reports 5 of 5 gates passing; repository lint, `hygiene` (31/31), `check:i18n` (3/3), `doc-sync` (43/43), `test:docs` (21/21) and `build` (10/10, 456 artifacts) pass. The browser-backed Playwright file was not re-run because the local Playwright Chromium binary is still absent; its Main broker behavior is covered by the direct ownership fixture and typecheck/lint.

Not verified: live Gmail or AgentMail connector responses, real portal account-existence responses beyond Main credential references, or browser partition reuse across a Desktop process restart. Real browser cookies and external-provider behavior remain external credential checks.

## Phase 6.6 — outbound completion without a live provider

Implemented:

- Deterministic reply classification in `employment-outbound/src/reply.ts` classifies `opt_out`, `out_of_office`, `not_interested`, `interested` and `unclassified` from normalized, bounded reply text with ordered regex rules and records the exact matched phrase plus `textSha256` and `ruleVersion: reply-rules-v1`. An optional `outboundReplyJudge` service is consulted only when rules leave a reply unclassified; it requires an id, version and positive `rubricVersion`, and judge decisions record `judge.id`, `judge.version`, `rubricVersion` and bounded judge evidence. Invalid judge configuration fails loud.
- Durable outbound tables add `followups` and `classifications`. `outbound_followup` queues one drafted message through a DSH Schedule `after` task (prompt names the follow-up message and target preset), lists/cancels tasks and dispatches only through the existing Employment action ledger/provider path. Scheduling/listing/cancelling/planning performs zero provider sends. `outbound_send` was refactored to share dispatch logic with follow-up dispatch.
- `outbound_thread` adds `reply` and `poll`. `reply` records the thread reply, classifies it, stores evidence, cancels every scheduled follow-up for that address across campaigns (and deletes their Schedule tasks), and suppresses explicit opt-outs globally; `outbound_contact suppress` uses the same suppression helper so queued follow-ups cancel before dispatch. `outbound_send reconcile` routes provider-reported replies through the same classification/cancellation path.
- `inbound.ts` defines the bounded read-only `outboundInboundPoller` seam and `pollOutboundInbound` helper (max 50 messages/page, 20,000 chars/message text, cursor forwarding, validation and truncation flag). `outbound_thread poll` applies returned replies to matching/new threads, skips unknown or suppressed senders, classifies and cancels follow-ups, and never calls the provider send path.
- Outbound capability manifest admits `outbound_followup`; package README pairs and outbound tool-schema snapshot were updated; `employment-outbound` declares the `dsh-schedule` peer/dev dependency and tsconfig reference.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run packages/experimental/employment-outbound/tests packages/experimental/employment-policy/tests
corepack pnpm run typecheck
corepack pnpm run lint
corepack pnpm run verify-no-nested-ternary
DSH_SNAPSHOT=refresh corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-outbound"
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-outbound"
corepack pnpm run hygiene
corepack pnpm run check:i18n
corepack pnpm run doc-sync
corepack pnpm run test:docs
corepack pnpm run build
```

Result: outbound + policy suite passes 6 files and 36 tests; `typecheck` reports 5 of 5 gates passing; `lint`, `verify-no-nested-ternary`, `hygiene` (31/31), `check:i18n` (3/3), `doc-sync` (43/43), `test:docs` (21/21) and `build` (10/10, 456 artifacts) pass. The employment-outbound recorded snapshot was refreshed for the new tool/operations and replays unchanged.

Not verified: real outbound mail send/reconciliation, real inbound mailbox polling or live Schedule delivery; production AgentMail/Gmail adapters and live credentials remain external and provider/Schedule/poller doubles cover these seams.

## Phase 6.7 — release gates, live checklist and branch hygiene

Recorded:

- Added [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md) with the credential/setup inventory and explicit fixture-covered versus live-only matrix for portal/Apply, mail/Outbound, realtime interview and other providers. It names every live-only validation and the credential or OS setup each needs, including AgentMail/Gmail/Calendar OAuth and scopes, 2Captcha/CapSolver, Brave Search, Gemini Live/OpenAI Realtime live credentials, local SenseVoice assets and OS capture/notification permissions.
- Refreshed `employment/tools/STACK.md`, `employment/tools/catalog.json` and the employment README pair with the checklist link and current implementation status; refreshed this progress record and `diagram-to-implementation.json` statuses/evidence.
- Kept planning/fixture/output separation: local design artifacts under `output/diagrams`, `output/imagegen` and `output/research` remain untracked and un-staged; no compiled output remains under `src`.

Acceptance: the local gates are green on the tracked tree; the checklist explicitly names every remaining live-only validation and its credentials. Branch review state and final gate results are recorded in the PR description after push.

## Phase 7 — live Interview provider and allowance scaffolding

Implemented locally with built-in Gemini Live and OpenAI Realtime adapters (mounted only with explicit consent, spend cap and price basis; live credentials/audio remain external):

- Added `packages/experimental/employment-interview/src/realtime.ts` and exported it from the package root. `InterviewRealtimeRegistry` validates and registers provider capability descriptors covering transports, input/output audio formats, barge-in, VAD, transcripts, function calling, token issuance kind/TTL, video, maximum session seconds and retention modes. `InterviewStore.realtime` starts empty; the `employment-interview-realtime` plugin registers the configured built-in Gemini Live or OpenAI Realtime adapter only when enabled, consented and priced.
- `resolveRealTimeAllowance` keeps disabled allowances and allowances with an unset `maxSpendUSD` disabled, requires explicit camera/recording choices matching retention mode, and validates provider/model, opaque credential reference, transport, retention, disconnect fallback, duration/spend caps and price source/version. `examples/realtime.example.json` was updated to this configuration shape and stays disabled with a null spend cap.
- `InterviewRealtimeSessionRuntime` opens and resumes sessions against persistence: it issues and validates short-lived/host-held credentials without persisting tokens or the credential reference in session state, enforces Host duration and spend caps with a scheduler timer and pre-use checks, cancels playback on explicit interruption or barge-in, disconnect/fallback preserves durable progress, resume continues after `lastFinalSeq` without duplicating final segments, and media leases release once on disconnect/exit. Credential errors are rejected before creating a session.
- Extended the Interview domain (version 3, compatible with 1/2) with `realtime_sessions` and `realtime_segments`; final transcript segments are idempotent by session/sequence, and `interview_rubric` accepts optional `dimension` and `segmentId` evidence linked to a persisted segment in the same practice. No numerical hiring/readiness probability is derived.
- Reused the existing capture lifecycle through `realtimeMediaLease` in `client/controller.ts` for release-once MediaStream tracks; existing text practice and local record-and-review remain unchanged. README pairs, STACK/catalog, live-validation checklist and this record were refreshed.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run packages/experimental/employment-interview/tests
corepack pnpm run typecheck
corepack pnpm exec tsx scripts/run-oxlint.ts packages/experimental/employment-interview
DSH_SNAPSHOT=refresh corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-interview"
corepack pnpm exec vitest run --config vitest.snapshot.config.ts -t "employment-interview"
corepack pnpm run test:docs
corepack pnpm run hygiene
corepack pnpm run doc-sync
```

Result: interview suite passes 7 files and 46 tests; focused coverage of `realtime.ts` is 100% with provider doubles only; typecheck reports 5 of 5 gates passing; package lint passes; the employment-interview tool-schema snapshot was refreshed for the new rubric fields and replays unchanged; test:docs 21/21, hygiene 31/31 and doc-sync 43/43 pass (including regenerated config catalog and persistence history).

Not verified: real Gemini Live/OpenAI Realtime credentials and WebSocket/audio sessions, provider credential issuance against live endpoints, provider billing/pricing, microphone/camera hardware permission, SenseVoice model download and WebRTC transport; these remain external as listed in [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md).

## Phase 8 — evaluation, replay and releases

Implemented locally:

- Added `packages/experimental/employment-evals` (experimental private library; not mounted in the product bundle) with barrel exports and bilingual README pairs. `manifest.ts` validates session/task/profile identities, release profile, profile/playbook/model/tool versions, context/source revisions, action/artifact IDs, elapsed time, token usage, observed errors and telemetry; costs are computed only from explicit price source, version and rates, and stay `null` with `price-not-configured` otherwise. Telemetry stays local by default; `inspectTelemetry` discloses external destinations and `resolveTelemetryDisclosure` refuses external export until disclosure is explicitly accepted. `resolveJudgeSettings` requires an explicitly enabled judge model/version, opaque credential reference and rubric version.
- `trace.ts` parses canonical DSH session JSONL logs (tool calls/results and session header) and selects the highest-version `session[.vN].jsonl` snapshot fixture under a `snapshot.yml` scenario; tests read the committed `snapshots/session/employment-apply` trace.
- `judge.ts` defines Apply/Outbound/Interview structured evidence and a versioned judge boundary. Decisions must match requested model and rubric version, include a non-empty rationale, judge identity and retained evidence references; `checks.ts` runs 6 Apply, 6 Outbound and 5 Interview deterministic hard checks covering truth, exact identity, artifact/form QA, receipts, duplicates, recovery, contact relevance, supported claims, recipient/payload, suppression, reply handling, unknown sends, imported-context adherence, answer-grounded rubrics, follow-ups, isolation and voice latency. A semantic judge cannot override a failed hard check.
- `release.ts` compares semantic decisions against versioned baselines (failing on missing/duplicate/mismatched versions, suites, models or expectations), replays only failed cases with revised options, runs held-out cases, and records release decisions requiring 100% hard-check pass, a distinct rollback target, dataset hash and matching baseline. `ReleaseLedger` keeps main and Interview decisions independent. `compareAgainstStockDsh` requires identical model, inputs, access and positive budget, returns metric/cost deltas with unknown costs retained as `null`, and states synthetic success does not demonstrate a hiring advantage.
- Committed baseline fixtures (`fixtures/baseline-cases.json`, `fixtures/baselines.json`) for Apply, Outbound and Interview and tests with boundary-double judges; code is 100% covered locally (`trace.ts`, `manifest.ts`, `judge.ts`, `checks.ts`, `release.ts`). Package policy/tsconfig paths/references and model-experience audit entry were updated; live validation checklist notes the external judge credentials.

Checks on Node 24.22.3:

```sh
corepack pnpm exec vitest run packages/experimental/employment-evals/tests
corepack pnpm run typecheck
corepack pnpm run lint
corepack pnpm run test:docs
corepack pnpm run hygiene
corepack pnpm run doc-sync
corepack pnpm run build
```

Result: eval suite passes 4 files and 18 tests with 100% focused coverage of the new package; `typecheck` 5/5, `lint`, `test:docs` 21/21, `hygiene` 31/31, `doc-sync` 43/43 and `build` 10/10 (456 artifacts) pass; the full Employment suite passes 43 files and 270 tests; the full keyless snapshot lane passes 327 tests and skips 2.

Not verified: live semantic judge provider/model/credential execution, real held-out datasets, actual stock-DSH paired runs with the same model/budget, and hiring-outcome validity; these remain external evaluation work.

## Remaining work and resume point

### Post-phase release slices (R2–R6)

- **R2 production mail adapters:** `employment-mail` ships AgentMail REST and Gmail REST adapters over the `OutboundProvider`/`OutboundInboundPoller` seams with OAuth grant refresh, bounded read-only polling, retry/timeout, volatile Mail preferences and durable inbound cursor/dedupe in `employment-outbound` (domain version 2, compatible with 1).
- **R3 realtime adapters:** `employment-interview` ships Gemini Live and OpenAI Realtime (WebSocket) adapters with ephemeral credential issuance, Host duration/spend caps, remaining time, audio/video sends, interruption/reconnect/device-release lifecycle and Live interview preferences; live tests stay env-gated.
- **R4 eval judge and benchmark:** `employment-evals` adds the live `LlmEvalJudge` adapter, held-out release runner, release artifacts and paired stock-DSH benchmark runner with keyless fixture commands and secret-free artifacts under `employment/tools/eval-artifacts/`.
- **R5 monetary CAPTCHA and live checks:** the action ledger (domain version 3, compatible with 1 and 2) atomically reserves estimated CAPTCHA spend in micro-USD with price source/version and settles/releases on outcome; Apply automation gains solver selection, weekly USD spend cap, per-attempt price and pricing basis; paid solving fails closed without the basis and an optional local solver endpoint is disabled unless explicitly configured; `tools:live` and `tools:check-schedule` provide gated provider probes and a real Schedule service delivery/reopen check; evidence is recorded in [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md).
- **R6 release checklist:** `tools:release-check` verifies bundle layering (base + web-app + employment, on-demand Notion), disabled defaults, vault safeStorage guards, update/rollback metadata, package-content exclusions, secret/log/artifact scans and signed release status; `test:employment` covers deployment and release checks, and `apps/desktop/tests/employment-safe-storage.spec.ts` pins fail-closed OS encryption. [RELEASE-CHECKLIST.md](../../../employment/tools/RELEASE-CHECKLIST.md) records OS permission, notification, recording, SenseVoice, unsigned local package and external Apple/Windows signing/notarization steps.

Slices 6.1–6.7, Phase 7 realtime adapters and Phase 8 evaluation/release infrastructure landed locally in reviewable slices. The tracked tree carries no compiled output under `src`; only local design artifacts remain under untracked `output/diagrams`, `output/imagegen` and `output/research`.

All planned local phases through Phase 8 are implemented. Remaining work is external live validation recorded in [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md): real portal/mail validation, live mail and realtime provider connections with credentials, live semantic judge runs and real stock-DSH paired benchmarks.

Known limitations recorded at 14 December 2026:

- The inline in-harness browser now binds Employment task leases to task + session + account and keys persistent partitions by account + origin; generic tabs remain workspace-scoped. Existing-account probing checks Main credential references and verification-message correlation relies on read-only connector tool output, with live mailboxes external; no external browser provider is planned.
- Provider sign-in is committed. Search ships the DeepSeek providers and the independent Brave Search provider (`web-search-brave`), selectable in **Web search and fetch**; live Brave key validation remains external (Firecrawl optional later). The mail `OutboundProvider` seam has production AgentMail (recommended default) and Gmail (when the user connects it for sending) adapters in `employment-mail`; live mail validation remains external. Phase 6.6 implements reply classification, scheduled follow-up cancellation, cross-campaign suppression and bounded read-only inbound polling with durable cursor dedupe.
- Fact supersession is two writes (a crash can leave two apparent current versions resolved by highest version); a second process writing the same domain is unsupported; account, draft, posting and application uniqueness is serialized in one Host process only. Legacy duplicates are collapsed at Apply startup (newest account per tenant, highest-revision draft per posting).
- Context assembly is a tool result, not a request-assembly plugin; the persona prompts instruct the model to call it, but nothing enforces that step.
- Keyless fixtures exist for `employment-memory`, `employment-apply`, `employment-outbound` and `employment-interview`, and all four replay at committed HEAD. Broader evaluation suites and release gating remain Phase 8.
- No live provider, portal, connected mailbox, CAPTCHA spend or external action has been exercised; reviewer runs on Node 24.14.0 remain outside the declared `^24.22.3 || >=26.13.1` range.

## Changed files

- `packages/experimental/employment-policy/**` (new)
- `packages/experimental/employment-memory/**` (new)
- `packages/experimental/employment-interview/src/index.ts`, `src/practice.ts`, `src/store/**`, tests, package metadata
- `packages/experimental/employment-notifications/**` (new): durable notification domain, Remote service, locale copy, toast client, keyless payload fixture and tests
- `packages/web/web-search-brave/**` (new): Brave Search provider, locale metadata, tests and bilingual README
- `packages/web/tool-web/src/search.ts`, tests and README pairs: incomplete multi-query coverage reporting
- `packages/experimental/employment-policy/src/index.ts`, tests: mail mutation verb hardening for connector admission
- `packages/connector/{agentmail,gmail}/README*`, `packages/connector/gmail/tests/plugin.spec.ts`, `employment/README*`, `employment/tools/{STACK.md,catalog.json}`: credential setup and read-only send scope documentation
- `packages/experimental/employment-apply/src/index.ts` (operation envelope parsing)
- `packages/experimental/employment-apply-protected/src/index.ts`, package metadata
- `packages/bundle/employment/cordis.patch.yml`, package metadata, README, composition test
- `packages/experimental/employment-interview/cordis.patch.yml`
- `tsconfig.base.json`, `tsconfig.host.json`, `scripts/experimental-package-policy.ts`, `scripts/check-workspace-constraints.ts`
- `apps/desktop/src/{browser-guests.ts,employment-apply.ts,employment-vault.ts,employment-errors.ts,main.ts,preload-app.ts,preload-browser.ts}`; `packages/client/ui-sidebar-browser/src/{types.ts,client/index.ts,client/browser/BrowserController.ts,client/browser/BrowserPage.ts,client/electron/ElectronWebViewImpl.ts,client/view/BrowserBody.tsx}`
- `packages/experimental/employment-apply/src/{index.ts,native-client.ts,types.ts,verification.ts}` and tests; `packages/experimental/employment-automation/src/client/apply/register.ts`; `snapshots/session/employment-apply/tool-schemas.expected.json`
- `packages/experimental/employment-outbound/src/{core.ts,domain.ts,index.ts,reply.ts,inbound.ts,followups.ts,types.ts}`, package metadata/tsconfig/READMe pairs and tests; `packages/experimental/employment-policy/src/capabilities.ts`; `snapshots/session/employment-outbound/tool-schemas.expected.json`
- `employment/tools/{LIVE-VALIDATION.md,STACK.md,catalog.json}` and the `employment/README*`/`employment/README.i18n.yaml` checklist link; `output/implementation-plan/2026-12-12/{PROGRESS.md,IMPLEMENTATION-PLAN.md,diagram-to-implementation.json}`
- `packages/experimental/employment-interview/src/{realtime.ts,index.ts,practice.ts,store/domain.ts,store/core.ts,store/index.ts,types.ts,client/controller.ts}`, README pairs, example allowance `employment/tools/examples/realtime.example.json`, tests `tests/{realtime.spec.ts,controller.client.spec.ts,practice.spec.ts}` and `snapshots/session/employment-interview/tool-schemas.expected.json`
- `packages/experimental/employment-evals/**` (new package: `src/{manifest,trace,judge,checks,release,index}.ts`, tests, baseline fixtures and README pairs); `scripts/experimental-package-policy.ts`, `scripts/verify-package-readme-model-experience.ts`, `tsconfig.base.json`, `tsconfig.host.json`, `employment/tools/LIVE-VALIDATION.md`
- README pairs and generated documentation for the changed packages
