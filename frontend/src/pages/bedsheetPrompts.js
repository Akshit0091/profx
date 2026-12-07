// Prompt templates for the bedsheet image generator.
//
// The problem these solve: a supplier sends the same four photographs to every
// seller who buys that design, so the identical set appears on dozens of Meesho
// listings. These prompts re-stage the seller's own set into a different room,
// at different angles, with different styling — while holding the one thing
// that must not move, the printed fabric itself.
//
// Four separate generations, not one. Nano Banana returns a single image per
// call, and a catalogue needs four. The scene is therefore pinned in words and
// repeated verbatim in all four prompts, because the four calls know nothing
// about each other: without that, the model invents a different bedroom each
// time and the set does not read as one photoshoot.
//
// Two things vary per SKU: the room, and what is actually being sold. A fitted
// sheet, a flat sheet and a set containing both are three different products,
// and the words that make a fitted sheet look fitted — elastic, gathered hem,
// a skirt tucked under the mattress — are exactly the words that make a flat
// sheet come back wrong. So the style carries its own form, its own badge and
// its own corner shot, and the four shots hold the placeholders.

/**
 * Room settings. Each SKU gets one, and whichever is chosen is written into all
 * four prompts identically so the set hangs together.
 *
 * They exist because changing the room is what makes the set unlike every other
 * seller's. A supplier's photographs are nearly always a plain oak bed against a
 * white wall, so that arrangement is deliberately not among them.
 */
export const SCENES = {
  'white-modern': {
    label: 'White modern',
    text: `A bright contemporary bedroom. A low white upholstered platform bed with a flat padded headboard. Walls in soft warm white with a wide matte finish. Pale oak flooring with a cream low-pile rug partly visible at the foot of the bed. A slim white bedside table on the right with a small ceramic vase holding two dried stems. Daylight from a large window out of frame on the left, diffused and even.`,
  },
  'warm-walnut': {
    label: 'Warm walnut',
    text: `A warm, lived-in bedroom. A solid walnut bed frame with a tall slatted headboard in a deep brown finish. Walls in a soft clay beige. Honey-toned wooden flooring. A walnut bedside table on the right carrying a brass table lamp with a cream linen shade, switched on. Late-afternoon daylight from the right, warm and soft, with gentle shadows.`,
  },
  'grey-contemporary': {
    label: 'Grey contemporary',
    text: `A calm contemporary bedroom. A charcoal-grey fabric-upholstered bed with a channel-tufted headboard. Walls in a cool light grey with a single thin horizontal panel moulding. Dark grey wide-plank flooring. A matte black bedside table on the right with a small round concrete lamp. Even, cool daylight from the left, soft and shadow-light.`,
  },
  'rattan-boho': {
    label: 'Rattan boho',
    text: `A relaxed, airy bedroom. A natural rattan and light cane bed with a woven arched headboard. Walls in a warm off-white with a lightly textured plaster finish. Pale terracotta tiled flooring with a jute rug partly visible. A small cane bedside table on the right holding a terracotta pot with a trailing green plant. Bright, soft, diffused daylight.`,
  },
  'sage-panelled': {
    label: 'Sage panelled',
    text: `A composed, slightly formal bedroom. A cream upholstered bed with a tall rounded headboard. The wall behind the bed is panelled from floor to ceiling in a soft sage green with slim vertical battens; the side walls are a pale greige. Mid-brown herringbone wood flooring. A small cream-painted bedside table on the right carrying a ribbed glass lamp with a white shade, switched off. Soft daylight from the left, even and slightly cool.`,
  },
  'terracotta-arch': {
    label: 'Terracotta arch',
    text: `A warm, modern Indian bedroom. A low teak platform bed with a flat wooden headboard sitting close to the floor. Walls in a terracotta limewash with a tall arched recess directly behind the bed, the recess finished in a lighter sand tone. Polished grey kota-stone flooring. A round cane bedside table on the right holding a small brass pot with a single dried palm leaf. Warm late-morning daylight from the right, soft, with long gentle shadows.`,
  },
  'navy-classic': {
    label: 'Navy classic',
    text: `A quiet, classic bedroom. A dark walnut bed with slim square corner posts that stop just above the frame and a plain padded headboard in oatmeal linen. Walls in a deep navy matte with simple white skirting. Dark stained floorboards with a flat grey wool rug. A navy-painted bedside table on the right carrying a brass lamp with a white shade, switched on. Low warm lamplight mixed with soft daylight from the left.`,
  },
  'blush-minimal': {
    label: 'Blush minimal',
    text: `A soft, minimal bedroom. A simple light birch bed frame with a low flat headboard. Walls in a pale blush pink with a smooth matte finish and nothing hung on them. Wide pale ash flooring with a plain ivory rug partly visible at the foot of the bed. A slim white bedside table on the right with a single small glass vase holding one stem. Bright, flat, diffused daylight with almost no shadow.`,
  },
};

