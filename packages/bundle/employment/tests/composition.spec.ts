/** The shipped Employment composition wires every preset through one capability manifest. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { scheduledRunPrompt } from '@deepseek-ai/dsh-employment-automation/src/runner.ts'
import { INTERVIEW_TOOL_NAMES } from '@deepseek-ai/dsh-employment-interview/src/tool-names.ts'
import { MEMORY_TOOL_NAMES } from '@deepseek-ai/dsh-employment-memory/src/tool-names.ts'
import { Config as PolicyConfig } from '@deepseek-ai/dsh-employment-policy'
import { CAPABILITY_MANIFESTS } from '@deepseek-ai/dsh-employment-policy/src/capabilities.ts'
import { expect, it } from 'vitest'

/** One parsed row of the bundle patch. */
interface Row {
  readonly id?: string
  readonly name?: string
  readonly config?: unknown
}

/** Whether a parsed value is a plain record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read the composition's inserted rows. */
function compositionRows(): Row[] {
  const file = fileURLToPath(new URL('../cordis.patch.yml', import.meta.url))
  return loadOverlayPatches('employment', file).flatMap(patch => patch.insert ?? [])
}

/** Plugin rows declared by one preset. */
function presetRows(id: string): Row[] {
  const preset = compositionRows().find(row => row.id === id)
  if (preset === undefined || !isRecord(preset.config) || !Array.isArray(preset.config.plugins)) {
    throw new Error(`preset ${id} has no plugin list`)
  }
  return preset.config.plugins.flatMap((plugin): Row[] => isRecord(plugin) ? [plugin] : [])
}

/** The single policy row of a preset, parsed by the plugin's own Loader schema. */
function policyConfig(rows: Row[]): PolicyConfig {
  const policies = rows.filter(row => row.name === '@deepseek-ai/dsh-employment-policy')
  expect(policies).toHaveLength(1)
  const config = policies[0]?.config
  if (!isRecord(config)) throw new Error('policy row has no configuration')
  const preset = config.preset
  if (preset !== 'apply' && preset !== 'outbound' && preset !== 'interviewing') {
    throw new Error(`policy row names unknown preset ${String(preset)}`)
  }
  return PolicyConfig({ preset })
}

it('keeps the web settings page enabled with DeepSeek and Brave selectable', () => {
  const file = fileURLToPath(new URL('../cordis.patch.yml', import.meta.url))
  const parsed = parseEntryYaml(readFileSync(file, 'utf8'))
  if (!Array.isArray(parsed)) throw new Error('Employment patch must parse to a patch list')
  const disabled = parsed.flatMap((entry): string[] => isRecord(entry) && entry.disabled === true && typeof entry.id === 'string'
    ? [entry.id] : [])
  expect(disabled).not.toContain('web-search-deepseek')
  expect(disabled).not.toContain('ui-settings-web-search')
  expect(disabled).not.toContain('web-search-brave')
})

it('mounts shared stores once at composition level', () => {
  const rows = compositionRows()
  for (const id of ['employment-apply-store', 'employment-memory-store', 'employment-actions-store',
    'employment-apply-journal', 'employment-outbound-store', 'employment-outbound-recovery', 'employment-notifications', 'employment-interview-store']) {
    expect(rows.filter(row => row.id === id)).toHaveLength(1)
  }
  expect(rows.find(row => row.id === 'employment-interview-store')?.name)
    .toBe('@deepseek-ai/dsh-employment-interview/store')
  expect(rows.find(row => row.id === 'employment-outbound-recovery')?.name)
    .toBe('@deepseek-ai/dsh-employment-outbound/recovery')
  expect(rows.find(row => row.id === 'employment-notifications')?.name)
    .toBe('@deepseek-ai/dsh-employment-notifications')
})

it('admits every Apply tool the scheduled runner names', () => {
  const rows = presetRows('preset-apply')
  expect(policyConfig(rows).preset).toBe('apply')
  expect(rows.map(row => row.name)).toEqual(expect.arrayContaining([
    '@deepseek-ai/dsh-employment-apply',
    '@deepseek-ai/dsh-employment-resume',
    '@deepseek-ai/dsh-employment-memory',
  ]))
  const manifest = CAPABILITY_MANIFESTS.apply
  const prompt = scheduledRunPrompt({
    mode: 'full-send', cadenceDays: 1, perRun: 5, weeklyCap: 20, accountCreation: true, captcha: true, captchaBudget: 10,
    captchaSolver: 'twocaptcha', captchaSpendCapUSD: 5, captchaAttemptPriceUSD: 0.01,
    captchaPriceSource: 'provider-list', captchaPriceVersion: '2026-12-17',
  })
  const named = new Set(prompt.match(/\b(?:apply|resume|memory)_[a-z_]+\b|\bask_user_question\b/gu) ?? [])
  expect(named.size).toBeGreaterThan(0)
  for (const expected of ['apply_jobs', 'apply_account', 'apply_fit', 'apply_browser', 'apply_draft', 'apply_answers',
    'apply_submit', 'resume_import', 'resume_tailor', 'memory_context', 'memory_fact', 'ask_user_question']) {
    expect(named).toContain(expected)
  }
  for (const tool of named) expect(manifest.allowedTools).toContain(tool)
  for (const tool of Object.values(MEMORY_TOOL_NAMES)) expect(manifest.allowedTools).toContain(tool)
})

it('keeps Interview on practice and selector tools with no main-harness row', () => {
  const rows = presetRows('preset-interviewing')
  expect(policyConfig(rows).preset).toBe('interviewing')
  expect(rows.map(row => row.name)).toEqual(expect.arrayContaining([
    '@deepseek-ai/dsh-employment-interview', '@deepseek-ai/dsh-employment-policy',
  ]))
  const forbidden = [/employment-apply$/u, /employment-resume/u, /employment-memory/u, /tool-bash/u, /tool-pwsh/u,
    /tool-fs/u, /tool-schedule/u, /tool-jobs/u, /tool-subagent/u, /tool-workflow/u, /tool-cordis/u, /plugin-manager/u]
  for (const row of rows) {
    if (row.name === undefined) continue
    expect(row.name).not.toMatch(/employment-apply$|employment-resume|employment-memory/u)
  }
  const manifest = CAPABILITY_MANIFESTS.interviewing
  expect(manifest.readOnlyConnectors).toBe(false)
  for (const tool of Object.values(INTERVIEW_TOOL_NAMES)) expect(manifest.allowedTools).toContain(tool)
  for (const tool of ['memory_fact', 'memory_context', 'memory_role', 'apply_record', 'apply_browser', 'bash', 'read_file']) {
    expect(manifest.allowedTools).not.toContain(tool)
  }
  for (const pattern of forbidden) {
    expect(rows.some(row => typeof row.name === 'string' && pattern.test(row.name))).toBe(false)
  }
})

it('gives Outbound its own policy over shared memory and research', () => {
  const rows = presetRows('preset-outbound')
  expect(policyConfig(rows).preset).toBe('outbound')
  expect(rows.map(row => row.name)).toContain('@deepseek-ai/dsh-employment-memory')
  const manifest = CAPABILITY_MANIFESTS.outbound
  for (const tool of Object.values(MEMORY_TOOL_NAMES)) expect(manifest.allowedTools).toContain(tool)
  expect(manifest.allowedTools).not.toContain('apply_record')
})
