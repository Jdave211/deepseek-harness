/** Pack private workspace deployment packages required by the Desktop runtime closure. */

import { existsSync, globSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pnpmInvocation } from '../../../scripts/pnpm-invocation.ts'
import { parsePackConcurrency } from '../../../scripts/release/pack.ts'
import { runConcurrent } from '../../../scripts/release/process.ts'
import { tarballName } from '../../../scripts/release/families.ts'

interface PrivateWorkspacePackage {
  readonly directory: string
  readonly name: string
  readonly version: string
  readonly manifest: Readonly<Record<string, unknown>>
}

const ROOTS = ['@deepseek-ai/dsh', '@deepseek-ai/dsh-desktop-host'] as const
const EXCLUDED = new Set(['@deepseek-ai/dsh-desktop-host'])
const DEPENDENCY_SECTIONS = ['dependencies', 'peerDependencies', 'optionalDependencies'] as const

function dependencyNames(manifest: Readonly<Record<string, unknown>>): string[] {
  const names: string[] = []
  for (const section of DEPENDENCY_SECTIONS) {
    const dependencies = manifest[section]
    if (dependencies === null || typeof dependencies !== 'object' || Array.isArray(dependencies)) continue
    names.push(...Object.keys(dependencies))
  }
  return names
}

/**
 * Select private workspace packages reachable from the Desktop runtime roots.
 * @param root - repository root.
 * @param roots - workspace package names whose runtime closure is shipped.
 * @returns private packages in deterministic directory order, excluding the separately packed Desktop Host.
 */
export function selectPrivateDesktopPackages(
  root: string,
  roots: readonly string[] = ROOTS,
): PrivateWorkspacePackage[] {
  const byName = new Map<string, PrivateWorkspacePackage>()
  for (const relative of globSync(['packages/*/*/package.json', 'apps/*/package.json'], { cwd: root }).sort()) {
    const manifest = JSON.parse(readFileSync(join(root, relative), 'utf8')) as Record<string, unknown>
    const name = manifest.name
    const version = manifest.version
    if (typeof name !== 'string' || name === '' || typeof version !== 'string' || version === '') {
      throw new Error(`desktop private pack: ${relative} lacks a package name or version`)
    }
    byName.set(name, { directory: dirname(relative), name, version, manifest })
  }
  const dsh = byName.get('@deepseek-ai/dsh')
  if (dsh === undefined) throw new Error('desktop private pack: workspace has no @deepseek-ai/dsh package')
  const visited = new Set<string>()
  const queue = [...roots]
  while (queue.length > 0) {
    const name = queue.shift() as string
    if (visited.has(name)) continue
    visited.add(name)
    const pkg = byName.get(name)
    if (pkg === undefined) continue
    for (const dependency of dependencyNames(pkg.manifest)) {
      if (!visited.has(dependency) && byName.has(dependency)) queue.push(dependency)
    }
  }
  const selected = [...visited]
    .map(name => byName.get(name))
    .filter((pkg): pkg is PrivateWorkspacePackage => pkg !== undefined && pkg.manifest.private === true && !EXCLUDED.has(pkg.name))
    .sort((left, right) => left.directory.localeCompare(right.directory))
  for (const pkg of selected) {
    if (pkg.version !== dsh.version) {
      throw new Error(`desktop private pack: private package ${pkg.name} version ${pkg.version} differs from dsh ${dsh.version}`)
    }
  }
  return selected
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, concurrency: { type: 'string' } },
    allowPositionals: false,
  })
  if (values.out === undefined) throw new Error('desktop private pack: --out must name the package staging directory')
  const concurrency = parsePackConcurrency(values.concurrency)
  const root = process.cwd()
  const destination = resolve(root, values.out)
  const selected = selectPrivateDesktopPackages(root)
  if (selected.length === 0) {
    console.log('desktop private pack: no private workspace dependencies to pack')
    return
  }
  const invocation = pnpmInvocation([
    'pack', '--recursive', `--workspace-concurrency=${String(concurrency)}`,
    ...selected.map(pkg => `--filter=./${pkg.directory}`),
    '--pack-destination', destination,
  ])
  await runConcurrent(invocation.command, invocation.args)
  for (const pkg of selected) {
    const expected = join(destination, tarballName({
      directory: pkg.directory, name: pkg.name, version: pkg.version, manifest: pkg.manifest,
    }))
    if (!existsSync(expected)) throw new Error(`desktop private pack: missing tarball for ${pkg.name}: ${expected}`)
  }
  console.log(`desktop private pack: ${String(selected.length)} private tarball(s) in ${values.out}`)
}

if (import.meta.main) await main()
