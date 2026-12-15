/** Local signal and sparse video measurements; recorded media is not sent to a model. */
import { decodeToSpeechWave } from './audio.ts'

/**
 * Measure level and clipping in the normalized PCM16 WAV produced by the recording decoder.
 * @param wave - canonical mono PCM16 WAV.
 * @returns recording-relative level measurements; quiet windows are not a diarization result.
 */
export function measureWave(wave: Uint8Array): {
  analyzedDurationMs: number
  rmsDbfs: number | null
  clippedSamples: number
  totalSamples: number
  timeline: { startMs: number; endMs: number; rmsDbfs: number | null; clippedSamples: number }[]
  truncated: boolean
  measurementScope: string
} {
  const view = new DataView(wave.buffer, wave.byteOffset, wave.byteLength)
  const samples = Math.max(0, (wave.byteLength - 44) / 2)
  const timeline: { startMs: number; endMs: number; rmsDbfs: number | null; clippedSamples: number }[] = []
  let sum = 0, clipped = 0
  const windowSamples = 1600
  for (let first = 0; first < samples; first += windowSamples) {
    const last = Math.min(samples, first + windowSamples)
    let energy = 0, clips = 0
    for (let at = first; at < last; at++) {
      const sample = view.getInt16(44 + at * 2, true) / 32768
      energy += sample * sample
      if (Math.abs(sample) >= 0.999) clips++
    }
    sum += energy; clipped += clips
    if (timeline.length < 200) timeline.push({ startMs: first / 16, endMs: last / 16,
      rmsDbfs: energy > 0 ? Math.round(10 * Math.log10(energy / (last - first)) * 10) / 10 : null,
      clippedSamples: clips })
  }
  return { analyzedDurationMs: samples / 16,
    rmsDbfs: sum > 0 ? Math.round(10 * Math.log10(sum / samples) * 10) / 10 : null,
    clippedSamples: clipped, totalSamples: samples, timeline, truncated: samples > windowSamples * timeline.length,
    measurementScope: 'PCM signal levels, relative to digital full scale. These measurements do not identify speakers or judge delivery.' }
}

function waitMedia(video: HTMLVideoElement, event: 'loadedmetadata' | 'seeked', signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const cleanup = (): void => { video.removeEventListener(event, ready); video.removeEventListener('error', failed); signal.removeEventListener('abort', aborted) }
    const ready = (): void => { cleanup(); resolve() }
    const failed = (): void => { cleanup(); reject(new Error('The saved video could not be decoded.')) }
    const aborted = (): void => { cleanup(); reject(signal.reason instanceof Error ? signal.reason : new Error('Recording analysis cancelled')) }
    video.addEventListener(event, ready, { once: true }); video.addEventListener('error', failed, { once: true })
    signal.addEventListener('abort', aborted, { once: true })
  })
}

/**
 * Sample local recording brightness and scene differences at three recording-relative timestamps.
 * @param blob - browser-owned saved recording.
 * @param durationMs - recorded duration; used for WebM containers without duration metadata.
 * @param signal - analysis lifetime, including navigation/disposal cancellation.
 * @returns timestamped descriptive values, with no face or emotion inference and no retained frames.
 */
export async function measureVideo(blob: Blob, durationMs: number, signal: AbortSignal): Promise<{
  samples: { atMs: number; meanLuminance: number; sceneDifference: number | null }[]
  measurementScope: string
}> {
  const video = document.createElement('video'), url = URL.createObjectURL(blob)
  const bounded = AbortSignal.any([signal, AbortSignal.timeout(15000)])
  const samples: { atMs: number; meanLuminance: number; sceneDifference: number | null }[] = []
  try {
    video.muted = true; video.preload = 'auto'
    const loaded = waitMedia(video, 'loadedmetadata', bounded)
    video.src = url
    await loaded
    const seconds = Number.isFinite(video.duration) ? Math.min(video.duration, durationMs / 1000) : durationMs / 1000
    if (!(seconds > 0)) throw new Error('The saved video has no duration.')
    const canvas = document.createElement('canvas')
    canvas.width = 160; canvas.height = 90
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context === null) throw new Error('Local video analysis is unavailable.')
    let previous: Uint8ClampedArray | undefined
    for (const fraction of [0.1, 0.5, 0.9]) {
      const at = Math.max(0.001, seconds * fraction)
      const sought = waitMedia(video, 'seeked', bounded)
      video.currentTime = at
      await sought
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
      let luminance = 0, difference = 0
      for (let index = 0; index < pixels.length; index += 4) {
        luminance += ((pixels[index] ?? 0) * 0.2126 + (pixels[index + 1] ?? 0) * 0.7152 + (pixels[index + 2] ?? 0) * 0.0722) / 255
        if (previous !== undefined) difference += (Math.abs((pixels[index] ?? 0) - (previous[index] ?? 0))
          + Math.abs((pixels[index + 1] ?? 0) - (previous[index + 1] ?? 0))
          + Math.abs((pixels[index + 2] ?? 0) - (previous[index + 2] ?? 0))) / (3 * 255)
      }
      const count = pixels.length / 4
      samples.push({ atMs: Math.round(at * 1000), meanLuminance: Math.round(luminance / count * 1000) / 1000,
        sceneDifference: previous === undefined ? null : Math.round(difference / count * 1000) / 1000 })
      previous = new Uint8ClampedArray(pixels)
    }
    return { samples, measurementScope: 'Three sparse local video samples: normalized image luminance and differences between sampled images. No video frames were supplied to the model. Do not infer eye contact, posture, confidence, personality or emotions from these values.' }
  } finally { video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(url) }
}

/**
 * Decode a bounded recording interval and measure audio plus optional sparse video samples locally.
 * @param blob - browser-owned recording.
 * @param kind - capture kind.
 * @param durationMs - stored recording duration.
 * @param maxAudioSeconds - provider/deployment recording decode budget.
 * @param signal - analysis lifetime.
 * @returns descriptive measurements for the unsent debrief draft.
 */
export async function analyzeRecording(blob: Blob, kind: 'audio' | 'video', durationMs: number,
  maxAudioSeconds: number, signal: AbortSignal): Promise<{
  audio: ReturnType<typeof measureWave>
  video?: Awaited<ReturnType<typeof measureVideo>> | { unavailable: true; reason: string }
}> {
  const wave = await decodeToSpeechWave(blob, maxAudioSeconds)
  signal.throwIfAborted()
  const audio = measureWave(wave)
  if (kind === 'audio') return { audio }
  try { return { audio, video: await measureVideo(blob, durationMs, signal) } }
  catch (error) {
    signal.throwIfAborted()
    // Audio remains usable when the browser cannot seek this video container; no visual claim is made.
    return { audio, video: { unavailable: true, reason: error instanceof Error ? error.message : 'Video analysis unavailable.' } }
  }
}
