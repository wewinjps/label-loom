/**
 * Label Loom — workbench logic.
 * Everything runs in the page: no network calls, no storage beyond localStorage.
 */
import { barRuns, validate } from './code128.js';

const STORE_KEY = 'label-loom/v1';
const MAX_PREVIEW_PAGES = 40;
const MIN_MODULE_MM = 0.15;
const GOOD_MODULE_MM = 0.25;

const PAGE_SIZES = {
  a4: { w: 210, h: 297, name: 'A4' },
  letter: { w: 215.9, h: 279.4, name: 'US Letter' },
};

const PRESETS = {
  '66x25': { page: 'letter', lw: 66.7, lh: 25.4, mt: 12.7, ml: 4.7, gx: 3.2, gy: 0 },
  '101x50': { page: 'letter', lw: 101.6, lh: 50.8, mt: 12.7, ml: 4.75, gx: 3.2, gy: 0 },
  '50x30': { page: 'a4', lw: 50, lh: 30, mt: 8, ml: 2, gx: 2, gy: 2 },
  '70x37': { page: 'a4', lw: 70, lh: 37, mt: 8, ml: 34, gx: 2, gy: 2 },
  '100x50': { page: 'a4', lw: 100, lh: 50, mt: 16, ml: 4, gx: 2, gy: 2 },
};

const SAMPLE = [
  { value: 'SKU-0001', copies: 4, caption: 'Black / M' },
  { value: 'SKU-0002', copies: 4, caption: 'Navy / M' },
  { value: 'SKU-0003', copies: 4, caption: 'Black / L' },
  { value: 'BIN-A-014', copies: 2, caption: 'Aisle 4 · shelf 2' },
  { value: 'PALLET-2026-0417', copies: 1, caption: 'Inbound 17 Dec' },
];

const els = {};
const state = loadState();
let currentPage = 0;
let lastValid = [];

/* ------------------------------------------------------------------ state */

function defaultState() {
  return {
    rows: [{ value: '', copies: 1, caption: '' }],
    sym: { height: 12, module: 0.25, hr: 'below', quiet: 10, fit: true },
    sheet: {
      page: 'a4', lw: 50, lh: 30, mt: 10, ml: 10, gx: 2, gy: 2,
      cols: 0, skip: 0, border: true, cut: true, preset: 'custom',
    },
    zoom: 100,
  };
}

function loadState() {
  const base = defaultState();
  const fromHash = readHash();
  if (fromHash) return mergeState(base, fromHash);
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return mergeState(base, JSON.parse(raw));
  } catch { /* ignore a corrupt or blocked store */ }
  return base;
}

function mergeState(base, incoming) {
  const out = { ...base, ...incoming };
  out.sym = { ...base.sym, ...(incoming.sym || {}) };
  out.sheet = { ...base.sheet, ...(incoming.sheet || {}) };
  out.rows = Array.isArray(incoming.rows) && incoming.rows.length
    ? incoming.rows.map(normaliseRow)
    : base.rows;
  out.zoom = clamp(Number(incoming.zoom) || 100, 40, 180);
  return out;
}

function normaliseRow(r) {
  return {
    value: String(r?.value ?? '').slice(0, 200),
    copies: clamp(Math.round(Number(r?.copies) || 1), 1, 500),
    caption: String(r?.caption ?? '').slice(0, 80),
  };
}

