// Prompt templates for the cushion cover image generator.
//
// Same problem the bedsheets have: the supplier photographs a set of covers
// once — nearly always piled onto a cane bench on a bright patterned rug, with
// lanterns and hibiscus flowers around it — and sends that one set to every
// seller carrying the design. The identical photographs then appear across
// dozens of Meesho listings. These prompts re-stage the seller's own covers in
// a different room, on different furniture, at different angles, while holding
// the one thing that must not move: the printed cloth.
//
// Four separate generations, not one. Nano Banana returns a single image per
// call, so the room is pinned in words and repeated verbatim in all four
// prompts — the calls know nothing about each other, and without that the model
// invents a different living room each time and the set stops reading as one
// photoshoot.
//
// What differs from the bedsheets, beyond the room: a cushion cover is sold in
// a set, the cover is sold empty, and the two things buyers return it over are
// the size and the closure. So the set count is written into the arrangement
// and the lettering, the covers are described as filled with plain inserts for
// the photograph, and the fourth shot is given over to the measurements and the
// zip.

/**
 * Room settings. Each SKU gets one, and whichever is chosen is written into all
 * four prompts identically so the set hangs together.
 *
 * The supplier's own staging — a cane bench on an ornate rug with lanterns and
 * loose flowers — is deliberately not among them. That arrangement is the thing
 * the seller is trying to get away from.
 */
export const SCENES = {
  'cream-modern': {
    label: 'Cream modern sofa',
    text: `A bright contemporary living room. A low three-seat sofa upholstered in cream bouclé with straight arms and a single long seat cushion. Walls in soft warm white with a wide matte finish. Pale oak flooring with a plain ivory low-pile rug. A slim light oak side table on the right carrying a small ceramic vase with two dried stems. Daylight from a large window out of frame on the left, diffused and even.`,
  },
  'charcoal-contemporary': {
    label: 'Charcoal sofa',
    text: `A calm contemporary living room. A deep charcoal-grey fabric sofa with low square arms and plain upholstery, no tufting. Walls in a cool light grey with a single thin horizontal panel moulding. Dark grey wide-plank flooring. A matte black side table on the right with a small round concrete lamp, switched off. Even, cool daylight from the left, soft and shadow-light.`,
  },
  'walnut-daybed': {
    label: 'Walnut daybed',
    text: `A warm, lived-in sitting room. A solid walnut daybed with a tall slatted back and a flat oatmeal linen mattress pad. Walls in a soft clay beige. Honey-toned wooden flooring. A walnut side table on the right carrying a brass table lamp with a cream linen shade, switched on. Late-afternoon daylight from the right, warm and soft, with gentle shadows.`,
  },
  'linen-armchair': {
    label: 'Linen armchair corner',
    text: `A quiet reading corner. A wide armchair upholstered in natural oatmeal linen with rolled arms, and a matching long bench beside it. Walls in a warm off-white with a lightly textured plaster finish. Pale limewashed floorboards with a flat natural wool rug. A small round side table in pale ash on the right holding a plain stoneware cup. Bright, soft, diffused daylight.`,
  },
  'bed-styling': {
    label: 'On a made bed',
    text: `A bright contemporary bedroom. A low white upholstered platform bed with a flat padded headboard, made up with plain white bedding and no pattern of any kind on the sheets. Walls in soft warm white. Pale oak flooring with a cream low-pile rug partly visible at the foot of the bed. A slim white bedside table on the right with a small ceramic vase holding two dried stems. Daylight from a large window out of frame on the left, diffused and even.`,
  },
};

export const SCENE_KEYS = Object.keys(SCENES);

/** Closure styles. The wording lands in the hero badge and the fourth shot. */
export const CLOSURES = {
  zipper: {
    label: 'Hidden zipper',
    badge: 'Hidden Zipper',
    detail: `a concealed zip running along one edge of the cover, half unzipped so the slider and a short run of teeth are clearly visible, with the printed cloth folding back just enough to show the inside of the cover`,
  },
  envelope: {
    label: 'Envelope back',
    badge: 'Envelope Closure',
    detail: `an envelope-style back opening, with one printed flap overlapping the other across the middle of the cover and the near flap lifted slightly so the overlap is clearly visible`,
  },
};

export const CLOSURE_KEYS = Object.keys(CLOSURES);