export const SCENE_KEYS = Object.keys(SCENES);

/**
 * What is actually being sold.
 *
 * A fitted sheet grips the mattress and a flat sheet drapes over it, and the
 * instructions that produce one produce the wrong product for the other. Each
 * style therefore carries the whole of its difference: how the bed is made up,
 * what the near edge shows, what the close-up shows, what the badge says, and
 * what the size callouts default to. The four shots only hold the slots.
 */
export const STYLES = {
  fitted: {
    label: 'Fitted — elastic all round',
    product: 'a fitted bedsheet',
    fitsLabel: 'Mattress line',
    form: `THE PRODUCT ITSELF
A fitted bedsheet: one sheet with elastic running all the way around its hem so it grips the mattress on every side, sold with matching pillow covers. Its sewn skirt is deep enough to wrap over the side of the mattress and tuck underneath it.
The sheet is one single piece of cloth. No seam, join, panel line or band of any kind crosses the sleeping surface, and the print runs continuously from edge to edge.
There is no loose top sheet in this set. Do not add a flat sheet, a second sheet, a duvet, a quilt, a comforter or a bed runner, and do not show any bedding the references do not show. Exactly one sheet is on the bed.`,
    title: 'Fitted Bedsheet',
    badge: '360° Elastic',
    badgeDetail: `the sheet's elasticated corner gripping the mattress`,
    madeUp: `The bed is made up with the fitted bedsheet pulled taut over the mattress, the elastic gripping the near corners so it is plainly a fitted sheet and not a flat one.`,
    edge: `Show the fitted sheet wrapping over the near edge of the mattress and tucking underneath it, with the elasticated hem following the mattress corner. The drop down the side of the mattress must be clearly visible — this is what tells a buyer it is a fitted sheet and not a flat one.`,
    corner: `A close, slightly raised view of one corner of the mattress with the fitted sheet stretched over it. Fill most of the frame with the corner itself. The weave of the cloth and the printed motifs must be sharply visible at this distance.
Show the elasticated hem clearly: the sheet gathering as it curves under the mattress corner, with the fabric taut across the top face and no wrinkling or sagging. Show a short run of the mattress side so the depth it covers is apparent.`,
    cornerNote: `Add the words "360° Full Elastic" in bold dark sans-serif across the plain top face of the sheet, where the cloth is flattest and the words stay readable.`,
    // Indian fitted bedsheets are sold by bed size rather than by a measurement,
    // and the most common double is 6 by 6 feet with a 6-inch skirt.
    sizeDefaults: {
      length: '6 FT',
      width: '6 FT',
      fits: 'Fits upto 6 inches Height Mattress',
    },
  },

  flat: {
    label: 'Flat — plain, no elastic',
    product: 'a flat bedsheet',
    fitsLabel: 'Caption line',
    form: `THE PRODUCT ITSELF
A flat bedsheet: one plain rectangular sheet with no elastic anywhere, hemmed all the way round and simply spread over the mattress so it hangs loose down the sides, sold with matching pillow covers.
The sheet is one single piece of cloth. No seam, join, panel line or band of any kind crosses the sleeping surface, and the print runs continuously from edge to edge — a flat sheet draped over a bed can be made to look like two sheets laid end to end, and it must not.
It does not grip the mattress. No corner may be gathered, elasticated, pulled taut around the mattress or tucked underneath it the way a fitted sheet is, and there is no sewn skirt. Do not add elastic, and do not add a second sheet, a duvet, a quilt, a comforter or a bed runner. Exactly one sheet is on the bed.`,
    title: 'Flat Bedsheet',
    badge: 'Stitched Hem',
    // An elastic corner is a shape a buyer recognises at thumbnail size and a
    // hem is not, so the crop has to be close enough for the stitches to be
    // the subject. Left looser than this, the circle comes back as a plain
    // fold of cloth with nothing in it.
    badgeDetail: `the hemmed edge of the sheet doubled over on itself, the printed pattern filling the circle rather than plain cloth or shadow, shot close enough that the stitching is the subject — a straight line of stitches running parallel to the folded edge a short way in, with the individual stitches large enough to count`,
    madeUp: `The bed is made up with the flat bedsheet spread smoothly over the mattress and hanging loose and even down both sides, the hemmed edges ending partway down, with no elastic and no corner gathered or tucked under the mattress.`,
    edge: `Show the flat sheet hanging freely over the near edge of the mattress, its hemmed edge ending partway down the side, and the soft vertical folds the loose cloth falls into where it leaves the mattress edge. The hem must not gather, grip, stretch or disappear under the mattress — a flat sheet drapes, and that drape is what tells a buyer it is not a fitted one.`,
    corner: `A close, slightly raised view of one corner of the mattress with the flat sheet lying over it. Fill most of the frame with the corner itself. The weave of the cloth and the printed motifs must be sharply visible at this distance.
Show the stitched hem clearly: the folded edge and the line of stitching running along it, the cloth draping over the mattress corner and falling into one soft natural fold where the two sides meet. No elastic, no gathering, nothing pulled tight and nothing tucked underneath.`,
    cornerNote: `Add the words "Neatly Stitched Hem" in bold dark sans-serif across the plain top face of the sheet, where the cloth is flattest and the words stay readable.`,
    // Flat doubles are sold by the cloth, not by the bed: 90 by 100 inches is
    // the usual Indian double, and the pillow covers are the thing buyers ask
    // about, so they go on the caption line.
    sizeDefaults: {
      length: '100 IN',
      width: '90 IN',
      fits: 'Double Bedsheet with 2 Pillow Covers',
    },
  },

  both: {
    label: 'Both in one set — fitted + flat',
    product: 'a bedsheet set containing both a fitted sheet and a flat sheet',
    fitsLabel: 'Caption line',
    form: `THE PRODUCT ITSELF
One set holding two sheets in the same printed design: a fitted bedsheet with elastic all the way round its hem, and a flat bedsheet with no elastic at all, together with matching pillow covers.
Both sheets appear in every image of this set and both must be identifiable — the fitted one stretched over the mattress and gripping it at the corners, the flat one folded and resting on top of it. The buyer is paying for two sheets and must be able to see two. Both carry the same print at the same scale.
They must read as one set: one made bed with its spare sheet folded on it. Do not spread the two sheets over the bed side by side or end to end, do not divide the sleeping surface into two halves, and do not run a seam, join or straight edge across the middle of the bed — a bed that looks like two different bedsheets laid on it is the one thing this must not be.
Do not add a duvet, a quilt, a comforter or a bed runner, and do not let the flat sheet read as bedding the set does not include.`,
    title: 'Fitted + Flat Set',
    badge: '2 Sheets in 1 Set',
    badgeDetail: `the elasticated corner of the fitted sheet gripping the mattress with the folded edge of the flat sheet resting just above it, so both sheets are visible in the one crop`,
    madeUp: `The bed is made up with the fitted bedsheet pulled taut over the mattress and its elastic gripping the near corners, with the flat bedsheet in the same print folded into a neat rectangle and laid across the foot of the bed, the way a catalogue shows the spare sheet that comes with a set. The folded sheet covers only the last fifth of the bed and is plainly a folded piece of cloth sitting on top, raised by its own thickness, with its folded edges and stitched hem visible — so the fitted sheet is still seen whole and the two never read as two beds' worth of bedding.`,
    edge: `Show the fitted sheet wrapping over the near edge of the mattress and tucking underneath it, its elasticated hem following the corner, so the drop down the side is clearly visible. The folded flat sheet sits at the foot of the bed, further from the camera, its folded edges and stitched hem catching the light. The difference between the two must be readable at a glance — one on the mattress, one folded on top of it — and no straight seam or join may run across the sleeping surface between them.`,
    corner: `A close, slightly raised view of one corner of the mattress carrying both sheets. The fitted sheet is stretched over the corner with its elasticated hem gathering as it curves underneath and the cloth taut across the top face. A folded edge of the flat sheet rests in the upper part of the frame, its stitched hem running straight and its layers plainly a second piece of the same cloth laid on top. Fill most of the frame with the corner, and keep both sheets sharp enough that the weave and the printed motifs read on each.`,
    cornerNote: `Add the words "1 Fitted + 1 Flat" in bold dark sans-serif across the plain top face of the fitted sheet, where the cloth is flattest and the words stay readable.`,
    sizeDefaults: {
      length: '6 FT',
      width: '6 FT',
      fits: '1 Fitted + 1 Flat Bedsheet with 2 Pillow Covers',
    },
  },
};

