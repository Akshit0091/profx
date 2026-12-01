import { SCENE_SAFE, inr } from './adLayout';

// Re-exported so the page keeps importing its formatting helpers from one
// place; it lives in adLayout because the compositor needs it too.
export { inr };

// Prompt templates for the Ad Studio.
//
// What this has to solve, and why it is not just "make me an ad":
//
// The ads that work for this shop are all the same poster with different
// content in it — logo top-left, edition ribbon top-right, headline, subject
// chips, the books rendered in three dimensions, a struck-through MRP beside a
// huge sale price, a coupon pill, a trust strip and a website bar. The look is
// fixed; only the product, the numbers and the backdrop change. So the prompt
// is written as a slot contract rather than a description of a mood, and every
// string that must appear in the finished image is quoted in it verbatim.
//
// Two failure modes drove most of the wording here:
//
//   1. Given a reference advertisement, the model wants to redraw that
//      advertisement. It will happily carry across the old price, the old
//      coupon code and the old publisher. The IMAGE ROLES section exists to
//      sever that, and the AD COPY section is declared the only source of text.
//
//   2. Image models approximate lettering. A ₹1,347 that comes back as ₹1,547
//      is a real cost on a live campaign, so the exactness demand is stated
//      once up front, repeated inside each slot, and checked again at the end.
//      Nano Banana Pro ("premium") is markedly better at this than 2.1 and is
//      the right default for anything with a price on it.

// ── Backdrops ───────────────────────────────────────────────────────────
//
// The backdrop is where a generated ad earns the word "unique". Everything
// else on the poster is deliberately identical from one ad to the next, so if
// the scene does not change the whole feed looks like one repeated post.

export const THEMES = {
  'wood-study': {
    label: 'Wood study desk',
    text: `A warm study scene. The books stand on a honey-toned wooden desk with a visible grain. Behind them, softly out of focus, a shelf of blurred book spines and a small potted plant with green leaves spilling in from the upper corners. Late-morning daylight from the left, warm and diffused, throwing soft contact shadows under the books.`,
  },
  'fresh-green': {
    label: 'Fresh green leaves',
    text: `A bright natural scene. The books stand on a pale wooden surface with real green foliage framing the upper-left and upper-right corners — broad leaves, slightly out of focus, catching the light. A soft sunlit green bokeh fills the background. Clean, fresh and airy, with crisp daylight and gentle leaf shadows falling across the surface.`,
  },
  classroom: {
    label: 'Classroom blackboard',
    text: `A classroom scene. Behind the books, a dark green blackboard carrying faint, half-erased chalk marks — no legible words, no formulas that could be misread. The books stand on a worn wooden school desk. Warm overhead light, soft chalk dust in the air, muted and scholarly.`,
  },
  'bright-flat': {
    label: 'Bright flat graphic',
    text: `No photographic scene. A flat, saturated graphic background in a single strong colour drawn from the product covers — a warm amber, a deep blue or a rich green — with soft radiating rays behind the books and a few scattered sparkle marks. The books sit on a simple drawn shelf or inside a large outlined shopping-bag shape. Poster-like, loud and uncluttered, in the manner of a publisher's own festival creative.`,
  },
  'exam-desk': {
    label: 'Exam prep desk',
    text: `A student's working desk. The books stand among the real props of exam preparation, kept well back and softly out of focus: a stack of ruled notebooks, two pens, a pair of spectacles, a small analogue clock. Warm lamp light from the right, a calm late-evening mood, with the books themselves brightly and evenly lit.`,
  },
  'gradient-pop': {
    label: 'Gradient pop',
    text: `A clean studio backdrop: a smooth vertical gradient between two bright, high-energy colours drawn from the product covers, with a large soft circular glow directly behind the books. A scattering of simple confetti shapes and starburst marks in the corners, kept sparse. Crisp studio lighting on the books, strong contact shadows, a bold and modern sale-poster feel.`,
  },
  festive: {
    label: 'Festive sale',
    text: `A festive Indian sale backdrop. A deep saturated base colour with warm golden bokeh lights, soft hanging marigold strings blurred along the top edge, and a gentle glow behind the books. Rich and celebratory without clutter, the books brightly lit and clearly separated from the background.`,
  },
};

export const THEME_KEYS = Object.keys(THEMES);