// ── The parts every shot repeats ────────────────────────────────────────

// The single hardest instruction to get right. The model will happily redraw a
// mandala or an elephant "in the style of" the reference, which produces a
// cushion the seller does not actually stock. Spelling out scale, repeat and
// colour as separate obligations is what stops it.
const PRINT = `1. THE PRINTED FABRIC IS FIXED — HIGHEST PRIORITY
The uploaded photographs show one real set of cushion covers that is already in stock. Read the printed design off them and reproduce it exactly.
- Keep every motif exactly as printed: the same shapes, the same drawing style, the same linework, the same level of detail and shading.
- Keep the exact colours, including the background colour of the cloth and the colour of the border or piping if the references show one. Do not shift the hue, saturation, warmth or brightness of the print.
- Keep the scale of the motifs relative to the cover. A motif that fills most of the face of the cover in the references must fill most of its face here; do not shrink the design into a small panel or tile it into a smaller repeat.
- Keep the design's placement on the cover: if the references show one large centred motif per cover, show one large centred motif. If they show a border running around the edge, keep that border at the same width.
- Keep the covers matching each other the way the references do. If every cover in the set carries the same design, every cover here carries the same design; if the references show two or more variants, keep those same variants in the same proportion.
Do not redesign, restyle, simplify, embellish, recolour, rotate, crop or substitute the pattern. Do not invent new motifs. Do not turn a printed pattern into an embroidered, woven, patchwork, quilted or three-dimensional one. Do not add tassels, pom-poms, fringing, buttons or cording that the references do not show. This is a photograph of a specific product that must arrive looking like the picture.`;

const FRESH = `2. A DIFFERENT PHOTOGRAPH, NOT A COPY
The uploaded photographs are the supplier's own, sent unchanged to every seller carrying this design. This image must not look like one of them.
Build the scene described below instead of the room in the references. Change the furniture, the walls, the flooring, the styling, the light and the camera position. The printed covers are the only thing carried across.
Do not reproduce anything from the references other than the printed cloth: not the cane or rattan bench, not the patterned rug, not the lanterns or candles, not the loose flowers or leaves scattered on the floor, not the potted plants, not the framed pictures on the wall, not the brass pieces, not the table runner, not the camera angle, and none of their lettering, badges, watermarks or graphics.`;

// A cover is sold empty but has to be photographed full, and saying so plainly
// is what stops the model returning a limp flat rectangle of cloth.
const FORM = `THE COVERS THEMSELVES
Each cover is a square cushion cover sold without filling. For this photograph every cover is slipped over a plain cushion insert so it holds a full, evenly rounded square shape with soft corners — plump but not strained, with the cloth smooth across the face and the seams straight.
The insert is never visible: no white filling showing at a seam, no gap at a corner, no bare edge. The closure stays shut unless this shot asks for it to be shown.
Natural, believable fabric behaviour: a fine visible weave, soft shallow folds where the cloth meets the corners, and the slight give of a filled cushion where it rests against a surface. Not a flat texture pasted onto a box, and not a stiff cardboard square.`;

const QUALITY = `PHOTOGRAPHIC QUALITY
A real photograph taken with a full-frame camera and a short telephoto lens, as a home-furnishing catalogue would be shot. Natural depth of field with the printed faces sharp across their whole surface.
Accurate perspective, true verticals, neutral white balance, clean even exposure, no blown highlights on the cloth, no colour cast.
No people, no hands, no pets, no clutter, no books, no phones, no food, no scattered petals or loose leaves, no visible brand names on any object in the room, no watermark, no border, no frame, no drop shadow around the image, no collage, no split panels, no arrows, no price, and no lettering except where this prompt asks for it.`;

// Meesho runs the catalogue on square images and the listing is read on a
// phone, so the subject has to survive both a square crop and a thumbnail.
const FRAMING = `FRAMING FOR THE MARKETPLACE
Square 1:1 composition, filling the frame edge to edge with the scene. Do not place the photograph on a white card, and do not leave a white border or margin around it.
Keep a clear margin inside the frame: nothing important — no part of a cushion, no lettering — within 6% of any edge, so nothing is lost when the image is cropped or rounded off.
The cushion covers are the subject and must occupy the greater part of the frame. Everything else is supporting detail and must stay quiet: no prop may compete with the cloth for attention.
The print must stay legible at thumbnail size. Favour a camera distance at which the motifs read clearly over one that shows more of the room.`;

