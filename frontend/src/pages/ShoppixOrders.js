import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../utils/api';
import ShoppixLetterhead, { SHOPPIX } from '../components/ShoppixLetterhead';
import './ShoppixOrders.css';

const BLANK_SUPPLIER = { id: '', name: '', address: '', phone: '', gstin: '' };

const DEFAULT_NOTES =
  'Pack SKU-wise and mark every bundle with the SKU printed above.\n'
  + 'Share dispatch details on WhatsApp ' + SHOPPIX.phone + ' once handed over.';

const emptyRow = () => ({ key: Math.random().toString(36).slice(2), sku: '', category: '', qty: '' });

// The PO number as a file name. Slashes separate folders, so SPX/2627/0012
// cannot be one - and a browser that strips them would leave SPX26270012,
// which nobody can read back as a PO number.
export function printFileName(poNumber) {
  const cleaned = String(poNumber || '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-+/g, '-')
    .replace(/^[-\s]+|[-\s]+$/g, '');
  return cleaned || 'Purchase Order';
}

const today = () => {
  // Local date, not toISOString() - that shifts to UTC and can print
  // yesterday's date for anyone east of Greenwich, India included.
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
};

// Accepts rows pasted from a spreadsheet: tab or comma separated, as
// "SKU, Category, Qty" or just "SKU, Qty". The quantity is taken from the
// last numeric column so both shapes land in the right place.
export function parsePastedRows(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    // A spreadsheet paste is tab separated, and a category of its own often
    // carries a comma ("Double bed, fitted elastic"). So tabs win wherever
    // the line has any, and only a line without them is split on commas.
    // Split on the tab itself rather than a /\t/ regex: a literal control
    // character in a regex trips eslint's no-control-regex, and the
    // production build is made with warnings treated as errors.
    const parts = (line.indexOf('\t') >= 0 ? line.split('\t') : line.split(/[,;]|\s{3,}/))
      .map((p) => p.trim()).filter(Boolean);
    if (!parts.length) continue;

    const sku = parts[0];
    let qty = '';
    let category = '';
    if (parts.length >= 2 && /^\d+$/.test(parts[parts.length - 1])) {
      qty = parts[parts.length - 1];
      category = parts.slice(1, parts.length - 1).join(' ');
    } else {
      category = parts.slice(1).join(' ');
    }
    out.push({ key: Math.random().toString(36).slice(2), sku, category, qty });
  }
  return out;
}

