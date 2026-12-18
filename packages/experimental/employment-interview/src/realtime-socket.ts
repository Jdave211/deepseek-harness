/** Minimal WebSocket and fetch boundaries shared by realtime provider adapters. @module */

/** Minimal WebSocket boundary used by realtime provider adapters. */
export interface RealtimeWebSocket {
  send(data: string): void
  close(code?: number, reason?: string): void
  readonly readyState?: number
  addEventListener?(type: string, listener: (event: RealtimeSocketEvent) => void): void
  removeEventListener?(type: string, listener: (event: RealtimeSocketEvent) => void): void
  onopen?(event: RealtimeSocketEvent): void
  onmessage?(event: RealtimeSocketEvent): void
  onclose?(event: RealtimeSocketEvent): void
  onerror?(event: RealtimeSocketEvent): void
}

/** Socket event shape as delivered by browser or WebSocket implementations. */
export interface RealtimeSocketEvent {
  readonly data?: unknown
  readonly code?: number
  readonly reason?: string
}

/** Constructs one provider WebSocket. */
export type RealtimeWebSocketFactory = (url: string, protocols?: string | readonly string[]) => RealtimeWebSocket

/** HTTP-like JSON request boundary used for credential issuance. */
export type RealtimeFetch = (url: string, init: RequestInit) => Promise<Response>

/**
 * Construct a WebSocket with the platform implementation.
 * @param url - provider WebSocket URL.
 * @param protocols - optional WebSocket subprotocol name or list.
 * @returns the platform WebSocket adapter.
 */
export function defaultWebSocketFactory(url: string, protocols?: string | readonly string[]): RealtimeWebSocket {
  const candidate: unknown = Reflect.get(globalThis, 'WebSocket')
  if (typeof candidate !== 'function') {
    throw new Error('this realtime adapter requires a WebSocket implementation or injected webSocketFactory')
  }
  const Ctor = candidate as new (url: string, protocols?: string | string[]) => WebSocket
  let platform: WebSocket
  if (protocols === undefined) platform = new Ctor(url)
  else if (typeof protocols === 'string') platform = new Ctor(url, protocols)
  else platform = new Ctor(url, [...protocols])
  const wrappers = new Map<string, (event: Event) => void>()
  return {
    send: (data) => { platform.send(data) },
    close: (code, reason) => { platform.close(code, reason) },
    get readyState() { return platform.readyState },
    addEventListener(type, listener) {
      const wrapper = (event: Event): void => {
        const record = event as Event & { readonly data?: unknown; readonly code?: number; readonly reason?: string }
        listener({
          ...record.data === undefined ? {} : { data: record.data },
          ...record.code === undefined ? {} : { code: record.code },
          ...record.reason === undefined ? {} : { reason: record.reason },
        })
      }
      wrappers.set(type, wrapper)
      platform.addEventListener(type, wrapper)
    },
    removeEventListener(type) {
      const wrapper = wrappers.get(type)
      if (wrapper !== undefined) {
        wrappers.delete(type)
        platform.removeEventListener(type, wrapper)
      }
    },
  }
}

/**
 * Decode text data from a WebSocket event.
 * @param event - socket event carrying string, ArrayBuffer or typed-array data.
 * @returns UTF-8 text, or undefined when the event carries no data.
 */
export function eventData(event: RealtimeSocketEvent): string | undefined {
  if (typeof event.data === 'string') return event.data
  if (event.data instanceof ArrayBuffer) return Buffer.from(event.data).toString('utf8')
  if (ArrayBuffer.isView(event.data)) {
    return Buffer.from(event.data.buffer, event.data.byteOffset, event.data.byteLength).toString('utf8')
  }
  return undefined
}

/**
 * Attach one event listener using addEventListener when available, otherwise
 * the on<event> handler property.
 * @param socket - provider socket adapter.
 * @param type - socket event name.
 * @param handler - event callback.
 * @returns disposer removing the listener.
 */
export function attachSocket(
  socket: RealtimeWebSocket,
  type: 'open' | 'message' | 'close' | 'error',
  handler: (event: RealtimeSocketEvent) => void,
): () => void {
  if (typeof socket.addEventListener === 'function') {
    socket.addEventListener(type, handler)
    return () => { socket.removeEventListener?.(type, handler) }
  }
  const key = `on${type}` as const
  socket[key] = handler
  return () => { socket[key] = undefined }
}
