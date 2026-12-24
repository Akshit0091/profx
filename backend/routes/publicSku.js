// routes/publicSku.js
//
// What a phone reaches when someone scans the QR on a stock sticker. No
// sign-in: the person holding the carton is a picker, a courier or a
// customer, and none of them have an account.
//
// Nothing here is guessable rather than secret — the code is eight random
// characters out of a 31-letter alphabet — and what it discloses is the SKU
// and the photo of the thing the scanner is already holding.
//
// The lookup goes: the URL that was typed in for this SKU, then the photo
// already stored for it by the Scan Label screen, then an honest "not added
// yet". That middle step matters — a few hundred products are already
// pictured in the database, and their stickers work the day they are
// printed, before anyone fills a single URL in.

const express = require('express');
const { PrismaClient } = require('@prisma/client');

const router = express.Router();
const prisma = new PrismaClient();

const CODE = /^[0-9A-Za-z]{4,16}$/;

async function findLabel(code) {
  if (!CODE.test(String(code || ''))) return null;
  return prisma.skuLabel.findUnique({ where: { code: String(code).toUpperCase() } });
}

/** The photo the Scan Label screen already holds for this SKU, if any. */
async function storedImage(label) {
  const exact = await prisma.productImage.findUnique({
    where: { userId_sku: { userId: label.userId, sku: label.sku } },
  });
  if (exact) return exact;
  if (!label.skuKey) return null;
  return prisma.productImage.findFirst({ where: { userId: label.userId, skuKey: label.skuKey } });
}

// ---------- WHAT THE SCAN FOUND ----------
router.get('/:code', async (req, res) => {
  try {
    const label = await findLabel(req.params.code);
    if (!label) return res.status(404).json({ found: false, error: 'Unknown label code' });

    const stored = label.imageUrl ? null : await storedImage(label);
    res.set('Cache-Control', 'public, max-age=60');
    res.json({
      found: true,
      code: label.code,
      sku: label.sku,
      title: label.title,
      // The address that was filled in, if there is one. When there is not
      // but we hold a photo of our own, the page asks for it by code from
      // whichever host is serving this API — which only the caller knows,
      // since the API and the site sit on different domains.
      imageUrl: label.imageUrl || null,
      storedImage: Boolean(!label.imageUrl && stored),
      hasImage: Boolean(label.imageUrl || stored),
    });
  } catch (err) {
    console.error('Public SKU lookup error:', err);
    res.status(500).json({ error: 'Lookup failed' });
  }
});

// ---------- THE PHOTO ITSELF ----------
router.get('/:code/image', async (req, res) => {
  try {
    const label = await findLabel(req.params.code);
    if (!label) return res.status(404).send('Unknown label code');

    if (label.imageUrl) return res.redirect(302, label.imageUrl);

    const stored = await storedImage(label);
    if (!stored) return res.status(404).send('No photo for this SKU yet');

    res.set('Content-Type', stored.mimeType || 'image/webp');
    res.set('Cache-Control', 'public, max-age=300');
    res.send(Buffer.from(stored.data));
  } catch (err) {
    console.error('Public SKU image error:', err);
    res.status(500).send('Failed to load the photo');
  }
});

module.exports = router;
