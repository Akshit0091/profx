import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import api from '../utils/api';
import './ProductQr.css';

/**
 * Where a stock sticker's QR lands.
 *
 * Whoever scanned it is standing in front of a carton with a phone, and is
 * very likely not signed in — a picker, a courier, a customer. So this page
 * asks for nothing, loads one picture, and says plainly when there is not
 * one yet rather than showing a broken frame.
 */
export default function ProductQr() {
  const { code } = useParams();
  const [state, setState] = useState({ status: 'loading' });
  const [imageBroken, setImageBroken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await api.get(`/p/${code}`);
        if (!cancelled) setState({ status: 'ok', ...data });
      } catch (err) {
        if (cancelled) return;
        setState({ status: err.response?.status === 404 ? 'unknown' : 'error' });
      }
    })();
    return () => { cancelled = true; };
  }, [code]);

  // Our own copy of the photo lives on the API host, not on this one.
  const apiBase = (api.defaults.baseURL || '/api').replace(/\/+$/, '');
  const src = state.imageUrl || (state.storedImage ? `${apiBase}/p/${code}/image` : null);
  const showImage = src && !imageBroken;

  return (
    <div className="qr-page">
      <Helmet><title>{state.sku ? `${state.sku} · Profx` : 'Product · Profx'}</title></Helmet>

      <div className="qr-card">
        {state.status === 'loading' && <div className="qr-skeleton" />}

        {state.status === 'unknown' && (
          <div className="qr-message">
            <div className="qr-icon">🔍</div>
            <h1>We don’t know this sticker</h1>
            <p>The code <code>{code}</code> isn’t one of ours. Check the last few characters and try again.</p>
          </div>
        )}

        {state.status === 'error' && (
          <div className="qr-message">
            <div className="qr-icon">⚠️</div>
            <h1>Couldn’t load this</h1>
            <p>Something went wrong at our end. Try again in a moment.</p>
          </div>
        )}

        {state.status === 'ok' && (
          <>
            {showImage ? (
              <img className="qr-photo" src={src} alt={state.title || state.sku} onError={() => setImageBroken(true)} />
            ) : (
              <div className="qr-nophoto">
                <div className="qr-icon">📷</div>
                <p>{imageBroken ? 'That photo wouldn’t load.' : 'No photo for this one yet.'}</p>
              </div>
            )}
            <div className="qr-detail">
              <span className="qr-label">SKU</span>
              <h1>{state.sku}</h1>
              {state.title && <p className="qr-title">{state.title}</p>}
            </div>
          </>
        )}
      </div>

      <p className="qr-foot">Profx</p>
    </div>
  );
}
