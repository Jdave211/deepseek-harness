import { defineConfig } from 'tsdown'

/** Build the action service and the recovery wakeup subpath. */
export default defineConfig([
  { entry: { index: 'lib/types/index.js' } },
  { entry: { wakeup: 'lib/types/wakeup.js' } },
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
