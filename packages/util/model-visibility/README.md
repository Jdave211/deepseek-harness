---
description: "Browser-safe model-picker visibility shared by the Models settings page and the model selector, persisted in localStorage."
kind: "package-reference"
---

# @deepseek-ai/dsh-util-model-visibility

English | [中文](README.zh.md)

## Summary

`dsh-util-model-visibility` decides which catalog models the Web client's model picker offers. The Models settings page writes the enabled model ids of each provider into `localStorage`; the composer model seat and the `/model` popup read the same record and hide the models the user turned off. The setting is presentation-only: provider catalogs, request routing, and a saved Session selection are never changed.

The package is a browser-safe library: no Cordis plugin, service, or session event. Several separately bundled copies converge through `localStorage` plus one same-tab window event.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Create one source per plugin and dispose it with the plugin:

```ts
import type { Context } from '@deepseek-ai/cordis'
import { createModelVisibilitySource, modelEnabled } from '@deepseek-ai/dsh-util-model-visibility'

function register(ctx: Context, provider: { id: string }, models: readonly { id: string }[]): void {
  const visibility = createModelVisibilitySource()
  ctx.effect(() => () => { visibility.dispose() }, 'feature: model visibility')

  const shown = models.filter(model => modelEnabled(visibility.getSnapshot(), provider.id, model.id))
}
```

The Models settings page writes through `setModelEnabled(provider, model, enabled, allModelIds)`. `allModelIds` is the provider's current catalog in display order; it is needed because an absent or empty selection means "every model enabled", so turning the first model off starts from that complete list. Disabling the last enabled model is a no-op, because the stored form cannot express an empty picker.

Subscribe through `source.subscribe` and read `source.getSnapshot()`; the snapshot object stays the same until the record changes. The snapshot is a read-only record of provider route id to enabled model ids, in catalog order.

`enabledModelIds(visibility, provider, allModelIds)` resolves the same rule for a settings page that renders one provider group. `modelEnabled(visibility, provider, model)` answers the selector's per-row question.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

One JSON record under `MODEL_VISIBILITY_STORAGE_KEY` holds `{ "<provider>": ["<model id>", ...] }`. A corrupt or non-object record reads as the all-enabled default and is replaced by the next write. Providers whose list is empty or absent, and ids the catalog no longer carries, never hide a model.

Each source caches its parsed snapshot. A local write updates that snapshot, persists the record, notifies local subscribers, and dispatches `MODEL_VISIBILITY_EVENT` so other bundled copies re-read storage. A write that storage refuses stays in the writing instance and does not dispatch, because waking other copies on a record they cannot read would revert them. A `storage` event from another tab refreshes the cache and notifies subscribers.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [Utility package map](../README.md) — adjacent browser-safe helpers.
- [ui-settings-models](../../client/ui-settings-models/README.md) — the Models page that writes the record.
- [ui-model-selection](../../client/ui-model-selection/README.md) — the picker that filters through it.

-----

<a id="model-experience"></a>
## Model Experience

None, as the package stores a browser setting that only the model picker reads; it registers nothing model-facing and changes no request content.

#### KV Cache effect

None; the setting decides which models the picker lists, not what any request sends.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **One browser profile, one record** — visibility is not a Session or Host setting, so another browser does not receive it and two deployments served from the same origin share it.
- **Catalog changes prune silently** — an enabled id that the provider no longer catalogs is dropped from resolution; an id that appears later starts disabled if the provider's explicit selection does not list it.
- **The last enabled model cannot be hidden** — the empty selection means "all enabled", so the settings page refuses to store an empty picker.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