export const STYLE_KEYS = Object.keys(STYLES);

/** The size callouts a style starts with. */
export function sizeDefaultsFor(style) {
  return { ...(STYLES[style] || STYLES.fitted).sizeDefaults };
}

// Kept for anything still importing it: the fitted defaults, as before.
export const SIZE_DEFAULTS = sizeDefaultsFor('fitted');

// ── The parts every shot repeats ────────────────────────────────────────

// The single hardest instruction to get right. The model will happily redraw a
// floral print "in the style of" the reference, which produces a bedsheet the
// seller does not actually stock. Spelling out scale, repeat and colour as
// separate obligations is what stops it.
const PRINT = `1. THE PRINTED FABRIC IS FIXED — HIGHEST PRIORITY
The uploaded photographs show one real bedsheet that is already in stock. Read the printed design off them and reproduce it exactly.
- Keep every motif exactly as printed: the same shapes, the same drawing style, the same level of detail and shading.
- Keep the exact colours, including the background colour of the cloth. Do not shift the hue, saturation, warmth or brightness of the print.
- Keep the scale of the motifs relative to the bed. A motif that spans roughly a quarter of the bed's width in the reference must span roughly a quarter of its width here.
- Keep the layout and spacing of the repeat, including how motifs sit relative to one another and how they run off the edges of the sheet.
- Keep the same print on the pillow covers as the references show, at the same scale, so the set still matches.
Do not redesign, restyle, simplify, embellish, recolour, rotate or substitute the pattern. Do not invent new motifs. Do not turn a printed pattern into an embroidered, woven, quilted or three-dimensional one. This is a photograph of a specific product that must arrive looking like the picture.`;

