# Employment tool stack

Reviewed on 7 December 2026. This records the installed plugin choices and remaining domain work. Repository metadata, reviewed commits, licenses, and package versions are recorded in [sources.lock.json](sources.lock.json); machine-readable integration states are in [catalog.json](catalog.json).

The desktop currently has the original DSH application, employment identity, three session partitions, shared durable memory and action state, notifications, scheduling, and the Apply/Outbound/Interviewing tool families. Each user connects their own accounts in Plugins. Local protocol/browser fixtures validate integration behavior; no live user accounts, paid CAPTCHA calls, employer submissions, mail sends or realtime sessions were used for verification. The [live-validation checklist](LIVE-VALIDATION.md) maps fixture-covered scenarios to remaining live-only validations and the credentials each needs.

## Selected components

| Capability | Selection | Current state and remaining work |
| --- | --- | --- |
| Visible browser | Existing DSH Electron sidebar browser | Main-owned Apply broker operates the visible guest; Employment tab leases bind task + session + account and persistent partitions are keyed by account + origin, while generic Browser tabs stay workspace-scoped. Real account/portal sessions and process-restart login reuse remain live-only. |
| Browser automation | Main-owned Apply broker on the visible Electron guest; Playwright is test-only | The inline browser is the single Employment browser runtime; no external browser provider is planned. Playwright remains a test harness, and fixture flows cover the broker/ownership path while real portal compatibility remains live-only. |
| Computer use | Existing DSH Computer Use bundle | Optional fallback for native controls. Not enabled; requires macOS Accessibility and Screen Recording permissions. |
| CAPTCHA | [2Captcha official JavaScript SDK](https://github.com/2captcha/2captcha-javascript), MIT; optional local solver endpoint | External paid service plus an explicitly configured local endpoint adapter. 2Captcha worker wired for reCAPTCHA v2 and Turnstile; automatic solving is disabled by default unless a solver, weekly USD spend cap, per-attempt price and price source/version are configured. Exact-origin grants bound attempts and time, and the action ledger atomically reserves attempts and estimated spend before any solver request, settling or releasing cost on outcome; manual completion remains the fallback. Live solving and portal acceptance remain untested. |
| Main mailbox | [AgentMail official MCP](https://github.com/agentmail-to/agentmail-mcp), REST API and [Node SDK](https://github.com/agentmail-to/agentmail-node), MIT clients | Recommended default send and poll adapter, implemented in `packages/experimental/employment-mail` behind `ctx.outboundProvider`/`ctx.outboundInboundPoller`: OAuth connector grant or `AGENTMAIL_API_KEY` credential reference, bounded reads including spam/trash, recipient/body-hash reconciliation and durable cursor dedupe. Select it in **Settings > Preferences > Mail**. Local HTTP doubles pass; a live connected mailbox remains external. |
| Existing email | [Google Gmail MCP](https://developers.google.com/workspace/guides/mcp-server-tools) and Gmail REST API | Official endpoint verified in documentation: `https://gmailmcp.googleapis.com/mcp/v1`; connector is read-only by default (`gmail.readonly`) with advanced app registration and per-user consent. The production adapter reads the connector OAuth grant, refuses sends unless the grant has both `gmail.readonly` and `gmail.send`, and polls with `includeSpamTrash=true` + `in:anywhere`. Local protocol and HTTP fixtures pass; live Google compatibility remains unverified. |
| Calendar | [Google Calendar MCP](https://developers.google.com/workspace/guides/mcp-server-tools) | Official endpoint verified in documentation: `https://calendarmcp.googleapis.com/mcp/v1`. Read-only plugin wired; app registration precedes each user’s consent. Live consent and availability reads remain unverified, and event/invitation writes still need a separate explicit authority. |
| Optional tracker | [Notion hosted MCP](https://developers.notion.com/docs/mcp), using DSH's existing connector | Connector bundle is loaded and each user authorizes their own workspace. Publish a projection of local records; preserve revision numbers and reconcile writes. |
| Interview recording | Electron `getUserMedia` + [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder) | Wired in [employment-interview](../../packages/experimental/employment-interview/README.md): explicit start/stop, local file, playback, timestamped transcription and deletion. Camera capture remains. |
| Local transcription | Existing DSH SenseVoice provider; [whisper.cpp](https://github.com/ggml-org/whisper.cpp), MIT, as an alternative | Enabled in the employment composition with SenseVoiceSmall int8 and Silero VAD under the deployment home. The renderer converts recordings to 16 kHz mono WAV and stores VAD segment boundaries with the transcript. Compare English/accent accuracy before changing the default; [faster-whisper](https://github.com/SYSTRAN/faster-whisper), MIT, remains an alternative. |
| Live mock interview | [OpenAI Realtime](https://developers.openai.com/api/docs/guides/realtime) or [Gemini Live](https://ai.google.dev/gemini-api/docs/live) | Gemini Live (WebSocket, 16 kHz input / 24 kHz output, VAD/barge-in, transcripts, function calls, short-lived auth tokens) and OpenAI Realtime `gpt-realtime-2.1`/mini (WebSocket events, short-lived client secrets) adapters are built in `employment-interview` and mounted only when **Settings > Preferences > Live interview** has consent plus an explicit spend cap and price basis. Host duration/spend caps, remaining time, interruption/reconnect/device-release lifecycle, durable transcript/rubric evidence and local record-and-review remain available; xAI and WebRTC transport are not shipped. Live credentials and audio validation remain external. |
| Discovery and research | Employer ATS feeds and HTTP; [Brave Search](https://brave.com/search/api/) provider; optional [JobSpy](https://github.com/speedyapply/JobSpy), MIT | Brave Search is wired as the first independent provider beside DeepSeek and is selectable in web settings; live key validation remains external. Prototype ATS sources not migrated. Track freshness, incomplete coverage, employer tenant, exact requisition identity, and closure. |
| Search service | [Brave Search API](https://brave.com/search/api/); optional self-hosted [SearXNG](https://github.com/searxng/searxng), AGPL-3.0 | Brave Search registered in base composition with `BRAVE_SEARCH_API_KEY` credential reference and selectable beside DeepSeek. Self-hosted SearXNG remains an optional later adapter; no cloud search account is verified live. |
| Documents | Existing DSH document/runtime support; [pdf-lib](https://github.com/Hopding/pdf-lib), MIT, and [PDF.js](https://github.com/mozilla/pdf.js), Apache-2.0 | Resume tools import source PDFs, select verbatim paragraphs for a listing, generate a separate layout, render pages and validate exact upload bytes. Original-layout editing and OCR are not implemented. Prototype PyMuPDF usage needs an explicit AGPL/commercial licensing choice. |
| Jobs and reminders | Existing DSH Jobs and Schedule | Apply and Outbound recovery use durable one-shot Schedule wakeups with bounded follow-up; blocked drafts, unknown sends/submissions and scheduled-run outcomes produce durable notifications and task-local blockers. Live Schedule delivery and inbound wakeups still need an awake machine or always-on worker. |
| Desktop reminders | [Electron notifications](https://www.electronjs.org/docs/latest/api/notification), MIT | Durable in-app notifications are built with acknowledgement, deduplication, deep links and an opt-in desktop channel. Live OS notification permission and desktop delivery remain live-only; quiet hours are not implemented. |
| Durable records | SQLite, immutable artifacts, transactional action journal | Shared versioned main memory, OS-encrypted secret references, atomic action budgets/journal, durable outbound state, notifications and task checkpoints are wired. Notion remains an optional unbuilt projection. |
| Contact research | Public employer evidence; optional [Apollo API](https://docs.apollo.io/) | Separate address validity from current remit. Commercial access depends on entitlement; no account or connector configured. |

## Connections and credentials

The [disabled mail/calendar examples](examples/mail-calendar.patch.yml) are configuration proposals. Nothing loads them automatically. They have no working secrets and do not authorize any external action.

- AgentMail: recommended default send adapter. Connect through Plugins > AgentMail with OAuth or save `AGENTMAIL_API_KEY` as a credential reference; no secret belongs in profile YAML. The official MCP repository identifies its hosted server as the current tool implementation; the pinned `agentmail-mcp` 1.1.0 stdio bridge is a documented client route. Connector tools admitted to presets are read-only for model dispatch; use a narrow outbound send adapter through the action ledger rather than exposing unrestricted send tools to every session.
- Google: follow [official setup](https://developers.google.com/workspace/guides/configure-mcp-servers) and [security guidance](https://developers.google.com/workspace/guides/configure-mcp-security). Personal-account onboarding and a Desktop OAuth application are documented; do not assume a paid Workspace organization is mandatory. The flow still requires Google Cloud/OAuth configuration and account consent. Gmail starts with `https://www.googleapis.com/auth/gmail.readonly`; add `https://www.googleapis.com/auth/gmail.send` to that account's configured scope only when the user connects it for sending, then reconnect so consent grants the send scope.
- The installed plugins use MCP OAuth with PKCE, POST-only discovery and an optional registered client secret stored through the credential service. Google’s app registration is configured once by the app maintainer or self-hoster; users then connect their own accounts. Local fixtures verify the protocol, not live Google consent or provider policy.
- Google fallback: [workspace-mcp](https://github.com/taylorwilsdon/google_workspace_mcp), MIT, version 2.8.0, Python 3.11+. Its documented `--tools gmail calendar --read-only` mode narrows the initial surface. It requires its own Google OAuth client. Use this route if the hosted flow cannot fit the installed client, rather than silently widening scopes.
- Notion: workspace consent through the existing DSH connector. Treat write-back as an optional projection with an outbox and read-back checks.
- CAPTCHA: enter a 2Captcha provider API key in Apply capabilities and explicitly grant the site with action, attempt and expiry limits, or configure the optional local endpoint with `DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER=local` and `DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL`. Select the solver and enter a positive weekly USD spend cap, per-attempt price and price source/version in Settings > Preferences > Apply automation; without that basis solving stays disabled and manual completion is required. Credit is charged by the provider only after the ledger reserves the estimate; live pricing and portal acceptance remain external.
- Voice: provider-specific realtime credentials and an explicit allowance. Server-held long-lived credentials must not enter the renderer; use ephemeral client credentials where the provider supports them.

The Gmail and Calendar connections available to the Codex app do not automatically carry over to this standalone desktop application. No existing Codex tokens should be exported or copied into it.

Run `pnpm run tools:employment` to inspect local source availability and whether named credential environment variables are present. The report never prints their values, contacts a provider, or claims a connection is authenticated.

## Browser session ownership

The inline browser and the agent's browser must operate on the same authenticated portal session. Starting a separate Playwright window will not provide that property.

The broker drives the owned visible Electron guest. Employment tab leases bind task, Session and account, and persistent partitions are keyed by account and origin so the same account keeps its login while other tasks or accounts cannot address that tab; generic Browser tabs stay workspace-scoped. Draft checkpoints and recovery use the action ledger and Schedule wakeups. Real portal attachment compatibility and partition reuse across a Desktop process restart remain live-only; Playwright stays test-only.

[Browser Use](https://github.com/browser-use/browser-use) and [Stagehand](https://github.com/browserbase/stagehand) are maintained MIT alternatives with DSH experimental adapters. Keep them optional until a measured failure justifies another automation layer. Stagehand's current DSH adapter also needs a separately configured supported model route. Use computer control when DOM automation cannot reach a control, with visible progress and bounded retries.

## Interview audio, video, and realtime allowance

DSH already has experimental voice-input capture, microphone selection, resource cleanup, a speech-recognition interface, and a local SenseVoice provider. Reuse those pieces for dictation and capture lifecycle. They insert reviewable text into an unsent draft; they do not provide a saved audio/video interview or a live interviewer. The stock read-aloud bundle selects a vendor TTS provider, so it must not be enabled unchanged for this deployment.

Record-and-review needs microphone/camera permission, recording storage, transcription, and an ordinary review model. It does not need a realtime model. Start with audio recording, playback, timestamped transcription, and a grounded debrief; add camera capture as an explicit opt-in.

A live voice interviewer needs turn detection, interruptions, playback control, disconnect recovery, and a realtime-capable model route. Check capabilities separately for audio input, audio output, images, and streaming video. Do not treat a chat model selection or an audio-capable endpoint as permission to stream a camera.

The [proposed allowance fields](examples/realtime.example.json) cover provider/model, a credential reference, session duration, spend cap, explicit capture controls, camera default, and record-and-review fallback. The file is design input only: no runtime currently consumes or enforces it. An allowance with an unset spend cap must stay disabled. Confirm actual rate/pricing when selecting a model; no cost estimate is assumed here.

Local interview artifacts must remain distinct from verified candidate experience. Practice answers and hypotheticals cannot become resume facts automatically. Keep teaching and rehearsal inside Interviewing: explanation, one question at a time, answer, feedback, then the next question.

[LiveKit Agents](https://github.com/livekit/agents), Apache-2.0, is a later option for remote participants or managed media transport. It is unnecessary infrastructure for the first local record-and-review flow.

## Requirements carried from the retrospectives

The two engineering handoffs overlap; their chat counts must not be summed as independent evidence. They are requirements/evidence sources, not authorization to apply, send mail, or create invitations.

| Failure or requirement | Required integration behavior |
| --- | --- |
| Wrong employer or requisition match | Exact employer/tenant/requisition keys; no suffix or fuzzy-ID acceptance. |
| Stale or fabricated candidate claims | Versioned confirmed facts and claim-to-source links; invalidate pending documents when facts change. |
| Incorrect uploaded resume or ATS parser output | Immutable bytes and upload hash, rendered layout checks, post-upload field inspection. |
| Duplicate sends after uncertain responses | Transactional intent/action/receipt journal; reconcile ambiguous outcomes before retrying. |
| Work lost between chats or restarts | Durable task state, browser checkpoints, scheduler recovery, task-local blockers. |
| Replies missed outside Inbox | Verify Gmail Spam/Trash coverage and AgentMail routing; distinguish missing coverage from no reply. |
| Contact is valid but irrelevant | Separate address evidence, current remit, suppression, and role outcome. |
| Planning causes an external action | Scoped action grants checked by the domain controller; invitation authority separate from email authority. |
| Tracker reports completion prematurely | Canonical local records and revisioned projection; invited, accepted, and attended remain different states. |
| Interview readiness is overstated | Evidence-based debriefs; verified experience separate from practice; measure skills and motivation separately. |

Source handoffs: [employment retrospective](/Users/davejaga/careerops/output/employment-harness-retrospective-2026-12-04/ENGINEERING-HANDOFF.md) and [engineering retrospective](/Users/davejaga/careerops/output/engineering-retrospective-2026-12-04/engineering-handoff.md). The files remain read-only.

## Next engineering sequence

1. Migrate the fact store, evidence model, exact role identity, action journal, and scoped grants behind the existing desktop UI.
2. Connect the visible browser and durable portal sessions; exercise restart, upload, parser correction, challenge, and uncertain-submit cases on controlled fixtures.
3. Connect AgentMail and Google read paths; add receipt reconciliation and wakeups before enabling granted outbound/calendar writes.
4. Add camera capture and a live voice interviewer on top of the practice room. Add live voice only after implementing and testing its separate allowance.
5. Add optional Notion projection and enrichment. Compare domain outcomes against stock DSH on the same benchmark; do not infer hiring success from synthetic acceptance.

## Verification limits

Repository activity, package versions, upstream documentation, and local provider sources were inspected. Provider account sign-in, OAuth consent, real CAPTCHA spending and recordings were not exercised in local verification; and no external application, email, or calendar action was performed. These connections require end-to-end verification during integration.

## Plug-in seams and connector tuning

The Employment bundle keeps user accounts and provider adapters outside the core runtime so a deployment can plug in its own agents, models, connectors or adapter packages without changing the domain stores.

- **AgentMail:** connect from **Plugins > AgentMail** with OAuth, or save `AGENTMAIL_API_KEY` through the credential service; then select AgentMail and its inbox in **Settings > Preferences > Mail**. The hosted MCP endpoint is `https://mcp.agentmail.to/mcp`; `toolLoading` supports eager or on-demand discovery, and the default remains read-only for model tool dispatch. `employment-mail` mounts the production `OutboundProvider` / `OutboundInboundPoller` adapters on `ctx.outboundProvider` / `ctx.outboundInboundPoller` over AgentMail's documented REST API (`https://api.agentmail.to/v0`).
- **Gmail and Google Calendar:** configure the Google Desktop OAuth client once in Advanced Google app setup, then let each user connect in **Plugins > Gmail** or **Plugins > Google Calendar**. Gmail starts with `gmail.readonly`; a sending account must explicitly add `gmail.send` before consent and connect with the stored scope. Tokens refresh through the connector credential path and never enter profile YAML.
- **MCP tool policy:** configured MCP servers publish server-attributed tools and instruction sections through `ctx.mcpManager`; presets admit connector reads and refuse mutation verbs by default so connected accounts cannot bypass the action ledger. A deployment that wants different behavior can supply a policy/adapter package rather than editing the bundled manifests.
- **Outbound adapter seam:** mount a provider implementing `OutboundProvider` (`send`, `lookup`, optional `lookupAction`) and/or `OutboundInboundPoller` (`poll` returning bounded messages and cursor). The existing `outbound_send`, `outbound_followup`, `outbound_thread poll`, suppression and reconciliation logic stays provider-agnostic. `employment-mail` provides the AgentMail and Gmail implementations; selecting **Disabled** mounts neither adapter.
- **Realtime adapter seam:** `employment-interview` registers the Gemini Live or OpenAI Realtime adapter on `ctx.interviewStore.realtime` from the `employment-interview-realtime` plugin config when consent and a valid allowance are present; the registry, allowance resolver, short-lived credential checks, Host duration/spend caps, interruption/reconnect/device-release lifecycle and transcript/rubric persistence are provider-agnostic. Disabled settings mount no adapter.
- **Evaluation judge seam:** supply an `EvalJudge` implementation from a Host plugin using an explicitly configured model and opaque credential reference; `resolveJudgeSettings` and `validateJudgeDecision` enforce model/version, rubric version, timeout and retained evidence without hardcoding keys in the repository.
