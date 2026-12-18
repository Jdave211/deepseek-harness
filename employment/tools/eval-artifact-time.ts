/** Deterministic artifact timestamps for keyless fixture runs; live runs may use SOURCE_DATE_EPOCH. */

/** Fixed fixture timestamp so committed keyless artifacts stay byte-stable across runs. */
const FIXTURE_GENERATED_AT = '2026-12-17T00:00:00.000Z'

/**
 * Resolve the timestamp recorded in an evaluation or benchmark artifact.
 * @param live - whether the run uses live providers.
 * @param env - process environment for SOURCE_DATE_EPOCH overrides.
 * @returns ISO-8601 timestamp.
 */
export function artifactGeneratedAt(live: boolean, env: NodeJS.ProcessEnv = process.env): string {
  const epoch = env.SOURCE_DATE_EPOCH?.trim()
  if (epoch !== undefined && epoch !== '') {
    const seconds = Number(epoch)
    if (!Number.isFinite(seconds) || seconds < 0) {
      throw new Error('SOURCE_DATE_EPOCH must be a non-negative number of seconds')
    }
    return new Date(seconds * 1000).toISOString()
  }
  return live ? new Date().toISOString() : FIXTURE_GENERATED_AT
}
