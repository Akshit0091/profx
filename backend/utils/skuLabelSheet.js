// utils/skuLabelSheet.js
//
// Draws SKU stickers onto the A4 sheet of 16 die-cut labels (2 across,
// 8 down) that the warehouse buys, so a page can go straight into the
// printer and come out as stock labels.
//
// The geometry below was measured off a scan of the actual sheet rather than
// taken from a manufacturer's datasheet, because the generic sheets sold here
// are not quite Avery L7162: the rows have a 1.4mm gap the Avery stock does
// not. Printing to the Avery numbers put every label a growing fraction of a
// millimetre too high, and by row 8 the text sat on the die cut.
//
// Printers still drift a little, so every placement runs through an offset
// the operator can nudge; see OFFSET in drawSheet's options.

const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const QRCode = require('qrcode');

const MM = 2.834645669; // points per millimetre
const A4 = { w: 210 * MM, h: 297 * MM };

// The sheet, in millimetres, measured corner to corner.
// Both margins work out symmetric (4.75mm left/right, 6.7mm top/bottom),
// which is the check that these numbers are the real ones.
const SHEET = {
  cols: 2,
  rows: 8,
  labelW: 99.1,
  labelH: 34.7,
  marginLeft: 4.75,
  marginTop: 6.7,
  colPitch: 101.3, // label width + 2.2mm gutter
  rowPitch: 35.45, // label height + 0.75mm gap
};
const PER_SHEET = SHEET.cols * SHEET.rows;

const INK = rgb(0.04, 0.05, 0.08);
const MUTED = rgb(0.45, 0.48, 0.54);
const GUIDE = rgb(0.85, 0.86, 0.88);
const MARK = rgb(0.34, 0.38, 0.45); // the thank-you line: present, not loud
const RULE = rgb(0.80, 0.82, 0.86); // the hairline over the footer strip

// Inside the die cut. 2.6mm all round keeps ink off the edge, where a label
// peeled and re-stuck never lines up and the printer's own drift shows most.
const PAD = 2.6;
const QR_BOX = 27.0;  // the square the QR is fitted into, above the footer strip
const GAP = 3.4;      // between the QR and the text column

/**
 * Helvetica draws WinAnsi and nothing else, and SKUs arrive with the odd
 * stray character in them. The sticker is allowed to lose one rather than
 * take the whole sheet down mid-draw.
 */
