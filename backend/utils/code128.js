// utils/code128.js
//
// Code 128 barcode encoding, as bar widths rather than pixels — the caller
// draws them, so the same encoder serves a PDF label and anything else.
//
// A courier label whose barcode will not scan is worse than no label: the
// parcel reaches the hub and stops there. So this is written against the
// specification rather than by eye, and the test alongside it decodes what it
// produces with ZXing — the same library the scan page uses — and checks the
// text that comes back is the text that went in.

// One row per symbol value, each digit the width of an element in modules,
// alternating bar, space, bar, space, bar, space.
const PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312',
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222',
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131',
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321',
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121',
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321',
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224',
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114',
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112',
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113',
  '114311', '411113', '411311', '113141', '114131', '311141', '411131',
  '211412', // 103 START A
  '211214', // 104 START B
  '211232', // 105 START C
];
const STOP = '2331112';

const START_B = 104;
const START_C = 105;
const CODE_B = 100; // switch to B from C
const CODE_C = 99;  // switch to C from B

/** How many digits run consecutively from `i`. */
function digitRun(text, i) {
  let n = 0;
  while (i + n < text.length && text[i + n] >= '0' && text[i + n] <= '9') n += 1;
  return n;
}

/**
 * Symbol values for `text`, switching between code sets the way the spec
 * recommends: C for even-length digit runs long enough to pay for the switch,
 * B for everything else. C packs two digits into one symbol, which on a 15
 * digit AWB is the difference between a barcode that fits the label and one
 * that has to be squeezed until a scanner struggles with it.
 */
function encodeValues(text) {
  const values = [];
  let mode = null;
  let i = 0;

  while (i < text.length) {
    const run = digitRun(text, i);
    // At the start, 4+ digits is worth starting in C; mid-string it takes 6,
    // because switching back out costs a symbol too.
    const wantC = run >= (i === 0 ? 4 : 6) || (i === 0 && run === text.length && run % 2 === 0);

    if (wantC && run >= 2) {
      // C only carries pairs, so an odd run spends its first digit in B.
      let take = run - (run % 2);
      if (mode === null) {
        if (run % 2) { values.push(START_B, text.charCodeAt(i) - 32); i += 1; take = run - 1 - ((run - 1) % 2); mode = 'B'; }
        else { values.push(START_C); mode = 'C'; }
      }
      if (mode === 'B') { values.push(CODE_C); mode = 'C'; }
      for (let k = 0; k < take; k += 2) {
        values.push(Number(text.substr(i + k, 2)));
      }
      i += take;
      continue;
    }

    if (mode === null) { values.push(START_B); mode = 'B'; }
    else if (mode === 'C') { values.push(CODE_B); mode = 'B'; }
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) throw new Error(`Code 128 B cannot encode ${JSON.stringify(text[i])}`);
    values.push(code - 32);
    i += 1;
  }

  if (!values.length) throw new Error('Nothing to encode');
  return values;
}

/**
 * Encodes `text` and returns the bars to draw.
 *
 * @returns {{ modules: number, bars: Array<{x: number, width: number}> }}
 *   `x` and `width` are in modules from the left edge; the caller scales a
 *   module to whatever width the label has room for.
 */
function code128(text) {
  const str = String(text == null ? '' : text);
  const values = encodeValues(str);

  // Checksum: the start value, plus each following value times its position.
  let sum = values[0];
  for (let i = 1; i < values.length; i += 1) sum += values[i] * i;
  values.push(sum % 103);

  const pattern = values.map((v) => PATTERNS[v]).join('') + STOP;

  const bars = [];
  let x = 0;
  for (let i = 0; i < pattern.length; i += 1) {
    const width = Number(pattern[i]);
    if (i % 2 === 0) bars.push({ x, width }); // even index = bar, odd = space
    x += width;
  }
  return { modules: x, bars };
}

module.exports = { code128, encodeValues, PATTERNS, STOP };
