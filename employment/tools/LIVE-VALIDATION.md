# Live-validation checklist

This checklist records what the Employment deployment verifies with local fixtures and what still requires live credentials, accounts or provider access. No live portal, mailbox, paid CAPTCHA, OAuth consent or realtime provider has been exercised; fixture results do not establish live-account, provider-policy or hiring outcomes. `pnpm run tools:employment` reports whether named credential environment variables exist without connecting or printing values.

## Credentials and setup

| Credential or setup | Where it lives | Needed for | Live-only checks |
| --- | --- | --- | --- |
| Model provider key or local model route (`DEEPSEEK_API_KEY`, `DEEPSEEK_BASE_URL` or Models/Ollama setup) | Models settings or credential reference; never profile YAML | Running any model-driven Apply, Outbound or Interviewing Session | Provider/model reachability, tool-calling and real cost/rate behavior |
| OpenCode Go provider key (`OPENCODE_API_KEY`, or provider key saved through Settings > Models for the built-in `opencode-go` route) | Opaque credential reference in `llm-pi-ai.providers.opencode-go.apiKeyEnv` or the provider sign-in record; never profile YAML | Live model calls for Apply/Outbound/Interview practice, semantic eval judge and provider smoke; use the built-in `opencode-go` tariffic catalog | Real model routing/tool-calling, rate limits, cost and model-version behavior; `tools:live --live` performs a read-only `/models` probe |
| `BRAVE_SEARCH_API_KEY`; optional `DEEPSEEK_API_KEY` | Credential reference read by `web-search-brave`; select provider in Plugins > Web search and fetch | Independent job discovery and research | Subscription entitlement, endpoint latency and live incomplete-coverage reporting |
| Portal account passwords and generated recovery secrets | Apply capabilities -> Main vault, encrypted with Electron OS safeStorage | Creating or signing in to an employer portal | Real account creation, password fill, verification delivery, MFA, account lock or portal acceptance |
| Optional saved passwords and CAPTCHA key | Plugins > Apply capabilities (browser actions and account creation need no per-site setup) | Existing-portal login, CAPTCHA solving and visible-browser actions | Portal session limits and actual visible-browser compatibility |
| Model vision (default, no key), `TWOCAPTCHA_API_KEY` (saved 2Captcha key in Apply capabilities), or optional local/open-source solver endpoint (`DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER=local`, `DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL`) | Default model solver uses the selected image-capable model plus `browser_screenshot`/`browser_click_at`; alternatives set in Apply capabilities and Settings > Preferences > Apply automation | Interactive visual CAPTCHA solving, paid token solving or local solver attempts | Real interactive challenge acceptance by portals, provider credit/spend for paid solving, local endpoint response/token shape and latency; a saved key is required only for 2Captcha. |
| `AGENTMAIL_API_KEY` or AgentMail OAuth authorization | Plugins > AgentMail at `https://mcp.agentmail.to/mcp` | Recommended default outbound mailbox and receipt delivery | Interactive OAuth or API-key connect in Plugins > AgentMail, mailbox ownership, send adapter delivery, polling and thread IDs. Provider smoke via `pnpm run tools:live -- --live` checks API-key reachability only and never prints the key or message bodies. |
| Google OAuth Desktop client ID and optional client secret reference | Configured once by the operator; secret stored through the credential service | Gmail and Google Calendar connections | Real browser OAuth consent screen, PKCE callback, token refresh, revocation and provider policy. Sign in interactively in Plugins > Gmail or Google Calendar; never place tokens in profile YAML. |
| Gmail user consent with `https://www.googleapis.com/auth/gmail.readonly`; add `https://www.googleapis.com/auth/gmail.send` only for an account connected to send | Plugins > Gmail at `https://gmailmcp.googleapis.com/mcp/v1` | Read-only application receipts/replies; optional Gmail send adapter | Real inbox search, Spam/Trash coverage, threading, send-scope consent and send delivery |
| Google Calendar user consent with `https://www.googleapis.com/auth/calendar.readonly` | Plugins > Google Calendar at `https://calendarmcp.googleapis.com/mcp/v1` | Availability lookup and interview scheduling | Real calendar read; invitation writes still need a separate explicit authority and are not built |
| Notion workspace consent | Existing Notion connector | Optional human-readable tracker projection | Consent, page read-back and revision reconciliation; projection outbox is not built |
| Google Gemini Live credential reference (recommended first adapter) or OpenAI Realtime credential reference (`gpt-realtime-2.1` or mini, second) | Opaque `credentialRef` plus explicit consent, spend cap and price basis configured in Settings > Preferences > Live interview (`employment-interview-realtime`); `examples/realtime.example.json` stays disabled while `maxSpendUSD` is unset | Live voice interview through the built-in Gemini Live and OpenAI Realtime adapters in `employment-interview` | Real provider credential issuance (Gemini ephemeral auth token / OpenAI ephemeral client secret), WebSocket/audio transport, turn detection/barge-in, Host session/spend caps against real billing and disconnect recovery; OpenAI WebRTC transport is not shipped |
| Local SenseVoice model download and OS microphone/camera permissions | Deployment home model files and macOS/Electron permission prompts | Local record-and-review transcription and optional live microphone/camera capture | Real model download, CPU inference latency/accuracy, device capture and release, permission denial and recording deletion |
| macOS Accessibility and Screen Recording permissions | OS settings; optional Computer Use fallback bundle | Non-DOM controls when Computer Use is explicitly enabled | Native control operation through the fallback bundle; not required for the inline CDP browser |
| Desktop notification permission and local OS safeStorage | Browser/OS permission prompt and Electron Main | Optional desktop notification channel and vault encryption | OS permission prompt, unfocused delivery, relaunch persistence and truthfulness of encrypted recovery |
| Live Schedule delivery and recovery | Running Desktop/Headless Host with an awake machine and configured model route | Recurring Apply/Outbound runs and recovery wakeups | Real scheduled occurrence delivery into the target Session, restart recovery of a missed occurrence, notification deep link and no duplicate delivery. Run `pnpm run tools:check-schedule` for the in-process Schedule service delivery/restart check, then complete the manual Desktop run below. |

