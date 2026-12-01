// utils/shadowfax.js
//
// Booking through Shadowfax, offered beside Xpressbees so a parcel can go out
// with whichever of the two is cheaper or actually serving the pincode that
// morning.
//
// The shape of this module is deliberately the shape of xpressbees.js --
// isConfigured / missingConfig / createShipment / cancelShipment /
// trackShipment, and createShipment returning the same five fields -- so the
// booking route can hold either one in a variable and not care which it has.
//
// Two things about this API are worth knowing before reading on, because both
// are places a careless client goes wrong:
//
//   1. A refused booking comes back as HTTP 200 with {"message":"Failure"}.
//      Checking the status code alone would record every rejection as a
//      success and hand the seller an AWB that does not exist.
//
//   2. `pincode` is an integer in the request, not a string -- in the
//      customer, pickup and return blocks alike. Sending "560034" is rejected.
//
// Docs: https://developer.shadowfax.in/docs/forward-logistics/quickstart

// Staging by default, and deliberately so: going live is a change of this one
// variable plus the token, and nobody should post a real parcel to a real
// rider because an environment variable was never set.
const BASE_URL = (process.env.SHADOWFAX_BASE_URL || 'https://dale.staging.shadowfax.in').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.SHADOWFAX_TIMEOUT_MS) || 30000;

// Shadowfax's own name for the service. Only "Regular" is documented.
const DEFAULT_SERVICE = 'Regular';

// An OAuth token is good for an hour; it is replaced a little early so a
// booking can never be refused by a token that expired mid-flight.
const TOKEN_SKEW_MS = 2 * 60 * 1000;

let cachedToken = null;      // { value, expiresAt }

/**
 * Staging or production, and never a guess that errs towards "safe to click".
 *
 * SHADOWFAX_ENV settles it outright. Failing that the hostname is read, and
 * anything unrecognised is called production -- so a custom or proxied base
 * URL produces the sterner warning rather than quietly telling a seller their
 * real bookings are only tests.
 */
function environment() {
  const stated = String(process.env.SHADOWFAX_ENV || '').toLowerCase().trim();
  if (stated === 'staging' || stated === 'production') return stated;
  return /(^|\.)dale\.staging\.shadowfax\.in$/i.test(hostOf(BASE_URL)) ? 'staging' : 'production';
}

function hostOf(url) {
  try { return new URL(url).hostname; } catch (err) { return ''; }
}

function usingStaticToken() {
  return Boolean(process.env.SHADOWFAX_API_TOKEN);
}

function isConfigured() {
  return Boolean(
    process.env.SHADOWFAX_API_TOKEN
    || (process.env.SHADOWFAX_CLIENT_ID && process.env.SHADOWFAX_CLIENT_SECRET),
  );
}

/**
 * Whichever Authorization header this account is set up for.
 *
 * A static token is the simple path and is preferred when present: it does not
 * expire, so there is no refresh to get wrong. Client credentials are
 * supported too, because an account issued those instead cannot use the other.
 */
async function authHeader() {
  if (usingStaticToken()) return `Token ${process.env.SHADOWFAX_API_TOKEN}`;

  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt > now + TOKEN_SKEW_MS) {
    return `Bearer ${cachedToken.value}`;
  }

  const basic = Buffer
    .from(`${process.env.SHADOWFAX_CLIENT_ID}:${process.env.SHADOWFAX_CLIENT_SECRET}`)
    .toString('base64');

  const res = await fetchJson('/api/v1/clients/token/', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    rawBody: 'grant_type=client_credentials',
  });

  if (!res.body || !res.body.access_token) {
    throw new Error('Shadowfax did not return an access token for those client credentials.');
  }
  const ttl = Number(res.body.expires_in) || 3600;
  cachedToken = { value: res.body.access_token, expiresAt: Date.now() + ttl * 1000 };
  return `Bearer ${cachedToken.value}`;
}

