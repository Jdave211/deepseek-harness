/**
 * Model-picker visibility shared by the Models settings page and the model
 * selector. Only the picker observes it: provider catalogs and request routing
 * stay untouched.
 *
 * The enabled catalog model ids of one provider route are stored as one JSON
 * record in `localStorage`, so the setting survives a reload and stays shared
 * with every browser tab. Each module instance keeps its own cached snapshot;
 * a same-tab write dispatches {@link MODEL_VISIBILITY_EVENT}, and another
 * tab's write arrives as a `storage` event, so separately bundled copies of
 * this module still converge on one value.
 *
 * An absent provider or an empty list means every model is enabled, which is
 * the state before the user turns anything off. A provider therefore keeps at
 * least one enabled model: disabling the last one is a no-op.
 *
 * @module @deepseek-ai/dsh-util-model-visibility
 */

/** `localStorage` key holding the provider-to-enabled-model-ids record. */
export const MODEL_VISIBILITY_STORAGE_KEY = 'dsh.model-visibility'

/** Window event announcing a same-tab visibility write. */
export const MODEL_VISIBILITY_EVENT = 'dsh:model-visibility'

/** Enabled catalog model ids by provider route; absent or empty means all models. */
export type ModelVisibility = Readonly<Record<string, readonly string[]>>

/** Observable model visibility plus the one mutation the settings page performs. */
export interface ModelVisibilitySource {
  /** Current value; the same object until the stored record changes. */
  getSnapshot(): ModelVisibility
  /** Subscribe to changes from any tab; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
  /**
   * Enable or disable one catalog model.
   * @param provider - provider route id.
   * @param model - catalog model id.
   * @param enabled - whether the model stays in the picker.
   * @param allModelIds - every model id the provider currently catalogs, in display order.
   */
  setModelEnabled(provider: string, model: string, enabled: boolean, allModelIds: readonly string[]): void
  /** Remove this instance's window listeners; the stored value is kept. */
  dispose(): void
}

/**
 * Whether one model is visible in the picker.
 * @param visibility - current visibility record.
 * @param provider - provider route id.
 * @param model - catalog model id.
 * @returns whether the picker offers the model.
 */
export function modelEnabled(visibility: ModelVisibility, provider: string, model: string): boolean {
  const enabled = visibility[provider]
  return enabled === undefined || enabled.length === 0 || enabled.includes(model)
}

/**
 * Resolve the models of one provider that the picker shows.
 * @param visibility - current visibility record.
 * @param provider - provider route id.
 * @param allModelIds - every model id the provider currently catalogs.
 * @returns the enabled ids in catalog order; all of them for an absent or empty selection.
 */
export function enabledModelIds(
  visibility: ModelVisibility,
  provider: string,
  allModelIds: readonly string[],
): readonly string[] {
  const enabled = visibility[provider]
  if (enabled === undefined || enabled.length === 0) return allModelIds
  const kept = new Set(enabled)
  return allModelIds.filter(id => kept.has(id))
}

/** Parse one stored record, dropping every value the picker cannot use. */
function parse(raw: string | null): ModelVisibility {
  if (raw === null || raw.length === 0) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    // A corrupt record reads as "every model enabled"; the next write replaces it.
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
  const visibility: Record<string, string[]> = {}
  for (const [provider, ids] of Object.entries(parsed)) {
    if (provider.length === 0 || !Array.isArray(ids)) continue
    const models = [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))]
    if (models.length > 0) visibility[provider] = models
  }
  return visibility
}

/** Read the stored record; storage absence and denials read as the default. */
function read(): ModelVisibility {
  try {
    if (typeof localStorage === 'undefined') return {}
    return parse(localStorage.getItem(MODEL_VISIBILITY_STORAGE_KEY))
  } catch {
    // A denied storage getter leaves the picker on the all-enabled default.
    return {}
  }
}

/**
 * Persist one record.
 * @returns whether the record reached storage; a refusal leaves the in-memory source authoritative for this tab.
 */
function write(visibility: ModelVisibility): boolean {
  try {
    if (typeof localStorage === 'undefined') return false
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify(visibility))
    return true
  } catch {
    // Quota or private-mode refusals must not break model selection.
    return false
  }
}

/** Whether two records describe the same enabled sets. */
function same(left: ModelVisibility, right: ModelVisibility): boolean {
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((provider) => {
    const a = left[provider]
    const b = right[provider]
    if (a === undefined || b === undefined || a.length !== b.length) return a === b
    return a.every((id, index) => id === b[index])
  })
}

/** Drop duplicates and empty ids from a caller-supplied catalog list. */
function catalogIds(allModelIds: readonly string[]): readonly string[] {
  return [...new Set(allModelIds.filter(id => id.length > 0))]
}

/**
 * Create one observable model-visibility source.
 *
 * Callers own the instance and call {@link ModelVisibilitySource.dispose} at
 * their teardown; the stored value is not removed.
 * @returns the source bound to the current window.
 */
export function createModelVisibilitySource(): ModelVisibilitySource {
  let snapshot = read()
  const listeners = new Set<() => void>()
  const refresh = (): void => {
    const next = read()
    if (same(next, snapshot)) return
    snapshot = next
    for (const listener of [...listeners]) listener()
  }
  const onVisibility = (): void => { refresh() }
  const onStorage = (event: StorageEvent): void => {
    if (event.key === MODEL_VISIBILITY_STORAGE_KEY || event.key === null) refresh()
  }
  const windowAvailable = typeof window !== 'undefined'
  if (windowAvailable) {
    window.addEventListener(MODEL_VISIBILITY_EVENT, onVisibility)
    window.addEventListener('storage', onStorage)
  }
  let disposed = false

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setModelEnabled: (provider, model, enabled, allModelIds) => {
      if (disposed) return
      const all = catalogIds(allModelIds)
      if (!all.includes(model)) return
      const current = snapshot[provider]
      const enabledSet = new Set(current === undefined || current.length === 0 ? all : current)
      if (enabled) enabledSet.add(model)
      else enabledSet.delete(model)
      // An empty record means "all enabled", so the last model cannot be turned off.
      if (enabledSet.size === 0) return
      const next: Record<string, readonly string[]> = {}
      for (const [id, ids] of Object.entries(snapshot)) {
        if (id !== provider) next[id] = ids
      }
      if (enabledSet.size < all.length) next[provider] = all.filter(id => enabledSet.has(id))
      if (same(next, snapshot)) return
      snapshot = next
      for (const listener of [...listeners]) listener()
      // A failed write stays local: waking other copies on a record they cannot read would revert them.
      if (write(next) && windowAvailable) window.dispatchEvent(new Event(MODEL_VISIBILITY_EVENT))
    },
    dispose: () => {
      if (disposed) return
      disposed = true
      listeners.clear()
      if (windowAvailable) {
        window.removeEventListener(MODEL_VISIBILITY_EVENT, onVisibility)
        window.removeEventListener('storage', onStorage)
      }
    },
  }
}