## Portal and Apply validation

Fixture-covered locally:

- Exact role identity, primary-source JD snapshots, alias merge, changed-JD staleness and incomplete sourcing coverage are pinned by `employment-apply` tests (`postings.spec.ts`, `tools.spec.ts`, `apply-core.spec.ts`) and the keyless `employment-apply` recorded session.
- Account state, form draft bindings, restart persistence, stale fact/draft refusal, verified-upload parsed fields and verified submission/receipt completion are pinned by `account-draft.spec.ts`, `submission.spec.ts`, `tools.spec.ts` and `employment-phase2-gate.spec.ts`.
- Browser actions without prior grants, action reservation/claim fencing, lost-response reconciliation, uncertainty across restart, CAPTCHA attempt and spend-cap refusal before solver spend, local solver endpoint parsing, solver/pricing-basis refusal, unknown-submission notification and CAPTCHA spend dedupe are pinned by `journal.spec.ts`, `submission.spec.ts`, `tools.spec.ts`, `budgets.spec.ts`, `actions.spec.ts`, `employment-phase2-gate.spec.ts`, `employment-action-recovery.spec.ts`, `employment-vault.spec.ts`, `employment-captcha-local.spec.ts` and `employment-apply-browser.spec.ts`. Install its browser with `corepack pnpm --filter @deepseek-ai/dsh-desktop exec playwright install chromium`; when Chromium is absent the four tests skip with that explicit install instruction instead of failing the suite. Main broker ownership behavior is also covered directly by `employment-browser-ownership.spec.ts`.
- Browser interruption classification, task-local checkpoint clearing, account credential-reference probing and read-only verification-message correlation are pinned by `employment-apply` tests, `employment-browser-ownership.spec.ts` and `employment-vault.spec.ts`; imported passwords, bookmarks and resume bytes are excluded from tool results and logs.
- Protected preset isolation, Apply manifest admission and composition boot are pinned by `employment-policy`, `employment-apply-protected` and `packages/bundle/employment` tests.