function readHash() {
  if (!location.hash.startsWith('#s=')) return null;
  try {
    const json = decodeURIComponent(escape(atob(location.hash.slice(3))));
    return JSON.parse(json);
  } catch { return null; }
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
    els.saveNote.textContent = `Saved in this browser · ${new Date().toLocaleTimeString()}`;
  } catch {
    els.saveNote.textContent = 'This browser blocked storage — export a project file to keep your work.';
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const mm = (v) => `${Number(v).toFixed(3)}mm`;

/* --------------------------------------------------------------- geometry */

function pageSize() {
  return PAGE_SIZES[state.sheet.page] || PAGE_SIZES.a4;
}

function geometry() {
  const page = pageSize();
  const s = state.sheet;
  const contentW = Math.max(1, page.w - s.ml * 2);
  const contentH = Math.max(1, page.h - s.mt * 2);
  const colsAuto = Math.floor((contentW + s.gx + 1e-6) / (s.lw + s.gx));
  const rowsAuto = Math.floor((contentH + s.gy + 1e-6) / (s.lh + s.gy));
  const cols = clamp(s.cols > 0 ? s.cols : colsAuto, 1, 12);
  const rowsPer = clamp(rowsAuto, 1, 40);
  return { page, contentW, contentH, cols, rowsPer, perPage: cols * rowsPer };
}

function labelGeometry(row) {
  const s = state.sheet;
  const sym = state.sym;
  const pad = Math.min(1.6, Math.max(0.6, s.lw * 0.04));
  const innerW = Math.max(2, s.lw - pad * 2);
  const innerH = Math.max(2, s.lh - pad * 2);

  const capH = row.caption ? Math.min(4.2, innerH * 0.22) : 0;
  const hrH = sym.hr === 'none' ? 0 : Math.min(3.6, innerH * 0.2);
  const barH = Math.max(3, Math.min(sym.height, innerH - capH - hrH));

  let module = sym.module;
  const barsWModules = safeRuns(row.value).width + sym.quiet * 2;
  let fitNote = false;
  if (sym.fit && barsWModules * module > innerW) {
    module = innerW / barsWModules;
    fitNote = true;
  }
  const symbolW = barsWModules * module;
  return { pad, innerW, innerH, capH, hrH, barH, module, symbolW, fitNote };
}

function safeRuns(value) {
  try {
    if (!validate(value).ok) return { runs: [], width: 0 };
    return barRuns(value);
  } catch {
    return { runs: [], width: 0 };
  }
}

/* ------------------------------------------------------------- rendering */

function validRows() {
  return state.rows
    .map((r, i) => ({ ...r, index: i }))
    .filter((r) => r.value.trim() !== '' && validate(r.value).ok);
}

function buildLabels() {
  const out = [];
  for (const row of validRows()) {
    const copies = clamp(Math.round(row.copies) || 1, 1, 500);
    for (let i = 0; i < copies; i += 1) out.push(row);
  }
  return out;
}

function paginate() {
  const g = geometry();
  const labels = buildLabels();
  const total = labels.length;
  const pages = Math.max(1, Math.ceil((total + Math.max(0, state.sheet.skip)) / g.perPage));
  return { g, labels, total, pages };
}

function barcodeSvg(row, geo) {
  const { runs, width } = safeRuns(row.value);
  if (!width) return '';
  const quiet = state.sym.quiet;
  const total = width + quiet * 2;
  const wMm = geo.symbolW;
  const hMm = geo.barH;
  const rects = runs
    .map((r) => `<rect x="${r.x + quiet}" y="0" width="${r.w}" height="1" fill="#000"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${mm(wMm)}" height="${mm(hMm)}" `
    + `viewBox="0 0 ${total} 1" preserveAspectRatio="none" role="img" `
    + `aria-label="Code 128 barcode for ${escapeAttr(row.value)}">${rects}</svg>`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const escapeAttr = escapeHtml;

function renderCell(row, geo) {
  const parts = [];
  if (row.caption) {
    parts.push(`<div class="cap" style="font-size:${mm(Math.min(3.4, geo.capH * 0.82))};line-height:1.05">${escapeHtml(row.caption)}</div>`);
  }
  if (state.sym.hr === 'above') {
    parts.push(`<div class="hr" style="font-size:${mm(Math.min(3, geo.hrH * 0.8))};line-height:1.05">${escapeHtml(row.value)}</div>`);
  }
  parts.push(barcodeSvg(row, geo));
  if (state.sym.hr === 'below') {
    parts.push(`<div class="hr" style="font-size:${mm(Math.min(3, geo.hrH * 0.8))};line-height:1.05">${escapeHtml(row.value)}</div>`);
  }
  return parts.join('');
}

function renderPage(pageIndex) {
  const { g, labels } = paginate();
  const s = state.sheet;
  const page = document.createElement('div');
  page.className = 'page';
  page.style.width = mm(g.page.w);
  page.style.height = mm(g.page.h);

  const start = pageIndex * g.perPage - Math.max(0, s.skip);
  const html = [];

  if (s.cut && g.cols > 1) {
    for (let c = 1; c < g.cols; c += 1) {
      const x = s.ml + c * (s.lw + s.gx) - s.gx / 2;
      html.push(`<div class="cut v" style="left:${mm(x)}"></div>`);
    }
  }
  if (s.cut && g.rowsPer > 1) {
    for (let r = 1; r < g.rowsPer; r += 1) {
      const y = s.mt + r * (s.lh + s.gy) - s.gy / 2;
      html.push(`<div class="cut h" style="top:${mm(y)};left:${mm(s.ml)};right:${mm(s.ml)};height:.15mm"></div>`);
    }
  }

  let placed = 0;
  for (let cell = 0; cell < g.perPage; cell += 1) {
    const idx = start + cell;
    if (idx < 0 || idx >= labels.length) continue;
    const row = labels[idx];
    const col = cell % g.cols;
    const rowIdx = Math.floor(cell / g.cols);
    const x = s.ml + col * (s.lw + s.gx);
    const y = s.mt + rowIdx * (s.lh + s.gy);
    const geo = labelGeometry(row);
    html.push(
      `<div class="cell${s.border ? ' bordered' : ''}" style="left:${mm(x)};top:${mm(y)};`
      + `width:${mm(s.lw)};height:${mm(s.lh)};padding:${mm(geo.pad)}">${renderCell(row, geo)}</div>`,
    );
    placed += 1;
  }

  page.innerHTML = html.join('');
  page.dataset.placed = String(placed);
  return page;
}

function renderPreview() {
  const { g, total, pages } = paginate();
  currentPage = clamp(currentPage, 0, Math.max(0, pages - 1));

  els.sheetHost.innerHTML = '';
  if (pages <= MAX_PREVIEW_PAGES) {
    const page = renderPage(currentPage);
    els.sheetHost.appendChild(page);
  } else {
    const note = document.createElement('div');
    note.className = 'warn';
    note.textContent = `This project runs to ${pages} pages. The preview shows one page at a time; printing covers all of them.`;
    els.sheetHost.appendChild(note);
    els.sheetHost.appendChild(renderPage(currentPage));
  }

  els.sheetHost.style.transform = `scale(${state.zoom / 100})`;
  els.pageInfo.textContent = `page ${currentPage + 1} of ${pages}`;
  els.rowSummary.textContent = `${total} label${total === 1 ? '' : 's'} · ${pages} page${pages === 1 ? '' : 's'}`;
  els.sheetMeta.textContent =
    `${g.page.name} · ${g.cols} across × ${g.rowsPer} down = ${g.perPage} per page · `
    + `label ${state.sheet.lw} × ${state.sheet.lh} mm`;
  renderWarnings();
  applyPageSize();
}

function renderWarnings() {
  const list = [];
  const bad = state.rows
    .map((r, i) => ({ ...r, index: i }))
    .filter((r) => r.value.trim() !== '' && !validate(r.value).ok);

  for (const r of bad.slice(0, 4)) {
    list.push(`Row ${r.index + 1}: ${validate(r.value).reason} Left out of the sheet.`);
  }
  if (bad.length > 4) list.push(`${bad.length - 4} more rows have characters Code 128 cannot hold.`);

  const seen = new Map();
  for (const r of state.rows) {
    const key = r.value.trim();
    if (key) seen.set(key, (seen.get(key) || 0) + r.copies);
  }
  const dupes = [...seen.entries()].filter(([, n]) => n > 1).length;

  const narrow = [];
  const clipped = [];
  for (const row of validRows()) {
    const geo = labelGeometry(row);
    if (geo.fitNote && geo.module < GOOD_MODULE_MM) narrow.push(row);
    if (!state.sym.fit && geo.symbolW > geo.innerW + 0.01) clipped.push(row);
  }
  if (clipped.length) {
    list.push(
      `${clipped.length} label${clipped.length === 1 ? '' : 's'} ${clipped.length === 1 ? 'is' : 'are'} wider than the label at ${state.sym.module} mm modules and will be cut off. `
      + 'Turn on “Shrink module width to fit”, widen the label, or shorten the code — a clipped barcode does not scan.',
    );
  }
  if (narrow.length) {
    const worst = Math.min(...narrow.map((r) => labelGeometry(r).module));
    list.push(
      `${narrow.length} label${narrow.length === 1 ? '' : 's'} had to shrink to ${worst.toFixed(3)} mm modules to fit the label width. `
      + `Below ${GOOD_MODULE_MM} mm many scanners misread — widen the label or shorten the code.`,
    );
  }

  const labels = buildLabels().length;
  if (!state.rows.some((r) => r.value.trim())) {
    list.push('Add a code to begin. “Load sample” fills a few so you can see the sheet.');
  }
  if (list.length === 0) {
    const ok = `Ready to print: ${labels} label${labels === 1 ? '' : 's'}.`;
    els.warnings.innerHTML = `<div class="warn ok">${ok}</div>`;
    return;
  }
  els.warnings.innerHTML = list.map((t) => `<div class="warn">${escapeHtml(t)}</div>`).join('');
}

function applyPageSize() {
  let style = document.getElementById('pageStyle');
  if (!style) {
    style = document.createElement('style');
    style.id = 'pageStyle';
    document.head.appendChild(style);
  }
  const p = pageSize();
  style.textContent = `@page { size: ${p.w}mm ${p.h}mm; margin: 0; }`;
}

/* ------------------------------------------------------------ rows table */

function renderRows() {
  const frag = document.createDocumentFragment();
  state.rows.forEach((row, i) => {
    const tr = document.createElement('tr');
    const valid = row.value.trim() === '' || validate(row.value).ok;
    if (!valid) tr.className = 'bad';
    tr.innerHTML = `
      <td><input class="mono" data-idx="${i}" data-k="value" value="${escapeAttr(row.value)}" placeholder="SKU-0001" spellcheck="false" aria-label="Code, row ${i + 1}"></td>
      <td><input type="number" min="1" max="500" data-idx="${i}" data-k="copies" value="${row.copies}" aria-label="Copies, row ${i + 1}"></td>
      <td><input data-idx="${i}" data-k="caption" value="${escapeAttr(row.caption)}" placeholder="optional" aria-label="Caption, row ${i + 1}"></td>
      <td><button type="button" class="remove" data-del="${i}" aria-label="Remove row ${i + 1}">×</button></td>`;
    frag.appendChild(tr);
  });
  els.rowsBody.innerHTML = '';
  els.rowsBody.appendChild(frag);
}

/* --------------------------------------------------------------- controls */

function syncControls() {
  const s = state.sheet;
  const y = state.sym;
  setVal(els.symHeight, y.height);
  setVal(els.symModule, y.module);
  els.symHr.value = y.hr;
  setVal(els.symQuiet, y.quiet);
  els.symFit.checked = !!y.fit;

  els.sheetPage.value = s.page;
  els.sheetPreset.value = PRESETS[s.preset] ? s.preset : 'custom';
  setVal(els.sheetLw, s.lw);
  setVal(els.sheetLh, s.lh);
  setVal(els.sheetMt, s.mt);
  setVal(els.sheetMl, s.ml);
  setVal(els.sheetGx, s.gx);
  setVal(els.sheetGy, s.gy);
  setVal(els.sheetCols, s.cols);
  setVal(els.sheetSkip, s.skip);
  els.sheetBorder.checked = !!s.border;
  els.sheetCut.checked = !!s.cut;
  els.zoom.value = state.zoom;
}

function setVal(el, v) {
  if (document.activeElement === el) return;
  el.value = v;
}

let renderTimer = 0;
function scheduleRender(immediate = false) {
  if (immediate) {
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = 0;
    renderPreview();
    return;
  }
  if (renderTimer) return;
  renderTimer = setTimeout(() => {
    renderTimer = 0;
    renderPreview();
  }, 140);
}

let saveTimer = 0;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveState, 400);
}

function commitRowsFromDom() {
  renderRows();
  scheduleRender();
  scheduleSave();
}

/* --------------------------------------------------------------- CSV */

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (!lines.length) return [];
  const split = (line) => {
    const out = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',' || ch === '\t' || ch === ';') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  let rows = lines.map(split);
  const first = rows[0].map((c) => c.toLowerCase());
  if (first.some((c) => c === 'code' || c === 'sku' || c === 'value' || c === 'barcode')) rows = rows.slice(1);
  return rows
    .filter((r) => r.length && r[0] !== '')
    .map((r) => ({
      value: r[0],
      copies: clamp(Math.round(Number(r[1]) || 1), 1, 500),
      caption: r[2] || '',
    }));
}