export const DEFAULT_TRUST = ['FREE DELIVERY', 'CASH ON DELIVERY AVAILABLE', '100% ORIGINAL BOOKS'];

// ── Fixed sections ──────────────────────────────────────────────────────

const ACCURACY = `TEXT ACCURACY — THE MOST IMPORTANT RULE IN THIS BRIEF
Every piece of text in the AD COPY section below is quoted. Render each quoted string character for character: the same words, the same spelling, the same capitalisation, the same digits, the same punctuation.
Prices use the Indian rupee sign and Indian digit grouping exactly as written. A figure written as ₹1,347 must appear as ₹1,347 — not ₹1347, not ₹1,247, not ₹1,547.
A coupon code is a password, not a word. Reproduce it exactly, with no letter changed, no digit changed, no space inserted and no part translated.
Do not print any word, number, price, percentage, code, website, phone number, logo or label that is not listed in AD COPY. No placeholder text, no invented tagline, no duplicated or faded ghost lettering behind the real lettering, no misspellings, no nonsense characters.
All lettering must be fully inside the frame, upright, sharp, and large enough to read on a phone screen.`;

const PRODUCTS = `THE PRODUCTS ARE FIXED — SECOND MOST IMPORTANT RULE
Each uploaded product photograph shows a real book that is already in stock. Read its cover off the photograph and reproduce it exactly.
- Keep the original cover design, subject, title, author line, typography, colours, illustrations, diagrams, badges and printed details as they appear in the reference. The books may be of any subject, class or edition — take all of it from the uploaded images and assume nothing.
- Use every uploaded product image exactly once. Do not omit one, duplicate one, swap two over or merge the artwork of two covers into one.
- Do not redesign, restyle, rewrite, translate, correct, recolour or embellish any cover. Do not invent spine text, side panels or extra graphics where the reference does not show them; use realistic neutral page edges and a plain spine instead.
- Distinguish the actual edge of each physical book from any banner, border or caption that happens to surround it in the uploaded photograph. External text must not be printed onto the book.
Turn each cover into a real, physically printed paperback: believable thickness, natural paper edges, a slight cover curvature, accurate perspective, realistic printed-paper texture, soft contact shadows and natural lighting. Keep every cover's original proportions — do not stretch, squash or over-tilt.`;

const FINISH = `VISUAL FINISH
Build this as a professional retail sale creative in the Indian ecommerce idiom — the house style of the uploaded style reference.
- Lettering: a heavy, rounded, condensed sans-serif. Headlines set tight, in solid blocks, with a clean outline or a soft drop shadow lifting them off the background. High contrast against whatever sits behind them.
- Badges and pills: solid fills with generous rounded corners, thin white keylines, and a soft shadow underneath so each one reads as a sticker laid on top of the scene. Ribbons and starbursts have crisp, clean edges.
- Colour: strong and saturated, pulled from the product covers so the poster and the books belong together. Reds and deep blues for urgency, warm yellow and amber for prices and coupon codes, white for the trust strip.
- Every element is cleanly separated from its neighbours and from the background. Nothing overlaps the book covers. Nothing is cropped by the frame.
- The whole poster must survive being seen at thumbnail size: the price and the product name are the two things that must still read when the image is small.
Do not add watermarks, stock-photo marks, borders around the whole image, collage panels, split screens, arrows, scribbles, QR codes, star ratings, review quotes, people, hands or faces.`;

// ── Framing, per shape ──────────────────────────────────────────────────

