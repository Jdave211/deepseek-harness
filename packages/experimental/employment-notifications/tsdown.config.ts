import type { UserConfig } from 'tsdown'
import { clientBundle } from '../../client/tsdown.client.ts'

const emit: UserConfig = {
  entry: { emit: 'lib/types/emit.js' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { inlineDynamicImports: true },
}

export default clientBundle(import.meta.dirname, ['lib/types/index.js'], { hostPhase: true, companions: [emit] })
