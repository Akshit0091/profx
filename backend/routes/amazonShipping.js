// routes/amazonShipping.js
//
// Amazon packing slip in, booked parcels and printable labels out.
//
// The rule that shapes this file: an order is booked once and only once. Every
// booking buys a real AWB and a real pickup, so a double booking costs money
// and puts two labels on one box. The unique index on (userId, orderId) is the
// thing that actually enforces it; the checks here are there to tell the
// seller what happened rather than to be the guard.

const express = require('express');
const multer = require('multer');
const { PrismaClient } = require('@prisma/client');
const { authMiddleware, subscriptionMiddleware } = require('../middleware/auth');
const { parsePackingSlip } = require('../utils/amazonPackingSlip');
const { parseAwbExport } = require('../utils/awbImport');
const { parseCourierLabels, looksLikePdf } = require('../utils/courierLabelPdf');
const xpressbees = require('../utils/xpressbees');
const shadowfax = require('../utils/shadowfax');
const { buildLabelSheet } = require('../utils/shippingLabel');

const router = express.Router();
const prisma = new PrismaClient();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 40 * 1024 * 1024 },
});

const DEFAULT_WEIGHT = Number(process.env.DEFAULT_WEIGHT_GRAMS) || 500;
const MAX_WEIGHT = 50000;

// Amazon sellers only — this is their marketplace's screen. Booking spends
// real money, so the gate is here on the server and not only in the sidebar.
const requireAmazon = (req, res, next) => {
  const user = req.user;
  if (user && user.isAdmin) return next();
  const plans = Array.isArray(user?.plans) ? user.plans : [];
  if (!plans.includes('amazon')) {
    return res.status(403).json({
      error: 'Amazon shipping is part of the Amazon plan. Upgrade to unlock it.',
      code: 'PLATFORM_LOCKED',
    });
  }
  next();
};

router.use(authMiddleware, subscriptionMiddleware, requireAmazon);

/**
 * The couriers this app can book through.
 *
 * Both modules expose the same few functions, so the booking loop below holds
 * whichever one was asked for and never branches on which it is. What differs
 * between them is kept here rather than in the loop: Xpressbees resolves a
 * numeric courier id before a batch and names its service in configuration,
 * Shadowfax does neither.
 */
const CARRIERS = {
  xpressbees: {
    key: 'xpressbees',
    name: 'Xpressbees',
    api: xpressbees,
    serviceOf: () => (process.env.XPRESSBEES_SERVICE || xpressbees.DEFAULT_SERVICE).toUpperCase(),
  },
  shadowfax: {
    key: 'shadowfax',
    name: 'Shadowfax',
    api: shadowfax,
    serviceOf: () => String(process.env.SHADOWFAX_SERVICE || shadowfax.DEFAULT_SERVICE).toUpperCase(),
  },
};

/**
 * Which courier a request asked for.
 *
 * Xpressbees when nothing is said, because that is what every booking made
 * before this choice existed went out with, and a silent switch of courier is
 * not something an upgrade should do.
 */
function pickCarrier(asked) {
  const key = String(asked || '').toLowerCase().trim();
  return CARRIERS[key] || CARRIERS.xpressbees;
}

/**
 * The courier a booked parcel actually went out with.
 *
 * Cancelling or tracking has to ask the company holding the parcel. Rows
 * booked before this choice existed carry no courier and were all Xpressbees,
 * so that is what they fall back to; a row naming a courier this app cannot
 * talk to -- one imported off someone else's label -- is reported rather than
 * sent to the wrong API, which would either error or, worse, act on a
 * stranger's consignment with the same number.
 */
function carrierOfRow(row) {
  const named = String(row.courier || '').toLowerCase().trim();
  if (!named) return CARRIERS.xpressbees;
  const match = Object.values(CARRIERS).find((c) => c.name.toLowerCase() === named);
  return match || null;
}

