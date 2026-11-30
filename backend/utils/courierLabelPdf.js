// utils/courierLabelPdf.js
//
// Reads a courier's own label PDF — the file an aggregator hands back once a
// parcel is booked — and pulls out the three things only it knows: our order
// id, the AWB the courier allotted, and which courier is actually carrying it.
//
// This is the third way an AWB can reach this app, and the one that needs no
// spreadsheet. A booking made outside ProfX leaves nothing behind in the
// franchise API (see awbImport.js), but it does leave the label, and the label
// has to carry the AWB legibly or the parcel could not travel.
//
// Which values are read is decided by their shape, not by where they sit. These
// labels come from whichever panel the seller used that day, so the 4x4 India
// Post form and the A5 Smart Express form put the same facts in completely
// different places; what they have in common is that an Amazon order id and a
// courier AWB each look like nothing else on the page.
//
// Position is used for one thing only: telling apart several labels printed to
// one sheet. Each order found is an anchor, and the rest of the sheet is shared
// out between them by proximity, so a four-up page is read as four parcels
// rather than one confused heap.
//
// The AWB is the value that must never be guessed. A wrong one sends a parcel
// to the wrong address, so it is taken only where the label effectively states
// it — see findAwb — and a page that fits none of those rules is reported.

const { getPageLineBoxes, clean } = require('./amazonPackingSlip');

// The Amazon order id, however the panel chose to write it on the label:
//
//   Order Id #SPX40201854582957110      no dashes, SPX glued on the front
//   Ref. No: SPX-405-5883487-5373116    dashed, SPX as its own group
//
// The boundaries either side are what keep this off a barcode payload. A
// courier's barcode is a long digit run that happily contains seventeen
// consecutive digits, so a match is only accepted when it is not butted up
// against another alphanumeric.
const ORDER_ID_RE = /(?:^|[^A-Za-z0-9])(?:SPX[-_ ]?)?(\d{3})[-_ ]?(\d{7})[-_ ]?(\d{7})(?![A-Za-z0-9])/g;

// "AWB No: MS670181915IN", "Waybill #1234567890", "Docket No - 7D148909014".
const AWB_LABELLED = new RegExp(
  '\\b(?:awb|a\\.w\\.b\\.?|air\\s*way\\s*bill|way\\s*bill|waybill|docket|consignment|tracking)'
  + '\\s*(?:no\\.?|number|#)?\\s*[:#\\-]?\\s*'
  + '([A-Za-z0-9][A-Za-z0-9-]{6,24})\\b',
  'i',
);

// An international postal article number: two letters, nine digits, then the
// country. Unambiguous enough to stand on its own if the caption ever changes.
const POSTAL_AWB = /\b([A-Z]{2}\d{9}[A-Z]{2})\b/;

// Candidate AWBs, for the barcode-prefix rule below.
const TOKEN_RE = /[A-Za-z0-9]{6,30}/g;

// Some panels simply say who is carrying it. When a label states it outright
// that is the best answer available, better than inferring it from branding.
const PARTNER_CAPTION = new RegExp(
  '^(?:courier(?:\\s*(?:name|partner))?|carrier|shipping\\s*partner'
  + '|service\\s*provider|logistics\\s*partner|transporter)'
  + '\\s*[:\\-]\\s*(.{2,40})$',
  'i',
);

/**
 * Which courier the label says is carrying the parcel.
 *
 * Matched against the page's own words rather than taken from configuration,
 * because the whole point of reading this file is that the parcel was booked
 * somewhere this app did not choose the courier.
 */
const COURIERS = [
  [/india\s*post|speed\s*post|department\s+of\s+posts/i, 'India Post'],
  [/smart\s*express/i, 'Smart Express'],
  [/xpress\s*bees|xpressbees/i, 'Xpressbees'],
  [/delhivery/i, 'Delhivery'],
  [/\bdtdc\b/i, 'DTDC'],
  [/blue\s*dart/i, 'Blue Dart'],
  [/\bekart\b/i, 'Ekart'],
  [/shadowfax/i, 'Shadowfax'],
  [/ecom\s*express/i, 'Ecom Express'],
  [/amazon\s+(?:shipping|transportation)/i, 'Amazon Shipping'],
  [/professional\s*couriers?/i, 'Professional Couriers'],
  [/\btrackon\b/i, 'Trackon'],
  [/\bgati\b/i, 'Gati'],
  [/safe\s*express/i, 'Safexpress'],
  [/shiprocket/i, 'Shiprocket'],
  [/\bxpdel\b/i, 'XpressDel'],
  [/\bshypmax\b/i, 'Shypmax'],
];

