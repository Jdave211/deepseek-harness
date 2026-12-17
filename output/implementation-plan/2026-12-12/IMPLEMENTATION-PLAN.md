# Career Harness implementation plan against the final diagram

Planning baseline: 12 December 2026, the audited checkout. This is an implementation proposal based on source inspection and focused tests; it does not change application behavior.

## 1. Design being implemented

Reference: [editable diagram](../../diagrams/careerops-final-design.excalidraw), SHA-256 `6bd5619737e89ee8846c7c9b535a3d0160ad42319129106c1128c9dce39e34dc`. The Downloads copy is the same exported design. Node identifiers below refer to that file, rather than browser-generated IDs after pasting.

- `main`: Apply and Outbound use the existing DSH runtime and share canonical career facts, role/company/contact records, artifacts and relevant work history. They retain distinct task instructions, permissions and state machines.
- `interview`: a separate Interview preset and local practice domain, using the same DSH loop implementation. Its working context contains supplied materials, the current practice session and selected imports.
- `selector`: Interview can retrieve a bounded selection of main-memory records within its configured preparation scope. Imported records retain source IDs and versions. Interview has no main-memory write capability; main retrieval excludes Interview-owned records, transcripts, summaries and scores.
- `ops`: trace, evaluate, diagnose, replay and release infrastructure serves both environments, with separate datasets, scores and configuration versions.

Preserve the original desktop shell and Apply / Outbound / Interviewing session partitions. Keep the existing durable preset IDs `apply`, `outbound` and `interviewing`; “one main harness” means shared services and memory, not merging old session histories or removing task-specific composition.

## 2. Diagram-to-code comparison

| Diagram nodes | What the code currently provides | Required change |
| --- | --- | --- |
| `main`, `mode` | [Employment composition](../../../packages/bundle/employment/cordis.patch.yml) defines three presets and sidebar partitions. Apply and Outbound duplicate much of their generic composition. | Mount shared main-memory/action services once. Give Apply and Outbound their own scoped consumers and policies. Factor repeated composition only where it can preserve explicit scopes. |
| `main-loop`, `agent`, `context` | DSH already supplies model requests, tool execution, cancellation, compaction and durable sessions. | Add employment context assembly through plugins and logged admissions; retain the existing loop. |
| `playbooks`, `rules` | Generic persona, filesystem skills and agent instructions; Interview has a one-question coaching prompt. | Add versioned Apply/Outbound playbooks and an Interview rubric, loaded on demand. Separate selection judgment from action permission. |
| `facts` | [Apply domain](../../../packages/experimental/employment-apply/src/domain.ts) stores reusable answers, postings and applications. PDF sources/artifacts also exist. | Add evidence-linked, versioned facts, exact role/JD identities, companies, contacts and artifact relationships shared by Apply/Outbound. The answer bank is useful input, not a complete semantic-memory layer. |
| `events`, `review` | Application status, pipeline stage, unanswered questions and timestamps persist. DSH sessions preserve conversation/tool history. | Add structured external-action outcomes, messages, relationships and resumable tasks. Evidence review proposes corrections; it cannot automatically convert model summaries or practice answers into confirmed candidate facts. |
| `policy`, `tools`, `verify` | [Main broker](../../../apps/desktop/src/employment-apply.ts), [vault](../../../apps/desktop/src/employment-vault.ts), protected guard and PDF tools exist. Browser dispatch has reserved/dispatched/unknown states. | Bind actions to task/account/tenant/role and immutable payloads. Add authoritative receipt reconciliation and enforce workflow quotas at dispatch. Preserve the secret-reference flow. |
| `tools` — sourcing | Generic fetch/search consumer exists; vendor search is disabled. Optional search/source choices are documented. | Wire and verify an independent search provider plus primary ATS sources; track freshness, coverage, deadlines and exact requisitions. |
| `tools` — outbound | AgentMail, Gmail, Calendar and Notion connector bundles are installed. Google scopes default to read-only. Outbound is currently a generic research/tool preset. | Implement contact/thread/suppression state, guarded sends, provider IDs, reconciliation and follow-up cancellation. Connection alone does not supply a domain workflow. |
| `provided`, `interview-context`, `import`, `selector` | Interview uses the listing in its conversation. There is no memory-selection/import service or persisted preparation manifest. | Add a scoped import API, a context drawer and logged, versioned import snapshots. |
| `interview-tools`, `feedback`, `local` | [Capture controller](../../../packages/experimental/employment-interview/src/client/controller.ts), local audio/video recording, playback, timestamped transcription and debrief drafts exist. Host plugin currently adds no practice service. | Link recordings and answers to practice/session/role IDs; persist rubric results and progress locally. Add realtime interviewing as a separate, budgeted provider capability. |
| `traces`, `evals`, `pass`, `improve`, `release` | DSH sessions, snapshot infrastructure and telemetry primitives exist. No employment-specific replay/evaluation/release pipeline was found. | Add local trace manifests, three evaluation suites, regression datasets and versioned profile release decisions. |

