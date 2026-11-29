// utils/awbImport.js
//
// Reads an order export from the Xpressbees panel and pulls out the pairing
// it alone knows: our order id, and the AWB the courier gave it.
//
// This exists because the franchise API cannot answer the question. Every
// documented endpoint either takes an AWB as input (track, cancel, pickup) or
// returns one with no order id beside it (ndr). A booking that is refused as
// a duplicate returns nothing at all. The panel's export is the only place
// the two numbers sit in the same row.
//
// Columns are found by what the values look like, not by what the headers are
// called. An export's column names are not a published interface — they can
// be renamed, translated, or reordered between versions of a panel nobody
// here controls — whereas an Amazon order id and a courier AWB each have a
// shape that is hard to mistake for anything else in the same file.

const XLSX = require('xlsx');

// 402-3047406-7489124 — three groups, fixed widths. Nothing else in a courier
// export looks like this.
const ORDER_ID = /^\d{3}-\d{7}-\d{7}$/;

// Xpressbees AWBs run to fourteen digits. The floor of eleven keeps ten-digit
// phone numbers and six-digit pincodes out, which are the only other long
// runs of digits in one of these files.
const AWB = /^\d{11,16}$/;

function cell(value) {
  if (value == null) return '';
  // A spreadsheet will happily store an AWB as a float and hand it back in
  // exponential notation; asking for the integer form avoids "1.47322e+13".
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : String(value);
  return String(value).trim();
}

/**
 * The column that holds the most values of a given shape.
 *
 * Scoring every column and taking the best one, rather than the first column
 * with a single hit, means a stray order id quoted in a remarks field cannot
 * win against the actual order id column.
 */
function bestColumn(rows, test) {
  const score = new Map();
  for (const row of rows) {
    for (let i = 0; i < row.length; i += 1) {
      if (test(cell(row[i]))) score.set(i, (score.get(i) || 0) + 1);
    }
  }
  let best = -1;
  let hits = 0;
  for (const [index, count] of score) {
    if (count > hits) { best = index; hits = count; }
  }
  return { index: best, hits };
}

/**
 * Order id and AWB pairs from a panel export.
 *
 * @param {Buffer} buffer  the uploaded .csv or .xlsx
 * @returns {{pairs: Array<{orderId: string, awb: string}>, rowsRead: number,
 *            orderColumn: number, awbColumn: number, skipped: number}}
 */
function parseAwbExport(buffer) {
  let book;
  try {
    book = XLSX.read(buffer, { type: 'buffer' });
  } catch (err) {
    throw new Error('That file could not be read as a CSV or Excel export.');
  }

  const sheetName = book.SheetNames[0];
  if (!sheetName) throw new Error('That file has no sheets in it.');

  // header:1 gives plain rows, so a header line is just another row that
  // happens to match nothing. No guessing where the data starts.
  const rows = XLSX.utils.sheet_to_json(book.Sheets[sheetName], {
    header: 1, raw: true, defval: '',
  });
  if (!rows.length) throw new Error('That file is empty.');

  const order = bestColumn(rows, (v) => ORDER_ID.test(v));
  const awb = bestColumn(rows, (v) => AWB.test(v));

  if (order.index < 0) {
    throw new Error('No column of Amazon order ids (like 402-3047406-7489124) was found in that file.');
  }
  if (awb.index < 0) {
    throw new Error('No column of AWB numbers was found in that file.');
  }

  const pairs = [];
  const seen = new Set();
  let skipped = 0;

  for (const row of rows) {
    const orderId = cell(row[order.index]);
    const awbNumber = cell(row[awb.index]);
    if (!ORDER_ID.test(orderId) || !AWB.test(awbNumber)) continue;

    // An export can list one order twice — a cancelled booking and its
    // replacement, say. The first row wins and the rest are reported, because
    // silently taking the last AWB would put the wrong number on a label.
    if (seen.has(orderId)) { skipped += 1; continue; }
    seen.add(orderId);
    pairs.push({ orderId, awb: awbNumber });
  }

  return {
    pairs,
    rowsRead: rows.length,
    orderColumn: order.index,
    awbColumn: awb.index,
    skipped,
  };
}

module.exports = { parseAwbExport, ORDER_ID, AWB };