Still live-only:

- Discovery against a real employer ATS or search result set, including freshness, closed roles, exact tenant/requisition normalization, anti-bot behavior and CAPTCHA acceptance.
- Real account creation or login, password filling into an employer form, verification message delivery through Gmail or AgentMail, one-time-code/MFA handling and recovery secrets.
- Real browser process restart preserving account-and-origin partitions and logins, actual attachment upload/parser output on an ATS, and visible Electron debugging/CDP compatibility with real portal pages.
- Real interactive model-vision CAPTCHA attempts on live portals (screenshot reasoning, coordinate clicks and challenge acceptance), actual paid CAPTCHA solving with a funded key and real spend, or a local/open-source endpoint token accepted by a real portal; the action ledger enforces weekly attempt and estimated USD spend limits atomically before paid solver requests, but real provider billing and challenge acceptance remain external. Conservative spend cap, per-attempt price and price metadata are prefilled and editable.
- Real submitted applications and receipt evidence from employer pages or mail; confirmation of unknown submissions and any provider-side lockout or duplicate-prevention behavior.
- OS safeStorage behavior on the release-signed app and real print/install/launch permissions.

## Mail and Outbound validation

Fixture-covered locally:

- Production AgentMail and Gmail adapters are mounted by `packages/experimental/employment-mail` from **Settings > Preferences > Mail** or the bundle config: HTTP doubles pin bearer/API-key auth, Gmail OAuth grant scope checks (read-only grants refuse sends with `gmail.send` guidance), token refresh and concurrency, raw RFC 822 encoding, send receipts, lookup/action-search reconciliation with recipient/body-hash verification, bounded read-only polling (`include_spam`/`include_trash` for AgentMail, `includeSpamTrash=true` + `in:anywhere` for Gmail), retry/backoff, truncation and missing-credential failures without logging bodies or secrets. Disabled selection mounts neither provider nor poller.
- Durable inbound polling cursors and message-id deduplication across restarts are pinned by `employment-outbound/tests/{outbound,tools}.spec.ts`; `employment-mail/tests/{agentmail,gmail,oauth-grant,http,plugin,live}.spec.ts` keep live calls env-gated behind `DSH_EMPLOYMENT_LIVE=1` and explicit credentials.
- Contact normalization, suppression blocking drafts and closing open threads, versioned messages, durable restart state and cross-campaign suppression cancellation are pinned by `employment-outbound/tests/outbound.spec.ts` and `tools.spec.ts`.
- Deterministic reply classification with recorded rule evidence/version, optional rubric-versioned judge ordering and invalid judge rejection are pinned by `employment-outbound/tests/reply.spec.ts`.
- Follow-up creation through a Schedule double without provider sends, cancellation before dispatch on reply/opt-out/suppression, action-ledger dispatch only when due, and zero external writes while planning are pinned by `employment-outbound/tests/tools.spec.ts`.
- Bounded read-only inbound polling (message/character caps, cursor forwarding, validation), new-thread linking, unknown/suppressed sender skipping, classification and reply-triggered cancellation are pinned by `employment-outbound/tests/inbound.spec.ts` and `tools.spec.ts`.
- Send/reconciliation provider doubles, ambiguous outcomes staying unknown, recovery Schedule wakeups, idempotent release/fail reconciliation and unknown-send notification deduplication are pinned by `employment-outbound/tests/{outbound,tools,recovery}.spec.ts` and `employment-actions/tests/wakeup.spec.ts`.
- Connector read-only admission and mutation refusal, OAuth protocol shape and credential-reference storage for AgentMail/Gmail/Calendar are pinned by connector plugin tests and `employment-policy/tests/policy.spec.ts`; the keyless `employment-outbound` recorded session pins the tool schema.

