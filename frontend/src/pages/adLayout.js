// The locked-text compositor.
//
// Phase A asks Gemini to draw the whole poster, lettering included. It is the
// closest match to the reference's glossy badges, but an image model
// approximates text, and a sale price is not a thing you approximate: a
// ₹1,347 that comes back as ₹1,547 is a price the shop did not agree to, and
// the Shoppix wordmark comes back as a lookalike every time.
//
// So in phase B the model draws only what it is good at — a lit scene with the
// real book covers standing in it — and everything that must be exactly right
// is drawn here, on a canvas, from the same brief. The price is the price. The
// coupon code is the coupon code. The logo is the actual SVG out of
// /public. Nothing is left to a sampler.
//
// The two halves have to agree about space, which is what SCENE_SAFE is for:
// the prompt reserves those bands at the top and bottom, and this module draws
// into exactly them. Change one and you must change the other, so both read it
// from here.

export const SCENE_SAFE = { top: 0.34, bottom: 0.36 };

export const AD_CANVAS = {
  '4:5': { w: 1080, h: 1350 },
  '9:16': { w: 1080, h: 1920 },
  '1:1': { w: 1080, h: 1080 },
  '3:4': { w: 1080, h: 1440 },
  '5:4': { w: 1350, h: 1080 },
  '16:9': { w: 1920, h: 1080 },
};

// Poster palettes. Every ad the shop runs is loud and high-contrast; these are
// the four combinations that actually appear in the references.
export const PALETTES = {
  classic: {
    label: 'Red & amber',
    ribbon: '#E11D1D',
    ribbonInk: '#FFFFFF',
    price: '#FFC107',
    priceInk: '#17120A',
    flash: '#E11D1D',
    flashInk: '#FFFFFF',
    coupon: '#FFE24A',
    couponInk: '#17120A',
    bar: '#101828',
    barInk: '#FFFFFF',
    headline: '#FFFFFF',
    headlineEdge: '#101828',
    bg: '#F4B223',
    comboInk: '#1A1208',
    badge: '#6D28D9',
  },
  royal: {
    label: 'Blue & yellow',
    ribbon: '#1D4ED8',
    ribbonInk: '#FFFFFF',
    price: '#FACC15',
    priceInk: '#14130A',
    flash: '#DC2626',
    flashInk: '#FFFFFF',
    coupon: '#FDE047',
    couponInk: '#14130A',
    bar: '#0B1B3F',
    barInk: '#FFFFFF',
    headline: '#FFFFFF',
    headlineEdge: '#0B1B3F',
    bg: '#FFD84D',
    comboInk: '#0B1B3F',
    badge: '#1D4ED8',
  },
  forest: {
    label: 'Green & amber',
    ribbon: '#047857',
    ribbonInk: '#FFFFFF',
    price: '#FBBF24',
    priceInk: '#18140A',
    flash: '#B91C1C',
    flashInk: '#FFFFFF',
    coupon: '#FDE68A',
    couponInk: '#18140A',
    bar: '#06302A',
    barInk: '#FFFFFF',
    headline: '#FFFFFF',
    headlineEdge: '#06302A',
    bg: '#F5D061',
    comboInk: '#06302A',
    badge: '#047857',
  },
  festive: {
    label: 'Maroon & gold',
    ribbon: '#9D174D',
    ribbonInk: '#FFFFFF',
    price: '#F5C542',
    priceInk: '#1A1206',
    flash: '#7C2D12',
    flashInk: '#FFFFFF',
    coupon: '#FFD970',
    couponInk: '#1A1206',
    bar: '#3B0A22',
    barInk: '#FFFFFF',
    headline: '#FFFFFF',
    headlineEdge: '#3B0A22',
    bg: '#F3C96B',
    comboInk: '#3B0A22',
    badge: '#9D174D',
  },
};

export const PALETTE_KEYS = Object.keys(PALETTES);

// ── fonts ───────────────────────────────────────────────────────────────
//
// The app already pulls DM Sans from Google, but DM Sans tops out at 800 and
// reads as a UI face. Poppins at 900 is the weight this kind of poster is set
// in. Loaded from this page rather than index.html so the other twenty pages
// do not pay for it.

const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Poppins:wght@600;700;800;900&display=swap';
const STACK = "Poppins, 'DM Sans', system-ui, -apple-system, sans-serif";

export async function ensureAdFonts() {
  if (typeof document === 'undefined') return;
  if (!document.getElementById('as-ad-font')) {
    const link = document.createElement('link');
    link.id = 'as-ad-font';
    link.rel = 'stylesheet';
    link.href = FONT_HREF;
    document.head.appendChild(link);
  }
  if (!document.fonts) return;
  try {
    await Promise.all(
      ['600', '700', '800', '900'].map((w) => document.fonts.load(`${w} 80px Poppins`)),
    );
  } catch (e) {
    // Offline, or Google blocked. The stack falls back to DM Sans, which is
    // lighter than intended but still renders a correct, readable ad.
  }
}

const font = (weight, size) => `${weight} ${Math.round(size)}px ${STACK}`;

/** Indian digit grouping: 1796 -> 1,796 and 125000 -> 1,25,000. */
export function inr(value) {
  const digits = String(value == null ? '' : value).replace(/[^\d]/g, '');
  if (!digits) return '';
  const last3 = digits.slice(-3);
  const rest = digits.slice(0, -3);
  if (!rest) return last3;
  return `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}`;
}