The older prototype under `archive/pre-dsh-prototype` contains useful examples of fact history, exact role keys, transactions and job leases. It is reference material to port selectively into Cordis services, not a second runtime to reactivate.

## 2.1 Recorded product decisions

User decisions recorded 15–16 December 2026; these supersede older wording in the sequence below where they differ.

- **Browser runtime:** the existing inline in-harness browser (Electron sidebar webview operated by the Main broker over CDP) is the single Employment browser runtime for Apply and Outbound. Playwright stays a test harness only; no external Playwright browser process or fallback browser provider is planned. Slice 6.5 ownership/lease hardening applies to this inline browser.
- **Mail:** both AgentMail and Gmail are supported send adapters when connected by the user. AgentMail is the recommended default so job-application outreach uses a dedicated mailbox and deliverables/receipts route to the user's account email; Gmail gains send scopes only when the user connects it for sending.
- **Search:** Brave Search is the first independent search adapter (Firecrawl optional later) beside DeepSeek, selectable through the web settings card.
- **Reply classification:** deterministic rules first; an optional versioned model judge only behind recorded evidence/rubric, recording its version.
- **Realtime Interview (Phase 7):** do not ship a fake realtime provider. Build provider-agnostic scaffolding — capability descriptor, registry/config, opaque credential references, session/turn/interruption lifecycle, audio transport boundary, Host-enforced duration and spend caps, retention choices, transcript/evidence persistence, device release and text/record-and-review fallback — and test the lifecycle through boundary doubles, not a shipped fake provider. Recommended adapter order once credentials exist: Google Gemini Live first, OpenAI gpt-realtime-2.1 (or mini) second, xAI optional; keep OpenAI gpt-live-1.1 out of the initial adapter order because of its two-system billing.
- **Evaluation and releases (Phase 8):** judge model/key configured explicitly through settings; deterministic hard checks require 100% pass; semantic gates compare against recorded versioned baselines.
- **Notifications:** in-app enabled by default, desktop opt-in through Electron Main when unfocused (browser fallback), global plus per-kind mute, durable acknowledgement and local-only fade skip.
- **Browser isolation:** tab lease ownership is bound to task + session + account; persistent browser partitions are keyed by account + origin.

## 3. Specific gaps to fix first

