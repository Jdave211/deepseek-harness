/** Small address and body-hash helpers shared by mail adapters. @module */

import { createHash } from 'node:crypto'

/**
 * Extract the bare lower-case email address from a header value.
 * @param value - raw address or display-name header value.
 * @returns the trimmed lower-case bare address.
 */
export function bareAddress(value: string): string {
  const angled = /<([^<>]+)>/u.exec(value)
  const candidate = (angled?.[1] ?? value).trim().toLowerCase()
  return candidate
}

/**
 * Compute the SHA-256 hex digest of a UTF-8 body string.
 * @param body - message body text.
 * @returns 64 lowercase hexadecimal characters.
 */
export function bodySha256(body: string): string {
  return createHash('sha256').update(body).digest('hex')
}
