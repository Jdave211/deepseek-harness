import { describe, expect, it } from 'vitest'
import type { SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import { selectedPartition, matchesPartition, mergePartitionOrder, partitionFor } from '../src/client/partitions.ts'

const partitions = [{ preset: 'apply', label: 'Apply' }, { preset: 'outbound', label: 'Outbound' }]
const row = (preset: string | undefined): SessionSummary => ({
  id: 'session' as SessionSummary['id'], displayTitle: 'Session', updatedAt: 1, blank: false,
  running: false, retainedBy: {}, projectionValues: preset === undefined ? {} : { agentPreset: preset },
})

describe('preset partition selection', () => {
  it('resolves saved choices and keeps an ordinary deployment unfiltered', () => {
    expect(selectedPartition([], undefined)).toBeUndefined()
    expect(selectedPartition(partitions, undefined)).toBe('apply')
    expect(selectedPartition(partitions, 'removed')).toBe('apply')
    expect(selectedPartition(partitions, 'outbound')).toBe('outbound')
    expect(matchesPartition(row('outbound'), undefined, [])).toBe(true)
  })
  it('keeps legacy and unlisted Sessions accessible in the first partition', () => {
    expect(matchesPartition(row(undefined), 'apply', partitions)).toBe(true)
    expect(matchesPartition(row('standard'), 'apply', partitions)).toBe(true)
    expect(matchesPartition(row('outbound'), 'apply', partitions)).toBe(false)
    expect(matchesPartition(row('outbound'), 'outbound', partitions)).toBe(true)
  })
  it('maps one preset identity to the partition that owns it', () => {
    expect(partitionFor([], 'outbound')).toBeUndefined()
    expect(partitionFor(partitions, 'outbound')).toEqual(partitions[1])
    expect(partitionFor(partitions, undefined)).toEqual(partitions[0])
    expect(partitionFor(partitions, 'removed')).toEqual(partitions[0])
  })
  it('reorders one partition without moving hidden Sessions', () => {
    expect(mergePartitionOrder(['a', 'hidden', 'b'], ['b', 'a'])).toEqual(['b', 'hidden', 'a'])
    expect(mergePartitionOrder(['a', 'hidden'], ['a', 'new'])).toEqual(['a', 'hidden', 'new'])
  })
})
