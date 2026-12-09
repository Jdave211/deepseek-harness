/** Prepare an application-owned bundle without replacing user profile settings. */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Select the Employment bundle after the original desktop composition.
 * @param {string} home - Private Harness home for this deployment.
 */
export function prepareEmploymentHome(home) {
  const profile = join(home, 'profiles', 'desktop')
  mkdirSync(profile, { recursive: true })
  const path = join(profile, 'package.json')
  const manifest = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { private: true }
  const dsh = manifest.dsh ?? {}
  const settings = dsh.profile ?? {}
  const bundles = settings.bundles ?? ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']
  const additions = ['@deepseek-ai/dsh-employment', '@deepseek-ai/dsh-agentmail', '@deepseek-ai/dsh-gmail',
    '@deepseek-ai/dsh-google-calendar', '@deepseek-ai/dsh-employment-apply', '@deepseek-ai/dsh-employment-resume', '@deepseek-ai/dsh-employment-interview', '@deepseek-ai/dsh-notion', '@deepseek-ai/dsh-client-ui-connectors']
  const missing = additions.filter(name => !bundles.includes(name))
  if (missing.length > 0) {
    manifest.dsh = { ...dsh, profile: { ...settings, bundles: [...bundles, ...missing] } }
    writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`)
  }
  // Preserve the complete previous application layer before removing its duplicate declarations.
  const legacy = join(home, 'cordis.patch.yml')
  if (existsSync(legacy) && readFileSync(legacy, 'utf8').startsWith('# Employment deployment over the original DSH')) {
    let backup = `${legacy}.before-employment-bundle`
    let ordinal = 0
    while (existsSync(backup)) backup = `${legacy}.before-employment-bundle-${++ordinal}`
    renameSync(legacy, backup)
    writeFileSync(legacy, '[]\n')
  }
}
