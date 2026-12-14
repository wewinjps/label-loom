# Label Loom

**Bulk Code 128 barcode label sheets, generated in the browser.**

Paste a SKU list, pick the label stock you already own, check the millimetre-accurate
preview, print. No account, no upload, no watermark, no build step.

- Live app: https://wewinjps.github.io/label-loom/
- Author: MoneyArchive Lab
- Copyright © 2026 MoneyArchive Lab. All rights reserved (see `LICENSE`).

## What it does

| Area | Detail |
| --- | --- |
| Symbology | Code 128, set B for text with automatic set C compaction for runs of 4+ digits, modulo-103 check symbol, 10-module quiet zone |
| Symbol options | Bar height, module width, human-readable position (above / below / none), quiet zone 10–30 modules, auto-shrink to fit the label |
| Codes | Row list with copies and caption, CSV import (`code,copies,caption`), consecutive numbering (`prefix`, start, count, step, digits) |
| Sheet | A4 and US Letter, label width/height, margins, gaps, column count, skip cells, hairline borders, cut guides, presets for common label stock |
| Output | True-size print via `@page` and millimetre layout, project export/import (JSON), codes as CSV, share link carrying settings |
| Privacy | No network requests at runtime, no analytics, no accounts; state stays in `localStorage` |

## Layout

```
index.html            app shell + documentation sections + SEO/JSON-LD
assets/code128.js     Code 128 encoder (symbol table, check symbol, set switching)
assets/app.js         workbench state, sheet geometry, rendering, print
assets/styles.css     styles, screen and print
tests/code128.test.mjs  encoder tests (round-trip decode against the standard's table)
assets/favicon.svg, assets/og.svg
robots.txt, sitemap.xml, 404.html
```

## Tests

```bash
node tests/code128.test.mjs
```

The suite encodes a set of values, then decodes the symbol bits with an independent
decoder built from the standard symbol table: it re-derives the check symbol and walks
the set B/C switches back to the original text. A wrong pattern, check value or switch
therefore fails a test instead of printing a barcode that looks plausible and does not scan.

## Printing notes

- Print at 100% / “Actual size”; “fit to page” rescales the sheet.
- Turn off browser headers and footers so the page keeps its exact height.
- Set the print dialog's own margins to none; the sheet positions labels with its margins.
- Test one sheet on plain paper over the real label stock before a full run.
- 0.25 mm modules and wider print cleanly on a 600 dpi laser printer.

## Scope and honesty

Code 128 is used here for codes the operator owns: internal SKUs, asset tags, shelf and
bin labels, sample and pallet references. Retail trade items need an EAN/UPC or GS1-128
symbol built from a GS1-issued company prefix; Label Loom is not affiliated with GS1 and
issues no numbers. The project is what the code says it is — a static, free, local tool.

## Browser support

Current Chrome, Edge, Firefox and Safari. Uses ES modules, CSS `color-mix()` for the
theme colours, and `@page` sizing; no polyfills or external assets.
