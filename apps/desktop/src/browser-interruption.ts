/** Recognize explicit access interruptions without bypassing verification or guessing completion. */

/** Browser state that requires account recovery or user verification before normal automation resumes. */
export interface BrowserInterruption {
  readonly kind: 'authentication' | 'verification' | 'rate-limit' | 'restricted'
  readonly message: string
  readonly next: string
}

/**
 * Classify visible access barriers; normal profile/job content is not treated as an interruption.
 * @param url - current visible browser URL.
 * @param title - visible page title.
 * @param snapshot - current accessibility text; omit before a snapshot exists.
 * @returns recovery guidance when an explicit barrier is present.
 */
export function browserInterruption(url: string, title: string, snapshot = ''): BrowserInterruption | undefined {
  const parsed = URL.canParse(url) ? new URL(url) : undefined
  const path = parsed?.pathname.toLowerCase() ?? ''
  const verification = /let(?:’|')s do a quick security check|verify (?:that )?you are (?:a )?human/u
  const additionalVerification = /verify (?:that )?you(?:’|')re (?:a )?human|complete the security check|unusual activity detected/u
  const text = `${title}\n${snapshot}`.toLowerCase()
  const next = 'Keep this tab and its signed-in profile. Complete the visible recovery step, then take a fresh snapshot. Reconcile any pending send or application before retrying it.'
  if (/temporarily restricted|account (?:has been |is )restricted|account suspended/u.test(text)
    || /access to your account has been restricted/u.test(text)) {
    return { kind: 'restricted', message: 'The site reports an account restriction. Automated actions are paused.', next }
  }
  if (/too many requests|rate limit exceeded/u.test(text)
    || /you(?:’|')ve reached (?:the |your )?(?:weekly |daily )?invitation limit/u.test(text)) {
    return { kind: 'rate-limit', message: 'The site reports a rate limit. Wait for its stated recovery time; do not retry the action repeatedly.', next }
  }
  if (/\/checkpoint\/(?:challenge|challenges)|\/challenge\/|\/cdn-cgi\/challenge/u.test(path)
    || /^(?:security verification|security check|verify your identity)(?:\s*[|–—-]|\s*$)/u.test(title.toLowerCase())
    || verification.test(text) || additionalVerification.test(text)) {
    return { kind: 'verification', message: 'The site requires verification in the visible browser. Automated actions are paused.', next }
  }
  if (/(?:^|\/)(?:login|signin|sign-in|authwall)(?:\/|$)|\/checkpoint\/lg\/login/u.test(path)) {
    return { kind: 'authentication', message: 'The site requires sign-in. Use the existing browser profile and take a new snapshot after signing in.', next }
  }
  return undefined
}