Still live-only:

- Real AgentMail and Gmail sends, attachments, bounce handling, provider thread identifiers, receipts, real OAuth/API-key connection, Google client registration/consent, refresh/revocation, send-scope consent and provider policy compliance. Local HTTP doubles do not prove live service compatibility.
- Live inbox/Spam/Trash polling, rate limits and provider-side cursor behavior; durable local cursor/dedupe behavior is fixture-covered.
- Live reply/opt-out handling against a real mailbox and cross-campaign suppression persistence across a real Desktop restart; provider-side suppression synchronization is not implemented.
- Optional judge execution against a configured model provider with a recorded rubric version and model budget; only the seam and validation are tested locally.
- Real Schedule wakeup delivery for recovery and follow-up dispatches inside the running Desktop Host, and actual receipt/reply timing across mail providers.

## Realtime interview validation

Fixture-covered locally:

- The existing local record-and-review path is pinned by `apps/desktop/tests/employment-interview.spec.ts`, `employment-interview/tests/{analysis,controller,room,notifications}.client.spec.ts(x)`, `practice.spec.ts` and `tests/context.client.spec.tsx`: pre-join room, explicit microphone/camera controls, local chunked capture with mocked media devices, timestamped transcript persistence, debrief draft, media analysis, deletion, notification deduplication and release-once media leases.
- Interview preparation scope, immutable imports, staleness, selector isolation, no main-memory write-back and the keyless `employment-interview` recorded session are pinned by `employment-interview/tests/practice.spec.ts` and `packages/bundle/employment` tests.
- Provider-agnostic realtime scaffolding is pinned by `employment-interview/tests/realtime.spec.ts` through boundary doubles: descriptor registry validation, allowance resolution including an unset spend cap staying disabled, short-lived credential checks, Host duration and spend expiry stopping provider use, audio/video sends under Host caps, remaining time, explicit interruption and barge-in stopping playback, disconnect/progress preservation, reconnect from the last persisted final sequence without duplicate segments, sponsor device release on disconnect/exit, fallback availability, and rubric evidence linked to persisted answer segments and optional dimensions.
- Gemini Live (`realtime-gemini.ts`) and OpenAI Realtime (`realtime-openai.ts`) adapters are pinned by `realtime-gemini.spec.ts`, `realtime-openai.spec.ts`, `realtime-socket.spec.ts`, `realtime-plugin.spec.ts` and `realtime.client.spec.tsx` over HTTP/WebSocket doubles: short-lived Gemini auth-token and OpenAI client-secret issuance, credential refusal and abort, 16 kHz/24 kHz Gemini audio formats, 24 kHz OpenAI PCM, VAD/barge-in, transcripts, function-call forwarding, playback cancel, goAway/error/close disconnect, provider/credential resolution through the credential service, disabled/consent-withheld mounting, Settings > Preferences > Live interview controls, and explicit end cleanup/fallback copy. Live issuance tests skip unless `DSH_EMPLOYMENT_LIVE=1` and provider keys are present.

Still live-only:

- Real Gemini Live and OpenAI Realtime credentials, credential-issuance endpoints, WebSocket compatibility, audio transport, turn detection/barge-in audio cancellation, reconnect behavior and latency under real network/device conditions; OpenAI WebRTC transport is not shipped in this build.
- Real microphone and camera permissions/capture, device selection/release on the release build, OS interruption handling and actual local audio/video recording quality.
- Real SenseVoice model download, CPU inference latency/accuracy and real local transcription for a recording.
- Real retrieval of provider pricing/rate limits and verification that Host-enforced duration/spend caps match provider billing; `examples/realtime.example.json` remains a disabled configuration example.

## Provider smoke and Schedule checks

`pnpm run tools:live` reports credential presence and pending manual checks without network access or secret output. Add `--live` (and set `DSH_EMPLOYMENT_LIVE=1`) to perform read-only provider smoke requests:

