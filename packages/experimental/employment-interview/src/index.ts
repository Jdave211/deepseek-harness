/** Employment interview capture. Recording bytes stay in Electron Main; this plugin adds no tools. @module */
import type { Context } from '@deepseek-ai/cordis'

export const name = 'employment-interview'

/**
 * Declare the host half of the interview package.
 *
 * Capture, storage and playback live in the browser half and the desktop bridge; no model-facing
 * tool reads a recording.
 * @param _ctx - Host context; unused by this capability.
 */
export function apply(_ctx: Context): void {}
