import React, { useState, useEffect, useRef, useCallback } from 'react';
import api from '../utils/api';
import './SkuLabels.css';

const PER_SHEET = 16;
const DEFAULT_QTY = 5; // one sheet of 16 covers three products at a time
const blankRow = () => ({ sku: '', qty: String(DEFAULT_QTY) });

/**
 * Turns a block copied out of the catalogue sheet into one row per SKU.
 *
 * Sheets puts a tab between columns and a newline between rows, so a
 * selection arrives here as a grid. Only the first column is read — the
 * SKU — and the rest of a wide paste is dropped, because everything else
 * about a product is already held somewhere better. The one exception is a
 * paste exactly two columns wide whose second column is a plain number:
 * that is a list of SKUs and how many of each are wanted.
 */
export function parseSheetPaste(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.trim());
  if (!lines.length) return [];

  const grid = lines.map((line) => line.split('\t').map((cell) => cell.trim().replace(/^"|"$/g, '')));
  // Drop the sheet's own heading if it was inside the selection.
  if (grid.length > 1 && /^sku(\s*id)?$/i.test(grid[0][0] || '')) grid.shift();

  const width = Math.max(...grid.map((row) => row.length));
  const asCount = width === 2 && grid.every((row) => !row[1] || /^\d{1,4}$/.test(row[1]));

  return grid
    .filter((row) => row[0])
    .map((row) => (asCount && row[1] ? { sku: row[0], qty: parseInt(row[1], 10) } : { sku: row[0] }));
}

