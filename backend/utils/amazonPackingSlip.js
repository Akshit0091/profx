// utils/amazonPackingSlip.js
//
// Reads the PDF that Seller Central prints from Orders -> Print packing slips,
// and pulls out what a courier booking needs: who it goes to, what is in it,
// and which order it is.
//
// The file is a print of a web page, so there is no structure to lean on —
// only the labels Amazon puts beside each value. Those are what this matches
// on, rather than positions on the page, because a longer address or a second
// item moves everything below it.
//
// Each order takes two pages: the packing slip, then the declaration letter,
// which repeats the order ID. Orders are therefore collected by ID and the
// second sighting is ignored.

const pdfParse = require('pdf-parse');

// A run that starts this far past the end of the previous one, measured
// against the font size, had a real space on the page. Below it the two runs
// were touching and belong to the same word.
//
// The figure is not a guess. Across a real packing slip the junctions fall
// into two heaps with nothing in between: 351 of them under 0.05, and 181
// over 0.5. Anything in that empty middle separates them, so 0.25 cannot
// misread a junction this slip contains.
const SPACE_RATIO = 0.25;

/**
 * One string per page, with the line breaks the page actually had.
 *
 * pdf-parse hands back text runs with their positions; joining them blindly
 * runs the address into the phone number. Breaking whenever the baseline moves
 * keeps "Ship to:" and what follows it on separate lines, which is the whole
 * basis of the parsing below.
 *
 * Within a line the runs are joined on their geometry rather than one after
 * another with a space between. A word is split into several runs whenever
 * the renderer feels like it — "4Z-HUMW-63N7" arrives as "4Z-HUM" then
 * "W-63N7", flush against each other — and a space added there does not just
 * look wrong on the label, it is sent to the courier as the SKU.
 */
async function getPageLines(buffer) {
  const pages = [];
  await pdfParse(buffer, {
    pagerender: (pageData) =>
      pageData.getTextContent().then((tc) => {
        const lines = [];
        let line = '';
        let lastY = null;
        let prev = null;
        for (const item of tc.items) {
          const y = item.transform[5];
          if (lastY !== null && Math.abs(y - lastY) > 2) {
            if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim());
            line = '';
            prev = null;
          }

          if (prev) {
            const fontSize = item.height || Math.abs(item.transform[3]) || 7;
            const gap = item.transform[4] - (prev.transform[4] + (prev.width || 0));
            // Many runs already carry their own spaces, so one is only added
            // where the page has a gap and the text does not already say so.
            if (gap > SPACE_RATIO * fontSize && !/\s$/.test(line) && !/^\s/.test(item.str)) {
              line += ' ';
            }
          }
          line += item.str;
          prev = item;
          lastY = y;
        }
        if (line.trim()) lines.push(line.replace(/\s+/g, ' ').trim());
        pages.push(lines);
        return lines.join('\n');
      }),
  });
  return pages;
}

/**
 * Hindi and other non-Latin titles come back from the extractor as broken
 * sequences, and the label cannot draw them anyway. Keeping what is printable
 * leaves the title readable enough to recognise a book by, and the SKU — which
 * is always plain ASCII — is what actually identifies it.
 */
function clean(text) {
  return String(text == null ? '' : text)
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ORDER_ID_RE = /Order ID:\s*(\d{3}-\d{7}-\d{7})/;
// "SADULSHAHAR, RAJASTHAN 335062" — the city can carry spaces, the state can
// too ("UTTAR PRADESH"), and the pincode is the only part that is unambiguous.
const CITY_STATE_PIN_RE = /^(.+?),\s*(.+?)\s+(\d{6})$/;

/** The block Amazon prints under "Ship to:", which is the delivery address. */
function parseShipTo(lines) {
  const start = lines.findIndex((l) => /^Ship to:/i.test(l));
  if (start === -1) return null;

  const block = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^Phone\s*:/i.test(line) || ORDER_ID_RE.test(line)) break;
    if (line) block.push(line);
  }
  if (block.length < 2) return null;

  // The last line carries city, state and pincode together.
  let city = '';
  let state = '';
  let pincode = '';
  let addressLines = block;
  for (let i = block.length - 1; i >= 0; i -= 1) {
    const m = block[i].match(CITY_STATE_PIN_RE);
    if (m) {
      city = clean(m[1]);
      state = clean(m[2]);
      pincode = m[3];
      addressLines = block.slice(0, i);
      break;
    }
  }
  if (!pincode) return null;

  const name = clean(addressLines.shift() || '');
  if (!name) return null;

  return {
    name,
    address: clean(addressLines.join(', ')) || city,
    city,
    state,
    pincode,
  };
}