/**
 * A courier's refusal in words a seller can act on.
 *
 * Both modules throw the courier's own text; turning it into something
 * readable belongs to whoever is answering the request. The courier has to be
 * the one that actually refused -- running a Shadowfax message through the
 * Xpressbees phrasebook would at best say nothing useful -- so it is passed
 * in, and a message with no known courier behind it is left exactly as it came.
 */
function explain(carrier, err) {
  const raw = (err && err.message) || String(err || '');
  if (!carrier || typeof carrier.api.explainError !== 'function') return raw;
  try {
    return carrier.api.explainError(raw);
  } catch (e) {
    return raw;
  }
}

/** The fields a courier booking cannot do without. */
function validate(order) {
  const problems = [];
  if (!/^\d{3}-\d{7}-\d{7}$/.test(String(order.orderId || ''))) problems.push('order id');
  if (!order.consigneeName) problems.push('name');
  if (!/^\d{10}$/.test(String(order.consigneePhone || ''))) problems.push('10-digit phone');
  if (!/^\d{6}$/.test(String(order.consigneePincode || ''))) problems.push('6-digit pincode');
  if (!order.consigneeAddress) problems.push('address');
  if (!order.consigneeCity) problems.push('city');
  if (!order.consigneeState) problems.push('state');
  return problems;
}

function weightOf(order, fallback) {
  const raw = Number(order.weightGrams ?? fallback ?? DEFAULT_WEIGHT);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.min(Math.round(raw), MAX_WEIGHT);
}

/** What the label renderer wants, from what the database holds. */
function toLabelShipment(row) {
  return {
    awb: row.awb,
    orderId: row.orderId,
    sku: row.sku,
    title: row.title,
    qty: row.qty,
    weightGrams: row.weightGrams,
    courier: row.courier || null,
    service: row.service || null,
    // Whether this parcel went out through the courier ProfX books with, or
    // was booked somewhere else. The renderer may only fall back to the
    // configured courier's name for the former.
    source: row.source,
    paymentType: row.paymentType,
    collectAmount: row.collectAmount,
    date: new Date(row.bookedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    consigneeName: row.consigneeName,
    consigneeAddress: row.consigneeAddress,
    consigneeCity: row.consigneeCity,
    consigneeState: row.consigneeState,
    consigneePincode: row.consigneePincode,
    consigneePhone: row.consigneePhone,
  };
}

// ---------- CONFIG ----------
// Lets the page say what is missing instead of failing at the first booking.
router.get('/config', async (req, res) => {
  const missing = xpressbees.missingConfig();
  const shipper = xpressbees.shipperFromEnv();
  let couriers = [];
  let resolvedCourierId = null;
  let courierError = null;
  if (!missing.length) {
    try {
      couriers = await xpressbees.listCouriers();
      resolvedCourierId = await xpressbees.resolveCourierId();
    } catch (err) {
      courierError = err.message;
    }
  }
  res.json({
    configured: missing.length === 0,
    missing,
    // What each courier would say if asked to book right now, so the page can
    // offer the choice and grey out whichever has no credentials yet.
    carriers: Object.values(CARRIERS).map((c) => ({
      key: c.key,
      name: c.name,
      configured: c.api.isConfigured(),
      missing: c.api.missingConfig(),
      service: c.serviceOf(),
      ...(c.api.environment ? { environment: c.api.environment() } : {}),
    })),
    shipper: { ...shipper, phone: shipper.phone ? `…${shipper.phone.slice(-4)}` : '' },
    couriers,
    resolvedCourierId,
    courierError,
    defaults: {
      weightGrams: DEFAULT_WEIGHT,
      length: Number(process.env.PARCEL_LENGTH_CM) || 25,
      breadth: Number(process.env.PARCEL_BREADTH_CM) || 20,
      height: Number(process.env.PARCEL_HEIGHT_CM) || 5,
      service: process.env.XPRESSBEES_SERVICE || xpressbees.DEFAULT_SERVICE,
      pickupLocation: process.env.XPRESSBEES_PICKUP_LOCATION || 'franchise',
    },
  });
});

// ---------- PARSE ----------
// Reads the packing slip and says, for each order, whether it is already
// booked — so the seller sees what will happen before anything is spent.
router.post('/parse', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    let parsed;
    try {
      parsed = await parsePackingSlip(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: `Could not read that PDF: ${err.message}` });
    }
    if (!parsed.orders.length) {
      return res.status(400).json({
        error: 'No orders found in that file. It should be the packing-slip PDF from Seller Central (Orders → Print packing slips).',
        pages: parsed.pages,
      });
    }

    const existing = await prisma.amazonShipment.findMany({
      where: { userId: req.user.id, orderId: { in: parsed.orders.map((o) => o.orderId) } },
    });
    const byOrder = new Map(existing.map((r) => [r.orderId, r]));

    const orders = parsed.orders.map((o) => {
      const prior = byOrder.get(o.orderId);
      return {
        ...o,
        problems: validate(o),
        booked: Boolean(prior && prior.status === 'booked'),
        awb: prior ? prior.awb : null,
        bookedAt: prior ? prior.bookedAt : null,
        downloadCount: prior ? prior.downloadCount : 0,
        weightGrams: prior ? prior.weightGrams : DEFAULT_WEIGHT,
      };
    });

    res.json({
      success: true,
      pages: parsed.pages,
      skipped: parsed.skipped,
      alreadyBooked: orders.filter((o) => o.booked).length,
      orders,
    });
  } catch (err) {
    console.error('Amazon parse error:', err);
    res.status(500).json({ error: 'Failed to read the packing slip: ' + err.message });
  }
});

