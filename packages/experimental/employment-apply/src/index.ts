/** Apply tools use the visible native browser and Main-owned credential references. @module */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { z } from 'zod'
import { ApplyNativeClient } from './native-client.ts'

export const name = 'employment-apply'
export const inject = ['tools']

/** Tool actions; authority and raw password writes are deliberately absent. */
const operation = z.object({
  op: z.enum(['state', 'open', 'tabs', 'snapshot', 'generate-password', 'fill-password', 'fill', 'click', 'upload', 'captcha']),
  url: z.string().optional(), origin: z.string().optional(), label: z.string().optional(), lease: z.string().optional(),
  selector: z.string().optional(), secretRef: z.string().optional(), value: z.string().optional(),
  purpose: z.enum(['create_account', 'apply']).optional(), operationId: z.string().optional(),
  artifactPath: z.string().optional(), sha256: z.string().optional(),
  kind: z.enum(['recaptcha-v2', 'turnstile']).optional(), siteKey: z.string().optional(), keyRef: z.string().optional(),
}).strict()

/**
 * Register the browser and hidden-password operations without granting them authority.
 * @param ctx - Host tool registry.
 */
export function apply(ctx: Context): void {
  const native = new ApplyNativeClient(ctx)
  ctx.tools.register(defineTool({
    name: 'apply_browser', environment: 'independent', timeoutMs: 150_000,
    description: 'Operate the visible Employment browser within a user-saved exact-origin grant. Read state and tabs, open a granted URL, inspect a page, fill public fields, generate a hidden account password, fill a password by secretRef, upload a verified resume, click a control, or solve a supported CAPTCHA. Passwords and solver keys never appear in results. Save grants and existing passwords in Plugins → Apply capabilities; this tool cannot grant itself authority. A dispatched click or solved token is not portal acceptance. Reconcile unknown submissions before retrying.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['state', 'open', 'tabs', 'snapshot', 'generate-password', 'fill-password', 'fill', 'click', 'upload', 'captcha'] },
          url: { type: 'string', description: 'open: granted page URL.' }, origin: { type: 'string', description: 'generate-password: granted account origin.' },
          label: { type: 'string', description: 'generate-password: account label.' }, lease: { type: 'string', description: 'Target from tabs.' },
          selector: { type: 'string', description: 'Current snapshot control selector.' }, secretRef: { type: 'string', description: 'fill-password: saved password reference.' },
          value: { type: 'string', description: 'fill: public non-password field value.' }, purpose: { type: 'string', enum: ['create_account', 'apply'], description: 'Granted purpose for form edits, password filling, uploads and clicks.' },
          operationId: { type: 'string', description: 'click/captcha: stable action ID. Reuse it after uncertainty; duplicates block rather than repeat.' },
          artifactPath: { type: 'string', description: 'upload: verified resume output from resume_tailor.' }, sha256: { type: 'string', description: 'upload: exact verified PDF hash.' },
          kind: { type: 'string', enum: ['recaptcha-v2', 'turnstile'] }, siteKey: { type: 'string', description: 'captcha: public challenge site key.' },
          keyRef: { type: 'string', description: 'captcha: saved 2Captcha key reference, entered with origin https://api.2captcha.com.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { operation: request } = z.object({ operation }).parse(args)
      return { result: await native.request(request, exec.signal) }
    },
  }))
}
