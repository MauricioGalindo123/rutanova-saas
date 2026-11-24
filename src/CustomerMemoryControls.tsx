import { useEffect, useRef, useState } from 'react';
import { api, json } from './lib/api';
import type { CustomerMemorySuggestion } from '../shared/customer-memory';
import { validBuyerWhatsApp } from '../shared/shipment-input';

export default function CustomerMemoryControls({
  slug,
  phone,
  disabled,
  remember,
  onRemember,
  onRecovered,
  onForgot,
}: {
  slug: string;
  phone: string;
  disabled: boolean;
  remember: boolean;
  onRemember: (value: boolean) => void;
  onRecovered: (profile: CustomerMemorySuggestion) => void;
  onForgot: () => void;
}) {
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState('');
  const current = useRef(0);
  useEffect(() => {
    current.current++;
    setPending(false);
    setMessage('');
  }, [slug, phone]);
  useEffect(
    () => () => {
      current.current++;
    },
    [],
  );
  const ready = validBuyerWhatsApp(phone);
  async function recover() {
    if (!ready || pending || disabled) return;
    const attempt = ++current.current;
    setPending(true);
    setMessage('');
    try {
      const result = await api<{ available: boolean; profile?: CustomerMemorySuggestion }>(
        '/api/public/' + encodeURIComponent(slug) + '/customer-memory',
        { method: 'POST', body: json({ phone }), cache: 'no-store' },
      );
      if (attempt !== current.current) return;
      if (result.available && result.profile) {
        onRecovered(result.profile);
        setMessage('Datos recuperados. Revisa y corrige lo necesario antes de agendar.');
      } else
        setMessage(
          'No hay datos autorizados para este número en este dispositivo. Puedes completar el formulario normalmente.',
        );
    } catch (error) {
      if (attempt === current.current) setMessage((error as Error).message);
    } finally {
      if (attempt === current.current) setPending(false);
    }
  }
  async function forget() {
    if (pending || disabled) return;
    const attempt = ++current.current;
    setPending(true);
    setMessage('');
    try {
      await api('/api/public/' + encodeURIComponent(slug) + '/customer-memory', {
        method: 'DELETE',
        cache: 'no-store',
      });
      if (attempt === current.current) {
        onForgot();
        onRemember(false);
        setMessage('Se olvidaron las preferencias de este negocio en este dispositivo.');
      }
    } catch (error) {
      if (attempt === current.current) setMessage((error as Error).message);
    } finally {
      if (attempt === current.current) setPending(false);
    }
  }
  return (
    <div className="pf-customer-memory">
      <div className="button-row">
        <button
          type="button"
          className="button secondary small"
          disabled={!ready || disabled || pending}
          onClick={recover}
        >
          {pending ? 'Comprobando…' : 'Usar mis datos guardados'}
        </button>
        <button
          type="button"
          className="button ghost small"
          disabled={disabled || pending}
          onClick={forget}
        >
          Olvidar datos guardados
        </button>
      </div>
      <label className="check-label">
        <input
          type="checkbox"
          checked={remember}
          disabled={disabled || pending}
          onChange={(event) => onRemember(event.target.checked)}
        />
        <span>Recordar mis datos para este negocio en este dispositivo.</span>
      </label>
      <small>
        No lo actives en un equipo compartido. El permiso dura 30 días; no recordamos DNI ni
        documentos. En otro dispositivo completarás tus datos nuevamente.
      </small>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