const FRESH = `2. A DIFFERENT PHOTOGRAPH, NOT A COPY
The uploaded photographs are the supplier's own, sent unchanged to every seller carrying this design. This image must not look like one of them.
Build the scene described below instead of the room in the references. Change the furniture, the walls, the flooring, the bedside styling, the light and the camera position. The bedsheet is the only thing carried across.
Do not reproduce anything from the references other than the printed cloth: not the bed frame, not the wall colour, not the framed pictures on the wall, not the lamp, not the nightstand, not the floor, not the camera angle, and none of their lettering, badges or graphics.`;

// The references are very often of the other kind — a supplier photographs the
// same print as a flat sheet and sells it both ways — so the product form is
// stated as an obligation rather than left for the model to read off them.
const FORM_RULE = `The references may show this print made up as a different kind of sheet. Ignore how they are made up: build the product described here.`;

const QUALITY = `PHOTOGRAPHIC QUALITY
A real photograph taken with a full-frame camera and a short telephoto lens, as an interiors catalogue would be shot. Natural depth of field with the bedsheet sharp across its whole surface. Realistic woven-cotton texture with a visible but fine weave. Believable soft folds, natural drape and gentle creasing where cloth meets the mattress edge — a sheet that has been put on the bed by hand, not a flat texture pasted onto a box.
Accurate perspective, true verticals, neutral white balance, clean even exposure, no blown highlights on the cloth, no colour cast.
No people, no hands, no pets, no clutter, no books, no phones, no food, no visible brand names on any object in the room, no watermark, no border, no frame, no drop shadow around the image, no collage, no split panels, no arrows, no price, and no lettering except where this prompt asks for it.`;