const FRAMING = {
  '4:5': `FRAMING — PORTRAIT 4:5 FEED POST
A portrait 4:5 composition filling the frame edge to edge. No white card, no outer border, no margin around the artwork.
Stack the poster in this order from top to bottom: the brand badge and the edition ribbon on one line across the top; the headline block; the subject strip; the products occupying the central third and the largest single area of the poster; the price block; the coupon pill; the trust strip; the website bar flush along the bottom.
Keep every element at least 5% of the frame width away from each edge. The products are the hero and must be the first thing the eye lands on.`,
  '9:16': `FRAMING — VERTICAL 9:16 STORY
A tall 9:16 composition filling the frame edge to edge. No white card, no outer border, no margin around the artwork.
This is a story, so the middle of the frame does the work: keep the top 12% and the bottom 12% of the height clear of anything that must be read, because the app's own interface covers those bands.
Stack from top to bottom inside the safe area: the brand badge and the edition ribbon on one line; the headline block; the subject strip; the products in the centre, large and dominant; the price block; the coupon pill; the trust strip; the website bar.
Let the backdrop run all the way to the top and bottom edges so the frame is never empty, and give the layout more vertical breathing room between blocks than a square post would have.`,
  '1:1': `FRAMING — SQUARE 1:1 FEED POST
A square 1:1 composition filling the frame edge to edge. No white card, no outer border, no margin around the artwork.
Stack from top to bottom: the brand badge and the edition ribbon on one line across the top; the headline block; the subject strip; the products across the middle as the largest single area; the price block and coupon pill; the trust strip; the website bar flush along the bottom.
Keep every element at least 5% of the frame width away from each edge.`,
  '3:4': `FRAMING — PORTRAIT 3:4
A portrait 3:4 composition filling the frame edge to edge, with no outer border or margin.
Stack from top to bottom: the brand badge and the edition ribbon across the top; the headline block; the subject strip; the products through the middle as the dominant area; the price block; the coupon pill; the trust strip; the website bar along the bottom.
Keep every element at least 5% of the frame width away from each edge.`,
  '16:9': `FRAMING — WIDE 16:9 BANNER
A wide 16:9 composition filling the frame edge to edge, with no outer border or margin.
Work in two columns rather than one stack: the products fill the left half, large and dominant; the right half carries the brand badge, the headline block, the subject strip, the price block, the coupon pill and the trust strip, stacked and left-aligned. The edition ribbon sits in the top-right corner and the website bar runs along the bottom edge of the full width.
Keep every element at least 4% of the frame width away from each edge.`,
  '5:4': `FRAMING — 5:4
A 5:4 composition filling the frame edge to edge, with no outer border or margin.
Stack from top to bottom: the brand badge and the edition ribbon across the top; the headline block; the subject strip; the products across the middle as the dominant area; the price block beside the coupon pill; the trust strip; the website bar along the bottom.
Keep every element at least 5% of the frame width away from each edge.`,
};

// ── Helpers ─────────────────────────────────────────────────────────────

const q = (s) => `"${String(s).trim()}"`;

/** Percentage off, rounded the way a sale poster would round it. */
export function discountPercent(mrp, price) {
  const m = Number(String(mrp).replace(/[^\d]/g, ''));
  const p = Number(String(price).replace(/[^\d]/g, ''));
  if (!m || !p || p >= m) return '';
  return String(Math.round(((m - p) / m) * 100));
}

// ── The builder ─────────────────────────────────────────────────────────

/**
 * Assembles the full prompt.
 *
 * @param {object} brief           the form on the page
 * @param {object} opts
 * @param {number} opts.productCount  how many product photos are attached
 * @param {boolean} opts.hasReference whether a style-reference ad is attached
 */
