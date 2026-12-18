---
description: "Interview practice room, local recording, timestamped transcription and debrief."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-interview

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The Interviewing partition opens a Meet-style pre-join room with camera preview, microphone and camera picks, interviewer selection and a linked application. It records locally, transcribes with timestamped segments, and can debrief against a job listing in a new Interviewing session. The Host adds a separate preparation service: practice reads a bounded selection of main-memory facts and exact roles only after an explicit import. No tool writes practice answers back into main memory.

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

The enabled Interview bundle mounts an application-level row with `toolsEnabled: false` so the client screen loads before a Session exists. The Interviewing preset mounts the same tool entry with the default `toolsEnabled: true`; the application row contributes no model tools.

Debrief measures transcript words per minute, estimated speaking time, pauses and English fillers with phrase timestamps. It also decodes saved recordings locally for audio level/clipping and three sparse video brightness/scene-difference samples. The debrief opens an unsent Interviewing draft with the measurements and transcript; raw media and frames stay local. Missing media measurements produce an explicit transcript-only draft. These values do not establish confidence, personality, emotion, eye contact or verified career experience.

Both a new Interviewing home and an idle existing Interviewing Session display the Meet-style pre-join room. Recording switches an existing Session to the active room and transcript rail; stopping returns it to pre-join. This changes presentation only: the isolated preparation store and imported context remain separate from main-memory writes.

The [Employment bundle](../../bundle/employment/README.md) installs this private package. Start the deployment with `pnpm run dev:employment`, select Interviewing, then use the pre-join room: the camera preview starts immediately, and microphone and camera picks sit under the preview. Grant microphone and camera access when the operating system asks.

| Control | Effect |
| --- | --- |
| Camera | Launches the preview when the room opens and returns to the same preview after a call. Turning it off keeps voice practice; video recording remains local; no live video model is connected. |
| Microphone and camera picks | Choose the input or camera before starting; the default option follows the operating system. The room template shows only while the camera is off. |
| Add an interviewer | Adds an interviewer from the arrow-paged persona strip to the meeting participant row and links one applied job. Click the participant row to change the interviewer or application. |
| Join now | Starts capture in the current mode and streams one-second chunks to Main. The recording title names the linked interviewer and job. |
| Stop and save | Finishes the file, records its duration and hash, and lists it in the Session panel and Plugins. |
| Play | Reads the stored container back into the browser and plays it. |
| Transcribe | Converts the recording to 16 kHz mono WAV, transcribes it locally, and stores the timestamped transcript beside the audio. |
| Debrief | Opens a new Interviewing session with the transcript in an unsent draft and instructions to review it against a job listing. |
| Delete | Removes the recording directory and its derived transcript. |

The practice room asks one question at a time. The Interviewing preset's instructions require the assistant to ask a single question, wait for the answer, give feedback, and then continue. Practice answers and hypotheticals never become confirmed experience, and the debrief prompt repeats that rule. Saving a recording and storing its transcript each publish one deduplicated notification linked to the recording or transcription record when the Employment notification Remote is mounted.

<a id="understand-the-implementation"></a>
<details>
<summary>Implementation internals — click to expand</summary>

The renderer acquires the microphone with `getUserMedia`, records WebM/Opus or MP4 when WebM is unsupported, and appends each chunk over the desktop bridge. Main keeps one active recording, writes to a fresh directory under `employment/interviews`, hashes the bytes, and stores metadata beside the audio. A recording interrupted by a crash or quit has no metadata and is removed on the next launch. Chunks are bounded per message and per recording; deletions and playback are refused while that recording is still active. See [the store](../../../apps/desktop/src/employment-interview.ts) and [its test](../../../apps/desktop/tests/employment-interview.spec.ts).

Transcription reads the stored container back through Main, decodes it with `AudioContext.decodeAudioData`, resamples it with `OfflineAudioContext`, and encodes canonical PCM16 WAV in the renderer. The speech Remote then calls the composition's SenseVoice provider, whose Silero VAD reports each recognized segment's start and end. The renderer stores the transcript in the recording directory; it is derived data, so deleting the recording deletes it too.

The blank-home `conversation.hero.home` chain slot supplies the practice room, and the Session-scoped `useSessionPartition` hook keeps the dock and Session panel contributions to Interviewing. The room owns the preview stream, microphone and camera picks, interviewer selection and the picker modal; the shared capture controller owns recording, transcription and the library. The dock shows readiness and the recording count; the Session panel shows the library, transcription state and debrief action. The generic composer recorder hides for Interviewing so one capture control owns the practice surface.

The Host package opens the `employment_interview` domain once for the process. A preparation names at most one exact role and employer, the admitted fact categories and an observation window. `interview_search` reads current standard-confidentiality facts inside that scope through the main-memory selector, plus permitted episodic records: submitted resume versions from memory artifacts and confirmed Apply submissions, and selected sent correspondence from Outbound with its latest thread reply. Drafts, suppressed contacts, credentials and unrelated messages stay hidden. `interview_import` appends an immutable snapshot for a fact, exact role, employer, submitted resume or selected correspondence message; a later source correction or correspondence reply marks that snapshot stale without rewriting it, and a refresh appends a new snapshot. `interview_context` reports staleness and whether each import still falls inside the current scope, and the context drawer renders the same imports through the Interview Remote. The Interviewing preset mounts only these tools and `ask_user_question`; its capability manifest denies main-memory writes, Apply tools, filesystem and shell access, connected services and delegated agents, including tools registered after composition.

