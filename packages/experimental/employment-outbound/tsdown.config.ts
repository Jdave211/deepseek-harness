import { defineConfig } from 'tsdown'

/** Build the tool plugin and the composition's durable-store entry. */
export default defineConfig([
  { entry: { index: 'lib/types/index.js' } },
  { entry: { 'store/index': 'lib/types/store/index.js' } },
  { entry: { recovery: 'lib/types/recovery.js' } },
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