export function buildAdPrompt(brief = {}, { productCount = 1, hasReference = true } = {}) {
  const {
    headline = '',
    publisher = '',
    subjects = '',
    editionBadge = '',
    mrp = '',
    price = '',
    discount = '',
    coupon = '',
    couponLabel = 'USE CODE',
    bonusLine = '',
    ctaLabel = '',
    website = '',
    trust = DEFAULT_TRUST,
    brandName = '',
    theme = 'wood-study',
    ratio = '4:5',
    accent = '',
    notes = '',
  } = brief;

  const parts = [];

  // 1. What the uploaded images are. Numbered to match the upload order the
  //    page sends: reference first, then the products.
  const firstProduct = hasReference ? 2 : 1;
  const lastProduct = firstProduct + productCount - 1;
  const productRange = productCount === 1
    ? `Image ${firstProduct} is`
    : `Images ${firstProduct} to ${lastProduct} are`;

  parts.push(`Create a finished, ready-to-publish retail advertisement image for an Indian online bookstore. Everything below is a specification, not a suggestion.

IMAGE ROLES — READ THIS BEFORE ANYTHING ELSE`);

  if (hasReference) {
    parts.push(`Image 1 is a STYLE REFERENCE. It is a finished advertisement for a completely different product. Use it for one purpose only: to judge the visual language this new ad must share with it — how the blocks are stacked, how heavy and rounded the lettering is, the shapes of the ribbons, pills and starbursts, the thickness of outlines, the depth of the drop shadows, the saturation of the colour, and how densely the poster is packed.
Everything else in it is to be ignored. Do not reproduce its products, its book covers, its headline, its publisher, its prices, its discount figure, its coupon code, its bonus flag, its background or its photographs. Not one word or number is to be carried across from it. The only source of text for this new ad is the AD COPY section below.`);
  } else {
    parts.push(`No style reference was supplied. Build the ad in the standard Indian ecommerce sale-poster idiom described under VISUAL FINISH below.`);
  }

  parts.push(`${productRange} THE PRODUCT${productCount === 1 ? '' : 'S'} this ad sells. ${
    productCount === 1
      ? 'Show exactly one physical book, taken from that photograph.'
      : `Show exactly ${productCount} physical books, one for each of those photographs, arranged together as a single coordinated bundle with every front cover clearly visible — side by side with slight overlaps, or fanned in a shallow arc, or stacked in a staggered group.`
  }`);

  parts.push(ACCURACY);
  parts.push(PRODUCTS);

  // 2. The slot contract. Only the slots that were filled in.
  const copy = [`AD COPY — THE COMPLETE AND ONLY LIST OF TEXT IN THIS AD
Print each of these, in the place described, exactly as quoted. If a slot is not listed here, it does not appear in the ad.`];

  if (brandName) {
    copy.push(`- BRAND BADGE, top-left corner: the shop's own wordmark ${q(brandName)}, set in a clean bold sans-serif on a white rounded-rectangle badge with a soft shadow, as a small logo lockup. Keep it modest — roughly one fifth of the frame width — and do not let it compete with the headline.`);
  }
  if (editionBadge) {
    copy.push(`- EDITION RIBBON, top-right corner: ${q(editionBadge)} on a bright red ribbon or angled banner shape with white lettering, set on two or three short lines so it stays large and legible.`);
  }
  if (publisher) {
    copy.push(`- PUBLISHER LINE, directly above the headline: ${q(publisher)}, rendered as the publisher's name in a strong sans-serif on its own short coloured bar or plain, matching the way the name is printed on the uploaded covers. Do not invent a publisher emblem that is not on the covers.`);
  }
  if (headline) {
    copy.push(`- HEADLINE, the largest text in the upper third: ${q(headline)}. Set it in a heavy rounded sans-serif across one to three lines, with the most important words largest. This must be the first text anyone reads.`);
  }
  if (subjects) {
    copy.push(`- SUBJECT STRIP, immediately under the headline: ${q(subjects)}, laid out as one horizontal strip of small chips or as a single line divided by thin vertical separators, in white lettering on a solid dark or coloured bar. Keep the words and their order exactly as quoted.`);
  }
  if (mrp) {
    copy.push(`- MRP, in the price block: ${q(`MRP: ₹${inr(mrp)}`)}, set small, in a muted grey or white, with a clear diagonal strike-through line across the number.`);
  }
  if (price) {
    copy.push(`- SALE PRICE, in the price block and the second-largest text in the whole ad: ${q(`₹${inr(price)}`)}, in a very heavy rounded sans-serif, in white or near-black on a bright amber or red rounded panel, with a strong outline or shadow. It sits immediately beside or below the struck-through MRP.`);
  }
  if (discount) {
    copy.push(`- DISCOUNT FLASH, attached to the price block: ${q(`${discount}% OFF`)} on a bright starburst or a tilted rounded badge, in a colour that contrasts with the price panel.`);
  }
  if (coupon) {
    copy.push(`- COUPON PILL, directly below the price block: the small label ${q(couponLabel)} above or beside the code ${q(coupon)}, with the code far larger and heavier than the label. Set the pair on a bright yellow ticket or dashed-edge coupon shape with a soft shadow. The code is a password: every character exactly as quoted.`);
  }
  if (bonusLine) {
    copy.push(`- BONUS FLAG, beside the coupon pill: ${q(bonusLine)} on a small contrasting badge with a gift or document icon, deliberately smaller than the coupon pill.`);
  }
  const trustList = (Array.isArray(trust) ? trust : []).filter(Boolean);
  if (trustList.length) {
    copy.push(`- TRUST STRIP, a full-width white or very pale bar across the lower part of the ad, divided into ${trustList.length} equal cells by thin vertical rules. Each cell holds one simple flat icon above or beside its caption, in this order: ${trustList.map(q).join(', ')}. Captions in small, bold, dark lettering. The icons are simple line or flat shapes — a delivery truck, a banknote or hand with a coin, a check mark in a circle — and carry no lettering of their own.`);
  }
  if (website) {
    copy.push(`- WEBSITE BAR, flush along the bottom edge: ${q(website)} in white on a solid dark rounded bar running most of the frame width, with a small globe icon to the left of the text.${ctaLabel ? '' : ' This is the final element in the ad.'}`);
  }
  if (ctaLabel) {
    copy.push(`- CALL TO ACTION: ${q(ctaLabel)} on a bright, high-contrast rounded button shape with a small arrow, placed beside the website bar or immediately above it.`);
  }
  parts.push(copy.join('\n'));

  // 3. Backdrop, finish, framing.
  const themeText = (THEMES[theme] || THEMES['wood-study']).text;
  parts.push(`BACKDROP
${themeText}
The backdrop is scenery. It must stay quiet: well out of focus or clearly behind everything else, never competing with the products or obscuring any lettering. It carries no text of its own.${
  accent ? `\nColour direction for this ad: ${accent.trim()}. Pull the poster's accent colours towards that and keep them consistent across the badges, the price panel and the ribbon.` : ''
}`);

  parts.push(FINISH);
  parts.push(FRAMING[ratio] || FRAMING['4:5']);

  if (notes && notes.trim()) {
    parts.push(`ADDITIONAL DIRECTION FOR THIS AD
${notes.trim()}`);
  }

  // 4. The closing check. The existing generators in this app all end with one
  //    and it measurably reduces the number of retries.
  const check = [`FINAL CHECK BEFORE YOU OUTPUT
1. Every quoted string in AD COPY appears, spelled and punctuated exactly as quoted.
2. No text appears anywhere in the ad that is not in AD COPY.`];
  if (price) check.push(`3. The sale price reads exactly ${q(`₹${inr(price)}`)} — compare it digit by digit.`);
  if (coupon) check.push(`${price ? 4 : 3}. The coupon code reads exactly ${q(coupon)} — compare it character by character.`);
  // The opening element already carries items 1 and 2, so the next free
  // number is two past the array length, not one.
  const n = check.length + 2;
  check.push(`${n}. Exactly ${productCount} book${productCount === 1 ? '' : 's'} ${productCount === 1 ? 'is' : 'are'} shown, every uploaded cover used once, each faithful to its photograph.`);
  check.push(`${n + 1}. Nothing is cropped by the frame and no lettering touches an edge.`);
  if (hasReference) check.push(`${n + 2}. Nothing from the style reference's own content — its products, prices, code or wording — has leaked into this ad.`);
  check.push(`\nPriority order: correct text, faithful product covers, clean readable layout, then the backdrop. Output at the highest available resolution.`);
  parts.push(check.join('\n'));

  return parts.join('\n\n');
}


