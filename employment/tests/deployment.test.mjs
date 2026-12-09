import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { prepareEmploymentHome } from '../deployment.mjs'

test('prepares the Employment bundle once and preserves user settings and dependencies', t => {
  const home = mkdtempSync(join(tmpdir(), 'employment-deployment-'))
  t.after(() => rmSync(home, { recursive: true }))
  const profile = join(home, 'profiles', 'desktop')
  mkdirSync(profile, { recursive: true })
  writeFileSync(join(profile, 'package.json'), JSON.stringify({ private: true, dependencies: { custom: '1.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'custom'] } } }))
  writeFileSync(join(profile, 'cordis.patch.yml'), '# User settings\n[]\n')
  prepareEmploymentHome(home)
  prepareEmploymentHome(home)
  const manifest = JSON.parse(readFileSync(join(profile, 'package.json'), 'utf8'))
  assert.deepEqual(manifest.dsh.profile.bundles,
    ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'custom', '@deepseek-ai/dsh-employment', '@deepseek-ai/dsh-agentmail', '@deepseek-ai/dsh-gmail',
      '@deepseek-ai/dsh-google-calendar', '@deepseek-ai/dsh-employment-apply', '@deepseek-ai/dsh-employment-resume',
      '@deepseek-ai/dsh-employment-interview', '@deepseek-ai/dsh-notion', '@deepseek-ai/dsh-client-ui-connectors'])
  assert.equal(manifest.dependencies.custom, '1.0.0')
  assert.equal(readFileSync(join(profile, 'cordis.patch.yml'), 'utf8'), '# User settings\n[]\n')
})

test('backs up the previous generated layer and leaves an unrelated home patch alone', t => {
  const home = mkdtempSync(join(tmpdir(), 'employment-deployment-'))
  t.after(() => rmSync(home, { recursive: true }))
  const path = join(home, 'cordis.patch.yml')
  const legacy = '# Employment deployment over the original DSH desktop/Web application.\n[]\n'
  writeFileSync(path, legacy)
  prepareEmploymentHome(home)
  assert.equal(readFileSync(`${path}.before-employment-bundle`, 'utf8'), legacy)
  assert.equal(readFileSync(path, 'utf8'), '[]\n')
  writeFileSync(path, '# User home settings\n[]\n')
  prepareEmploymentHome(home)
  assert.equal(readFileSync(path, 'utf8'), '# User home settings\n[]\n')
  assert.equal(existsSync(`${path}.before-employment-bundle-1`), false)
})
