/** Real browser decoding measures a synthetic recording without camera or microphone access. */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'

it('decodes saved audio and samples timestamped video frames locally', async () => {
  const output = await mkdtemp(join(tmpdir(), 'interview-media-browser-'))
  onTestFinished(() => rm(output, { recursive: true, force: true }))
  await build({ configFile: false, logLevel: 'silent', build: { outDir: output,
    lib: { entry: fileURLToPath(new URL('../../../packages/experimental/employment-interview/src/client/media-analysis.ts', import.meta.url)),
      formats: ['iife'], name: 'HarnessMedia', fileName: () => 'analysis.js' },
  } })
  const script = await readFile(join(output, 'analysis.js'), 'utf8')
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage()
  await page.route('http://media.test/**', route => route.fulfill({ contentType: route.request().url().endsWith('.js') ? 'text/javascript' : 'text/html',
    body: route.request().url().endsWith('.js') ? script : '<!doctype html><title>Local recording analysis</title>' }))
  await page.goto('http://media.test/')
  await page.addScriptTag({ content: script })
  const result: unknown = await page.evaluate(async () => {
    const api = (globalThis as { HarnessMedia?: { analyzeRecording(blob: Blob, kind: 'video', durationMs: number, maxSeconds: number, signal: AbortSignal): Promise<unknown> } }).HarnessMedia
    if (api === undefined) throw new Error('Analysis module unavailable')
    const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180
    const context = canvas.getContext('2d')
    if (context === null) throw new Error('Canvas unavailable')
    context.fillStyle = 'white'; context.fillRect(0, 0, 320, 180)
    const stream = canvas.captureStream(10), audio = new AudioContext()
    await audio.resume()
    const oscillator = audio.createOscillator(), gain = audio.createGain(), destination = audio.createMediaStreamDestination()
    oscillator.frequency.value = 440; gain.gain.value = 0.25
    oscillator.connect(gain); gain.connect(destination); oscillator.start()
    const audioTrack = destination.stream.getAudioTracks()[0]
    if (audioTrack === undefined) throw new Error('Synthetic audio track unavailable')
    stream.addTrack(audioTrack)
    const chunks: Blob[] = [], recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus' })
    try {
      const finished = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (event) => { chunks.push(event.data) }
        recorder.onerror = () => { reject(new Error('Synthetic recording failed')) }
        recorder.onstop = () => { resolve(new Blob(chunks, { type: recorder.mimeType })) }
      })
      recorder.start(100)
      await new Promise(resolve => setTimeout(resolve, 1200))
      recorder.stop()
      const blob = await finished
      return await api.analyzeRecording(blob, 'video', 1200, 120, new AbortController().signal)
    } finally { for (const track of stream.getTracks()) track.stop(); oscillator.stop(); await audio.close() }
  })
  expect(result).toHaveProperty('audio.analyzedDurationMs')
  expect(result).toHaveProperty('audio.rmsDbfs')
  expect(result).toMatchObject({ audio: { clippedSamples: 0 },
    video: { samples: [{ atMs: 120, meanLuminance: 1 }, { atMs: 600, meanLuminance: 1 }, { atMs: 1080, meanLuminance: 1 }] } })
})