// ── Scene-only prompt (the locked-text mode) ────────────────────────────
//
// Here Gemini is asked for a backdrop with the books standing in it and
// nothing else — no lettering, no badges, no prices. The poster's text is then
// drawn on canvas from the same brief, so it is exactly right by construction.
//
// Two things make or break this prompt. The first is that "no text" has one
// genuine exception: the covers themselves are covered in text, and it must
// survive. Saying "no text anywhere" without that carve-out gets back books
// with blank covers. The second is the reserved bands — the compositor owns
// the top and bottom of the frame, so the books have to sit between them, and
// those figures come from the layout module rather than being written twice.

const NO_TEXT = `NO LETTERING, NO GRAPHICS — THIS IS A BACKDROP, NOT A POSTER
This image is the background layer of an advertisement. The advertisement's own text is added afterwards and must not be drawn here.
Draw no headline, no price, no discount figure, no percentage, no coupon code, no website, no phone number, no brand name, no shop name, no publisher emblem, no badge, no ribbon, no banner, no sticker, no starburst, no label, no arrow, no call-to-action button, no watermark and no caption. No panels or coloured bars waiting to be filled in, and no blurred or placeholder lettering standing in for real words.
The one exception: the text already printed on the book covers themselves. That is part of the product and must be reproduced faithfully, exactly as the uploaded photographs show it. Nothing else in the frame carries writing of any kind.`;

