/** Runnable Career Harness release checklist: static bundle, disabled-state, metadata, secret and package checks. */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareEmploymentHome } from '../deployment.mjs'

const REPOSITORY_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)))

const EXPECTED_DEFAULT_BUNDLES = [
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  '@deepseek-ai/dsh-employment',
  '@deepseek-ai/dsh-agentmail',
  '@deepseek-ai/dsh-gmail',
  '@deepseek-ai/dsh-google-calendar',
  '@deepseek-ai/dsh-employment-apply',
  '@deepseek-ai/dsh-employment-resume',
  '@deepseek-ai/dsh-employment-interview',
  '@deepseek-ai/dsh-client-ui-connectors',
]

const SECRET_PATTERNS = [
  ['private-key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/u],
  ['aws-access-key', /\bAKIA[0-9A-Z]{16}\b/u],
  ['openai-style-key', /\bsk-(?=[A-Za-z0-9_-]{32,}\b)(?=[A-Za-z0-9_-]*[A-Z])(?=[A-Za-z0-9_-]*[a-z])[A-Za-z0-9_-]+/u],
  ['anthropic-key', /\bsk-ant-[A-Za-z0-9_-]{32,}\b/u],
  ['google-api-key', /\bAIza[0-9A-Za-z_-]{30,}\b/u],
  ['github-token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b/u],
  ['github-pat', /\bgithub_pat_[A-Za-z0-9_]{30,}\b/u],
  ['slack-token', /\bxox[abprs]-[A-Za-z0-9-]{20,}\b/u],
]

const FORBIDDEN_TRACKED = [
  ['vault state', /(?:^|\/)vault\.json$/u],
  ['private key material', /\.(?:p12|pfx|key)$/u],
  ['local output artifact', /^output\/(?:diagrams|imagegen|research)\//u],
  ['coverage output', /^coverage\//u],
  ['log file', /\.log$/u],
]

const FORBIDDEN_PACKAGE_PATHS = [
  ['vault state', /(?:^|\/)vault\.json$/u],
  ['private key material', /\.(?:p12|pfx|key)$/u],
  ['repository tooling', /(?:^|\/)employment\/tools\//u],
  ['diagnostic output', /(?:^|\/)(?:output|coverage|eval-artifacts|\.desktop-build)\//u],
  ['source map', /\.map$/u],
  ['TypeScript build cache', /\.tsbuildinfo$/u],
  ['log file', /\.log$/u],
]

function isThirdPartyNodeModulesTestPath(rel) {
  if (!/(?:^|\/)(?:tests?|__tests__)\//u.test(rel)) return false
  const marker = rel.lastIndexOf('/node_modules/')
  if (marker < 0) return false
  const after = rel.slice(marker + '/node_modules/'.length)
  return !after.startsWith('@deepseek-ai/')
}

function isEnvironmentFile(file) {
  const name = basename(file)
  return (name === '.env' || name.startsWith('.env.')) && !name.endsWith('.example')
}

function read(root, path) {
  return readFileSync(join(root, path), 'utf8')
}

function readJson(root, path) {
  return JSON.parse(read(root, path))
}

function blockFor(text, id) {
  const lines = text.split(/\r?\n/u)
  const start = lines.findIndex(line => new RegExp(`^\\s*- id: ${id.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\s*$`, 'u').test(line))
  if (start < 0) return undefined
  const indent = lines[start].search(/\S/u)
  const block = [lines[start]]
  for (let index = start + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line.trim() !== '' && line.search(/\S/u) <= indent) break
    block.push(line)
  }
  return block.join('\n')
}

function result(id, status, detail, evidence) {
  return { id, status, detail, ...(evidence === undefined ? {} : { evidence }) }
}

/** Check default bundle layering, idempotence and on-demand Notion configuration. */
export function checkBundleLayering(root = REPOSITORY_ROOT) {
  const violations = []
  const home = mkdtempSync(join(tmpdir(), 'employment-release-bundles-'))
  try {
    prepareEmploymentHome(home)
    const profile = join(home, 'profiles', 'desktop', 'package.json')
    const first = JSON.parse(readFileSync(profile, 'utf8'))
    const bundles = first.dsh?.profile?.bundles
    if (!Array.isArray(bundles)) violations.push('profile bundles are missing')
    else {
      if (JSON.stringify(bundles) !== JSON.stringify(EXPECTED_DEFAULT_BUNDLES)) {
        violations.push(`default bundle order differs: ${bundles.join(', ')}`)
      }
      const base = bundles.indexOf('@deepseek-ai/dsh-base')
      const web = bundles.indexOf('@deepseek-ai/dsh-web-app')
      const employment = bundles.indexOf('@deepseek-ai/dsh-employment')
      if (base !== 0 || web <= base || employment <= web) violations.push('base, web-app and employment layering order is wrong')
      if (bundles.includes('@deepseek-ai/dsh-notion')) violations.push('on-demand Notion must not be a default bundle')
      if (new Set(bundles).size !== bundles.length) violations.push('default bundles contain duplicates')
    }
    prepareEmploymentHome(home)
    const second = JSON.parse(readFileSync(profile, 'utf8'))
    if (JSON.stringify(second.dsh?.profile?.bundles) !== JSON.stringify(bundles)) {
      violations.push('preparing the same home twice changed the bundle list')
    }
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
  const customHome = mkdtempSync(join(tmpdir(), 'employment-release-custom-'))
  try {
    const profileDir = join(customHome, 'profiles', 'desktop')
    mkdirSync(profileDir, { recursive: true })
    const profile = join(profileDir, 'package.json')
    writeFileSync(profile, JSON.stringify({
      private: true, dependencies: { custom: '1.0.0' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'custom'], note: 'keep' } },
    }))
    prepareEmploymentHome(customHome)
    const manifest = JSON.parse(readFileSync(profile, 'utf8'))
    if (manifest.dependencies.custom !== '1.0.0') violations.push('existing profile dependencies were not preserved')
    if (manifest.dsh.profile.note !== 'keep') violations.push('existing profile settings were not preserved')
    if (!manifest.dsh.profile.bundles.includes('custom')) violations.push('existing custom bundle was not preserved')
  } finally {
    rmSync(customHome, { recursive: true, force: true })
  }
  const patch = read(root, 'packages/bundle/employment/cordis.patch.yml')
  for (const id of ['employment-mail', 'employment-interview-realtime', 'employment-automation', 'employment-actions-store']) {
    if (blockFor(patch, id) === undefined) violations.push(`employment bundle row ${id} is missing`)
  }
  const bundleManifest = readJson(root, 'packages/bundle/employment/package.json')
  if (bundleManifest.dependencies?.['@deepseek-ai/dsh-notion'] !== undefined) {
    violations.push('Notion is a default employment bundle dependency instead of on-demand')
  }
  const examples = read(root, 'employment/tools/examples/mail-calendar.patch.yml')
  const notion = blockFor(examples, 'employment-notion')
  if (notion === undefined || !/disabled:\s*true/u.test(notion)) {
    violations.push('Notion example row must stay disabled')
  }
  return result(
    'bundle-layering',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0 ? 'base + web-app + employment defaults are ordered, idempotent and keep Notion on demand' : violations.join('; '),
    { bundles: EXPECTED_DEFAULT_BUNDLES },
  )
}

/** Check shipped connections, telemetry and realtime examples stay disabled by default. */
export function checkDisabledState(root = REPOSITORY_ROOT) {
  const violations = []
  const patch = read(root, 'packages/bundle/employment/cordis.patch.yml')
  const mail = blockFor(patch, 'employment-mail')
  if (mail === undefined || !/provider:\s*none/u.test(mail)) violations.push('mail provider must default to none')
  const realtime = blockFor(patch, 'employment-interview-realtime')
  for (const pattern of [/enabled:\s*false/u, /consentAcknowledged:\s*false/u, /maxSpendUSD:\s*0/u, /credentialRef:\s*''/u]) {
    if (realtime === undefined || !pattern.test(realtime)) violations.push(`realtime default row must include ${pattern.source}`)
  }
  const notifications = blockFor(patch, 'employment-notifications')
  if (notifications === undefined || !/desktop:\s*false/u.test(notifications)) {
    violations.push('desktop notifications must default to false')
  }
  for (const disabledId of [
    'ui-settings-account', 'desktop-product-telemetry', 'llm-deepseek-account',
    'web-search-deepseek', 'ui-settings-session-log', 'session-log-deepseek',
  ]) {
    const block = blockFor(patch, disabledId)
    if (block === undefined || !/disabled:\s*true/u.test(block)) violations.push(`${disabledId} must stay disabled`)
  }
  const realtimeExample = readJson(root, 'employment/tools/examples/realtime.example.json')
  if (realtimeExample.enabled !== false || realtimeExample.maxSpendUSD !== null) {
    violations.push('realtime example must stay disabled with no spend cap')
  }
  const mailExample = read(root, 'employment/tools/examples/mail-calendar.patch.yml')
  for (const id of ['employment-agentmail', 'employment-gmail', 'employment-calendar', 'employment-workspace-fallback', 'employment-notion']) {
    const block = blockFor(mailExample, id)
    if (block === undefined || !/disabled:\s*true/u.test(block)) violations.push(`${id} example row must stay disabled`)
  }
  return result(
    'disabled-state',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0 ? 'mail, realtime, telemetry, connector examples and notifications default disabled' : violations.join('; '),
  )
}

/** Check Desktop packaging exclusions and runtime file policy keep dev-only resources out. */
export function checkPackageContentPolicy(root = REPOSITORY_ROOT) {
  const violations = []
  const builder = read(root, 'apps/desktop/scripts/electron-builder-config.mjs')
  for (const pattern of [
    /asar:\s*true/u,
    /!node_modules\/\*\*\/\*\.\{js,cjs,mjs,ts,cts,mts,css\}\.map/u,
    /!node_modules\/\*\*\/\*\.tsbuildinfo/u,
    /dshBuildCommit/u,
    /dshBuildDirty/u,
  ]) {
    if (!pattern.test(builder)) violations.push(`electron builder config lacks ${pattern.source}`)
  }
  const runtimePolicy = read(root, 'apps/desktop/scripts/runtime-file-policy.ts')
  for (const pattern of [
    /source map/u,
    /TypeScript declaration/u,
    /TypeScript build cache/u,
    /Domino test fixtures/u,
    /Domino development tooling/u,
  ]) {
    if (!pattern.test(runtimePolicy)) violations.push(`runtime file policy lacks ${pattern.source}`)
  }
  const bundleManifest = readJson(root, 'packages/bundle/employment/package.json')
  const files = bundleManifest.files ?? []
  for (const forbidden of ['tests', 'test', 'output', 'coverage', 'eval-artifacts']) {
    if (files.some(entry => String(entry).split('/')[0] === forbidden)) {
      violations.push(`employment bundle package files include ${forbidden}`)
    }
  }
  return result(
    'package-content-policy',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0 ? 'electron-builder and runtime-file policy exclude maps, declarations, caches and test fixtures' : violations.join('; '),
  )
}

/** Scan tracked repository files for credentials and forbidden local artifacts. */
export function scanRepositorySecrets(root = REPOSITORY_ROOT, files = undefined) {
  let listed = files
  if (listed === undefined) {
    const output = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    listed = output.split('\0').filter(Boolean)
  }
  const violations = []
  for (const file of listed) {
    if (isEnvironmentFile(file)) violations.push({ file, kind: 'environment file', message: 'forbidden tracked environment file' })
    for (const [kind, pattern] of FORBIDDEN_TRACKED) {
      if (pattern.test(file)) violations.push({ file, kind, message: `forbidden tracked ${kind}` })
    }
    const full = join(root, file)
    if (!existsSync(full) || !statSync(full).isFile() || statSync(full).size > 2_000_000) continue
    let text
    try {
      text = readFileSync(full, 'utf8')
    } catch (_unreadableBinary) {
      continue
    }
    if (text.includes('\0')) continue
    for (const [kind, pattern] of SECRET_PATTERNS) {
      if (pattern.test(text)) violations.push({ file, kind, message: `possible ${kind}` })
    }
  }
  return violations
}

/** Check repository and local secret handling policy for the Electron safeStorage vault. */
export function checkVaultSafeStorage(root = REPOSITORY_ROOT) {
  const violations = []
  const apply = read(root, 'apps/desktop/src/employment-apply.ts')
  const guards = apply.match(/safeStorage\.isEncryptionAvailable\(\)/gu) ?? []
  if (guards.length < 2) violations.push('seal and open must both check OS encryption availability')
  const required = (apply.match(/APPLY_OS_ENCRYPTION_REQUIRED/gu) ?? []).length
  if (required < 2) violations.push('vault must fail closed with APPLY_OS_ENCRYPTION_REQUIRED')
  const vault = read(root, 'apps/desktop/src/employment-vault.ts')
  for (const pattern of [/seal\(value: string\): string/u, /open\(ciphertext: string\): string/u, /this\.encryption\.seal/u, /this\.encryption\.open/u]) {
    if (!pattern.test(vault)) violations.push(`vault lacks ${pattern.source}`)
  }
  if (!existsSync(join(root, 'apps/desktop/tests/employment-vault.spec.ts'))) {
    violations.push('vault test coverage is missing')
  }
  return result(
    'vault-safe-storage',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0 ? 'vault seals and opens only through OS safeStorage and refuses unavailable encryption' : violations.join('; '),
  )
}

/** Check update metadata, release versions and rollback targets. */
export function checkUpdateRollbackMetadata(root = REPOSITORY_ROOT) {
  const violations = []
  const rootPackage = readJson(root, 'package.json')
  const desktopPackage = readJson(root, 'apps/desktop/package.json')
  if (rootPackage.version !== desktopPackage.version) {
    violations.push(`desktop version ${desktopPackage.version} differs from root ${rootPackage.version}`)
  }
  const builder = read(root, 'apps/desktop/scripts/electron-builder-config.mjs')
  for (const pattern of [/artifactName/u, /dshDesktopUpdateChannel/u, /dshBuildCommit/u, /dshBuildDirty/u, /unsigned/u]) {
    if (!pattern.test(builder)) violations.push(`update metadata source lacks ${pattern.source}`)
  }
  const rollback = read(root, 'apps/desktop/scripts/desktop-rollback.ts')
  for (const pattern of [/rollbackDesktopChannel/u, /channel YAML/u, /tag operation is never called/u]) {
    if (!pattern.test(rollback)) violations.push(`rollback implementation lacks ${pattern.source}`)
  }
  if (!existsSync(join(root, 'apps/desktop/scripts/rollback-desktop-channel.ts'))) {
    violations.push('rollback CLI is missing')
  }
  const artifactsDir = join(root, 'employment/tools/eval-artifacts')
  const files = existsSync(artifactsDir) ? readdirSync(artifactsDir).filter(file => file.endsWith('.json')) : []
  if (files.length === 0) violations.push('release evaluation artifacts are missing')
  const profiles = new Set()
  let benchmarkCount = 0
  for (const file of files) {
    const value = JSON.parse(readFileSync(join(artifactsDir, file), 'utf8'))
    if (value.profile !== undefined) {
      profiles.add(value.profile)
      if (typeof value.version !== 'string' || typeof value.rollbackTo !== 'string' || value.rollbackTo === value.version) {
        violations.push(`${file} lacks distinct release and rollback versions`)
      }
      if (typeof value.approved !== 'boolean' || typeof value.datasetHash !== 'string') {
        violations.push(`${file} lacks release decision metadata`)
      }
    } else if (value.report !== undefined) {
      benchmarkCount += 1
    }
  }
  for (const profile of ['main', 'interview']) {
    if (!profiles.has(profile)) violations.push(`missing ${profile} release artifact`)
  }
  if (benchmarkCount === 0) violations.push('missing stock-DSH benchmark artifact')
  return result(
    'update-rollback-metadata',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0
      ? `version ${rootPackage.version} matches; update channel/build metadata and rollback targets are recorded`
      : violations.join('; '),
    { version: rootPackage.version, releaseProfiles: [...profiles], benchmarkArtifacts: benchmarkCount },
  )
}

/** Check release and live-validation documentation covers external and OS-only steps. */
export function checkReleaseDocumentation(root = REPOSITORY_ROOT) {
  const violations = []
  const live = read(root, 'employment/tools/LIVE-VALIDATION.md')
  for (const phrase of [
    'Live evidence table', 'pending manual', 'Apple Developer', 'notarization', 'notification',
    'SenseVoice', 'microphone', 'Screen Recording',
  ]) {
    if (!live.includes(phrase)) violations.push(`LIVE-VALIDATION.md lacks "${phrase}"`)
  }
  const checklist = read(root, 'employment/tools/RELEASE-CHECKLIST.md')
  for (const phrase of [
    'unsigned', 'safeStorage', 'bundle layering', 'update', 'rollback', 'dev-only',
    'secret', 'disabled', 'notarization', 'OS permission', 'SenseVoice',
  ]) {
    if (!checklist.toLowerCase().includes(phrase.toLowerCase())) violations.push(`RELEASE-CHECKLIST.md lacks "${phrase}"`)
  }
  return result(
    'release-documentation',
    violations.length === 0 ? 'passed' : 'failed',
    violations.length === 0 ? 'live-validation and release checklist cover signing, OS permissions, recording, SenseVoice and evidence' : violations.join('; '),
  )
}

/** Scan one unpacked or packaged application directory for dev-only and secret-bearing files. */
export function scanPackageDirectory(appPath) {
  const violations = []
  let visited = 0
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      visited += 1
      const full = join(directory, entry.name)
      const rel = relative(appPath, full).split('\\').join('/')
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (visited > 200_000) {
        violations.push({ path: rel, kind: 'scan-limit', message: 'package scan exceeded entry limit' })
        return
      }
      if (isEnvironmentFile(rel)) violations.push({ path: rel, kind: 'environment file', message: 'forbidden packaged environment file' })
      if (/(?:^|\/)(?:tests?|__tests__)\//u.test(rel) && !isThirdPartyNodeModulesTestPath(rel)) {
        violations.push({ path: rel, kind: 'test directory', message: 'forbidden packaged test directory' })
      }
      for (const [kind, pattern] of FORBIDDEN_PACKAGE_PATHS) {
        if (pattern.test(rel)) violations.push({ path: rel, kind, message: `forbidden packaged ${kind}` })
      }
      if (statSync(full).size > 2_000_000) continue
      let text
      try {
        text = readFileSync(full, 'utf8')
      } catch (_unreadableBinary) {
        continue
      }
      if (text.includes('\0')) continue
      for (const [kind, pattern] of SECRET_PATTERNS) {
        if (pattern.test(text)) violations.push({ path: rel, kind, message: `possible ${kind} in package` })
      }
    }
  }
  walk(appPath)
  return { entries: visited, violations }
}

function findLocalPackageApp(root) {
  const targets = join(root, 'apps/desktop/.desktop-build/targets')
  if (!existsSync(targets)) return undefined
  const search = (directory, depth) => {
    if (depth > 5) return undefined
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const full = join(directory, entry.name)
      if (entry.name.endsWith('.app') || entry.name === 'win-unpacked') return full
      const nested = search(full, depth + 1)
      if (nested !== undefined) return nested
    }
    return undefined
  }
  return search(targets, 0)
}

/** Run every local release check and return a secret-free report. */
export function runReleaseChecks(options = {}) {
  const root = options.root ?? REPOSITORY_ROOT
  const checks = [
    checkBundleLayering(root),
    checkDisabledState(root),
    checkPackageContentPolicy(root),
    checkVaultSafeStorage(root),
    checkUpdateRollbackMetadata(root),
    checkReleaseDocumentation(root),
  ]
  const secrets = scanRepositorySecrets(root, options.files)
  checks.push(result(
    'secret-log-artifact-scan',
    secrets.length === 0 ? 'passed' : 'failed',
    secrets.length === 0 ? 'no tracked credentials, environment files, vault state or local artifacts found' : JSON.stringify(secrets.slice(0, 20)),
    { violations: secrets.length },
  ))
  const appPath = options.appPath ?? findLocalPackageApp(root)
  if (appPath !== undefined) {
    if (!existsSync(appPath)) {
      checks.push(result('unsigned-local-package', 'failed', `package path does not exist: ${appPath}`))
    } else {
      const scan = scanPackageDirectory(appPath)
      checks.push(result(
        'unsigned-local-package',
        scan.violations.length === 0 ? 'passed' : 'failed',
        scan.violations.length === 0 ? 'local package directory contains no dev-only files or secrets' : JSON.stringify(scan.violations.slice(0, 20)),
        { entries: scan.entries, violations: scan.violations.length },
      ))
    }
  } else {
    checks.push(result(
      'unsigned-local-package',
      'skipped',
      'no local packaged app found; run pnpm run package:desktop:mac:arm64:unsigned --dir or pass --app <path>',
    ))
  }
  const appleCredentials = ['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER']
  checks.push(result(
    'apple-signing-notarization',
    'pending-external',
    'requires Apple Developer ID certificate and notarization credentials; local unsigned/ad-hoc builds are for local testing only',
    { credentialEnvironmentPresent: appleCredentials.map(name => [name, Boolean(process.env[name])]) },
  ))
  checks.push(result(
    'windows-signing',
    'pending-external',
    'requires Windows code-signing certificate, SignTool and runner machine configuration; unsigned Windows builds are test-only',
  ))
  checks.push(result(
    'os-permissions-notification-recording',
    'pending-manual',
    'verify macOS Accessibility/Screen Recording, microphone/camera prompts, desktop notification delivery and unfocused behavior on the packaged app',
  ))
  checks.push(result(
    'sensevoice-local-model',
    'pending-manual',
    'open Interview recordings in the packaged app, confirm SenseVoiceSmall/Silero VAD download hashes and transcription, then delete the recording',
  ))
  const counts = {
    passed: checks.filter(check => check.status === 'passed').length,
    failed: checks.filter(check => check.status === 'failed').length,
    skipped: checks.filter(check => check.status === 'skipped').length,
    pendingExternal: checks.filter(check => check.status === 'pending-external').length,
    pendingManual: checks.filter(check => check.status === 'pending-manual').length,
  }
  return {
    checkedAt: new Date().toISOString(),
    ok: counts.failed === 0,
    note: 'Local checks prove repository configuration only; packaged OS permissions, signing, notarization and live providers remain external.',
    summary: counts,
    checks,
  }
}

function parseArgs(argv) {
  const options = {}
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === '--app') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error('--app requires a path')
      options.appPath = resolve(value)
      index += 1
    } else if (argv[index] === '--root') {
      const value = argv[index + 1]
      if (value === undefined) throw new Error('--root requires a path')
      options.root = resolve(value)
      index += 1
    }
  }
  return options
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = runReleaseChecks(parseArgs(process.argv.slice(2)))
    console.log(JSON.stringify(report, null, 2))
    if (!report.ok) process.exitCode = 1
  } catch (error) {
    console.error(`release-check: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