// ── small canvas helpers ────────────────────────────────────────────────

function rr(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, rad);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function shadow(ctx, blur, dy, alpha) {
  ctx.shadowColor = `rgba(8, 12, 24, ${alpha})`;
  ctx.shadowBlur = blur;
  ctx.shadowOffsetY = dy;
}
function noShadow(ctx) {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
}

/** Largest size at or below max that fits text on one line. */
function fitOneLine(ctx, text, maxWidth, maxSize, minSize, weight) {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = font(weight, size);
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 1;
  }
  ctx.font = font(weight, size);
  return size;
}

function wrap(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  words.forEach((word) => {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  });
  if (line) lines.push(line);
  return lines;
}

/** Largest size that wraps into at most maxLines. */
function fitWrapped(ctx, text, maxWidth, maxLines, maxSize, minSize, weight) {
  let size = maxSize;
  let lines = [];
  while (size > minSize) {
    ctx.font = font(weight, size);
    lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines) break;
    size -= 2;
  }
  ctx.font = font(weight, size);
  if (!lines.length) lines = wrap(ctx, text, maxWidth);
  return { size, lines: lines.slice(0, maxLines) };
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`could not load ${src}`));
    img.src = src;
  });
}

let logoPromise = null;
function loadLogo() {
  if (!logoPromise) {
    logoPromise = loadImage('/shoppix-logo.svg').catch(() => null);
  }
  return logoPromise;
}

