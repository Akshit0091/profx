// routes/skuLabels.js
//
// Stock stickers: a SKU, however many copies are needed, and a QR that leads
// to the product photo.
//
// The photo is the part that does not exist yet. Stickers are printed when
// the stock arrives; the photos are uploaded whenever someone gets round to
// it, which may be weeks later. So nothing here puts an image URL on paper.
// Each SKU is given a short code once, the QR carries a link to that code,
// and the URL behind it is filled in later from the same screen — including
// for SKUs whose stickers are already on the shelf.

const express = require('express');
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const { authMiddleware, subscriptionMiddleware } = require('../middleware/auth');
const { buildSheet, PER_SHEET } = require('../utils/skuLabelSheet');

const router = express.Router();
const prisma = new PrismaClient();

// Stock is stock — a carton on the shelf is not Flipkart's or Meesho's — so
// these are not scoped by platform, the way ProductImage is not.
router.use(authMiddleware, subscriptionMiddleware);

const MAX_STICKERS = 1600; // 100 sheets in one go

/** Same normalisation ScanLabel uses, so a photo saved there can be found. */
function skuKeyOf(sku) {
  return String(sku || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// No 0/O/1/I/L: these codes get read off a sticker and typed in by hand when
// a camera will not focus, and that is where the mistakes come from.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LEN = 8;

function newCode() {
  const bytes = crypto.randomBytes(CODE_LEN);
  let out = '';
  for (let i = 0; i < CODE_LEN; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

/** The link the QR carries. Must stay stable: it is printed on paper. */
function publicUrl(code) {
  const base = (process.env.FRONTEND_URL || 'https://profx.website').replace(/\/+$/, '');
  return `${base}/p/${code}`;
}

/** http(s) only — this URL is handed to a browser as a redirect later on. */
function cleanUrl(value) {
  const str = String(value == null ? '' : value).trim();
  if (!str) return null;
  let parsed;
  try { parsed = new URL(str); } catch { return undefined; } // undefined = invalid
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return undefined;
  return parsed.toString();
}

function shape(row) {
  return {
    id: row.id,
    sku: row.sku,
    code: row.code,
    title: row.title,
    imageUrl: row.imageUrl,
    url: publicUrl(row.code),
    printedCount: row.printedCount,
    lastPrintedAt: row.lastPrintedAt,
  };
}

/**
 * Finds or creates the row for each SKU, keeping one code per SKU for life:
 * a reprint has to carry the same QR as the first batch, or two cartons of
 * the same thing lead to two different places.
 */
async function ensureLabels(userId, skus) {
  const wanted = [...new Set(skus.map((s) => String(s || '').trim()).filter(Boolean))];
  if (!wanted.length) return new Map();

  const existing = await prisma.skuLabel.findMany({ where: { userId, sku: { in: wanted } } });
  const bySku = new Map(existing.map((r) => [r.sku, r]));

  for (const sku of wanted) {
    if (bySku.has(sku)) continue;
    // Retry on the (vanishingly unlikely) collision rather than trusting it.
    let created = null;
    for (let attempt = 0; attempt < 5 && !created; attempt++) {
      try {
        created = await prisma.skuLabel.create({
          data: { userId, sku, skuKey: skuKeyOf(sku), code: newCode() },
        });
      } catch (err) {
        if (err.code !== 'P2002') throw err;
        // Unique on (userId, sku) means a parallel request got there first.
        const raced = await prisma.skuLabel.findUnique({
          where: { userId_sku: { userId, sku } },
        });
        if (raced) created = raced;
      }
    }
    if (created) bySku.set(sku, created);
  }
  return bySku;
}

// ---------- LIST ----------
router.get('/', async (req, res) => {
  try {
    const { search = '', missingUrl } = req.query;
    const where = { userId: req.user.id };
    if (search) where.sku = { contains: String(search), mode: 'insensitive' };
    if (missingUrl === '1') where.imageUrl = null;
    const rows = await prisma.skuLabel.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 500 });
    const [total, withUrl] = await Promise.all([
      prisma.skuLabel.count({ where: { userId: req.user.id } }),
      prisma.skuLabel.count({ where: { userId: req.user.id, imageUrl: { not: null } } }),
    ]);
    res.json({ labels: rows.map(shape), total, withUrl, perSheet: PER_SHEET });
  } catch (err) {
    console.error('SKU label list error:', err);
    res.status(500).json({ error: 'Failed to load SKU labels' });
  }
});

// ---------- CODES FOR A SET OF SKUs (preview before printing) ----------
router.post('/ensure', async (req, res) => {
  try {
    const skus = Array.isArray(req.body?.skus) ? req.body.skus : [];
    if (!skus.length) return res.status(400).json({ error: 'No SKUs given' });
    const bySku = await ensureLabels(req.user.id, skus);
    res.json({ labels: [...bySku.values()].map(shape) });
  } catch (err) {
    console.error('SKU label ensure error:', err);
    res.status(500).json({ error: 'Failed to create label codes' });
  }
});

// ---------- FILL IN A URL (one row) ----------
router.patch('/:id', async (req, res) => {
  try {
    const row = await prisma.skuLabel.findUnique({ where: { id: req.params.id } });
    if (!row || row.userId !== req.user.id) return res.status(404).json({ error: 'Not found' });

    const data = {};
    if (req.body?.imageUrl !== undefined) {
      const url = cleanUrl(req.body.imageUrl);
      if (url === undefined) return res.status(400).json({ error: 'Enter a http:// or https:// link' });
      data.imageUrl = url;
    }
    if (req.body?.title !== undefined) {
      data.title = String(req.body.title).trim() || null;
    }
    const updated = await prisma.skuLabel.update({ where: { id: row.id }, data });
    res.json({ label: shape(updated) });
  } catch (err) {
    console.error('SKU label update error:', err);
    res.status(500).json({ error: 'Failed to save' });
  }
});

// ---------- FILL IN TITLES AND URLs IN BULK ----------
// Takes [{ sku, imageUrl, title }] — a pasted list, or the columns that came
// along when a block was copied out of the catalogue sheet.
//
// A field that is absent or blank is left alone rather than written as empty.
// A paste of SKUs and titles with no link column would otherwise wipe the
// addresses off every row it touched, which is the one thing on this screen
// that cannot be retyped from the sheet.
router.post('/urls', async (req, res) => {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    if (!rows.length) return res.status(400).json({ error: 'Nothing to save' });

    const bySku = await ensureLabels(req.user.id, rows.map((r) => r.sku));
    let saved = 0;
    const rejected = [];

    for (const row of rows) {
      const sku = String(row?.sku || '').trim();
      const target = bySku.get(sku);
      if (!target) continue;

      const data = {};
      const rawUrl = row?.imageUrl;
      if (rawUrl !== undefined && String(rawUrl).trim() !== '') {
        const url = cleanUrl(rawUrl);
        if (url === undefined) { rejected.push(sku); continue; }
        data.imageUrl = url;
      }
      const rawTitle = row?.title;
      if (rawTitle !== undefined && String(rawTitle).trim() !== '') {
        data.title = String(rawTitle).trim();
      }
      if (!Object.keys(data).length) continue;

      await prisma.skuLabel.update({ where: { id: target.id }, data });
      saved++;
    }
    res.json({ saved, rejected });
  } catch (err) {
    console.error('SKU label bulk save error:', err);
    res.status(500).json({ error: 'Failed to save' });
  }
});

// ---------- THE SHEET ----------
router.post('/sheet', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const asked = items
      .map((i) => ({ sku: String(i?.sku || '').trim(), qty: Math.floor(Number(i?.qty)) || 0 }))
      .filter((i) => i.sku && i.qty > 0);

    if (!asked.length) return res.status(400).json({ error: 'Add at least one SKU and quantity' });

    const totalStickers = asked.reduce((sum, i) => sum + i.qty, 0);
    if (totalStickers > MAX_STICKERS) {
      return res.status(400).json({ error: `That is ${totalStickers} stickers. The most in one go is ${MAX_STICKERS}.` });
    }

    const bySku = await ensureLabels(req.user.id, asked.map((i) => i.sku));

    // Expanded by quantity, in the order they were typed, so a SKU's copies
    // come off the sheet together and can be peeled onto one carton run.
    const stickers = [];
    for (const { sku, qty } of asked) {
      const row = bySku.get(sku);
      if (!row) continue;
      for (let n = 0; n < qty; n++) {
        stickers.push({ sku: row.sku, title: row.title, url: publicUrl(row.code) });
      }
    }

    const pdf = await buildSheet(stickers, {
      startAt: req.body?.startAt,
      offsetX: req.body?.offsetX,
      offsetY: req.body?.offsetY,
      guides: req.body?.guides,
      footer: req.body?.footer,
      seller: req.body?.seller,
      thankYou: req.body?.thankYou,
    });

    await prisma.skuLabel.updateMany({
      where: { id: { in: [...bySku.values()].map((r) => r.id) } },
      data: { lastPrintedAt: new Date() },
    });
    for (const { sku, qty } of asked) {
      const row = bySku.get(sku);
      if (row) {
        await prisma.skuLabel.update({
          where: { id: row.id },
          data: { printedCount: { increment: qty } },
        });
      }
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="sku-labels.pdf"');
    res.setHeader('X-Sticker-Count', String(stickers.length));
    res.send(pdf);
  } catch (err) {
    console.error('SKU label sheet error:', err);
    res.status(500).json({ error: 'Failed to build the sheet: ' + err.message });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const row = await prisma.skuLabel.findUnique({ where: { id: req.params.id } });
    if (!row || row.userId !== req.user.id) return res.status(404).json({ error: 'Not found' });
    await prisma.skuLabel.delete({ where: { id: row.id } });
    res.json({ success: true });
  } catch (err) {
    console.error('SKU label delete error:', err);
    res.status(500).json({ error: 'Failed to delete' });
  }
});

module.exports = router;
