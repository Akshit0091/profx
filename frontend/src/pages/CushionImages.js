import React, { useCallback, useEffect, useRef, useState } from 'react';
import api from '../utils/api';
import {
  SCENES, SCENE_KEYS, CLOSURES, CLOSURE_KEYS, SHOT_META, SIZE_DEFAULTS, buildCushionPrompt,
} from './cushionPrompts';
// Same layout as Bedsheet Images, so the same stylesheet.
import './ImageStudio.css';

const MAX_REFS = 8;

// Google's per-image price. Four shots means four billed generations, and the
// total is what matters here, so it is the total that is shown.
const COST_USD = {
  standard: { '1K': 0.0336, '2K': 0.0504, '4K': 0.113 },
  premium: { '1K': 0.134, '2K': 0.134, '4K': 0.24 },
};
const USD_TO_INR = 89;

// A room fills the square; it does not sit inside a white margin the way a
// book cover does. Same canvas and weight window as the rest of the pipeline.
const SIZING = { canvas: 2000, targetAreaPct: 100, kbMin: 150, kbMax: 300, qualityFloor: 78 };

function stamp() {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}-${d.toLocaleString('en-US', { month: 'short' })}`;
}

/** base64 from the generator back into something that can be posted as a file. */
function toBlob(base64, mimeType) {
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  return new Blob([buf], { type: mimeType || 'image/jpeg' });
}

export default function CushionImages() {
  const [refs, setRefs] = useState([]);
  const [scene, setScene] = useState('cream-modern');
  const [closure, setClosure] = useState('zipper');
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState(SIZE_DEFAULTS);
  const [notes, setNotes] = useState('');
  const [sku, setSku] = useState('');

  const [model, setModel] = useState('standard');
  const [imageSize, setImageSize] = useState('2K');

  // One slot per shot: { status, image, mimeType, ms, error }
  const [shots, setShots] = useState(() => SHOT_META.map(() => ({ status: 'idle' })));
  const [running, setRunning] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [config, setConfig] = useState(null);
  const [openPrompt, setOpenPrompt] = useState(null);

  // Edited prompts, keyed by shot. Absent means "use the generated one", so the
  // room and size fields keep flowing through until the seller overrides a shot.
  const [edits, setEdits] = useState({});

  const previewsRef = useRef([]);
  const cancelRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    api.get('/image-gen/config')
      .then(({ data }) => { if (!cancelled) setConfig(data); })
      .catch(() => { if (!cancelled) setConfig({ configured: false }); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => () => previewsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);
  useEffect(() => () => { cancelRef.current = true; }, []);

  const promptFor = useCallback((key) => (
    key in edits ? edits[key] : buildCushionPrompt(key, { scene, closure, brand, ...size, notes })
  ), [edits, scene, closure, brand, size, notes]);

  // Any field change invalidates the hand-edited prompts, because the edits
  // were made against the old wording and would silently ignore the new value.
  const field = (patch) => { setSize((prev) => ({ ...prev, ...patch })); setEdits({}); };

  // ── references ────────────────────────────────────────────────────────

  const addImages = useCallback((incoming) => {
    const chosen = incoming.filter((f) => f && /^image\//.test(f.type));
    if (!chosen.length) return;
    setError(''); setDone('');
    setRefs((prev) => {
      const room = MAX_REFS - prev.length;
      if (room <= 0) { setError(`You can use at most ${MAX_REFS} supplier images.`); return prev; }
      const next = chosen.slice(0, room).map((file) => {
        const url = URL.createObjectURL(file);
        previewsRef.current.push(url);
        return { file, url };
      });
      return [...prev, ...next];
    });
  }, []);

  const addFiles = (e) => {
    const chosen = Array.from(e.target.files || []);
    e.target.value = '';
    addImages(chosen);
  };

  useEffect(() => {
    const onPaste = (event) => {
      const images = Array.from(event.clipboardData?.items || [])
        .filter((i) => i.kind === 'file' && /^image\//.test(i.type))
        .map((i) => i.getAsFile())
        .filter(Boolean);
      if (!images.length) return;
      event.preventDefault();
      addImages(images);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImages]);

  const removeRef = (i) => {
    setRefs((prev) => {
      const gone = prev[i];
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((_, idx) => idx !== i);
    });
  };

  // ── generating ────────────────────────────────────────────────────────

  const runShot = useCallback(async (index) => {
    const meta = SHOT_META[index];
    setShots((prev) => prev.map((s, i) => (i === index ? { status: 'running' } : s)));

    const fd = new FormData();
    refs.forEach((r) => fd.append('images', r.file));
    fd.append('prompt', promptFor(meta.key));
    fd.append('model', model);
    fd.append('imageSize', imageSize);
    fd.append('aspectRatio', '1:1');

    try {
      const { data } = await api.post('/image-gen/generate', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 200000,
      });
      setShots((prev) => prev.map((s, i) => (i === index
        ? { status: 'done', image: data.image, mimeType: data.mimeType, ms: data.ms }
        : s)));
      return true;
    } catch (e) {
      const message = e.response?.data?.error || 'Generation failed.';
      setShots((prev) => prev.map((s, i) => (i === index ? { status: 'failed', error: message } : s)));
      return false;
    }
  }, [refs, promptFor, model, imageSize]);

  const generateAll = async () => {
    if (!refs.length) { setError('Upload the supplier images first.'); return; }
    setError(''); setDone('');
    setRunning(true);
    cancelRef.current = false;
    setShots(SHOT_META.map(() => ({ status: 'queued' })));

    // One at a time. Four parallel calls to the same key invite a rate limit,
    // and a set that half-arrives is worse than one that takes longer.
    let ok = 0;
    for (let i = 0; i < SHOT_META.length; i++) {
      if (cancelRef.current) break;
      if (await runShot(i)) ok += 1;
    }
    setRunning(false);
    if (ok === SHOT_META.length) setDone('All four images are ready. Download the ZIP below.');
    else if (ok) setDone(`${ok} of ${SHOT_META.length} came back. Retry the ones that failed.`);
  };

  // ── the ZIP ───────────────────────────────────────────────────────────

  const tagFor = () => (sku.trim() || 'cushion').replace(/[^\w-]+/g, '-');

  const downloadZip = async () => {
    const ready = shots
      .map((s, i) => ({ ...s, i }))
      .filter((s) => s.status === 'done' && s.image);
    if (!ready.length) { setError('Generate the images first.'); return; }

    setZipping(true); setError(''); setDone('');
    try {
      const fd = new FormData();
      const tag = tagFor();
      ready.forEach((s) => {
        const name = `${tag}-${s.i + 1}-${SHOT_META[s.i].key}.jpg`;
        fd.append('images', toBlob(s.image, s.mimeType), name);
      });
      Object.entries(SIZING).forEach(([k, v]) => fd.append(k, v));

      const res = await api.post('/image-tools/process', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${tag}-${stamp()}.zip`;
      a.click();
      window.URL.revokeObjectURL(url);
      setDone(`${ready.length} image${ready.length === 1 ? '' : 's'} sized for Meesho and downloaded.`);
    } catch (e) {
      setError('Could not build the ZIP. The images are still here — try again.');
    } finally {
      setZipping(false);
    }
  };

  const downloadOne = (i) => {
    const s = shots[i];
    if (!s || s.status !== 'done') return;
    const a = document.createElement('a');
    a.href = `data:${s.mimeType};base64,${s.image}`;
    a.download = `${tagFor()}-${i + 1}-${SHOT_META[i].key}.jpg`;
    a.click();
  };

  const copyPrompt = (key) => {
    navigator.clipboard?.writeText(promptFor(key));
    setDone('Prompt copied.');
  };

  const perImage = (COST_USD[model] && COST_USD[model][imageSize]) || 0;
  const total = perImage * SHOT_META.length;
  const notConfigured = config && config.configured === false;
  const readyCount = shots.filter((s) => s.status === 'done').length;

  return (
    <div className="bs-page">
      <h1>Cushion Images</h1>
      <p className="bs-sub">
        Upload the photographs the supplier sent you and get back four of your own:
        the same printed covers, restaged on different furniture, at different angles,
        sized for Meesho and zipped. The supplier sends one set of photographs to
        everyone carrying the design — this is how your listing stops looking like all
        the others.
      </p>

      {notConfigured && (
        <div className="bs-alert bs-warn">
          The server has no Gemini API key yet, so generation is switched off. Add
          <code> GEMINI_API_KEY</code> to the backend environment and restart it.
        </div>
      )}

      <div className="bs-grid">
        <div className="bs-left">
          <section className="bs-card">
            <div className="bs-head"><span className="bs-step">1</span> Supplier images</div>
            <input type="file" accept="image/*" multiple onChange={addFiles} />
            <div className="bs-hint">
              All of them — the more angles of the print, the more accurately it is copied.
              Up to {MAX_REFS}. You can also paste a copied image anywhere on this page.
            </div>
            {refs.length > 0 && (
              <div className="bs-thumbs">
                {refs.map((r, i) => (
                  <div className="bs-thumb" key={r.url}>
                    <img src={r.url} alt={`Supplier ${i + 1}`} />
                    <button type="button" onClick={() => removeRef(i)} aria-label="Remove">✕</button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bs-card">
            <div className="bs-head"><span className="bs-step">2</span> This SKU</div>

            <label className="bs-field">
              <span>SKU or design name</span>
              <input
                value={sku} onChange={(e) => setSku(e.target.value)}
                placeholder="elephant-mandala-16" autoComplete="off"
              />
            </label>

            <label className="bs-field">
              <span>Where they sit</span>
              <select value={scene} onChange={(e) => { setScene(e.target.value); setEdits({}); }}>
                {SCENE_KEYS.map((k) => (
                  <option key={k} value={k}>{SCENES[k].label}</option>
                ))}
              </select>
            </label>
            <div className="bs-hint">
              All four images are shot in this room, so the set hangs together. Give each
              design a different room and no two of your listings look alike either.
            </div>

            <div className="bs-row">
              <label className="bs-field">
                <span>Pieces in the set</span>
                <input
                  value={size.count}
                  onChange={(e) => field({ count: e.target.value })}
                  inputMode="numeric"
                />
              </label>
              <label className="bs-field">
                <span>Closure</span>
                <select value={closure} onChange={(e) => { setClosure(e.target.value); setEdits({}); }}>
                  {CLOSURE_KEYS.map((k) => (
                    <option key={k} value={k}>{CLOSURES[k].label}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="bs-hint">
              The count sets how many covers are arranged in the first two images and what
              the hero reads. The closure is what the hero badge and the close-up show.
            </div>

            <div className="bs-row">
              <label className="bs-field">
                <span>Length</span>
                <input value={size.length} onChange={(e) => field({ length: e.target.value })} />
              </label>
              <label className="bs-field">
                <span>Width</span>
                <input value={size.width} onChange={(e) => field({ width: e.target.value })} />
              </label>
            </div>
            <label className="bs-field">
              <span>Size line</span>
              <input value={size.fits} onChange={(e) => field({ fits: e.target.value })} />
            </label>
            <div className="bs-hint">
              These three appear on the fourth image. Say "cover only" there if the filler
              is not included — it is the commonest reason these come back.
            </div>

            <label className="bs-field">
              <span>Your mark (optional)</span>
              <input
                value={brand} onChange={(e) => { setBrand(e.target.value); setEdits({}); }}
                placeholder="Leave empty for no branding" autoComplete="off"
              />
            </label>

            <label className="bs-field">
              <span>Anything else</span>
              <textarea
                rows={2} value={notes}
                onChange={(e) => { setNotes(e.target.value); setEdits({}); }}
                placeholder="e.g. show a folded throw on the arm of the sofa"
              />
            </label>
          </section>

          <section className="bs-card">
            <div className="bs-head"><span className="bs-step">3</span> Output</div>
            <div className="bs-row">
              <label className="bs-field">
                <span>Model</span>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  <option value="standard">Nano Banana 2.1 — best value</option>
                  <option value="premium">Nano Banana Pro — sharpest text</option>
                </select>
              </label>
              <label className="bs-field">
                <span>Size</span>
                <select value={imageSize} onChange={(e) => setImageSize(e.target.value)}>
                  <option value="1K">1K</option>
                  <option value="2K">2K</option>
                  <option value="4K">4K</option>
                </select>
              </label>
            </div>
            <div className="bs-hint">
              Four images: about ${total.toFixed(3)} (~₹{(total * USD_TO_INR).toFixed(1)}) for the set,
              billed to your Google account every time — retries included. The first and fourth
              images carry lettering, and Pro draws it more reliably.
            </div>
            <div className="bs-hint">
              The ZIP is squared to {SIZING.canvas}×{SIZING.canvas} and compressed to
              {' '}{SIZING.kbMin}–{SIZING.kbMax} KB, the sizing Meesho wants.
            </div>
          </section>

          <div className="bs-actions">
            <button className="bs-btn" onClick={generateAll} disabled={running || zipping || notConfigured}>
              {running ? 'Generating…' : 'Generate all 4'}
            </button>
            <button
              className="bs-btn bs-btn-ghost"
              onClick={downloadZip}
              disabled={!readyCount || running || zipping}
            >
              {zipping ? 'Zipping…' : `Download ZIP (${readyCount})`}
            </button>
          </div>
          {running && <div className="bs-hint">Each image takes 15–60 seconds. They run one at a time.</div>}

          {error && <div className="bs-alert bs-error">{error}</div>}
          {done && <div className="bs-alert bs-ok">{done}</div>}
        </div>

        <div className="bs-right">
          {SHOT_META.map((meta, i) => {
            const s = shots[i];
            return (
              <section className="bs-card bs-shot" key={meta.key}>
                <div className="bs-shot-head">
                  <div>
                    <div className="bs-shot-title">{meta.label}</div>
                    <div className="bs-hint">{meta.hint}</div>
                  </div>
                  <div className="bs-shot-tools">
                    <button type="button" className="bs-link" onClick={() => copyPrompt(meta.key)}>Copy prompt</button>
                    <button
                      type="button" className="bs-link"
                      onClick={() => setOpenPrompt(openPrompt === meta.key ? null : meta.key)}
                    >
                      {openPrompt === meta.key ? 'Hide' : 'Edit'}
                    </button>
                  </div>
                </div>

                {openPrompt === meta.key && (
                  <textarea
                    className="bs-prompt" rows={12} value={promptFor(meta.key)}
                    onChange={(e) => setEdits({ ...edits, [meta.key]: e.target.value })}
                  />
                )}

                <div className="bs-frame">
                  {s.status === 'done' ? (
                    <img src={`data:${s.mimeType};base64,${s.image}`} alt={meta.label} />
                  ) : (
                    <div className="bs-placeholder">
                      {s.status === 'running' && 'Generating…'}
                      {s.status === 'queued' && 'Waiting'}
                      {s.status === 'failed' && <span className="bs-fail">{s.error}</span>}
                      {s.status === 'idle' && 'Not generated yet'}
                    </div>
                  )}
                </div>

                <div className="bs-shot-foot">
                  <button
                    type="button" className="bs-link"
                    onClick={() => runShot(i)}
                    disabled={running || zipping || notConfigured || !refs.length}
                  >
                    {s.status === 'done' ? 'Regenerate' : 'Generate this one'}
                  </button>
                  {s.status === 'done' && (
                    <>
                      <button type="button" className="bs-link" onClick={() => downloadOne(i)}>Download</button>
                      <span className="bs-hint">{(s.ms / 1000).toFixed(1)}s</span>
                    </>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}
