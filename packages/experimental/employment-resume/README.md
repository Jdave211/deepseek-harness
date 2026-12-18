---
description: "Resume PDF tools"
kind: "package-bundle"
---

# @deepseek-ai/dsh-employment-resume

English | [中文](README.zh.md)

<a id="summary"></a>
## Summary

Read a supplied PDF with `pdf_read`, or a Word/text document with `document_read`, using its filesystem path or `attachment:<attachmentId>` from the current chat. Reading needs no manual import. `resume_import` stages a PDF for the existing inspection, tailoring, verification and preview tools; the original bytes remain intact. Tailoring selects and reorders source paragraphs without inventing or rewriting candidate claims. It requires the exact posting, role, JD capture hash and candidate fact versions; those bindings are written into the artifact manifest, and an unbound artifact is not upload-ready.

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

`document_edit` saves a new PDF or DOCX through filesystem write permissions. Read the source first and pass its SHA-256. In `preserve` mode, exact replacements keep the existing PDF geometry or Word styles, tables, headers, footers and images; Word replacement text inherits the first matched run's formatting. In `clean` mode, supply the complete revised title, headings, paragraphs and bullets for a new single-column PDF or editable Word document. Existing files are never overwritten. Render the result with `document_render` before sending or uploading it.

Local productivity tools read and edit XLSX/UTF-8 CSV, create editable PPTX presentations, save static HTML/Markdown reports and recognize English text from scanned PDFs and images. Office operations use openpyxl and python-pptx in the configured `primaryRuntime`; desktop supplies that prepared runtime. A deployment without it reports the missing Office runtime explicitly. OCR uses bundled Tesseract English data and needs no model download. Existing sources remain unchanged, and every saved output needs review.

See the [Employment deployment](../../../employment/README.md) for source launch. Configure the capability in the existing Plugins page.

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals</summary>

The fixed subprocess uses PDF.js for extraction/rasterization, pdf-lib with an embedded Noto Sans font for measured wrapping, and SHA-256 for source/output binding. Only generated artifacts passing quote, glyph, page, extraction and raster checks and carrying the posting/role/JD/fact manifest become upload-ready; navigation and upload reject an artifact whose manifest does not match the role, JD hash and fact revisions in the request. Configurable fontSize, maxPages and timeoutMs bound processing. Resume previews require an image-capable model route.

The editing worker uses MuPDF.js for actual PDF text removal and raster validation, pdf-lib for measured replacement text, and XML-aware Word package edits across formatting runs. It checks that surrounding PDF characters retain their positions and that replacement glyph counts match. Output is published only after processing succeeds, with an atomic create-if-absent write. A failed edit leaves the source and existing destination intact. [Third-party notices](THIRD_PARTY_NOTICES.md) describe the editing engine's AGPL license and other dependencies.

</details>

<a id="further-exploration"></a>
## Further Exploration

- [Employment](../../../employment/README.md)
- [MCP](../../../docs/subsystems/mcp.md)

<a id="model-experience"></a>
## Model Experience

### Tool calls and results

#### What the model sees

`resume_inspect` returns paragraph IDs and literal keyword coverage; `resume_tailor` and `resume_verify` return immutable artifact IDs, hashes, audits and the exact posting/role/JD/fact binding. `resume_preview` appends a logged image attachment. Source and listing text are untrusted data. Document edits return the saved path, exact output/source hashes, replacement count, PDF page count when applicable, warnings and a required-review flag. They do not certify candidate claims or mark a file upload-ready. Missing or ambiguous matches, stale source hashes, unsupported geometry, text overflow and denied writes return actionable failures without publishing a document. Spreadsheet reads return bounded ranges, formula expressions and the source hash. Edits support cell values, explicit formulas, styles, row append, complete-record sort/deduplication, filters and bar/line/pie charts. Outputs retain supported workbook features; unsupported-feature warnings refuse publication. CSV carries one selected sheet, escapes formula-like text and cannot carry styles or charts. Recalculate with `document_recalculate` before relying on computed values. Presentation reads include slide text and notes. OCR returns page text, confidence and continuation offsets as untrusted evidence. HTML reports escape source text and load no external resources.

#### Token effect

Tool definitions and results enter requests and Session logs through the standard tool pipeline; raw passwords and solver keys are excluded from results.

#### KV Cache effect

Stable tool definitions can reuse the request prefix; results append history and configuration changes can reduce reuse.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- Source quotes establish consistency with the imported file, not independent truth. Scanned sources require `document_ocr`; unsupported glyphs and excess content fail explicitly. This creates a new layout and does not preserve the original design. Inspect rendered pages and portal-parsed fields before submission. A later fact correction or JD change refuses the bound upload; re-tailor rather than rewriting the manifest. The portal-parsed field hash proves which file metadata the page received, not that the employer accepted the application.
- PDF preservation supports single-line, consistently styled, horizontal text on unrotated, uncropped pages. Replacements keep the original font size and must fit their original region. Standard fonts retain their family/style; custom embedded fonts use a reported standard-font substitution. Old text is removed, not covered by an opaque rectangle. Scans, complex rewrites and unsupported characters need a clean layout or another editor.
- Word pagination can change after longer replacements or font substitution. The editing worker does not paginate DOCX; use Office rendering to inspect page breaks. PDF generation is bounded by `maxOutputPages`. Clean layouts use Letter pages and do not reproduce the source design. Changes do not preserve digital signatures; signed Word packages are refused.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Maintainer context</summary>

None.

</details>