1. **The Apply composition blocks required domain tools.** The protected guard's `SAFE` set at [index.ts:7](../../../packages/experimental/employment-apply-protected/src/index.ts#L7) omits `apply_answers`, `apply_record` and `apply_jobs`, all registered by the Apply plugin. The [scheduled runner](../../../packages/experimental/employment-automation/src/runner.ts) instructs the agent to call those tools. Add full-composition tests and make the intended domain tools dispatchable; keep arbitrary code and unguarded browser mutation excluded.
2. **A minimal Interview preset does not enforce connector isolation.** Connector registrations are composition-level; MCP loaders publish tools to calling agent scopes. Interview currently has no explicit inherited-tool restriction or dispatch guard. Enforce the allowed catalog and execution policy, including dynamically loaded tools. Verify with synthetic MCP tools, without connecting private accounts.
3. **Submission evidence is currently too weak.** [ApplyCore.updateApplication](../../../packages/experimental/employment-apply/src/apply-core.ts#L247) checks that a receipt and artifact ID/hash exist, but does not verify that they belong to this role/action or represent provider acceptance. The receipt schema even permits `unknown`. Completion must require validated external evidence linked to the exact application version; unknown outcomes stay unresolved.
4. **Identity and budgets are not yet the diagram's durable controller.** Application duplicate checks use URL equality. Posting matching uses origin/requisition or URL. Tenant/account/candidate and JD versions are absent. The weekly cap counts records created, while the runner describes submitted applications. Concurrent callers can pass checks before earlier writes finish. Decide and enforce attempted/reserved/confirmed counters independently and atomically.
5. **Browser ownership is workspace-level.** Cookies persist by workspace; the native broker envelope has no task/session/account identity. Add trusted task context and explicit tab/account ownership before sharing browser capability across main-harness tasks.
6. **The action journal stops at dispatch.** A caller-supplied operation ID can prevent replay of that same operation, but there is no complete exact-target reconciliation lifecycle or business-key uniqueness. Keep this protection and join it to canonical intents and verified outcomes.

## 4. Implementation sequence

### Phase 0 — composition and regression baseline

Diagram: `mode`, `policy`, both agent-loop boxes.

Change the Employment composition and existing protected-policy plugin. Define an explicit capability manifest for each preset, with an execution guard that remains effective after dynamic tool loading. Expose the allowed Apply ledger tools; hide unusable generic tools from ordinary task prompts. Outbound gets domain adapters rather than unrestricted connector writes. Interview gets practice tools and the selected-memory reader only. Keep reusable services composition-level and their model-facing consumers scoped.

Acceptance: a keyless run using the real Employment bundle can source a fixture role, read an answer and update an application record. Interview cannot call an Apply tool, raw mail loader, filesystem/shell reader, main-memory writer or dynamically introduced equivalent. Apply/Outbound cannot read Interview practice storage through search, exports, summaries or generic file tools. A subagent, if enabled, retains its parent's restrictions.

### Phase 1 — shared main memory and logged working context

Diagram: `playbooks`, `facts`, `events`, `context`, `review`.

Add `packages/experimental/employment-memory` with a typed service, durable provider and scoped context/tool consumers. Mount its owner once from the Employment bundle. Reuse `storageDomain`, existing session persistence and the PDF artifact runtime.

Records: candidate/workspace identity; evidence sources/spans; confirmed/unconfirmed/derived claims and corrections; resume/artifact versions; companies; exact portal tenants and accounts; roles and JD versions; contacts and remit observations. Application and Outbound state reference these shared IDs. Use branded IDs, revisions, observed/effective timestamps, source hashes, confidentiality/purpose labels and conflict/supersession links. An answer bank entry imports as an assertion with its existing source quality; it is not silently promoted to independently verified experience.

Start retrieval with structured filters and lexical/full-text search. Embeddings can be a replaceable derived index after retrieval evaluations show a benefit. Keep exact role/account/action lookup deterministic.

Assemble a bounded context manifest from the task, profile, selected fact/role/artifact revisions and relevant action history. Log the admitted content and source revisions through existing tool results or session input events. Context changes after a correction must be visible in the next request and reproducible on replay. Preserve old submitted versions. The evidence-review tool proposes a fact change; a trusted confirmation path owns candidate-fact promotion.

Acceptance: two main-harness sessions retrieve the same corrected fact; dependent future drafts become stale; previous submissions retain their exact historical facts and bytes; unrelated roles are unaffected; cold restart preserves revisions; replay reconstructs the actual model input without consulting today's mutable records.

### Phase 2 — durable actions, grants and recovery

Diagram: `policy`, `verify`, `events`, `review`.

Add `packages/experimental/employment-actions` for typed action intents, dispatch consumers, task checkpoints, budgets, outcomes and reconciliation. Extend the existing broker and vault instead of replacing the hidden-password flow.

Action state: `prepared → reserved → dispatched → confirmed | failed | unknown`. Unknown blocks replay of that intent until reconciliation establishes the result or safe retry. Each intent binds task, candidate, account, tenant, exact role or recipient/thread, payload/attachment hashes, policy/grant revisions and a stable business idempotency key. Record attempts separately from the intent. Preserve provider IDs and observed receipts.

Keep two explicit owners: the Host owns workflow intent, task state and workflow budgets; Electron Main owns secrets, standing browser authority and the facts of native dispatch. Carry the same action ID across their private protocol. Main rechecks origin, action authority and revocation immediately before dispatch. A crash between these stores is reconciled using that ID; never describe separate writes as one transaction or assume exactly-once behavior on arbitrary websites.

The storage-domain API currently exposes single-record writes and batch deletes, not a mixed atomic multi-record transaction. Add a narrow atomic conditional-mutation operation through the existing storage/domain seam for workflow intent + budget reservation + outbox + related local state. Implement SQLite transactions and atomic single-document JSON support; explicitly reject unsupported per-record backends for this feature. Update affected consumers and storage compatibility tests. This is prerequisite work, not an assumption about current APIs.

Use DSH Schedule/Jobs for wakeups. The employment task controller owns per-account serialization, claims/fencing, blocked reason, unblock condition and recovery. A schedule delivery is a wakeup, not proof that the application task completed. Missing answers, expired sessions and uncertain outcomes block only dependent work. Resume after restart or machine sleep; reconcile before redispatch.

Acceptance: revoke a grant during an awaited step and dispatch is refused; two competing reservations cannot exceed a cap; crash after provider acceptance yields reconciliation and zero duplicate effects; a stale worker cannot finalize a newer attempt; a missing answer blocks one task while independent work continues.

### Phase 3 — complete one Apply workflow

Diagram: main `tools → agent → verify → result`, with `facts` and `events`.

Extend `employment-apply`, `employment-resume`, the Electron broker and browser-guest ownership. Add exact candidate/account/tenant/requisition identity, primary-source JD snapshots, role-fit evaluation, saved form checkpoints and review manifests. Keep fit judgment independent of channel selection and authority. Route search through a verified independent provider; source failures produce incomplete coverage, not an empty-market claim.

Keep generated passwords and verification secrets broker-side. Add correlated account/verification-message state, existing-account checks and recovery. Apply browser actions to the owned visible tab of the existing inline in-harness browser (Electron sidebar webview driven by Main over CDP); no external browser process or fallback provider is planned. CAPTCHA attempts need observed portal acceptance and enforced attempt/spend limits. Record concrete user-action blockers when the selected execution provider requires them.

Bind each resume to the confirmed fact snapshot and exact JD. Preserve current source-quote, rendering and byte-hash checks. Add claim-to-source checks, stale-dependency rejection, post-upload parsed-field inspection and exact artifact-to-submission binding. Existing verbatim-paragraph tailoring remains the initial supported mode; claim-preserving rewriting or original-layout editing requires a separately evaluated extension.

Acceptance: controlled portal flow covers discovery, exact role selection, account access, resume generation, asynchronous upload, parser corrections, saved draft, submission and matching receipt. Run expiry, changed JD/fact, duplicate role aliases, wrong attachment, rejected challenge and lost response variants. Completion follows the receipt and saved form state, not a button click or model assertion.

#### Slice 3.1 — exact role identity and JD evidence

Owners: `employment-apply` postings/domain, `apply_jobs`, and role/company links in `employment-memory`.

- Extend a posting with canonical company/role IDs, portal tenant, requisition, canonical URL, URL aliases, freshness/deadline, and one JD snapshot per observed version: primary-source URL, fetched bytes hash, capture time and page title. Save requires a primary-source URL; an aggregator page is lead evidence, not the canonical JD.
- Alias resolution is deterministic: same tenant + requisition or canonical URL merges into one posting, while distinct requisitions stay distinct. Re-saving a changed JD appends a snapshot instead of overwriting; prior fit results and drafts become stale.
- An unreachable or blocked source records `coverage: incomplete` with its reason. It never becomes "no open roles", and the model receives the missing coverage explicitly.
- Extend the `employment_apply` domain with a readable version-1 predecessor (or a successor version plus migration) rather than repurposing existing field meanings. A version-1 fixture must reopen unchanged.
- Acceptance: two URL aliases resolve to one posting; a changed JD appends a snapshot and stales dependent artifacts; a failed source fetch produces incomplete coverage with zero fabricated postings.

#### Slice 3.2 — fit evidence and resume binding

Owners: `employment-apply` fit records, `employment-resume` artifact manifests, and the existing tailoring/verification tools.

- Add a fit record bound to the exact role, JD snapshot hash, candidate fact snapshot revision and rubric version. Criteria and verdicts carry evidence references to admitted facts and JD spans; model prose alone is not evidence.
- `resume_tailor` and `resume_verify` record the source fact revisions, role ID and JD hash in the artifact manifest. A generated artifact without that manifest is not upload-ready.
- Refuse an artifact whose bound fact revision, JD hash or role differs from the current draft. Keep the existing quote, glyph, page, extraction and raster checks; add a claim-to-source check that rejects generated sentences with no admitted source paragraph.
- After upload, read the portal-parsed fields and store their normalized hash, so the submission can prove the portal received the same bytes named in the manifest.
- Acceptance: a corrected fact invalidates the old fit and resume; a changed JD invalidates both; a mismatched artifact hash is refused before upload; parsed fields after upload match the bound artifact.

#### Slice 3.3 — account access and saved form draft

Owners: Electron Main broker/vault, `employment-apply` draft state, and `employment-actions` task checkpoints.

- Model account state per tenant: unknown, existing with a credential reference, created this run, or needs user action. Probe for an existing account before creating one; correlate verification messages through a read-only connector; keep generated passwords and recovery secrets broker-side.
- Persist a form checkpoint per role and attempt: field inventory, normalized value hash, answer IDs and revisions, bound resume artifact, JD snapshot hash and form revision. Resuming requires every one of those to match; otherwise the draft is stale and must be rebuilt rather than silently refilled.
- Add a draft tool path that opens or navigates the owned visible tab, snapshots fields, fills saved answers, uploads the bound resume and records unanswered questions as task-local blockers. It performs no submission. Every browser operation still reserves and dispatches through the action ledger.
- Acceptance: a draft survives a restart and resumes only with matching JD, form and artifact revisions; an unknown question blocks only its task; a grant revoked mid-form refuses the next fill without affecting the saved draft.

#### Slice 3.4 — verified submission and receipt

Owners: `employment-actions` intents/outcomes, the Main broker click path and `employment-apply` application records.

- Build a submission manifest before dispatch: candidate, account, tenant, role, JD snapshot hash, fit revision, resume artifact hash, answer set revisions, form revision and hash, policy/grant revision and idempotency key. Missing or stale members refuse submission.
- Reserve and claim the action, then dispatch the Main click with its action ID. Capture post-click evidence: final URL, accessible page text or confirmation region, receipt identifier, and a screenshot hash. Store the receipt with the manifest ID.
- Mark the application `submitted` only when saved form state and receipt evidence agree with the manifest. A click alone stays `dispatched`; a lost response is `unknown` and is reconciled against Main and the portal before any retry. Model claims never complete an application.
- Acceptance gate, using a loopback fake portal, the real Main broker, persisted vault, real action domain and a storage restart:

| Scenario | Required evidence |
| --- | --- |
| Discovery to receipt | one application `submitted`; receipt and artifact hashes match the manifest |
| Grant expired before submit | refused before page effect; intent failed; no receipt |
| JD changed after draft | submission refused as stale; no click |
| Fact corrected after resume | fit and resume stale; regenerate before retry |
| Duplicate role aliases | one posting, one submission, one receipt |
| Wrong attachment or hash | upload refused; zero page effect |
| Rejected challenge | attempt recorded; action failed; no submission |
| Lost response after click | action `unknown`; no automatic retry; reconcile with portal evidence |
| Crash after acceptance, before Host record | restart keeps the uncertainty and never submits twice |
| Restart mid-draft | resume only with matching form/JD/artifact revisions |

#### Sequencing and gates

Land one slice per PR, in order, each with domain unit tests and its loopback flow. Every slice that changes a model-visible tool schema or denial text updates the keyless recorded-session fixtures (`tool-schemas.expected.json`, system prompt) in the same PR, plus the Apply policy manifest, config/API catalogs and bilingual package docs. Each PR runs the focused Employment and storage suites, `tsc -b tsconfig.host.json`, `pnpm run lint`, `doc-sync` for touched docs, the catalogs, `verify-package-dependencies`, `verify-plugin-entry-exports`, `verify-locale-metadata`, `verify-package-meta`, `verify-official-bundle-catalog`, `constraints`, `verify-cordis-config`, `check:i18n`, `hygiene`, and `test:docs`; `build:artifacts` plus `build:check` are required once the client face builds. Before landing each slice, run the `ciSharedStaticGates` set explicitly so repo-wide static debt cannot accumulate silently.

**Apply-preset snapshot.** `snapshots/session/employment-apply/` now mounts the real Apply preset (memory, action and Apply stores plus the Apply policy), records Apply tool calls and a protected-tool denial, and replays with no provider key set. It was recorded through the pi-ai `openai` route because no DeepSeek key was available; the replay harness supplies a placeholder for that route. Future Apply schema changes update this scenario in the same PR like any other preset.

Explicitly deferred from Phase 3: monetary CAPTCHA spending policy, broader cross-account concurrency, a fallback execution provider, claim-preserving rewriting or original-layout editing, and live-portal validation. Fixture success is not live-account or live-portal evidence.

### Phase 4 — Outbound on the same main memory

Diagram: the same `main` box, `mode = Outbound`, main `tools`, `events`, `verify`.

Add `packages/experimental/employment-outbound`. Own contact/remit evidence, draft/message versions, mailbox/thread/provider IDs, reply classification, suppression and follow-up state. Read candidate/role/company data from `employment-memory`; dispatch through `employment-actions`.

Reuse AgentMail/Gmail/Calendar connection setup. Both AgentMail and Gmail can send when connected; AgentMail is the recommended default so job-application sends use a dedicated mailbox and deliverables/receipts route to the user's account email. Introduce narrow provider adapters for message lookup/send, thread reconciliation and calendar operations. Request additional Google scopes only when the user connects Gmail for sending. Check recipient, purpose, content/attachment hash, active suppression and send authority immediately before dispatch. Calendar invitations are a separate action class. Never infer delivery or a human relationship from provider acceptance alone.

Start inbound continuation with bounded polling/cursors through DSH scheduling; add authenticated, deduplicated webhooks when deployment warrants them. A new human reply or opt-out cancels pending follow-ups before they can send. Link exact application/role identities where evidence permits; ambiguous messages stay unmapped.

Acceptance: a timeout after an accepted send reconciles by provider ID without another send; a reply cancels the queued follow-up; a suppressed contact remains suppressed across campaigns; valid address and relevant remit are evaluated separately; planning produces drafts and zero external writes. Optional Notion output is a revisioned projection with its own outbox, not canonical state.

### Phase 5 — separate Interview service and one-way imports

Diagram: `selector`, `provided`, `import`, `interview-context`, `feedback`, `local`.

Extend `employment-interview` with a Host service and separate `employment_interview` domain. Persist preparation manifests, practice/session/role IDs, answer/transcript/recording references, rubric versions, evidence-linked feedback and progress. Keep the existing recording and transcription implementation; link its entries to practice identity instead of relying on a title alone.

Add an Interview preparation scope: supplied resume/JD/notes plus allowed main record types, role/company/contact IDs and relevant time range. Within this scope the Interview agent may search and import useful facts/history without asking for every retrieval. Imports are immutable snapshots with source ID/version, selected content, import time and purpose; display them in a context drawer. Source corrections mark imports stale; refresh is an explicit new snapshot, not an invisible change to a past session.

The selector reads permitted semantic records and relevant episodic records, such as submitted resume versions or selected recruiter correspondence. The diagram's blue arrow drawn from `facts` represents this controlled read service; include episodic selection in the implementation without opening all main chats. Do not import credentials, entire mailboxes or unrelated task histories.

Interview tools can write only the Interview domain. Main-memory tools and context assembly exclude all Interview-owned data, including derived summaries and index entries. The current proposed default is no write-back/export route. If a future product choice allows promoting a practiced story, a separate trusted confirmation must create a new candidate assertion with evidence; it is outside this plan's automatic flow.

Acceptance: practice starts with only supplied/allowed/imported context; the model cannot retrieve a seeded unrelated memory; changing the main fact cannot alter an existing import silently; rehearsal and hypothetical answers never enter main facts or main retrieval. Removing a source from an active preparation scope prevents future retrieval; existing logged history remains governed by session retention rather than silently rewritten.

### Phase 6 — integration scaffolding and pre-realtime readiness

Diagram: the existing `main`, `mode`, `tools`, `events`, `verify`, `interview` and `ops` support nodes; no new product surface.

Audit at 14 December 2026: Phases 3, 4 and 5 are implemented at their local scope and every preset has a keyless recorded scenario (`snapshots/session/employment-{memory,apply,outbound,interview}`). The cross-cutting scaffolding that the later phases depend on is either uncommitted or not yet enforced, and must land before realtime voice expands the surface again:

- An uncommitted workstream carries document/productivity tools and `resume_import`, native browser password import, login fill, interruption classification and bookmark import, provider sign-in, connector integration templates with LinkedIn/Unipile UI, interview media analysis (`interview_analyze`) and the settings/workspace/plugins UI. It currently leaves the `employment-memory` and `employment-interview` replays, the config catalog, `constraints` and the client build red, and it adds untracked `src/*.js`/`*.d.ts` outputs in `employment-actions`.
- Scheduled Apply and Outbound dispatch reserve action budgets with no cap (`null`), the weekly and per-run limits count created application records rather than submissions, and the weekly CAPTCHA budget is prompt text only.
- The scheduled run instruction predates the submitted-application flow and never names `apply_account`, `apply_fit`, `apply_draft`, `apply_submit` or `reconcile`.
- Action recovery runs on timers rather than DSH Schedule wakeups; browser partitions and tab leases are workspace-scoped rather than task/account-scoped; blocked drafts, unknown sends and scheduled-run outcomes have no user-facing notification.
- The only web search provider is DeepSeek, so search availability depends on the recorder's key.

#### Slice 6.1 — land the scaffolding workstream and restore gates

Owners: `employment-resume` (documents, editing, productivity), `apps/desktop` browser modules, `settings-controller` provider sign-in, `client-ui-connectors`, `employment-interview` media analysis and client, `ui-settings-*` workspace UI, `snapshots/session`, `scripts`.

Commit the scaffolding in reviewable slices with localized copy and docs. Wire every new tool into the preset manifests (`interview_analyze` in Interviewing, document tools already admitted for Apply/Outbound), add or update the keyless fixtures (`employment-interview` gains `interview_analyze`; `employment-memory` updates for the document tools; new UI scenarios for document editing, interview media, plugins catalogue and settings workspace), remove stray compiler outputs from `src`, and include the automation client spec in the focused suite. Regenerate config/API catalogs once the concurrent Config fields are committed.

Acceptance: clean tree with no untracked build output; host/client build, `test:docs`, `constraints`, catalogs and the four preset replays pass without provider keys; every new tool schema appears in a pinned fixture.

#### Slice 6.2 — dispatch quotas, scheduled instruction and wakeups

Owners: `employment-apply` (`apply_submit`), `employment-outbound` (`outbound_send`), `employment-actions`, `employment-automation`, `employment-apply/journal`.

Rewrite `scheduledRunPrompt` around the current workflow (`apply_jobs`, `apply_account`, `apply_fit`, `apply_draft`, `apply_browser`, `apply_submit`, `reconcile`) and assert in a test that every tool it names is admitted by the Apply manifest. Enforce the weekly and per-run submission caps and the weekly CAPTCHA attempt/spend budget in the action ledger at dispatch with attempted/reserved/confirmed counters, replacing the uncapped `apply-submissions` reservation; count submissions, not created application records, and refuse before any page effect. Deliver Apply and Outbound recovery through DSH Schedule wakeups, keep per-account serialization, and expose blocked checkpoints to the task controller.

Acceptance: two concurrent full-send runs cannot exceed the weekly or per-run submission cap; a CAPTCHA attempt beyond the budget is refused before provider spend; a submission without a current manifest is refused; restart resumes reconciliation from a schedule delivery; the scheduled instruction names only admitted tools.

#### Slice 6.3 — notifications and user attention

Owners: new notification seam over existing DSH surfaces (in-app toast/inbox, optional desktop OS notification, session notice), `employment-automation`, `employment-apply`, `employment-outbound`, `employment-interview` clients.

Define one durable notification seam with event kind, severity, deep link to the owning session/task/record and acknowledgement. Emit for scheduled-run outcomes, unknown submissions and outbound sends awaiting reconciliation, drafts blocked on missing answers, CAPTCHA budget exhaustion and completed interview recordings/transcriptions. Route copy through the locale dictionaries.

Acceptance: each event produces one acknowledgeable notification linking to the subject; acknowledgement and deduplication survive restart; disabling the channel produces no delivery; a keyless fixture pins the notification payload.

#### Slice 6.4 — providers, search and connector readiness

Owners: `llm-pi-ai` and `settings-controller` provider sign-in, `web` seam and settings, `employment-connections`, connector bundles, test doubles.

Finish provider sign-in and credential handling without writing secrets into profile YAML. Register Brave Search as the first independent search provider beside DeepSeek (Firecrawl optional later), selectable through the web settings card, and record incomplete coverage when a source fails. Verify connector read-only admission and document the live credential setup; both AgentMail and Gmail remain supported send adapters (AgentMail default, Gmail when the user connects it for send), and provider doubles keep tests and fixtures independent of recorder credentials.

Acceptance: search runs with either provider configured and surfaces missing coverage; provider sign-in flow passes its host and client tests; connector scope checks stay read-only; fixtures replay without any provider key.

#### Slice 6.5 — browser ownership, imports and account verification

Owners: Electron Main broker and browser guests, `employment-vault`, `employment-apply`, `employment-resume`.

Carry trusted task, session and account identity on the Main broker envelope for the existing inline in-harness browser (sidebar Electron webview, Main-owned CDP); grant explicit tab leases bound to task + session + account and persistent partitions keyed by account + origin so one task cannot act on another's browser or account (closing the audit's gap 5) while an account keeps its login. Playwright remains test-only. Add the existing-account probe and verified-message correlation through read-only connectors with broker-side secret references, and surface browser interruptions (authentication, verification, rate limit, restricted) as task-local blockers that feed Slice 6.3. Keep imported passwords, bookmarks and resume bytes out of tool results and logs.

