/** Browser-owned conversion from a saved recording to the 16 kHz mono WAV the speech Host accepts. @module */

/** Sample rate every speech provider expects. */
const SPEECH_SAMPLE_RATE = 16_000

/**
 * Encode mono floating-point samples as canonical PCM16 WAV.
 * @param samples - 16 kHz mono samples.
 * @returns complete little-endian WAV bytes.
 */
export function encodeWave(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(44 + samples.length * 2)
  const view = new DataView(bytes.buffer)
  const text = (at: number, value: string): void => {
    for (let index = 0; index < value.length; index++) bytes[at + index] = value.charCodeAt(index)
  }
  text(0, 'RIFF'); view.setUint32(4, bytes.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, SPEECH_SAMPLE_RATE, true); view.setUint32(28, SPEECH_SAMPLE_RATE * 2, true)
  view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data')
  view.setUint32(40, samples.length * 2, true)
  for (const [index, sample] of samples.entries()) {
    const value = Math.max(-1, Math.min(1, sample))
    view.setInt16(44 + index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true)
  }
  return bytes
}

/**
 * Encode the binary recording for the JSON Remote carrier.
 * @param bytes - complete WAV recording.
 * @returns base64 with no data URL prefix.
 */
export function audioBase64(bytes: Uint8Array): string {
  let text = ''
  for (let index = 0; index < bytes.length; index += 8192) {
    text += String.fromCharCode(...bytes.subarray(index, index + 8192))
  }
  return btoa(text)
}

/**
 * Decode a saved WebM/Opus or MP4/AAC recording, downmix it, and resample it to
 * the 16 kHz mono PCM16 WAV accepted by every speech provider.
 * @param blob - complete browser-recorded container.
 * @param maxSeconds - longest accepted decode, matching the Host intake limit.
 * @returns canonical WAV bytes.
 */
export async function decodeToSpeechWave(blob: Blob, maxSeconds: number): Promise<Uint8Array<ArrayBuffer>> {
  const context = new AudioContext()
  try {
    const decoded = await context.decodeAudioData(await blob.arrayBuffer())
    const seconds = Math.max(1 / SPEECH_SAMPLE_RATE, Math.min(decoded.duration, maxSeconds))
    const offline = new OfflineAudioContext(1, Math.ceil(seconds * SPEECH_SAMPLE_RATE), SPEECH_SAMPLE_RATE)
    const source = offline.createBufferSource()
    source.buffer = decoded
    source.connect(offline.destination)
    source.start()
    const rendered = await offline.startRendering()
    return encodeWave(rendered.getChannelData(0))
  } finally {
    await context.close()
  }
}
