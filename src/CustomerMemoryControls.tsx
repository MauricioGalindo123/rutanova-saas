import { useEffect, useRef, useState } from 'react';
import { api, json } from './lib/api';
import type { CustomerMemorySuggestion } from '../shared/customer-memory';
import { validBuyerWhatsApp } from '../shared/shipment-input';

export default function CustomerMemoryControls({
  slug,
  phone,
  disabled,
  onRecovered,
}: {
  slug: string;
  phone: string;
  disabled: boolean;
  onRecovered: (profile: CustomerMemorySuggestion, automatic?: boolean) => void;
}) {
  const recovered = useRef(onRecovered);
  const completed = useRef('');
  useEffect(() => {
    recovered.current = onRecovered;
  }, [onRecovered]);

  useEffect(() => {
    const key = slug + ':' + phone;
    if (completed.current !== key) completed.current = '';
    if (!slug || disabled || !validBuyerWhatsApp(phone) || completed.current === key) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await api<{ available: boolean; profile?: CustomerMemorySuggestion }>(
          '/api/public/' + encodeURIComponent(slug) + '/customer-memory',
          { method: 'POST', body: json({ phone }), cache: 'no-store', signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        completed.current = key;
        if (result.available && result.profile) recovered.current(result.profile, true);
      } catch {
        // A failed lookup must leave manual entry available.
      }
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [slug, phone, disabled]);
  return null;
}

export function CustomerMemoryPrivacyControls({
  slug,
  disabled,
}: {
  slug: string;
  disabled: boolean;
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
      setMessage('Datos guardados olvidados. Tus pedidos se conservan.');
    } catch {
      if (attempt === current.current)
        setMessage('No pudimos olvidar los datos. Inténtalo nuevamente.');
    } finally {
      if (attempt === current.current) setPending(false);
    }
  }
  return (
    <section className="form-stack" id="datos-guardados" aria-label="Preferencias guardadas">
      <p>Elimina de este dispositivo las preferencias autorizadas para este negocio.</p>
      <button
        type="button"
        className="button ghost small"
        disabled={disabled || pending}
        onClick={forget}
      >
        {pending ? 'Olvidando…' : 'Olvidar datos guardados'}
      </button>
      {message && <p role="status">{message}</p>}
    </section>
  );
}