// Meesho runs the catalogue on square images and the listing is read on a
// phone, so the subject has to survive both a square crop and a thumbnail.
const FRAMING = `FRAMING FOR THE MARKETPLACE
Square 1:1 composition, filling the frame edge to edge with the room. Do not place the photograph on a white card, and do not leave a white border or margin around it.
Keep a clear margin inside the frame: nothing important — no part of the bed, no lettering — within 6% of any edge, so nothing is lost when the image is cropped or rounded off.
The bed and its bedsheet are the subject and must occupy the greater part of the frame. Everything else in the room is supporting detail and must stay quiet: no prop may compete with the cloth for attention.
The print must stay legible at thumbnail size. Favour a camera distance at which the motifs read clearly over one that shows more of the room.`;

// ── The four shots ──────────────────────────────────────────────────────
//
// A listing needs the hero to sell, two plain views to inform, and a close-up
// to answer the question that drives most bedsheet returns — whether it will
// actually fit the buyer's mattress.

const SHOTS = {
  hero: {
    label: '1 · Hero',
    hint: 'The main catalogue image. Carries the name and the badge.',
    body: `3. THIS SHOT — THE MAIN CATALOGUE IMAGE
Camera straight on to the foot of the bed, raised to about chest height, looking slightly down so the whole top surface of the bedsheet is visible and the pattern reads clearly across it.
[MADE_UP] Two matching pillows in the printed covers rest against the headboard, one behind the other at a slight angle.
Place the bed centrally. Leave the headboard and the wall above it visible at the top of the frame.

4. LETTERING ON THIS SHOT
Add the words "[TITLE]" in the upper-left area of the image, in a clean bold sans-serif, in a dark charcoal that is clearly readable against the wall behind it. Set it on two lines if that reads better. Keep it clear of the bed and well inside the frame.
Add one circular inset in the lower-right area, about a fifth of the image wide, with a thin white ring around it. Inside the circle, show a close crop of [BADGE_DETAIL], in the same printed fabric. Across the circle place the words "[BADGE]" in a bold sans-serif, light-coloured, clearly readable.
No other words, numbers, logos or marks anywhere in the image.`,
  },

  front: {
    label: '2 · Straight on',
    hint: 'The plain full view. No lettering at all.',
    body: `3. THIS SHOT — THE FULL BED, PLAIN
Camera straight on to the foot of the bed and square to the headboard, raised to roughly chest height, looking down enough that the whole sleeping surface is visible and the pattern can be read across the full width of the bed.
[MADE_UP] Two matching pillows in the printed covers stand upright side by side against the headboard. Both bedside tables visible, one at each side, framing the bed symmetrically.
This is the honest, plain view of the product: centred, level, evenly lit, nothing obscuring the cloth.

4. LETTERING ON THIS SHOT
None. No words, numbers, badges, logos, insets or graphics of any kind anywhere in the image.`,
  },

  angle: {
    label: '3 · Angled',
    hint: 'Three-quarter view showing the drop down the side.',
    body: `3. THIS SHOT — THE ANGLED VIEW
Camera to the left of the bed and low, at roughly mattress height, looking along the bed towards the headboard at about a 35-degree angle. This is the view that shows the sheet has depth: the near side of the mattress fills the lower part of the frame and the headboard sits further back.
[EDGE]
Two pillows in the printed covers resting against the headboard, the nearer one slightly turned towards the camera and the far one just behind it, both fully in frame. The set is sold with two pillow covers and all four images must show two. The bedside table on the far side is visible but soft and secondary.

4. LETTERING ON THIS SHOT
None. No words, numbers, badges, logos, insets or graphics of any kind anywhere in the image.`,
  },

  detail: {
    label: '4 · Corner & size',
    hint: 'Close-up of the edge, with the measurements.',
    body: `3. THIS SHOT — THE CORNER, CLOSE UP
[CORNER]
Set the corner against a plain, very light neutral background — a soft off-white — so the measurement marks below are easy to read. The room itself is not shown in this frame.

4. LETTERING AND MEASUREMENTS ON THIS SHOT
Add a thin dark measurement line down the left side of the sheet with a small tick at each end, labelled "[LENGTH]" in a clean sans-serif, set just outside the line.
Add a matching measurement line across the bottom of the sheet with a small tick at each end, labelled "[WIDTH]", set just below the line.
Along the bottom of the image, in a bold dark sans-serif on the plain background, add the words "[FITS]".
[CORNER_NOTE]
Keep every mark and every word crisp, level, correctly spelled and well inside the frame. No other words, numbers, logos or graphics.`,
  },
};