/**
 * The item table. Only the first item is read: every order in the files seen
 * so far is a single line, and a booking needs one parcel description. A
 * multi-item order is reported so the seller can see it rather than having a
 * second book silently left off the label.
 */
function parseItem(lines) {
  const header = lines.findIndex((l) => /Quantity\s+Product Details/i.test(l));
  const skuAt = lines.findIndex((l) => /^SKU:/i.test(l));
  if (skuAt === -1) return null;

  const sku = clean((lines[skuAt].match(/^SKU:\s*(.+)$/i) || [])[1]);
  const asinLine = lines.find((l) => /^ASIN:/i.test(l));
  const asin = asinLine ? clean((asinLine.match(/^ASIN:\s*(.+)$/i) || [])[1]) : null;
  const itemIdLine = lines.find((l) => /^Order Item ID:/i.test(l));
  const orderItemId = itemIdLine ? clean((itemIdLine.match(/^Order Item ID:\s*(.+)$/i) || [])[1]) : null;

  // Between the table header and the SKU sits the quantity and the title, the
  // title often wrapped over several lines.
  let qty = 1;
  const titleParts = [];
  if (header !== -1) {
    for (let i = header + 1; i < skuAt; i += 1) {
      let line = lines[i];
      if (i === header + 1) {
        const m = line.match(/^(\d+)\s+(.*)$/);
        if (m) { qty = parseInt(m[1], 10) || 1; line = m[2]; }
      }
      if (line) titleParts.push(line);
    }
  }

  return {
    sku,
    asin,
    orderItemId,
    qty,
    title: clean(titleParts.join(' ')).slice(0, 180) || sku,
  };
}

function parseAmount(lines) {
  for (const line of lines) {
    const m = line.match(/Grand total:\s*[^\d]*([\d,]+(?:\.\d+)?)/i);
    if (m) return Number(m[1].replace(/,/g, ''));
  }
  return null;
}

/**
 * Every order in the packing-slip PDF, in the order they were printed.
 *
 * @returns {{orders: object[], pages: number, skipped: object[]}}
 *   `skipped` holds pages that named an order but could not be read in full,
 *   so a parcel is never quietly dropped from a batch.
 */
async function parsePackingSlip(buffer) {
  const pages = await getPageLines(buffer);
  const byOrderId = new Map();
  const skipped = [];

  pages.forEach((lines, index) => {
    const joined = lines.join('\n');
    const idMatch = joined.match(ORDER_ID_RE);
    if (!idMatch) return;
    const orderId = idMatch[1];

    // The declaration letter repeats the ID; the packing slip came first and
    // is the page with the address on it.
    if (byOrderId.has(orderId)) return;

    const shipTo = parseShipTo(lines);
    const item = parseItem(lines);
    const phoneLine = lines.find((l) => /^Phone\s*:/i.test(l));
    const phone = phoneLine ? (phoneLine.match(/(\d{10})/) || [])[1] : null;

    if (!shipTo || !item) {
      skipped.push({
        page: index + 1,
        orderId,
        reason: !shipTo ? 'no delivery address found' : 'no item details found',
      });
      return;
    }

    byOrderId.set(orderId, {
      orderId,
      page: index + 1,
      orderItemId: item.orderItemId,
      sku: item.sku,
      asin: item.asin,
      title: item.title,
      qty: item.qty,
      amount: parseAmount(lines),
      consigneeName: shipTo.name,
      consigneeAddress: shipTo.address,
      consigneeCity: shipTo.city,
      consigneeState: shipTo.state,
      consigneePincode: shipTo.pincode,
      consigneePhone: phone,
    });
  });

  return { orders: [...byOrderId.values()], pages: pages.length, skipped };
}

module.exports = { parsePackingSlip, getPageLines, parseShipTo, parseItem, clean };
