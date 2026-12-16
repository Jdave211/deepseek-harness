# Employment tool stack

Reviewed on 7 December 2026. This records the installed plugin choices and remaining domain work. Repository metadata, reviewed commits, licenses, and package versions are recorded in [sources.lock.json](sources.lock.json); machine-readable integration states are in [catalog.json](catalog.json).

The desktop currently has the original DSH application, employment identity, three session partitions, generic tools, jobs, and scheduling. The application does not yet have a complete employment workflow engine. Each user connects their own accounts in Plugins. Local protocol/browser fixtures validate integration behavior; no live user accounts, paid CAPTCHA calls or employer submissions were used for verification.

## Selected components

| Capability | Selection | Current state and remaining work |
| --- | --- | --- |
| Visible browser | Existing DSH Electron sidebar browser | Main-owned Apply broker operates the visible guest; cookies persist per workspace. Per-account/tenant isolation remains. |
| Browser automation | [Playwright MCP](https://github.com/microsoft/playwright-mcp), Apache-2.0 | DSH experimental provider already exists, pinned to `@playwright/mcp` 0.0.80. Its current per-session browser is separate from the inline UI and loses state on process restart. |
| Computer use | Existing DSH Computer Use bundle | Optional fallback for native controls. Not enabled; requires macOS Accessibility and Screen Recording permissions. |
| CAPTCHA | [2Captcha official JavaScript SDK](https://github.com/2captcha/2captcha-javascript), MIT; [CapSolver](https://docs.capsolver.com/en/guide/getting-started/) alternative | External paid services. SDK worker wired for reCAPTCHA v2 and Turnstile. Exact-origin grants bound attempts and time; provider pricing and dollar caps are not enforced. Live solving remains untested; verify portal acceptance. |
| Main mailbox | [AgentMail official MCP](https://github.com/agentmail-to/agentmail-mcp) and [Node SDK](https://github.com/agentmail-to/agentmail-node), MIT clients | Recommended default send adapter, using per-user OAuth or an `AGENTMAIL_API_KEY` credential reference. Hosted endpoint: `https://mcp.agentmail.to/mcp`. Connector tools stay read-only for model dispatch; outbound sends use the action ledger and configured send adapter. No user connected. |
| Existing email | [Google Gmail MCP](https://developers.google.com/workspace/guides/mcp-server-tools) | Official endpoint verified in documentation: `https://gmailmcp.googleapis.com/mcp/v1`. Plugin wired read-only by default (`gmail.readonly`) with advanced app registration and per-user consent controls; send scope (`gmail.send`) is requested only when connecting an account for sending. Local OAuth tests pass; live Google compatibility remains unverified. |
| Calendar | [Google Calendar MCP](https://developers.google.com/workspace/guides/mcp-server-tools) | Official endpoint verified in documentation: `https://calendarmcp.googleapis.com/mcp/v1`. Read-only plugin wired. App registration precedes each user’s consent; event/invitation writes need separate work. |
| Optional tracker | [Notion hosted MCP](https://developers.notion.com/docs/mcp), using DSH's existing connector | Connector bundle is loaded and each user authorizes their own workspace. Publish a projection of local records; preserve revision numbers and reconcile writes. |
| Interview recording | Electron `getUserMedia` + [MediaRecorder](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder) | Wired in [employment-interview](../../packages/experimental/employment-interview/README.md): explicit start/stop, local file, playback, timestamped transcription and deletion. Camera capture remains. |
| Local transcription | Existing DSH SenseVoice provider; [whisper.cpp](https://github.com/ggml-org/whisper.cpp), MIT, as an alternative | Enabled in the employment composition with SenseVoiceSmall int8 and Silero VAD under the deployment home. The renderer converts recordings to 16 kHz mono WAV and stores VAD segment boundaries with the transcript. Compare English/accent accuracy before changing the default; [faster-whisper](https://github.com/SYSTRAN/faster-whisper), MIT, remains an alternative. |
| Live mock interview | [OpenAI Realtime](https://developers.openai.com/api/docs/guides/realtime) or [Gemini Live](https://ai.google.dev/gemini-api/docs/live) | Separate provider capability, credentials, budget, and adapter. Not built. Native WebRTC first where supported; optional [Pipecat](https://github.com/pipecat-ai/pipecat), BSD-2-Clause, if a provider-independent voice pipeline is needed. |
| Discovery and research | Employer ATS feeds and HTTP; [Brave Search](https://brave.com/search/api/) provider; optional [JobSpy](https://github.com/speedyapply/JobSpy), MIT | Brave Search is wired as the first independent provider beside DeepSeek and is selectable in web settings; live key validation remains external. Prototype ATS sources not migrated. Track freshness, incomplete coverage, employer tenant, exact requisition identity, and closure. |
| Search service | [Brave Search API](https://brave.com/search/api/); optional self-hosted [SearXNG](https://github.com/searxng/searxng), AGPL-3.0 | Brave Search registered in base composition with `BRAVE_SEARCH_API_KEY` credential reference and selectable beside DeepSeek. Self-hosted SearXNG remains an optional later adapter; no cloud search account is verified live. |
| Documents | Existing DSH document/runtime support; [pdf-lib](https://github.com/Hopding/pdf-lib), MIT, and [PDF.js](https://github.com/mozilla/pdf.js), Apache-2.0 | Resume tools import source PDFs, select verbatim paragraphs for a listing, generate a separate layout, render pages and validate exact upload bytes. Original-layout editing and OCR are not implemented. Prototype PyMuPDF usage needs an explicit AGPL/commercial licensing choice. |
| Jobs and reminders | Existing DSH Jobs and Schedule | Reuse the native machinery. Add the employment task controller, restart recovery, inbox wakeups, and task-local blockers. Continuous delivery needs an awake machine or always-on worker. |
| Desktop reminders | [Electron notifications](https://www.electronjs.org/docs/latest/api/notification), MIT | Employment delivery not built. Use a durable outbox, deduplication, quiet hours, and catch-up after sleep. |
| Durable records | SQLite, immutable artifacts, transactional action journal | OS-encrypted secret references and a bounded dispatch journal are wired. The full candidate fact/task store remains separate work; Notion is optional. |
| Contact research | Public employer evidence; optional [Apollo API](https://docs.apollo.io/) | Separate address validity from current remit. Commercial access depends on entitlement; no account or connector configured. |

## Connections and credentials

The [disabled mail/calendar examples](examples/mail-calendar.patch.yml) are configuration proposals. Nothing loads them automatically. They have no working secrets and do not authorize any external action.

- AgentMail: recommended default send adapter. Connect through Plugins > AgentMail with OAuth or save `AGENTMAIL_API_KEY` as a credential reference; no secret belongs in profile YAML. The official MCP repository identifies its hosted server as the current tool implementation; the pinned `agentmail-mcp` 1.1.0 stdio bridge is a documented client route. Connector tools admitted to presets are read-only for model dispatch; use a narrow outbound send adapter through the action ledger rather than exposing unrestricted send tools to every session.
- Google: follow [official setup](https://developers.google.com/workspace/guides/configure-mcp-servers) and [security guidance](https://developers.google.com/workspace/guides/configure-mcp-security). Personal-account onboarding and a Desktop OAuth application are documented; do not assume a paid Workspace organization is mandatory. The flow still requires Google Cloud/OAuth configuration and account consent. Gmail starts with `https://www.googleapis.com/auth/gmail.readonly`; add `https://www.googleapis.com/auth/gmail.send` to that account's configured scope only when the user connects it for sending, then reconnect so consent grants the send scope.
- The installed plugins use MCP OAuth with PKCE, POST-only discovery and an optional registered client secret stored through the credential service. Google’s app registration is configured once by the app maintainer or self-hoster; users then connect their own accounts. Local fixtures verify the protocol, not live Google consent or provider policy.
- Google fallback: [workspace-mcp](https://github.com/taylorwilsdon/google_workspace_mcp), MIT, version 2.8.0, Python 3.11+. Its documented `--tools gmail calendar --read-only` mode narrows the initial surface. It requires its own Google OAuth client. Use this route if the hosted flow cannot fit the installed client, rather than silently widening scopes.
- Notion: workspace consent through the existing DSH connector. Treat write-back as an optional projection with an outbox and read-back checks.
- CAPTCHA: enter a provider API key in Apply capabilities and explicitly grant the site with action, attempt and expiry limits. Credit is charged by the provider; this version does not enforce a dollar budget. A returned token alone is not a completed challenge.
- Voice: provider-specific realtime credentials and an explicit allowance. Server-held long-lived credentials must not enter the renderer; use ephemeral client credentials where the provider supports them.

The Gmail and Calendar connections available to the Codex app do not automatically carry over to this standalone desktop application. No existing Codex tokens should be exported or copied into it.

Run `pnpm run tools:employment` to inspect local source availability and whether named credential environment variables are present. The report never prints their values, contacts a provider, or claims a connection is authenticated.

## Browser session ownership

The inline browser and the agent's browser must operate on the same authenticated portal session. Starting a separate Playwright window will not provide that property.

The broker drives the owned visible Electron guest and retains cookies per workspace. Durable per-provider/account/tenant identities, draft checkpoints and full restart recovery remain domain work. Validate attachment compatibility with Electron's debugging interface before promising that the stock Playwright MCP can operate the guest unchanged. Current working-directory grouping alone does not provide account isolation.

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

Repository activity, package versions, upstream documentation, and local provider sources were inspected. No provider account was created, no OAuth consent was granted, no CAPTCHA was purchased, no recording was made, and no external application, email, or calendar action was performed. These connections require end-to-end verification during integration.
