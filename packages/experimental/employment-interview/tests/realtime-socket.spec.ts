/** Shared realtime socket helpers over platform and injected WebSocket doubles. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { attachSocket, defaultWebSocketFactory, eventData, type RealtimeSocketEvent } from '../src/realtime-socket.ts'

afterEach(() => { vi.unstubAllGlobals() })

describe('realtime socket helpers', () => {
  it('constructs platform sockets with optional protocol forms and wraps events', () => {
    const instances: FakePlatform[] = []
    class FakePlatform {
      readonly sent: string[] = []
      closed: unknown[] = []
      readyState = 1
      onopen: ((event: Event) => void) | null = null
      private readonly listeners = new Map<string, Set<(event: Event) => void>>()
      constructor(
        readonly url: string,
        readonly protocols?: string | string[],
      ) { instances.push(this) }

      send(data: string): void { this.sent.push(data) }
      close(code?: number, reason?: string): void { this.closed.push({ code, reason }) }
      addEventListener(type: string, listener: (event: Event) => void): void {
        let set = this.listeners.get(type)
        if (set === undefined) { set = new Set(); this.listeners.set(type, set) }
        set.add(listener)
      }
      removeEventListener(type: string, listener: (event: Event) => void): void {
        this.listeners.get(type)?.delete(listener)
      }
      fire(type: string, event: Event): void {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
      }
    }
    vi.stubGlobal('WebSocket', FakePlatform)
    const bare = defaultWebSocketFactory('wss://example.test/one')
    const stringProtocol = defaultWebSocketFactory('wss://example.test/two', 'proto')
    const arrayProtocol = defaultWebSocketFactory('wss://example.test/three', ['a', 'b'])
    expect(instances[0]).toMatchObject({ url: 'wss://example.test/one', protocols: undefined })
    expect(instances[1]?.protocols).toBe('proto')
    expect(instances[2]?.protocols).toEqual(['a', 'b'])
    expect(bare.readyState).toBe(1)
    bare.send('hello')
    expect(instances[0]?.sent).toEqual(['hello'])
    bare.close(1000, 'done')
    expect(instances[0]?.closed).toEqual([{ code: 1000, reason: 'done' }])
    bare.removeEventListener?.('missing', () => undefined)

    const received: RealtimeSocketEvent[] = []
    const remove = attachSocket(bare, 'message', (event) => { received.push(event) })
    const platform = instances[0]!
    const message = Object.assign(new Event('message'), { data: 'payload', code: 7, reason: 'why' })
    platform.fire('message', message)
    expect(received[0]).toEqual({ data: 'payload', code: 7, reason: 'why' })
    remove()
    platform.fire('message', message)
    expect(received).toHaveLength(1)
    // Wrapper event handling with absent optional properties.
    let empty: RealtimeSocketEvent | undefined
    const removeEmpty = attachSocket(stringProtocol, 'message', (event) => { empty = event })
    instances[1]?.fire('message', new Event('message'))
    expect(empty).toEqual({})
    removeEmpty()
    void arrayProtocol
  })

  it('reports a clear error when no WebSocket implementation exists', () => {
    vi.stubGlobal('WebSocket', undefined)
    expect(() => defaultWebSocketFactory('wss://example.test')).toThrow('WebSocket implementation')
  })

  it('decodes string, binary and absent event payloads', () => {
    expect(eventData({ data: 'text' })).toBe('text')
    expect(eventData({ data: new TextEncoder().encode('bytes').buffer })).toBe('bytes')
    const bytes = new TextEncoder().encode('view')
    expect(eventData({ data: bytes })).toBe('view')
    expect(eventData({})).toBeUndefined()
    expect(eventData({ data: 42 })).toBeUndefined()
  })

  it('falls back to on<event> properties when addEventListener is absent', () => {
    const target = {
      send: () => undefined,
      close: () => undefined,
      onmessage: (_event: RealtimeSocketEvent): void => undefined,
    }
    const seen: RealtimeSocketEvent[] = []
    const remove = attachSocket(target, 'message', (event) => { seen.push(event) })
    target.onmessage({ data: 'manual' })
    expect(seen).toEqual([{ data: 'manual' }])
    remove()
    expect(target.onmessage).toBeUndefined()
  })
})
