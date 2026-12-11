/** Launch the original DSH desktop with an isolated Employment deployment. */
import { spawn } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareEmploymentHome } from './deployment.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const state = join(root, 'apps/desktop/.desktop-dev')
const home = process.env.DSH_HOME ?? join(state, 'employment-home')
prepareEmploymentHome(home)
const manager = process.env.npm_execpath
if (manager === undefined) throw new Error('Launch through pnpm run dev:employment or start:employment.')
const script = process.argv.includes('--skip-build') ? 'start:desktop' : 'dev:desktop'
const child = spawn(process.execPath, [manager, 'run', script], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    DSH_HOME: home,
    DSH_PRODUCT_NAME: process.env.DSH_PRODUCT_NAME ?? 'the harness for your next role',
    DSH_DESKTOP_ACCOUNT_ONBOARDING: '0',
    DSH_DESKTOP_USER_DATA_DIR: process.env.DSH_DESKTOP_USER_DATA_DIR ?? join(state, 'employment-browser'),
    DSH_DESKTOP_OPEN_DEVTOOLS: process.env.DSH_DESKTOP_OPEN_DEVTOOLS ?? '0',
  },
})
child.on('error', error => { console.error(error); process.exitCode = 1 })
child.on('exit', code => { process.exitCode = code ?? 1 })