// ---------- SERVICEABILITY ----------
// Asked before a batch rather than discovered one refusal at a time.
//
// An unserviceable pincode is the commonest reason Shadowfax turns a booking
// down, and finding that out parcel by parcel means a half-booked batch and a
// seller re-picking rows. Only Shadowfax publishes this; Xpressbees offers no
// equivalent through the franchise API, so asking about it answers "unknown"
// rather than inventing a result.
router.post('/serviceability', async (req, res) => {
  const carrier = pickCarrier(req.body?.carrier);
  if (typeof carrier.api.serviceability !== 'function') {
    return res.json({ carrier: carrier.key, supported: false, serviceable: {} });
  }
  if (!carrier.api.isConfigured()) {
    return res.status(503).json({
      error: `${carrier.name} is not configured yet.`,
      code: 'NOT_CONFIGURED',
      missing: carrier.api.missingConfig(),
    });
  }

  const pincodes = [...new Set(
    (Array.isArray(req.body?.pincodes) ? req.body.pincodes : [])
      .map((p) => String(p).replace(/\D/g, ''))
      .filter((p) => /^[1-9][0-9]{5}$/.test(p)),
  )];
  if (!pincodes.length) return res.json({ carrier: carrier.key, supported: true, serviceable: {} });
  if (pincodes.length > 200) {
    return res.status(400).json({ error: 'Too many pincodes in one go (max 200)' });
  }

  try {
    const serviceable = await carrier.api.serviceability(pincodes);
    res.json({ carrier: carrier.key, supported: true, serviceable });
  } catch (err) {
    // A check that cannot be made must not read as "none of these work".
    // Booking stays available and the courier gets the last word.
    console.error('Serviceability check failed:', err.message);
    res.status(502).json({ error: explain(carrier, err) });
  }
});

