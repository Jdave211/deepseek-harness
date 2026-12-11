import { clientBundle } from '../../client/tsdown.client.ts'
export default clientBundle(import.meta.dirname, ['lib/types/index.js', 'lib/types/native-client.js', 'lib/types/store.js'], { hostPhase: true })
