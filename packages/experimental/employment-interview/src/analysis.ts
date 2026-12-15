/** Timestamped practice metrics describe transcript evidence; they never confirm candidate experience. */
import type { InterviewTranscriptSegment } from './types.ts'

/**
 * Measure words, transcript fillers and timestamped speech/pause intervals.
 * @param segments - supplied transcript phrases with recording-relative times.
 * @param durationMs - recording duration.
 * @returns bounded descriptive metrics; speech spans are estimates from transcript segmentation.
 */
export function analyzeTranscript(segments: readonly InterviewTranscriptSegment[], durationMs: number): {
  words: number
  durationMs: number
  estimatedSpeechMs: number
  estimatedPauseMs: number
  overallWordsPerMinute: number | null
  speechWordsPerMinute: number | null
  fillerOccurrences: { term: string; startMs: number; endMs: number; count: number }[]
  pauses: { startMs: number; endMs: number; durationMs: number }[]
  timeline: { startMs: number; endMs: number; words: number; wordsPerMinute: number | null }[]
  truncated: boolean
  measurementScope: string
} {
  const ordered = [...segments].sort((a, b) => a.startMs - b.startMs)
  const fillers: { term: string; startMs: number; endMs: number; count: number }[] = []
  const pauses: { startMs: number; endMs: number; durationMs: number }[] = []
  const timeline: { startMs: number; endMs: number; words: number; wordsPerMinute: number | null }[] = []
  let words = 0, speechMs = 0, end = 0
  for (const segment of ordered) {
    const start = Math.max(0, Math.min(durationMs, segment.startMs))
    const finish = Math.max(start, Math.min(durationMs, segment.endMs))
    const tokens = segment.text.toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? []
    words += tokens.length
    const normalized = ` ${tokens.join(' ')} `
    for (const term of ['um', 'uh', 'erm', 'you know', 'i mean']) {
      let count = 0, offset = 0
      while ((offset = normalized.indexOf(` ${term} `, offset)) !== -1) { count++; offset += term.length + 1 }
      if (count > 0 && fillers.length < 200) fillers.push({ term, startMs: start, endMs: finish, count })
    }
    if (start > end && pauses.length < 200) pauses.push({ startMs: end, endMs: start, durationMs: start - end })
    speechMs += Math.max(0, finish - Math.max(start, end))
    end = Math.max(end, finish)
    if (timeline.length < 200) timeline.push({ startMs: start, endMs: finish, words: tokens.length,
      wordsPerMinute: finish > start ? Math.round(tokens.length * 60000 / (finish - start)) : null })
  }
  if (end < durationMs && pauses.length < 200) pauses.push({ startMs: end, endMs: durationMs, durationMs: durationMs - end })
  return { words, durationMs, estimatedSpeechMs: speechMs, estimatedPauseMs: Math.max(0, durationMs - speechMs),
    overallWordsPerMinute: durationMs > 0 ? Math.round(words * 60000 / durationMs) : null,
    speechWordsPerMinute: speechMs > 0 ? Math.round(words * 60000 / speechMs) : null,
    fillerOccurrences: fillers, pauses, timeline, truncated: ordered.length > timeline.length,
    measurementScope: 'Transcript-derived timing estimates. Fillers may be omitted by speech recognition; filler timestamps identify a phrase, not an individual word. Metrics do not score confidence, personality or factual truth.' }
}
