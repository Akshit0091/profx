const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authMiddleware, subscriptionMiddleware } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

// NOTE: no platformMiddleware. A purchase order to a bedsheet supplier has
// nothing to do with which marketplace the stock is later sold on, so these
// records are scoped by userId alone.
router.use(authMiddleware, subscriptionMiddleware);

const clean = (v) => (typeof v === 'string' ? v.trim() : '');
const orNull = (v) => clean(v) || null;

const shape = (s) => ({
  id: s.id,
  name: s.name,
  address: s.address || '',
  phone: s.phone || '',
  gstin: s.gstin || '',
});

// ---------- SUPPLIERS ----------
// Saved so the address is typed once and reused on every later order.

router.get('/suppliers', async (req, res) => {
  try {
    const suppliers = await prisma.supplier.findMany({
      where: { userId: req.user.id },
      orderBy: { name: 'asc' },
    });
    res.json({ suppliers: suppliers.map(shape) });
  } catch (e) {
    console.error('List suppliers failed:', e);
    res.status(500).json({ error: 'Could not load suppliers' });
  }
});

router.post('/suppliers', async (req, res) => {
  try {
    const name = clean(req.body?.name);
    if (!name) return res.status(400).json({ error: 'Supplier name is required' });

    const supplier = await prisma.supplier.create({
      data: {
        userId: req.user.id,
        name,
        address: orNull(req.body?.address),
        phone: orNull(req.body?.phone),
        gstin: orNull(req.body?.gstin),
      },
    });
    res.json({ supplier: shape(supplier) });
  } catch (e) {
    // @@unique([userId, name]) — a second supplier of the same name is almost
    // always a duplicate entry rather than a genuinely different shop.
    if (e.code === 'P2002') {
      return res.status(409).json({ error: 'A supplier with that name is already saved' });
    }
    console.error('Create supplier failed:', e);
    res.status(500).json({ error: 'Could not save supplier' });
  }
});

router.put('/suppliers/:id', async (req, res) => {
  try {
    const name = clean(req.body?.name);
    if (!name) return res.status(400).json({ error: 'Supplier name is required' });

    // updateMany, not update: it scopes the write to this user, so an id
    // belonging to somebody else matches nothing instead of being edited.
    const { count } = await prisma.supplier.updateMany({
      where: { id: req.params.id, userId: req.user.id },
      data: {
        name,
        address: orNull(req.body?.address),
        phone: orNull(req.body?.phone),
        gstin: orNull(req.body?.gstin),
      },
    });
    if (!count) return res.status(404).json({ error: 'Supplier not found' });

    const supplier = await prisma.supplier.findUnique({ where: { id: req.params.id } });
    res.json({ supplier: shape(supplier) });
  } catch (e) {
    if (e.code === 'P2002') {
      return res.status(409).json({ error: 'A supplier with that name is already saved' });
    }
    console.error('Update supplier failed:', e);
    res.status(500).json({ error: 'Could not update supplier' });
  }
});

router.delete('/suppliers/:id', async (req, res) => {
  try {
    const { count } = await prisma.supplier.deleteMany({
      where: { id: req.params.id, userId: req.user.id },
    });
    if (!count) return res.status(404).json({ error: 'Supplier not found' });
    res.json({ ok: true });
  } catch (e) {
    console.error('Delete supplier failed:', e);
    res.status(500).json({ error: 'Could not delete supplier' });
  }
});

// ---------- PO NUMBER ----------
// Indian financial year runs April to March, so an order raised in January
// 2027 still belongs to FY 2026-27 and must carry the same "2627" as one
// raised in December 2026.
function financialYearCode(d = new Date()) {
  const y = d.getFullYear();
  const startYear = d.getMonth() >= 3 ? y : y - 1; // month 3 === April
  return String(startYear % 100).padStart(2, '0') + String((startYear + 1) % 100).padStart(2, '0');
}

function poNumberFor(seq) {
  return 'SPX/' + financialYearCode() + '/' + String(seq).padStart(4, '0');
}

// Peek: what the next number would be, without spending it. Opening the
// page should not burn a number, or the series ends up full of holes from
// orders nobody raised.
router.get('/po-number', async (req, res) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { shoppixPoSeq: true },
    });
    res.json({ poNumber: poNumberFor((user?.shoppixPoSeq || 0) + 1), reserved: false });
  } catch (e) {
    console.error('PO number peek failed:', e);
    res.status(500).json({ error: 'Could not work out the next PO number' });
  }
});

// Reserve: spends the number. Called when the order is actually printed.
// A gap is still harmless if a print is abandoned; two orders sharing a
// number would not be.
router.post('/po-number', async (req, res) => {
  try {
    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: { shoppixPoSeq: { increment: 1 } },
      select: { shoppixPoSeq: true },
    });
    res.json({ poNumber: poNumberFor(user.shoppixPoSeq), reserved: true });
  } catch (e) {
    console.error('PO number failed:', e);
    res.status(500).json({ error: 'Could not generate a PO number' });
  }
});

module.exports = router;