Acceptance: a synthetic two-task fixture cannot operate on the other task's tab, account or partition; a verification interruption blocks only the dependent task; imported credentials never appear in results or logs.

#### Slice 6.6 — outbound completion without a live provider

Owners: `employment-outbound`, `employment-actions`, DSH Schedule, `employment-memory`.

Implement deterministic rule-based reply classification first (optional versioned model judge only behind recorded evidence/rubric, both recording their version), queue follow-ups through DSH Schedule and cancel them before send on a reply or opt-out, extend suppression across campaigns, and define the bounded inbound polling seam. Keep the production mail adapters (AgentMail default; Gmail when connected for sending) and live-account tests external, exercised through a provider double until credentials exist.

Acceptance: a reply or opt-out cancels a queued follow-up before dispatch; suppression survives across campaigns; classification records its evidence and version; planning performs zero external writes.

#### Slice 6.7 — release gates, live checklist and branch hygiene

Record the credential and live-validation checklist for portal, mail and realtime providers, marking which acceptance scenarios are fixture-covered and which need live accounts. Refresh the progress and diagram records, land the branch through review, and keep all keyless suites and repository gates green. Checklist: [LIVE-VALIDATION.md](../../../employment/tools/LIVE-VALIDATION.md).

Acceptance: the local gates are green on a clean tree; the checklist explicitly names every remaining live-only validation and the credentials it needs.

