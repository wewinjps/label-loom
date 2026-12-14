# Changelog

## 1.0.0 — 2026-12-15

First public release.

- Code 128 encoder written from the standard: set B with automatic set C compaction,
  modulo-103 check symbol, 10-module quiet zone, printable-ASCII validation.
- Workbench: row list with copies and captions, CSV import, consecutive numbering,
  sample data, clear.
- Sheet engine: A4 and US Letter, label width/height, margins, gaps, columns, skip
  cells, hairline borders, cut guides, five stock presets.
- Symbol controls: bar height, module width, human-readable above/below/none, quiet
  zone, shrink-to-fit with a low-module warning.
- Preview at 20–180% zoom, page navigation, live warnings (invalid characters,
  narrow modules, duplicate counts).
- True-size printing through `@page` and a millimetre layout, with the whole run
  rendered at print time.
- Project export/import (JSON), codes as CSV, share link in the URL hash, autosave.
- Light and dark themes, keyboard shortcuts, responsive layout down to phones.