/**
 * The backdrop-and-books prompt for the locked-text mode.
 *
 * @param {object} brief
 * @param {object} opts
 * @param {number} opts.productCount
 * @param {boolean} opts.hasReference
 */
export function buildScenePrompt(brief = {}, { productCount = 1, hasReference = true } = {}) {
  const { theme = 'wood-study', ratio = '4:5', accent = '', notes = '' } = brief;

  const topPct = Math.round(SCENE_SAFE.top * 100);
  const bottomPct = Math.round(SCENE_SAFE.bottom * 100);
  const bandPct = 100 - topPct - bottomPct;

  const parts = [];
  const firstProduct = hasReference ? 2 : 1;
  const lastProduct = firstProduct + productCount - 1;
  const productRange = productCount === 1
    ? `Image ${firstProduct} is`
    : `Images ${firstProduct} to ${lastProduct} are`;

  parts.push(`Create the background layer of a retail advertisement: a lit scene with real printed books standing in it, and no advertising text of any kind.

IMAGE ROLES — READ THIS BEFORE ANYTHING ELSE`);

  if (hasReference) {
    parts.push(`Image 1 is a STYLE REFERENCE. Use it only to judge the lighting, the colour temperature, the saturation and the way the books are staged and lit. Ignore its layout, its text, its badges, its prices and its own products entirely — none of that belongs in this image.`);
  } else {
    parts.push(`No style reference was supplied. Light the scene as a professional product photograph for an online bookstore.`);
  }

  parts.push(`${productRange} THE PRODUCT${productCount === 1 ? '' : 'S'}. ${
    productCount === 1
      ? 'Show exactly one physical book, taken from that photograph.'
      : `Show exactly ${productCount} physical books, one for each of those photographs, arranged together as a single coordinated bundle with every front cover clearly visible and unobstructed.`
  }`);

  parts.push(NO_TEXT);
  parts.push(PRODUCTS);

  parts.push(`WHERE THE BOOKS MUST SIT
The finished advertisement covers the top and bottom of this frame with opaque panels, so anything drawn there will be hidden.
- Keep the top ${topPct}% of the frame height as clean, simple, uncluttered backdrop. No books, no props, no focal point, nothing that would be a loss to cover.
- Keep the bottom ${bottomPct}% of the frame height the same way.
- Place the books inside the middle band — roughly the central ${bandPct}% of the frame height — centred horizontally, as large as they will go while staying fully inside that band. Every cover must be completely visible within it.
The backdrop itself still runs edge to edge: fill the whole frame, with no white margin, no border and no empty corners. It is only the subject and the detail that stay in the middle.`);

  const themeText = (THEMES[theme] || THEMES['wood-study']).text;
  parts.push(`BACKDROP
${themeText}
Keep it simple and low-contrast towards the top and bottom edges so text laid over it stays readable. No text, as above.${
  accent ? `\nColour direction for this ad: ${accent.trim()}.` : ''
}`);

  parts.push(`PHOTOGRAPHIC QUALITY
A real photograph: accurate perspective, true verticals, neutral white balance, clean even exposure, no blown highlights on the covers, no colour cast. Realistic printed-paper texture, believable page edges, soft natural contact shadows under each book.
No people, no hands, no faces, no pets, no clutter, no collage, no split panels, no borders and no drop shadow around the image itself.`);

  parts.push(`FRAMING
A ${ratio} composition, filled edge to edge. Nothing important within 6% of any edge.`);

  if (notes && notes.trim()) {
    parts.push(`ADDITIONAL DIRECTION FOR THIS AD\n${notes.trim()}`);
  }

  parts.push(`FINAL CHECK BEFORE YOU OUTPUT
1. There is no lettering anywhere in the image except the text printed on the book covers.
2. There is no badge, ribbon, price, percentage, coupon, logo or button anywhere.
3. Exactly ${productCount} book${productCount === 1 ? '' : 's'} ${productCount === 1 ? 'is' : 'are'} shown, every uploaded cover used once and faithful to its photograph.
4. The books sit inside the middle band; the top ${topPct}% and bottom ${bottomPct}% are plain backdrop.
5. The backdrop fills the frame with no border or margin.

Priority order: faithful book covers, no stray lettering, correct placement, then the backdrop. Output at the highest available resolution.`);

  return parts.join('\n\n');
}
