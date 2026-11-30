// utils/shippingLabel.js
//
// Draws the shipping label for an Amazon order booked with Xpressbees, on the
// same branded A4 page the Meesho labels already print on: the courier block
// in the clear band in the middle of the artwork, the marketplace's own mark
// beside it, and the feature strip and thank-you below.
//
// The label is drawn here rather than taken from the courier, so everything on
// it — the AWB barcode included — has to be right. The barcode comes from
// utils/code128, which is checked against a real decoder; see its header.

const fs = require('fs');
const path = require('path');
const {
  PDFDocument, StandardFonts, rgb,
  PDFRawStream, decodePDFRawStream,
} = require('pdf-lib');
const { code128 } = require('./code128');
const amazonLogo = require('../assets/amazonLogo');

const TEMPLATE_PATH = path.join(__dirname, '..', 'assets', 'label-template.pdf');

// The courier block, in points. It fills the clear band of the branded page
// edge to edge: a narrow block centred in an A4 leaves a hand's width of empty
// paper either side, which reads as something half-finished rather than as a
// shipping label. Filling the width also buys room for the address and the
// order to sit side by side instead of in one long column.
const BLOCK_W = 539;   // 595pt page less a 28pt margin each side
const BLOCK_H = 390;
const PAD = 13;

const INK = rgb(0.04, 0.05, 0.08);
const MUTED = rgb(0.42, 0.45, 0.5);
const RULE = rgb(0.78, 0.8, 0.84);

/**
 * Helvetica can only draw what WinAnsi can encode, and these titles arrive
 * with Devanagari in them, which would throw mid-draw. The SKU barcode is what
 * actually identifies the book on the packing table, so the title is allowed
 * to lose characters rather than take the label down with it.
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

/** Cuts `text` to whatever fits `maxWidth`, with an ellipsis if it had to. */
function clip(text, font, size, maxWidth) {
  const str = safe(text);
  if (font.widthOfTextAtSize(str, size) <= maxWidth) return str;
  let lo = 0, hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (font.widthOfTextAtSize(str.slice(0, mid) + '...', size) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return str.slice(0, lo) + '...';
}

/** Greedy wrap into at most `maxLines` lines, the last one clipped. */
function wrap(text, font, size, maxWidth, maxLines) {
  const words = safe(text).split(' ').filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(next, size) <= maxWidth) { line = next; continue; }
    if (line) lines.push(line);
    line = word;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  if (lines.length === maxLines) lines[maxLines - 1] = clip(lines[maxLines - 1], font, size, maxWidth);
  return lines;
}

// ── template geometry ────────────────────────────────────────────────
// Ported from the label editor: the artwork's own blank band is measured
// rather than hard-coded, so a redesigned template still works.

function streamText(page) {
  const contents = page.node.Contents();
  if (!contents) return '';
  const parts = typeof contents.asArray === 'function'
    ? contents.asArray().map((ref) => page.node.context.lookup(ref))
    : [contents];
  let out = '';
  for (const part of parts) {
    if (part instanceof PDFRawStream) {
      try {
        const bytes = decodePDFRawStream(part).decode();
        let s = '';
        for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
        out += s;
      } catch (e) { /* unreadable stream, skip */ }
    }
  }
  return out;
}

