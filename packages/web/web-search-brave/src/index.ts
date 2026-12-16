/**
 * Register the Brave Search API provider in `ctx.web`. The subscription token
 * is resolved through `ctx.credentials` (or the launch environment when no
 * credential service is mounted), so a rotated key applies to the next search
 * without writing secrets into profile YAML.
 * @module @deepseek-ai/dsh-web-search-brave
 */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import { credentialRef, credentialRefConfigured, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import Schema from '@deepseek-ai/schemastery'
import type {} from '@deepseek-ai/dsh-web'
import {
  BRAVE_SEARCH_DEFAULT_API_KEY_ENV,
  BRAVE_SEARCH_DEFAULT_BASE_URL,
  BRAVE_SEARCH_DEFAULT_COUNT,
  BRAVE_SEARCH_MAX_COUNT,
  BraveSearchProvider,
  type BraveSafeSearch,
} from './provider.ts'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'web-search-brave'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Plugin configuration read at each search operation. */
export interface Config {
  /** Credential reference holding the Brave Search subscription token; defaults to `BRAVE_SEARCH_API_KEY`. */
  apiKeyEnv: Volatile<string>
  /** Brave Search API base URL; defaults to the official endpoint. */
  baseURL: Volatile<string | undefined>
  /** Results requested per search, from 1 through 20; a smaller request limit wins. */
  count: Volatile<number>
  /** Safe-search filter sent to Brave: `off`, `moderate`, or `strict`. */
  safesearch: Volatile<BraveSafeSearch>
}

/** Loader validation and live defaults for the Brave Search provider. */
export const Config = Schema.object({
  apiKeyEnv: Schema.string().role('credential-ref').default(BRAVE_SEARCH_DEFAULT_API_KEY_ENV).volatile(),
  baseURL: Schema.string().volatile(),
  count: Schema.number().step(1).min(1).max(BRAVE_SEARCH_MAX_COUNT).default(BRAVE_SEARCH_DEFAULT_COUNT).volatile(),
  safesearch: Schema.union(['off', 'moderate', 'strict'] as const).default('moderate').volatile(),
})

/**
 * Register the Brave Search provider with `ctx.web`.
 * @param ctx - context owning the web seam and optional credentials service.
 * @param config - live credential reference, endpoint and result settings.
 */
export function apply(ctx: Context, config: Config): void {
  const options = () => {
    const apiKeyEnv = credentialRef(config.apiKeyEnv.get())
    return {
      apiKeyEnv,
      baseURL: config.baseURL.get() ?? BRAVE_SEARCH_DEFAULT_BASE_URL,
      count: config.count.get(),
      safesearch: config.safesearch.get(),
      resolveApiKey: () => resolveCredentialRef(ctx, apiKeyEnv),
    }
  }
  const provider = new BraveSearchProvider(options)
  ctx.web.registerSearchProvider({
    id: provider.id,
    title: provider.title,
    description: provider.description,
    available: () => provider.available(),
    ready: async () => {
      try {
        return await credentialRefConfigured(ctx, credentialRef(config.apiKeyEnv.get()))
      } catch (_unreadableCredential) {
        return false /* A failed credential read makes this provider unavailable for the request. */
      }
    },
    search: (request, signal) => provider.search(request, signal),
  })
}
