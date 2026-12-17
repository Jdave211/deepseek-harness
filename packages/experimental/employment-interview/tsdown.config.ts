import type { UserConfig } from 'tsdown'
import { clientBundle } from '../../client/tsdown.client.ts'

const store: UserConfig = {
  entry: { 'store/index': 'lib/types/store/index.js' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { inlineDynamicImports: true },
}

const realtimePlugin: UserConfig = {
  entry: { 'realtime-plugin': 'lib/types/realtime-plugin.js' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: false,
  dts: false,
  clean: false,
  outputOptions: { inlineDynamicImports: true },
}

export default clientBundle(import.meta.dirname, ['lib/types/index.js'], { hostPhase: true, companions: [store, realtimePlugin] })
