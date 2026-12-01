import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../utils/api';
import { buildAdPrompt, buildScenePrompt, THEMES, THEME_KEYS, DEFAULT_TRUST, inr, discountPercent } from './adPrompts';
import {
  renderAd, PALETTES, PALETTE_KEYS, SCENE_SAFE, AD_CANVAS, TEMPLATES, TEMPLATE_KEYS,
} from './adLayout';
import './AdStudio.css';

// Gemini takes 14 reference images in one call. One of them is the style
// reference, so the products get what is left.
const MAX_IMAGES = 14;

const PRESETS_KEY = 'profx_ad_presets';

// Straight from Google's pricing page, same figures as Product Images. Shown
// because every click — including every retry — is billed.
const COST_USD = {
  standard: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
  premium: { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
};
const USD_TO_INR = 89;

const RATIOS = [
  { value: '4:5', label: 'Portrait 4:5 — feed post' },
  { value: '9:16', label: 'Vertical 9:16 — story / reel' },
  { value: '1:1', label: 'Square 1:1' },
  { value: '3:4', label: 'Portrait 3:4' },
  { value: '5:4', label: 'Landscape 5:4' },
  { value: '16:9', label: 'Wide 16:9 — banner' },
];

const EMPTY_BRIEF = {
  brandName: 'Shoppix',
  website: 'www.shoppixindia.com',
  editionBadge: 'LATEST EDITION 2026-27',
  publisher: '',
  headline: '',
  subjects: '',
  mrp: '',
  price: '',
  discount: '',
  coupon: '',
  couponLabel: 'USE CODE',
  bonusLine: '',
  ctaLabel: '',
  trust: DEFAULT_TRUST,
  theme: 'wood-study',
  ratio: '4:5',
  palette: 'classic',

  // Which reference layout this ad is built from.
  template: 'shoppix',

  // Combo template only — the Arihant-style three-part headline, the tilted
  // class badge, the feature cells and the split bottom bar.
  bannerLine: '',
  headline2: '',
  classBadge: '',
  priceLead: 'Just',
  featuresLabel: 'Features',
  features: [],
  bottomNote: '',
  accent: '',
  notes: '',
};

function loadPresets() {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function savePresets(list) {
  try {
    localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
  } catch (e) { /* quota — not worth interrupting the seller over */ }
}

/** base64 -> Blob, so the generated ad can be posted back as a file upload. */
function base64ToBlob(b64, mimeType) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mimeType || 'image/jpeg' });
}

function slug(text) {
  return String(text || 'ad').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'ad';
}

