const express = require('express');
const multer = require('multer');
const sharp = require('sharp');
const { PrismaClient } = require('@prisma/client');
const { authMiddleware, subscriptionMiddleware } = require('../middleware/auth');
const { ALL_PLATFORMS } = require('../utils/platforms');

const router = express.Router();
const prisma = new PrismaClient();

// How many ads a seller keeps. Each row is the full JPEG plus a thumbnail, so
// a couple of dozen is a few megabytes — enough to find last week's creative
// without turning the database into an asset store.
const MAX_HISTORY = 24;

// 4K output can come back around 6 MB, so the ceiling sits above that with
// room to spare and below anything that would be a mistake.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 12 * 1024 * 1024, files: 1 },
});

// Same gate as the generator itself: this is part of the all-platform plan.
const planGate = (req, res, next) => {
  const user = req.user;
  if (user && user.isAdmin) return next();
  const plans = Array.isArray(user?.plans) ? user.plans : [];
  if (!ALL_PLATFORMS.every((p) => plans.includes(p))) {
    return res.status(403).json({
      error: 'Ad Studio is available on the all-platform plan. Upgrade to unlock it.',
      code: 'PLAN_UPGRADE_REQUIRED',
    });
  }
  next();
};

router.use(authMiddleware, subscriptionMiddleware, planGate);

/** The shape the gallery needs — everything except the full-size bytes. */
function toSummary(row) {
  return {
    id: row.id,
    title: row.title,
    brief: row.brief,
    model: row.model,
    imageSize: row.imageSize,
    aspectRatio: row.aspectRatio,
    bytes: row.bytes,
    createdAt: row.createdAt,
    thumb: row.thumb ? Buffer.from(row.thumb).toString('base64') : null,
    thumbMime: 'image/webp',
  };
}

/** GET /api/ad-studio/history — newest first, thumbnails only. */
router.get('/history', async (req, res) => {
  try {
    const rows = await prisma.adCreative.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: MAX_HISTORY,
      select: {
        id: true, title: true, brief: true, model: true, imageSize: true,
        aspectRatio: true, bytes: true, createdAt: true, thumb: true,
      },
    });
    res.json({ ads: rows.map(toSummary), max: MAX_HISTORY });
  } catch (err) {
    console.error('[ad-studio] history failed', err);
    res.status(500).json({ error: 'Could not load your saved ads.' });
  }
});

/** GET /api/ad-studio/history/:id — the full-size image for one ad. */
router.get('/history/:id', async (req, res) => {
  try {
    const row = await prisma.adCreative.findFirst({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!row) return res.status(404).json({ error: 'That ad is no longer saved.' });
    res.json({
      id: row.id,
      title: row.title,
      brief: row.brief,
      prompt: row.prompt,
      model: row.model,
      imageSize: row.imageSize,
      aspectRatio: row.aspectRatio,
      mimeType: row.mimeType,
      image: Buffer.from(row.data).toString('base64'),
      createdAt: row.createdAt,
    });
  } catch (err) {
    console.error('[ad-studio] fetch failed', err);
    res.status(500).json({ error: 'Could not open that ad.' });
  }
});

/**
 * POST /api/ad-studio/history
 * multipart/form-data — field "image" (the generated ad), plus title, brief
 * (JSON string), prompt, model, imageSize, aspectRatio.
 */
router.post('/history', upload.single('image'), async (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'No image was sent.' });
  if (!/^image\//.test(file.mimetype)) {
    return res.status(400).json({ error: 'That file is not an image.' });
  }

  let brief = {};
  try {
    brief = req.body.brief ? JSON.parse(req.body.brief) : {};
  } catch (e) {
    brief = {};
  }

  try {
    const thumb = await sharp(file.buffer)
      .resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();

    const row = await prisma.adCreative.create({
      data: {
        userId: req.user.id,
        title: String(req.body.title || '').trim().slice(0, 160) || null,
        brief,
        prompt: String(req.body.prompt || '').slice(0, 20000),
        model: String(req.body.model || '').slice(0, 60),
        imageSize: String(req.body.imageSize || '').slice(0, 10),
        aspectRatio: String(req.body.aspectRatio || '').slice(0, 10),
        data: file.buffer,
        mimeType: file.mimetype,
        bytes: file.size,
        thumb,
      },
      select: {
        id: true, title: true, brief: true, model: true, imageSize: true,
        aspectRatio: true, bytes: true, createdAt: true, thumb: true,
      },
    });

    // Prune anything past the cap. Done after the insert so a save never fails
    // because the tidying did — the seller's new ad is the thing that matters.
    try {
      const stale = await prisma.adCreative.findMany({
        where: { userId: req.user.id },
        orderBy: { createdAt: 'desc' },
        skip: MAX_HISTORY,
        select: { id: true },
      });
      if (stale.length) {
        await prisma.adCreative.deleteMany({ where: { id: { in: stale.map((s) => s.id) } } });
      }
    } catch (e) {
      console.error('[ad-studio] prune failed', e);
    }

    res.json({ ad: toSummary(row) });
  } catch (err) {
    console.error('[ad-studio] save failed', err);
    res.status(500).json({ error: 'Could not save that ad to your history.' });
  }
});

/** DELETE /api/ad-studio/history/:id */
router.delete('/history/:id', async (req, res) => {
  try {
    const { count } = await prisma.adCreative.deleteMany({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!count) return res.status(404).json({ error: 'That ad is no longer saved.' });
    res.json({ ok: true });
  } catch (err) {
    console.error('[ad-studio] delete failed', err);
    res.status(500).json({ error: 'Could not delete that ad.' });
  }
});

module.exports = router;