Explicitly deferred by this phase: production mail adapters (AgentMail default, Gmail when connected for sending) and live-account validation, production realtime provider adapters, monetary CAPTCHA spending policy, claim-preserving resume rewriting or original-layout editing, and an optional Notion projection. The existing inline in-harness browser is the only browser runtime; no separate browser provider is planned.

### Phase 7 — live Interview provider and allowance

Diagram: `interview-tools`, `interviewer`, `feedback`, `local`.

Build provider-agnostic realtime scaffolding in the Interview package without shipping a fake realtime provider: a capability descriptor and provider registry covering transport, audio formats, barge-in/VAD, transcript/function-calling events, token/secret issuance, session-length/spend limits and retention mode. Keep ordinary text and local record-and-review available, and test the lifecycle through boundary doubles only. Reuse the existing microphone/camera lifecycle. Recommended adapter order once credentials exist: Google Gemini Live first, OpenAI gpt-realtime-2.1 (or mini) second, xAI optional; avoid OpenAI gpt-live-1.1 first because of two-system billing.

Configure provider/model, opaque credential reference, Host-enforced duration and spend caps, capture/retention settings and disconnect fallback. Use short-lived client credentials when supported. Handle speech turns, interruptions, playback cancellation and reconnect without repeating or losing answers; release all devices on exit. Camera and recording choices remain explicit. Persist score evidence against answer segments and rubric dimensions; avoid unsupported numerical hiring/readiness probabilities.