export default function AdStudio() {
  const [refAd, setRefAd] = useState(null);
  const [products, setProducts] = useState([]);
  const [brief, setBrief] = useState(EMPTY_BRIEF);

  const [prompt, setPrompt] = useState('');
  const [promptEdited, setPromptEdited] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);

  const [model, setModel] = useState('premium');
  const [imageSize, setImageSize] = useState('2K');

  // 'locked' is the default: Gemini draws the scene, this page draws the text.
  // 'full' is the original one-shot mode, kept because the AI-drawn badges and
  // starbursts are glossier than anything canvas will do.
  const [mode, setMode] = useState('locked');
  const [composedUrl, setComposedUrl] = useState('');
  const [composeError, setComposeError] = useState('');
  const canvasRef = useRef(null);
  const composedBlobRef = useRef(null);
  const composedUrlRef = useRef('');
  const pendingSaveRef = useRef(false);
  const [savedView, setSavedView] = useState(null);

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [config, setConfig] = useState(null);

  const [presets, setPresets] = useState(loadPresets);
  const [history, setHistory] = useState([]);
  const [historyError, setHistoryError] = useState('');

  const urlsRef = useRef([]);

  const maxProducts = MAX_IMAGES - (refAd ? 1 : 0);

  // ── setup ──────────────────────────────────────────────────────────

  useEffect(() => {
    let cancelled = false;
    api.get('/image-gen/config')
      .then(({ data }) => { if (!cancelled) setConfig(data); })
      .catch(() => { if (!cancelled) setConfig({ configured: false }); });
    return () => { cancelled = true; };
  }, []);

  const refreshHistory = useCallback(() => {
    api.get('/ad-studio/history')
      .then(({ data }) => { setHistory(data.ads || []); setHistoryError(''); })
      .catch((e) => setHistoryError(e.response?.data?.error || 'Could not load saved ads.'));
  }, []);

  useEffect(() => { refreshHistory(); }, [refreshHistory]);

  // object URLs for the thumbnails have to be released by hand
  useEffect(() => () => urlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);

  // ── images ─────────────────────────────────────────────────────────

  const track = (file) => {
    const url = URL.createObjectURL(file);
    urlsRef.current.push(url);
    return { file, url };
  };

  const addProducts = useCallback((incoming) => {
    const chosen = incoming.filter((f) => f && /^image\//.test(f.type));
    if (!chosen.length) return;
    setError(''); setNotice('');
    setProducts((prev) => {
      const room = (MAX_IMAGES - 1) - prev.length;
      if (room <= 0) {
        setError(`You can attach at most ${MAX_IMAGES - 1} product photos alongside the reference ad.`);
        return prev;
      }
      if (chosen.length > room) setError(`Only the first ${room} were added — the limit is ${MAX_IMAGES - 1} products.`);
      return [...prev, ...chosen.slice(0, room).map(track)];
    });
  }, []);

  const onProductFiles = (e) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    addProducts(chosen);
  };

  const onRefFile = (e) => {
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (!file || !/^image\//.test(file.type)) return;
    setError(''); setNotice('');
    setRefAd(track(file));
  };

  // Paste a screenshot straight onto the page — the quickest way to get a
  // competitor's ad in as the style reference. Goes to whichever slot is
  // empty: reference first, then the product list.
  useEffect(() => {
    const onPaste = (event) => {
      const tag = (event.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea') {
        const items = Array.from(event.clipboardData?.items || []);
        if (!items.some((i) => i.kind === 'file' && /^image\//.test(i.type))) return;
      }
      const images = Array.from(event.clipboardData?.items || [])
        .filter((i) => i.kind === 'file' && /^image\//.test(i.type))
        .map((i) => i.getAsFile())
        .filter(Boolean);
      if (!images.length) return;
      event.preventDefault();
      if (!refAd) {
        setRefAd(track(images[0]));
        if (images.length > 1) addProducts(images.slice(1));
      } else {
        addProducts(images);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [refAd, addProducts]);

  const removeProduct = (i) => {
    setProducts((prev) => {
      const gone = prev[i];
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((_, idx) => idx !== i);
    });
  };

  const moveProduct = (i, delta) => {
    setProducts((prev) => {
      const next = [...prev];
      const j = i + delta;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  // ── brief ──────────────────────────────────────────────────────────

  const set = (key) => (e) => {
    const value = e && e.target ? e.target.value : e;
    setBrief((b) => ({ ...b, [key]: value }));
  };

  const toggleTrust = (label) => {
    setBrief((b) => {
      const has = b.trust.includes(label);
      return { ...b, trust: has ? b.trust.filter((t) => t !== label) : [...b.trust, label] };
    });
  };

  // Discount follows the two prices unless it has been typed over by hand.
  const autoDiscount = useMemo(
    () => discountPercent(brief.mrp, brief.price),
    [brief.mrp, brief.price],
  );
  const effectiveBrief = useMemo(
    () => ({ ...brief, discount: brief.discount || autoDiscount }),
    [brief, autoDiscount],
  );

  // The prompt tracks the form until the seller edits the prompt themselves,
  // at which point their wording wins and only "Rebuild" overwrites it.
  // With nothing attached yet the prompt is still worth showing, so it is
  // written for one product until a photo arrives.
  const promptCount = Math.max(1, products.length);
  const builtPrompt = useMemo(
    () => (mode === 'locked' ? buildScenePrompt : buildAdPrompt)(effectiveBrief, {
      productCount: promptCount,
      hasReference: Boolean(refAd),
    }),
    [effectiveBrief, promptCount, refAd, mode],
  );

  useEffect(() => {
    if (!promptEdited) setPrompt(builtPrompt);
  }, [builtPrompt, promptEdited]);

  const rebuildPrompt = () => {
    setPrompt(builtPrompt);
    setPromptEdited(false);
    setShowPrompt(true);
  };

  // ── the overlay ────────────────────────────────────────────────────
  //
  // Redrawn whenever the brief changes, not only after a generation, so the
  // preview is live and correcting a price costs nothing. Debounced because
  // every pass rasterises a 1080-wide canvas and encodes a PNG.

  useEffect(() => {
    if (mode !== 'locked') {
      setComposedUrl('');
      return undefined;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const sceneSrc = result ? `data:${result.mimeType};base64,${result.image}` : null;
      renderAd(canvas, {
        sceneSrc,
        productSrcs: products.map((item) => item.url),
        brief: effectiveBrief,
        ratio: effectiveBrief.ratio,
        palette: effectiveBrief.palette,
        template: effectiveBrief.template,
      })
        .then(() => new Promise((done) => canvas.toBlob(done, 'image/png')))
        .then((blob) => {
          if (cancelled || !blob) return;
          composedBlobRef.current = blob;
          if (composedUrlRef.current) URL.revokeObjectURL(composedUrlRef.current);
          composedUrlRef.current = URL.createObjectURL(blob);
          setComposedUrl(composedUrlRef.current);
          setComposeError('');
          // The overlay, not the raw backdrop, is the ad worth keeping.
          if (pendingSaveRef.current) {
            pendingSaveRef.current = false;
            if (saveRef.current) saveRef.current(blob, 'ad.png');
          }
        })
        .catch(() => {
          if (!cancelled) setComposeError('Could not draw the overlay on this browser.');
        });
    }, 220);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [mode, effectiveBrief, result, products]);

  useEffect(() => () => {
    if (composedUrlRef.current) URL.revokeObjectURL(composedUrlRef.current);
  }, []);

  // ── presets ────────────────────────────────────────────────────────

  const addPreset = () => {
    const suggested = brief.publisher || brief.headline || 'Preset';
    // eslint-disable-next-line no-alert
    const name = window.prompt('Name this preset', suggested.slice(0, 40));
    if (!name) return;
    const next = [...presets.filter((p) => p.name !== name), { name, brief }];
    setPresets(next); savePresets(next);
    setNotice(`Saved the preset "${name}".`);
  };

  const applyPreset = (name) => {
    const found = presets.find((p) => p.name === name);
    if (!found) return;
    setBrief({ ...EMPTY_BRIEF, ...found.brief });
    setPromptEdited(false);
    setNotice(`Loaded the preset "${name}".`);
  };

  const deletePreset = (name) => {
    const next = presets.filter((p) => p.name !== name);
    setPresets(next); savePresets(next);
  };

  // ── generate ───────────────────────────────────────────────────────

  // Held in a ref so the compositor effect can file a finished ad without
  // dragging the whole form into its dependency list.
  const saveRef = useRef(null);
  saveRef.current = async (blob, filename) => {
    try {
      const fd = new FormData();
      fd.append('image', blob, filename);
      fd.append('title', effectiveBrief.headline || effectiveBrief.publisher || 'Untitled ad');
      fd.append('brief', JSON.stringify(effectiveBrief));
      fd.append('prompt', prompt);
      fd.append('model', model);
      fd.append('imageSize', imageSize);
      fd.append('aspectRatio', effectiveBrief.ratio);
      const { data: saved } = await api.post('/ad-studio/history', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000,
      });
      if (saved.ad) setHistory((prev) => [saved.ad, ...prev].slice(0, 24));
    } catch (e) {
      // The ad is on screen and downloadable; failing to file it is a footnote.
      setHistoryError('The ad generated fine, but it could not be saved to your history.');
    }
  };

  const generate = async () => {
    if (!products.length) { setError('Attach at least one product photo.'); return; }
    if (!prompt.trim()) { setError('The prompt is empty — press Rebuild from brief.'); return; }

    setBusy(true); setError(''); setNotice(''); setResult(null);
    try {
      const fd = new FormData();
      // Order matters: the prompt refers to the reference as image 1.
      if (refAd) fd.append('images', refAd.file);
      products.forEach((p) => fd.append('images', p.file));
      fd.append('prompt', prompt);
      fd.append('model', model);
      fd.append('imageSize', imageSize);
      fd.append('aspectRatio', effectiveBrief.ratio);

      const { data } = await api.post('/image-gen/generate', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 220000,
      });
      setSavedView(null);
      setResult(data);
      if (mode === 'locked') {
        // The compositor effect files it once the overlay has been drawn.
        pendingSaveRef.current = true;
      } else {
        saveRef.current(base64ToBlob(data.image, data.mimeType), 'ad.jpg');
      }
    } catch (e) {
      setError(e.response?.data?.error || 'Generation failed. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const download = (image, mimeType, name) => {
    const ext = (mimeType || 'image/jpeg').split('/')[1] || 'jpg';
    const a = document.createElement('a');
    a.href = `data:${mimeType};base64,${image}`;
    a.download = `${name}.${ext}`;
    a.click();
  };

  const downloadOutput = () => {
    const name = `ad-${slug(effectiveBrief.headline)}-${Date.now()}`;
    if (savedView) {
      download(savedView.image, savedView.mimeType, name);
      return;
    }
    if (mode === 'locked') {
      if (!composedBlobRef.current) return;
      const url = URL.createObjectURL(composedBlobRef.current);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${name}.png`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return;
    }
    if (result) download(result.image, result.mimeType, name);
  };

  // ── history ────────────────────────────────────────────────────────

  const openSaved = async (id) => {
    setError(''); setNotice('');
    try {
      const { data } = await api.get(`/ad-studio/history/${id}`);
      setSavedView({
        image: data.image,
        mimeType: data.mimeType,
        imageSize: data.imageSize,
        aspectRatio: data.aspectRatio,
        title: data.title,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      setError(e.response?.data?.error || 'Could not open that ad.');
    }
  };

  const reuseBrief = (saved) => {
    if (!saved.brief) return;
    setBrief({ ...EMPTY_BRIEF, ...saved.brief });
    setPromptEdited(false);
    setNotice('Loaded that ad’s brief. Attach the product photos and generate.');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const deleteSaved = async (id) => {
    try {
      await api.delete(`/ad-studio/history/${id}`);
      setHistory((prev) => prev.filter((a) => a.id !== id));
    } catch (e) {
      setHistoryError(e.response?.data?.error || 'Could not delete that ad.');
    }
  };

  // ── render ─────────────────────────────────────────────────────────

  const usd = (COST_USD[model] && COST_USD[model][imageSize]) || 0;
  const notConfigured = config && config.configured === false;
  const shownDiscount = brief.discount || autoDiscount;
  const locked = mode === 'locked';
  const combo = effectiveBrief.template === 'combo';
  const page = AD_CANVAS[effectiveBrief.ratio] || AD_CANVAS['4:5'];

  const outputSrc = savedView
    ? `data:${savedView.mimeType};base64,${savedView.image}`
    : (locked ? composedUrl : (result ? `data:${result.mimeType};base64,${result.image}` : ''));

  let metaLine = '';
  if (savedView) {
    metaLine = `${savedView.aspectRatio} · ${savedView.imageSize} · from your saved ads`;
  } else if (locked) {
    metaLine = `${effectiveBrief.ratio} · ${page.w}×${page.h} PNG · `
      + (result ? `backdrop ${result.imageSize}, ${(result.ms / 1000).toFixed(1)}s` : 'no backdrop yet');
  } else if (result) {
    metaLine = `${result.imageSize} · ${result.aspectRatio} · ${result.refs} image`
      + `${result.refs === 1 ? '' : 's'} in · ${(result.ms / 1000).toFixed(1)}s`;
  }

  return (
    <div className="as-page">
      <h1>Ad Studio</h1>
      <p className="as-sub">
        Attach an ad you want to copy the look of, attach the product photos, fill the
        brief, and generate a finished sale creative. The brief is the only source of
        text on the ad — the reference is used for its style alone.
      </p>

      {notConfigured && (
        <div className="as-alert as-alert-warn">
          The server has no Gemini API key yet, so generation is switched off. Add
          <code> GEMINI_API_KEY</code> to the backend environment and restart it.
        </div>
      )}

      <div className="as-grid">
        <div className="as-controls">

          {/* 1 — images */}
          <section className="card as-card">
            <div className="as-head"><span className="as-step">1</span> Reference ad</div>
            <div className="as-hint">
              One finished ad whose look you want. Its own text, prices and products are
              ignored — only the layout, lettering weight, badge shapes and colour feel
              carry across. You can paste a screenshot anywhere on this page.
            </div>
            <input type="file" accept="image/*" onChange={onRefFile} />
            {refAd && (
              <div className="as-thumbs">
                <div className="as-thumb as-thumb-ref">
                  <img src={refAd.url} alt="Reference ad" />
                  <button type="button" onClick={() => setRefAd(null)} aria-label="Remove">✕</button>
                  <span className="as-thumb-tag">Style</span>
                </div>
              </div>
            )}
          </section>

          <section className="card as-card">
            <div className="as-head"><span className="as-step">2</span> Product photos</div>
            <div className="as-hint">
              One per book. For a combo, attach all of them — the prompt tells Gemini to
              show exactly {promptCount} book{promptCount === 1 ? '' : 's'} and to use every
              cover once. Up to {maxProducts} here{refAd ? ', because the reference ad takes one of the fourteen slots' : ''}.
            </div>
            <input type="file" accept="image/*" multiple onChange={onProductFiles} />
            {products.length > 0 && (
              <div className="as-thumbs">
                {products.map((p, i) => (
                  <div className="as-thumb" key={p.url}>
                    <img src={p.url} alt={`Product ${i + 1}`} />
                    <button type="button" onClick={() => removeProduct(i)} aria-label="Remove">✕</button>
                    <span className="as-thumb-tag">{i + 1}</span>
                    <div className="as-thumb-move">
                      <button type="button" onClick={() => moveProduct(i, -1)} disabled={i === 0} aria-label="Move earlier">‹</button>
                      <button type="button" onClick={() => moveProduct(i, 1)} disabled={i === products.length - 1} aria-label="Move later">›</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 3 — the brief */}
          <section className="card as-card">
            <div className="as-head">
              <span className="as-step">3</span> Ad copy
              <div className="as-head-actions">
                <button type="button" className="btn btn-secondary as-mini" onClick={addPreset}>
                  Save preset
                </button>
              </div>
            </div>

            {presets.length > 0 && (
              <div className="as-presets">
                {presets.map((p) => (
                  <span className="as-preset" key={p.name}>
                    <button type="button" onClick={() => applyPreset(p.name)}>{p.name}</button>
                    <button
                      type="button"
                      className="as-preset-x"
                      onClick={() => deletePreset(p.name)}
                      aria-label={`Delete the ${p.name} preset`}
                      title="Delete this preset"
                    >
                      ✕
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="as-field">
              <span>Layout</span>
              <div className="as-themes">
                {TEMPLATE_KEYS.map((key) => (
                  <button
                    type="button"
                    key={key}
                    className={`as-theme ${brief.template === key ? 'on' : ''}`}
                    onClick={() => setBrief((b) => ({ ...b, template: key }))}
                    title={TEMPLATES[key].hint}
                  >
                    {TEMPLATES[key].label}
                  </button>
                ))}
              </div>
              <div className="as-hint">{TEMPLATES[brief.template]?.hint}</div>
            </div>

            <div className="as-hint">
              Every word printed on the ad comes from here. In Locked text it is drawn
              exactly as typed; in the AI mode it is quoted into the prompt. Leave a
              field blank to keep that element off the ad entirely.
            </div>

            <div className="as-row">
              <label className="as-field">
                <span>Your brand badge</span>
                <input value={brief.brandName} onChange={set('brandName')} placeholder="Shoppix" />
              </label>
              <label className="as-field">
                <span>Website bar</span>
                <input value={brief.website} onChange={set('website')} placeholder="www.shoppixindia.com" />
              </label>
            </div>

            <div className="as-row">
              <label className="as-field as-grow">
                <span>{combo ? 'Board pill (top-right)' : 'Edition ribbon (top-right)'}</span>
                <input
                  value={brief.editionBadge}
                  onChange={set('editionBadge')}
                  placeholder={combo ? 'CBSE Boards 2027' : 'LATEST EDITION 2026-27'}
                />
              </label>
              {!combo && (
                <label className="as-field">
                  <span>Publisher</span>
                  <input value={brief.publisher} onChange={set('publisher')} placeholder="Arihant" />
                </label>
              )}
            </div>

            <label className="as-field">
              <span>{combo ? 'Headline — first line' : 'Headline — the biggest text on the ad'}</span>
              <input
                value={brief.headline}
                onChange={set('headline')}
                placeholder={combo ? 'Maths, Science & SST' : 'CBSE Class 10 Sample Papers Combo'}
              />
            </label>

            {combo && (
              <>
                <label className="as-field">
                  <span>Banner line — white on the angled strip</span>
                  <input value={brief.bannerLine} onChange={set('bannerLine')} placeholder="Ab Sabki Board Wali Practice" />
                </label>
                <div className="as-row">
                  <label className="as-field as-grow">
                    <span>Headline — last line</span>
                    <input value={brief.headline2} onChange={set('headline2')} placeholder="Ek Combo Mai.." />
                  </label>
                  <label className="as-field">
                    <span>Class badge</span>
                    <input value={brief.classBadge} onChange={set('classBadge')} placeholder="FOR CLASS 10" />
                  </label>
                </div>
              </>
            )}

            {!combo && (
              <label className="as-field">
                <span>Subject strip</span>
                <input value={brief.subjects} onChange={set('subjects')} placeholder="Science | Mathematics | Social Science | English" />
              </label>
            )}

            {combo ? (
              <div className="as-row">
                <label className="as-field">
                  <span>Price lead-in</span>
                  <input value={brief.priceLead} onChange={set('priceLead')} placeholder="Just" />
                </label>
                <label className="as-field as-grow">
                  <span>Price (₹)</span>
                  <input value={brief.price} onChange={set('price')} inputMode="numeric" placeholder="490" />
                </label>
              </div>
            ) : (
              <div className="as-row">
                <label className="as-field">
                  <span>MRP (₹)</span>
                  <input value={brief.mrp} onChange={set('mrp')} inputMode="numeric" placeholder="1796" />
                </label>
                <label className="as-field">
                  <span>Sale price (₹)</span>
                  <input value={brief.price} onChange={set('price')} inputMode="numeric" placeholder="1347" />
                </label>
                <label className="as-field">
                  <span>Discount %</span>
                  <input
                    value={brief.discount}
                    onChange={set('discount')}
                    inputMode="numeric"
                    placeholder={autoDiscount || 'auto'}
                  />
                </label>
              </div>
            )}
            {!combo && (brief.mrp || brief.price) && (
              <div className="as-hint as-price-echo">
                Will print as{' '}
                {brief.mrp && <><s>MRP: ₹{inr(brief.mrp)}</s>{'  '}</>}
                {brief.price && <strong>₹{inr(brief.price)}</strong>}
                {shownDiscount && <> · {shownDiscount}% OFF</>}
              </div>
            )}

            {!combo && (
            <div className="as-row">
              <label className="as-field">
                <span>Coupon label</span>
                <input value={brief.couponLabel} onChange={set('couponLabel')} placeholder="USE CODE" />
              </label>
              <label className="as-field">
                <span>Coupon code</span>
                <input
                  className="as-code"
                  value={brief.coupon}
                  onChange={(e) => setBrief((b) => ({ ...b, coupon: e.target.value.toUpperCase() }))}
                  placeholder="EDU10"
                />
              </label>
              <label className="as-field as-grow">
                <span>Bonus flag (optional)</span>
                <input value={brief.bonusLine} onChange={set('bonusLine')} placeholder="FREE Re-NEET Papers 2026" />
              </label>
            </div>
            )}

            <label className="as-field">
              <span>Call-to-action button (optional)</span>
              <input value={brief.ctaLabel} onChange={set('ctaLabel')} placeholder="Order Now" />
            </label>

            {combo ? (
              <>
                <label className="as-field">
                  <span>Bottom bar note</span>
                  <input value={brief.bottomNote} onChange={set('bottomNote')} placeholder="Combo available for CBSE Class 10" />
                </label>
                <div className="as-row">
                  <label className="as-field">
                    <span>Feature card label</span>
                    <input value={brief.featuresLabel} onChange={set('featuresLabel')} placeholder="Features" />
                  </label>
                  <label className="as-field as-grow">
                    <span>Features — one per line, up to six</span>
                    <textarea
                      rows={6}
                      value={(brief.features || []).join('\n')}
                      onChange={(e) => setBrief((b) => ({
                        ...b,
                        features: e.target.value.split('\n').map((line) => line.trim()),
                      }))}
                      placeholder={'15 Sample Papers per Subject\n2 Real Mocks per Subject\nColour Cheat Sheets\nTopper Copy\nQuick Revision Chart\nMarking Scheme Solutions'}
                    />
                  </label>
                </div>
              </>
            ) : (
              <div className="as-field">
                <span>Trust strip</span>
                <div className="as-chips">
                  {DEFAULT_TRUST.map((t) => (
                    <label key={t} className={`as-chip ${brief.trust.includes(t) ? 'on' : ''}`}>
                      <input type="checkbox" checked={brief.trust.includes(t)} onChange={() => toggleTrust(t)} />
                      {t}
                    </label>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 4 — look */}
          <section className="card as-card">
            <div className="as-head"><span className="as-step">4</span> Look</div>
            <div className="as-hint">
              The backdrop is what keeps two ads for the same book from looking identical.
              Change it between posts.
            </div>
            <div className="as-themes">
              {THEME_KEYS.map((key) => (
                <button
                  type="button"
                  key={key}
                  className={`as-theme ${brief.theme === key ? 'on' : ''}`}
                  onClick={() => setBrief((b) => ({ ...b, theme: key }))}
                >
                  {THEMES[key].label}
                </button>
              ))}
            </div>
            {locked && (
              <div className="as-field">
                <span>Poster colours</span>
                <div className="as-themes">
                  {PALETTE_KEYS.map((key) => (
                    <button
                      type="button"
                      key={key}
                      className={`as-theme ${brief.palette === key ? 'on' : ''}`}
                      onClick={() => setBrief((b) => ({ ...b, palette: key }))}
                    >
                      <i className="as-swatch" style={{ background: PALETTES[key].ribbon }} />
                      <i className="as-swatch" style={{ background: PALETTES[key].price }} />
                      {PALETTES[key].label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="as-field">
              <span>Colour direction (optional)</span>
              <input value={brief.accent} onChange={set('accent')} placeholder="warm amber and deep red, matching the cover" />
            </label>
            <label className="as-field">
              <span>Anything else for this ad (optional)</span>
              <textarea rows={3} value={brief.notes} onChange={set('notes')} placeholder="Stack the books in a fan. Keep the left third clear for the headline." />
            </label>
          </section>

          {/* 5 — output */}
          <section className="card as-card">
            <div className="as-head"><span className="as-step">5</span> Output</div>

            <div className="as-modes">
              <button
                type="button"
                className={`as-mode ${locked ? 'on' : ''}`}
                onClick={() => setMode('locked')}
              >
                <strong>Locked text</strong>
                <span>
                  Gemini draws only the scene and the books. The logo, headline, prices,
                  coupon and bars are drawn here, so they are exactly right every time.
                </span>
              </button>
              <button
                type="button"
                className={`as-mode ${locked ? '' : 'on'}`}
                onClick={() => setMode('full')}
              >
                <strong>AI draws everything</strong>
                <span>
                  One shot. Glossier badges and starbursts than canvas can manage, but
                  check every digit before posting.
                </span>
              </button>
            </div>

            <div className="as-row">
              <label className="as-field as-grow">
                <span>Shape</span>
                <select value={brief.ratio} onChange={set('ratio')}>
                  {RATIOS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                </select>
              </label>
              <label className="as-field">
                <span>Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  <option value="premium">Nano Banana Pro — sharpest text</option>
                  <option value="standard">Nano Banana 2.1 — best value</option>
                </select>
              </label>
              <label className="as-field">
                <span>Size</span>
                <select value={imageSize} onChange={(e) => setImageSize(e.target.value)}>
                  <option value="1K">1K</option>
                  <option value="2K">2K</option>
                  <option value="4K">4K</option>
                </select>
              </label>
            </div>
            <div className="as-hint">
              An ad is mostly lettering, so <strong>Nano Banana Pro</strong> is the default here —
              2.1 is cheaper but misreads digits more often, and a wrong price on a live ad
              costs more than the saving. About ${usd.toFixed(3)} (~₹{(usd * USD_TO_INR).toFixed(1)})
              per image, billed on every generation including retries.
            </div>

            <div className="as-prompt-toggle">
              <button type="button" className="btn btn-secondary as-mini" onClick={() => setShowPrompt((s) => !s)}>
                {showPrompt ? 'Hide prompt' : 'Show prompt'}
              </button>
              {promptEdited && (
                <button type="button" className="btn btn-secondary as-mini" onClick={rebuildPrompt}>
                  Rebuild from brief
                </button>
              )}
              <span className="as-hint">
                {promptEdited ? 'Edited by hand — the brief no longer updates it.' : `${prompt.length} characters, rebuilt as you type.`}
              </span>
            </div>
            {showPrompt && (
              <textarea
                className="as-prompt"
                rows={16}
                value={prompt}
                onChange={(e) => { setPrompt(e.target.value); setPromptEdited(true); }}
              />
            )}
          </section>

          <div className="as-actions">
            <button className="btn" onClick={generate} disabled={busy || notConfigured}>
              {busy ? 'Generating…' : (locked ? 'Generate backdrop' : 'Generate ad')}
            </button>
            {busy && <span className="as-hint">This usually takes 20–90 seconds.</span>}
          </div>

          {error && <div className="as-alert as-alert-error">{error}</div>}
          {notice && <div className="as-alert as-alert-ok">{notice}</div>}
        </div>

        {/* result */}
        <div className="as-result card">
          <div className="as-result-head">
            <span>{savedView ? 'Saved ad' : 'Result'}</span>
            <div className="as-head-actions">
              {savedView && (
                <button type="button" className="btn btn-secondary as-mini" onClick={() => setSavedView(null)}>
                  Close
                </button>
              )}
              {outputSrc && (
                <button type="button" className="btn btn-secondary as-dl" onClick={downloadOutput}>
                  Download
                </button>
              )}
            </div>
          </div>

          {outputSrc ? (
            <>
              <img className="as-out" src={outputSrc} alt={savedView ? 'Saved ad' : 'Generated ad'} />
              <div className="as-hint as-meta">{metaLine}</div>
              {!savedView && locked && (
                <div className="as-hint">
                  {result
                    ? 'The logo, prices and coupon code are drawn by this page, so they are exactly what you typed. Change the brief and the ad redraws at once — no new generation, nothing billed.'
                    : `This is the overlay on a placeholder backdrop. Generate to put the real scene behind it — the prompt keeps the top ${Math.round(SCENE_SAFE.top * 100)}% and bottom ${Math.round(SCENE_SAFE.bottom * 100)}% clear for exactly this.`}
                </div>
              )}
              {!savedView && !locked && (
                <div className="as-hint">
                  Check the price and the coupon code before you post. If a digit is wrong,
                  generate again — the wording is identical each time, the drawing is not.
                </div>
              )}
            </>
          ) : (
            <div className="as-empty">
              <div className="as-empty-ico">📣</div>
              {busy ? 'Working on it…' : 'Your generated ad will appear here.'}
            </div>
          )}

          {composeError && <div className="as-alert as-alert-error">{composeError}</div>}

          {locked && result && !savedView && (
            <details className="as-scene">
              <summary>Backdrop Gemini drew</summary>
              <img
                className="as-out"
                src={`data:${result.mimeType};base64,${result.image}`}
                alt="Generated backdrop"
              />
            </details>
          )}

          <canvas ref={canvasRef} className="as-canvas" aria-hidden="true" />
        </div>
      </div>

      {/* history */}
      <section className="card as-card as-history">
        <div className="as-head">
          Saved ads
          <div className="as-head-actions">
            <button type="button" className="btn btn-secondary as-mini" onClick={refreshHistory}>Refresh</button>
          </div>
        </div>
        <div className="as-hint">
          The last 24 ads you generated, newest first. Open one to download it again, or
          reuse its brief as the starting point for the next one.
        </div>
        {historyError && <div className="as-alert as-alert-error">{historyError}</div>}
        {history.length === 0 ? (
          <div className="as-hist-empty">Nothing saved yet.</div>
        ) : (
          <div className="as-hist-grid">
            {history.map((ad) => (
              <div className="as-hist" key={ad.id}>
                <button type="button" className="as-hist-img" onClick={() => openSaved(ad.id)} title="Open">
                  {ad.thumb
                    ? <img src={`data:${ad.thumbMime};base64,${ad.thumb}`} alt={ad.title || 'Saved ad'} />
                    : <div className="as-hist-noimg">no preview</div>}
                </button>
                <div className="as-hist-title">{ad.title || 'Untitled ad'}</div>
                <div className="as-hist-meta">
                  {ad.aspectRatio} · {ad.imageSize} · {new Date(ad.createdAt).toLocaleDateString()}
                </div>
                <div className="as-hist-actions">
                  <button type="button" onClick={() => openSaved(ad.id)}>Open</button>
                  <button type="button" onClick={() => reuseBrief(ad)}>Reuse brief</button>
                  <button type="button" className="as-del" onClick={() => deleteSaved(ad.id)}>Delete</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