// ── The four shots ──────────────────────────────────────────────────────
//
// A listing needs the hero to sell, a plain line-up so the buyer can count what
// arrives, a styled angle that shows the covers in use, and a close-up that
// answers the two questions behind most cushion-cover returns — how big it is
// and how it closes.

const SHOTS = {
  hero: {
    label: '1 · Hero',
    hint: 'The main catalogue image. Carries the set count and the closure badge.',
    body: `3. THIS SHOT — THE MAIN CATALOGUE IMAGE
Camera straight on to the seating, at roughly seated eye height, looking very slightly down.
Arrange all [COUNT] covers on the seating described above: a back row standing upright against the backrest and the remaining covers in front of them, each turned a few degrees differently and overlapping the one beside it just enough to read as a set rather than a row of identical squares. Every cover must be fully visible — no cover may be hidden behind another, and all [COUNT] must be countable at a glance.
Keep the printed faces square to the camera so the design reads clearly on each one.

4. LETTERING ON THIS SHOT
Add the words "[TITLE]" in the upper-left area of the image, in a clean bold sans-serif, in a dark charcoal that is clearly readable against the wall behind it. Set it on two lines if that reads better. Keep it clear of the cushions and well inside the frame.
Add one circular inset in the lower-right area, about a fifth of the image wide, with a thin white ring around it. Inside the circle, show a close crop of [CLOSURE_DETAIL], in the same printed fabric. Across the circle place the words "[BADGE]" in a bold sans-serif, light-coloured, clearly readable.
No other words, numbers, logos or marks anywhere in the image.`,
  },

  lineup: {
    label: '2 · The set',
    hint: 'All pieces counted, straight on. No lettering at all.',
    body: `3. THIS SHOT — THE WHOLE SET, PLAIN
Camera straight on and square to the seating, at roughly seated eye height, level — no tilt.
Line all [COUNT] covers up across the frame, upright, evenly spaced, each one separate from the next with a small even gap between them, none overlapping, all the same size in frame and all sitting on the same baseline. If [COUNT] is more than four, use two even rows rather than squeezing them into one, keeping the spacing the same in both.
This is the honest, plain view of what arrives in the parcel: the buyer must be able to count the pieces and compare them. Centred, level, evenly lit, nothing obscuring the cloth, no prop between the camera and the covers.

4. LETTERING ON THIS SHOT
None. No words, numbers, badges, logos, insets or graphics of any kind anywhere in the image.`,
  },

  styled: {
    label: '3 · In the room',
    hint: 'Three-quarter styled view showing depth and drape.',
    body: `3. THIS SHOT — THE STYLED ANGLE
Camera to the left of the seating and lower, at roughly the height of the seat, looking along it at about a 35-degree angle. This is the view that shows the covers have depth: the nearest cushion fills a good part of the lower frame and the others fall away behind it.
Arrange the covers as they would actually be used — two or three resting against the backrest, one leaning forward against them, and one laid flat on the seat with a soft dent where it has been set down. The side gusset and the seams of the nearest cover must be clearly visible, so a buyer can see how deep a filled cover sits.
Show the room described above continuing past the seating, soft and secondary, well out of focus. No prop may sit between the camera and the cushions.

4. LETTERING ON THIS SHOT
None. No words, numbers, badges, logos, insets or graphics of any kind anywhere in the image.`,
  },

  detail: {
    label: '4 · Size & closure',
    hint: 'Close-up with the measurements and the closure.',
    body: `3. THIS SHOT — ONE COVER, CLOSE UP
A close, straight-on view of a single filled cover, square to the camera, filling most of the frame. The weave of the cloth and the printed motifs must be sharply visible at this distance, down to the fine linework.
Show [CLOSURE_DETAIL] along the lower edge of the cover, clearly and in focus.
Set the cover against a plain, very light neutral background — a soft off-white — so the measurement marks are easy to read. The room itself is not shown in this frame, and there is no other prop.

4. LETTERING AND MEASUREMENTS ON THIS SHOT
Add a thin dark measurement line down the left side of the cover with a small tick at each end, labelled "[LENGTH]" in a clean sans-serif, set just outside the line.
Add a matching measurement line across the bottom of the cover with a small tick at each end, labelled "[WIDTH]", set just below the line.
Along the bottom of the image, in a bold dark sans-serif on the plain background, add the words "[FITS]".
Keep every mark and every word crisp, level, correctly spelled and well inside the frame. Do not write anything across the printed face of the cover itself. No other words, numbers, logos or graphics.`,
  },
};