Acceptance: interrupting the interviewer stops playback, disconnect preserves progress, budget expiry stops provider use, all devices release on exit, and the text/record-and-review fallback remains usable. Main memory remains inaccessible beyond the preparation scope.

### Phase 8 — evaluation, replay and releases

Diagram: `traces → evals → pass → improve → traces`, then `release`.

Introduce `packages/experimental/employment-evals` using DSH session logs, snapshot tooling and structured domain receipts. Begin with baseline fixtures in Phase 0 and expand with every phase; this phase completes reporting and release gating rather than postponing tests until the end.

Every run manifest binds session/task/profile IDs, profile/playbook/model/tool versions, context/source revisions, action/artifact IDs, elapsed time, token usage, price source/version and observed errors. Costs without a known price remain unknown, not zero. Keep traces local by default; explicitly inspect resolved telemetry configuration and disclosure before enabling any external exporter.

Three suites: Apply checks truth, exact identity, artifact/form QA, receipts, duplicates and recovery; Outbound checks contact relevance, supported claims, recipient/payload, suppression, reply handling and unknown sends; Interview checks imported-context adherence, answer-grounded rubrics, follow-ups, isolation and voice latency. Use deterministic checks for IDs, bytes and authority; model judges handle semantic quality with rubric/model versions and retained evidence. A judge cannot override a failed hard check.

