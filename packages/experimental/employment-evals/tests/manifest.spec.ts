/** Run manifests, telemetry disclosure and unknown-cost accounting. */
import { describe, expect, it } from 'vitest'
import {
  buildRunManifest, calculateUsageCost, inspectTelemetry, resolveTelemetryDisclosure,
  type EvalRunManifestInput,
} from '../src/manifest.ts'

const model = { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }

function manifestInput(overrides: Partial<EvalRunManifestInput> = {}): EvalRunManifestInput {
  return {
    sessionId: 'session-1', taskId: 'task-1', profileId: 'profile-1',
    releaseProfile: 'main', profileVersion: 'profile-v2', playbookVersion: 'playbook-v1',
    model, toolVersions: { apply_jobs: '1.0.0' },
    contextRevisions: [{ kind: 'fact', id: 'fact-1', version: 2, sha256: 'a'.repeat(64) }],
    actionIds: ['action-1'], artifactIds: ['artifact-1'],
    elapsedMs: 1_500, usage: { inputTokens: 1_000, outputTokens: 200 },
    price: { source: 'provider-list', version: '2026-12-16', inputUSDPerMillion: 2, outputUSDPerMillion: 8 },
    errors: [{ stage: 'dispatch', code: 'timeout', message: 'provider timeout', recovered: true }],
    telemetry: { exporters: [] },
    ...overrides,
  }
}

describe('telemetry disclosure', () => {
  it('stays local by default and discloses external exporters before enabling them', () => {
    expect(inspectTelemetry()).toEqual({
      mode: 'local', destinations: [], disclosure: 'Traces stay local; no external exporter is enabled.',
      externalEnabled: false, requiresAcknowledgement: false,
    })
    expect(inspectTelemetry({ exporters: ['https://otel.example.test'] })).toEqual({
      mode: 'external', destinations: ['https://otel.example.test'],
      disclosure: 'External trace export requested for: https://otel.example.test',
      externalEnabled: false, requiresAcknowledgement: true,
    })
    expect(() => resolveTelemetryDisclosure({ exporters: ['https://otel.example.test'] }))
      .toThrow('explicit disclosure acceptance')
    expect(() => inspectTelemetry({ exporters: ['  '] })).toThrow('telemetry exporter destination')
    expect(resolveTelemetryDisclosure({ exporters: ['https://otel.example.test'], externalDisclosureAccepted: true }))
      .toMatchObject({ mode: 'external', externalEnabled: true, requiresAcknowledgement: false })
  })
})

describe('cost accounting', () => {
  it('keeps missing prices unknown and validates configured rates', () => {
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, undefined)).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, null)).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: ' ', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: 1,
    })).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '', inputUSDPerMillion: 1, outputUSDPerMillion: 1,
    })).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: undefined, outputUSDPerMillion: 1,
    })).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: undefined,
    })).toEqual({ costUSD: null, unknownReason: 'price-not-configured' })
    expect(calculateUsageCost({ inputTokens: 1_000_000, outputTokens: 250_000, cachedInputTokens: 400_000 }, {
      source: 'list', version: '1', inputUSDPerMillion: 2, outputUSDPerMillion: 8,
    })).toEqual({ costUSD: 3.2 })
    expect(calculateUsageCost({ inputTokens: 10, outputTokens: 10 }, {
      source: 'free', version: '1', inputUSDPerMillion: 0, outputUSDPerMillion: 0,
    })).toEqual({ costUSD: 0 })

    expect(() => calculateUsageCost({ inputTokens: -1, outputTokens: 1 }, undefined)).toThrow('inputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1.5, outputTokens: 1 }, undefined)).toThrow('inputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: -1 }, undefined)).toThrow('outputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1.5 }, undefined)).toThrow('outputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1, cachedInputTokens: -1 }, undefined)).toThrow('cachedInputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1, cachedInputTokens: 1.5 }, undefined)).toThrow('cachedInputTokens')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: -1, outputUSDPerMillion: 1,
    })).toThrow('non-negative finite')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: Number.POSITIVE_INFINITY, outputUSDPerMillion: 1,
    })).toThrow('non-negative finite')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: -1,
    })).toThrow('non-negative finite')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1 }, {
      source: 'list', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: Number.NaN,
    })).toThrow('non-negative finite')
    expect(() => calculateUsageCost({ inputTokens: 1, outputTokens: 1, cachedInputTokens: 2 }, {
      source: 'list', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: 1,
    })).toThrow('cannot exceed inputTokens')
  })
})

