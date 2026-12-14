/** Interview preparation imports main-memory snapshots without any write-back route. */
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
import { USER_SOURCE } from '@deepseek-ai/dsh-employment-memory'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import InterviewStore from '@deepseek-ai/dsh-employment-interview/store'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'
import * as InterviewTools from '../src/index.ts'

/** Boot the real stores, tools and a scoped agent over an in-memory medium. */
async function harness() {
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
  await ctx.plugin(InterviewStore, { maxJdChars: 60 })
  const agent = { session: { id: 'interview-session' } } as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    await scoped.plugin(InterviewTools)
  } })
  return { ctx, agent }
}

/** Run one Interview tool and return its JSON result. */
async function call(
  ctx: Context,
  agent: Agent,
  name: string,
  operation: Record<string, unknown>,
  id: string,
): Promise<Record<string, unknown>> {
  const result = await executeToolFixture(ctx, {
    callId: ToolCallId(id),
    name,
    arguments: { operation },
    signal: new AbortController().signal,
    agent,
  })
  if (result.isError) throw new Error(`tool ${name} failed: ${JSON.stringify(result)}`)
  const value: unknown = result.value
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`tool ${name} returned a non-object result`)
  }
  const envelope = value as { readonly result?: unknown }
  const payload = envelope.result ?? value
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error(`tool ${name} returned a non-object payload`)
  }
  return payload as Record<string, unknown>
}

it('imports a scoped fact, reports a later correction as stale and never writes back', async () => {
  const { ctx, agent } = await harness()
  const memory = ctx.memoryStore.core
  const role = await memory.saveRole({
    company: 'Umbrella', title: 'Staff Platform Engineer', requisition: 'U-42',
    url: 'https://umbrella.test/u-42', origin: 'https://umbrella.test',
    jdText: 'Own the deployment platform and its reliability.', source: 'portal',
  })
  const fact = await memory.recordFact({
    category: 'experience', key: 'experience.umbrella', statement: 'Ran the deployment platform for 40 services.',
    status: 'confirmed', source: USER_SOURCE, companyId: role.companyId, roleId: role.id,
  })
  await memory.recordFact({
    category: 'compensation', key: 'compensation.target', statement: 'Targets 260k.',
    status: 'confirmed', source: USER_SOURCE, confidentiality: 'private',
  })
  const factsBefore = memory.currentFacts(await memory.ensureCandidate()).length

  const started = await call(ctx, agent, 'interview_prepare', {
    op: 'start', roleId: role.id, companyId: role.companyId,
  }, 'prep')
  const preparation = started.preparation as { id: string }
  expect(preparation.id).toBeTruthy()

  const found = await call(ctx, agent, 'interview_search', { text: 'deployment' }, 'search')
  expect(found.facts).toEqual([expect.objectContaining({ factId: fact.fact.id, statement: 'Ran the deployment platform for 40 services.' })])
  const hidden = await call(ctx, agent, 'interview_search', { text: '260k' }, 'search-private')
  expect(hidden.facts).toEqual([])

  const imported = await call(ctx, agent, 'interview_import', {
    sourceKind: 'fact', sourceId: fact.fact.id,
  }, 'import')
  const snapshot = imported.import as { id: string; content: { version: number; statement: string } }
  expect(snapshot.content).toMatchObject({ version: 1, statement: 'Ran the deployment platform for 40 services.' })

  await memory.recordFact({
    id: fact.fact.id, category: 'experience', key: 'experience.umbrella',
    statement: 'Ran the deployment platform for 60 services.',
    status: 'confirmed', source: USER_SOURCE, companyId: role.companyId, roleId: role.id,
  })

  const afterCorrection = await call(ctx, agent, 'interview_context', {}, 'context')
  expect(afterCorrection.imports).toHaveLength(1)
  const correctedImport = (afterCorrection.imports as { id: string; stale: boolean; inScope: boolean; content: { version: number } }[])[0]
  expect(correctedImport).toMatchObject({ id: snapshot.id, stale: true, inScope: true })
  expect(correctedImport?.content.version).toBe(1)

  const refreshed = await call(ctx, agent, 'interview_import', {
    sourceKind: 'fact', sourceId: fact.fact.id,
  }, 'refresh')
  expect((refreshed.import as { content: { version: number } }).content.version).toBe(2)
  const context = await call(ctx, agent, 'interview_context', {}, 'context-2')
  expect(context.imports).toHaveLength(2)

  // Practice imports add no main-memory fact.
  expect(memory.currentFacts(await memory.ensureCandidate())).toHaveLength(factsBefore)
  expect(memory.searchFacts({ candidateId: await memory.ensureCandidate(), text: 'deployment platform for 40' })).toEqual([])
  expect(memory.searchFacts({ candidateId: await memory.ensureCandidate(), text: 'deployment platform' }))
    .toEqual([expect.objectContaining({ version: 2, statement: 'Ran the deployment platform for 60 services.' })])
})

it('stops retrieval when the preparation scope changes but keeps imported history readable', async () => {
  const { ctx, agent } = await harness()
  const memory = ctx.memoryStore.core
  const fact = await memory.recordFact({
    category: 'experience', key: 'experience.one', statement: 'Wrote the migration plan.',
    status: 'confirmed', source: USER_SOURCE,
  })
  const started = await call(ctx, agent, 'interview_prepare', { op: 'start', categories: ['experience'] }, 'prep')
  const preparationId = (started.preparation as { id: string }).id
  await call(ctx, agent, 'interview_import', { sourceKind: 'fact', sourceId: fact.fact.id }, 'import')

  const revised = await call(ctx, agent, 'interview_prepare', {
    op: 'start', preparationId, categories: ['skill'],
  }, 'revise')
  expect((revised.preparation as { revision: number }).revision).toBe(2)
  const search = await call(ctx, agent, 'interview_search', { text: 'migration' }, 'search-after')
  expect(search.facts).toEqual([])
  const context = await call(ctx, agent, 'interview_context', {}, 'context-after')
  expect(context.imports).toHaveLength(1)
  const narrowedImport = (context.imports as { inScope: boolean; content: { statement: string } }[])[0]
  expect(narrowedImport).toMatchObject({ inScope: false })
  expect(narrowedImport?.content.statement).toBe('Wrote the migration plan.')
})

