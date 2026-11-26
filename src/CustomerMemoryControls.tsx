import { useEffect, useRef, useState } from 'react';
import { api, json } from './lib/api';
import type { CustomerMemorySuggestion } from '../shared/customer-memory';
import { validBuyerWhatsApp } from '../shared/shipment-input';

export default function CustomerMemoryControls({
  slug,
  phone,
  disabled,
  resetKey,
  onRecovered,
}: {
  slug: string;
  phone: string;
  disabled: boolean;
  resetKey: number;
  onRecovered: (profile: CustomerMemorySuggestion, automatic?: boolean) => void;
}) {
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState('');
  const current = useRef(0),
    request = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastAutomatic = useRef(''),
    previousReset = useRef(resetKey),
    recovered = useRef(onRecovered);
  useEffect(() => {
    recovered.current = onRecovered;
  }, [onRecovered]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      current.current++;
      request.current?.abort();
    },
    [],
  );
  const number = phone.replace(/\D/g, '').replace(/^51(?=9\d{8}$)/, '');
  const key = slug + ':' + number,
    ready = Boolean(slug) && validBuyerWhatsApp(number);
  async function recover(automatic = false) {
    if (!ready || disabled || (!automatic && pending)) return;
    clearTimeout(timer.current);
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const attempt = ++current.current;
    lastAutomatic.current = key;
    setPending(true);
    setMessage('');
    try {
      const result = await api<{ available: boolean; profile?: CustomerMemorySuggestion }>(
        '/api/public/' + encodeURIComponent(slug) + '/customer-memory',
        {
          method: 'POST',
          body: json({ phone: number }),
          cache: 'no-store',
          signal: controller.signal,
        },
      );
      if (attempt !== current.current || controller.signal.aborted) return;
      if (result.available && result.profile) {
        recovered.current(result.profile, automatic);
        setMessage('Datos completados. Revisa que estén correctos.');
      }
    } catch {
      // Optional recognition must never block or erase a manually completed form.
      if (!automatic && attempt === current.current && !controller.signal.aborted)
        setMessage('Puedes completar tus datos normalmente.');
    } finally {
      if (attempt === current.current) setPending(false);
    }
  }
  useEffect(() => {
    current.current++;
    request.current?.abort();
    setPending(false);
    setMessage('');
    if (previousReset.current !== resetKey) {
      previousReset.current = resetKey;
      lastAutomatic.current = key;
      return;
    }
    if (lastAutomatic.current !== key) lastAutomatic.current = '';
    if (!ready || disabled || lastAutomatic.current === key) return;
    timer.current = setTimeout(() => {
      void recover(true);
    }, 500);
    return () => {
      clearTimeout(timer.current);
      current.current++;
      request.current?.abort();
    };
  }, [key, disabled, resetKey]);
  if (!ready) return null;
  return (
    <div className="pf-customer-memory">
      <button
        type="button"
        className="button secondary small"
        disabled={disabled || pending}
        onClick={() => void recover()}
      >
        {pending ? 'Comprobando…' : 'Usar mis datos guardados'}
      </button>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

export function CustomerMemoryPrivacyControls({
  slug,
  disabled,
  onForgot,
}: {
  slug: string;
  disabled: boolean;
  onForgot: () => void;
}) {
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState('');
  const current = useRef(0);
  useEffect(
    () => () => {
      current.current++;
    },
    [slug],
  );
  async function forget() {
    if (disabled || pending) return;
    setPending(true);
    setMessage('');
    const attempt = ++current.current;
    try {
      await api('/api/public/' + encodeURIComponent(slug) + '/customer-memory', {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (attempt !== current.current) return;
      onForgot();
      setMessage('Datos guardados olvidados. Tus pedidos se conservan.');
    } catch {
      if (attempt === current.current)
        setMessage('No pudimos olvidar los datos. Inténtalo nuevamente.');
    } finally {
      if (attempt === current.current) setPending(false);
    }
  }
  return (
    <details className="public-help">
      <summary>Privacidad de mis datos guardados</summary>
      <button
        type="button"
        className="button ghost small"
        disabled={disabled || pending}
        onClick={forget}
      >
        {pending ? 'Olvidando…' : 'Olvidar datos guardados'}
      </button>
      {message && <p role="status">{message}</p>}
    </details>
  );
}