function toCsv() {
  const esc = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ['code,copies,caption'];
  for (const r of state.rows) {
    if (!r.value.trim()) continue;
    lines.push([esc(r.value), r.copies, esc(r.caption)].join(','));
  }
  return lines.join('\n');
}

function download(name, text, type = 'text/plain') {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* --------------------------------------------------------------- printing */

function printSheet() {
  const { pages, g } = paginate();
  const root = document.createElement('div');
  root.id = 'printRoot';
  for (let p = 0; p < pages; p += 1) root.appendChild(renderPage(p));
  document.body.appendChild(root);
  applyPageSize();

  const cleanup = () => {
    root.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);

  // Give the browser a frame to lay out every page before the dialog opens.
  requestAnimationFrame(() => {
    window.print();
    setTimeout(cleanup, 4000);
  });

  if (pages * g.perPage > 4000) {
    els.saveNote.textContent = `Printing ${pages} pages (${pages * g.perPage} cells) — this can take a moment.`;
  }
}

/* ------------------------------------------------------------------ wire */

function init() {
  const $ = (id) => document.getElementById(id);
  Object.assign(els, {
    rowsBody: $('rowsBody'), rowsTable: $('rowsTable'), rowSummary: $('rowSummary'),
    addRowBtn: $('addRowBtn'), csvBtn: $('csvBtn'), numberBtn: $('numberBtn'),
    sampleBtn: $('sampleBtn'), clearBtn: $('clearBtn'),
    csvDialog: $('csvDialog'), csvText: $('csvText'), csvApply: $('csvApply'), csvCancel: $('csvCancel'),
    numberDialog: $('numberDialog'), numApply: $('numApply'), numCancel: $('numCancel'),
    symHeight: $('symHeight'), symModule: $('symModule'), symHr: $('symHr'), symQuiet: $('symQuiet'),
    symFit: $('symFit'), symNote: $('symNote'),
    sheetPage: $('sheetPage'), sheetPreset: $('sheetPreset'), sheetLw: $('sheetLw'), sheetLh: $('sheetLh'),
    sheetMt: $('sheetMt'), sheetMl: $('sheetMl'), sheetGx: $('sheetGx'), sheetGy: $('sheetGy'),
    sheetCols: $('sheetCols'), sheetSkip: $('sheetSkip'), sheetBorder: $('sheetBorder'), sheetCut: $('sheetCut'),
    exportBtn: $('exportBtn'), importBtn: $('importBtn'), importFile: $('importFile'),
    csvOutBtn: $('csvOutBtn'), linkBtn: $('linkBtn'), saveNote: $('saveNote'),
    sheetHost: $('sheetHost'), pageInfo: $('pageInfo'), sheetMeta: $('sheetMeta'),
    prevPage: $('prevPage'), nextPage: $('nextPage'), zoom: $('zoom'), printBtn: $('printBtn'),
    warnings: $('warnings'), themeBtn: $('themeBtn'),
  });

  // rows: delegated editing
  els.rowsBody.addEventListener('input', (e) => {
    const input = e.target.closest('input[data-k]');
    if (!input) return;
    const idx = Number(input.dataset.idx);
    const key = input.dataset.k;
    const row = state.rows[idx];
    if (!row) return;
    if (key === 'copies') row.copies = clamp(Math.round(Number(input.value) || 1), 1, 500);
    else row[key] = input.value;
    const tr = input.closest('tr');
    if (key === 'value') tr.classList.toggle('bad', input.value.trim() !== '' && !validate(input.value).ok);
    scheduleRender();
    scheduleSave();
  });

  els.rowsBody.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-del]');
    if (!btn) return;
    const idx = Number(btn.dataset.del);
    state.rows.splice(idx, 1);
    if (!state.rows.length) state.rows.push({ value: '', copies: 1, caption: '' });
    commitRowsFromDom();
  });

  els.addRowBtn.addEventListener('click', () => {
    state.rows.push({ value: '', copies: 1, caption: '' });
    commitRowsFromDom();
    const inputs = els.rowsBody.querySelectorAll('input[data-k="value"]');
    inputs[inputs.length - 1]?.focus();
  });

  els.sampleBtn.addEventListener('click', () => {
    state.rows = SAMPLE.map((r) => ({ ...r }));
    commitRowsFromDom();
  });

  els.clearBtn.addEventListener('click', () => {
    state.rows = [{ value: '', copies: 1, caption: '' }];
    commitRowsFromDom();
  });

  // CSV import
  els.csvBtn.addEventListener('click', () => {
    els.csvDialog.hidden = !els.csvDialog.hidden;
    if (!els.csvDialog.hidden) els.csvText.focus();
  });
  els.csvCancel.addEventListener('click', () => { els.csvDialog.hidden = true; });
  els.csvApply.addEventListener('click', () => {
    const rows = parseCsv(els.csvText.value);
    if (!rows.length) return;
    const keepEmpty = state.rows.length === 1 && !state.rows[0].value;
    state.rows = keepEmpty ? rows : [...state.rows, ...rows];
    els.csvDialog.hidden = true;
    els.csvText.value = '';
    commitRowsFromDom();
  });

  // numbering
  els.numberBtn.addEventListener('click', () => {
    els.numberDialog.hidden = !els.numberDialog.hidden;
  });
  els.numCancel.addEventListener('click', () => { els.numberDialog.hidden = true; });
  els.numApply.addEventListener('click', () => {
    const prefix = $('numPrefix').value;
    const start = Number($('numStart').value) || 0;
    const count = clamp(Number($('numCount').value) || 1, 1, 500);
    const step = Math.max(1, Number($('numStep').value) || 1);
    const digits = clamp(Number($('numDigits').value) || 1, 1, 10);
    const copies = clamp(Number($('numCopies').value) || 1, 1, 500);
    const made = [];
    for (let i = 0; i < count; i += 1) {
      const n = start + i * step;
      made.push({ value: `${prefix}${String(n).padStart(digits, '0')}`, copies, caption: '' });
    }
    const keepEmpty = state.rows.length === 1 && !state.rows[0].value;
    state.rows = keepEmpty ? made : [...state.rows, ...made];
    els.numberDialog.hidden = true;
    commitRowsFromDom();
  });

  // symbol + sheet inputs
  const bindNumber = (el, path, min, max) => {
    el.addEventListener('input', () => {
      const v = Number(el.value);
      if (!Number.isFinite(v)) return;
      const [group, key] = path.split('.');
      state[group][key] = clamp(v, min, max);
      scheduleRender();
      scheduleSave();
    });
  };
  bindNumber(els.symHeight, 'sym.height', 4, 40);
  bindNumber(els.symModule, 'sym.module', MIN_MODULE_MM, 0.6);
  bindNumber(els.symQuiet, 'sym.quiet', 10, 30);
  bindNumber(els.sheetLw, 'sheet.lw', 15, 200);
  bindNumber(els.sheetLh, 'sheet.lh', 10, 150);
  bindNumber(els.sheetMt, 'sheet.mt', 0, 60);
  bindNumber(els.sheetMl, 'sheet.ml', 0, 60);
  bindNumber(els.sheetGx, 'sheet.gx', 0, 20);
  bindNumber(els.sheetGy, 'sheet.gy', 0, 20);
  bindNumber(els.sheetCols, 'sheet.cols', 0, 12);
  bindNumber(els.sheetSkip, 'sheet.skip', 0, 200);

  els.symHr.addEventListener('change', () => { state.sym.hr = els.symHr.value; scheduleRender(); scheduleSave(); });
  els.symFit.addEventListener('change', () => { state.sym.fit = els.symFit.checked; scheduleRender(); scheduleSave(); });

  els.sheetPage.addEventListener('change', () => {
    state.sheet.page = els.sheetPage.value;
    state.sheet.preset = 'custom';
    els.sheetPreset.value = 'custom';
    scheduleRender(); scheduleSave();
  });

  els.sheetPreset.addEventListener('change', () => {
    const preset = PRESETS[els.sheetPreset.value];
    if (!preset) { state.sheet.preset = 'custom'; return; }
    Object.assign(state.sheet, preset, { preset: els.sheetPreset.value, cols: 0, skip: state.sheet.skip });
    syncControls();
    scheduleRender(); scheduleSave();
  });

  els.sheetBorder.addEventListener('change', () => { state.sheet.border = els.sheetBorder.checked; scheduleRender(); scheduleSave(); });
  els.sheetCut.addEventListener('change', () => { state.sheet.cut = els.sheetCut.checked; scheduleRender(); scheduleSave(); });

  // nav + zoom
  els.prevPage.addEventListener('click', () => {
    const { pages } = paginate();
    currentPage = (currentPage - 1 + pages) % pages;
    renderPreview();
  });
  els.nextPage.addEventListener('click', () => {
    const { pages } = paginate();
    currentPage = (currentPage + 1) % pages;
    renderPreview();
  });
  els.zoom.addEventListener('input', () => {
    state.zoom = Number(els.zoom.value);
    renderPreview();
    scheduleSave();
  });
  els.printBtn.addEventListener('click', printSheet);

  // project files
  els.exportBtn.addEventListener('click', () => {
    download(`label-loom-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify({ app: 'label-loom', version: 1, ...state }, null, 2), 'application/json');
  });
  els.importBtn.addEventListener('click', () => els.importFile.click());
  els.importFile.addEventListener('change', async () => {
    const file = els.importFile.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const merged = mergeState(defaultState(), data);
      state.rows = merged.rows;
      state.sym = merged.sym;
      state.sheet = merged.sheet;
      state.zoom = merged.zoom;
      syncControls();
      commitRowsFromDom();
      els.saveNote.textContent = `Imported ${file.name}`;
    } catch {
      els.saveNote.textContent = 'That file is not a Label Loom project.';
    }
    els.importFile.value = '';
  });
  els.csvOutBtn.addEventListener('click', () => download('label-loom-codes.csv', toCsv(), 'text/csv'));
  els.linkBtn.addEventListener('click', async () => {
    const payload = encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(state)))));
    const url = `${location.origin}${location.pathname}#s=${payload}`;
    try {
      await navigator.clipboard.writeText(url);
      els.saveNote.textContent = 'Share link copied — it carries the codes and settings, so only send it to people you trust with them.';
    } catch {
      els.saveNote.textContent = 'Copying was blocked; the link is in the address bar after saving.';
    }
    history.replaceState(null, '', url);
  });

  // theme
  const savedTheme = localStorage.getItem('label-loom/theme');
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  els.themeBtn.addEventListener('click', () => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('label-loom/theme', next); } catch { /* ignore */ }
    els.themeBtn.setAttribute('aria-pressed', String(next === 'dark'));
  });

  // keyboard: Ctrl/Cmd+P prints the sheet, Ctrl/Cmd+Enter adds a row
  window.addEventListener('keydown', (e) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); printSheet(); }
    else if (mod && e.key === 'Enter') { e.preventDefault(); els.addRowBtn.click(); }
  });

  renderRows();
  syncControls();
  renderPreview();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
