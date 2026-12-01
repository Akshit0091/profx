import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../utils/api';
import './AmazonShipping.css';

const inr = (n) => (n == null ? '—' : '₹' + Number(n).toLocaleString('en-IN'));
const date = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

/**
 * Books Amazon orders with Xpressbees and prints the labels.
 *
 * The screen is built around one fact: booking spends money and cannot be
 * taken back without cancelling. So nothing is booked until the seller has
 * seen the whole list with weights on it, orders already booked are shown as
 * such and cannot be picked, and the labels can be printed again afterwards
 * as often as needed.
 */
// The carriers the label reader knows by name, so a seller's pick and a name
// read off a label are the same string and group together in the list above.
const CARRIERS = [
  'India Post', 'Xpressbees', 'DTDC', 'Delhivery', 'Blue Dart', 'Ekart',
  'Shadowfax', 'Ecom Express', 'Smart Express', 'Professional Couriers',
  'Trackon', 'Gati', 'Safexpress', 'Amazon Shipping', 'Shiprocket',
];

export default function AmazonShipping() {
  const [config, setConfig] = useState(null);
  const [orders, setOrders] = useState([]);
  const [picked, setPicked] = useState(() => new Set());
  const [defaultWeight, setDefaultWeight] = useState(500);
  const [parsing, setParsing] = useState(false);
  const [booking, setBooking] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [linking, setLinking] = useState(false);
  const [linkResult, setLinkResult] = useState(null);
  // Who the seller says is carrying these, for the labels and the spreadsheet
  // exports that name nobody. Blank means "whatever the document says".
  const [statedCourier, setStatedCourier] = useState('');
  // Which courier the next batch is booked with. Xpressbees unless chosen
  // otherwise, which is what every booking before this existed used.
  const [bookWith, setBookWith] = useState('xpressbees');
  // Pincodes the chosen courier will not deliver to, found before booking
  // rather than one refusal at a time. null means "not checked"; an empty set
  // means checked and all fine. The difference matters: a check that could not
  // be made must never read as "none of these work".
  const [unserviceable, setUnserviceable] = useState(null);
  const [checkingService, setCheckingService] = useState(false);
  const [result, setResult] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState('');
  const [pickedLabels, setPickedLabels] = useState(() => new Set());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const fileRef = useRef(null);

  const loadConfig = useCallback(() => {
    api.get('/amazon-shipping/config')
      .then(({ data }) => { setConfig(data); setDefaultWeight(data.defaults?.weightGrams || 500); })
      .catch(() => setConfig({ configured: false, missing: ['(could not reach the server)'] }));
  }, []);

  const loadHistory = useCallback(() => {
    api.get('/amazon-shipping')
      .then(({ data }) => { setHistory(data.shipments || []); setHistoryError(''); })
      .catch((err) => setHistoryError(
        err.response?.data?.error || 'The list of booked parcels could not be loaded.'
      ));
  }, []);

  useEffect(() => { loadConfig(); loadHistory(); }, [loadConfig, loadHistory]);

  const bookable = orders.filter((o) => !o.booked && !o.problems?.length);

  const upload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setParsing(true); setError(''); setNotice(''); setResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const { data } = await api.post('/amazon-shipping/parse', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setOrders(data.orders);
      // Everything that can be booked starts ticked: the common case is the
      // whole file, and unticking a couple is less work than ticking forty.
      setPicked(new Set(data.orders.filter((o) => !o.booked && !o.problems.length).map((o) => o.orderId)));
      const parts = [`${data.orders.length} orders read from ${data.pages} pages`];
      if (data.alreadyBooked) parts.push(`${data.alreadyBooked} already booked`);
      if (data.skipped?.length) parts.push(`${data.skipped.length} pages could not be read`);
      setNotice(parts.join(' · '));
    } catch (err) {
      setError(err.response?.data?.error || 'Could not read that file.');
    } finally {
      setParsing(false);
    }
  };

  const toggle = (orderId) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(orderId)) next.delete(orderId); else next.add(orderId);
    return next;
  });

  const toggleLabel = (orderId) => setPickedLabels((prev) => {
    const next = new Set(prev);
    if (next.has(orderId)) next.delete(orderId); else next.add(orderId);
    return next;
  });

  // A cancelled parcel has no label worth printing, so "all" means all the
  // live ones rather than every row on screen.
  const printable = history.filter((s) => s.status !== 'cancelled');
  const allLabelsPicked = printable.length > 0 && printable.every((s) => pickedLabels.has(s.orderId));
  const toggleAllLabels = () => setPickedLabels(
    allLabelsPicked ? new Set() : new Set(printable.map((s) => s.orderId))
  );

  const setWeight = (orderId, grams) => setOrders((prev) => prev.map(
    (o) => (o.orderId === orderId ? { ...o, weightGrams: grams } : o)
  ));

  // The chosen courier as the server described it. An older backend that
  // predates this choice sends no `carriers` at all, so the single courier it
  // does know about stands in -- otherwise the Book button would sit disabled
  // for as long as the two halves were out of step.
  const carrierList = config?.carriers?.length
    ? config.carriers
    : [{ key: 'xpressbees', name: 'Xpressbees', configured: Boolean(config?.configured) }];
  const chosenCarrier = carrierList.find((c) => c.key === bookWith) || carrierList[0];

  // Ask the chosen courier which of these pincodes it serves. Re-run whenever
  // the courier or the order list changes, and never block booking on the
  // answer -- the courier itself still has the last word at booking time.
  useEffect(() => {
    let cancelled = false;
    const pincodes = [...new Set(orders
      .filter((o) => !o.booked)
      .map((o) => String(o.consigneePincode || '').replace(/\D/g, ''))
      .filter((p) => /^[1-9][0-9]{5}$/.test(p)))];

    if (!pincodes.length || !chosenCarrier?.configured) { setUnserviceable(null); return undefined; }

    setCheckingService(true);
    api.post('/amazon-shipping/serviceability', { carrier: bookWith, pincodes })
      .then(({ data }) => {
        if (cancelled) return;
        if (!data.supported) { setUnserviceable(null); return; }
        const bad = new Set(pincodes.filter((p) => !(data.serviceable?.[p] || []).length));
        setUnserviceable(bad);
      })
      .catch(() => { if (!cancelled) setUnserviceable(null); })
      .finally(() => { if (!cancelled) setCheckingService(false); });

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookWith, orders, chosenCarrier?.configured]);

  const book = async () => {
    const chosen = orders.filter((o) => picked.has(o.orderId) && !o.booked && !o.problems?.length);
    if (!chosen.length) { setError('Nothing selected to book.'); return; }
    const carrier = chosenCarrier;
    const carrierName = carrier?.name || 'Xpressbees';
    const notServed = unserviceable
      ? chosen.filter((o) => unserviceable.has(String(o.consigneePincode || '').replace(/\D/g, '')))
      : [];
    if (!window.confirm(
      `Book ${chosen.length} parcel${chosen.length === 1 ? '' : 's'} with ${carrierName}?\n\n`
      + (notServed.length
        ? `${notServed.length} of them ${notServed.length === 1 ? 'goes' : 'go'} to a pincode `
          + `${carrierName} does not list as serviceable, and will probably be refused.\n\n`
        : '')
      + (carrier?.environment === 'staging'
        ? `${carrierName} is pointed at its staging environment, so these are test bookings `
          + 'and no parcel will be collected.\n\n'
        : 'This buys a real AWB for each one and cannot be undone except by cancelling.')
    )) return;

    setBooking(true); setError(''); setNotice(''); setResult(null);
    try {
      const { data } = await api.post('/amazon-shipping/book', {
        carrier: bookWith,
        defaultWeightGrams: Number(defaultWeight) || 500,
        orders: chosen.map((o) => ({ ...o, weightGrams: Number(o.weightGrams) || Number(defaultWeight) || 500 })),
      });
      setResult(data);

      // Fold the outcome back into the table so the page matches reality
      // without the seller having to upload the file again.
      const awbByOrder = new Map([...data.booked, ...data.skipped].filter((r) => r.awb).map((r) => [r.orderId, r.awb]));
      setOrders((prev) => prev.map((o) => (awbByOrder.has(o.orderId)
        ? { ...o, booked: true, awb: awbByOrder.get(o.orderId) }
        : o)));
      setPicked(new Set());
      loadHistory();
    } catch (err) {
      setError(err.response?.data?.error || 'Booking failed.');
    } finally {
      setBooking(false);
    }
  };

  /**
   * Brings AWBs across from the Xpressbees panel's export.
   *
   * Orders booked in the panel are refused here as "already in use", and the
   * franchise API has no way to be asked what AWB they got. The export does
   * know, so it is matched against the slip already on screen — which is
   * where the addresses come from, so the slip has to be loaded first.
   */
  const linkAwbs = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setLinking(true); setError(''); setNotice(''); setLinkResult(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('orders', JSON.stringify(orders));
      form.append('defaultWeightGrams', String(Number(defaultWeight) || 500));
      // Only sent when the seller picked one; the label's own answer wins.
      if (statedCourier) form.append('courier', statedCourier);
      const { data } = await api.post('/amazon-shipping/link-awb', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setLinkResult(data);

      const awbByOrder = new Map(data.linked.map((r) => [r.orderId, r.awb]));
      setOrders((prev) => prev.map((o) => (awbByOrder.has(o.orderId)
        ? { ...o, booked: true, awb: awbByOrder.get(o.orderId) }
        : o)));
      setPicked((prev) => new Set([...prev].filter((id) => !awbByOrder.has(id))));
      loadHistory();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not read that file.');
    } finally {
      setLinking(false);
    }
  };

  const printLabels = async (orderIds, label = 'labels') => {
    if (!orderIds.length) { setError('No booked parcels to print.'); return; }
    setPrinting(true); setError('');
    try {
      const res = await api.post('/amazon-shipping/labels', { orderIds }, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `amazon-${label}-${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      window.URL.revokeObjectURL(url);
      setNotice(`${orderIds.length} label${orderIds.length === 1 ? '' : 's'} downloaded.`);
      loadHistory();
    } catch (err) {
      setError(err.response?.data?.error || 'Could not build the labels.');
    } finally {
      setPrinting(false);
    }
  };

  const cancel = async (orderId) => {
    if (!window.confirm(`Cancel the booking for ${orderId}?\n\nThe AWB is cancelled with Xpressbees and the order can be booked again.`)) return;
    try {
      await api.post('/amazon-shipping/cancel', { orderId });
      setNotice(`${orderId} cancelled.`);
      loadHistory();
      setOrders((prev) => prev.map((o) => (o.orderId === orderId ? { ...o, booked: false, awb: null } : o)));
    } catch (err) {
      setError(err.response?.data?.error || 'Could not cancel.');
    }
  };

  const justBooked = result ? [...result.booked, ...result.skipped].map((r) => r.orderId) : [];

  return (
    <div className="az-page">
      <div className="page-head">
        <div>
          <h1>Amazon Shipping</h1>
          <p className="text-muted">
            Upload the packing slip from Seller Central, set the weights, and book the parcels
            with Xpressbees. Each order can only be booked once.
          </p>
        </div>
      </div>

      {config && !config.configured && (
        <div className="az-alert az-alert-warn">
          <strong>Xpressbees is not set up yet.</strong>
          <p>
            Add these to the backend environment and restart it:{' '}
            {config.missing.map((m) => <code key={m}>{m}</code>)}
          </p>
        </div>
      )}
      {config?.courierError && (
        <div className="az-alert az-alert-warn">
          Signed in, but the courier list could not be read: {config.courierError}
        </div>
      )}
      {config?.configured && !config.courierError && config.couriers?.length > 0 && (
        <p className="az-courier">
          Booking as{' '}
          <strong>
            {config.couriers.find((c) => String(c.id) === String(config.resolvedCourierId))?.name
              || config.defaults?.service}
          </strong>{' '}
          (courier {config.resolvedCourierId}). This account also offers:{' '}
          {config.couriers.map((c) => `${c.id} ${c.name}`).join(', ')}.
        </p>
      )}

      {/* 1 — the file */}
      <section className="card az-card">
        <div className="az-card-head"><span className="az-step">1</span> Packing slip</div>
        <p className="az-note">
          In Seller Central: <strong>Orders → Print packing slips</strong>, then save as PDF.
          One file can hold the whole day.
        </p>
        <input ref={fileRef} type="file" accept="application/pdf" onChange={upload} disabled={parsing} />
        {parsing && <span className="az-busy">Reading…</span>}
      </section>

      {/* Deliberately outside the `orders.length > 0` gate below. A parcel
          booked in someone else's panel has an AWB already, and its label is
          the proof of it — so requiring a packing slip first would be demanding
          a file that answers nothing, to reach the one control that does. */}
      <section className="card az-card">
        <div className="az-card-head">Booked somewhere else?</div>
        <p className="az-note">
          No need for anything above. Upload the <strong>label PDF</strong> the courier gave
          you — one parcel per page, or several to a sheet — and the AWB and the carrier are
          read straight off it. A <strong>Booking → Export</strong> spreadsheet from the
          Xpressbees panel works too, though it only carries the AWB. Either way the parcels
          are matched by order id, so their labels can be printed from this page.
        </p>
        <div className="az-import-row">
          <label className="btn btn-secondary az-link-btn">
            {linking ? 'Reading…' : 'Import AWBs from a label or export'}
            <input type="file" accept=".pdf,.csv,.xlsx,.xls" onChange={linkAwbs} disabled={linking} hidden />
          </label>
          <label className="az-carrier-pick">
            <span>Carried by</span>
            <select
              value={statedCourier}
              onChange={(e) => setStatedCourier(e.target.value)}
              disabled={linking}
            >
              <option value="">Read it off the label</option>
              {CARRIERS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        </div>
        <p className="az-note az-link-note">
          A label that names its courier is believed over this. Pick one for the labels
          that name nobody, and for panel exports, which never do — otherwise the
          carrier is left blank rather than guessed.
        </p>
      </section>

      {orders.length > 0 && (
        <>
          {/* 2 — weights */}
          <section className="card az-card">
            <div className="az-card-head"><span className="az-step">2</span> Weight</div>
            <div className="az-weight-row">
              <label>
                Default for this batch
                <span className="az-input-wrap">
                  <input
                    type="number" min="1" max="50000" value={defaultWeight}
                    onChange={(e) => setDefaultWeight(e.target.value)}
                  />
                  <span className="az-unit">grams</span>
                </span>
              </label>
              <button
                type="button" className="btn btn-secondary"
                onClick={() => setOrders((prev) => prev.map((o) => (o.booked ? o : { ...o, weightGrams: Number(defaultWeight) || 500 })))}
              >
                Apply to all
              </button>
              <span className="az-note">Change any single parcel in the table below.</span>
            </div>
          </section>

          {/* 3 — the orders */}
          <section className="card az-card">
            <div className="az-card-head">
              <span className="az-step">3</span> Orders
              <span className="az-count">{bookable.length} ready · {orders.length - bookable.length} not bookable</span>
            </div>

            <div className="az-table-wrap">
              <table className="az-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>
                      <input
                        type="checkbox"
                        checked={bookable.length > 0 && picked.size === bookable.length}
                        onChange={(e) => setPicked(e.target.checked ? new Set(bookable.map((o) => o.orderId)) : new Set())}
                      />
                    </th>
                    <th>Order</th>
                    <th>Ship to</th>
                    <th>Item</th>
                    <th style={{ width: 120 }}>Weight</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => {
                    const blocked = o.booked || o.problems?.length > 0;
                    return (
                      <tr key={o.orderId} className={blocked ? 'is-blocked' : ''}>
                        <td>
                          <input
                            type="checkbox"
                            disabled={blocked}
                            checked={picked.has(o.orderId)}
                            onChange={() => toggle(o.orderId)}
                          />
                        </td>
                        <td>
                          <div className="mono az-order-id">{o.orderId}</div>
                          <div className="az-sub">{inr(o.amount)}</div>
                        </td>
                        <td>
                          <div>{o.consigneeName}</div>
                          <div className="az-sub">
                            {o.consigneeCity}, {o.consigneeState} {o.consigneePincode}
                          </div>
                        </td>
                        <td>
                          <div className="mono">{o.sku}</div>
                          <div className="az-sub">{o.qty} pc</div>
                        </td>
                        <td>
                          {o.booked ? (
                            <span className="az-sub">{o.weightGrams} g</span>
                          ) : (
                            <span className="az-input-wrap az-input-sm">
                              <input
                                type="number" min="1" max="50000"
                                value={o.weightGrams ?? defaultWeight}
                                onChange={(e) => setWeight(o.orderId, e.target.value)}
                              />
                              <span className="az-unit">g</span>
                            </span>
                          )}
                        </td>
                        <td>
                          {o.booked ? (
                            <>
                              <span className="az-badge az-badge-ok">Booked</span>
                              <div className="mono az-sub">{o.awb}</div>
                            </>
                          ) : o.problems?.length ? (
                            <span className="az-badge az-badge-bad" title={o.problems.join(', ')}>
                              Missing {o.problems[0]}
                            </span>
                          ) : unserviceable?.has(String(o.consigneePincode || '').replace(/\D/g, '')) ? (
                            <span
                              className="az-badge az-badge-warn"
                              title={`${chosenCarrier?.name || 'This courier'} does not list `
                                + `${o.consigneePincode} as serviceable. Booking will probably be refused.`}
                            >
                              Not served
                            </span>
                          ) : (
                            <span className="az-badge">Ready</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="az-actions">
              {checkingService && <span className="az-busy">Checking pincodes…</span>}
              <label className="az-book-with">
                <span>Book with</span>
                <select
                  value={bookWith}
                  onChange={(e) => setBookWith(e.target.value)}
                  disabled={booking || printing}
                >
                  {carrierList.map((c) => (
                      <option key={c.key} value={c.key} disabled={!c.configured}>
                        {c.name}
                        {!c.configured ? ' — not set up' : ''}
                        {c.configured && c.environment === 'staging' ? ' (staging)' : ''}
                      </option>
                    ))}
                </select>
              </label>
              <button
                className="btn"
                onClick={book}
                disabled={booking || printing || !picked.size || !chosenCarrier?.configured}
              >
                {booking ? 'Booking…' : `Book ${picked.size} parcel${picked.size === 1 ? '' : 's'}`}
              </button>
              {justBooked.length > 0 && (
                <button className="btn btn-success" onClick={() => printLabels(justBooked, 'labels')} disabled={printing}>
                  {printing ? 'Building…' : `Download ${justBooked.length} label${justBooked.length === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
          </section>
        </>
      )}

      {error && <div className="az-alert az-alert-error">{error}</div>}
      {notice && <div className="az-alert az-alert-ok">{notice}</div>}

      {linkResult && (
        <section className="card az-card">
          <div className="az-card-head">
            {linkResult.source === 'labels'
              ? `Imported from ${linkResult.pagesRead} label page${linkResult.pagesRead === 1 ? '' : 's'}`
              : 'Imported from the panel export'}
          </div>
          <div className="az-result">
            <span className="az-badge az-badge-ok">{linkResult.linkedCount} linked</span>
            {linkResult.alreadyCount > 0 && <span className="az-badge">{linkResult.alreadyCount} already on record</span>}
            {linkResult.unknownCount > 0 && (
              <span className="az-badge az-badge-warn">{linkResult.unknownCount} not in this slip</span>
            )}
            {linkResult.failedCount > 0 && <span className="az-badge az-badge-bad">{linkResult.failedCount} failed</span>}
            {linkResult.unreadable?.length > 0 && (
              <span className="az-badge az-badge-warn">{linkResult.unreadable.length} could not be read</span>
            )}
          </div>

          {/* Which carriers the labels named. The shipping partner is the whole
              reason for reading the label rather than a spreadsheet, so it is
              worth stating plainly instead of leaving it to the table below. */}
          {Object.keys(linkResult.byCourier || {}).length > 0 && (
            <div className="az-result az-carriers">
              {Object.entries(linkResult.byCourier).map(([name, count]) => (
                <span className="az-badge" key={name}>{count} by {name}</span>
              ))}
            </div>
          )}
          {linkResult.namedCount > 0 && (
            <p className="az-note az-link-note">
              {linkResult.namedCount} parcel{linkResult.namedCount === 1 ? '' : 's'} already on
              record {linkResult.namedCount === 1 ? 'was' : 'were'} missing a carrier, and the
              label{linkResult.namedCount === 1 ? '' : 's'} supplied it. No AWB was changed.
            </p>
          )}
          {linkResult.unreadable?.length > 0 && (
            <ul className="az-fail-list">
              {linkResult.unreadable.map((u, i) => (
                <li key={`${u.page}-${u.orderId || i}`}>
                  Page {u.page}
                  {u.orderId ? <> (<span className="mono">{u.orderId}</span>)</> : null} — {u.reason}.
                </li>
              ))}
            </ul>
          )}
          {linkResult.already?.some((a) => !a.same) && (
            <ul className="az-fail-list">
              {linkResult.already.filter((a) => !a.same).map((a) => (
                <li key={a.orderId}>
                  <span className="mono">{a.orderId}</span> — kept the AWB already on record ({a.awb});
                  the export had a different one.
                </li>
              ))}
            </ul>
          )}
          {linkResult.failed?.length > 0 && (
            <ul className="az-fail-list">
              {linkResult.failed.map((f) => (
                <li key={f.orderId}><span className="mono">{f.orderId}</span> — {f.error}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {result && (
        <section className="card az-card">
          <div className="az-card-head">Booking result</div>
          <div className="az-result">
            <span className="az-badge az-badge-ok">{result.bookedCount} booked</span>
            {result.skippedCount > 0 && <span className="az-badge">{result.skippedCount} already booked</span>}
            {result.failedCount > 0 && <span className="az-badge az-badge-bad">{result.failedCount} failed</span>}
          </div>
          {result.failed?.length > 0 && (
            <ul className="az-fail-list">
              {result.failed.map((f) => (
                <li key={f.orderId}><span className="mono">{f.orderId}</span> — {f.error}</li>
              ))}
            </ul>
          )}
          {/* Every one refused as a duplicate means the batch was booked in the
              panel, not that booking is broken. Say so, and say what to do. */}
          {result.bookedCount === 0 && result.failed?.length > 0
            && result.failed.every((f) => /already booked/i.test(f.error)) && (
            <p className="az-note">
              All of these are already booked at Xpressbees, so there was nothing left to book.
              To print their labels from here, use{' '}
              <strong>Import AWBs from a label or export</strong> above. The label the
              courier gave you is enough — no need to export anything.
            </p>
          )}
        </section>
      )}

      {/* Everything booked before, so a label can be printed again weeks later.
          Always on screen: a list that disappears when it is empty cannot be
          told apart from one that failed to load. */}
      <section className="card az-card">
        <div className="az-card-head">
          Booked parcels
          {history.length > 0 && <span className="az-count">{history.length} shown</span>}
        </div>

        {historyError && <div className="az-alert az-alert-error">{historyError}</div>}

        {!historyError && history.length === 0 && (
          <p className="az-note">
            Nothing booked yet. Parcels booked here — or imported from the Xpressbees
            panel — are listed here so their labels can be printed again later.
          </p>
        )}

        {history.length > 0 && (
          <>
          <div className="az-table-wrap">
            <table className="az-table">
              <thead>
                <tr>
                  <th className="az-tick">
                    <input
                      type="checkbox"
                      checked={allLabelsPicked}
                      onChange={toggleAllLabels}
                      aria-label="Select every parcel"
                    />
                  </th>
                  <th>Order</th>
                  <th>AWB</th>
                  <th>Carrier</th>
                  <th>Ship to</th>
                  <th>Booked</th>
                  <th>Label</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {history.map((s) => (
                  <tr key={s.id} className={s.status === 'cancelled' ? 'is-blocked' : ''}>
                    <td className="az-tick">
                      {s.status !== 'cancelled' && (
                        <input
                          type="checkbox"
                          checked={pickedLabels.has(s.orderId)}
                          onChange={() => toggleLabel(s.orderId)}
                          aria-label={`Select ${s.orderId}`}
                        />
                      )}
                    </td>
                    <td className="mono az-order-id">{s.orderId}</td>
                    <td className="mono">{s.awb}</td>
                    <td>
                      <div>{s.courier || '—'}</div>
                      {s.service && <div className="az-sub">{s.service}</div>}
                    </td>
                    <td>
                      <div>{s.consigneeName}</div>
                      <div className="az-sub">{s.consigneeCity} {s.consigneePincode}</div>
                    </td>
                    <td className="az-sub">{date(s.bookedAt)}</td>
                    <td>
                      {s.downloadCount > 0 ? (
                        <span className="az-badge az-badge-warn" title={`Last downloaded ${date(s.downloadedAt)}`}>
                          Downloaded {s.downloadCount}×
                        </span>
                      ) : (
                        <span className="az-badge">Not downloaded</span>
                      )}
                    </td>
                    <td className="az-row-actions">
                      {s.status === 'cancelled' ? (
                        <span className="az-badge az-badge-bad">Cancelled</span>
                      ) : (
                        <>
                          <button className="btn btn-secondary btn-sm" disabled={printing} onClick={() => printLabels([s.orderId], 'label')}>
                            {s.downloadCount > 0 ? 'Print again' : 'Print'}
                          </button>
                          <button className="btn btn-danger btn-sm" onClick={() => cancel(s.orderId)}>Cancel</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="az-actions">
            <button
              className="btn"
              disabled={printing || !pickedLabels.size}
              onClick={() => printLabels([...pickedLabels], 'labels')}
            >
              {printing ? 'Building…'
                : pickedLabels.size
                  ? `Print ${pickedLabels.size} label${pickedLabels.size === 1 ? '' : 's'}`
                  : 'Print selected labels'}
            </button>
            {pickedLabels.size > 0 && (
              <button className="btn btn-secondary" onClick={() => setPickedLabels(new Set())} disabled={printing}>
                Clear
              </button>
            )}
          </div>
          </>
        )}
      </section>
    </div>
  );
}
