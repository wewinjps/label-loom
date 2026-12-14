/**
 * Code 128 tests. Run: node tests/code128.test.mjs
 *
 * They check the encoder against the standard's symbol table and against an
 * independent decoder written here from the same table, so a wrong pattern,
 * check symbol or subset switch shows up as a failure rather than a symbol
 * that looks fine but will not scan.
 */
import { readFileSync } from 'node:fs';
import { encode, codewords, validate, widthModules, barRuns } from '../assets/code128.js';

const REF = JSON.parse(readFileSync(new URL('./code128-reference.json', import.meta.url), 'utf8'));

let pass = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) pass += 1;
  else failures.push(`${name}${detail ? ' — ' + detail : ''}`);
}

// 1. Reference table sanity (the symbol table the decoder below relies on)
check('reference table has 106 codewords', REF.codes.length === 106, String(REF.codes.length));
check('every reference pattern is 11 modules', REF.codes.every((b) => b.length === 11));
check('patterns are unique', new Set(REF.codes).size === 106);

// 2. Independent decoder from the reference table
const REF_INDEX = new Map();
REF.codes.forEach((bits, i) => REF_INDEX.set(bits, i));
const REF_STOP = REF.stop + '11';

function decode(bits) {
  if (!bits.endsWith(REF_STOP)) throw new Error('missing stop pattern');
  const body = bits.slice(0, bits.length - REF_STOP.length);
  if (body.length % 11 !== 0) throw new Error('body is not a whole number of codewords');
  const words = [];
  for (let i = 0; i < body.length; i += 11) {
    const chunk = body.slice(i, i + 11);
    if (!REF_INDEX.has(chunk)) throw new Error(`unknown codeword pattern ${chunk}`);
    words.push(REF_INDEX.get(chunk));
  }
  const start = words[0];
  if (start !== 103 && start !== 104 && start !== 105) throw new Error('bad start codeword');
  const data = words.slice(1, -1);
  const checkValue = words[words.length - 1];
  let sum = start;
  data.forEach((w, k) => { sum += w * (k + 1); });
  if (sum % 103 !== checkValue) throw new Error(`check symbol ${checkValue} != ${sum % 103}`);

  let set = start === 103 ? 'A' : start === 104 ? 'B' : 'C';
  let text = '';
  for (const w of data) {
    if (set === 'C') {
      if (w <= 99) text += String(w).padStart(2, '0');
      else if (w === 100) set = 'B';
      else if (w === 101) set = 'A';
      else throw new Error('unexpected codeword in set C');
      continue;
    }
    if (w <= 95) text += String.fromCharCode(w + 32);
    else if (w === 99) set = 'C';
    else if (w === 100) set = 'B';
    else if (w === 101) set = 'A';
    else if (w === 102) throw new Error('FNC1 not used by this encoder');
    else throw new Error(`unexpected codeword ${w}`);
  }
  return text;
}

// 3. Row of cases: plain text, digits, mixed, boundary ASCII
const cases = [
  'A',
  'SKU-0001',
  'SKU-0001/BLK/M',
  'Hello, World!',
  '123456789012',
  '1234',
  '12345',
  'ABC1234567890DEF',
  '~!@#$%^&*()_+[]{};:"|,.<>/?',
  '  leading and trailing  ',
  '0',
  '99',
  'AB12CD34EF56',
  '0123456789012345678901234567890123456789',
];

for (const text of cases) {
  const { bits, codewords: words } = encode(text);
  let decoded = null;
  try { decoded = decode(bits); } catch (e) { failures.push(`decode(${JSON.stringify(text)}) threw: ${e.message}`); }
  check(`round trip ${JSON.stringify(text)}`, decoded === text, `got ${JSON.stringify(decoded)}`);
  check(`width ${JSON.stringify(text)}`, bits.length === words.length * 11 + 13, `${bits.length}`);
  check(`widthModules ${JSON.stringify(text)}`,
    widthModules(text) === bits.length + 20, `${widthModules(text)} vs ${bits.length + 20}`);
  const { runs, width } = barRuns(text);
  check(`runs coverage ${JSON.stringify(text)}`,
    width === bits.length && runs.every(r1 => r1.x + r1.w <= width) &&
    runs.reduce((s, r) => s + r.w, 0) === (bits.match(/1/g) || []).length,
    `${runs.length} runs`);
}

// 4. Set-C compaction actually saves space on digit runs
check('set C compacts 12 digits',
  encode('123456789012').codewords.length < encode('abcdefghijkl').codewords.length,
  `${encode('123456789012').codewords.length} vs ${encode('abcdefghijkl').codewords.length}`);

// 5. Rejects what Code 128 set B cannot carry
check('rejects empty', validate('').ok === false);
check('rejects hangul', validate('한글').ok === false);
check('rejects emoji', validate('a🙂').ok === false);
check('accepts ascii', validate('ok-123').ok === true);
let threw = false;
try { codewords('한글'); } catch { threw = true; }
check('throws on non-ascii', threw);

// 6. Determinism
check('deterministic', encode('SKU-1').bits === encode('SKU-1').bits);

console.log(`code128: ${pass} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log('  FAIL', f);
  process.exit(1);
}
