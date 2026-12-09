/** Protected Apply mode excludes arbitrary code, filesystem reads and unguarded browser evaluation. @module */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-tools'

export const name = 'employment-apply-protected'
export const inject = ['tools']
const SAFE = new Set(['apply_browser', 'resume_inspect', 'resume_tailor', 'resume_verify', 'resume_preview', 'web_fetch', 'web_search', 'ask_user_question', 'todo_write'])

/**
 * Guard every dispatch in this preset, including future dynamically loaded tools.
 * @param ctx - Calling agent's preset scope.
 */
export function apply(ctx: Context): void {
  ctx.tools.guard((exec) => {
    if (SAFE.has(exec.name)) return undefined
    const match = /^mcp__(?:agentmail|gmail|google[-_]calendar|notion)__(.+)$/u.exec(exec.name)
    if (match?.[1] !== undefined) {
      const tokens = match[1].replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase().split(/[^a-z0-9]+/u)
      const mutations = new Set(['create', 'send', 'delete', 'update', 'remove', 'invite', 'set', 'put', 'post', 'patch', 'upsert', 'execute', 'register'])
      if (!tokens.some(token => mutations.has(token)) && tokens.some(token => ['load', 'list', 'get', 'search', 'retrieve', 'fetch', 'read'].includes(token))) {
        return undefined
      }
    }
    return { reason: 'Protected Apply mode permits only the browser broker, resume tools, research, and read-only connected-service tools.',
      info: { name: 'ApplyCapabilityDenied', code: 'APPLY_CAPABILITY_DENIED' } }
  })
}
