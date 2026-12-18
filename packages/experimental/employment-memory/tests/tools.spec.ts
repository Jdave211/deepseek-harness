/** The main-memory tools never promote or overwrite a confirmed fact from a model proposal. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import * as MemoryTools from '@deepseek-ai/dsh-employment-memory'
import { USER_SOURCE } from '../src/core.ts'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'

/** Boot the real store and tools over an in-memory medium. */
async function harness(events: readonly unknown[] = []) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(new MemoryMediaPool()))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(MemoryStore)
  const agent = { session: { id: 'memory-test-session', readEvents: async () => events } } as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    await scoped.plugin(MemoryTools, { maxContextFacts: 8, maxJdChars: 40, maxSearchResults: 8 })
  } })
  return { ctx, agent }
}

/** Run one memory tool and return its raw settled result. */
async function dispatch(ctx: Context, agent: Agent, name: string, operation: Record<string, unknown>, id: string) {
  return await executeToolFixture(ctx, {
    callId: ToolCallId(id),
    name,
    arguments: { operation },
    signal: new AbortController().signal,
    agent,
  })
}

it('refuses to replace a confirmed fact and keeps a new proposal beside it', async () => {
  const { ctx, agent } = await harness()
  const core = ctx.memoryStore.core
  const confirmed = await core.recordFact({
    category: 'skill', key: 'skill.go', statement: 'Go since 2021.', status: 'confirmed', source: USER_SOURCE,
  })

  expect(await dispatch(ctx, agent, 'memory_fact', {
    op: 'propose', id: confirmed.fact.id, category: 'skill', key: 'skill.go', statement: 'Go since 2018.',
  }, 'propose-confirmed')).toMatchObject({ isError: true })

  const proposed = await dispatch(ctx, agent, 'memory_fact', {
    op: 'propose', category: 'skill', key: 'skill.go', statement: 'Go since 2018.',
  }, 'propose-new')
  expect(proposed).toMatchObject({ isError: false })
  const current = core.currentFacts(await core.ensureCandidate())
  expect(current.filter(fact => fact.key === 'skill.go')).toHaveLength(2)
  expect(current.find(fact => fact.id === confirmed.fact.id)).toMatchObject({ status: 'confirmed' })
  expect(current.find(fact => fact.id !== confirmed.fact.id)).toMatchObject({ status: 'unconfirmed', source: { kind: 'model' } })

  const context = await dispatch(ctx, agent, 'memory_context', { task: 'apply' }, 'context')
  expect(context).toMatchObject({ isError: false })
  const envelope = context.value as { result?: { manifest?: { facts?: { factId: string }[] } } }
  expect(envelope.result?.manifest?.facts?.map(fact => fact.factId)).toEqual(expect.arrayContaining([confirmed.fact.id]))
})

it('rejects a proposal that races with a confirmation of the same fact', async () => {
  const { ctx, agent } = await harness()
  const core = ctx.memoryStore.core
  const confirmed = await core.recordFact({
    category: 'skill', key: 'skill.rust', statement: 'Rust since 2022.', status: 'confirmed', source: USER_SOURCE,
  })
  const [confirmation, proposal] = await Promise.all([
    core.confirmFact(confirmed.fact.id, 'Rust since 2021.', USER_SOURCE),
    dispatch(ctx, agent, 'memory_fact', {
      op: 'propose', id: confirmed.fact.id, category: 'skill', key: 'skill.rust', statement: 'Rust since 2018.',
    }, 'propose-raced'),
  ])
  expect(confirmation).toMatchObject({ version: 2, status: 'confirmed', statement: 'Rust since 2021.' })
  expect(proposal).toMatchObject({ isError: true })
  expect(core.getFact(confirmed.fact.id)).toMatchObject({
    version: 2,
    status: 'confirmed',
    statement: 'Rust since 2021.',
  })
  expect(core.factHistory(confirmed.fact.id)).toHaveLength(2)
})


it('records user answers and document quotes as confirmed facts and rejects fabricated quotes', async () => {
  const events = [
    { type: 'tool/call', data: { callId: 'question-1', name: 'ask_user_question', arguments: '{}' } },
    { type: 'tool/result', data: { message: { role: 'tool', toolCallId: 'question-1',
      content: [{ type: 'text', text: JSON.stringify({ answers: [{ id: 'location', answer: 'Willing to relocate to Canada.' }] }) }] } } },
  ]
  const { ctx, agent } = await harness(events)
  const answer = await dispatch(ctx, agent, 'memory_fact', {
    op: 'record_answer', callId: 'question-1', quote: 'Willing to relocate to Canada.',
    category: 'preference', key: 'preference.location', statement: 'Willing to relocate to Canada.',
  }, 'record-answer')
  expect(answer).toMatchObject({ isError: false })
  const fabricated = await dispatch(ctx, agent, 'memory_fact', {
    op: 'record_answer', callId: 'question-1', quote: 'Willing to relocate to Mars.',
    category: 'preference', key: 'preference.location', statement: 'Willing to relocate to Mars.',
  }, 'record-answer-fabricated')
  expect(fabricated).toMatchObject({ isError: true })
  const document = await dispatch(ctx, agent, 'memory_fact', {
    op: 'record_document', sourceId: 'resume-sha', quote: 'Built Python pipelines processing 10,000 records each day.',
    category: 'experience', key: 'experience.python', statement: 'Built Python pipelines processing 10,000 records each day.',
  }, 'record-document')
  expect(document).toMatchObject({ isError: false })
  const context = await dispatch(ctx, agent, 'memory_context', { task: 'apply' }, 'record-context')
  const envelope = context.value as { result?: { manifest?: { facts?: { key: string; status: string }[] } } }
  expect(envelope.result?.manifest?.facts).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: 'preference.location', status: 'confirmed' }),
    expect.objectContaining({ key: 'experience.python', status: 'confirmed' }),
  ]))
})

it('accepts a verbatim logged user message as confirmation and can confirm a proposal', async () => {
  const events = [
    { seq: 7, type: 'user/message', data: { source: { kind: 'user' }, role: 'user',
      content: [{ type: 'text', text: 'I am authorized to work in Canada without sponsorship.' }] } },
  ]
  const { ctx, agent } = await harness(events)
  const proposed = await dispatch(ctx, agent, 'memory_fact', {
    op: 'propose', category: 'preference', key: 'preference.work-authorization', statement: 'Authorized to work in Canada.',
  }, 'propose-auth')
  const proposedId = (proposed.value as { result?: { fact?: { id: string } } }).result?.fact?.id
  expect(proposedId).toBeTruthy()
  const confirmed = await dispatch(ctx, agent, 'memory_fact', {
    op: 'record_answer', id: proposedId, quote: 'authorized to work in Canada',
    category: 'preference', key: 'preference.work-authorization', statement: 'I am authorized to work in Canada without sponsorship.',
  }, 'confirm-user-message')
  expect(confirmed).toMatchObject({ isError: false })
  expect((confirmed.value as { result?: { fact?: { status: string } } }).result?.fact?.status).toBe('confirmed')
  const fabricated = await dispatch(ctx, agent, 'memory_fact', {
    op: 'record_answer', quote: 'I hold a secret clearance.',
    category: 'preference', key: 'preference.clearance', statement: 'I hold a secret clearance.',
  }, 'confirm-fabricated-message')
  expect(fabricated).toMatchObject({ isError: true })
  expect(ctx.memoryStore.core).toBeDefined()
})
