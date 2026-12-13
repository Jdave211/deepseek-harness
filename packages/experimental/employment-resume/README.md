---
description: "Resume PDF tools"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-resume

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Import a text-bearing source PDF in Plugins → Apply capabilities. Resume tools compare a listing with source paragraphs, select and reorder existing text, generate a separate single-column PDF and render every page. No candidate claims are invented or rewritten. The original imported bytes remain intact. Tailoring requires the exact posting, role, JD capture hash and candidate fact versions; those bindings are written into the artifact manifest, and an unbound artifact is not upload-ready.

<a id="table-of-contents"></a>
## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

See the [Employment deployment](../../../employment/README.md) for source launch. Configure the capability in the existing Plugins page.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The fixed subprocess uses PDF.js for extraction/rasterization, pdf-lib with an embedded Noto Sans font for measured wrapping, and SHA-256 for source/output binding. Only generated artifacts passing quote, glyph, page, extraction and raster checks and carrying the posting/role/JD/fact manifest become upload-ready; navigation and upload reject an artifact whose manifest does not match the role, JD hash and fact revisions in the request. Configurable fontSize, maxPages and timeoutMs bound processing. Resume previews require an image-capable model route.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`resume_inspect` returns paragraph IDs and literal keyword coverage; `resume_tailor` and `resume_verify` return immutable artifact IDs, hashes, audits and the exact posting/role/JD/fact binding. `resume_preview` appends a logged image attachment. Source and listing text are untrusted data.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Source quotes establish consistency with the imported file, not independent truth. Scanned sources require OCR elsewhere; unsupported glyphs and excess content fail explicitly. This creates a new layout and does not preserve the original design. Inspect rendered pages and portal-parsed fields before submission. A later fact correction or JD change refuses the bound upload; re-tailor rather than rewriting the manifest. The portal-parsed field hash proves which file metadata the page received, not that the employer accepted the application.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
