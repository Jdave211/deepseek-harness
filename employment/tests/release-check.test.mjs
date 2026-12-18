import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import {
  checkBundleLayering, checkDisabledState, checkPackageContentPolicy, checkReleaseDocumentation,
  checkUpdateRollbackMetadata, checkVaultSafeStorage, runReleaseChecks, scanPackageDirectory,
  scanRepositorySecrets,
} from '../tools/release-check.mjs'

const repositoryRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const syntheticKey = ['sk', 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789'].join('-')
const syntheticPrivateKey = ['-----BEGIN', 'PRIVATE', 'KEY-----', 'fixture'].join(' ')

function tempDir(t, prefix) {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

test('local release checks pass on the repository with documented external gates', () => {
  const report = runReleaseChecks({ root: repositoryRoot })
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter(check => check.status === 'failed')))
  assert.ok(report.summary.passed >= 7)
  assert.equal(report.summary.failed, 0)
  const statuses = new Map(report.checks.map(check => [check.id, check.status]))
  for (const id of [
    'bundle-layering', 'disabled-state', 'package-content-policy', 'vault-safe-storage',
    'update-rollback-metadata', 'release-documentation', 'secret-log-artifact-scan',
  ]) {
    assert.equal(statuses.get(id), 'passed', id)
  }
  assert.equal(statuses.get('apple-signing-notarization'), 'pending-external')
  assert.equal(statuses.get('windows-signing'), 'pending-external')
  assert.equal(statuses.get('os-permissions-notification-recording'), 'pending-manual')
  assert.equal(statuses.get('sensevoice-local-model'), 'pending-manual')
})

test('individual release policy checks report concrete passes', () => {
  for (const check of [
    checkBundleLayering, checkDisabledState, checkPackageContentPolicy,
    checkVaultSafeStorage, checkUpdateRollbackMetadata, checkReleaseDocumentation,
  ]) {
    const outcome = check(repositoryRoot)
    assert.equal(outcome.status, 'passed', `${outcome.id}: ${outcome.detail}`)
  }
})

test('secret and artifact scan detects credentials, environment files and output while allowing examples', t => {
  const root = tempDir(t, 'employment-release-scan-')
  writeFileSync(join(root, 'unsafe.txt'), `token ${syntheticKey}\n`)
  writeFileSync(join(root, 'private.pem'), `${syntheticPrivateKey}\n`)
  writeFileSync(join(root, '.env.local'), 'TOKEN=redacted\n')
  writeFileSync(join(root, '.env.example'), 'TOKEN=\n')
  mkdirSync(join(root, 'output', 'diagrams'), { recursive: true })
  writeFileSync(join(root, 'output', 'diagrams', 'plan.excalidraw'), '{}\n')
  const violations = scanRepositorySecrets(root, [
    'unsafe.txt', '.env.local', '.env.example', 'private.pem', 'output/diagrams/plan.excalidraw',
  ])
  assert.deepEqual(
    violations.map(item => `${item.file}:${item.kind}`).sort(),
    ['.env.local:environment file', 'output/diagrams/plan.excalidraw:local output artifact',
      'private.pem:private-key', 'unsafe.txt:openai-style-key'].sort(),
  )
})

test('package directory scan rejects dev-only files, secrets and source maps', t => {
  const root = tempDir(t, 'employment-package-scan-')
  mkdirSync(join(root, 'tests'), { recursive: true })
  mkdirSync(join(root, 'employment', 'tools'), { recursive: true })
  writeFileSync(join(root, '.env'), 'SECRET=redacted\n')
  writeFileSync(join(root, 'tests', 'fixture.js'), 'export {}\n')
  writeFileSync(join(root, 'main.js.map'), '{}\n')
  writeFileSync(join(root, 'employment', 'tools', 'eval.json'), '{}\n')
  writeFileSync(join(root, 'bundle.js'), `const key = "${syntheticKey}"\n`)
  const scan = scanPackageDirectory(root)
  const kinds = new Set(scan.violations.map(item => item.kind))
  for (const kind of ['environment file', 'test directory', 'source map', 'repository tooling', 'openai-style-key']) {
    assert.ok(kinds.has(kind), kind)
  }
  const clean = tempDir(t, 'employment-package-clean-')
  writeFileSync(join(clean, 'main.js'), 'console.log("clean")\n')
  writeFileSync(join(clean, '.env.example'), 'KEY=\n')
  mkdirSync(join(clean, 'resources', 'node_modules', 'third-party', 'test'), { recursive: true })
  writeFileSync(join(clean, 'resources', 'node_modules', 'third-party', 'test', 'fixture.js'), '\n')
  mkdirSync(join(clean, 'resources', 'certs'), { recursive: true })
  writeFileSync(join(clean, 'resources', 'certs', 'cacert.pem'), '-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----\n')
  assert.deepEqual(scanPackageDirectory(clean).violations, [])
  writeFileSync(join(clean, 'resources', 'node_modules', 'third-party', 'private.pem'), `${syntheticPrivateKey}\n`)
  assert.ok(scanPackageDirectory(clean).violations.some(item => item.kind === 'private-key'))
})