Replay failed cases through revised profile/tool/policy versions, then run held-out cases. Release a tested profile version with a rollback target and recorded dataset/results. Release decisions are independent for main and Interview profiles. Compare against stock DSH with the same model, inputs, access and budget; measure confirmed completion, factual/authority violations, recovery, user interventions, time and cost. Synthetic success is not a demonstrated hiring advantage.

## 5. Migration and implementation discipline

1. Back up current Apply storage, settings, vault metadata and recording indexes. Preserve existing IDs and session preset IDs. No credentials or private artifacts enter repository fixtures.
2. Add shared-memory records alongside the current Apply data, then migrate through deterministic, versioned import checkpoints. Preserve legacy IDs in mappings. Ambiguous tenant/role matches require reconciliation; never invent identity from a title or URL substring.
3. Maintain one writer for each migrated record. Retire legacy writes at cutover; keep existing UI/remotes as adapters until their consumers move. Preserve source records for audit and rollback. Database rollback restores a compatible backup when needed; a code rollback must not assume an older reader understands new data.
4. Evolve persistence types and schemas explicitly. Do not assume incrementing a domain version migrates stored data. Follow repository persistence acknowledgements, adjacent Session migration rules and upgrade-guide requirements when changing released behavior.
5. For every implementation slice, update affected README/JSDoc, localized UI text and keyless session snapshots. Use session projections for session-derived views. Build new behavior as Cordis plugins on existing hooks.
6. Validate each slice with focused behavior/fixture tests, relevant client checks, and the repo-wide static gates listed in the slice sequence; after source changes run the required build artifacts/check sequence. Avoid a broad UI redesign. Refresh this comparison table whenever a diagram node changes or a phase lands.

