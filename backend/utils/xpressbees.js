// utils/xpressbees.js
//
// The courier's franchise API: sign in, list couriers, book a shipment, and
// cancel or track one afterwards.
//
// Two things about it are worth knowing before reading the code. The token is
// a bearer token with a lifetime, so it is held and reused rather than fetched
// per parcel — a batch of forty orders should sign in once. And the published
// documentation disagrees with itself about the payment field: the parameter
// table calls it payment_type, the sample body calls it payment_method. Both
// are sent, because being refused halfway through a batch for a field name is
// not worth the saved byte.

const BASE_URL = (process.env.XPRESSBEES_BASE_URL || 'https://ship.xpressbees.com').replace(/\/+$/, '');
const TIMEOUT_MS = Number(process.env.XPRESSBEES_TIMEOUT_MS) || 30000;

// Refreshed a little before it actually lapses, so a booking never starts with
// a token that expires while it is in flight.
const TOKEN_SKEW_MS = 2 * 60 * 1000;
const TOKEN_FALLBACK_MS = 50 * 60 * 1000;

let cachedToken = null;
let cachedTokenExpiry = 0;
let cachedCouriers = null;

function isConfigured() {
  return Boolean(process.env.XPRESSBEES_USERNAME && process.env.XPRESSBEES_PASSWORD);
}

/** The body of a JWT, where its expiry lives. Absent or unreadable is fine. */
function expiryFromJwt(token) {
  try {
    const part = String(token).split('.')[1];
    if (!part) return 0;
    const json = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
    return Number(json.exp) ? Number(json.exp) * 1000 : 0;
  } catch (err) {
    return 0;
  }
}

async function call(path, { method = 'GET', body, token } = {}) {
  const headers = { 'content-type': 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;

  let res;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    if (err.name === 'TimeoutError' || err.name === 'AbortError') {
      throw new Error(`Xpressbees did not answer within ${Math.round(TIMEOUT_MS / 1000)}s`);
    }
    throw new Error(`Could not reach Xpressbees at ${BASE_URL}: ${err.message}`);
  }

  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (err) { /* an error page, not JSON */ }

  if (!data) {
    throw new Error(`Xpressbees returned ${res.status} and something that is not JSON`);
  }
  // Failures come back as status:false on some endpoints and response:false on
  // others, both with the reason in `message`.
  if (data.status === false || data.response === false) {
    throw new Error(String(data.message || `Xpressbees refused the request (${res.status})`).trim());
  }
  if (!res.ok) {
    throw new Error(String(data.message || `Xpressbees returned ${res.status}`).trim());
  }
  return data;
}

/** A bearer token, from cache where one is still good for a while yet. */
async function getToken({ force = false } = {}) {
  if (!isConfigured()) {
    throw new Error('Xpressbees is not configured: set XPRESSBEES_USERNAME and XPRESSBEES_PASSWORD.');
  }
  if (!force && cachedToken && Date.now() < cachedTokenExpiry) return cachedToken;

  const data = await call('/api/users/franchise_user_login', {
    method: 'POST',
    body: {
      username: process.env.XPRESSBEES_USERNAME,
      password: process.env.XPRESSBEES_PASSWORD,
    },
  });
  const token = data.data || data.token;
  if (!token) throw new Error('Xpressbees signed in but returned no token');

  cachedToken = token;
  const exp = expiryFromJwt(token);
  cachedTokenExpiry = exp ? exp - TOKEN_SKEW_MS : Date.now() + TOKEN_FALLBACK_MS;
  return cachedToken;
}

/**
 * Runs `fn` with a token, and once more with a fresh one if the first is
 * rejected — a token can lapse between two parcels of the same batch.
 */
async function withToken(fn) {
  const token = await getToken();
  try {
    return await fn(token);
  } catch (err) {
    if (!/token|unauthori[sz]ed|expired|jwt/i.test(err.message || '')) throw err;
    const fresh = await getToken({ force: true });
    return fn(fresh);
  }
}

async function listCouriers({ refresh = false } = {}) {
  if (cachedCouriers && !refresh) return cachedCouriers;
  const data = await withToken((token) => call('/api/franchise/shipments/courier', { token }));
  cachedCouriers = Array.isArray(data.data) ? data.data : [];
  return cachedCouriers;
}

