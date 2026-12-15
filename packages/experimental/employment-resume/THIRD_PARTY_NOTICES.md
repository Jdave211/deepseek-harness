# Document editing dependencies

- [MuPDF.js](https://github.com/ArtifexSoftware/mupdf.js), published as `mupdf`, is Copyright Artifex Software and licensed under [AGPL-3.0-or-later](https://www.gnu.org/licenses/agpl-3.0.html), with alternative commercial licensing from Artifex. The isolated PDF editing worker imports this engine. Redistribution must retain its notices and satisfy the applicable AGPL source and licensing requirements; this dependency is not MIT-licensed.
- [docx](https://github.com/dolanmiu/docx), [JSZip](https://github.com/Stuk/jszip) and [xmldom](https://github.com/xmldom/xmldom) provide editable Word generation, ZIP handling and XML parsing under their distributed licenses. Their license files remain in the installed dependencies.
- The bundled Noto Sans font uses the SIL Open Font License in [assets/OFL.txt](assets/OFL.txt).
- [Tesseract.js](https://github.com/naptha/tesseract.js) and its bundled English recognition data are Apache-2.0 components; their installed distributions retain the license files. OCR also uses MuPDF for rasterization under the license above.
- Office tools use openpyxl (MIT) and python-pptx (MIT) from the desktop's prepared primary runtime; runtime packaging retains their license records.