function inkYs(txt, height) {
  const ys = [];
  let ty = 0;
  for (const raw of txt.split(/[\r\n]+/)) {
    const line = raw.trim();
    let m = /^q?\s*1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm$/.exec(line);
    if (m) { ty = parseFloat(m[2]); continue; }
    if (line === 'Q') { ty = 0; continue; }
    m = /^((?:-?[\d.]+\s+)+)(m|l|c|v|y|re)$/.exec(line);
    if (m) {
      const n = m[1].trim().split(/\s+/).map(Number);
      if (m[2] === 're') ys.push(n[1] + ty, n[1] + n[3] + ty);
      else for (let i = 1; i < n.length; i += 2) ys.push(n[i] + ty);
    }
  }
  let t;
  const re = /([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) Tm/g;
  while ((t = re.exec(txt))) ys.push(parseFloat(t[4]));
  const re2 = /(-?[\d.]+)\s+(-?[\d.]+)\s+Td/g;
  while ((t = re2.exec(txt))) ys.push(parseFloat(t[2]));
  return ys.filter((y) => y >= 0 && y <= height);
}

/** The tallest band of the artwork with nothing drawn in it. */
function findClearGap(page) {
  const { height } = page.getSize();
  const STEP = 2;
  const slots = new Array(Math.ceil(height / STEP)).fill(false);
  for (const y of inkYs(streamText(page), height)) {
    const i = Math.floor(y / STEP);
    for (let k = Math.max(0, i - 1); k <= Math.min(slots.length - 1, i + 1); k++) slots[k] = true;
  }
  let best = { start: 0, end: 0 };
  let run = -1;
  for (let i = 0; i <= slots.length; i++) {
    if (i < slots.length && !slots[i]) { if (run < 0) run = i; }
    else if (run >= 0) { if (i - run > best.end - best.start) best = { start: run, end: i }; run = -1; }
  }
  return { bottom: best.start * STEP, top: best.end * STEP };
}

// ── drawing ──────────────────────────────────────────────────────────

/**
 * A barcode with its text under it, centred in `width`.
 * Returns the height consumed.
 */
function drawBarcode(page, { text, x, y, width, height, fonts, caption = true, captionSize = 9, maxModule = 2.2 }) {
  const { modules, bars } = code128(text);
  // Fill the row, but stop widening past the point where it is simply wasting
  // label: 2.2pt is already more than twice the X-dimension a thermal label
  // uses. A module under half a point is too fine for a laser printer to hold,
  // and a barcode that cannot be read is worse than one that is ugly.
  const module = Math.min(width / modules, maxModule);
  if (module < 0.5) {
    throw new Error(`"${text}" needs ${modules} modules, which will not print legibly in ${width.toFixed(0)}pt`);
  }
  const barsW = modules * module;
  const left = x + (width - barsW) / 2;
  for (const b of bars) {
    page.drawRectangle({
      x: left + b.x * module,
      y,
      width: b.width * module,
      height,
      color: rgb(0, 0, 0),
    });
  }
  if (!caption) return height;
  const label = safe(text);
  const w = fonts.mono.widthOfTextAtSize(label, captionSize);
  page.drawText(label, {
    x: x + (width - w) / 2,
    y: y - captionSize - 2,
    size: captionSize,
    font: fonts.mono,
    color: INK,
  });
  return height + captionSize + 4;
}

function hexToRgb(hex) {
  const h = String(hex || '').replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n) || full.length !== 6) return INK;
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/**
 * The marketplace mark, drawn from its own path data.
 *
 * `y` is the top of the mark: SVG counts downwards, so that is where the
 * paths start from. Returns the height drawn, which the caller needs because
 * it follows from the width and the artwork's own proportions.
 */
function drawAmazonMark(page, { x, y, width }) {
  const scale = width / amazonLogo.viewBox.width;
  for (const p of amazonLogo.paths) {
    // dx/dy carry the offset of a letter the artwork reuses rather than
    // redraws. SVG counts y downwards, so a positive dy moves the copy down
    // the page, which is away from the PDF's own origin.
    page.drawSvgPath(p.d, {
      x: x + ((p.dx || 0) - amazonLogo.viewBox.x) * scale,
      y: y - ((p.dy || 0) + amazonLogo.viewBox.y) * scale,
      scale,
      color: hexToRgb(p.fill),
      borderWidth: 0,
    });
  }
  return amazonLogo.viewBox.height * scale;
}

/**
 * The courier block itself: everything a courier and a packer need, in the
 * order they need it — who it goes to, the AWB, which order it came from, and
 * where it comes back to if it cannot be delivered.
 */