## 6. Verification performed for this plan

Ran with the repository-supported Node 24.22.3:

```sh
pnpm exec vitest run \
  packages/experimental/employment-apply/tests/apply-core.spec.ts \
  packages/experimental/employment-apply-protected/tests/guard.spec.ts \
  packages/experimental/employment-automation/tests/runner.spec.ts \
  apps/desktop/tests/employment-vault.spec.ts
```

Result: 4 test files, 22 tests passed. These establish the tested local behaviors only. The guard fixture does not exercise the real scheduled-run/domain-tool composition; the account/browser fixture bypasses model dispatch and was inspected, not run in this planning pass. No live account, employer submission, paid CAPTCHA, realtime service, full build or full suite was exercised. No employment-domain session snapshot was found by searching the current session snapshot descriptors.

The two engineering handoffs were used as overlapping requirements/evidence sources, particularly exact identity, immutable artifacts, uncertain outcomes, task-local recovery, source-backed outreach and rehearsal isolation. Historical account/tool allowances in those reports are not fresh authorization to act on external services.

## 7. Recommended first implementation slice

Implement Phase 0 plus the smallest Phase 1 path: real preset composition tests, correct tool admission, a shared versioned candidate/role memory service, bounded logged context, and an Interview reader that can import an allowed record while all main-write routes are denied. This produces a working vertical slice of the diagram's central architectural decision before expanding portal automation, outbound sends or realtime voice.