export const SHOT_KEYS = Object.keys(SHOTS);
export const SHOT_META = SHOT_KEYS.map((key) => ({
  key, label: SHOTS[key].label, hint: SHOTS[key].hint,
}));

// Defaults for the callouts. Indian cushion covers are sold almost entirely as
// 16 by 16 inch squares, in sets of five, and the cover is sold empty — which
// is the single most common complaint on these listings, so it is said on the
// image rather than left to the description nobody reads.
export const SIZE_DEFAULTS = {
  count: '5',
  length: '16 IN',
  width: '16 IN',
  fits: 'Set of 5 · 16 x 16 inch · Cover only, filler not included',
};

/**
 * The branding block. Optional, and worded the way the bedsheet prompts are:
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
  return String(text).replace(/["""]/g, '');
}

/** "5" → "Cushion Cover Set of 5"; anything unparseable falls back to the plain title. */
function heroTitle(count) {
  const n = parseInt(String(count), 10);
  if (!n || n < 1) return 'Cushion Cover';
  if (n === 1) return 'Cushion Cover';
  return `Cushion Cover Set of ${n}`;
}

/**
 * Builds the prompt for one shot.
 *
 * @param {string} shot              one of SHOT_KEYS
 * @param {object} opts
 * @param {string} opts.scene        a key of SCENES
 * @param {string} opts.closure      a key of CLOSURES
 * @param {string} opts.brand        maker's mark, or '' for none
 * @param {string} opts.count        pieces in the set, e.g. '5'
 * @param {string} opts.length       e.g. '16 IN'  (fourth shot only)
 * @param {string} opts.width        e.g. '16 IN'  (fourth shot only)
 * @param {string} opts.fits         the set/size line (fourth shot only)
 * @param {string} opts.notes        anything extra from the seller
 */
export function buildCushionPrompt(shot, opts = {}) {
  const chosen = SHOTS[shot] || SHOTS.hero;
  const scene = SCENES[opts.scene] || SCENES['cream-modern'];
  const closure = CLOSURES[opts.closure] || CLOSURES.zipper;
  const n = SHOT_KEYS.indexOf(shot) + 1 || 1;

  const size = { ...SIZE_DEFAULTS, ...opts };
  const body = chosen.body
    .split('[COUNT]').join(esc(size.count))
    .split('[TITLE]').join(esc(heroTitle(size.count)))
    .split('[BADGE]').join(closure.badge)
    .split('[CLOSURE_DETAIL]').join(closure.detail)
    .split('[LENGTH]').join(esc(size.length))
    .split('[WIDTH]').join(esc(size.width))
    .split('[FITS]').join(esc(size.fits));

  const extra = String(opts.notes || '').trim();

  return `Create one photorealistic ecommerce product photograph of a set of printed cushion covers, for an Indian marketplace listing. This is image ${n} of a set of 4 photographed in the same room, in the same light, with the same covers.

${PRINT}

${FRESH}

THE ROOM — IDENTICAL IN ALL FOUR IMAGES OF THIS SET
${scene.text}
Photograph this same room, with this same furniture and this same light, in every image of the set. Only the camera position and the arrangement of the covers change between them.

${FORM}

${body}
${brandingBlock(opts.brand)}

${FRAMING}

${QUALITY}${extra ? `\n\nFURTHER INSTRUCTIONS FROM THE SELLER\n${extra}` : ''}

FINAL CHECK BEFORE YOU OUTPUT
- The printed design, its colours and the scale of its motifs match the uploaded references exactly.
- The room, the furniture, the styling, the light and the camera position are not copied from the references.
- None of the references' props — the cane bench, the rug, the lanterns, the loose flowers — and none of their lettering, badges or watermarks have been carried over.
- Every cover is full and square, with no filling or bare edge showing.
- The lettering this shot asks for is present, correctly spelled, and nothing else has been added.
- The image is square, fills the frame, and nothing important sits within 6% of an edge.
- It reads as a photograph of real cushion covers, not as an illustration or a render.

Output a square 1:1 image at the highest available resolution.`;
}