// ---------- BOOK ----------
// Body: { defaultWeightGrams?, orders: [{ orderId, weightGrams?, ...parsed }] }
router.post('/book', async (req, res) => {
  try {
    const userId = req.user.id;
    const orders = Array.isArray(req.body?.orders) ? req.body.orders : [];
    if (!orders.length) return res.status(400).json({ error: 'No orders selected' });
    if (orders.length > 200) return res.status(400).json({ error: 'Too many orders in one go (max 200)' });

    const carrier = pickCarrier(req.body?.carrier);
    const missing = carrier.api.missingConfig();
    if (missing.length) {
      return res.status(503).json({
        error: `${carrier.name} is not configured yet. Missing: ${missing.join(', ')}.`,
        code: 'NOT_CONFIGURED',
        carrier: carrier.key,
        missing,
      });
    }

    // The pickup address is the seller's own and is the same whoever carries
    // the parcel, so it is read once here rather than per courier.
    const shipper = xpressbees.shipperFromEnv();
    const fallbackWeight = Number(req.body?.defaultWeightGrams) || DEFAULT_WEIGHT;

    // One courier id for the whole batch: it cannot change mid-run, and this
    // way a misconfigured service fails before anything is booked. Xpressbees
    // only; Shadowfax has no such id and needs nothing resolved up front.
    let courierId;
    if (carrier.key === 'xpressbees') {
      try {
        courierId = await carrier.api.resolveCourierId();
      } catch (err) {
        return res.status(502).json({ error: err.message });
      }
    }

    const booked = [];
    const skipped = [];
    const failed = [];

    // Sequential on purpose. These are chargeable calls against one account,
    // and a half-finished parallel batch is far harder to reason about than a
    // slow one.
    for (const order of orders) {
      const orderId = String(order.orderId || '');

      const prior = await prisma.amazonShipment.findUnique({
        where: { userId_orderId: { userId, orderId } },
      });
      if (prior && prior.status === 'booked') {
        skipped.push({ orderId, reason: 'already booked', awb: prior.awb });
        continue;
      }

      const problems = validate(order);
      if (problems.length) {
        failed.push({ orderId, error: `Missing or malformed: ${problems.join(', ')}` });
        continue;
      }
      const weightGrams = weightOf(order, fallbackWeight);
      if (!weightGrams) {
        failed.push({ orderId, error: 'Weight must be a positive number of grams' });
        continue;
      }

      const cod = String(order.paymentType || 'prepaid').toLowerCase() === 'cod';
      try {
        const result = await carrier.api.createShipment(
          { ...order, orderId, weightGrams, paymentType: cod ? 'cod' : 'prepaid' },
          shipper,
          { courierId }
        );

        const row = await prisma.amazonShipment.create({
          data: {
            userId,
            orderId,
            orderItemId: order.orderItemId || null,
            sku: order.sku || null,
            asin: order.asin || null,
            title: order.title || null,
            qty: Number(order.qty) || 1,
            weightGrams,
            paymentType: cod ? 'cod' : 'prepaid',
            collectAmount: cod ? Number(order.collectAmount ?? order.amount ?? 0) : 0,
            orderAmount: order.amount != null ? Number(order.amount) : null,
            consigneeName: order.consigneeName,
            consigneePhone: String(order.consigneePhone),
            consigneeAddress: order.consigneeAddress,
            consigneeCity: order.consigneeCity,
            consigneeState: order.consigneeState,
            consigneePincode: String(order.consigneePincode),
            awb: result.awb,
            shippingId: result.shippingId,
            courierId: result.courierId,
            service: carrier.serviceOf(),
            // Who is carrying it, recorded at the moment of booking. The
            // reprint reads this, so a Shadowfax parcel never prints as an
            // Xpressbees one.
            courier: carrier.name,
            courierLabelUrl: result.labelUrl,
          },
        });
        booked.push({ orderId, awb: row.awb, courier: carrier.name });
      } catch (err) {
        // Two requests for the same order at once: the index caught the second,
        // which means the parcel is booked — it is not a failure to report.
        if (err.code === 'P2002') {
          const existing = await prisma.amazonShipment.findUnique({
            where: { userId_orderId: { userId, orderId } },
          });
          skipped.push({ orderId, reason: 'already booked', awb: existing ? existing.awb : null });
          continue;
        }
        console.error(`Booking failed for ${orderId}:`, err.message);
        failed.push({ orderId, error: explain(carrier, err) });
      }
    }

    res.json({
      success: true,
      bookedCount: booked.length,
      skippedCount: skipped.length,
      failedCount: failed.length,
      booked,
      skipped,
      failed,
    });
  } catch (err) {
    console.error('Amazon booking error:', err);
    res.status(500).json({ error: 'Booking failed: ' + err.message });
  }
});