function drawCourierBlock(page, { x, y, shipment, consigner, fonts }) {
  const W = BLOCK_W;
  const H = BLOCK_H;
  const left = x + PAD;
  const right = x + W - PAD;
  const innerW = W - PAD * 2;

  page.drawRectangle({ x, y, width: W, height: H, borderColor: INK, borderWidth: 1.2, color: rgb(1, 1, 1) });

  // Bands, top down, adding up to exactly the block height, so a long address
  // or book title can never push a later section off the label.
  const BANDS = { header: 56, body: 168, awb: 102, ret: 64 };
  let top = y + H;
  const rule = (atY, thickness = 0.8) => page.drawLine({
    start: { x, y: atY }, end: { x: x + W, y: atY }, thickness, color: INK,
  });
  const band = (h, ruled = true) => {
    const b = { top, bottom: top - h };
    top -= h;
    if (ruled) rule(top);
    return b;
  };
  const caption = (text, atX, atY) => page.drawText(text, {
    x: atX, y: atY, size: 7.5, font: fonts.bold, color: MUTED, characterSpacing: 1.3,
  });

  // ── header: who is carrying it, where it came from, what to collect ──
  const head = band(BANDS.header);

  // The courier is whoever is actually carrying the parcel, which is not
  // always the one this app books through: a parcel booked in a panel can go
  // out by India Post or Smart Express, and the label it was read from says
  // so. Falling back to Xpressbees is right for everything booked here and
  // for older rows recorded before the courier was kept.
  //
  // Clipped to the space before the marketplace mark, so a name longer than
  // any seen so far cannot run underneath it.
  // A parcel booked here went out through the courier this app books with, so
  // that name may stand in when the row does not carry one. A parcel booked
  // somewhere else can be with anybody -- India Post, DTDC, whoever the panel
  // offered that morning -- and printing "XPRESSBEES" on it is not a default,
  // it is a false statement on the document that travels with the parcel and
  // the first thing a sorter reads. Better to say nothing than the wrong name.
  const bookedHere = shipment.source !== 'imported';
  const courierName = safe(shipment.courier || (bookedHere ? 'XPRESSBEES' : '')).toUpperCase();
  const courierRoom = 251;
  page.drawText(clip(courierName, fonts.bold, 17, courierRoom), {
    x: left, y: head.top - 24, size: 17, font: fonts.bold, color: INK, characterSpacing: 0.8,
  });
  page.drawText(clip(safe(shipment.service || (bookedHere ? 'SURFACE' : '')), fonts.bold, 10, courierRoom), {
    x: left, y: head.top - 39, size: 10, font: fonts.bold, color: MUTED, characterSpacing: 2,
  });

  const prepaid = String(shipment.paymentType || 'prepaid').toLowerCase() !== 'cod';
  const badgeW = 132;
  const badgeH = 38;
  const badgeX = right - badgeW;
  const badgeY = head.top - 9 - badgeH;
  if (prepaid) {
    page.drawRectangle({ x: badgeX, y: badgeY, width: badgeW, height: badgeH, borderColor: INK, borderWidth: 1.2 });
    const t = 'PREPAID';
    page.drawText(t, {
      x: badgeX + (badgeW - fonts.bold.widthOfTextAtSize(t, 17)) / 2,
      y: badgeY + 12, size: 17, font: fonts.bold, color: INK, characterSpacing: 1.2,
    });
  } else {
    page.drawRectangle({ x: badgeX, y: badgeY, width: badgeW, height: badgeH, color: rgb(0, 0, 0) });
    const t = 'COD';
    const amount = `Collect Rs ${Number(shipment.collectAmount || 0).toFixed(0)}`;
    page.drawText(t, {
      x: badgeX + (badgeW - fonts.bold.widthOfTextAtSize(t, 16)) / 2,
      y: badgeY + 19, size: 16, font: fonts.bold, color: rgb(1, 1, 1),
    });
    page.drawText(amount, {
      x: badgeX + (badgeW - fonts.helv.widthOfTextAtSize(amount, 9)) / 2,
      y: badgeY + 6, size: 9, font: fonts.helv, color: rgb(1, 1, 1),
    });
  }

  // The marketplace mark sits beside the badge, so the two things a packer
  // checks first — which marketplace it is and what to collect — are in one
  // glance. The wordmark says "amazon" itself, so it needs no caption under it.
  const markW = 108;
  const markH = markW * (amazonLogo.viewBox.height / amazonLogo.viewBox.width);
  const markX = badgeX - 22 - markW;
  drawAmazonMark(page, {
    x: markX,
    y: badgeY + badgeH / 2 + markH / 2,   // centred on the badge beside it
    width: markW,
  });

  // ── body: address on the left, the order itself on the right ──
  const body = band(BANDS.body);
  const colGap = 22;
  const leftW = 286;
  const colX = left + leftW + colGap;
  const rightW = right - colX;
  page.drawLine({
    start: { x: colX - colGap / 2, y: body.bottom + 8 },
    end: { x: colX - colGap / 2, y: body.top - 8 },
    thickness: 0.8, color: RULE,
  });

  let ay = body.top - 13;
  caption('DELIVER TO', left, ay);
  ay -= 20;
  page.drawText(clip(shipment.consigneeName, fonts.bold, 16, leftW), { x: left, y: ay, size: 16, font: fonts.bold, color: INK });
  ay -= 16;
  for (const line of wrap(shipment.consigneeAddress, fonts.helv, 10, leftW, 3)) {
    page.drawText(line, { x: left, y: ay, size: 10, font: fonts.helv, color: INK });
    ay -= 12;
  }
  page.drawText(clip(`${safe(shipment.consigneeCity)}, ${safe(shipment.consigneeState)}`, fonts.helv, 10, leftW), { x: left, y: ay, size: 10, font: fonts.helv, color: INK });
  ay -= 22;
  page.drawText(safe(shipment.consigneePincode), { x: left, y: ay, size: 19, font: fonts.bold, color: INK, characterSpacing: 1.2 });
  ay -= 16;
  page.drawText(`Ph: ${safe(shipment.consigneePhone)}`, { x: left, y: ay, size: 10, font: fonts.helv, color: INK });

  let ry = body.top - 13;
  caption('ORDER', colX, ry);
  ry -= 16;
  page.drawText(clip(shipment.orderId, fonts.bold, 12, rightW), { x: colX, y: ry, size: 12, font: fonts.bold, color: INK });
  ry -= 13;
  const meta = [
    shipment.date,
    `${(Number(shipment.weightGrams || 0) / 1000).toFixed(2)} kg`,
    `${shipment.qty} pc`,
  ].filter(Boolean).join('  -  ');
  page.drawText(safe(meta), { x: colX, y: ry, size: 9, font: fonts.helv, color: MUTED });
  ry -= 20;

  caption('CONTENTS', colX, ry);
  ry -= 14;
  for (const line of wrap(`${shipment.qty} x ${shipment.title || shipment.sku}`, fonts.helv, 9, rightW, 2)) {
    page.drawText(line, { x: colX, y: ry, size: 9, font: fonts.helv, color: INK });
    ry -= 11;
  }
  // The SKU still has to be readable off the label even though the barcode
  // below now carries the order instead, or the packer has nothing to check
  // against the shelf.
  if (shipment.sku) {
    page.drawText(clip(`SKU: ${shipment.sku}`, fonts.bold, 9, rightW), {
      x: colX, y: ry, size: 9, font: fonts.bold, color: INK,
    });
  }

  // The order is what gets looked up when a parcel is queried, so it is the
  // one worth scanning here. It is long, so it takes the full column width.
  drawBarcode(page, {
    text: shipment.orderId, x: colX, y: body.bottom + 20, width: rightW, height: 20,
    fonts, captionSize: 7.5,
  });

  // ── the AWB, the one thing on this label a machine has to read ──
  const awb = band(BANDS.awb);
  caption('AWB', left, awb.top - 13);
  drawBarcode(page, {
    text: shipment.awb, x: left, y: awb.bottom + 22, width: innerW, height: 50,
    fonts, captionSize: 13, maxModule: 4,
  });

  // ── where it comes back to ──
  const ret = band(BANDS.ret, false);
  let by = ret.top - 14;
  caption('IF UNDELIVERED, RETURN TO', left, by);
  by -= 14;
  page.drawText(clip(consigner.name, fonts.bold, 10, innerW), { x: left, y: by, size: 10, font: fonts.bold, color: INK });
  by -= 12;
  page.drawText(clip(consigner.address, fonts.helv, 9, innerW), { x: left, y: by, size: 9, font: fonts.helv, color: MUTED });
  by -= 11;
  page.drawText(clip(`Ph: ${consigner.phone}${consigner.email ? `  -  ${consigner.email}` : ''}`, fonts.helv, 9, innerW), {
    x: left, y: by, size: 9, font: fonts.helv, color: MUTED,
  });
}

