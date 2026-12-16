/** Explicit access barriers pause actions while normal research pages remain usable. */
import { expect, it } from 'vitest'
import { browserInterruption } from '../src/browser-interruption.ts'

it.each([
  ['https://www.linkedin.com/checkpoint/challenge/123', 'LinkedIn', '', 'verification'],
  ['https://www.linkedin.com/feed/', 'Security verification', '', 'verification'],
  ['https://www.linkedin.com/feed/', 'LinkedIn', "Let's do a quick security check", 'verification'],
  ['https://www.linkedin.com/authwall', 'LinkedIn', '', 'authentication'],
  ['https://example.test/', 'Too many requests', '', 'rate-limit'],
  ['https://www.linkedin.com/feed/', 'LinkedIn', 'Your account has been restricted', 'restricted'],
])('identifies %s and provides same-tab recovery', (url, title, text, kind) => {
  expect(browserInterruption(url, title, text)).toMatchObject({ kind, next: expect.stringContaining('fresh snapshot') as string })
})

it('does not treat a normal job or a user profile about verification as an access barrier', () => {
  expect(browserInterruption('https://www.linkedin.com/jobs/view/123', 'Security verification engineer', 'Experience with identity verification')).toBeUndefined()
  expect(browserInterruption('https://www.linkedin.com/in/person/', 'Jordan Example', 'Research on rate limits and authentication')).toBeUndefined()
})
