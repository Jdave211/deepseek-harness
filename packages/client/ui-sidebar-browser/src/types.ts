/** Type-only Electron bridge declarations shared by the desktop shell and browser provider. */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Main-issued identity of one guest reservation. */
export type DesktopBrowserLeaseId = Branded<'DesktopBrowserLeaseId'>

/** A guest's approved, process-local storage partition. */
export interface DesktopBrowserReservation {
  readonly lease: DesktopBrowserLeaseId
  readonly partition: string
}

/** Trusted Employment task/session/account identity bound to a guest lease. */
export interface DesktopBrowserOwner {
  /** Durable task identity that owns the browser tab. */
  readonly taskId: string
  /** DSH Session running the task. */
  readonly sessionId: string
  /** Exact portal account identity; absent for generic browsing. */
  readonly accountId?: string | undefined
  /** Exact portal origin; required when an account partition is selected. */
  readonly origin?: string | undefined
}

/** Acquisition input for a workspace-scoped or Employment task/account-scoped guest. */
export interface DesktopBrowserAcquireRequest extends Partial<DesktopBrowserOwner> {
  /** Workspace or session storage key for generic browser tabs. */
  readonly workspace?: string
}

/** Main-approved request to open an HTTP(S) page from an existing guest. */
export interface DesktopBrowserOpenRequest {
  readonly lease: DesktopBrowserLeaseId
  readonly url: string
}

/** Origin-scoped operations; no Electron objects or arbitrary IPC cross this interface. */
export interface DesktopBrowserBridge {
  /** @param request - resolved workspace or task/session/account identity. @returns one approved guest reservation. */
  acquire(request: string | DesktopBrowserAcquireRequest): Promise<DesktopBrowserReservation>
  /** @param lease - owned guest. @returns outcome of the native saved-login picker; no secrets cross IPC. */
  fillSavedLogin?(lease: DesktopBrowserLeaseId): Promise<'filled' | 'empty' | 'cancelled'>
  /** @param lease - the caller's reservation. @returns after its guest has been destroyed. */
  release(lease: DesktopBrowserLeaseId): Promise<void>
  /** @param lease - originating guest. @param listener - approved URL consumer. @returns unsubscribe callback. */
  onOpenRequested(lease: DesktopBrowserLeaseId, listener: (url: string) => void): () => void
}