/** One HTTP call, with a timeout and without pretending a non-JSON body is JSON. */
async function fetchJson(path, { method = 'GET', headers = {}, body, rawBody } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: rawBody != null ? rawBody : (body ? JSON.stringify(body) : undefined),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(`Shadowfax did not answer within ${Math.round(TIMEOUT_MS / 1000)}s.`);
    }
    throw new Error(`Shadowfax could not be reached: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch (err) { parsed = null; }
  if (parsed === null && text) {
    // An HTML error page from a gateway, most likely. Say so rather than
    // letting "undefined" surface as the courier's reason.
    throw new Error(`Shadowfax returned a ${res.status} that was not JSON.`);
  }
  return { status: res.status, body: parsed };
}

/** A call carrying this account's authorization. */
async function call(path, opts = {}) {
  const Authorization = await authHeader();
  return fetchJson(path, { ...opts, headers: { Authorization, ...(opts.headers || {}) } });
}

/**
 * Whether this answer is a refusal, whatever envelope it arrived in.
 *
 * Three envelopes are in use across these endpoints: message/data/errors on
 * create, responseMsg/responseCode on cancel and tracking, and
 * status/errorCode/message on authentication failures. A booking is only
 * treated as made when the answer says so in one of them.
 */
function refusal({ status, body }) {
  if (!body) return status >= 400 ? `Shadowfax answered ${status} with nothing to say.` : null;
  if (typeof body.message === 'string' && /^failure$/i.test(body.message.trim())) {
    return describeErrors(body.errors) || 'Shadowfax refused the booking without saying why.';
  }
  if (body.status === 'FAILED' || body.errorCode) {
    return body.message || body.errorCode || 'Shadowfax rejected the credentials.';
  }
  if (Number(body.responseCode) >= 400) {
    return body.responseMsg || `Shadowfax answered ${body.responseCode}.`;
  }
  if (status >= 400) {
    return describeErrors(body.errors) || body.message || body.detail
      || `Shadowfax answered ${status}.`;
  }
  return null;
}

/**
 * `errors` is a bare string for a business rule and a field-keyed object for a
 * validation failure. Both are flattened to one line a seller can act on.
 */
function describeErrors(errors) {
  if (!errors) return null;
  if (typeof errors === 'string') return errors;
  const parts = [];
  const walk = (node, trail) => {
    if (node == null) return;
    if (typeof node === 'string') { parts.push(trail ? `${trail}: ${node}` : node); return; }
    if (Array.isArray(node)) { node.forEach((n) => walk(n, trail)); return; }
    Object.entries(node).forEach(([k, v]) => walk(v, trail ? `${trail}.${k}` : k));
  };
  walk(errors, '');
  return parts.length ? parts.join('; ') : null;
}

/** Shadowfax wants an integer pincode; anything else is refused. */
function pincodeOf(value, whose) {
  const digits = String(value == null ? '' : value).replace(/\D/g, '');
  if (!/^[1-9][0-9]{5}$/.test(digits)) {
    throw new Error(`${whose} pincode "${value}" is not a six-digit Indian pincode.`);
  }
  return Number(digits);
}

/** A contact Shadowfax will accept: digits, optionally with a leading +. */
function contactOf(value, whose) {
  const kept = String(value == null ? '' : value).replace(/[^0-9+]/g, '');
  if (kept.replace(/\D/g, '').length < 10) {
    throw new Error(`${whose} phone number "${value}" is too short for Shadowfax.`);
  }
  return kept.slice(0, 14);
}

function text(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Book one parcel.
 *
 * Returns the same five fields xpressbees.createShipment does, so the route
 * that books can hold either module and not branch on which.
 */
async function createShipment(order, shipper, options = {}) {
  const cod = String(order.paymentType || 'prepaid').toLowerCase() === 'cod';
  const orderAmount = Number(order.amount || order.orderAmount || 0);
  // Prepaid must collect nothing, and COD may not collect more than the order
  // is worth. Shadowfax enforces the first ("Must be 0 for prepaid orders"),
  // and a clamp here beats a refusal halfway through a batch.
  const collectable = cod ? Math.min(Number(order.collectAmount ?? orderAmount), orderAmount) : 0;

  // Grams on this side, kilograms on theirs.
  const grams = Number(order.weightGrams || 0);
  const weightKg = grams > 0 ? Math.round(grams) / 1000 : undefined;

  const returnType = (process.env.SHADOWFAX_RETURN_TYPE || 'seller').toLowerCase() === 'origin'
    ? 'origin' : 'seller';

  const sellerBlock = {
    name: text(shipper.name, 100),
    contact: contactOf(shipper.phone, 'The pickup'),
    address_line_1: text(shipper.address, 250),
    city: text(shipper.city, 50),
    pincode: pincodeOf(shipper.pincode, 'The pickup'),
  };

  const payload = {
    order_type: options.orderType || process.env.SHADOWFAX_ORDER_TYPE || 'marketplace',

    customer_details: {
      name: text(order.consigneeName, 100),
      contact: contactOf(order.consigneePhone, "The customer's"),
      address_line_1: text(order.consigneeAddress, 250),
      city: text(order.consigneeCity, 50),
      state: text(order.consigneeState, 40) || undefined,
      pincode: pincodeOf(order.consigneePincode, "The customer's"),
    },

    order_details: {
      client_order_id: text(order.orderId, 100),
      product_value: Number(orderAmount) || 0,
      payment_mode: cod ? 'cod' : 'prepaid',
      cod_amount: collectable,
      order_service: options.service || process.env.SHADOWFAX_SERVICE || DEFAULT_SERVICE,
      ...(weightKg ? { actual_weight: weightKg } : {}),
      // Supplying our own AWB is allowed; leaving it off lets Shadowfax
      // assign one, which is what the booking flow here expects.
      ...(options.awb ? { awb_number: String(options.awb).replace(/[^a-zA-Z0-9]/g, '').slice(0, 25) } : {}),
      // A consignment worth this much needs an e-way bill by law, and
      // Shadowfax refuses it without one. Said plainly here rather than
      // letting their validator phrase it.
      ...(options.ewayBill ? { eway_bill: String(options.ewayBill).slice(0, 12) } : {}),
    },

    pickup_details: { pickup_type: 'seller', ...sellerBlock },
    return_details: { return_type: returnType, ...sellerBlock },

    product_details: [{
      sku_name: text(order.title || order.sku || 'Item', 200) || 'Item',
      sku_id: text(order.sku || order.orderId, 100),
      price: Number(orderAmount) || 0,
    }],
  };

  if (!process.env.SHADOWFAX_EWAY_OPTIONAL && payload.order_details.product_value >= 50000
      && !payload.order_details.eway_bill) {
    throw new Error(
      'This consignment is worth 50,000 or more, which needs an e-way bill number '
      + 'before Shadowfax will carry it.',
    );
  }

  const res = await call('/api/v3/clients/orders/', { method: 'POST', body: payload });
  const bad = refusal(res);
  if (bad) throw new Error(bad);

  const data = (res.body && res.body.data) || {};
  const awb = data.awb_number;
  if (!awb) {
    throw new Error('Shadowfax accepted the order but returned no AWB, so nothing can be printed.');
  }

  return {
    awb: String(awb),
    shippingId: data.id != null ? String(data.id) : null,
    courierId: null,                      // Shadowfax has no courier-id concept
    labelUrl: null,                       // fetched separately; see labelFor
    message: data.status_display || res.body.message || 'booked',
  };
}

/**
 * A printable label for one AWB.
 *
 * Separate from booking because Shadowfax only issues these before the parcel
 * is picked up, and the URL it hands back stops working after two days -- so
 * it is fetched when a label is actually wanted, never cached on the row.
 */
async function labelFor(awb, { fileType = 'pdf' } = {}) {
  const res = await call('/api/client/generate_label/', {
    method: 'POST',
    body: { awb_number: String(awb), file_type: fileType },
  });
  const bad = refusal(res);
  if (bad) throw new Error(bad);
  const url = res.body && res.body.data && res.body.data.label_url;
  if (!url) throw new Error('Shadowfax returned no label for that AWB.');
  return { awb: String(awb), labelUrl: url };
}

async function cancelShipment(awb, remarks = 'Cancelled from ProfX') {
  const res = await call('/api/v3/clients/orders/cancel/', {
    method: 'POST',
    body: { request_id: String(awb), cancel_remarks: String(remarks).slice(0, 200) },
  });
  const bad = refusal(res);
  if (bad) throw new Error(bad);
  return {
    awb: String(awb),
    message: (res.body && (res.body.responseMsg || res.body.message)) || 'cancelled',
  };
}

async function trackShipment(awb) {
  const res = await call(`/api/v4/clients/orders/${encodeURIComponent(String(awb))}/track/`);
  const bad = refusal(res);
  if (bad) throw new Error(bad);
  const body = res.body || {};
  return {
    status: body.order_details && body.order_details.status,
    statusDisplay: body.order_details && body.order_details.status_display,
    history: Array.isArray(body.tracking_details) ? body.tracking_details : [],
  };
}

/**
 * Which of these pincodes Shadowfax serves.
 *
 * Worth asking before a batch rather than after: an unserviceable pincode is
 * refused at booking, and finding that out one parcel at a time is slow.
 */
async function serviceability(pincodes, { service } = {}) {
  const list = (Array.isArray(pincodes) ? pincodes : [pincodes])
    .map((p) => String(p).replace(/\D/g, ''))
    .filter((p) => /^[1-9][0-9]{5}$/.test(p));
  if (!list.length) return {};

  const wanted = service || process.env.SHADOWFAX_SERVICEABILITY_SERVICE || 'marketplace';
  const res = await call(
    `/api/v1/clients/serviceability/?service=${encodeURIComponent(wanted)}`
    + `&pincodes=${encodeURIComponent(list.join(','))}&count=${list.length}`,
  );
  const bad = refusal(res);
  if (bad) throw new Error(bad);

  const out = {};
  const rows = Array.isArray(res.body) ? res.body : ((res.body && res.body.data) || []);
  for (const row of rows) {
    if (row && row.code != null) out[String(row.code)] = Array.isArray(row.services) ? row.services : [];
  }
  // A pincode absent from the answer is one they do not serve.
  for (const p of list) if (!(p in out)) out[p] = [];
  return out;
}

/**
 * The courier's refusals in words a seller can act on.
 *
 * Shadowfax sends no machine-readable code on a rejected booking -- only
 * English in `errors` -- so matching is on the text, and the original is
 * always kept on the end. A guess about a message must never hide the message.
 *
 * Called by the route, not by the functions above: like xpressbees.js they
 * throw the courier's own words, and the caller decides how to dress them.
 * Explaining in both places wrapped the explanation around itself.
 */
function explainError(message) {
  const raw = String(message || '').trim();
  const says = (re) => re.test(raw);

  if (says(/serviceab|not.*served|pincode.*not/i)) {
    return `Shadowfax does not deliver to that pincode. (${raw})`;
  }
  if (says(/duplicate|already exists/i)) {
    return `Shadowfax already has an order with this order id. (${raw})`;
  }
  if (says(/invalid or expired|INVALID_TOKEN|credentials were not provided/i)) {
    return `Shadowfax rejected the credentials — check SHADOWFAX_API_TOKEN. (${raw})`;
  }
  if (says(/eway|e-way/i)) {
    return `Shadowfax wants an e-way bill for this consignment. (${raw})`;
  }
  if (says(/cod_amount|payment.?mode/i)) {
    return `Shadowfax refused the payment details. (${raw})`;
  }
  if (says(/Request Blocked Temporarily/i)) {
    return `Shadowfax is rate-limiting this account; wait a moment and retry. (${raw})`;
  }
  return raw || 'Shadowfax refused the booking without saying why.';
}

function missingConfig() {
  const missing = [];
  if (!isConfigured()) missing.push('SHADOWFAX_API_TOKEN');
  return missing;
}

module.exports = {
  isConfigured, missingConfig, explainError, environment,
  createShipment, cancelShipment, trackShipment, labelFor, serviceability,
  DEFAULT_SERVICE, BASE_URL,
};
