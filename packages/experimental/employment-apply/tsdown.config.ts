import { defineConfig } from 'tsdown'

/** Host-only bundles: the tools, the shared store row, and the native browser client. */
export default defineConfig(['index', 'store/index', 'native-client'].map(entry => ({
  entry: [`lib/types/${entry}.js`],
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { inlineDynamicImports: true },
})))