export const SHOT_KEYS = Object.keys(SHOTS);
export const SHOT_META = SHOT_KEYS.map((key) => ({
  key, label: SHOTS[key].label, hint: SHOTS[key].hint,
}));

/**
 * The branding block. Optional, and worded the way the books prompts are:
 * describing the area and what should be there, rather than naming a mark and
 * asking for it to be taken out, which Gemini refuses on safety grounds.
 */
function brandingBlock(brand) {
  const name = String(brand || '').trim();
  if (!name) {
    return `

5. NO BRANDING
Leave the walls and surfaces clear of any framed pictures, posters, signage, monograms or lettering. Nothing in the room may carry a name, logo or mark of any kind.`;
  }
  return `

5. BRANDING
Leave the walls and surfaces clear of any framed pictures, posters, signage or monograms carried over from the references.
Place the words "${esc(name)}" once, small and discreet, in the lower-left corner of the image, in a simple sans-serif, in a mid-grey that is legible but does not draw the eye. No emblem, no icon, no box around it, no second placement. It is a maker's mark on a photograph, not a banner.`;
}

// Quotation marks inside the prompt are what tell the model where a piece of
// lettering starts and stops, so a brand name carrying its own must not run on.
function esc(text) {
  return String(text).replace(/["“”]/g, '');
}

/**
 * Builds the prompt for one shot.
 *
 * @param {string} shot              one of SHOT_KEYS
 * @param {object} opts
 * @param {string} opts.style        a key of STYLES: fitted, flat or both
 * @param {string} opts.scene        a key of SCENES
 * @param {string} opts.brand        maker's mark, or '' for none
 * @param {string} opts.length       e.g. '6 FT'   (fourth shot only)
 * @param {string} opts.width        e.g. '6 FT'   (fourth shot only)
 * @param {string} opts.fits         the caption line (fourth shot only)
 * @param {string} opts.notes        anything extra from the seller
 */
export function buildBedsheetPrompt(shot, opts = {}) {
  const chosen = SHOTS[shot] || SHOTS.hero;
  const scene = SCENES[opts.scene] || SCENES['white-modern'];
  const style = STYLES[opts.style] || STYLES.fitted;
  const n = SHOT_KEYS.indexOf(shot) + 1 || 1;

  const size = { ...style.sizeDefaults, ...opts };
  const body = chosen.body
    .split('[MADE_UP]').join(style.madeUp)
    .split('[EDGE]').join(style.edge)
    .split('[CORNER_NOTE]').join(style.cornerNote)
    .split('[CORNER]').join(style.corner)
    .split('[TITLE]').join(style.title)
    .split('[BADGE_DETAIL]').join(style.badgeDetail)
    .split('[BADGE]').join(style.badge)
    .split('[LENGTH]').join(esc(size.length))
    .split('[WIDTH]').join(esc(size.width))
    .split('[FITS]').join(esc(size.fits));

  const extra = String(opts.notes || '').trim();

  return `Create one photorealistic ecommerce product photograph of ${style.product}, for an Indian marketplace listing. This is image ${n} of a set of 4 photographed in the same room, in the same light, on the same bed.

${PRINT}

${FRESH}

THE ROOM — IDENTICAL IN ALL FOUR IMAGES OF THIS SET
${scene.text}
Photograph this same room, with this same furniture and this same light, in every image of the set. Only the camera position changes between them.

${style.form}
${FORM_RULE}

${body}
${brandingBlock(opts.brand)}

${FRAMING}

${QUALITY}${extra ? `\n\nFURTHER INSTRUCTIONS FROM THE SELLER\n${extra}` : ''}

FINAL CHECK BEFORE YOU OUTPUT
- The printed design, its colours and the scale of its motifs match the uploaded references exactly.
- The product shown is ${style.product}, made up exactly as described above, whatever the references show.
- The room, the bed, the light and the camera position are not copied from the references.
- Nothing from the references' own lettering, badges or wall pictures has been carried over.
- The lettering this shot asks for is present, correctly spelled, and nothing else has been added.
- The image is square, fills the frame, and nothing important sits within 6% of an edge.
- It reads as a photograph of a real bedsheet, not as an illustration or a render.

Output a square 1:1 image at the highest available resolution.`;
}
