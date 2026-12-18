/**
 * Eval run manifests, explicit telemetry disclosure and cost accounting.
 * Unknown prices keep cost null rather than treating unmeasured spend as zero.
 * @module @deepseek-ai/dsh-employment-evals/manifest
 */

/** Independent release profile whose behavior is compared against the stock harness. */
export type EvalProfileId = 'main' | 'interview'

/** Model identity used to interpret semantic results and compare runs. */
export interface EvalModelIdentity {
  readonly providerId: string
  readonly modelId: string
  readonly modelVersion: string
}

/** Token usage recorded for one run. */
export interface EvalUsage {
  readonly inputTokens: number
  readonly outputTokens: number
  readonly cachedInputTokens?: number | undefined
}

/** Configured price basis; missing fields make cost unknown instead of zero. */
export interface EvalPriceInfo {
  readonly source?: string | undefined
  readonly version?: string | undefined
  readonly inputUSDPerMillion?: number | undefined
  readonly outputUSDPerMillion?: number | undefined
}

/** Cost outcome; unknown prices produce a null cost and explicit reason. */
export interface EvalCostResult {
  readonly costUSD: number | null
  readonly unknownReason?: string | undefined
}

/** Observed error from a run stage, retained in the manifest. */
export interface EvalObservedError {
  readonly stage: string
  readonly code: string
  readonly message: string
  readonly recovered: boolean
}

/** Context/source revision bound into one run. */
export interface EvalSourceRevision {
  readonly kind: string
  readonly id: string
  readonly version: string | number
  readonly sha256?: string | undefined
}

/** Telemetry configuration supplied by a deployment. */
export interface EvalTelemetryConfig {
  readonly exporters?: readonly string[] | undefined
  readonly externalDisclosureAccepted?: boolean | undefined
}

/** Resolved telemetry disclosure inspected before any external exporter enables. */
export interface EvalTelemetryDisclosure {
  readonly mode: 'local' | 'external'
  readonly destinations: readonly string[]
  readonly disclosure: string
  readonly externalEnabled: boolean
  readonly requiresAcknowledgement: boolean
}

/** Input to build one immutable run manifest. */
export interface EvalRunManifestInput {
  readonly sessionId: string
  readonly taskId: string
  readonly profileId: string
  readonly releaseProfile: EvalProfileId
  readonly profileVersion: string
  readonly playbookVersion: string
  readonly model: EvalModelIdentity
  readonly toolVersions: Readonly<Record<string, string>>
  readonly contextRevisions: readonly EvalSourceRevision[]
  readonly actionIds: readonly string[]
  readonly artifactIds: readonly string[]
  readonly elapsedMs: number
  readonly usage: EvalUsage
  readonly price?: EvalPriceInfo | null | undefined
  readonly errors?: readonly EvalObservedError[] | undefined
  readonly telemetry?: EvalTelemetryConfig | undefined
}

/** Complete evaluated run manifest. */
export interface EvalRunManifest {
  readonly sessionId: string
  readonly taskId: string
  readonly profileId: string
  readonly releaseProfile: EvalProfileId
  readonly profileVersion: string
  readonly playbookVersion: string
  readonly model: EvalModelIdentity
  readonly toolVersions: Readonly<Record<string, string>>
  readonly contextRevisions: readonly EvalSourceRevision[]
  readonly actionIds: readonly string[]
  readonly artifactIds: readonly string[]
  readonly elapsedMs: number
  readonly usage: EvalUsage
  readonly price: EvalPriceInfo | null
  readonly costUSD: number | null
  readonly costUnknownReason?: string | undefined
  readonly errors: readonly EvalObservedError[]
  readonly telemetry: EvalTelemetryDisclosure
}

/** Require a trimmed non-empty identifier. */
function requiredText(value: string, name: string): string {
  if (value.trim() === '') throw new Error(`${name} is required`)
  return value
}

/** Validate an array of non-empty identifiers. */
function validateIds(values: readonly string[], name: string): void {
  for (const value of values) requiredText(value, name)
}

/**
 * Inspect resolved telemetry configuration. Local mode is the default. An
 * external destination is disclosed with its destinations and remains
 * unenabled until the caller explicitly accepts that disclosure.
 * @param config - deployment telemetry settings.
 * @returns resolved disclosure and acknowledgement state.
 */
export function inspectTelemetry(config: EvalTelemetryConfig = {}): EvalTelemetryDisclosure {
  const destinations = [...(config.exporters ?? [])]
  for (const destination of destinations) requiredText(destination, 'telemetry exporter destination')
  if (destinations.length === 0) {
    return {
      mode: 'local', destinations: [], disclosure: 'Traces stay local; no external exporter is enabled.',
      externalEnabled: false, requiresAcknowledgement: false,
    }
  }
  const externalEnabled = config.externalDisclosureAccepted === true
  return {
    mode: 'external',
    destinations,
    disclosure: `External trace export requested for: ${destinations.join(', ')}`,
    externalEnabled,
    requiresAcknowledgement: !externalEnabled,
  }
}