/** Cover-fit, the way CSS background-size: cover works. */
function drawCover(ctx, img, W, H) {
  const scale = Math.max(W / img.width, H / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
}

// ── icons, drawn rather than fetched ────────────────────────────────────

function iconTruck(ctx, x, y, s, colour) {
  ctx.fillStyle = colour;
  rr(ctx, x, y + s * 0.18, s * 0.58, s * 0.46, s * 0.08); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(x + s * 0.62, y + s * 0.34);
  ctx.lineTo(x + s * 0.84, y + s * 0.34);
  ctx.lineTo(x + s, y + s * 0.5);
  ctx.lineTo(x + s, y + s * 0.64);
  ctx.lineTo(x + s * 0.62, y + s * 0.64);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.22, y + s * 0.7, s * 0.11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(x + s * 0.78, y + s * 0.7, s * 0.11, 0, Math.PI * 2); ctx.fill();
}

function iconCash(ctx, x, y, s, colour) {
  ctx.fillStyle = colour;
  rr(ctx, x, y + s * 0.22, s, s * 0.52, s * 0.07); ctx.fill();
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath(); ctx.arc(x + s * 0.5, y + s * 0.48, s * 0.13, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function iconCheck(ctx, x, y, s, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath(); ctx.arc(x + s * 0.5, y + s * 0.48, s * 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = s * 0.09;
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + s * 0.37, y + s * 0.49);
  ctx.lineTo(x + s * 0.47, y + s * 0.59);
  ctx.lineTo(x + s * 0.65, y + s * 0.37);
  ctx.stroke();
}

function iconGlobe(ctx, cx, cy, r, colour) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = Math.max(1.5, r * 0.16);
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(cx, cy, r * 0.45, r, 0, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - r, cy); ctx.lineTo(cx + r, cy); ctx.stroke();
}

/**
 * Pick an icon by what the caption is about, falling back to a tick.
 *
 * Cash is tested first on purpose: "CASH ON DELIVERY AVAILABLE" contains the
 * word delivery, so a delivery-first test hands the COD cell a truck and the
 * strip ends up with two identical icons.
 */
function trustIcon(ctx, caption, x, y, s, colour) {
  const text = String(caption).toLowerCase();
  if (/cash|\bcod\b|payment|money|emi/.test(text)) return iconCash(ctx, x, y, s, colour);
  if (/deliver|shipping|courier|dispatch/.test(text)) return iconTruck(ctx, x, y, s, colour);
  return iconCheck(ctx, x, y, s, colour);
}

function starburst(ctx, cx, cy, outer, inner, points) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / points - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

// ── the composite ───────────────────────────────────────────────────────

/**
 * Draws the finished ad onto `canvas`.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {string|null} opts.sceneSrc  data URL of the generated backdrop
 * @param {object} opts.brief          the same brief the prompt was built from
 * @param {string} opts.ratio
 * @param {string} opts.palette
 */
// ── templates ───────────────────────────────────────────────────────────
//
// One reference ad is one template. That is the whole trick: "make it exactly
// like this, with my details" is not something you can ask an image model for
// — it will approximate, and approximating a coupon code is useless. So each
// reference the shop wants to reuse gets encoded once as a draw routine, and
// the brief fills its slots.

export const TEMPLATES = {
  shoppix: {
    label: 'Shoppix poster',
    hint: 'Badge, edition ribbon, headline, subject strip, books over a photographed scene, price panel, coupon, trust strip, website bar.',
    needsScene: true,
  },
  combo: {
    label: 'Combo / features grid',
    hint: 'Flat colour, logo tab, three-part headline with a banner, class badge, the books inside a drawn shopping bag, price pill, a row of feature cells, and a three-part bottom bar.',
    needsScene: false,
  },
};

export const TEMPLATE_KEYS = Object.keys(TEMPLATES);

/**
 * Draws the finished ad onto `canvas`.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {object} opts
 * @param {string|null} opts.sceneSrc     data URL of a generated backdrop
 * @param {string[]}   opts.productSrcs   the uploaded cover images, in order
 * @param {object}     opts.brief
 * @param {string}     opts.ratio
 * @param {string}     opts.palette
 * @param {string}     opts.template
 */
export async function renderAd(canvas, {
  sceneSrc,
  productSrcs = [],
  brief = {},
  ratio = '4:5',
  palette = 'classic',
  template = 'shoppix',
}) {
  await ensureAdFonts();

  const size = AD_CANVAS[ratio] || AD_CANVAS['4:5'];
  const W = size.w;
  const H = size.h;
  canvas.width = W;
  canvas.height = H;

  const ctx = canvas.getContext('2d');
  const u = W / 1080;
  const pal = PALETTES[palette] || PALETTES.classic;

  const [scene, logo, products] = await Promise.all([
    sceneSrc ? loadImage(sceneSrc).catch(() => null) : Promise.resolve(null),
    loadLogo(),
    // A cover that will not load is skipped rather than failing the whole ad.
    Promise.all(productSrcs.map((src) => loadImage(src).catch(() => null)))
      .then((list) => list.filter(Boolean)),
  ]);

  const env = { ctx, W, H, u, pal, scene, logo, products, brief, ratio };
  if (template === 'combo') drawCombo(env);
  else drawShoppix(env);

  return canvas;
}

function drawShoppix({ ctx, W, H, u, pal, scene, logo, brief, ratio }) {
  // backdrop
  ctx.clearRect(0, 0, W, H);
  if (scene) {
    drawCover(ctx, scene, W, H);
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#E8EEF7');
    g.addColorStop(1, '#C9D6E8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  const pad = Math.round(W * 0.045);
  // A 9:16 story loses its top and bottom bands to the app's own interface.
  const vSafe = ratio === '9:16' ? Math.round(H * 0.11) : pad;
  const inner = W - pad * 2;

  // ── top group ─────────────────────────────────────────────────────
  let y = vSafe;

  const badgeH = Math.round(96 * u);
  const ribbonW = Math.round(inner * 0.4);

  if (brief.brandName || logo) {
    const badgeW = Math.round(inner * 0.46);
    ctx.fillStyle = '#FFFFFF';
    shadow(ctx, 26 * u, 6 * u, 0.26);
    rr(ctx, pad, y, badgeW, badgeH, 22 * u);
    ctx.fill();
    noShadow(ctx);

    const padIn = Math.round(16 * u);
    if (logo) {
      const maxW = badgeW - padIn * 2;
      const maxH = badgeH - padIn * 2;
      const s = Math.min(maxW / logo.width, maxH / logo.height);
      const lw = logo.width * s;
      const lh = logo.height * s;
      ctx.drawImage(logo, pad + (badgeW - lw) / 2, y + (badgeH - lh) / 2, lw, lh);
    } else {
      ctx.fillStyle = '#101828';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      fitOneLine(ctx, brief.brandName, badgeW - padIn * 2, 44 * u, 20 * u, 800);
      ctx.fillText(brief.brandName, pad + badgeW / 2, y + badgeH / 2);
    }
  }

  if (brief.editionBadge) {
    const x = W - pad - ribbonW;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(800, 30 * u);
    const lines = wrap(ctx, String(brief.editionBadge).toUpperCase(), ribbonW - 28 * u);
    const shown = lines.slice(0, 3);
    const lh = 34 * u;
    const h = Math.max(badgeH, shown.length * lh + 26 * u);

    ctx.fillStyle = pal.ribbon;
    shadow(ctx, 22 * u, 6 * u, 0.3);
    rr(ctx, x, y, ribbonW, h, 18 * u);
    ctx.fill();
    noShadow(ctx);

    ctx.fillStyle = pal.ribbonInk;
    const start = y + h / 2 - ((shown.length - 1) * lh) / 2;
    shown.forEach((line, i) => ctx.fillText(line, x + ribbonW / 2, start + i * lh));
    y += Math.max(badgeH, h);
  } else {
    y += badgeH;
  }

  y += Math.round(22 * u);

  if (brief.publisher) {
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const h = Math.round(52 * u);
    const size2 = fitOneLine(ctx, brief.publisher, inner * 0.6, 34 * u, 18 * u, 800);
    const w = Math.min(inner, ctx.measureText(brief.publisher).width + 36 * u);
    ctx.fillStyle = pal.ribbon;
    shadow(ctx, 16 * u, 4 * u, 0.24);
    rr(ctx, pad, y, w, h, 12 * u);
    ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = pal.ribbonInk;
    ctx.font = font(800, size2);
    ctx.fillText(brief.publisher, pad + 18 * u, y + h / 2);
    y += h + Math.round(14 * u);
  }

  if (brief.headline) {
    const { size: hs, lines } = fitWrapped(ctx, brief.headline, inner, 3, 86 * u, 34 * u, 900);
    const lh = hs * 1.1;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    lines.forEach((line, i) => {
      const ly = y + i * lh;
      ctx.font = font(900, hs);
      ctx.strokeStyle = pal.headlineEdge;
      ctx.lineWidth = Math.max(4, hs * 0.14);
      shadow(ctx, 18 * u, 5 * u, 0.4);
      ctx.strokeText(line, pad, ly);
      noShadow(ctx);
      ctx.fillStyle = pal.headline;
      ctx.fillText(line, pad, ly);
    });
    y += lines.length * lh + Math.round(14 * u);
  }

  if (brief.subjects) {
    const h = Math.round(58 * u);
    ctx.fillStyle = pal.bar;
    shadow(ctx, 16 * u, 4 * u, 0.26);
    rr(ctx, pad, y, inner, h, 14 * u);
    ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = pal.barInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitOneLine(ctx, brief.subjects, inner - 28 * u, 30 * u, 15 * u, 700);
    ctx.fillText(brief.subjects, pad + inner / 2, y + h / 2);
  }

  // ── bottom group, stacked upward ──────────────────────────────────
  let b = H - vSafe;

  const website = brief.website;
  const cta = brief.ctaLabel;
  if (website || cta) {
    const h = Math.round(74 * u);
    b -= h;
    let barW = inner;
    if (cta) {
      ctx.font = font(800, 28 * u);
      const ctaW = Math.min(inner * 0.4, ctx.measureText(cta).width + 60 * u);
      const x = W - pad - ctaW;
      ctx.fillStyle = pal.price;
      shadow(ctx, 18 * u, 5 * u, 0.3);
      rr(ctx, x, b, ctaW, h, h / 2);
      ctx.fill();
      noShadow(ctx);
      ctx.fillStyle = pal.priceInk;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(cta, x + ctaW / 2, b + h / 2);
      barW = inner - ctaW - 16 * u;
    }
    if (website) {
      ctx.fillStyle = pal.bar;
      shadow(ctx, 18 * u, 5 * u, 0.3);
      rr(ctx, pad, b, barW, h, h / 2);
      ctx.fill();
      noShadow(ctx);
      const r = h * 0.2;
      iconGlobe(ctx, pad + h * 0.52, b + h / 2, r, pal.barInk);
      ctx.fillStyle = pal.barInk;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      fitOneLine(ctx, website, barW - h * 1.1, 32 * u, 16 * u, 700);
      ctx.fillText(website, pad + h * 0.9, b + h / 2);
    }
    b -= Math.round(16 * u);
  }

  const trust = (Array.isArray(brief.trust) ? brief.trust : []).filter(Boolean);
  if (trust.length) {
    const h = Math.round(92 * u);
    b -= h;
    ctx.fillStyle = 'rgba(255,255,255,0.96)';
    shadow(ctx, 18 * u, 5 * u, 0.26);
    rr(ctx, pad, b, inner, h, 16 * u);
    ctx.fill();
    noShadow(ctx);

    const cell = inner / trust.length;
    trust.forEach((caption, i) => {
      const cx = pad + cell * i;
      if (i > 0) {
        ctx.strokeStyle = 'rgba(16,24,40,0.14)';
        ctx.lineWidth = Math.max(1, 1.5 * u);
        ctx.beginPath();
        ctx.moveTo(cx, b + 16 * u);
        ctx.lineTo(cx, b + h - 16 * u);
        ctx.stroke();
      }
      const s = h * 0.4;
      trustIcon(ctx, caption, cx + 16 * u, b + h / 2 - s / 2, s, pal.bar);

      const textX = cx + 16 * u + s + 10 * u;
      const textW = cell - (textX - cx) - 12 * u;
      ctx.fillStyle = '#101828';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font(800, 19 * u);
      const lines = wrap(ctx, String(caption).toUpperCase(), textW).slice(0, 3);
      let fs = 19 * u;
      if (lines.length > 2) { fs = 16 * u; ctx.font = font(800, fs); }
      const lh = fs * 1.18;
      const start = b + h / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((line, li) => ctx.fillText(line, textX, start + li * lh));
    });
    b -= Math.round(18 * u);
  }

  if (brief.coupon || brief.bonusLine) {
    const h = Math.round(100 * u);
    b -= h;
    let couponW = brief.bonusLine ? inner * 0.56 : inner * 0.72;
    if (!brief.coupon) couponW = 0;

    if (brief.coupon) {
      ctx.fillStyle = pal.coupon;
      shadow(ctx, 20 * u, 6 * u, 0.3);
      rr(ctx, pad, b, couponW, h, 16 * u);
      ctx.fill();
      noShadow(ctx);
      // ticket notches
      ctx.save();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(pad, b + h / 2, h * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(pad + couponW, b + h / 2, h * 0.14, 0, Math.PI * 2); ctx.fill();
      ctx.restore();

      const label = brief.couponLabel || 'USE CODE';
      ctx.fillStyle = pal.couponInk;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = font(700, 20 * u);
      const labelW = ctx.measureText(label).width;
      ctx.fillText(label, pad + 26 * u, b + h / 2);

      const codeX = pad + 26 * u + labelW + 16 * u;
      ctx.setLineDash([6 * u, 6 * u]);
      ctx.strokeStyle = 'rgba(23,18,10,0.35)';
      ctx.lineWidth = Math.max(1, 2 * u);
      ctx.beginPath();
      ctx.moveTo(codeX - 8 * u, b + 16 * u);
      ctx.lineTo(codeX - 8 * u, b + h - 16 * u);
      ctx.stroke();
      ctx.setLineDash([]);

      fitOneLine(ctx, brief.coupon, couponW - (codeX - pad) - 22 * u, 48 * u, 20 * u, 900);
      ctx.fillText(brief.coupon, codeX + 6 * u, b + h / 2);
    }

    if (brief.bonusLine) {
      const x = brief.coupon ? pad + couponW + 18 * u : pad;
      const w = W - pad - x;
      ctx.fillStyle = pal.flash;
      shadow(ctx, 18 * u, 5 * u, 0.28);
      rr(ctx, x, b, w, h, 16 * u);
      ctx.fill();
      noShadow(ctx);
      ctx.fillStyle = pal.flashInk;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = font(800, 22 * u);
      const lines = wrap(ctx, brief.bonusLine, w - 24 * u).slice(0, 3);
      let fs = 22 * u;
      if (lines.length > 2) { fs = 18 * u; ctx.font = font(800, fs); }
      const lh = fs * 1.2;
      const start = b + h / 2 - ((lines.length - 1) * lh) / 2;
      lines.forEach((line, i) => ctx.fillText(line, x + w / 2, start + i * lh));
    }
    b -= Math.round(16 * u);
  }

  if (brief.price || brief.mrp) {
    const h = Math.round(136 * u);
    b -= h;
    const flashR = brief.discount ? h * 0.52 : 0;
    const panelW = inner - (flashR ? flashR * 2 + 12 * u : 0);

    ctx.fillStyle = pal.price;
    shadow(ctx, 24 * u, 7 * u, 0.32);
    rr(ctx, pad, b, panelW, h, 20 * u);
    ctx.fill();
    noShadow(ctx);

    let tx = pad + 28 * u;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    if (brief.mrp) {
      const mrpText = `MRP: ₹${inr(brief.mrp)}`;
      ctx.font = font(700, 26 * u);
      ctx.fillStyle = 'rgba(23,18,10,0.66)';
      ctx.fillText(mrpText, tx, b + h * 0.33);
      const mw = ctx.measureText(mrpText).width;
      ctx.strokeStyle = 'rgba(23,18,10,0.66)';
      ctx.lineWidth = Math.max(2, 3 * u);
      ctx.beginPath();
      ctx.moveTo(tx - 2 * u, b + h * 0.33);
      ctx.lineTo(tx + mw + 2 * u, b + h * 0.31);
      ctx.stroke();
    }

    if (brief.price) {
      const text = `₹${inr(brief.price)}`;
      const avail = panelW - (tx - pad) - 24 * u;
      const ps = fitOneLine(ctx, text, avail, brief.mrp ? 76 * u : 92 * u, 30 * u, 900);
      ctx.fillStyle = pal.priceInk;
      ctx.font = font(900, ps);
      ctx.fillText(text, tx, brief.mrp ? b + h * 0.68 : b + h / 2);
    }

    if (brief.discount) {
      const cx = W - pad - flashR;
      const cy = b + h / 2;
      ctx.fillStyle = pal.flash;
      shadow(ctx, 18 * u, 5 * u, 0.3);
      starburst(ctx, cx, cy, flashR, flashR * 0.78, 12);
      ctx.fill();
      noShadow(ctx);
      ctx.fillStyle = pal.flashInk;
      ctx.textAlign = 'center';
      const label = `${brief.discount}%`;
      fitOneLine(ctx, label, flashR * 1.5, 34 * u, 14 * u, 900);
      ctx.fillText(label, cx, cy - 11 * u);
      ctx.font = font(800, 19 * u);
      ctx.fillText('OFF', cx, cy + 15 * u);
    }
  }

}

// ── the combo / features-grid template ──────────────────────────────────
//
// Built from the Arihant combo creative: flat colour behind everything, the
// shop's mark on a tab flush to the top-left, a three-part headline whose
// middle line sits on a skewed banner, a tilted class badge, the books framed
// by a drawn shopping bag, a price pill, a row of feature cells on a white
// card, and a bottom bar split into note / button / website.
//
// Nothing here needs a generated backdrop. The background is a flat colour and
// the books are the seller's own cover images placed directly, so an ad in
// this template costs nothing and appears the instant the brief is typed. A
// generated scene is still used if one is present, for the sellers who want
// one.

function drawCombo({ ctx, W, H, u, pal, scene, logo, products, brief, ratio }) {
  const pad = Math.round(W * 0.05);
  const vSafe = ratio === '9:16' ? Math.round(H * 0.10) : Math.round(H * 0.025);
  const inner = W - pad * 2;

  // backdrop: flat brand colour, or the generated scene when there is one
  if (scene) {
    drawCover(ctx, scene, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, W, H);
    // the faint radiating wash the reference has behind its bag
    const glow = ctx.createRadialGradient(W / 2, H * 0.48, W * 0.05, W / 2, H * 0.48, W * 0.7);
    glow.addColorStop(0, 'rgba(255,255,255,0.16)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
  }

  // ── top: logo tab and board pill ─────────────────────────────────
  let y = vSafe;
  const tabH = Math.round(84 * u);

  if (logo) {
    // Flush to the left edge with only the right end rounded, as the
    // reference has it. White rather than a colour fill so the real logo
    // keeps its own colours instead of being knocked out.
    const tabW = Math.round(inner * 0.42);
    ctx.fillStyle = '#FFFFFF';
    shadow(ctx, 18 * u, 5 * u, 0.2);
    ctx.beginPath();
    const r = tabH / 2;
    ctx.moveTo(0, y);
    ctx.lineTo(tabW - r, y);
    ctx.arcTo(tabW, y, tabW, y + r, r);
    ctx.arcTo(tabW, y + tabH, tabW - r, y + tabH, r);
    ctx.lineTo(0, y + tabH);
    ctx.closePath();
    ctx.fill();
    noShadow(ctx);

    const padIn = Math.round(14 * u);
    const maxW = tabW - padIn - pad;
    const maxH = tabH - padIn * 2;
    const s = Math.min(maxW / logo.width, maxH / logo.height);
    ctx.drawImage(logo, pad * 0.6, y + (tabH - logo.height * s) / 2, logo.width * s, logo.height * s);
  }

  if (brief.editionBadge) {
    ctx.font = font(800, 28 * u);
    const text = brief.editionBadge;
    const w = Math.min(inner * 0.46, ctx.measureText(text).width + 44 * u);
    const h = Math.round(66 * u);
    const x = W - pad - w;
    const ty = y + (tabH - h) / 2;
    ctx.fillStyle = '#FFFFFF';
    shadow(ctx, 16 * u, 4 * u, 0.18);
    rr(ctx, x, ty, w, h, h / 2);
    ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = pal.comboInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    fitOneLine(ctx, text, w - 28 * u, 28 * u, 14 * u, 800);
    ctx.fillText(text, x + w / 2, ty + h / 2);
  }
  y += tabH + Math.round(26 * u);

  // ── headline: plain line, banner line, plain line ────────────────
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const cx = W / 2;

  if (brief.headline) {
    const { size, lines } = fitWrapped(ctx, brief.headline, inner, 2, 74 * u, 32 * u, 900);
    const lh = size * 1.08;
    ctx.fillStyle = pal.comboInk;
    lines.forEach((line, i) => {
      ctx.font = font(900, size);
      ctx.fillText(line, cx, y + i * lh);
    });
    y += lines.length * lh + Math.round(14 * u);
  }

  if (brief.bannerLine) {
    const h = Math.round(74 * u);
    const size = fitOneLine(ctx, brief.bannerLine, inner - 70 * u, 46 * u, 20 * u, 900);
    const w = Math.min(inner, ctx.measureText(brief.bannerLine).width + 70 * u);
    // the slight skew the reference's red banner has
    ctx.save();
    ctx.translate(cx, y + h / 2);
    ctx.transform(1, 0, -0.09, 1, 0, 0);
    ctx.fillStyle = pal.ribbon;
    shadow(ctx, 18 * u, 6 * u, 0.26);
    rr(ctx, -w / 2, -h / 2, w, h, 10 * u);
    ctx.fill();
    noShadow(ctx);
    ctx.restore();

    ctx.fillStyle = pal.ribbonInk;
    ctx.textBaseline = 'middle';
    ctx.font = font(900, size);
    ctx.fillText(brief.bannerLine, cx, y + h / 2);
    ctx.textBaseline = 'top';
    y += h + Math.round(14 * u);
  }

  if (brief.headline2) {
    const size = fitOneLine(ctx, brief.headline2, inner, 74 * u, 28 * u, 900);
    ctx.fillStyle = pal.comboInk;
    ctx.font = font(900, size);
    ctx.fillText(brief.headline2, cx, y);
    y += size * 1.1 + Math.round(10 * u);
  }

  // ── bottom, stacked upward ───────────────────────────────────────
  let b = H - vSafe;

  if (brief.website || brief.ctaLabel || brief.bottomNote) {
    const h = Math.round(88 * u);
    b -= h;
    ctx.fillStyle = pal.bar;
    shadow(ctx, 20 * u, 6 * u, 0.3);
    rr(ctx, pad, b, inner, h, 18 * u);
    ctx.fill();
    noShadow(ctx);

    const mid = b + h / 2;
    let cursor = pad + 26 * u;
    ctx.textBaseline = 'middle';

    if (brief.bottomNote) {
      ctx.textAlign = 'left';
      ctx.fillStyle = pal.barInk;
      const avail = inner * 0.42;
      fitOneLine(ctx, brief.bottomNote, avail, 25 * u, 12 * u, 700);
      ctx.fillText(brief.bottomNote, cursor, mid);
      cursor += Math.min(avail, ctx.measureText(brief.bottomNote).width) + 20 * u;
      ctx.strokeStyle = 'rgba(255,255,255,0.34)';
      ctx.lineWidth = Math.max(1, 1.6 * u);
      ctx.beginPath();
      ctx.moveTo(cursor, b + 20 * u);
      ctx.lineTo(cursor, b + h - 20 * u);
      ctx.stroke();
      cursor += 20 * u;
    }

    let rightEdge = W - pad - 26 * u;
    if (brief.website) {
      ctx.textAlign = 'right';
      ctx.fillStyle = pal.barInk;
      fitOneLine(ctx, brief.website, inner * 0.3, 25 * u, 12 * u, 800);
      ctx.fillText(brief.website, rightEdge, mid);
      rightEdge -= ctx.measureText(brief.website).width + 22 * u;
    }

    if (brief.ctaLabel) {
      ctx.font = font(900, 26 * u);
      const bw = Math.min(rightEdge - cursor, ctx.measureText(brief.ctaLabel).width + 48 * u);
      if (bw > 60 * u) {
        const bh = Math.round(58 * u);
        const bx = rightEdge - bw;
        ctx.fillStyle = pal.price;
        rr(ctx, bx, mid - bh / 2, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = pal.priceInk;
        ctx.textAlign = 'center';
        fitOneLine(ctx, brief.ctaLabel, bw - 24 * u, 26 * u, 13 * u, 900);
        ctx.fillText(brief.ctaLabel, bx + bw / 2, mid);
      }
    }
    b -= Math.round(18 * u);
  }

  const features = (Array.isArray(brief.features) ? brief.features : []).filter(Boolean).slice(0, 6);
  if (features.length) {
    const h = Math.round(166 * u);
    b -= h;
    ctx.fillStyle = 'rgba(255,255,255,0.97)';
    shadow(ctx, 20 * u, 6 * u, 0.22);
    rr(ctx, pad, b, inner, h, 20 * u);
    ctx.fill();
    noShadow(ctx);

    // the small "Features" tab straddling the top edge of the card
    const label = brief.featuresLabel || 'Features';
    ctx.font = font(800, 24 * u);
    const lw = ctx.measureText(label).width + 44 * u;
    const lh2 = Math.round(50 * u);
    ctx.fillStyle = pal.bar;
    rr(ctx, W / 2 - lw / 2, b - lh2 / 2, lw, lh2, lh2 / 2);
    ctx.fill();
    ctx.fillStyle = pal.barInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, W / 2, b);

    const cell = inner / features.length;
    features.forEach((caption, i) => {
      const left = pad + cell * i;
      if (i > 0) {
        ctx.strokeStyle = 'rgba(16,24,40,0.12)';
        ctx.lineWidth = Math.max(1, 1.4 * u);
        ctx.beginPath();
        ctx.moveTo(left, b + 34 * u);
        ctx.lineTo(left, b + h - 18 * u);
        ctx.stroke();
      }
      const s = Math.min(cell * 0.4, 46 * u);
      const ix = left + cell / 2 - s / 2;
      const iy = b + 40 * u;
      ctx.fillStyle = pal.ribbon;
      rr(ctx, ix - 6 * u, iy - 6 * u, s + 12 * u, s + 12 * u, 12 * u);
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.globalAlpha = 1;
      featureIcon(ctx, i, ix, iy, s, pal.ribbon);

      ctx.fillStyle = '#101828';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let fs = 18 * u;
      ctx.font = font(800, fs);
      let lines = wrap(ctx, caption, cell - 18 * u);
      if (lines.length > 3) {
        fs = 15 * u;
        ctx.font = font(800, fs);
        lines = wrap(ctx, caption, cell - 14 * u).slice(0, 3);
      }
      const startY = iy + s + 16 * u;
      lines.forEach((line, li) => ctx.fillText(line, left + cell / 2, startY + li * fs * 1.2));
    });
    b -= Math.round(22 * u);
  }

  if (brief.price) {
    const h = Math.round(92 * u);
    b -= h;
    const prefix = brief.priceLead || 'Just';
    const amount = `₹${inr(brief.price)}/-`;
    ctx.font = font(900, 48 * u);
    const w = Math.min(inner * 0.78, ctx.measureText(`${prefix} ${amount}`).width + 76 * u);
    const x = W / 2 - w / 2;

    ctx.fillStyle = pal.ribbon;
    shadow(ctx, 22 * u, 7 * u, 0.3);
    rr(ctx, x, b, w, h, h / 2);
    ctx.fill();
    noShadow(ctx);

    const size = fitOneLine(ctx, `${prefix} ${amount}`, w - 60 * u, 48 * u, 20 * u, 900);
    ctx.font = font(900, size);
    const total = ctx.measureText(`${prefix} ${amount}`).width;
    let tx = W / 2 - total / 2;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.ribbonInk;
    ctx.fillText(`${prefix} `, tx, b + h / 2);
    tx += ctx.measureText(`${prefix} `).width;
    // the figure itself in the accent colour, as the reference has it
    ctx.fillStyle = pal.price;
    ctx.fillText(amount, tx, b + h / 2);

    // the little chevron sparkles either side
    ctx.strokeStyle = pal.comboInk;
    ctx.lineWidth = Math.max(2, 5 * u);
    ctx.lineCap = 'round';
    [-1, 1].forEach((dir) => {
      for (let k = 0; k < 2; k += 1) {
        const sx = W / 2 + dir * (w / 2 + (24 + k * 22) * u);
        ctx.beginPath();
        ctx.moveTo(sx - dir * 9 * u, b + h / 2 - 14 * u);
        ctx.lineTo(sx + dir * 7 * u, b + h / 2);
        ctx.lineTo(sx - dir * 9 * u, b + h / 2 + 14 * u);
        ctx.stroke();
      }
    });
    b -= Math.round(20 * u);
  }

  // ── the middle: a drawn shopping bag holding the covers ──────────
  drawBagWithBooks(ctx, { x: pad, y, w: inner, h: Math.max(0, b - y) }, products, pal, u, brief);

  // the tilted class badge, drawn last so it sits over the bag's corner
  if (brief.classBadge) {
    ctx.save();
    const bw = Math.round(240 * u);
    const bh = Math.round(104 * u);
    const bx = pad + 10 * u;
    const by = y - 10 * u;
    ctx.translate(bx + bw / 2, by + bh / 2);
    ctx.rotate(-0.07);
    ctx.fillStyle = pal.badge;
    shadow(ctx, 18 * u, 6 * u, 0.3);
    rr(ctx, -bw / 2, -bh / 2, bw, bh, 18 * u);
    ctx.fill();
    noShadow(ctx);
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const parts = String(brief.classBadge).split(/\s+/);
    const lead = parts.length > 1 ? parts[0] : '';
    const rest = parts.length > 1 ? parts.slice(1).join(' ') : brief.classBadge;
    if (lead) {
      ctx.font = font(700, 22 * u);
      ctx.fillText(lead.toUpperCase(), 0, -bh * 0.22);
    }
    fitOneLine(ctx, rest.toUpperCase(), bw - 26 * u, 40 * u, 16 * u, 900);
    ctx.fillText(rest.toUpperCase(), 0, lead ? bh * 0.17 : 0);
    ctx.restore();
  }
}

/** The outlined bag the covers stand in, plus the covers themselves. */
function drawBagWithBooks(ctx, box, products, pal, u, brief) {
  if (box.h < 60 * u) return;

  // The bag takes the full width it is given. Tying its width to its height
  // made the covers width-limited, so three books came out around half the
  // height they should be — in the reference they nearly fill the bag.
  const bagW = box.w;
  const bagH = box.h * 0.92;
  const bx = box.x + (box.w - bagW) / 2;
  const by = box.y + (box.h - bagH) / 2 + bagH * 0.06;

  if (brief.showBag !== false) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(2, 5 * u);
    ctx.lineJoin = 'round';
    // handle
    ctx.beginPath();
    ctx.arc(bx + bagW / 2, by + bagH * 0.1, bagW * 0.17, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    // body
    rr(ctx, bx, by + bagH * 0.1, bagW, bagH * 0.9, 26 * u);
    ctx.stroke();
    ctx.restore();
  }

  const list = products.slice(0, 5);
  if (!list.length) return;

  const slotTop = by + bagH * 0.18;
  const slotH = bagH * 0.76;
  const gap = 14 * u;
  const slotW = (bagW - 44 * u - gap * (list.length - 1)) / list.length;

  list.forEach((img, i) => {
    const scale = Math.min(slotW / img.width, slotH / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const x = bx + 22 * u + i * (slotW + gap) + (slotW - w) / 2;
    const yy = slotTop + (slotH - h);
    shadow(ctx, 22 * u, 10 * u, 0.3);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(x, yy, w, h);
    noShadow(ctx);
    ctx.drawImage(img, x, yy, w, h);
  });
}

/** Six simple glyphs for the feature cells, cycled by position. */
function featureIcon(ctx, index, x, y, s, colour) {
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = Math.max(2, s * 0.09);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const k = index % 6;
  if (k === 0) {                                  // stack of papers
    ctx.strokeRect(x + s * 0.18, y + s * 0.1, s * 0.6, s * 0.72);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.3, y + s * 0.32); ctx.lineTo(x + s * 0.66, y + s * 0.32);
    ctx.moveTo(x + s * 0.3, y + s * 0.5); ctx.lineTo(x + s * 0.66, y + s * 0.5);
    ctx.stroke();
  } else if (k === 1) {                           // screen with a tick
    ctx.strokeRect(x + s * 0.1, y + s * 0.16, s * 0.8, s * 0.56);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.34, y + s * 0.44); ctx.lineTo(x + s * 0.46, y + s * 0.56);
    ctx.lineTo(x + s * 0.68, y + s * 0.3);
    ctx.stroke();
  } else if (k === 2) {                           // layered sheets
    ctx.strokeRect(x + s * 0.1, y + s * 0.24, s * 0.56, s * 0.56);
    ctx.strokeRect(x + s * 0.3, y + s * 0.1, s * 0.56, s * 0.56);
  } else if (k === 3) {                           // star / topper
    starburst(ctx, x + s * 0.5, y + s * 0.46, s * 0.38, s * 0.16, 5);
    ctx.fill();
  } else if (k === 4) {                           // bar chart
    ctx.fillRect(x + s * 0.16, y + s * 0.48, s * 0.16, s * 0.34);
    ctx.fillRect(x + s * 0.42, y + s * 0.28, s * 0.16, s * 0.54);
    ctx.fillRect(x + s * 0.68, y + s * 0.4, s * 0.16, s * 0.42);
  } else {                                        // clipboard
    ctx.strokeRect(x + s * 0.18, y + s * 0.16, s * 0.64, s * 0.68);
    ctx.beginPath();
    ctx.moveTo(x + s * 0.34, y + s * 0.44); ctx.lineTo(x + s * 0.46, y + s * 0.56);
    ctx.lineTo(x + s * 0.7, y + s * 0.28);
    ctx.stroke();
  }
  ctx.restore();
}
