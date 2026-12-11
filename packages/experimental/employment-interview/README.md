---
description: "Interview practice room, local recording, timestamped transcription and debrief."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-interview

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

The Interviewing partition opens a Meet-style pre-join room instead of the Apply home. It launches the camera preview on open, shares its device picks, falls back to a room template, and can add a video or voice interviewer linked to an applied job, suggesting applications in interview. The chosen interviewer appears in the meeting participant row, not the preview tile. Camera on starts video; camera off starts voice-only practice. Both record locally, and a saved recording can be transcribed into timestamped segments and reviewed against a job listing in a new Interviewing session. It adds no model tool.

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

The [Employment bundle](../../bundle/employment/README.md) installs this private package. Start the deployment with `pnpm run dev:employment`, select Interviewing, then use the pre-join room: the camera preview starts immediately, and the mic, speaker, camera and background picks sit under the preview. Grant microphone and camera access when the operating system asks.

| Control | Effect |
| --- | --- |
| Camera | Launches the preview when the room opens and returns to the same preview after a call. Turning it off keeps voice practice; video mode costs more because video uses a vision-capable Session model. |
| Microphone, speaker, camera and background picks | Choose the input or output device before starting. The default option follows the operating system. The room template, soft gradient, grid and no-background options affect the camera-off tile only. |
| Add an interviewer | Adds a video or voice interview agent to the meeting participant row and links one applied job. Suggested applications are the ones already moved to an initial, take-home, final or offer stage. |
| Join now | Starts capture in the current mode and streams one-second chunks to Main. The recording title names the linked interviewer and job. |
| Stop and save | Finishes the file, records its duration and hash, and lists it in the Session panel and Plugins. |
| Play | Reads the stored container back into the browser and plays it. |
| Transcribe | Converts the recording to 16 kHz mono WAV, transcribes it locally, and stores the timestamped transcript beside the audio. |
| Debrief | Opens a new Interviewing session with the transcript in an unsent draft and instructions to review it against a job listing. |
| Delete | Removes the recording directory and its derived transcript. |

The practice room asks one question at a time. The Interviewing preset's instructions require the assistant to ask a single question, wait for the answer, give feedback, and then continue. Practice answers and hypotheticals never become confirmed experience, and the debrief prompt repeats that rule.

<a id="understand-the-implementation"></a>
<details>
<summary>Implementation internals — click to expand</summary>

The renderer acquires the microphone with `getUserMedia`, records WebM/Opus or MP4 when WebM is unsupported, and appends each chunk over the desktop bridge. Main keeps one active recording, writes to a fresh directory under `employment/interviews`, hashes the bytes, and stores metadata beside the audio. A recording interrupted by a crash or quit has no metadata and is removed on the next launch. Chunks are bounded per message and per recording; deletions and playback are refused while that recording is still active. See [the store](../../../apps/desktop/src/employment-interview.ts) and [its test](../../../apps/desktop/tests/employment-interview.spec.ts).

Transcription reads the stored container back through Main, decodes it with `AudioContext.decodeAudioData`, resamples it with `OfflineAudioContext`, and encodes canonical PCM16 WAV in the renderer. The speech Remote then calls the composition's SenseVoice provider, whose Silero VAD reports each recognized segment's start and end. The renderer stores the transcript in the recording directory; it is derived data, so deleting the recording deletes it too.

The blank-home `conversation.hero.home` chain slot supplies the practice room, and the Session-scoped `useSessionPartition` hook keeps the dock and Session panel contributions to Interviewing. The room owns the preview stream, device picks, background choice, interviewer selection and the picker modal; the shared capture controller owns recording, transcription and the library. The dock shows readiness and the recording count; the Session panel shows the library, transcription state and debrief action. The generic composer recorder hides for Interviewing so one capture control owns the practice surface.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md) — deployment and launch.
- [Tool stack](../../../employment/tools/STACK.md) — recording, transcription and realtime decisions.
- [SenseVoice provider](../speech-to-text-sensevoice/README.md) — local model preparation and verification.

<a id="model-experience"></a>
## Model Experience

None, as no tool reads a recording; transcription runs through the speech Remote and a debrief only prepares unsent draft text.

#### KV Cache effect

None; this package assembles no model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The interviewer and linked application are room context for the practice call; the conversation still runs through the Session model selected in the composer, and there is no live video or voice interviewer.
- The picker mirrors the seeded Employment applications; it does not yet read a live application tracker.
- Transcription needs the SenseVoice model download on first use and CPU inference near real time. There is no live transcription or live interviewer.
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
