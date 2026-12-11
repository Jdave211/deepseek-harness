---
description: "Show employment-specific identity in the existing desktop and conversation layout."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-employment

English | [中文](README.zh.md)

## Summary

Employment shows its configured name in the existing sidebar and conversation hero; an empty monogram removes the text mark. It contributes the application-pipeline overview above the Sessions heading. The deployment can change the identity values without replacing the interface. The plugin adds no model calls.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

The Employment bundle mounts this plugin and disables the upstream artwork. Its tested configuration is:

```yaml
- id: ui-employment
  name: '@deepseek-ai/dsh-client-ui-employment'
  config:
    productName: the harness for your next role
    monogram: ''
```

| Field | Default | Meaning |
| --- | --- | --- |
| `productName` | `Employment` | Sidebar application name, the client dictionaries' `{productName}` and `{productShortName}` terms, and the desktop shell name when the launcher exports `DSH_PRODUCT_NAME`. |
| `monogram` | `E` | Text mark in the sidebar and conversation hero; an empty value hides the mark. |

The pipeline card above the **Sessions** heading renders the stored application flow as a compact Sankey; opening it shows the full-width interactive chart. Both read the Apply store: only submitted records enter the funnel, each record's recorded stage fixes the furthest bar it reaches, the month selector uses its submission time, and a deployment without the Apply client shows no pipeline instead of sample data. Stage bars scale with their application count, ribbons take their source stage's colour, and every bar carries its name and count. Hover a ribbon to highlight it and emphasize its source and target stage names; click or double-click it to select the stage it reaches. Click a stage bar or double-click it to select that stage and list its companies and roles with company logos, wheel over the horizontal selection rail to scroll it, drag the canvas to pan, use the bottom-right zoom controls, and choose a calendar month from the timeline selector. The chart is drawn in this package from the stage data; it does not embed a third-party diagram builder. A preview without the Apply client falls back to a fixed 32-application sample; the live app never shows it.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

Synced configuration supplies live values to the existing brand slots. The plugin also provides `productName` and `productShortName` through `ctx.locale.provideTerms`, so every feature dictionary can name the deployment without hardcoding it; the built-in locale defaults keep upstream text for compositions without this plugin. Slot and term registrations own their lifetimes, and plugin disposal removes both. The desktop launcher mirrors the name through `DSH_PRODUCT_NAME` for Electron-owned menus, while Employment connectors pass it as the MCP OAuth client name. See [browser registration](src/client/index.ts) and the [composition test](tests/branding.client.spec.tsx).

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment deployment](../../bundle/employment/README.md) — desktop composition.
- [Sidebar](../ui-sidebar/README.md) — application identity positions.
- [Conversation](../ui-conversation/README.md) — hero presentation.

<a id="model-experience"></a>
## Model Experience

None, as this package supplies browser presentation without model instructions or tools.

#### KV Cache effect

None; this package assembles no model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The mark is text, not a native application icon.
- The pipeline has no editing or import; stage changes come from `apply_record`. A rejected record appears at the stage names the chart shares with it, and intermediate bars between recorded stages are layout, not an audit of each step.
- Provider connections and employment workflows belong to separate components.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
