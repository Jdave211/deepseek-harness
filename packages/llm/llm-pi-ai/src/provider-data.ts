/** Installed provider defaults for configuration surfaces. */

import type { Provider } from '@earendil-works/pi-ai'
import type { LlmConfigurableProvider } from '@deepseek-ai/dsh-llm'
import { OLLAMA_BASE_URL, OLLAMA_PROVIDER_ID, providerOffersOAuth } from './catalog.ts'
import { PROVIDER_DATA } from './provider-data.generated.ts'

/**
 * Return generated display metadata without executing authentication.
 * @param provider - Installed catalog provider, possibly from a newer consumer dependency.
 * @returns Known metadata, or only a fixed public endpoint for an unrecorded provider.
 */
export function providerDefaultsOf(provider: Provider): Pick<LlmConfigurableProvider, 'nativeAuth' | 'defaultBaseURL' | 'baseURLEnv'> {
  if (provider.id === OLLAMA_PROVIDER_ID) {
    return { defaultBaseURL: OLLAMA_BASE_URL, nativeAuth: { env: [], oauth: false, keyless: true } }
  }
  if (provider.id === 'claude-agent') {
    return {
      ...provider.baseUrl === undefined ? {} : { defaultBaseURL: provider.baseUrl },
      nativeAuth: { env: [], oauth: providerOffersOAuth(provider) },
    }
  }
  const data = PROVIDER_DATA[provider.id]
  // A consumer can install a newer pi-ai within the dependency range. An
  // unrecorded provider remains configurable without guessed auth metadata.
  if (data === undefined) return provider.baseUrl && !provider.baseUrl.includes('{') ? { defaultBaseURL: provider.baseUrl } : {}
  const { env, ...endpoint } = data
  return { ...endpoint, nativeAuth: { env, oauth: providerOffersOAuth(provider) } }
}
