/** Private workspace deployment packages are included in the Desktop package set. */
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { selectPrivateDesktopPackages } from '../scripts/pack-private-packages.ts'

it('selects private runtime deployment packages reachable from dsh without duplicating the separately packed Desktop Host', () => {
  const selected = selectPrivateDesktopPackages(resolve(import.meta.dirname, '../../..'))
  const names = selected.map(pkg => pkg.name)
  for (const expected of [
    '@deepseek-ai/dsh-employment', '@deepseek-ai/dsh-employment-mail',
    '@deepseek-ai/dsh-employment-apply', '@deepseek-ai/dsh-agentmail', '@deepseek-ai/dsh-gmail',
  ]) {
    expect(names).toContain(expected)
  }
  expect(names).not.toContain('@deepseek-ai/dsh-desktop-host')
  expect(names).not.toContain('@deepseek-ai/dsh')
  expect(new Set(names).size).toBe(names.length)
})
