/**
 * code128.js — Code 128 symbol encoder (ISO/IEC 15417 Code Set B / C).
 *
 * Original implementation by MoneyArchive Lab, 2026. No third-party code.
 * The module patterns below are the standard's published symbol table.
 *
 * Public API (ES module):
 *   encode(text) -> { modules: Uint8Array, codewords: number[], bits: string }
 *   symbolWidthModules(text) -> number
 *   validate(text) -> { ok: boolean, reason?: string }
 */

// Symbol table: codeword value (0-105) → 11 modules, "1" = bar, "0" = space.
// 0-102 data/control codewords, 103 start A, 104 start B, 105 start C.
const PATTERNS = [
  '11011001100', '11001101100', '11001100110', '10010011000', '10010001100',
  '10001001100', '10011001000', '10011000100', '10001100100', '11001001000',
  '11001000100', '11000100100', '10110011100', '10011011100', '10011001110',
  '10111001100', '10011101100', '10011100110', '11001110010', '11001011100',
  '11001001110', '11011100100', '11001110100', '11101101110', '11101001100',
  '11100101100', '11100100110', '11101100100', '11100110100', '11100110010',
  '11011011000', '11011000110', '11000110110', '10100011000', '10001011000',
  '10001000110', '10110001000', '10001101000', '10001100010', '11010001000',
  '11000101000', '11000100010', '10110111000', '10110001110', '10001101110',
  '10111011000', '10111000110', '10001110110', '11101110110', '11010001110',
  '11000101110', '11011101000', '11011100010', '11011101110', '11101011000',
  '11101000110', '11100010110', '11101101000', '11101100010', '11100011010',
  '11101111010', '11001000010', '11110001010', '10100110000', '10100001100',
  '10010110000', '10010000110', '10000101100', '10000100110', '10110010000',
  '10110000100', '10011010000', '10011000010', '10000110100', '10000110010',
  '11000010010', '11001010000', '11110111010', '11000010100', '10001111010',
  '10100111100', '10010111100', '10010011110', '10111100100', '10011110100',
  '10011110010', '11110100100', '11110010100', '11110010010', '11011011110',
  '11011110110', '11110110110', '10101111000', '10100011110', '10001011110',
  '10111101000', '10111100010', '11110101000', '11110100010', '10111011110',
  '10111101110', '11101011110', '11110101110', '11010000100', '11010010000',
  '11010011100',
];

const STOP = '1100011101011'; // 13 modules, includes the two termination bars
const START_B = 104;
const START_C = 105;
const CODE_C = 99; // in set B, switches to set C
const CODE_B = 100; // in set C, switches back to set B

const MIN_ASCII = 32;
const MAX_ASCII = 126;

/** Code 128 can only carry printable ASCII (32-126) in set B. */
export function validate(text) {
  if (typeof text !== 'string' || text.length === 0) {
    return { ok: false, reason: 'Value is empty.' };
  }
  for (const ch of text) {
    const c = ch.codePointAt(0);
    if (c < MIN_ASCII || c > MAX_ASCII) {
      return {
        ok: false,
        reason: `Code 128 set B holds printable ASCII only — "${ch}" is outside it.`,
      };
    }
  }
  return { ok: true };
}

function isDigit(ch) {
  return ch >= '0' && ch <= '9';
}

function digitsAhead(text, i) {
  let n = 0;
  while (i + n < text.length && isDigit(text[i + n])) n += 1;
  return n;
}

/**
 * Build the codeword sequence: start, data, checksum.
 * Set B is used for text and set C for runs of 4+ digits (the usual
 * compaction rule); a run with an odd length starts with one digit in B.
 */
export function codewords(text) {
  const v = validate(text);
  if (!v.ok) throw new Error(v.reason);

  const out = [START_B];
  let set = 'B';
  let i = 0;

  while (i < text.length) {
    if (set === 'B') {
      const run = digitsAhead(text, i);
      if (run >= 4) {
        if (run % 2 === 1) {
          out.push(text.charCodeAt(i) - MIN_ASCII);
          i += 1;
        }
        out.push(CODE_C);
        set = 'C';
        continue;
      }
      out.push(text.charCodeAt(i) - MIN_ASCII);
      i += 1;
      continue;
    }

    // set C: two digits at a time
    if (i + 1 < text.length && isDigit(text[i]) && isDigit(text[i + 1])) {
      out.push(Number(text.slice(i, i + 2)));
      i += 2;
      continue;
    }
    out.push(CODE_B);
    set = 'B';
  }

  // Modulo-103 check symbol: start value plus every following codeword
  // weighted by its 1-based position among them.
  let sum = out[0];
  for (let k = 1; k < out.length; k += 1) sum += out[k] * k;
  out.push(sum % 103);

  return out;
}

/** Encode text into the module sequence, codewords and raw bits. */
export function encode(text) {
  const codes = codewords(text);
  let bits = '';
  for (const c of codes) bits += PATTERNS[c];
  bits += STOP;

  const modules = new Uint8Array(bits.length);
  for (let i = 0; i < bits.length; i += 1) modules[i] = bits.charCodeAt(i) === 49 ? 1 : 0;

  return { modules, codewords: codes, bits };
}

/** Width in modules of quiet zone + symbol, ready to scale to millimetres. */
export function widthModules(text, quietZone = 10) {
  return encode(text).modules.length + quietZone * 2;
}

/**
 * Horizontal runs of bars for rendering: [{x, w}] in modules.
 * Keeps SVG output small without drawing thousands of one-module rects.
 */
export function barRuns(text) {
  const { modules } = encode(text);
  const runs = [];
  let x = 0;
  while (x < modules.length) {
    if (modules[x] === 1) {
      let w = 1;
      while (x + w < modules.length && modules[x + w] === 1) w += 1;
      runs.push({ x, w });
      x += w;
    } else {
      x += 1;
    }
  }
  return { runs, width: modules.length };
}

export const CONSTANTS = { PATTERNS, STOP, START_B, START_C };
