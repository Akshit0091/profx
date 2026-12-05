import React from 'react';
import './ShoppixLetterhead.css';

const DOT = '·';
const DASH = '—';

// Shoppix's own details, as published on shoppixindia.com. One copy, used by
// every document that goes out on the letterhead - change it here and the
// change reaches all of them.
export const SHOPPIX = {
  name: 'Shoppix Co.',
  address: '63/7 Awas Vikas Colony, Bodla\nAgra, Uttar Pradesh 282007',
  gstin: '09CUHPP7149G1Z4',
  phone: '+91 96255 10341',
  email: 'Shoppixbooks@gmail.com',
  site: 'shoppixindia.com',
  logo: '/shoppix-logo.svg',
};

// How many order lines fit on a page without crowding it. The first page
// gives up room to the masthead and the two address panels; the last page
// has to leave space for the totals block and the signature.
export const FIRST_ROWS = 16;
export const NEXT_ROWS = 24;
const CLOSING_ROWS = 5;

export function paginate(rows, firstRows = FIRST_ROWS, nextRows = NEXT_ROWS) {
  const pages = [];
  let i = 0;
  while (i < rows.length) {
    const size = pages.length === 0 ? firstRows : nextRows;
    pages.push(rows.slice(i, i + size));
    i += size;
  }
  if (!pages.length) pages.push([]);
  // A nearly full last page would squash the totals and signature against
  // the footer, so they get a page of their own.
  const lastCap = pages.length === 1 ? firstRows : nextRows;
  if (pages[pages.length - 1].length > lastCap - CLOSING_ROWS) pages.push([]);
  return pages;
}

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen',
  'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

// Quantity in words is what stops a 9 being read as a 90 at the other end.
export function numberToWords(n) {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : '');
  if (n < 1000) {
    return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' and ' + numberToWords(n % 100) : '');
  }
  const th = Math.floor(n / 1000);
  return numberToWords(th) + ' thousand' + (n % 1000 ? ' ' + numberToWords(n % 1000) : '');
}

const capitalise = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

export function formatPoDate(value) {
  if (!value) return '';
  const d = new Date(value + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
}

function Masthead({ supplier, poNumber, date }) {
  const supplierLines = [
    supplier.address,
    supplier.phone,
    supplier.gstin ? 'GSTIN ' + supplier.gstin : '',
  ].filter(Boolean).join('\n');

  const shipLines = SHOPPIX.address + '\n' + SHOPPIX.phone + ' ' + DOT + ' ' + SHOPPIX.email;

  return (
    <>
      <header className="lh-masthead">
        <div>
          <img className="lh-logo" src={SHOPPIX.logo} alt="Shoppix" />
          <div className="lh-co">
            <strong>{SHOPPIX.name}</strong><br />
            {SHOPPIX.address.split('\n').map((line) => (
              <React.Fragment key={line}>{line}<br /></React.Fragment>
            ))}
            GSTIN {SHOPPIX.gstin}
          </div>
        </div>
        <div className="lh-title">
          <h1>Purchase Order</h1>
          <dl className="lh-pocard">
            <dt>PO No.</dt><dd>{poNumber || DASH}</dd>
            <dt>Date</dt><dd>{formatPoDate(date) || DASH}</dd>
          </dl>
        </div>
      </header>

      <div className="lh-rule"><i className="n" /><i className="t" /><i className="o" /></div>

      <section className="lh-panels">
        <div className="lh-panel to">
          <h2><s />Order to</h2>
          <div className="nm">{supplier.name || 'Supplier'}</div>
          <div className="ln">{supplierLines}</div>
        </div>
        <div className="lh-panel ship">
          <h2><s />Deliver to</h2>
          <div className="nm">{SHOPPIX.name}</div>
          <div className="ln">{shipLines}</div>
        </div>
      </section>
    </>
  );
}

function ContinuationHeader({ poNumber }) {
  return (
    <>
      <header className="lh-masthead">
        <img className="lh-logo" src={SHOPPIX.logo} alt="Shoppix" />
        <div className="lh-title">
          <h1>Purchase Order</h1>
          <dl className="lh-pocard">
            <dt>PO No.</dt><dd>{poNumber || DASH}</dd>
            <dt>Sheet</dt><dd>continued</dd>
          </dl>
        </div>
      </header>
      <div className="lh-rule"><i className="n" /><i className="t" /><i className="o" /></div>
    </>
  );
}

const ICON_PATHS = {
  pin: 'M12 2C8.1 2 5 5.1 5 9c0 5.2 7 13 7 13s7-7.8 7-13c0-3.9-3.1-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z',
  tel: 'M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1-9.4 0-17-7.6-17-17 0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z',
  mail: 'M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z',
  web: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.9 6h-2.9a15.6 15.6 0 0 0-1.4-3.6A8 8 0 0 1 18.9 8zM12 4c.8 1.2 1.4 2.5 1.8 4h-3.6c.4-1.5 1-2.8 1.8-4zM4.3 14a8 8 0 0 1 0-4h3.4a16.6 16.6 0 0 0 0 4H4.3zm.8 2h2.9c.3 1.3.8 2.5 1.4 3.6A8 8 0 0 1 5.1 16zm2.9-8H5.1a8 8 0 0 1 4.3-3.6C8.8 5.5 8.3 6.7 8 8zM12 20c-.8-1.2-1.4-2.5-1.8-4h3.6c-.4 1.5-1 2.8-1.8 4zm2.2-6H9.8a14.6 14.6 0 0 1 0-4h4.4a14.6 14.6 0 0 1 0 4zm.3 5.6c.6-1.1 1.1-2.3 1.4-3.6h2.9a8 8 0 0 1-4.3 3.6zm1.8-5.6a16.6 16.6 0 0 0 0-4h3.4a8 8 0 0 1 0 4h-3.4z',
};

function Ico({ name }) {
  return (
    <svg className={'ico ' + name} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICON_PATHS[name]} fill="currentColor" />
    </svg>
  );
}

