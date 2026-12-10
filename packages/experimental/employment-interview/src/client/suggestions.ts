/** Model recommendations for the two interview capture modes. */
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { InterviewKind } from '../types.ts'

/** One model chip in the studio. */
export interface SuggestedModel {
  readonly provider: string
  readonly providerName: string
  readonly model: string
  readonly name: string
  /** First candidate for the mode, shown with a recommendation badge. */
  readonly recommended: boolean
}

/** Fallbacks shown before a session has a model directory. */
const FALLBACKS: Readonly<Record<InterviewKind, readonly Omit<SuggestedModel, 'recommended'>[]>> = {
  video: [
    { provider: 'google', providerName: 'Google', model: 'gemini-live', name: 'Gemini Live' },
    { provider: 'openai', providerName: 'OpenAI', model: 'openai-realtime', name: 'OpenAI Realtime' },
  ],
  audio: [
    { provider: 'openai', providerName: 'OpenAI', model: 'openai-realtime-audio', name: 'OpenAI Realtime audio' },
    { provider: 'google', providerName: 'Google', model: 'gemini-live-audio', name: 'Gemini Live audio' },
  ],
}

/**
 * Rank the configured models for a capture mode. Video prefers a live vision or
 * multimodal model; voice prefers a live audio model.
 * @param models - current model directory, absent on the blank home.
 * @param kind - video or audio practice.
 * @returns up to three candidates, best first.
 */
export function recommendedModels(models: ModelDirectoryState | undefined, kind: InterviewKind): readonly SuggestedModel[] {
  if (models === undefined) {
    return FALLBACKS[kind].map((candidate, index) => ({ ...candidate, recommended: index === 0 }))
  }
  const candidates = models.groups.flatMap(group => group.models.map(model => ({
    provider: group.id,
    providerName: group.name,
    model: model.id,
    name: model.name,
    text: `${model.name} ${model.description ?? ''}`.toLowerCase(),
  })))
  const score = (text: string): number => {
    if (kind === 'video') {
      return (text.includes('gemini') && text.includes('live') ? 10 : 0)
        + (text.includes('openai') && text.includes('realtime') ? 8 : 0)
        + (/vision|multimodal|omni/u.test(text) ? 4 : 0)
        + (text.includes('video') ? 2 : 0)
    }
    return (text.includes('realtime') && text.includes('audio') ? 10 : 0)
      + (text.includes('gemini') && text.includes('live') ? 8 : 0)
      + (/audio|voice|speech/u.test(text) ? 4 : 0)
  }
  const scored = candidates.map(candidate => ({ ...candidate, score: score(candidate.text) }))
  const useful = scored.filter(candidate => candidate.score > 0)
  const ranked = (useful.length > 0 ? useful : scored).sort((left, right) => right.score - left.score)
  return ranked.slice(0, 3).map((candidate, index) => ({
    provider: candidate.provider,
    providerName: candidate.providerName,
    model: candidate.model,
    name: candidate.name,
    recommended: index === 0,
  }))
}
