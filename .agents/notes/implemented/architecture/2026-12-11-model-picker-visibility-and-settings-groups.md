# Agent Note: picker-only model visibility and grouped settings navigation

Status: implemented

English | [中文](2026-12-11-model-picker-visibility-and-settings-groups.zh.md)

## Problem

The Models settings page was a provider manager: every row edited a provider's configuration, and every catalog model appeared in the composer picker. Users asked for the provider manager and the model list to be separate settings pages, and for a per-model switch that only changes what the picker offers. They also asked the settings rail to match the reference product's grouped navigation instead of one flat list.

A per-model preference that rewrites provider catalogs would change request routing and persisted Session behavior, and it would make two Host configuration surfaces disagree. Provider order and grouping also cannot live in a package that happens to register a section, because the shell owns navigation placement.

## Decision

### Picker visibility is browser-local display state

`@deepseek-ai/dsh-util-model-visibility` stores enabled catalog model ids per provider route in `localStorage`. Absent or empty means every model is enabled, so the settings page keeps at least one model enabled. The package is a browser-safe, Cordis-free library: each bundle inlines its own copy, and copies converge through a same-tab window event plus the `storage` event.

`ui-settings-models` writes the record from the Models page. `ui-model-selection` reads it in `ModelDirectory` and filters the groups both entries render, always retaining the saved Session selection so the trigger keeps naming the model a prompt will use. Neither package changes provider catalogs, routing, or the single-model selection write.

### Registrations carry navigation grouping

`settings.section` registrations gain an optional `group` option beside `id`, `order`, and `label`; `ui-slots` stores it with the other list options. The settings shell owns the group order — Preferences, Appearance, and Notifications; Providers, Models, Projects, and Presets; Browser; About — and renders plain gaps between groups. Registrations with no group, or an unknown one, collect after About, so a feature package remains reachable without editing the shell.

`ui-settings-models` registers Providers and Models as separate sections. The Appearance page declares `settings.appearance.item`, the Notifications page declares the existing notifications slot, and the About page declares the update slot, moving those controls out of Preferences without removing their feature-owned registrations. Projects lists the Workspace controller's rows, and Browser shows the page origin with a navigation control to Remote connection.

## Alternatives considered

**Rewrite provider catalogs instead of storing a picker preference.** This changes routing and persisted provider configuration for a display choice, and it cannot represent "all models" as the natural default.

**Keep one Models page with two areas.** The provider editor card and the model switch list have different scopes and screen density; splitting them matches the reference and keeps each page's state small.

**Hard-code group membership in the shell by section id.** A feature package would need a shell edit to place its page, and a renamed id would silently lose its group. The registration option keeps placement with the registrant and the order with the owner.

## Consequences

The visibility preference is per browser profile and per origin, not a Session or Host setting. A provider that gains models after an explicit selection leaves the new models disabled until enabled. The settings rail now has a trailing ungrouped section for every package that has not adopted `group`.
