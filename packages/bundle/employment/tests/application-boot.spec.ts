/** Boots the Employment store and policy overlay through the real `dsh` headless application. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LOADER_SMOKE_TEST_TIMEOUT_MS, runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { expect, it, onTestFinished } from 'vitest'

/** Write a patch that installs the Employment stores, policy, and mock model. */
async function writeBootPatch(): Promise<{ dir: string; file: string }> {
  const dir = await mkdtemp(join(fileURLToPath(new URL('.', import.meta.url)), '.boot-'))
  onTestFinished(async () => { await rm(dir, { recursive: true, force: true }) })
  const patch = [
    {
      insert: [
        { id: 'employment-apply-store', name: '@deepseek-ai/dsh-employment-apply/store' },
        { id: 'employment-memory-store', name: '@deepseek-ai/dsh-employment-memory/store' },
        { id: 'employment-actions-store', name: '@deepseek-ai/dsh-employment-actions' },
        { id: 'employment-apply-journal', name: '@deepseek-ai/dsh-employment-apply/journal', config: { recoveryIntervalMs: 60000 } },
        { id: 'employment-outbound-store', name: '@deepseek-ai/dsh-employment-outbound/store' },
        { id: 'employment-outbound-recovery', name: '@deepseek-ai/dsh-employment-outbound/recovery', config: { recoveryIntervalMs: 60000 } },
        { id: 'employment-interview-store', name: '@deepseek-ai/dsh-employment-interview/store' },
        { id: 'llm-mock', name: '@deepseek-ai/dsh-llm-mock', config: { reply: 'BOOTED_OK' } },
        { id: 'employment-policy', name: '@deepseek-ai/dsh-employment-policy', config: { preset: 'apply' } },
      ],
    },
    { id: 'agent-default-model', config: { provider: 'mock', model: 'mock' } },
  ]
  const file = join(dir, 'employment-boot.patch.json')
  await writeFile(file, JSON.stringify(patch, null, 2))
  return { dir, file }
}

/** Boot the real headless application with a mock model. */
async function boot(): Promise<string> {
  try {
    const { file } = await writeBootPatch()
    const result = await runLoaderSmoke({
      label: 'Employment application boot',
      tempDirPrefix: 'dsh-employment-boot-',
      binScript: fileURLToPath(new URL('../../../../apps/cli/src/bin.ts', import.meta.url)),
      sourceImport: 'tsx/esm',
      configPath: file,
      tsconfigPath: fileURLToPath(new URL('../../../../tsconfig.json', import.meta.url)),
      binArgs: ['--profile', 'headless', '--patch', file, '--json', 'Reply with exactly BOOTED_OK.'],
      env: { DSH_TELEMETRY_DISABLED: '1' },
      processTimeoutMs: LOADER_SMOKE_TEST_TIMEOUT_MS,
    })
    return `${result.stdout}\n${result.stderr}`
  } catch (error) {
    return `BOOT_ERROR: ${error instanceof Error ? error.message : String(error)}\n${error instanceof Error ? error.stack ?? '' : ''}`
  }
}

it('boots the real headless application with the Employment stores and policy', async () => {
  const output = await boot()
  expect(output).toContain('BOOTED_OK')
}, LOADER_SMOKE_TEST_TIMEOUT_MS)