it('refuses an import outside the preparation scope', async () => {
  const { ctx, agent } = await harness()
  const memory = ctx.memoryStore.core
  const role = await memory.saveRole({
    company: 'Hooli', title: 'Engineer', requisition: 'H-1',
    url: 'https://hooli.test/h-1', origin: 'https://hooli.test', source: 'portal',
  })
  const other = await memory.saveRole({
    company: 'Hooli', title: 'Engineer', requisition: 'H-2',
    url: 'https://hooli.test/h-2', origin: 'https://hooli.test', source: 'portal',
  })
  const fact = await memory.recordFact({
    category: 'experience', key: 'experience.hooli', statement: 'Other team.',
    status: 'confirmed', source: USER_SOURCE, companyId: role.companyId, roleId: other.id,
  })
  await call(ctx, agent, 'interview_prepare', { op: 'start', roleId: role.id, companyId: role.companyId }, 'prep')
  const result = await executeToolFixture(ctx, {
    callId: ToolCallId('import-denied'),
    name: 'interview_import',
    arguments: { operation: { sourceKind: 'fact', sourceId: fact.fact.id } },
    signal: new AbortController().signal,
    agent,
  })
  expect(result).toMatchObject({ isError: true })
})


it('loads the application UI entry without exposing Interview tools at root', async () => {
  const { ctx } = await harness()
  await ctx.plugin(InterviewTools, { toolsEnabled: false })
  expect(ctx.tools.getAll().filter(tool => tool.name.startsWith('interview_'))).toEqual([])
})


it('persists practice answers, evidence-linked rubric results and progress by session/role', async () => {
  const { ctx, agent } = await harness()
  const memory = ctx.memoryStore.core
  const role = await memory.saveRole({
    company: 'Umbrella', title: 'Staff Platform Engineer', requisition: 'U-42',
    url: 'https://umbrella.test/u-42', origin: 'https://umbrella.test',
    jdText: 'Own the deployment platform.', source: 'portal',
  })
  await call(ctx, agent, 'interview_prepare', {
    op: 'start', roleId: role.id, companyId: role.companyId,
  }, 'practice-prep')
  const started = await call(ctx, agent, 'interview_practice', { op: 'start', rubricVersion: 2 }, 'practice-start')
  const practice = started.practice as { id: string; sessionId: string; roleId: string; rubricVersion: number }
  expect(practice).toMatchObject({ sessionId: 'interview-session', roleId: role.id, rubricVersion: 2 })

  const answered = await call(ctx, agent, 'interview_practice', {
    op: 'answer', practiceId: practice.id, question: 'Tell me about a platform migration.',
    answer: 'I moved forty services with staged rollouts.',
    transcriptRef: 'transcript-1', recordingId: 'recording-1',
  }, 'practice-answer')
  const answer = answered.answer as { id: string; revision: number }
  expect(answer.revision).toBe(1)
  const revised = await call(ctx, agent, 'interview_practice', {
    op: 'answer', practiceId: practice.id, answerId: answer.id,
    question: 'Tell me about a platform migration.',
    answer: 'I moved forty services with staged rollouts and rollback checks.',
  }, 'practice-revise')
  expect((revised.answer as { revision: number }).revision).toBe(2)

  const missingEvidence = await call(ctx, agent, 'interview_rubric', {
    op: 'save', practiceId: practice.id, criterion: 'Specific evidence', verdict: 'strong', feedback: 'Clear outcome.',
  }, 'rubric-no-evidence').catch((error: unknown) => error)
  expect(String(missingEvidence)).toContain('answer or evidence quote')
  await call(ctx, agent, 'interview_rubric', {
    op: 'save', practiceId: practice.id, answerId: answer.id, criterion: 'Specific evidence',
    verdict: 'strong', evidenceQuote: 'staged rollouts', feedback: 'Name the rollback check earlier.',
  }, 'rubric-save')
  await call(ctx, agent, 'interview_rubric', {
    op: 'save', practiceId: practice.id, criterion: 'Quantified impact', verdict: 'adequate',
    evidenceQuote: 'forty services', feedback: 'Add the measured reliability result.',
  }, 'rubric-second')

  const results = await call(ctx, agent, 'interview_rubric', { op: 'list', practiceId: practice.id }, 'rubric-list')
  expect(results.results).toHaveLength(2)
  const progress = await call(ctx, agent, 'interview_rubric', { op: 'progress', practiceId: practice.id }, 'rubric-progress')
  expect(progress.progress).toMatchObject({
    practiceId: practice.id, rubricVersion: 2, answers: 1, results: 2,
    byVerdict: { strong: 1, adequate: 1, missing: 0, unknown: 0 }, status: 'active',
  })
  await call(ctx, agent, 'interview_practice', { op: 'complete', practiceId: practice.id }, 'practice-complete')
  const after = await call(ctx, agent, 'interview_practice', { op: 'progress', practiceId: practice.id }, 'practice-progress')
  expect(after.progress).toMatchObject({ status: 'completed' })
  const late = await call(ctx, agent, 'interview_practice', {
    op: 'answer', practiceId: practice.id, question: 'Later?', answer: 'No.',
  }, 'practice-late').catch((error: unknown) => error)
  expect(String(late)).toContain('completed')
})