export default function ShoppixOrders() {
  const [suppliers, setSuppliers] = useState([]);
  const [supplierId, setSupplierId] = useState('');
  const [form, setForm] = useState(BLANK_SUPPLIER);
  const [editing, setEditing] = useState(false);
  const [savingSupplier, setSavingSupplier] = useState(false);

  const [poNumber, setPoNumber] = useState('');
  // Whether the number on screen has actually been spent, and whether the
  // user typed their own. Both decide if printing needs to reserve one.
  const [poReserved, setPoReserved] = useState(false);
  const [poManual, setPoManual] = useState(false);
  const [date, setDate] = useState(today());
  const [notes, setNotes] = useState(DEFAULT_NOTES);
  const [rows, setRows] = useState([emptyRow(), emptyRow(), emptyRow()]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [paste, setPaste] = useState('');

  // The signature printed above "Authorised signatory", as a data URL. It is
  // fetched from the backend rather than served out of frontend/public,
  // because this repository is public.
  const [signature, setSignature] = useState(null);
  const [signatureBusy, setSignatureBusy] = useState(false);
  const signatureInputRef = useRef(null);

  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [scale, setScale] = useState(1);
  const previewRef = useRef(null);

  const selected = useMemo(
    () => suppliers.find((s) => s.id === supplierId) || null,
    [suppliers, supplierId],
  );

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await api.get('/shoppix-orders/suppliers');
      setSuppliers(res.data.suppliers || []);
      return res.data.suppliers || [];
    } catch {
      setError('Could not load saved suppliers');
      return [];
    }
  }, []);

  // Peek, so merely opening the page costs nothing.
  const peekPoNumber = useCallback(async () => {
    try {
      const res = await api.get('/shoppix-orders/po-number');
      setPoNumber(res.data.poNumber);
      setPoReserved(false);
      setPoManual(false);
    } catch {
      setError('Could not work out the next PO number - type one in instead');
    }
  }, []);

  // Spend the number. Done when the order is printed, or on demand.
  const reservePoNumber = useCallback(async () => {
    try {
      const res = await api.post('/shoppix-orders/po-number');
      setPoNumber(res.data.poNumber);
      setPoReserved(true);
      setPoManual(false);
      return res.data.poNumber;
    } catch {
      setError('Could not reserve a PO number');
      return null;
    }
  }, []);

  const asDataUrl = (res) => (
    res.signature ? 'data:' + (res.mimeType || 'image/png') + ';base64,' + res.signature : null
  );

  const loadSignature = useCallback(async () => {
    try {
      const res = await api.get('/shoppix-orders/signature');
      setSignature(asDataUrl(res.data));
    } catch {
      // Not worth an error banner: the order prints fine with blank
      // signing space, which is what a failure leaves behind.
      setSignature(null);
    }
  }, []);

  const uploadSignature = async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setError('Choose an image file - a PNG with a transparent background prints best');
      return;
    }
    setError('');
    setSignatureBusy(true);
    try {
      const body = new FormData();
      body.append('image', file);
      const res = await api.post('/shoppix-orders/signature', body);
      setSignature(asDataUrl(res.data));
      setNotice('Signature saved - it will print on every order from now on');
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not save that signature');
    } finally {
      setSignatureBusy(false);
      if (signatureInputRef.current) signatureInputRef.current.value = '';
    }
  };

  const removeSignature = async () => {
    setSignatureBusy(true);
    try {
      await api.delete('/shoppix-orders/signature');
      setSignature(null);
      setNotice('Signature removed - orders will print with blank signing space');
    } catch (e) {
      setError(e?.response?.data?.error || 'Could not remove the signature');
    } finally {
      setSignatureBusy(false);
    }
  };

  useEffect(() => {
    loadSuppliers();
    peekPoNumber();
    loadSignature();
  }, [loadSuppliers, peekPoNumber, loadSignature]);

  // An A4 sheet is 794px wide and the content column is often narrower, so
  // the preview is scaled to fit instead of scrolling sideways.
  useEffect(() => {
    if (!showPreview) return undefined;
    const fit = () => {
      const box = previewRef.current;
      if (!box) return;
      const available = box.clientWidth - 44;
      const sheet = 794;
      setScale(available < sheet ? Math.max(0.3, available / sheet) : 1);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [showPreview]);

  const startNewSupplier = () => {
    setSupplierId('');
    setForm(BLANK_SUPPLIER);
    setEditing(true);
    setError('');
  };

  const startEditSupplier = () => {
    if (!selected) return;
    setForm(selected);
    setEditing(true);
    setError('');
  };

  const saveSupplier = async () => {
    const name = form.name.trim();
    if (!name) { setError('Give the supplier a name before saving'); return; }
    setSavingSupplier(true);
    setError('');
    try {
      const body = {
        name,
        address: form.address.trim(),
        phone: form.phone.trim(),
        gstin: form.gstin.trim(),
      };
      const res = form.id
        ? await api.put('/shoppix-orders/suppliers/' + form.id, body)
        : await api.post('/shoppix-orders/suppliers', body);
      await loadSuppliers();
      setSupplierId(res.data.supplier.id);
      setEditing(false);
      setNotice('Supplier saved - it will be there next time too');
    } catch (e) {
      setError(e.response?.data?.error || 'Could not save the supplier');
    } finally {
      setSavingSupplier(false);
    }
  };

  const deleteSupplier = async () => {
    if (!selected) return;
    if (!window.confirm('Remove "' + selected.name + '" from saved suppliers?')) return;
    try {
      await api.delete('/shoppix-orders/suppliers/' + selected.id);
      setSupplierId('');
      setEditing(false);
      await loadSuppliers();
      setNotice('Supplier removed');
    } catch {
      setError('Could not remove the supplier');
    }
  };

  const setRow = (key, patch) =>
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addRow = () => setRows((prev) => [...prev, emptyRow()]);
  const removeRow = (key) =>
    setRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : [emptyRow()]));

  const applyPaste = () => {
    const parsed = parsePastedRows(paste);
    if (!parsed.length) { setError('Nothing recognisable in that paste'); return; }
    // Drop the blank starter rows so a paste does not leave gaps above it.
    setRows((prev) => {
      const kept = prev.filter((r) => r.sku.trim());
      return [...kept, ...parsed];
    });
    setPaste('');
    setPasteOpen(false);
    setError('');
    setNotice('Added ' + parsed.length + ' line' + (parsed.length === 1 ? '' : 's'));
  };

  const filled = rows.filter((r) => r.sku.trim());
  const totalQty = filled.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);

  const supplierForPrint = selected || { ...BLANK_SUPPLIER, name: form.name };

  const openPreview = () => {
    if (!selected && !form.name.trim()) { setError('Pick or add a supplier first'); return; }
    if (!filled.length) { setError('Add at least one SKU'); return; }
    setError('');
    setShowPreview(true);
    window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
  };

  const printOrder = async () => {
    if (!showPreview) { openPreview(); return; }
    // The number is spent here, at the point the order really goes out.
    let number = poNumber;
    if (!poManual && !poReserved) {
      const reserved = await reservePoNumber();
      if (!reserved) return;
      number = reserved;
      // Let React paint the reserved number before the print dialog grabs
      // the page, or the sheet would still show the peeked one.
      await new Promise((resolve) => window.setTimeout(resolve, 80));
    }

    // "Save as PDF" names the file after the document title, so the order
    // saves as its own PO number instead of the app's title. The title goes
    // back afterwards, whether the order was saved or the dialog cancelled.
    const previousTitle = document.title;
    document.title = printFileName(number);
    let restored = false;
    const restore = () => {
      if (restored) return;
      restored = true;
      document.title = previousTitle;
      window.removeEventListener('afterprint', restore);
    };
    window.addEventListener('afterprint', restore);
    try {
      window.print();
    } finally {
      // Chrome only returns from print() once the dialog is closed, by
      // which point the file is named. Browsers that return straight away
      // leave it to the afterprint listener above.
      restore();
    }
  };

  return (
    <div className="so-wrap">
      <h1>Shoppix Order</h1>
      <p className="so-sub">
        Raise a purchase order to a bedsheet or cushion-cover supplier on the Shoppix
        letterhead. Enter the SKU IDs and quantities, then print or save it as a PDF.
      </p>

      <div className="so-card">
        <h2>Supplier</h2>
        <div className="so-row">
          <div className="so-field grow">
            <label htmlFor="so-supplier">Saved suppliers</label>
            <select
              id="so-supplier"
              className="so-select"
              value={supplierId}
              onChange={(e) => { setSupplierId(e.target.value); setEditing(false); }}
            >
              <option value="">{suppliers.length ? 'Choose a supplier' : 'No suppliers saved yet'}</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <button type="button" className="so-btn ghost" onClick={startNewSupplier}>+ New supplier</button>
          {selected && !editing && (
            <button type="button" className="so-btn ghost" onClick={startEditSupplier}>Edit</button>
          )}
          {selected && !editing && (
            <button type="button" className="so-btn danger" onClick={deleteSupplier}>Remove</button>
          )}
        </div>

        {selected && !editing && (
          <p className="so-hint" style={{ whiteSpace: 'pre-line', marginTop: 10 }}>
            {[selected.address, selected.phone, selected.gstin ? 'GSTIN ' + selected.gstin : '']
              .filter(Boolean).join('\n')}
          </p>
        )}

        {editing && (
          <div style={{ marginTop: 12 }}>
            <div className="so-row">
              <div className="so-field grow">
                <label htmlFor="so-name">Name</label>
                <input
                  id="so-name" className="so-input" value={form.name}
                  placeholder="Maa Vaishno Textiles"
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                />
              </div>
              <div className="so-field grow">
                <label htmlFor="so-phone">Phone</label>
                <input
                  id="so-phone" className="so-input" value={form.phone}
                  placeholder="+91 98000 00000"
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div className="so-field grow">
                <label htmlFor="so-gstin">GSTIN (optional)</label>
                <input
                  id="so-gstin" className="so-input" value={form.gstin}
                  onChange={(e) => setForm({ ...form, gstin: e.target.value })}
                />
              </div>
            </div>
            <div className="so-field" style={{ marginTop: 10 }}>
              <label htmlFor="so-address">Address</label>
              <textarea
                id="so-address" className="so-area" value={form.address}
                placeholder={'Plot 22, Power House Road\nPanipat, Haryana 132103'}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
              />
            </div>
            <div className="so-row" style={{ marginTop: 10 }}>
              <button type="button" className="so-btn primary" disabled={savingSupplier} onClick={saveSupplier}>
                {savingSupplier ? 'Saving...' : 'Save supplier'}
              </button>
              <button type="button" className="so-btn ghost" onClick={() => setEditing(false)}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      <div className="so-card">
        <h2>Order details</h2>
        <div className="so-row">
          <div className="so-field">
            <label htmlFor="so-po">PO number</label>
            <input
              id="so-po" className="so-input" style={{ width: 190 }} value={poNumber}
              onChange={(e) => { setPoNumber(e.target.value); setPoManual(true); }}
            />
          </div>
          <button type="button" className="so-btn ghost" onClick={reservePoNumber}>Next number</button>
          <div className="so-field">
            <label htmlFor="so-date">Date</label>
            <input
              id="so-date" type="date" className="so-input" style={{ width: 170 }}
              value={date} onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>
        <div className="so-field" style={{ marginTop: 12 }}>
          <label htmlFor="so-notes">Notes to supplier</label>
          <textarea id="so-notes" className="so-area" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="so-sig">
          <div className="so-sig-left">
            <label htmlFor="so-sig">Signature</label>
            <p className="so-hint">
              Printed above &ldquo;Authorised signatory&rdquo; on every order. Stored against
              your account, never in the code. A PNG with a transparent background prints best.
            </p>
            <input
              id="so-sig" ref={signatureInputRef} type="file" accept="image/*"
              className="so-file" disabled={signatureBusy}
              onChange={(e) => uploadSignature(e.target.files && e.target.files[0])}
            />
          </div>
          <div className="so-sig-right">
            {signature ? (
              <>
                <img className="so-sig-img" src={signature} alt="Your saved signature" />
                <button
                  type="button" className="so-btn ghost" disabled={signatureBusy}
                  onClick={removeSignature}
                >
                  Remove
                </button>
              </>
            ) : (
              <span className="so-sig-none">
                {signatureBusy ? 'Saving...' : 'No signature saved - orders print with blank signing space'}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="so-card">
        <h2>Items</h2>
        <table className="so-items">
          <thead>
            <tr>
              <th />
              <th className="col-sku">SKU ID</th>
              <th className="col-cat">Category</th>
              <th className="col-qty">Qty</th>
              <th className="col-x" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                <td>{i + 1}</td>
                <td>
                  <input
                    className="so-input so-sku-input" value={r.sku} placeholder="BS-DBL-3D-014"
                    aria-label={'SKU ID for line ' + (i + 1)}
                    onChange={(e) => setRow(r.key, { sku: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="so-input" value={r.category} placeholder="Double bed, fitted elastic"
                    aria-label={'Category for line ' + (i + 1)}
                    onChange={(e) => setRow(r.key, { category: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="so-input" type="number" min="1" value={r.qty}
                    aria-label={'Quantity for line ' + (i + 1)}
                    onChange={(e) => setRow(r.key, { qty: e.target.value })}
                  />
                </td>
                <td>
                  <button type="button" className="so-x" onClick={() => removeRow(r.key)} aria-label="Remove line">
                    &times;
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="so-row" style={{ marginTop: 10 }}>
          <button type="button" className="so-btn ghost" onClick={addRow}>+ Add line</button>
          <button type="button" className="so-btn ghost" onClick={() => setPasteOpen((v) => !v)}>
            {pasteOpen ? 'Close paste box' : 'Paste from sheet'}
          </button>
        </div>

        {pasteOpen && (
          <div style={{ marginTop: 10 }}>
            <textarea
              className="so-area" value={paste} onChange={(e) => setPaste(e.target.value)}
              placeholder={'BS-DBL-3D-014\tDouble bed, fitted elastic\t24\nCC-16X16-VEL-07\tCushion cover, velvet\t36'}
              style={{ minHeight: 110 }}
            />
            <p className="so-hint">
              One line per SKU. Columns can be separated by tabs or commas, as
              &ldquo;SKU, Category, Qty&rdquo; or just &ldquo;SKU, Qty&rdquo;.
            </p>
            <button type="button" className="so-btn primary" onClick={applyPaste}>Add these lines</button>
          </div>
        )}

        <div className="so-summary">
          <span><b>{filled.length}</b> SKU{filled.length === 1 ? '' : 's'}</span>
          <span>Total quantity <b>{totalQty}</b></span>
          <div style={{ flex: 1 }} />
          <button type="button" className="so-btn primary" onClick={openPreview}>
            {showPreview ? 'Refresh preview' : 'Preview order'}
          </button>
          <button type="button" className="so-btn print" onClick={printOrder}>Print / Save PDF</button>
        </div>

        {error && <p className="so-err">{error}</p>}
        {notice && !error && <p className="so-ok">{notice}</p>}
      </div>

      {showPreview && (
        <div className="so-preview" ref={previewRef}>
          {/* zoom, not transform: it shrinks the layout box too, so a
              scaled-down sheet leaves no empty space under it. */}
          <div className="so-scale" style={{ zoom: scale }}>
            <ShoppixLetterhead
              supplier={supplierForPrint}
              poNumber={poNumber}
              date={date}
              rows={filled}
              notes={notes}
              signature={signature}
            />
          </div>
        </div>
      )}
    </div>
  );
}