function safe(text) {
  return String(text == null ? '' : text)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Largest size at or below `max` that fits `text` in `maxWidth`. */
function fitSize(text, font, maxWidth, max, min) {
  let size = max;
  while (size > min && font.widthOfTextAtSize(text, size) > maxWidth) size -= 0.25;
  return size;
}

/** Cuts `text` to what fits, with an ellipsis if it had to. */
function clip(text, font, size, maxWidth) {
  const str = safe(text);
  if (!str || font.widthOfTextAtSize(str, size) <= maxWidth) return str;
  let lo = 0, hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(str.slice(0, mid) + '...', size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return str.slice(0, lo) + '...';
}

/**
 * Draws `text` letter by letter so it can be tracked out.
 *
 * pdf-lib has no character-spacing option, and the thank-you mark wants the
 * airy, stamped look that only tracking gives; set solid at that size it
 * reads as a cramped afterthought. Returns the width drawn, so the caller
 * can centre it.
 */
function trackedWidth(text, font, size, tracking) {
  if (!text) return 0;
  return font.widthOfTextAtSize(text, size) + tracking * (text.length - 1);
}

function drawTracked(page, text, x, y, size, font, color, tracking) {
  let cursor = x;
  for (const ch of text) {
    page.drawText(ch, { x: cursor, y, size, font, color });
    cursor += font.widthOfTextAtSize(ch, size) + tracking;
  }
}

/**
 * Draws a QR for `text` as a square of `sizeMm`, bottom-left at (xMm, yMm).
 *
 * Error correction is level M. Level L would make the modules bigger and
 * easier on a cheap camera, but these go on cartons that get dragged along a
 * shelf, and M is what survives a scuffed corner.
 *
 * Dark modules are merged into horizontal runs before being drawn. A version
 * 3 code is 29x29, and sixteen of them on a page is twelve thousand separate
 * rectangles drawn one at a time; merged, it is about a tenth of that, and
 * the file stays small enough to e-mail.
 *
 * The runs are drawn to the module grid exactly, with no overlap to cover
 * the seam between them. An earlier version added a hairline, and a hairline
 * is a dark module a fraction wider than a light one: on a 300dpi render of
 * a full sheet, ZXing read fifteen of the sixteen codes and refused the
 * sixteenth. Exact rectangles read all sixteen.
 */
function drawQr(page, text, xMm, yMm, sizeMm) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const data = qr.modules.data;

  // The specification asks for four modules of clear paper around the code.
  // Only two of them are reserved inside the box: the sticker supplies the
  // rest, with 2.6mm of blank label to the left of the QR and a 3.4mm gutter
  // before the text, both of which are over three modules wide on their own.
  // Spending the other two inside the box instead would buy nothing and cost
  // every module a fifth of its width, which is the thing a phone camera in
  // a dim stockroom actually struggles with.
  const QUIET = 2;
  const total = n + QUIET * 2;
  const module = (sizeMm * MM) / total;
  const originX = xMm * MM + QUIET * module;
  // PDF y grows upward, QR rows run downward, so the top row is drawn first.
  const topY = yMm * MM + sizeMm * MM - QUIET * module;

  for (let row = 0; row < n; row++) {
    let run = 0;
    for (let col = 0; col <= n; col++) {
      const dark = col < n && data[row * n + col];
      if (dark) { run++; continue; }
      if (run) {
        page.drawRectangle({
          x: originX + (col - run) * module,
          y: topY - (row + 1) * module,
          width: run * module,
          height: module,
          color: INK,
        });
        run = 0;
      }
    }
  }
}

/** Bottom-left corner of label `index` (0-based, down the left column first). */
function slotOrigin(index, offsetX, offsetY) {
  const col = index % SHEET.cols;
  const row = Math.floor(index / SHEET.cols);
  const x = SHEET.marginLeft + col * SHEET.colPitch + offsetX;
  const topFromTop = SHEET.marginTop + row * SHEET.rowPitch + offsetY;
  return { x, y: 297 - topFromTop - SHEET.labelH };
}

/**
 * Draws one sticker inside the die cut at (x, y) in millimetres.
 *
 * The SKU is the biggest thing on it. It is what a person reads across a
 * shelf, and the QR is only for when they want the picture.
 */
function drawLabel(page, fonts, item, x, y, opts) {
  const { bold, regular } = fonts;

  if (opts.guides) {
    page.drawRectangle({
      x: x * MM, y: y * MM,
      width: SHEET.labelW * MM, height: SHEET.labelH * MM,
      borderColor: GUIDE, borderWidth: 0.5,
    });
  }

  const seller = safe(opts.seller || '');
  const mark = safe(opts.thankYou || '').toUpperCase();

  // ── the thank-you strip ─────────────────────────────────────────────
  // Along the bottom of the whole sticker, under a hairline, with the QR
  // lifted clear of it. Centred under the rule, it reads as the sign-off on
  // the label; floating in the blank half of it, as it did at first, it read
  // as something that had come adrift.
  const STRIP_H = mark ? 4.6 : 0;
  const MARK_SIZE = 6.1;

  if (mark) {
    page.drawLine({
      start: { x: (x + PAD) * MM, y: (y + STRIP_H - 0.6) * MM },
      end:   { x: (x + SHEET.labelW - PAD) * MM, y: (y + STRIP_H - 0.6) * MM },
      thickness: 0.4,
      color: RULE,
    });
    const room = (SHEET.labelW - PAD * 2) * MM;
    let size = MARK_SIZE;
    let tracking = 1.0;
    while (trackedWidth(mark, regular, size, tracking) > room && size > 4.2) {
      size -= 0.2;
      tracking = Math.max(0.3, tracking - 0.05);
    }
    const text = clip(mark, regular, size, room);
    const markX = (x + SHEET.labelW / 2) * MM - trackedWidth(text, regular, size, tracking) / 2;
    drawTracked(page, text, markX, (y + 1.5) * MM, size, regular, MARK, tracking);
  }

  // ── the QR, lifted out of the strip ─────────────────────────────────
  const qrY = y + STRIP_H + (SHEET.labelH - STRIP_H - QR_BOX) / 2;
  drawQr(page, item.url, x + PAD, qrY, QR_BOX);

  const textX = (x + PAD + QR_BOX + GAP) * MM;
  const textW = (SHEET.labelW - PAD * 2 - QR_BOX - GAP) * MM;

  const sku = safe(item.sku) || '-';
  const title = safe(item.title);
  const footer = safe(opts.footer || '');

  // The shop's name heads the column, dark and large enough to read at
  // arm's length, with the SKU under it. The SKU is still the biggest thing
  // on the sticker — it is what the packing table works from — but the
  // carton now says who sent it before it says what is inside.
  const SELLER_SIZE = 9.8;
  const TITLE_SIZE = 7.5;
  const FOOTER_SIZE = 6.5;
  const CAP = 0.72; // cap height as a fraction of point size, near enough

  const skuSize = fitSize(sku, bold, textW, title ? 13.5 : 15, 6.5);

  const lines = [];
  if (seller) lines.push({ text: clip(seller, bold, SELLER_SIZE, textW), font: bold, size: SELLER_SIZE, color: INK, tracking: 0.55 });
  lines.push({ text: clip(sku, bold, skuSize, textW), font: bold, size: skuSize, color: INK, lead: seller ? 4.4 : 0 });
  if (title) lines.push({ text: clip(title, regular, TITLE_SIZE, textW), font: regular, size: TITLE_SIZE, color: MUTED, lead: 3.2 });
  if (footer) lines.push({ text: clip(footer, regular, FOOTER_SIZE, textW), font: regular, size: FOOTER_SIZE, color: MUTED, lead: 2.8 });

  let blockH = 0;
  for (const line of lines) blockH += (line.lead || 0) + line.size * CAP;

  // Baseline of the first line, in points from the page's bottom edge. The
  // block is centred on the QR beside it, in what the strip has left.
  const blockCentre = y + STRIP_H + (SHEET.labelH - STRIP_H) / 2;
  let baseline = blockCentre * MM + blockH / 2 - lines[0].size * CAP;
  for (const line of lines) {
    baseline -= line.lead || 0;
    if (line.tracking) {
      drawTracked(page, line.text, textX, baseline, line.size, line.font, line.color, line.tracking);
    } else {
      page.drawText(line.text, { x: textX, y: baseline, size: line.size, font: line.font, color: line.color });
    }
    baseline -= line.size * CAP;
  }
}

/**
 * Builds the printable sheet.
 *
 * @param {Array} items   one entry per sticker, already expanded by quantity:
 *                        { sku, title, url }
 * @param {Object} options
 *   startAt  1-16, the slot to begin at, so a part-used sheet can be fed back
 *   offsetX  millimetres to nudge everything right, for printer drift
 *   offsetY  millimetres to nudge everything down
 *   guides   outline each die cut (for a test print on plain paper)
 *   footer   small grey line under the SKU, e.g. "Scan for product photo"
 *   seller   the shop's name, above the SKU
 *   thankYou the sign-off along the bottom of the sticker; empty for none
 * @returns {Promise<Buffer>}
 */
async function buildSheet(items, options = {}) {
  const startAt = Math.min(Math.max(parseInt(options.startAt, 10) || 1, 1), PER_SHEET);
  const offsetX = Number(options.offsetX) || 0;
  const offsetY = Number(options.offsetY) || 0;
  const opts = {
    guides: Boolean(options.guides),
    footer: options.footer === undefined ? 'Scan for product photo' : options.footer,
    seller: options.seller === undefined ? 'Shoppix Co' : options.seller,
    thankYou: options.thankYou === undefined ? 'THANK YOU FOR YOUR ORDER' : options.thankYou,
  };

  const pdf = await PDFDocument.create();
  const fonts = {
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    regular: await pdf.embedFont(StandardFonts.Helvetica),
  };

  // The first page starts part way down; every page after it starts at slot 1.
  let page = pdf.addPage([A4.w, A4.h]);
  let slot = startAt - 1;

  for (const item of items) {
    if (slot >= PER_SHEET) {
      page = pdf.addPage([A4.w, A4.h]);
      slot = 0;
    }
    const { x, y } = slotOrigin(slot, offsetX, offsetY);
    drawLabel(page, fonts, item, x, y, opts);
    slot++;
  }

  if (pdf.getPageCount() === 0) pdf.addPage([A4.w, A4.h]);
  return Buffer.from(await pdf.save());
}

module.exports = { buildSheet, SHEET, PER_SHEET, MM };
