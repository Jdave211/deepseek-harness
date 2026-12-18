/** Settings sign-in ownership, prompt withdrawal, expiry and secret-answer non-disclosure. */
import { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { ProviderSignInId } from '../src/types.ts'
import { MemoryCredentials } from '../../../credentials/authorization/tests/memory.ts'
import { ProviderSignIns } from '../src/provider-sign-in.ts'

async function boot() {
  const ctx = new Context()
  await ctx.plugin(MemoryCredentials)
  await ctx.plugin(AuthorizationService)
  const service = new ProviderSignIns(ctx)
  onTestFinished(async () => { await ctx.fiber.dispose() })
  return { ctx, service }
}

it('shows only the initiating flow notices and prompts, accepts the exact question and commits without echoing an answer', async () => {
  const { ctx, service } = await boot()
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) {
      session.notify({ message: 'Sign in', url: 'https://example.test/oauth' })
      const answer = await session.prompt({ kind: 'secret', message: 'Callback code' })
      await ctx.credentials.modifyRecord(key, () => Promise.resolve({ kind: 'grant', payload: { token: answer } }))
    },
  }))
  const first = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(first.id).prompt).toBeDefined() })
  const view = service.read(first.id)
  expect(view.notice?.url).toBe('https://example.test/oauth')
  expect(() => service.begin('anthropic', 'oauth')).toThrow('already running')
  expect(() => { service.answer(first.id, 'old-question' as NonNullable<typeof view.prompt>['id'], 'secret') }).toThrow('no longer pending')
  service.answer(first.id, view.prompt!.id, 'synthetic-token')
  expect(JSON.stringify(service.read(first.id))).not.toContain('synthetic-token')
  await vi.waitFor(() => { expect(service.read(first.id).status).toBe('authorized') })
  expect(await ctx.credentials.readRecord(key)).toMatchObject({ payload: { token: 'synthetic-token' } })
  service.cancel(first.id)
  expect(() => service.read(first.id)).toThrow('expired')
})

it('withdraws a cancelled prompt and rejects unknown flows before starting anything', async () => {
  const { ctx, service } = await boot()
  expect(() => service.begin('missing', 'oauth')).toThrow('does not offer')
  expect(() => service.begin('../anthropic', 'oauth')).toThrow('Invalid')
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) { await session.prompt({ kind: 'text', message: 'Code' }) },
  }))
  const started = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(started.id).prompt).toBeDefined() })
  service.cancel(started.id)
  await vi.waitFor(() => { expect(ctx.authorization.describe(key)?.inFlight).toBe(false) })
  expect(await ctx.credentials.readRecord(key)).toBeUndefined()
})

it('ignores a cancel for an attempt that already expired', async () => {
  const { service } = await boot()
  expect(() => { service.cancel('missing-attempt' as ProviderSignInId) }).not.toThrow()
})

it('reports a flow that fails without being withdrawn', async () => {
  const { ctx, service } = await boot()
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run() { throw new Error('the vendor refused the account') },
  }))
  const started = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(started.id).status).toBe('failed') })
})

it('declines a question whose own signal was already withdrawn', async () => {
  const { ctx, service } = await boot()
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) {
      const controller = new AbortController()
      controller.abort()
      await session.prompt({ kind: 'text', message: 'Code', signal: controller.signal })
    },
  }))
  const started = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(started.id).status).toBe('cancelled') })
})

it('copies a placeholder and select options into the visible question', async () => {
  const { ctx, service } = await boot()
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) {
      const code = await session.prompt({ kind: 'text', message: 'Code', placeholder: 'paste-the-code' })
      const account = await session.prompt({ kind: 'select', message: 'Account', options: [
        { id: 'personal', label: 'Personal', description: 'Home plan' },
        { id: 'work', label: 'Work' },
      ] })
      await ctx.credentials.modifyRecord(key, () => Promise.resolve({ kind: 'grant', payload: { token: `${code}:${account}` } }))
    },
  }))
  const started = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(started.id).prompt).toBeDefined() })
  const first = service.read(started.id).prompt!
  expect(first).toMatchObject({ kind: 'text', message: 'Code', placeholder: 'paste-the-code' })
  service.answer(started.id, first.id, 'SYNTHETIC')
  await vi.waitFor(() => { expect(service.read(started.id).prompt?.kind).toBe('select') })
  const second = service.read(started.id).prompt!
  expect(second.options).toEqual([
    { id: 'personal', label: 'Personal', description: 'Home plan' },
    { id: 'work', label: 'Work' },
  ])
  service.answer(started.id, second.id, 'work')
  await vi.waitFor(() => { expect(service.read(started.id).status).toBe('authorized') })
})

it('withdraws every in-flight attempt when the plugin disposes', async () => {
  const ctx = new Context()
  await ctx.plugin(MemoryCredentials)
  await ctx.plugin(AuthorizationService)
  const service = new ProviderSignIns(ctx)
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) { await session.prompt({ kind: 'text', message: 'Code' }) },
  }))
  const started = service.begin('anthropic', 'oauth')
  await vi.waitFor(() => { expect(service.read(started.id).prompt).toBeDefined() })
  await ctx.fiber.dispose()
  expect(() => service.read(started.id)).toThrow('expired')
})

it('expires an attempt fifteen minutes after it starts', async () => {
  const { ctx, service } = await boot()
  const key = credentialKey('llm-pi-ai', 'anthropic')
  ctx.effect(() => ctx.authorization.registerFlow({ key, label: 'Claude', methods: [{ id: 'oauth', label: 'Claude plan' }],
    async run(session) { await session.prompt({ kind: 'text', message: 'Code' }) },
  }))
  vi.useFakeTimers()
  try {
    const started = service.begin('anthropic', 'oauth')
    expect(service.read(started.id).status).toBe('pending')
    vi.advanceTimersByTime(15 * 60_000)
    expect(() => service.read(started.id)).toThrow('expired')
  } finally {
    vi.useRealTimers()
  }
})
