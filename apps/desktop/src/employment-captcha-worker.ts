/** Private, disposable official 2Captcha SDK worker. Credentials arrive over IPC, never argv or environment. @module */
import { Solver } from '@2captcha/captcha-solver'
import { z } from 'zod'

const request = z.object({ key: z.string(), kind: z.enum(['recaptcha-v2', 'turnstile']), url: z.url(), siteKey: z.string() })
process.once('message', (message: unknown) => {
  void (async () => {
    try {
      const input = request.parse(message)
      const solver = new Solver(input.key, 2500)
      const response = input.kind === 'recaptcha-v2'
        ? await solver.recaptcha({ pageurl: input.url, googlekey: input.siteKey })
        : await solver.cloudflareTurnstile({ pageurl: input.url, sitekey: input.siteKey })
      process.send?.({ token: response.data }, () => { process.disconnect(); process.exit() })
    } catch (_error) {
      process.send?.({ error: 'CAPTCHA_PROVIDER_FAILED' }, () => { process.disconnect(); process.exit(1) })
    }
  })()
})