- Brave Search (`BRAVE_SEARCH_API_KEY`) read-only search probe.
- DeepSeek (`DEEPSEEK_API_KEY`, optional `DEEPSEEK_BASE_URL`), OpenAI (`OPENAI_API_KEY`) and OpenCode Go (`OPENCODE_API_KEY`, optional `OPENCODE_GO_BASE_URL`) model-list reachability probes.
- Ollama (`OLLAMA_BASE_URL`, optional `OLLAMA_API_KEY`) local tags probe; skipped when the endpoint is unreachable.
- AgentMail (`AGENTMAIL_API_KEY`) read-only inbox-list probe using the documented REST endpoint; OAuth connections must be signed in through Plugins > AgentMail.
- Google OAuth (`GOOGLE_OAUTH_CLIENT_ID` presence only), Gmail/Calendar consent, portal smoke, and live Desktop Schedule delivery are reported as `pending-manual` with the exact UI steps; the tool never opens a browser, accepts consent, sends mail, solves a CAPTCHA, submits an application or prints secrets.

`pnpm run tools:check-schedule` boots the real `@deepseek-ai/dsh-schedule` service over in-memory durable storage, creates a task for an existing Session, delivers it through the real runtime, confirms the Schedule-sourced message identity and delivery receipt, then disposes and reopens the durable medium to confirm the task and delivery history survive a restart. It uses no network or model credentials and is a local service check; a live Desktop occurrence and missed-occurrence recovery still require an awake Host and are recorded below.

### Live evidence table

Record each external verification with date, provider/account kind, result and non-secret evidence (session id, receipt hash or status). Leave rows `not run` until performed; never commit credentials, tokens, cookies, message bodies or application receipts.

| Date | Check | Provider/account kind | Result | Non-secret evidence |
| --- | --- | --- | --- | --- |
| 2026-12-17 | `tools:check-schedule` real Schedule service delivery and durable reopen | In-memory local service | passed | delivered message and receipt survived reopen; live Desktop occurrence still pending |
| 2026-12-17 | `tools:release-check` static release invariants | Repository configuration | passed (local-package scan skipped) | bundle layering, disabled defaults, vault safeStorage, rollback metadata, package policy, secret scan passed |
| 2026-12-17 | Brave Search read-only probe (`tools:live --live`) | API key absent | skipped | missing `BRAVE_SEARCH_API_KEY`; pending external |
| 2026-12-17 | DeepSeek model reachability | API key absent | skipped | missing `DEEPSEEK_API_KEY`; pending external |
| 2026-12-17 | OpenAI model reachability | API key present in developer environment | passed | read-only `/v1/models` HTTP 200; not release-account qualified |
| 2026-12-17 | `tools:live --live` summary | Developer environment keys | OpenCode Go/OpenAI/Ollama passed; Brave/DeepSeek/AgentMail skipped | read-only probes only; no sends/bodies/keys printed; OAuth/portal/Schedule pending manual |
| 2026-12-17 | Unsigned local macOS arm64 package build | Local Electron app (`--unsigned --dir`) | passed | `Employment.app` assembled; packaged runtime Host/Web/Office smoke passed; `tools:release-check -- --app` passed 7 local checks |
| 2026-12-17 | OpenCode Go provider (`opencode-go` / `deepseek-v4.1-flash`) | OpenCode API key via `OPENCODE_API_KEY` | passed | DSH headless reply and real Apply `apply_answers` tool calls via OpenCode Go; `tools:live` read-only `/models` probe HTTP 200 |
| 2026-12-17 | Live semantic judge (`tools:evals --live`) | OpenCode Go `deepseek-v4.1-flash` + explicit baseline | passed | 3 tuning + 3 held-out judge decisions approved in temp `live-main`/`live-interview` artifacts; x-opencode-session header supplied; fixture baseline remains separate |
| 2026-12-17 | OpenAI Realtime credential issuance and GA WebSocket handshake | OpenAI API key (`gpt-realtime-2.1`) | passed | ephemeral client secret issued; GA `/v1/realtime` WebSocket accepted `session.update` after dropping beta subprotocol and moving `turn_detection` under `audio.input`; full microphone/audio UX still pending |
| 2026-12-17 | Ollama local tags | Local endpoint | passed | read-only `/api/tags` HTTP 200 in developer environment |
| not run | AgentMail API-key smoke / OAuth sign-in in Plugins | API key or OAuth | pending manual | — |
| not run | Google OAuth consent in Plugins > Gmail/Calendar | User OAuth | pending manual | — |
| not run | Portal smoke with real account creation, pasted-URL sourcing, visible browser and configured CAPTCHA solver/pricing | User portal account | pending manual | — |
| not run | Live Desktop Schedule occurrence and missed-occurrence recovery | Running Host + model route | pending manual | — |
| 2026-12-17 | Unsigned local packaged app build, launch, runtime smoke and `--app` scan | Local package | passed | `Employment.app` at `.desktop-build/targets/mac-arm64/unsigned-artifacts/mac-arm64`; app process created profile and served `dsh web`; packaged runtime Host/Web/Office smoke and `tools:release-check --app` passed; explicit OS permission prompts remain manual |
| not run | Apple Developer ID signed/notarized build | Apple certificates | pending-external | — |
| not run | Windows signed installer | Windows certificate | pending-external | — |