/**
 * Resolve telemetry for manifest creation, refusing external export until its
 * disclosure is explicitly accepted.
 * @param config - deployment telemetry settings.
 * @returns local or accepted external disclosure.
 */
export function resolveTelemetryDisclosure(config: EvalTelemetryConfig = {}): EvalTelemetryDisclosure {
  const inspection = inspectTelemetry(config)
  if (inspection.mode === 'external' && !inspection.externalEnabled) {
    throw new Error(`external telemetry export requires explicit disclosure acceptance: ${inspection.disclosure}`)
  }
  return inspection
}

/**
 * Calculate run cost from token usage and configured prices. Missing price
 * source, version or either rate keeps cost unknown with an explicit reason.
 * @param usage - token usage.
 * @param price - configured price basis.
 * @returns known cost or null with reason.
 */
export function calculateUsageCost(usage: EvalUsage, price: EvalPriceInfo | null | undefined): EvalCostResult {
  if (!Number.isInteger(usage.inputTokens) || usage.inputTokens < 0) throw new Error('inputTokens must be a non-negative integer')
  if (!Number.isInteger(usage.outputTokens) || usage.outputTokens < 0) throw new Error('outputTokens must be a non-negative integer')
  if (usage.cachedInputTokens !== undefined && (!Number.isInteger(usage.cachedInputTokens) || usage.cachedInputTokens < 0)) {
    throw new Error('cachedInputTokens must be a non-negative integer')
  }
  if (price === null || price === undefined
    || typeof price.source !== 'string' || price.source.trim() === ''
    || typeof price.version !== 'string' || price.version.trim() === ''
    || price.inputUSDPerMillion === undefined || price.outputUSDPerMillion === undefined) {
    return { costUSD: null, unknownReason: 'price-not-configured' }
  }
  if (!Number.isFinite(price.inputUSDPerMillion) || price.inputUSDPerMillion < 0
    || !Number.isFinite(price.outputUSDPerMillion) || price.outputUSDPerMillion < 0) {
    throw new Error('price rates must be non-negative finite numbers')
  }
  const inputTokens = usage.inputTokens - (usage.cachedInputTokens ?? 0)
  if (inputTokens < 0) throw new Error('cachedInputTokens cannot exceed inputTokens')
  const costUSD = (inputTokens * price.inputUSDPerMillion + usage.outputTokens * price.outputUSDPerMillion) / 1_000_000
  return { costUSD }
}

/**
 * Build and validate one immutable evaluation run manifest.
 * @param input - run identities, versions, revisions, usage, price and telemetry.
 * @returns complete manifest with explicit cost and telemetry disclosure.
 */
export function buildRunManifest(input: EvalRunManifestInput): EvalRunManifest {
  requiredText(input.sessionId, 'sessionId')
  requiredText(input.taskId, 'taskId')
  requiredText(input.profileId, 'profileId')
  requiredText(input.profileVersion, 'profileVersion')
  requiredText(input.playbookVersion, 'playbookVersion')
  const profiles: readonly string[] = ['main', 'interview']
  if (!profiles.includes(input.releaseProfile)) throw new Error('releaseProfile must be main or interview')
  requiredText(input.model.providerId, 'model.providerId')
  requiredText(input.model.modelId, 'model.modelId')
  requiredText(input.model.modelVersion, 'model.modelVersion')
  for (const [name, version] of Object.entries(input.toolVersions)) {
    requiredText(name, 'toolVersions name')
    requiredText(version, `tool version for ${name}`)
  }
  for (const revision of input.contextRevisions) {
    requiredText(revision.kind, 'context revision kind')
    requiredText(revision.id, 'context revision id')
    if (typeof revision.version === 'string') requiredText(revision.version, 'context revision version')
    if (revision.sha256 !== undefined && !/^[a-f0-9]{64}$/u.test(revision.sha256)) {
      throw new Error('context revision sha256 must be 64 lowercase hex characters')
    }
  }
  validateIds(input.actionIds, 'action id')
  validateIds(input.artifactIds, 'artifact id')
  if (!Number.isFinite(input.elapsedMs) || input.elapsedMs < 0) throw new Error('elapsedMs must be a non-negative finite number')
  for (const error of input.errors ?? []) {
    requiredText(error.stage, 'error stage')
    requiredText(error.code, 'error code')
    requiredText(error.message, 'error message')
  }
  const cost = calculateUsageCost(input.usage, input.price)
  const telemetry = resolveTelemetryDisclosure(input.telemetry)
  return {
    sessionId: input.sessionId,
    taskId: input.taskId,
    profileId: input.profileId,
    releaseProfile: input.releaseProfile,
    profileVersion: input.profileVersion,
    playbookVersion: input.playbookVersion,
    model: input.model,
    toolVersions: input.toolVersions,
    contextRevisions: input.contextRevisions,
    actionIds: input.actionIds,
    artifactIds: input.artifactIds,
    elapsedMs: input.elapsedMs,
    usage: input.usage,
    price: input.price ?? null,
    costUSD: cost.costUSD,
    ...cost.unknownReason === undefined ? {} : { costUnknownReason: cost.unknownReason },
    errors: input.errors ?? [],
    telemetry,
  }
}