Realtime support lives in `src/realtime.ts`, with live adapters in `src/realtime-gemini.ts` and `src/realtime-openai.ts` and the mounting plugin in `src/realtime-plugin.ts`. `InterviewStore.realtime` is an `InterviewRealtimeRegistry` holding capability descriptors and adapters covering transports, audio formats, barge-in/VAD, transcript and function-calling events, token issuance kind/TTL, video support, session length and retention modes. The Gemini Live adapter issues short-lived auth tokens and streams WebSocket PCM at 16 kHz input / 24 kHz output with server VAD, barge-in, transcripts and function calls; the OpenAI Realtime adapter issues short-lived client secrets for `gpt-realtime-2.1` and mini over the WebSocket event protocol. `resolveRealTimeAllowance` keeps a disabled allowance or an unset spend cap disabled; settings default to a conservative spend cap and per-minute price with editable pre-filled metadata, while still requiring provider/model, an opaque credential reference, retention mode, camera/recording choices and a disconnect fallback. Configure provider, model, credential reference, consent, caps, retention, camera/recording and fallback in **Settings > Preferences > Live interview**; disabled or unconsented settings mount no provider and `employment/tools/examples/realtime.example.json` stays disabled while `maxSpendUSD` is unset. `InterviewRealtimeSessionRuntime` issues and validates short-lived or host-held credentials without persisting the token or reference in session state, enforces Host duration and spend caps by timer and before provider use, forwards audio/video under those caps, exposes remaining time, cancels playback on explicit interruption or barge-in, disconnects with fallback while preserving progress, resumes after the last persisted final transcript sequence without duplicating segments, and releases media leases once on disconnect or exit. `realtimeMediaLease` wraps the existing capture stream's track-release lifecycle. Existing text practice and local record-and-review remain available; live provider credentials and end-to-end audio validation remain external. `interview_rubric` accepts an optional rubric `dimension` and an answer `segmentId` from a persisted realtime transcript segment so score evidence links to exact segments without fabricating hiring or readiness probabilities.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md) — deployment and launch.
- [Tool stack](../../../employment/tools/STACK.md) — recording, transcription and realtime decisions.
- [SenseVoice provider](../speech-to-text-sensevoice/README.md) — local model preparation and verification.

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`interview_prepare` returns the preparation scope. `interview_search` returns visible fact summaries with source and version plus bounded episodes for submitted resumes and selected correspondence. `interview_import` returns the immutable snapshot, including `content.kind`, source identity and version. `interview_context` returns the preparation plus each import's `stale` and `inScope` flags. `interview_practice` starts, answers, completes and inspects a practice session linked to the DSH Session/role; `interview_rubric` saves evidence-linked rubric results with optional rubric dimension and answer segment references and reports progress by verdict. A refused import names its reason; a denied non-Interview tool returns `InterviewCapabilityDenied`.

#### Token effect

The seven tool definitions are fixed for the Interviewing preset. Results carry only the selected scope, matching facts and imported snapshots; the selector's result bound and the configured job-description budget cap their size.

#### KV Cache effect

Tool definitions are stable. Imports append history and changed scope or source revisions alter later results, so requests rebuilt from them stop reusing an earlier prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Practice sessions, answers, evidence-linked rubric results (including optional rubric dimension and realtime segment references) and progress persist in the Interview domain and are linked to preparation, Session, role and employer.
- The bundled Gemini Live and OpenAI Realtime adapters are exercised through HTTP/WebSocket protocol doubles; live credentials, real audio devices, provider billing and network behavior remain external and are listed in the live-validation checklist. OpenAI Realtime advertises the WebSocket transport in this build; WebRTC transport is not shipped.
- The selector reads lexical matches over current facts, submitted resumes and sent correspondence; no embedding index exists. Resume episodes expose artifact metadata and bound fact versions, not the PDF bytes. Unbound resumes and correspondence count as general, matching fact selection, so they remain visible inside a role or employer preparation. Suppression blocks future outreach only; sent correspondence stays importable after opt-out.
- The interviewer and linked application are room context for the practice call; the conversation still runs through the Session model selected in the composer, and the live realtime interviewer is opt-in in Live interview preferences.
- The picker mirrors the seeded Employment applications; it does not yet read a live application tracker.
- Transcription needs the SenseVoice model download on first use and CPU inference near real time. Live transcription and the live interviewer depend on the configured Gemini Live or OpenAI Realtime adapter, protocol connection and provider credentials; local fixtures do not establish live provider availability or audio quality.
- Segment boundaries come from the provider's VAD; a long unbroken answer stays one segment.
- The debrief expects the job listing in the new session's conversation and asks for it when absent.
- Recordings are not encrypted at rest. They live in the application data directory and are protected by the operating system account, not by a passphrase.
- Other Session-panel sections still appear alongside the practice section in an Interviewing session.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

The WAV encoder mirrors the helper in `packages/experimental/client-ui-voice-input` because a client feature plugin may not runtime-import another feature plugin's values. Keep the two encoders identical when the speech intake format changes.

The room header uses the public-domain 2020 Google Meet product icon from Wikimedia Commons; Google and Meet are trademarks of Google LLC. Interviewer avatars are Personas by Draftbit (CC BY 4.0), fetched from DiceBear and stored locally.

</details>
