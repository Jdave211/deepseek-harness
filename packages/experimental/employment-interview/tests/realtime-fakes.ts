/** Reusable WebSocket double for realtime provider protocol tests. */
import type { RealtimeSocketEvent, RealtimeWebSocket } from '../src/realtime-socket.ts'

/** In-memory WebSocket recording sends and closures. */
export class FakeSocket implements RealtimeWebSocket {
  readonly sent: string[] = []
  readonly listeners = new Map<string, Set<(event: RealtimeSocketEvent) => void>>()
  closed = 0
  readonly readyState = 1

  addEventListener(type: string, listener: (event: RealtimeSocketEvent) => void): void {
    let set = this.listeners.get(type)
    if (set === undefined) {
      set = new Set()
      this.listeners.set(type, set)
    }
    set.add(listener)
  }

  removeEventListener(type: string, listener: (event: RealtimeSocketEvent) => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  send(data: string): void {
    this.sent.push(data)
  }

  close(): void {
    this.closed += 1
  }

  emit(type: string, event: RealtimeSocketEvent = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  emitJson(payload: unknown): void {
    this.emit('message', { data: JSON.stringify(payload) })
  }

  parsed(): unknown[] {
    return this.sent.map((item) => {
      const parsed: unknown = JSON.parse(item)
      return parsed
    })
  }
}

/** Create a socket factory recording URLs and protocols. */
export function fakeSocketFactory(socket: FakeSocket = new FakeSocket()) {
  const calls: { readonly url: string; readonly protocols?: string | readonly string[] | undefined }[] = []
  const factory = (url: string, protocols?: string | readonly string[]): RealtimeWebSocket => {
    calls.push({ url, ...protocols === undefined ? {} : { protocols } })
    return socket
  }
  return { socket, calls, factory }
}