/**
 * One branded A4 page per shipment.
 *
 * @param {object[]} shipments  booked orders: awb, orderId, courier, sku, title, qty,
 *                              weightGrams, consignee*, paymentType, service
 * @param {object}   consigner  the return address
 * @returns {Promise<Uint8Array>} the PDF
 */
async function buildLabelSheet(shipments, consigner, opts = {}) {
  if (!Array.isArray(shipments) || !shipments.length) {
    throw new Error('No shipments to draw labels for');
  }

  const out = await PDFDocument.create();
  const fonts = {
    helv: await out.embedFont(StandardFonts.Helvetica),
    bold: await out.embedFont(StandardFonts.HelveticaBold),
    mono: await out.embedFont(StandardFonts.Courier),
  };

  const tplDoc = await PDFDocument.load(fs.readFileSync(opts.templatePath || TEMPLATE_PATH), { ignoreEncryption: true });
  const tplPage = tplDoc.getPage(0);
  const { width: PW, height: PH } = tplPage.getSize();
  const gap = findClearGap(tplPage);
  if (gap.top - gap.bottom < BLOCK_H) {
    throw new Error('The branding template has no clear space tall enough for a label.');
  }
  const [tpl] = await out.embedPages([tplPage]);

  for (const shipment of shipments) {
    const page = out.addPage([PW, PH]);
    page.drawRectangle({ x: 0, y: 0, width: PW, height: PH, color: rgb(1, 1, 1) });
    page.drawPage(tpl, { x: 0, y: 0, width: PW, height: PH });
    drawCourierBlock(page, {
      x: (PW - BLOCK_W) / 2,
      y: gap.top - BLOCK_H - 4,
      shipment,
      consigner,
      fonts,
    });
  }

  return out.save();
}

module.exports = {
  buildLabelSheet, drawCourierBlock, findClearGap, safe, clip, wrap,
  BLOCK_W, BLOCK_H, TEMPLATE_PATH,
};