describe('run manifests', () => {
  it('binds identities, versions, revisions, errors and explicit cost or telemetry state', () => {
    const known = buildRunManifest(manifestInput())
    expect(known).toMatchObject({
      sessionId: 'session-1', taskId: 'task-1', releaseProfile: 'main', profileVersion: 'profile-v2',
      costUSD: 0.0036, telemetry: { mode: 'local', externalEnabled: false },
      errors: [{ stage: 'dispatch', code: 'timeout', recovered: true }],
    })
    expect(known).not.toHaveProperty('costUnknownReason')
    expect(buildRunManifest(manifestInput({
      releaseProfile: 'interview', price: null, errors: undefined, telemetry: undefined, toolVersions: {},
      contextRevisions: [], actionIds: [], artifactIds: [],
    }))).toMatchObject({
      releaseProfile: 'interview', costUSD: null, costUnknownReason: 'price-not-configured', errors: [],
      telemetry: { mode: 'local' },
    })
    expect(buildRunManifest(manifestInput({
      telemetry: { exporters: ['https://otel.example.test'], externalDisclosureAccepted: true },
    })).telemetry).toMatchObject({ mode: 'external', externalEnabled: true })

    expect(() => buildRunManifest(manifestInput({ sessionId: ' ' }))).toThrow('sessionId')
    expect(() => buildRunManifest(manifestInput({ taskId: '' }))).toThrow('taskId')
    expect(() => buildRunManifest(manifestInput({ profileId: '' }))).toThrow('profileId')
    expect(() => buildRunManifest(manifestInput({ profileVersion: '' }))).toThrow('profileVersion')
    expect(() => buildRunManifest(manifestInput({ playbookVersion: '' }))).toThrow('playbookVersion')
    expect(() => buildRunManifest(manifestInput({ releaseProfile: 'other' as 'main' }))).toThrow('releaseProfile')
    expect(() => buildRunManifest(manifestInput({ model: { ...model, providerId: '' } }))).toThrow('model.providerId')
    expect(() => buildRunManifest(manifestInput({ model: { ...model, modelId: '' } }))).toThrow('model.modelId')
    expect(() => buildRunManifest(manifestInput({ model: { ...model, modelVersion: '' } }))).toThrow('model.modelVersion')
    expect(() => buildRunManifest(manifestInput({ toolVersions: { ' ': '1' } }))).toThrow('toolVersions name')
    expect(() => buildRunManifest(manifestInput({ toolVersions: { tool: ' ' } }))).toThrow('tool version')
    expect(() => buildRunManifest(manifestInput({ contextRevisions: [{ kind: '', id: 'f', version: 1 }] }))).toThrow('context revision kind')
    expect(() => buildRunManifest(manifestInput({ contextRevisions: [{ kind: 'fact', id: ' ', version: 1 }] }))).toThrow('context revision id')
    expect(() => buildRunManifest(manifestInput({ contextRevisions: [{ kind: 'fact', id: 'f', version: ' ' }] }))).toThrow('context revision version')
    expect(() => buildRunManifest(manifestInput({ contextRevisions: [{ kind: 'fact', id: 'f', version: 1, sha256: 'bad' }] }))).toThrow('sha256')
    expect(() => buildRunManifest(manifestInput({ actionIds: [' '] }))).toThrow('action id')
    expect(() => buildRunManifest(manifestInput({ artifactIds: [''] }))).toThrow('artifact id')
    expect(() => buildRunManifest(manifestInput({ elapsedMs: -1 }))).toThrow('elapsedMs')
    expect(() => buildRunManifest(manifestInput({ elapsedMs: Number.NaN }))).toThrow('elapsedMs')
    expect(() => buildRunManifest(manifestInput({ errors: [{ stage: '', code: 'x', message: 'y', recovered: false }] }))).toThrow('error stage')
    expect(() => buildRunManifest(manifestInput({ errors: [{ stage: 'x', code: '', message: 'y', recovered: false }] }))).toThrow('error code')
    expect(() => buildRunManifest(manifestInput({ errors: [{ stage: 'x', code: 'y', message: '', recovered: false }] }))).toThrow('error message')
    expect(() => buildRunManifest(manifestInput({ telemetry: { exporters: ['https://otel.example.test'] } }))).toThrow('explicit disclosure')
  })
})
