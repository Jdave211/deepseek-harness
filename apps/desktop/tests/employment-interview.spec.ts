/** Local interview recording storage: exact bytes, bounded operations and interrupted-recording cleanup. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { expect, it, onTestFinished } from 'vitest'
import { DesktopEmploymentInterview } from '../src/employment-interview.ts'
import type { InterviewBegin, InterviewLibrary } from '@deepseek-ai/dsh-employment-interview/types'

function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'employment-interview-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  return root
}

function begun(value: InterviewBegin | InterviewLibrary | { readonly bytes: readonly number[] }): string {
  if (!('id' in value)) throw new Error('expected a new recording')
  return value.id
}

function library(value: InterviewBegin | InterviewLibrary | { readonly bytes: readonly number[] }) {
  type Entry = {
    id: string
    bytes: number
    sha256: string
    durationMs: number
    title: string
    transcript?: { text: string; createdAt: number; segments: readonly { text: string; startMs: number; endMs: number }[] }
  }
  if (!('recordings' in value)) throw new Error('expected the recording library')
  return value.recordings as readonly Entry[]
}

it('stores the exact captured bytes and returns them for playback until deletion', async () => {
  const root = fixture()
  const store = new DesktopEmploymentInterview(root)
  const id = begun(await store.user({ op: 'begin', title: 'Panel interview', format: 'webm', kind: 'audio' }))
  await store.user({ op: 'append', id, chunk: [1, 2, 3] })
  await store.user({ op: 'append', id, chunk: [4, 5] })
  const finished = library(await store.user({ op: 'finish', id, durationMs: 65_000 }))
  expect(finished).toHaveLength(1)
  expect(finished[0]).toMatchObject({ id, title: 'Panel interview', bytes: 5, durationMs: 65_000 })
  expect(finished[0]?.sha256).toBe(createHash('sha256').update(Buffer.from([1, 2, 3, 4, 5])).digest('hex'))
  expect(await store.user({ op: 'read', id })).toEqual({ bytes: [1, 2, 3, 4, 5], format: 'webm', kind: 'audio' })
  expect(library(await store.user({ op: 'delete', id }))).toHaveLength(0)
  await expect(store.user({ op: 'read', id })).rejects.toThrow('INTERVIEW_UNKNOWN_RECORDING')
})

it('refuses a second recording, unknown identities and deleting an active recording', async () => {
  const store = new DesktopEmploymentInterview(fixture())
  const id = begun(await store.user({ op: 'begin', title: '', format: 'm4a', kind: 'audio' }))
  await expect(store.user({ op: 'begin', title: 'Second', format: 'webm', kind: 'audio' })).rejects.toThrow('INTERVIEW_ALREADY_RECORDING')
  await expect(store.user({ op: 'append', id: randomUUID(), chunk: [1] })).rejects.toThrow('INTERVIEW_NOT_RECORDING')
  await expect(store.user({ op: 'append', id, chunk: [256] })).rejects.toThrow('INTERVIEW_INVALID_REQUEST')
  await expect(store.user({ op: 'delete', id })).rejects.toThrow('INTERVIEW_ALREADY_RECORDING')
  expect(library(await store.user({ op: 'discard', id }))).toHaveLength(0)
  await expect(store.user({ op: 'finish', id, durationMs: 1 })).rejects.toThrow('INTERVIEW_NOT_RECORDING')
})

it('stores a camera recording and reports its kind for playback', async () => {
  const store = new DesktopEmploymentInterview(fixture())
  const id = begun(await store.user({ op: 'begin', title: 'Video interview', format: 'webm', kind: 'video' }))
  await store.user({ op: 'append', id, chunk: [7, 8] })
  const finished = library(await store.user({ op: 'finish', id, durationMs: 1_000 }))
  expect(finished[0]).toMatchObject({ id, title: 'Video interview', kind: 'video' })
  expect(await store.user({ op: 'read', id })).toEqual({ bytes: [7, 8], format: 'webm', kind: 'video' })
})

it('stores a derived transcript beside the audio and removes it with the recording', async () => {
  const root = fixture()
  const store = new DesktopEmploymentInterview(root)
  const id = begun(await store.user({ op: 'begin', title: 'Panel', format: 'webm', kind: 'audio' }))
  await store.user({ op: 'append', id, chunk: [1] })
  await store.user({ op: 'finish', id, durationMs: 4_000 })
  const transcript = {
    text: 'Tell me about yourself.',
    createdAt: 1_700_000_000_000,
    segments: [{ text: 'Tell me about yourself.', startMs: 0, endMs: 2_500 }],
  }
  const listed = library(await store.user({ op: 'transcript', id, transcript }))
  expect(listed[0]?.transcript).toEqual(transcript)
  // A reopened store reads the derived file beside the recording.
  expect(library(await new DesktopEmploymentInterview(root).user({ op: 'list' }))[0]?.transcript).toEqual(transcript)
  await expect(store.user({
    op: 'transcript', id, transcript: { ...transcript, segments: [{ text: 'bad', startMs: 3, endMs: 1 }] },
  })).rejects.toThrow('INTERVIEW_INVALID_REQUEST')
  expect(library(await store.user({ op: 'delete', id }))).toHaveLength(0)
})

it('removes a recording left unfinished by a crash instead of listing it', () => {
  const root = fixture()
  const abandoned = join(root, randomUUID())
  mkdirSync(abandoned)
  expect(existsSync(abandoned)).toBe(true)
  const store = new DesktopEmploymentInterview(root)
  expect(readdirSync(root)).toHaveLength(0)
  expect(store).toBeDefined()
})
