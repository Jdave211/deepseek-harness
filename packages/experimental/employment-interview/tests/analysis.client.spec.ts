// @vitest-environment jsdom
/** Recording feedback stays descriptive, timestamped and independent of main candidate memory. */
import { expect, it } from 'vitest'
import { analyzeTranscript } from '../src/analysis.ts'
import { encodeWave } from '../src/client/audio.ts'
import { measureWave } from '../src/client/media-analysis.ts'

it('merges overlapping speech and measures pauses without double counting speaking time', () => {
  const result = analyzeTranscript([
    { text: 'Um I built the dashboard', startMs: 1000, endMs: 4000 },
    { text: 'you know with SQL', startMs: 3000, endMs: 5000 },
    { text: 'and Python', startMs: 6000, endMs: 8000 },
  ], 10000)
  expect(result).toMatchObject({ words: 11, estimatedSpeechMs: 6000, estimatedPauseMs: 4000,
    overallWordsPerMinute: 66, speechWordsPerMinute: 110,
    pauses: [
      { startMs: 0, endMs: 1000, durationMs: 1000 },
      { startMs: 5000, endMs: 6000, durationMs: 1000 },
      { startMs: 8000, endMs: 10000, durationMs: 2000 },
    ],
    fillerOccurrences: [{ term: 'um', startMs: 1000, endMs: 4000, count: 1 }, { term: 'you know', startMs: 3000, endMs: 5000, count: 1 }],
  })
  expect(result).toMatchSnapshot()
})

it('clamps phrase timestamps to the recording and bounds returned detail', () => {
  const result = analyzeTranscript(Array.from({ length: 300 }, (_, index) => ({ text: 'um', startMs: index * 10, endMs: index * 10 + 5 })), 2000)
  expect(result.timeline).toHaveLength(200)
  expect(result.truncated).toBe(true)
  expect(result.estimatedSpeechMs).toBeLessThanOrEqual(2000)
  expect(analyzeTranscript([], 0)).toMatchObject({ overallWordsPerMinute: null, speechWordsPerMinute: null })
})

it('measures local digital signal level, clipping and timestamped silence', () => {
  const samples = new Float32Array(3200)
  samples.fill(0.5, 1600)
  const result = measureWave(encodeWave(samples))
  expect(result).toMatchObject({ analyzedDurationMs: 200, totalSamples: 3200, clippedSamples: 0,
    timeline: [{ startMs: 0, endMs: 100, rmsDbfs: null }, { startMs: 100, endMs: 200, rmsDbfs: -6 }] })
  expect(measureWave(encodeWave(new Float32Array([1, -1]))).clippedSamples).toBe(2)
})