// ---------- LINK AWBS BOOKED IN THE PANEL ----------
//
// Orders booked directly in the Xpressbees panel are refused here as "already
// in use", and the franchise API has no endpoint that maps an order id back
// to its AWB. The panel's own export does, so it is read here and the pairs
// are matched to the packing slip the page already has open — the slip is
// what supplies the address, which a label cannot be drawn without.
//
// Nothing is booked by this route. It records what the courier has already
// done, so the labels can be printed from one place.
router.post('/link-awb', upload.single('file'), async (req, res) => {
  try {
    const userId = req.user.id;
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    let orders;
    try {
      orders = JSON.parse(req.body?.orders || '[]');
    } catch (err) {
      return res.status(400).json({ error: 'The orders from the packing slip could not be read' });
    }
    if (!Array.isArray(orders)) orders = [];
    // No packing slip is fine. A label names a parcel and says who is
    // carrying it, which is all that is needed to fill in a parcel already on
    // record — and filling those in is the whole reason someone imports a
    // label. Only a parcel this app has never seen needs the slip, because
    // only the slip carries the delivery address, and that is said per parcel
    // below rather than refused for the whole upload here.

    // One upload, two kinds of answer. A PDF is the courier's own label, which
    // carries the AWB and says who is carrying it; anything else is a
    // spreadsheet out of the panel, which carries the AWB and nothing more.
    // The bytes decide, not the file name, so a label saved as .pdf.xlsx or
    // renamed by a phone still reads.
    const fromLabels = looksLikePdf(req.file.buffer);
    let parsed;
    try {
      parsed = fromLabels
        ? await parseCourierLabels(req.file.buffer)
        : parseAwbExport(req.file.buffer);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    // Who the seller says is carrying these, for labels that name nobody —
    // and for spreadsheet exports, which never name anyone at all. It is only
    // consulted where the document itself was silent, so it can fill a gap
    // but never contradict the label.
    const stated = String(req.body?.courier || '')
      .replace(/[^\x20-\x7E]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 40) || null;

    const bySlip = new Map(orders.map((o) => [String(o.orderId || ''), o]));
    const fallbackWeight = Number(req.body?.defaultWeightGrams) || DEFAULT_WEIGHT;

    const linked = [];
    const already = [];
    const unknown = [];
    const failed = [];

    const named = [];

    for (const { orderId, awb, courier, service, partner } of parsed.pairs) {
      const order = bySlip.get(orderId);

      // The parcel is looked up before the slip is missed: a row already on
      // record needs nothing from a slip, and that is the common case here.
      const prior = await prisma.amazonShipment.findUnique({
        where: { userId_orderId: { userId, orderId } },
      });
      if (prior) {
        // The AWB on record is never overwritten — it is what the parcel is
        // travelling under. But a row imported from a spreadsheet knows no
        // courier, and a label for the same parcel does, so that much is
        // filled in. Nothing here changes where the parcel is going.
        if (prior.awb === awb && (courier || stated) && !prior.courier) {
          await prisma.amazonShipment.update({
            where: { id: prior.id },
            data: {
              courier: courier || stated,
              ...(service ? { service: service.toUpperCase() } : {}),
            },
          });
          named.push({ orderId, courier: courier || stated });
        }
        already.push({
          orderId, awb: prior.awb, same: prior.awb === awb, courier: courier || prior.courier,
        });
        continue;
      }

      // Not on record, and no slip to build it from. A label carries the AWB
      // and the carrier but never the delivery address, so a parcel this app
      // has not met cannot be created from one alone.
      if (!order) { unknown.push({ orderId, awb }); continue; }

      const problems = validate(order);
      if (problems.length) {
        failed.push({ orderId, error: `Missing or malformed: ${problems.join(', ')}` });
        continue;
      }

      const cod = String(order.paymentType || 'prepaid').toLowerCase() === 'cod';
      try {
        const row = await prisma.amazonShipment.create({
          data: {
            userId,
            orderId,
            orderItemId: order.orderItemId || null,
            sku: order.sku || null,
            asin: order.asin || null,
            title: order.title || null,
            qty: Number(order.qty) || 1,
            weightGrams: weightOf(order, fallbackWeight),
            paymentType: cod ? 'cod' : 'prepaid',
            collectAmount: cod ? Number(order.collectAmount ?? order.amount ?? 0) : 0,
            orderAmount: order.amount != null ? Number(order.amount) : null,
            consigneeName: order.consigneeName,
            consigneePhone: String(order.consigneePhone),
            consigneeAddress: order.consigneeAddress,
            consigneeCity: order.consigneeCity,
            consigneeState: order.consigneeState,
            consigneePincode: String(order.consigneePincode),
            awb,
            // What the label said, else what the seller said it was. Both
            // beat a guess, and neither is invented: a spreadsheet export
            // names no carrier at all, so without the seller saying so there
            // is nothing here to know.
            courier: courier || stated || null,
            // Only the service the label itself stated. Falling back to the
            // Xpressbees service here would print "B2C SURFACE" on an India
            // Post parcel, which is a claim about a company not carrying it.
            service: service ? service.toUpperCase() : null,
            source: 'imported',
          },
        });
        linked.push({ orderId, awb: row.awb, courier: row.courier, partner: partner || null });
      } catch (err) {
        // The same race the booking route guards against: two uploads at once.
        if (err.code === 'P2002') {
          already.push({ orderId, awb, same: true });
          continue;
        }
        console.error(`Linking AWB failed for ${orderId}:`, err.message);
        failed.push({ orderId, error: err.message });
      }
    }

    // Which couriers turned up, so the page can say "5 by India Post" rather
    // than leaving the seller to read a list of twelve rows.
    const byCourier = {};
    for (const row of [...linked, ...already]) {
      const key = row.courier || 'not named on the label';
      byCourier[key] = (byCourier[key] || 0) + 1;
    }

    res.json({
      success: true,
      source: fromLabels ? 'labels' : 'export',
      pagesRead: fromLabels ? parsed.rowsRead : undefined,
      linkedCount: linked.length,
      alreadyCount: already.length,
      unknownCount: unknown.length,
      failedCount: failed.length,
      duplicateRows: parsed.skipped,
      namedCount: named.length,
      byCourier,
      unreadable: parsed.unreadable || [],
      linked, already, unknown, failed, named,
    });
  } catch (err) {
    console.error('AWB import error:', err);
    res.status(500).json({ error: 'Could not read that export: ' + err.message });
  }
});

// ---------- LABELS ----------
// Body: { orderIds: [...] }  (or { awbs: [...] })
// Returns one branded page per parcel and records that they were printed.
router.post('/labels', async (req, res) => {
  try {
    const userId = req.user.id;
    const orderIds = Array.isArray(req.body?.orderIds) ? req.body.orderIds.map(String) : [];
    const awbs = Array.isArray(req.body?.awbs) ? req.body.awbs.map(String) : [];
    if (!orderIds.length && !awbs.length) {
      return res.status(400).json({ error: 'No labels asked for' });
    }

    const rows = await prisma.amazonShipment.findMany({
      where: {
        userId,
        status: 'booked',
        ...(orderIds.length ? { orderId: { in: orderIds } } : { awb: { in: awbs } }),
      },
      orderBy: { bookedAt: 'asc' },
    });
    if (!rows.length) return res.status(404).json({ error: 'No booked parcels found for those orders' });

    const shipper = xpressbees.shipperFromEnv();
    const pdf = await buildLabelSheet(rows.map(toLabelShipment), {
      name: shipper.company || shipper.name,
      address: shipper.address
        ? `${shipper.address}${shipper.city ? `, ${shipper.city}` : ''}${shipper.state ? `, ${shipper.state}` : ''}${shipper.pincode ? ` ${shipper.pincode}` : ''}`
        : '',
      phone: shipper.phone,
      email: shipper.email,
    });

    // Printed is printed, whether or not the browser finished saving it. The
    // count is what lets the page warn that a label has been out before.
    await prisma.amazonShipment.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { downloadedAt: new Date(), downloadCount: { increment: 1 } },
    });

    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="amazon-labels-${stamp}.pdf"`);
    res.setHeader('X-Label-Count', String(rows.length));
    res.setHeader('Access-Control-Expose-Headers', 'X-Label-Count');
    res.send(Buffer.from(pdf));
  } catch (err) {
    console.error('Amazon label error:', err);
    if (!res.headersSent) res.status(500).json({ error: 'Could not build the labels: ' + err.message });
  }
});

// ---------- HISTORY ----------
router.get('/', async (req, res) => {
  try {
    const take = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
    const shipments = await prisma.amazonShipment.findMany({
      where: { userId: req.user.id },
      orderBy: { bookedAt: 'desc' },
      take,
    });
    res.json({
      shipments,
      counts: {
        total: shipments.length,
        printed: shipments.filter((s) => s.downloadCount > 0).length,
        unprinted: shipments.filter((s) => s.downloadCount === 0 && s.status === 'booked').length,
      },
    });
  } catch (err) {
    console.error('Amazon shipment list error:', err);
    res.status(500).json({ error: 'Failed to load shipments' });
  }
});

// ---------- CANCEL ----------
// Frees the order to be booked again, which is the only way back from a
// booking made with the wrong weight or to the wrong address.
router.post('/cancel', async (req, res) => {
  let carrier = null;
  try {
    const orderId = String(req.body?.orderId || '');
    if (!orderId) return res.status(400).json({ error: 'orderId is required' });

    const row = await prisma.amazonShipment.findUnique({
      where: { userId_orderId: { userId: req.user.id, orderId } },
    });
    if (!row) return res.status(404).json({ error: 'No booking found for that order' });
    if (row.status === 'cancelled') return res.json({ success: true, message: 'Already cancelled' });

    carrier = carrierOfRow(row);
    if (!carrier) {
      return res.status(400).json({
        error: `This parcel is with ${row.courier}, which ProfX cannot cancel for you. `
          + 'Cancel it with them directly.',
      });
    }
    await carrier.api.cancelShipment(row.awb);
    await prisma.amazonShipment.update({ where: { id: row.id }, data: { status: 'cancelled' } });
    res.json({ success: true, awb: row.awb });
  } catch (err) {
    console.error('Amazon cancel error:', err);
    res.status(502).json({ error: 'Could not cancel: ' + explain(carrier, err) });
  }
});

// ---------- TRACK ----------
router.get('/track/:awb', async (req, res) => {
  let carrier = null;
  try {
    const row = await prisma.amazonShipment.findFirst({
      where: { userId: req.user.id, awb: String(req.params.awb) },
    });
    if (!row) return res.status(404).json({ error: 'That AWB is not one of yours' });
    carrier = carrierOfRow(row);
    if (!carrier) {
      return res.status(400).json({
        error: `This parcel is with ${row.courier}, which ProfX cannot track for you. `
          + 'Use their own tracking page.',
      });
    }
    res.json({ awb: row.awb, carrier: carrier.name, tracking: await carrier.api.trackShipment(row.awb) });
  } catch (err) {
    console.error('Amazon track error:', err);
    res.status(502).json({ error: 'Could not track: ' + explain(carrier, err) });
  }
});

module.exports = router;