## Release and packaged-app validation

- Run `pnpm run tools:release-check` for bundle layering, disabled defaults, vault safeStorage guards, update/rollback metadata, package-content policy, secret/log/artifact scanning and external gate status. Run `pnpm run test:employment` for deployment layering and release-check tests. The detailed checklist and evidence table live in [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md).
- Unsigned local packages (`pnpm run package:desktop:mac:arm64:unsigned --dir`) are for local smoke checks only. Apple Developer ID signing and notarization and Windows code signing require external certificates and notarization credentials and remain external release gates; no signing material belongs in the repository or profile YAML.
- Packaged-app OS permission, desktop notification, microphone/camera recording and local SenseVoice transcription verification steps are recorded in [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md); results stay pending until performed on the target OS.

## Other live-only checks

- Brave Search key entitlement and real incomplete-coverage behavior against the live Brave endpoint.
- DeepSeek or other model provider sign-in, local Ollama reachability and real model cost/rate limits.
- Optional Google Calendar read and Notion projection, including explicit authority separation for invitation writes.
- Explicitly configured semantic eval judge model/provider credentials, rubric baseline run, held-out evaluation and paired stock-DSH benchmark commands. `LlmEvalJudge`/`createContextLlmEvalJudge` enforce explicit settings, opaque credential resolution, timeout/output/call/spend bounds and `validateJudgeDecision` fail-closed parsing; HTTP/context doubles pin the adapter. `pnpm run tools:evals` and `pnpm run tools:benchmark` run the keyless fixture path and write secret-free artifacts to `employment/tools/eval-artifacts/`; `--live` runs only with explicit `EVAL_JUDGE_*` / `CAREER_HARNESS_BENCH_COMMAND` + `STOCK_DSH_BENCH_COMMAND` environment configuration and otherwise reports skipped. A live judge baseline for the configured judge model/version is supplied through `EVAL_BASELINES_PATH`; OpenCode/OpenCode Go also receive the required `x-opencode-session` header (`EVAL_JUDGE_SESSION_ID` overrides it). Real model behavior, provider compatibility and hiring-outcome validity remain external.
- Desktop notification permission/delivery, OS-level safeStorage vault behavior and Apple/Windows signing or notarization on a packaged release; see the release checklist evidence table.

## Local verification limits

All commands above run with provider doubles or keyless recorded fixtures. A green local gate proves the seams, persistence and refusal behavior listed for fixture-covered items; it does not prove live provider compatibility, external authorization or a real employer outcome. Use this checklist to record each external verification before enabling a live workflow.
