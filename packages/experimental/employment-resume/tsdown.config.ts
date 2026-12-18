import { defineConfig } from 'tsdown'

/** Resume tools and the independent document reader have separate plugin entries. */
export default defineConfig({
  entry: { index: 'lib/types/index.js', documents: 'lib/types/documents.js' },
  outDir: 'lib', format: ['esm'], platform: 'node', target: 'es2024',
  fixedExtension: false, dts: false, clean: false,
})