export default function SkuLabels() {
  const [tab, setTab] = useState('print');

  // ── the print queue ──
  const [rows, setRows] = useState([blankRow(), blankRow(), blankRow()]);
  const [startAt, setStartAt] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [guides, setGuides] = useState(false);
  const [footer, setFooter] = useState('Scan for product photo');
  const [seller, setSeller] = useState('Shoppix Co');
  const [thankYou, setThankYou] = useState('THANK YOU FOR YOUR ORDER');
  const [building, setBuilding] = useState(false);
  const [pdfUrl, setPdfUrl] = useState(null);

  // ── the link list ──
  const [labels, setLabels] = useState([]);
  const [stats, setStats] = useState({ total: 0, withUrl: 0 });
  const [search, setSearch] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState({});
  const [bulk, setBulk] = useState('');

  const [toast, setToast] = useState(null);
  const frameRef = useRef(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
  };

  const loadLabels = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await api.get('/sku-labels', {
        params: { search, missingUrl: onlyMissing ? '1' : undefined },
      });
      setLabels(data.labels || []);
      setStats({ total: data.total || 0, withUrl: data.withUrl || 0 });
    } catch (err) {
      showToast(err.response?.data?.error || 'Could not load the label list', 'error');
    } finally {
      setLoading(false);
    }
  }, [search, onlyMissing]);

  useEffect(() => {
    const t = setTimeout(loadLabels, 250);
    return () => clearTimeout(t);
  }, [loadLabels]);

  // A blob URL lives until it is revoked; without this every rebuild leaks one.
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  const setRow = (i, patch) =>
    setRows((list) => list.map((r, n) => (n === i ? { ...r, ...patch } : r)));
  const addRow = () => setRows((list) => [...list, blankRow()]);
  const removeRow = (i) =>
    setRows((list) => (list.length === 1 ? [blankRow()] : list.filter((_, n) => n !== i)));

  /**
   * A block pasted straight out of the catalogue sheet becomes one row per
   * SKU, rather than twenty-three SKUs crammed into a single box.
   */
  const handleSkuPaste = (index, event) => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (!/[\n\t]/.test(text.trim())) return; // an ordinary one-cell paste
    event.preventDefault();

    const parsed = parseSheetPaste(text);
    if (!parsed.length) return;

    // Whatever was already typed in the quantity box is what the pasted SKUs
    // get, so "set the count, paste the column" does the obvious thing.
    const fallbackQty = rows[index]?.qty || String(DEFAULT_QTY);
    setRows((list) => {
      const next = [...list];
      next.splice(index, 1, ...parsed.map((row) => ({
        sku: row.sku,
        qty: String(row.qty || fallbackQty),
      })));
      if (next[next.length - 1].sku) next.push(blankRow());
      return next;
    });
    showToast(`${parsed.length} SKU${parsed.length === 1 ? '' : 's'} pasted`);
  };

  const queued = rows
    .map((r) => ({ sku: r.sku.trim(), qty: parseInt(r.qty, 10) || 0 }))
    .filter((r) => r.sku && r.qty > 0);
  const totalStickers = queued.reduce((sum, r) => sum + r.qty, 0);
  // The first sheet starts at `startAt`, so it holds fewer than a full 16.
  const sheets = totalStickers
    ? 1 + Math.max(0, Math.ceil((totalStickers - (PER_SHEET - startAt + 1)) / PER_SHEET))
    : 0;

  const buildSheet = async () => {
    if (!queued.length) return showToast('Add a SKU and how many you need', 'error');
    try {
      setBuilding(true);
      const { data } = await api.post(
        '/sku-labels/sheet',
        { items: queued, startAt, offsetX, offsetY, guides, footer, seller, thankYou },
        { responseType: 'blob' },
      );
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      setPdfUrl(URL.createObjectURL(new Blob([data], { type: 'application/pdf' })));
      showToast(`${totalStickers} sticker${totalStickers === 1 ? '' : 's'} ready`);
      loadLabels();
    } catch (err) {
      // An error response to a blob request arrives as a Blob, not as JSON.
      let message = 'Could not build the sheet';
      try { message = JSON.parse(await err.response.data.text()).error || message; } catch { /* keep default */ }
      showToast(message, 'error');
    } finally {
      setBuilding(false);
    }
  };

  const printSheet = () => {
    const frame = frameRef.current;
    if (!frame) return;
    try {
      frame.contentWindow.focus();
      frame.contentWindow.print();
    } catch {
      window.open(pdfUrl, '_blank');
    }
  };

  const saveUrl = async (label) => {
    const value = (drafts[label.id] ?? label.imageUrl ?? '').trim();
    try {
      const { data } = await api.patch(`/sku-labels/${label.id}`, { imageUrl: value });
      setLabels((list) => list.map((l) => (l.id === label.id ? data.label : l)));
      setDrafts((d) => { const c = { ...d }; delete c[label.id]; return c; });
      showToast(value ? `Link saved for ${label.sku}` : `Link cleared for ${label.sku}`);
      loadLabels();
    } catch (err) {
      showToast(err.response?.data?.error || 'Could not save that link', 'error');
    }
  };

  const saveBulk = async () => {
    // One SKU and one link per line, separated by a tab or a comma — which is
    // what a two-column paste out of a spreadsheet already looks like.
    const parsed = bulk
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const parts = line.split(/\t|,(?=\s*https?:)|\s{2,}/).map((p) => p.trim()).filter(Boolean);
        return { sku: parts[0], imageUrl: parts.slice(1).join('') };
      })
      .filter((r) => r.sku && r.imageUrl);

    if (!parsed.length) return showToast('Put a SKU and a link on each line', 'error');
    try {
      const { data } = await api.post('/sku-labels/urls', { rows: parsed });
      showToast(
        `${data.saved} link${data.saved === 1 ? '' : 's'} saved` +
        (data.rejected?.length ? ` · ${data.rejected.length} skipped, not a http link` : ''),
        data.saved ? 'success' : 'error',
      );
      setBulk('');
      loadLabels();
    } catch (err) {
      showToast(err.response?.data?.error || 'Could not save those links', 'error');
    }
  };

  return (
    <div className="labels-page">
      <div className="labels-header">
        <div>
          <h1>SKU Stickers</h1>
          <p>Print SKU labels on the 16-up A4 sheet, each with a QR that opens the product photo.</p>
        </div>
        <div className="labels-tabs">
          <button className={tab === 'print' ? 'on' : ''} onClick={() => setTab('print')}>Print stickers</button>
          <button className={tab === 'links' ? 'on' : ''} onClick={() => setTab('links')}>
            Product links
            {stats.total > stats.withUrl && <span className="pill">{stats.total - stats.withUrl}</span>}
          </button>
        </div>
      </div>

      {tab === 'print' ? (
        <div className="labels-grid">
          <div className="card">
            <h2>What to print</h2>
            <p className="hint">
              Copy a column of SKUs out of the catalogue sheet and paste it into any
              SKU box — you get one row each.
            </p>
            <div className="queue-head"><span>SKU ID</span><span>Stickers</span><span /></div>
            {rows.map((row, i) => (
              <div className="queue-row" key={i}>
                <input
                  value={row.sku}
                  placeholder="BED-SHT-QN-FLORAL-BLUE"
                  onChange={(e) => setRow(i, { sku: e.target.value })}
                  onPaste={(e) => handleSkuPaste(i, e)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && i === rows.length - 1) addRow(); }}
                />
                <input
                  type="number" min="1" value={row.qty} placeholder="16"
                  onChange={(e) => setRow(i, { qty: e.target.value })}
                />
                <button className="x" onClick={() => removeRow(i)} title="Remove">×</button>
              </div>
            ))}
            <button className="ghost" onClick={addRow}>+ Add another SKU</button>

            <div className="tally">
              {totalStickers
                ? <><strong>{totalStickers}</strong> sticker{totalStickers === 1 ? '' : 's'} · {sheets} sheet{sheets === 1 ? '' : 's'}</>
                : <span className="muted">Nothing queued yet</span>}
            </div>

            <h2 className="spaced">Where on the sheet</h2>
            <p className="hint">Feed a part-used sheet back in and start at the first empty label.</p>
            <div className="slot-grid">
              {Array.from({ length: PER_SHEET }, (_, i) => (
                <button
                  key={i}
                  className={`slot ${i + 1 === startAt ? 'start' : ''} ${i + 1 < startAt ? 'used' : ''}`}
                  onClick={() => setStartAt(i + 1)}
                  title={`Start at label ${i + 1}`}
                >{i + 1}</button>
              ))}
            </div>

            <details className="tune">
              <summary>Printer alignment</summary>
              <p className="hint">
                If the print sits a little off the die cut, nudge it here. Tick the outlines
                and print once on plain paper, then hold it against a sticker sheet.
              </p>
              <div className="tune-row">
                <label>Right <input type="number" step="0.5" value={offsetX} onChange={(e) => setOffsetX(Number(e.target.value))} /> mm</label>
                <label>Down <input type="number" step="0.5" value={offsetY} onChange={(e) => setOffsetY(Number(e.target.value))} /> mm</label>
              </div>
              <label className="check"><input type="checkbox" checked={guides} onChange={(e) => setGuides(e.target.checked)} /> Draw the label outlines</label>
              <label className="field">
                Small line under the SKU
                <input value={footer} onChange={(e) => setFooter(e.target.value)} placeholder="Leave empty for none" />
              </label>
              <label className="field">
                Seller, bottom left
                <input value={seller} onChange={(e) => setSeller(e.target.value)} placeholder="Leave empty for none" />
              </label>
              <label className="field">
                Thank-you, bottom right
                <input value={thankYou} onChange={(e) => setThankYou(e.target.value)} placeholder="Leave empty for none" />
              </label>
            </details>

            <button className="primary" onClick={buildSheet} disabled={building || !queued.length}>
              {building ? 'Building…' : 'Build the sheet'}
            </button>
          </div>

          <div className="card preview-card">
            <div className="preview-head">
              <h2>Preview</h2>
              {pdfUrl && (
                <div className="preview-actions">
                  <button className="ghost" onClick={printSheet}>Print</button>
                  <a className="ghost" href={pdfUrl} download="sku-labels.pdf">Download</a>
                </div>
              )}
            </div>
            {pdfUrl ? (
              <iframe ref={frameRef} title="Label sheet" src={pdfUrl} className="preview-frame" />
            ) : (
              <div className="preview-empty">
                <div className="sheet-sketch">{Array.from({ length: PER_SHEET }, (_, i) => <span key={i} />)}</div>
                <p>Build the sheet to see it here.</p>
                <p className="hint">Print at 100% — no “fit to page”, or every label lands short.</p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="card">
          <h2>Where each QR leads</h2>
          <p className="hint">
            The QR on a sticker never carries the photo’s address — it carries a short link
            back here. Fill the address in whenever the photos go up, and every sticker
            already stuck on a carton starts showing the new picture. {stats.withUrl} of {stats.total} filled in.
          </p>

          <div className="list-tools">
            <input placeholder="Search a SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="check">
              <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} />
              Only the ones still empty
            </label>
          </div>

          {loading ? <p className="muted">Loading…</p> : !labels.length ? (
            <p className="muted">No stickers printed yet. Print some and they will appear here.</p>
          ) : (
            <table className="links-table">
              <thead>
                <tr><th>SKU</th><th>QR leads to</th><th>Product photo address</th><th /></tr>
              </thead>
              <tbody>
                {labels.map((label) => {
                  const draft = drafts[label.id];
                  const dirty = draft !== undefined && draft !== (label.imageUrl || '');
                  return (
                    <tr key={label.id} className={label.imageUrl ? '' : 'no-link'}>
                      <td>
                        <strong>{label.sku}</strong>
                        <span className="muted small">{label.printedCount} printed</span>
                      </td>
                      <td>
                        <a href={label.url} target="_blank" rel="noreferrer" className="code">/p/{label.code}</a>
                      </td>
                      <td>
                        <input
                          value={draft !== undefined ? draft : (label.imageUrl || '')}
                          placeholder="https://…  (fill in later)"
                          onChange={(e) => setDrafts((d) => ({ ...d, [label.id]: e.target.value }))}
                          onKeyDown={(e) => { if (e.key === 'Enter') saveUrl(label); }}
                        />
                      </td>
                      <td>
                        <button className="ghost" disabled={!dirty} onClick={() => saveUrl(label)}>Save</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          <h2 className="spaced">Fill in a lot at once</h2>
          <p className="hint">One line per product: the SKU, then the link, separated by a tab or a comma.</p>
          <textarea
            className="bulk"
            rows="6"
            value={bulk}
            onChange={(e) => setBulk(e.target.value)}
            placeholder={'BED-SHT-QN-FLORAL-BLUE\thttps://cdn.example.com/floral-blue.jpg\nCUSH-16-VELVET-GREY\thttps://cdn.example.com/velvet-grey.jpg'}
          />
          <button className="primary" onClick={saveBulk} disabled={!bulk.trim()}>Save these links</button>
        </div>
      )}

      {toast && <div className={`labels-toast ${toast.type}`}>{toast.msg}</div>}
    </div>
  );
}
