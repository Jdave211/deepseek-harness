---
description: "Record, replay and delete local interview audio."
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-interview

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Record an interview from the Employment desktop composer, then replay or delete it in Plugins → Interview recordings. Electron Main writes the audio under the application's data directory; recorded bytes never enter a chat message, the clipboard or a model request. The package adds no transcription.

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

The [Employment bundle](../../bundle/employment/README.md) installs this private package. Start the deployment with `pnpm run dev:employment`, then use the record control beside the composer. Grant microphone access when the operating system asks.

| Control | Effect |
| --- | --- |
| Record interview | Starts capture and streams one-second chunks to Main. |
| Stop and save | Finishes the file, records its duration and hash, and lists it in Plugins. |
| Play | Reads the stored container back into the browser and plays it. |
| Delete | Removes the recording directory. |

<a id="understand-the-implementation"></a>
<details>
<summary>Implementation internals — click to expand</summary>

The renderer acquires the microphone with `getUserMedia`, records WebM/Opus or MP4 when WebM is unsupported, and appends each chunk over the desktop bridge. Main keeps one active recording, writes to a fresh directory under `employment/interviews`, hashes the bytes, and stores metadata beside the audio. A recording interrupted by a crash or quit has no metadata and is removed on the next launch. Chunks are bounded per message and per recording; deletions and playback are refused while that recording is still active. See [the store](../../../apps/desktop/src/employment-interview.ts) and [its test](../../../apps/desktop/tests/employment-interview.spec.ts).

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md) — deployment and launch.
- [Tool stack](../../../employment/tools/STACK.md) — recording, transcription and realtime decisions.

<a id="model-experience"></a>
## Model Experience

None, as no tool reads a recording and the agent receives no audio, transcript or file path.

#### KV Cache effect

None; this package assembles no model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Audio only; camera capture stays an explicit later opt-in.
- No transcription, timestamps or debrief. Local SenseVoice preparation and the review workflow remain separate work.
- Recordings are not encrypted at rest. They live in the application data directory and are protected by the operating system account, not by a passphrase.
- The control is available in every session of this deployment rather than only the Interviewing partition.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