/**
 * Who the label says is carrying the parcel.
 *
 * `partner` is what the label actually said, kept verbatim, because that is
 * the thing being asked for and it is not this app's place to improve on it.
 * `courier` is that reduced to a name this app recognises, which is what a
 * reprint can be headed with; when nothing is recognised it stays null rather
 * than being guessed, and the import reports the page so the name can be added.
 *
 * A stated caption wins. Failing that, the branding line is found by how much
 * of it the courier's name takes up: "INDIA POST PARCEL DOMESTIC" is nearly
 * all courier, whereas a sender's address that mentions the post office is not.
 */
function findCourier(lines) {
  let partner = null;
  for (const line of lines) {
    const m = clean(line).match(PARTNER_CAPTION);
    if (m) { partner = clean(m[1]); break; }
  }

  const name = (text) => {
    for (const [re, courier] of COURIERS) {
      const m = text.match(re);
      if (m) return { courier, matched: m[0] };
    }
    return null;
  };

  // The stated partner, if it names a courier this app knows.
  if (partner) {
    const hit = name(partner);
    if (hit) {
      const service = partner.replace(hit.matched, ' ').replace(/\s+/g, ' ').trim();
      return { courier: hit.courier, service: service || null, partner };
    }
  }

  let best = null;
  for (const line of lines) {
    const text = clean(line);
    if (!text || text.length > 80) continue;
    const hit = name(text);
    if (!hit) continue;
    const share = hit.matched.length / text.length;
    if (!best || share > best.share) best = { share, text, ...hit };
  }

  if (best) {
    const service = best.text
      .replace(best.matched, ' ')
      .replace(/[^A-Za-z0-9&/+. -]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return { courier: best.courier, service: service || null, partner: partner || best.text };
  }

  // Nothing recognised. If the label stated something, that stands on its own.
  return { courier: null, service: partner || null, partner };
}

/**
 * Where each order is written on the page, one entry per order.
 *
 * A single label names its order more than once — under a caption and again
 * beside the barcode — so sightings are collapsed by order id. What is left is
 * one anchor per parcel, which is what tells a one-label page from a sheet
 * with four labels printed on it.
 */
function findOrderAnchors(lines) {
  const anchors = [];
  const seen = new Set();
  for (const line of lines) {
    ORDER_ID_RE.lastIndex = 0;
    let m = ORDER_ID_RE.exec(line.text);
    while (m) {
      const orderId = `${m[1]}-${m[2]}-${m[3]}`;
      if (!seen.has(orderId)) {
        seen.add(orderId);
        anchors.push({ orderId, x: line.x, y: line.y });
      }
      m = ORDER_ID_RE.exec(line.text);
    }
  }
  return anchors;
}

// Labels are set out side by side far more often than stacked, so horizontal
// distance counts for more than vertical when deciding which label a line
// belongs to. Three is enough to keep the columns apart on an A4 sheet without
// making a tall label's own footer look like it belongs to the row below.
const COLUMN_WEIGHT = 3;

/**
 * Each line given to the label it is printed inside.
 *
 * Nearest anchor wins, which needs no knowledge of the grid — a sheet can hold
 * two labels or six, in any arrangement, and the same rule sorts them. On the
 * ordinary one-label page there is a single anchor and every line goes to it,
 * so this changes nothing about how those are read.
 *
 * The important part is what happens afterwards: a label whose own cluster
 * holds no AWB is reported, never filled in from elsewhere on the sheet. A
 * neighbour's AWB is exactly how a parcel would end up at the wrong address.
 */
function clusterByAnchor(lines, anchors) {
  const groups = anchors.map(() => []);
  for (const line of lines) {
    let pick = 0;
    let closest = Infinity;
    anchors.forEach((a, i) => {
      const dx = (line.x - a.x) * COLUMN_WEIGHT;
      const dy = line.y - a.y;
      const d = dx * dx + dy * dy;
      if (d < closest) { closest = d; pick = i; }
    });
    groups[pick].push(line);
  }
  return groups;
}

/** Every order id written anywhere on the page, deduplicated. */
function findOrderIds(lines) {
  const found = new Set();
  for (const line of lines) {
    ORDER_ID_RE.lastIndex = 0;
    let m = ORDER_ID_RE.exec(line);
    while (m) {
      found.add(`${m[1]}-${m[2]}-${m[3]}`);
      m = ORDER_ID_RE.exec(line);
    }
  }
  return [...found];
}

/**
 * The AWB, by three rules in order of how much they can be trusted.
 *
 * 1. The label says so. A value introduced by "AWB No" is the courier's own
 *    statement of the number and needs no inference.
 * 2. It is a postal article number. The two-letters-nine-digits-country form
 *    is defined by the UPU, not by a panel, so nothing else on a label looks
 *    like it.
 * 3. It is the head of the barcode. Couriers encode routing data after the
 *    AWB, so the short token printed beside a long barcode payload that starts
 *    with those same characters is the AWB — the Smart Express form prints the
 *    number nowhere else, and this is how it is recovered.
 *
 * 4. It is the only long number on the page. Many labels print the AWB under
 *    a barcode with no caption and nothing else to pair it with. This rule is
 *    kept honest by refusing to choose: it fires only when exactly one
 *    candidate survives, so "the longest number that is not a pincode" — which
 *    would read something off every label, including the wrong thing — never
 *    happens. Phones, pincodes, order ids, GST numbers and e-way bills are all
 *    excluded first, and a page with two candidates is reported, not guessed.
 *
 * An AWB guessed wrong sends a parcel to the wrong address, so every rule here
 * either reads a value the label states or declines. A page none of them fits
 * is reported with what was on it, so it can be dealt with by hand.
 */
function findAwb(lines, orderIds) {
  const joined = lines.join('\n');

  // "E-Way Bill" ends in "way bill" and is a GST document number, not an AWB.
  // Its caption is removed before the captioned search so it cannot claim the
  // next value on the page; anything on a later line is left to the rules
  // below, which is how the Smart Express form is read.
  let captioned = joined.replace(/e[-_\s]*way\s*bill[^\n]*/gi, ' ');

  // Amazon's own captioned numbers, removed outright. "Order Item ID" is a
  // fourteen-digit number that no rule below could tell from a courier's
  // docket, so it is taken off the page rather than ranked against one. The
  // guard above should mean a slip never reaches here at all; this is the
  // second lock, for a label that happens to quote one.
  captioned = captioned.replace(/order\s*item\s*id[^\n]*/gi, ' ');
  captioned = captioned.replace(/\b(?:asin|fnsku|fsn)\b[^\n]*/gi, ' ');

  const labelled = captioned.match(AWB_LABELLED);
  if (labelled) return { awb: labelled[1].toUpperCase(), how: 'stated on the label' };

  const postal = joined.match(POSTAL_AWB);
  if (postal) return { awb: postal[1].toUpperCase(), how: 'postal article number' };

  // Digits of each order id, so a stretch of one can never be taken for an AWB.
  const orderDigits = orderIds.map((id) => id.replace(/-/g, ''));
  const tokens = [...new Set(captioned.match(TOKEN_RE) || [])]
    .filter((t) => /\d/.test(t))
    .filter((t) => !orderDigits.some((d) => t.includes(d)))
    .filter((t) => !/^SPX/i.test(t));

  const long = tokens.filter((t) => t.length >= 20);
  const short = tokens
    .filter((t) => t.length >= 8 && t.length <= 18)
    // A bare six-digit pincode or ten-digit phone is never an AWB.
    .filter((t) => !/^\d{6}$/.test(t) && !/^\d{10}$/.test(t));

  for (const s of short) {
    if (long.some((l) => l !== s && l.startsWith(s))) {
      return { awb: s.toUpperCase(), how: 'head of the barcode' };
    }
  }

  // An e-way bill is exactly twelve digits. If the page mentions one at all,
  // twelve-digit candidates are off the table rather than risk recording a tax
  // document number as the AWB.
  const hasEway = /e[-_\s]*way\s*bill/i.test(joined);
  const candidates = [...new Set(tokens.filter((t) => (
    /^\d{12,16}$/.test(t)
    // A mobile number written with the country code in front.
    && !/^91[6-9]\d{9}$/.test(t)
    && !(hasEway && t.length === 12)
  )))];
  if (candidates.length === 1) {
    return { awb: candidates[0], how: 'the only long number on the page' };
  }
  if (candidates.length > 1) {
    return { awb: null, how: null, ambiguous: candidates.length };
  }

  return { awb: null, how: null };
}

/**
 * One parcel per page, from a courier's label PDF.
 *
 * The return shape matches parseAwbExport so the import route can treat a
 * label PDF and a panel spreadsheet as the same kind of answer.
 *
 * @param {Buffer} buffer  the uploaded label PDF
 * @returns {Promise<{kind: string, pairs: Array<{orderId: string, awb: string,
 *            courier: ?string, service: ?string, partner: ?string,
 *            awbFrom: string, page: number}>,
 *            rowsRead: number, skipped: number, unreadable: object[]}>}
 */
async function parseCourierLabels(buffer) {
  let pages;
  try {
    pages = await getPageLineBoxes(buffer);
  } catch (err) {
    throw new Error(`That file could not be read as a PDF: ${err.message}`);
  }
  if (!pages.length) throw new Error('That PDF has no pages in it.');

  // A packing slip is not a label, and must never be read as one.
  //
  // Both carry the order id, so the reader below is perfectly happy to work
  // through a slip -- and a slip has a fourteen-digit "Order Item ID" on it,
  // which is exactly the shape the last-resort AWB rule looks for. The result
  // was an Amazon line-item number recorded and printed as a tracking number:
  // a parcel that cannot be traced, on a row that says it is already booked.
  //
  // Amazon's own captions are what give a slip away. A courier's label has no
  // reason to carry any of them.
  const whole = pages.map((lines) => lines.map((l) => l.text).join('\n')).join('\n');
  const slipMarks = [
    /Order Item ID:/i,
    /Grand total:/i,
    /Quantity\s+Product Details/i,
    /Declaration Letter/i,
  ].filter((re) => re.test(whole)).length;
  if (slipMarks >= 2) {
    throw new Error(
      'That looks like an Amazon packing slip, not a courier label. '
      + 'Upload it under "Packing slip" instead \u2014 this box wants the label your '
      + 'courier gave you, which is the only document carrying the AWB.',
    );
  }

  const pairs = [];
  const unreadable = [];
  const seen = new Map();
  let skipped = 0;

  pages.forEach((lines, index) => {
    const page = index + 1;
    const anchors = findOrderAnchors(lines);

    if (!anchors.length) {
      const { courier } = findCourier(lines.map((l) => l.text));
      unreadable.push({ page, reason: 'no Amazon order id on this page', courier });
      return;
    }

    const groups = clusterByAnchor(lines, anchors);

    anchors.forEach((anchor, i) => {
      const { orderId } = anchor;
      const text = groups[i].map((l) => l.text);
      const { courier, service, partner } = findCourier(text);
      const { awb, how, ambiguous } = findAwb(text, [orderId]);

      if (!awb) {
        unreadable.push({
          page,
          orderId,
          courier,
          reason: ambiguous
            ? `${ambiguous} numbers beside this order could each be the AWB, so none was taken`
            : 'no AWB could be read for this order',
        });
        return;
      }

      // The same parcel twice in one file — a reprint bound in alongside the
      // original. Identical numbers are simply the same fact stated twice and
      // are counted; two different AWBs for one order is a question only the
      // seller can answer, so neither is taken.
      const before = seen.get(orderId);
      if (before) {
        skipped += 1;
        if (before !== awb) {
          unreadable.push({
            page,
            orderId,
            courier,
            reason: `this order appears twice with different AWBs (${before} and ${awb}), so neither was taken`,
          });
        }
        return;
      }
      seen.set(orderId, awb);

      pairs.push({ orderId, awb, courier, service, partner, awbFrom: how, page });
    });
  });

  // An order whose two sightings disagreed must not keep the first AWB.
  const disputed = new Set(
    unreadable.filter((u) => /appears twice with different AWBs/.test(u.reason)).map((u) => u.orderId),
  );
  const kept = pairs.filter((p) => !disputed.has(p.orderId));

  return {
    kind: 'label-pdf',
    pairs: kept,
    rowsRead: pages.length,
    parcelsFound: kept.length,
    skipped,
    unreadable,
  };
}

/** Whether an uploaded buffer is a PDF, so the right reader is used. */
function looksLikePdf(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length > 4 && buffer.subarray(0, 5).toString('latin1') === '%PDF-';
}

module.exports = {
  parseCourierLabels, looksLikePdf, findCourier, findOrderIds, findOrderAnchors,
  clusterByAnchor, findAwb, COURIERS,
};
