# ProfX — Setup Guide

A complete guide to set up, run, and deploy ProfX — the SaaS profit-tracking app for Flipkart sellers.

---

## 📦 What's Inside

```
profx/
├── backend/              # Node.js + Express + Prisma API
├── frontend/             # React app
├── sample-return-report.csv
└── SETUP_GUIDE.md        # (this file)
```

---

## 🧰 Prerequisites

- **Node.js 18+** and npm
- **PostgreSQL 14+** (local, or hosted — production runs on [Neon](https://neon.tech))
- A **Razorpay** account (test mode is fine for development)
- A **Resend** account for transactional emails (optional but recommended)

---

## 1️⃣ Razorpay Setup

ProfX uses Razorpay for the ₹599/month subscription payment.

### a) Create the account & get API keys

1. Sign up at [https://dashboard.razorpay.com](https://dashboard.razorpay.com)
2. Go to **Settings → API Keys** and click **Generate Test Key**
3. Copy the **Key ID** (starts with `rzp_test_…`) and the **Key Secret**
4. For production, repeat on the live dashboard to get `rzp_live_…` keys

### b) Create a subscription plan (optional)

You only need this if you want to use Razorpay's native recurring subscriptions. The default flow in ProfX charges ₹599 as a one-time order and tracks the period in the database, so this is **not required**.

If you do want native subscriptions:

1. Dashboard → **Subscriptions → Plans → Create Plan**
2. Plan name: `ProfX Starter`
3. Amount: `599` INR, Period: `monthly`
4. Copy the `plan_xxx` ID into `RAZORPAY_PLAN_ID` in your `.env`

### c) Configure the webhook

The webhook lets Razorpay tell your backend when a payment fails or is captured.

1. Dashboard → **Settings → Webhooks → Add New Webhook**
2. **URL:** `https://<your-backend-domain>/api/payment/webhook`
3. **Secret:** generate a strong random string — paste it into both Razorpay and your `RAZORPAY_WEBHOOK_SECRET` env var
4. **Events to subscribe to:** at minimum
   - `payment.captured`
   - `payment.failed`
5. Save.

> The backend validates the `x-razorpay-signature` header on every webhook call. Requests that don't validate are rejected.

---

## 2️⃣ Resend Setup (Email)

Resend powers the welcome email, payment receipt, and payment-failed notifications.

1. Sign up at [https://resend.com](https://resend.com)
2. **Domains → Add Domain** — add `profx.in` (or your domain)
3. Add the DNS records Resend gives you (SPF, DKIM, optionally DMARC) to your DNS provider
4. Wait for verification (usually 5–30 minutes)
5. Once verified, you can send from `noreply@profx.in`
6. **API Keys → Create API Key** — copy and paste into `RESEND_API_KEY`

> If `RESEND_API_KEY` is missing or empty, emails are silently skipped — the app still works fine for development.

---

## 3️⃣ Local Development

### Backend

```bash
cd backend
npm install
cp .env .env.local   # or just edit .env directly
```

Fill in `backend/.env`:

```env
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/profx
JWT_SECRET=replace-with-a-long-random-string
JWT_EXPIRES_IN=30d
PORT=5000
NODE_ENV=development
FRONTEND_URL=http://localhost:3000
ADMIN_EMAIL=pathakakshit17@gmail.com

RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxx
RAZORPAY_KEY_SECRET=xxxxxxxxxxxxxxxxx
RAZORPAY_PLAN_ID=                       # optional
RAZORPAY_WEBHOOK_SECRET=your-webhook-secret

RESEND_API_KEY=re_xxxxxxxxxxxxxxxxxxx   # optional, leave blank to skip emails
FROM_EMAIL=noreply@profx.in
```

Set up the database:

```bash
npx prisma generate
npx prisma db push
```

Start the server:

```bash
npm run dev     # if you have nodemon installed globally
# or
npm start
```

The API will be live at **http://localhost:5000/api**. Visit `/api/health` to verify.

### Frontend

```bash
cd ../frontend
npm install
```

Edit `frontend/.env`:

```env
REACT_APP_API_URL=http://localhost:5000/api
REACT_APP_RAZORPAY_KEY_ID=rzp_test_xxxxxxxxxx
```

Start the dev server:

```bash
npm start
```

The app will open at **http://localhost:3000**.

### First admin login

1. Open `http://localhost:3000/signup`
2. Sign up with `pathakakshit17@gmail.com`
3. You'll be auto-promoted to admin and skip the payment step
4. After login you'll land on `/admin`

---

## 4️⃣ Production Deployment

### Backend → Render

Production runs at **`https://profx-api.onrender.com`**, with the database on
**Neon** rather than a plugin of the host's.

1. Push the repo to GitHub
2. Go to [https://render.com](https://render.com) → **New → Web Service → Build and deploy from a Git repository**
3. Select the repo, set the **root directory** to `backend/`
4. Build command `npm install && npm run build`, start command `npm start` — both defined in `package.json`:
   - `build`: `npx prisma generate && npx prisma db push`
   - `start`: `node server.js`

   > The `--accept-data-loss` flag is deliberately **not** on the `build` script. With
   > it, a schema change that drops a column — and a rename looks like one to Prisma —
   > would be applied silently against production. Without it, that deploy fails instead
   > and you decide what to do. A change that loses no data still applies on its own, so
   > ordinary deploys are unaffected.
5. Create a Postgres database at [Neon](https://neon.tech) and copy its pooled connection
   string — it already ends in `?sslmode=require`
6. In **Environment**, add every variable from the local `.env`, including `DATABASE_URL`
   (nothing is injected for you), plus `NODE_ENV=production` and
   `FRONTEND_URL=https://www.profx.website`
7. The service listens on `process.env.PORT`, which Render sets, and binds to `0.0.0.0` — no manual config needed
8. Check it is up: `curl https://profx-api.onrender.com/api/health` should return
   `{"status":"ok","app":"ProfX","version":"2.0"}`

> `schema.prisma` lists `debian-openssl-3.0.x` under `binaryTargets` for Render's
> build image, alongside `linux-musl-openssl-3.0.x`. Removing either will produce
> a "query engine binary not found" error at runtime rather than at build time.

> **Adding a required column?** `prisma db push` cannot add a `NOT NULL` column to a
> table that already has rows, and the deploy will fail. Add it as nullable, backfill
> it, then set `NOT NULL` — directly against the database, before you deploy.

### Keeping the service awake

Render stops a free service after **15 idle minutes**, and starting it again takes
the better part of a minute. A packer who scans a parcel and waits that long does not
experience a cold start; they experience the app being broken.

The backend pings its own `/api/health` every 13 minutes to stop the idle clock ever
running out. It uses `RENDER_EXTERNAL_URL`, which Render sets itself, so **there is
nothing to configure** — it is on in production and silent locally, where there is no
public URL to call.

| Variable | Default | What it does |
| --- | --- | --- |
| `KEEP_AWAKE` | on | `off` disables the whole thing |
| `KEEP_AWAKE_MINUTES` | `13` | Gap between pings. Must stay under 15 |
| `KEEP_AWAKE_URL` | `RENDER_EXTERNAL_URL` | Override, for a host that does not announce itself |
| `KEEP_AWAKE_FROM` / `KEEP_AWAKE_TO` | unset | Hours to stay awake between, e.g. `6` and `1`. Unset means always |
| `KEEP_AWAKE_TZ` | `Asia/Kolkata` | Whose hours those are |

**Watch the free-tier hours.** A free Render plan allows 750 instance-hours a month,
and staying up around the clock spends about 730 of them — fine for one service, not
enough for two. If you add another, set a window: `KEEP_AWAKE_FROM=6`, `KEEP_AWAKE_TO=1`
keeps it up 06:00–01:00 IST and costs about 570 hours.

**What this cannot do** is wake a service that is already asleep — nothing running
inside it can. It does not need to: the service is awake when it boots, and after that
it is never idle long enough to be stopped. The gap is a crash or a long outage. If you
want cover for that too, point a free external pinger such as
[cron-job.org](https://cron-job.org) or [UptimeRobot](https://uptimerobot.com) at
`https://profx-api.onrender.com/api/health` every 10 minutes. That runs outside Render,
so it can wake a stopped service rather than only keeping a running one up.

The pings identify themselves as `profx-keep-awake` in the access log. The service logs
one line a day while it is working, and a warning on every failed ping.

### Frontend → Vercel

1. [https://vercel.com](https://vercel.com) → **Add New Project → Import Git Repository**
2. Set the **Root Directory** to `frontend/`
3. Framework Preset: **Create React App** (auto-detected)
4. **Environment Variables:**

   ```
   REACT_APP_API_URL=https://profx-api.onrender.com/api
   REACT_APP_RAZORPAY_KEY_ID=rzp_live_xxxxxxxxxx
   ```

5. Deploy. Vercel gives you a URL like `https://profx.vercel.app`; production is served
   at the custom domain **`https://www.profx.website`** (the apex redirects to `www`)
6. Go back to Render and set `FRONTEND_URL` to that same URL

### Update Razorpay webhook URL

Point the Razorpay dashboard's webhook at the live backend:

```
https://profx-api.onrender.com/api/payment/webhook
```

---

## 4️⃣.5 Amazon Shipping (Xpressbees and Shadowfax)

The **Amazon Shipping** page takes the packing-slip PDF from Seller Central,
books each order with the courier you pick, and prints the labels on the
branded template.

Two couriers can be booked through: **Xpressbees** and **Shadowfax**. The
**Book with** dropdown beside the Book button chooses between them, one courier
per batch. A courier with no credentials is listed but cannot be selected, and
Xpressbees stays the default so nothing changes for anyone who ignores this.

### What to put in `backend/.env`

```env
# Xpressbees franchise login
XPRESSBEES_USERNAME=xb46012
XPRESSBEES_PASSWORD=your-password
XPRESSBEES_SERVICE=b2c surface        # courier name; must match one courier only
XPRESSBEES_PICKUP_LOCATION=franchise  # franchise | customer
# XPRESSBEES_COURIER_ID=2             # only if the name match picks the wrong one

# Pickup and return address — printed on every label
SHIPPER_NAME=Shoppix
SHIPPER_COMPANY=Shoppix - Shoppix Co.
SHIPPER_PHONE=9368622958
SHIPPER_ADDRESS=63/7 Awas Vikas Colony, Bodla
SHIPPER_CITY=Agra
SHIPPER_STATE=Uttar Pradesh
SHIPPER_PINCODE=282007
SHIPPER_EMAIL=support@shoppixindia.com

# Parcel defaults, overridable per batch on the page
DEFAULT_WEIGHT_GRAMS=500
PARCEL_LENGTH_CM=25
PARCEL_BREADTH_CM=20
PARCEL_HEIGHT_CM=5
```

The page reads `/api/amazon-shipping/config` on load and names anything missing,
so a half-filled `.env` shows up as a banner rather than as a failed booking.

### Shadowfax

Shadowfax is optional. Leave it unset and the page offers Xpressbees alone.

```
# From the SFX 360 Partner Portal (https://shadowfax360.in/api-documentation)
# or your Shadowfax integration contact. Sent as "Authorization: Token <...>"
# and it does not expire.
SHADOWFAX_API_TOKEN=

# Staging unless told otherwise, on purpose: staging books against the real
# API and fires real webhooks, but dispatches no rider. Going live is this one
# line plus a production token, nothing else.
#   staging     https://dale.staging.shadowfax.in
#   production  https://dale.shadowfax.in
SHADOWFAX_BASE_URL=https://dale.staging.shadowfax.in
# Optional. Overrides the staging/production label the page shows. Anything
# unrecognised is treated as production, so the warning is the stern one.
SHADOWFAX_ENV=

# Optional, all with sensible defaults.
SHADOWFAX_SERVICE=Regular        # order_service
SHADOWFAX_ORDER_TYPE=marketplace # marketplace | warehouse | d2d
SHADOWFAX_RETURN_TYPE=seller     # seller = back to the pickup address
SHADOWFAX_TIMEOUT_MS=30000
```

If your account was issued OAuth2 client credentials instead of a token, set
`SHADOWFAX_CLIENT_ID` and `SHADOWFAX_CLIENT_SECRET` and leave
`SHADOWFAX_API_TOKEN` empty. The hourly token is fetched and renewed for you.

#### Going live

Staging and production are two separate accounts with **separate tokens** — the
staging token will not authenticate against production, so both lines change
together or neither does:

```env
SHADOWFAX_BASE_URL=https://dale.shadowfax.in
SHADOWFAX_API_TOKEN=<the production token, not the staging one>
```

On the deployed backend these are environment variables on the service
(Render → **profx-api** → *Environment*), not a file — set them there and
restart. Nothing else changes: no code, no redeploy of the frontend.

You can tell which one is answering without booking anything. The **Book with**
dropdown reads *Shadowfax (staging)* while it is on staging and plain
*Shadowfax* once it is live, and the confirmation before a batch changes from
"these are test bookings and no parcel will be collected" to "this buys a real
AWB for each one and cannot be undone except by cancelling". If the dropdown
still says *(staging)* after the restart, the base URL did not take.

Anything that is not the staging hostname counts as production, so a typo in
the URL shows the stern warning rather than quietly claiming to be a test.

The pickup and return addresses are the `SHIPPER_*` values already set for
Xpressbees — Shadowfax wants them on every request rather than configured on
their side, so there is nothing extra to fill in.

Two things to know about this API, both handled but worth understanding if you
are reading a log:

- **A refused booking arrives as HTTP 200** with `{"message":"Failure"}`. The
  reason is read out of the body and shown as the failure for that order.
- **A consignment worth ₹50,000 or more needs an e-way bill.** Shadowfax
  refuses it otherwise, so the booking is stopped here with that reason rather
  than sent and rejected.

Cancelling and tracking ask whichever courier actually carries the parcel,
read off the row. A parcel imported from someone else's label — India Post,
say — cannot be cancelled from here, and says so rather than sending the
request to the wrong company.

### How it works

1. **Orders → Print packing slips** in Seller Central, saved as PDF.
2. Upload it. Each order is read for the delivery address, SKU, quantity and
   order total. Orders already booked are shown as such and cannot be picked.
3. Set a default weight for the batch, override the odd heavy parcel in the table.
4. **Book.** Pick the courier in **Book with**, then book. Each order is sent
   one at a time, and the AWB that comes back is stored against the order along
   with the courier that issued it.
5. **Download labels** — one branded A4 page per parcel, and the page records
   that they were printed so a reprint is visibly a reprint.

### Orders booked somewhere other than this page

A parcel booked directly in a courier panel is refused here as *"ID already in
use"*: the courier keeps its own index on the order id, so nothing is
double-booked. It cannot be asked which AWB that order got, either — every
endpoint in the Xpressbees franchise API takes an AWB as input or returns one
with no order id beside it.

So the AWB has to be brought across. **Import AWBs from a label or export**
takes either kind of file, and the bytes decide which it is, not the file name:

1. Upload the packing slip as usual, so the page has the addresses and SKUs.
2. Upload one of:
   - **the label PDF** the courier or aggregator gave you — the better option,
     because it carries the carrier's name as well as the AWB;
   - **a Booking → Export** spreadsheet from the Xpressbees panel, which
     carries the AWB alone.

Orders in the file that are not in the slip are reported and ignored, and an
order already on record keeps the AWB it has. If a row was imported earlier
from a spreadsheet and had no carrier, a label for the same parcel fills that
in — the AWB is never touched.

#### What a label PDF is read for

One parcel per page, or several labels printed to a sheet; the labels on a
sheet are told apart by where they sit on it. From each one:

| Read | How |
| --- | --- |
| Order id | `Order Id #SPX40201854582957110`, `Ref. No: SPX-405-5883487-5373116`, `Order No: 403-...` — with or without the `SPX`, with or without the dashes |
| Carrier | a stated `Courier Name:` first, otherwise the branding line, matched against a list of Indian couriers |
| Service | whatever is left of that line — `PARCEL DOMESTIC`, `B2C` |
| AWB | four rules, in order of trust (below) |

The AWB is the one value that must not be guessed, because a wrong one sends a
parcel to the wrong address. It is taken only when the label effectively states
it:

1. **Captioned** — `AWB No: MS670181915IN`. An `E-Way Bill` caption is
   explicitly excluded; that is a GST document number.
2. **A postal article number** — `MS670181915IN`, the UPU's
   two-letters-nine-digits-country form.
3. **The head of the barcode** — couriers encode routing data after the AWB, so
   a short number printed beside a long barcode payload that begins with those
   same characters is the AWB. This is how the Smart Express form, which prints
   it nowhere else, is read.
4. **The only long number on the page** — for labels that print it under a
   barcode with no caption. Phones, pincodes, order ids, GST numbers and
   twelve-digit e-way bills are excluded first, and this fires *only* when
   exactly one candidate is left.

A page no rule fits is reported with the reason, never filled in from elsewhere
on the sheet. The same goes for a label whose order appears twice with two
different AWBs: neither is taken.

Carriers recognised by name: India Post, Smart Express, Xpressbees, Delhivery,
DTDC, Blue Dart, Ekart, Shadowfax, Ecom Express, Amazon Shipping, Professional
Couriers, Trackon, Gati, Safexpress, Shiprocket, XpressDel, Shypmax. A label
that names none of them still imports; the carrier is left unknown rather than
guessed, and a reprint is headed with the courier this app books through.

#### Spreadsheet exports

Columns are found by the shape of their values — an Amazon order id and a
14-digit AWB are both hard to mistake — so a renamed or reordered export keeps
working.

### An order is only booked once

`AmazonShipment` has a unique index on `(userId, orderId)`. A second attempt is
reported as "already booked" with the original AWB rather than buying another
AWB for a box that already has one. To genuinely rebook — a wrong weight, say —
cancel it first, which cancels the AWB with Xpressbees and frees the order.

### Notes

- Bookings are **prepaid** with a collectable amount of zero: the buyer has
  already paid Amazon. The code carries a COD path, but nothing sets it today.
- The documented API disagrees with itself over `payment_type` versus
  `payment_method`, so both are sent.
- Non-Latin characters are stripped from product titles — Helvetica cannot draw
  Devanagari. The SKU, printed as text, is what identifies the book.
- The AWB and order-ID barcodes are Code 128, generated in `utils/code128.js`
  and checked by decoding them back with ZXing.

---

## 5️⃣ Admin Panel Usage

The admin panel lives at `/admin` and is only accessible to the user whose email matches `ADMIN_EMAIL`.

### Dashboard stats
- **Total Sellers** — every signup
- **Active** — sellers with active subscription
- **Pending Payment** — signed up but not paid
- **Expired** — subscription period ended
- **Monthly Revenue** — sum of active subscriptions in the last 30 days, in ₹
- **Last 30 Days** — signups in the last 30 days

### Manual UPI activation

If a seller pays you directly via UPI instead of Razorpay:

1. Open `/admin`
2. Find the seller in the table (use search)
3. Click **Activate** in the actions column
4. Pick the duration: **1, 2, 3, 6, or 12 months**
5. Click **Activate for N month(s)** — done

This sets:
- `user.isActive = true`
- `subscription.status = "active"`
- `subscription.currentPeriodStart = now`
- `subscription.currentPeriodEnd = now + N months`

The seller will be able to log in immediately and use the app for that period.

### Deactivate

Click **Deactivate** in the seller's row. The seller is locked out and gets a notification email. They can re-activate by paying again.

### Delete

The 🗑 icon permanently removes the seller along with all their orders, SKUs, and subscription data. **This cannot be undone.** The admin account itself cannot be deleted.

---

## 6️⃣ Report Formats (for sellers)

### Pickup Report (CSV)
Required columns (case-sensitive header names):
- `ORDER ITEM ID` — the join key
- `Order Id`
- `SKU`
- `Dispatch by date`
- `Tracking ID`

All other columns are ignored.

### Settlement Report (Flipkart Excel)
- The file must contain a sheet named **`Orders`**
- Rows 0 and 1 are headers (skipped automatically)
- Data starts at row 2
- Column positions used: col 1 = Payment Date, col 2 = Bank Settlement Value (₹), col 6 = Order ID, col 7 = Order item ID (the join key)

### Return Report (CSV or Excel)
A single column of tracking IDs. The column can be named:
- `Tracking ID`
- `TrackingID`
- `tracking_id`
- …or the first column is used as fallback

See `sample-return-report.csv` in the repo root for a working example.

---

## 7️⃣ How the Matching Works

1. Seller uploads **Pickup Report** → rows go into `Order` table keyed on `orderItemId`, with `hasPickup = true` and `trackingId` stored
2. Seller uploads **Settlement Report** → rows match on `orderItemId`, set `hasSettlement = true`, `bankSettlement`, `paymentDate`
3. When both pickup and settlement exist for an order, `isMatched = true` and:
   ```
   profit = bankSettlement − SKU.purchasePrice
   ```
4. Seller uploads **Return Report** → orders matching the tracking IDs get `isReturned = true`, `profit = 0`, `returnDate = now`. Returned orders are excluded from dashboard totals.
5. When a seller adds or edits a **SKU purchase price**, profits for all matched orders with that SKU are immediately recalculated.

---

## 8️⃣ Troubleshooting

**Prisma can't connect / SSL errors**
Neon requires `?sslmode=require` on the `DATABASE_URL`; its pooled connection string
already includes it. Keep the **pooled** string, not the direct one.

**Razorpay checkout doesn't open**
Make sure `<script src="https://checkout.razorpay.com/v1/checkout.js"></script>` is the last tag inside `<body>` in `frontend/public/index.html`. Verify `REACT_APP_RAZORPAY_KEY_ID` is set.

**Welcome / receipt emails aren't sending**
Confirm the Resend domain is verified and `RESEND_API_KEY` + `FROM_EMAIL` are set on Render. Check the Render logs for "Resend error" lines. If `RESEND_API_KEY` is missing, emails are silently skipped — this is intentional.

**"Payment required" loop in the frontend**
Either the seller's subscription has expired (check `/admin`) or `isActive` is `false`. As admin, activate the seller manually for the desired duration.

**Frontend can't reach the API in production**
Confirm `REACT_APP_API_URL` on Vercel points to `https://profx-api.onrender.com/api`, **including `/api`** at the end. Check CORS — `server.js` already allows all origins by default; restrict in production if needed.

**Prisma engine errors on Render ("binary not found")**
The schema already includes the required `binaryTargets`: `["native", "linux-musl-openssl-3.0.x", "debian-openssl-3.0.x"]`. If you change the schema, regenerate with `npx prisma generate`.

---

## 9️⃣ License

Proprietary — © ProfX. Not for redistribution.
