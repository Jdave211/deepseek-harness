/** Deterministic reply rules and optional versioned judge classification. */
import { Context } from '@deepseek-ai/cordis'
import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import {
  classifyReply, classifyReplyRules, MAX_REPLY_TEXT_CHARS, normalizeReplyText, REPLY_RULES_VERSION, replyTextSha256,
} from '../src/reply.ts'

it('classifies opt-outs, out-of-office, not-interested, interested and unclassified replies with rule evidence', () => {
  const optOut = classifyReplyRules('Please UNSUBSCRIBE me; remove me from your list.')
  expect(optOut).toMatchObject({ outcome: 'opt_out', rule: 'opt_out' })
  expect(optOut.quote).toBe('unsubscribe')
  expect(optOut.textSha256).toBe(replyTextSha256(normalizeReplyText('Please UNSUBSCRIBE me; remove me from your list.')))
  expect(classifyReplyRules('I am out of office until Monday').outcome).toBe('out_of_office')
  expect(classifyReplyRules('Not interested, thanks').outcome).toBe('not_interested')
  expect(classifyReplyRules('I am interested and happy to chat').outcome).toBe('interested')
  const unclassified = classifyReplyRules('Here is my availability next week.')
  expect(unclassified.outcome).toBe('unclassified')
  expect(unclassified.quote).toBe('')
  expect(unclassified.textSha256).toMatch(/^[a-f0-9]{64}$/u)
  const long = normalizeReplyText(`  Hello\t\t${'x'.repeat(MAX_REPLY_TEXT_CHARS + 100)}\n\n\nWorld  `)
  expect(long.length).toBeLessThanOrEqual(MAX_REPLY_TEXT_CHARS)
  expect(classifyReplyRules('   ').textSha256).toBe(createHash('sha256').update('').digest('hex'))
})

it('uses deterministic rules first and leaves optional judges out of rule decisions', async () => {
  const ctx = new Context()
  const classify = vi.fn(async () => ({ outcome: 'interested' as const, evidence: 'availability offered' }))
  ctx.provide('outboundReplyJudge', { id: 'judge-1', version: '1.2.3', rubricVersion: 4, classify })
  const matched = await classifyReply(ctx, 'Please remove me from your list', new AbortController().signal)
  expect(matched).toMatchObject({
    outcome: 'opt_out', ruleVersion: REPLY_RULES_VERSION,
    evidence: { source: 'rules', rule: 'opt_out', quote: 'remove me' },
  })
  expect(matched.evidence.textSha256).toMatch(/^[a-f0-9]{64}$/u)
  expect(classify).not.toHaveBeenCalled()
  const unclassified = await classifyReply(ctx, 'Can we discuss the role next Tuesday?', new AbortController().signal)
  expect(unclassified).toMatchObject({
    outcome: 'interested', ruleVersion: REPLY_RULES_VERSION,
    judge: { id: 'judge-1', version: '1.2.3', rubricVersion: 4 },
    evidence: { source: 'judge', quote: 'availability offered' },
  })
  expect(unclassified.evidence.textSha256).toMatch(/^[a-f0-9]{64}$/u)
  expect(classify).toHaveBeenCalledTimes(1)
})

it('returns an unclassified deterministic record when no judge is configured or the signal aborts', async () => {
  const ctx = new Context()
  const none = await classifyReply(ctx, 'Could you share more details?', new AbortController().signal)
  expect(none).toMatchObject({ outcome: 'unclassified', ruleVersion: REPLY_RULES_VERSION, evidence: { source: 'rules', quote: '' } })
  expect(none.judge).toBeUndefined()

  const signal = new AbortController().signal
  const classify = vi.fn(async () => ({ outcome: 'interested' as const, evidence: 'e' }))
  ctx.provide('outboundReplyJudge', { id: 'judge-1', version: 'v1', rubricVersion: 1, classify })
  await expect(classifyReply(ctx, 'Can we discuss next Tuesday?', AbortSignal.abort(new Error('cancelled')))).rejects.toThrow('cancelled')
  expect(classify).not.toHaveBeenCalled()
  await expect(classifyReply(ctx, 'Hello', signal)).resolves.toMatchObject({ outcome: 'interested', judge: { id: 'judge-1' } })
})

it('rejects a judge without an identity, version or positive rubric', async () => {
  for (const judge of [
    { id: '', version: 'v1', rubricVersion: 1 },
    { id: 'judge', version: '', rubricVersion: 1 },
    { id: 'judge', version: 'v1', rubricVersion: 0 },
  ]) {
    const ctx = new Context()
    ctx.provide('outboundReplyJudge', {
      ...judge,
      classify: async () => ({ outcome: 'interested' as const, evidence: 'e' }),
    })
    await expect(classifyReply(ctx, 'anything unclear', new AbortController().signal)).rejects.toThrow('positive rubricVersion')
  }
})