// tel: links must not carry spaces, so the display number keeps its
// grouping while the link gets the bare digits.
const telHref = 'tel:' + SHOPPIX.phone.replace(/[^+\d]/g, '');

// The signature is not a file in frontend/public: this repository is public,
// and a handwritten signature pushed to it could never really be withdrawn.
// It is uploaded once, kept in the database and handed back only to the
// signed-in owner, who passes it in here as a data URL. Without one the
// order still prints, with the usual blank space to sign by hand.
function Signature({ signature }) {
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => { setBroken(false); }, [signature]);
  if (!signature || broken) return <div className="sig-gap" />;
  return (
    <img
      className="sig"
      src={signature}
      alt=""
      aria-hidden="true"
      onError={() => setBroken(true)}
    />
  );
}

export default function ShoppixLetterhead({ supplier, poNumber, date, rows, notes, signature }) {
  const lines = (rows || []).filter((r) => (r.sku || '').trim());
  const pages = paginate(lines);
  const totalQty = lines.reduce((sum, r) => sum + (Number(r.qty) || 0), 0);
  const footerAddress = SHOPPIX.address.replace('\n', ', ');

  let seen = 0;
  return (
    <div className="lh-root">
      {pages.map((pageRows, pageIndex) => {
        const startNo = seen + 1;
        seen += pageRows.length;
        const isLast = pageIndex === pages.length - 1;
        return (
          <div className="lh-sheet" key={pageIndex}>
            <div className="lh-spine"><i className="n" /><i className="t" /><i className="o" /></div>
            {pageIndex === 0 && <div className="lh-band" />}
            <img className="lh-wm" src={SHOPPIX.logo} alt="" aria-hidden="true" />

            <div className="lh-inner">
              {pageIndex === 0
                ? <Masthead supplier={supplier} poNumber={poNumber} date={date} />
                : <ContinuationHeader poNumber={poNumber} />}

              {pageRows.length > 0 && (
                <table className="lh-table">
                  <thead>
                    <tr>
                      <th className="lh-no">#</th>
                      <th>SKU ID</th>
                      <th className="lh-cat">Category</th>
                      <th className="lh-qty">Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRows.map((r, i) => (
                      <tr key={startNo + i}>
                        <td className="lh-no">{startNo + i}</td>
                        <td className="lh-sku">{r.sku}</td>
                        <td className="lh-cat">{r.category || ''}</td>
                        <td className="lh-qty">{Number(r.qty) || 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {!isLast && seen < lines.length && (
                <div className="lh-carry">
                  Carried forward <b>{seen} / {lines.length} lines</b>
                </div>
              )}

              {isLast && (
                <>
                  <div className="lh-totals">
                    <div className="w">
                      Quantity in words
                      <b>{capitalise(numberToWords(totalQty))} ({totalQty}) units</b>
                    </div>
                    <div className="r">
                      <span className="lbl">{lines.length} SKUs {DOT} total qty</span>
                      <span className="big">{totalQty}</span>
                    </div>
                  </div>

                  <section className="lh-close">
                    <div className="lh-notes">
                      <h3>Notes to supplier</h3>
                      <p>{notes}</p>
                    </div>
                    <div className="lh-sign">
                      <div className="for">For <b>{SHOPPIX.name}</b></div>
                      <Signature signature={signature} />
                      <div className="line">Authorised signatory</div>
                    </div>
                  </section>
                </>
              )}

              <footer className="lh-foot">
                <div className="bar"><i className="o" /><i className="t" /><i className="n" /></div>
                <div className="row">
                  <div className="lines">
                    <span className="it"><Ico name="pin" />{footerAddress}</span>
                    <div className="contacts">
                      <a className="it" href={telHref}><Ico name="tel" />{SHOPPIX.phone}</a>
                      <a className="it" href={'mailto:' + SHOPPIX.email}>
                        <Ico name="mail" />{SHOPPIX.email}
                      </a>
                      <a
                        className="it"
                        href={'https://' + SHOPPIX.site}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Ico name="web" />{SHOPPIX.site}
                      </a>
                    </div>
                  </div>
                  <span className="pg">Page {pageIndex + 1} of {pages.length}</span>
                </div>
              </footer>
            </div>
          </div>
        );
      })}
    </div>
  );
}