/**
 * The courier id to book with.
 *
 * Matching is on the name, because ids differ between accounts. It is strict
 * about it for a reason: an account can offer "B2B SURFACE", "B2C SURFACE"
 * and "B2C AIR" at once, and a loose search for "surface" takes whichever
 * comes back first. That is how a shop sending parcels to customers ended up
 * booking B2B, where it had no AWB numbers allotted at all, and every booking
 * died on "AWB list empty" — a failure that says nothing about the cause.
 *
 * So: an exact name wins; otherwise every word of the preference must appear;
 * and a preference matching several couriers is refused by name rather than
 * guessed at. XPRESSBEES_COURIER_ID skips the lot.
 */
const DEFAULT_SERVICE = 'b2c surface';

/** Lower case, punctuation flattened to single spaces: "B2C-Surface" -> "b2c surface". */
function normalise(name) {
  return String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

async function resolveCourierId(preference = process.env.XPRESSBEES_SERVICE || DEFAULT_SERVICE) {
  const override = process.env.XPRESSBEES_COURIER_ID;
  if (override) return String(override);

  const couriers = await listCouriers();
  if (!couriers.length) throw new Error('Xpressbees listed no couriers for this account');

  const wanted = normalise(preference);
  const named = couriers.map((c) => ({ id: String(c.id), name: String(c.name || ''), key: normalise(c.name) }));

  const exact = named.find((c) => c.key === wanted);
  if (exact) return exact.id;

  const words = wanted.split(' ').filter(Boolean);
  const all = named.filter((c) => words.every((w) => c.key.split(' ').includes(w)));
  if (all.length === 1) return all[0].id;

  const offered = named.map((c) => `${c.id} ${c.name}`).join(', ');
  if (all.length > 1) {
    throw new Error(
      `"${preference}" matches more than one Xpressbees courier: ${all.map((c) => `${c.id} ${c.name}`).join(', ')}. `
      + 'Name it exactly in XPRESSBEES_SERVICE, or set XPRESSBEES_COURIER_ID.'
    );
  }

  throw new Error(`No Xpressbees courier matching "${preference}". Available: ${offered}`);
}

/**
 * Books one parcel and returns the AWB.
 *
 * @param {object} order     what is being sent, and to whom
 * @param {object} shipper   the pickup and return address
 * @param {object} options   courierId, pickupLocation, parcel dimensions
 */
async function createShipment(order, shipper, options = {}) {
  const courierId = options.courierId || await resolveCourierId();
  const pickupLocation = options.pickupLocation || process.env.XPRESSBEES_PICKUP_LOCATION || 'franchise';

  const cod = String(order.paymentType || 'prepaid').toLowerCase() === 'cod';
  const orderAmount = Number(order.amount || 0);
  // Prepaid must collect nothing; COD may not collect more than the order is
  // worth. Both are rules the API enforces, and a rejected booking mid-batch
  // is more annoying than a clamp here.
  const collectable = cod ? Math.min(Number(order.collectAmount ?? orderAmount), orderAmount) : 0;

  const payload = {
    id: String(order.orderId).slice(0, 20),
    payment_type: cod ? 'COD' : 'prepaid',
    payment_method: cod ? 'COD' : 'prepaid',   // the docs disagree; send both

    consigner_name: String(shipper.name).slice(0, 100),
    consigner_phone: String(shipper.phone),
    consigner_pincode: String(shipper.pincode),
    consigner_city: String(shipper.city).slice(0, 40),
    consigner_state: String(shipper.state).slice(0, 40),
    consigner_address: String(shipper.address).slice(0, 200),

    consignee_name: String(order.consigneeName).slice(0, 100),
    consignee_phone: String(order.consigneePhone),
    consignee_pincode: String(order.consigneePincode),
    consignee_city: String(order.consigneeCity).slice(0, 40),
    consignee_state: String(order.consigneeState).slice(0, 40),
    consignee_address: String(order.consigneeAddress).slice(0, 200),

    products: [{
      product_name: String(order.title || order.sku).slice(0, 40),
      product_qty: String(order.qty || 1),
      product_price: String(orderAmount),
      product_sku: String(order.sku || '').slice(0, 20),
    }],
    invoice: [{
      invoice_number: String(order.invoiceNumber || order.orderId).slice(0, 40),
      invoice_date: order.invoiceDate || new Date().toISOString().slice(0, 10),
    }],

    weight: String(order.weightGrams),
    length: String(options.length || process.env.PARCEL_LENGTH_CM || 25),
    breadth: String(options.breadth || process.env.PARCEL_BREADTH_CM || 20),
    height: String(options.height || process.env.PARCEL_HEIGHT_CM || 5),

    courier_id: String(courierId),
    pickup_location: pickupLocation,
    order_amount: String(orderAmount),
    collectable_amount: String(collectable),
  };

  const data = await withToken((token) => call('/api/franchise/shipments', {
    method: 'POST', body: payload, token,
  }));

  const awb = data.awb_number || data.awb;
  if (!awb) throw new Error(data.message || 'Xpressbees booked nothing back');

  return {
    awb: String(awb),
    shippingId: data.shipping_id != null ? String(data.shipping_id) : null,
    courierId: data.courier_id != null ? String(data.courier_id) : String(courierId),
    labelUrl: data.label || null,
    message: data.message || 'booked',
  };
}

async function cancelShipment(awb) {
  const data = await withToken((token) => call('/api/franchise/shipments/cancel_shipment', {
    method: 'POST', body: { awb_number: String(awb) }, token,
  }));
  return { awb: String(awb), message: data.message || 'cancelled' };
}

async function trackShipment(awb) {
  const data = await withToken((token) => call('/api/franchise/shipments/track_shipment', {
    method: 'POST', body: { awb_number: String(awb) }, token,
  }));
  return data.tracking_data || {};
}

/**
 * The courier's refusals in words a seller can act on.
 *
 * Neither of the two seen most often is in the published documentation, so
 * what they mean is written down here rather than left for the next person to
 * work out from a red line on screen. The original text is kept on the end:
 * a guess about a message should never hide the message.
 */
function explainError(message) {
  const raw = String(message || '').trim();

  // Xpressbees keeps its own index on the `id` we send, so an order it has
  // already seen is refused outright. Nothing was booked twice — it simply
  // refuses to. The AWB for it lives in their panel, not in a reply to us.
  if (/already in use|duplicate/i.test(raw)) {
    return 'Already booked at Xpressbees under this order id, so nothing was booked again. '
      + 'If it was booked outside ProfX, the AWB is in the Xpressbees panel.';
  }

  // The franchise is allotted AWB numbers in batches. Run out, or pick a
  // courier the account has no series for, and the booking dies here.
  if (/awb list empty|no awb|awb not available/i.test(raw)) {
    return 'Xpressbees has no AWB numbers left to give this account for this service. '
      + 'Ask them to allot more, or check the courier is the right one. '
      + `(Xpressbees said: ${raw})`;
  }

  if (/pincode|serviceab/i.test(raw)) {
    return `Xpressbees does not serve that pincode on this service. (Xpressbees said: ${raw})`;
  }

  return raw;
}

/** The pickup and return address, from the environment. */
function shipperFromEnv() {
  return {
    name: process.env.SHIPPER_NAME || 'Shoppix',
    company: process.env.SHIPPER_COMPANY || process.env.SHIPPER_NAME || 'Shoppix Co.',
    phone: process.env.SHIPPER_PHONE || '',
    pincode: process.env.SHIPPER_PINCODE || '',
    city: process.env.SHIPPER_CITY || '',
    state: process.env.SHIPPER_STATE || '',
    address: process.env.SHIPPER_ADDRESS || '',
    email: process.env.SHIPPER_EMAIL || '',
  };
}

/** What is missing before a booking can be attempted at all. */
function missingConfig() {
  const missing = [];
  if (!process.env.XPRESSBEES_USERNAME) missing.push('XPRESSBEES_USERNAME');
  if (!process.env.XPRESSBEES_PASSWORD) missing.push('XPRESSBEES_PASSWORD');
  const shipper = shipperFromEnv();
  for (const field of ['phone', 'pincode', 'city', 'state', 'address']) {
    if (!shipper[field]) missing.push(`SHIPPER_${field.toUpperCase()}`);
  }
  return missing;
}

module.exports = {
  isConfigured, missingConfig, shipperFromEnv, explainError,
  getToken, listCouriers, resolveCourierId,
  createShipment, cancelShipment, trackShipment, DEFAULT_SERVICE,
  BASE_URL,
};
