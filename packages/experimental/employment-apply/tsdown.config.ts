import { defineConfig } from 'tsdown'

/**
 * Host-only bundles: the tools, the shared store row, and the native browser
 * client. Each entry is its own build with an explicit output name, so the
 * store keeps its subpath and never overwrites the package root.
 */
export default defineConfig([
  { entry: { index: 'lib/types/index.js' } },
  { entry: { 'store/index': 'lib/types/store/index.js' } },
  { entry: { 'native-client': 'lib/types/native-client.js' } },
  { entry: { journal: 'lib/types/journal.js' } },
].map(build => ({
  ...build,
  outDir: 'lib',
  format: ['esm'] as const,
  platform: 'node' as const,
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { inlineDynamicImports: true },
})))
