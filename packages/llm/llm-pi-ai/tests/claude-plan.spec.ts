/** Claude plan authentication is independent from the Anthropic API-key route. */
import { expect, it } from 'vitest'
import { catalogModels, catalogProvider } from '../src/catalog.ts'
import { providerDefaultsOf } from '../src/provider-data.ts'
import { recordKeyFor } from '../src/auth.ts'
import { resolveProfiles } from '../src/config.ts'

it('offers a separate OAuth-only route with the installed Claude catalog and separate credential record', async () => {
  const plan = catalogProvider('claude-agent')!
  expect(plan.name).toBe('Claude Agent')
  expect(plan.auth.apiKey).toBeUndefined()
  expect(plan.auth.oauth).toBe(catalogProvider('anthropic')!.auth.oauth)
  expect(providerDefaultsOf(plan).nativeAuth).toEqual({ env: [], oauth: true })
  expect(recordKeyFor('claude-agent')).not.toBe(recordKeyFor('anthropic'))
  const catalog = [...catalogModels('claude-agent').values()]
  expect(catalog.length).toBeGreaterThan(0)
  expect(catalog.every(model => model.provider === 'claude-agent')).toBe(true)
  const profiles = resolveProfiles({ 'claude-agent': {} })
  expect(profiles.get('claude-agent')?.apiKeyEnv).toBeUndefined()
  expect(profiles.get('claude-agent')?.piProvider?.getModels().length).toBeGreaterThan(0)
})
