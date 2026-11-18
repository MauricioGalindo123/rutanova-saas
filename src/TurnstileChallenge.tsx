import { useEffect, useRef, useState } from 'react';

type TurnstileApi = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      'expired-callback': () => void;
      'error-callback': () => void;
      theme: 'light';
      action: string;
      'response-field': false;
    },
  ) => string;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}
let scriptReady: Promise<void> | undefined;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (scriptReady) return scriptReady;
  scriptReady = new Promise<void>((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>('script[data-rutanova-turnstile]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.dataset.rutanovaTurnstile = 'true';
      document.head.append(script);
    }
    script.addEventListener('load', () => resolve(), { once: true });
    script.addEventListener(
      'error',
      () => {
        scriptReady = undefined;
        script?.remove();
        reject(new Error('No se pudo cargar la verificación. Comprueba tu conexión y reintenta.'));
      },
      { once: true },
    );
  });
  return scriptReady;
}
export function TurnstileChallenge({
  siteKey,
  onToken,
  action = 'shipment',
}: {
  siteKey: string;
  onToken: (token: string) => void;
  action?: 'shipment' | 'registration';
}) {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let alive = true;
    let widget: string | undefined;
    onToken('');
    setError('');
    loadTurnstile()
      .then(() => {
        if (!alive || !container.current || !window.turnstile) return;
        widget = window.turnstile.render(container.current, {
          sitekey: siteKey,
          theme: 'light',
          action,
          // The callback supplies turnstileToken; avoid an extra field rejected by the API schema.
          'response-field': false,
          callback: (token) => {
            if (alive) onToken(token);
          },
          'expired-callback': () => {
            if (alive) onToken('');
          },
          'error-callback': () => {
            if (alive) {
              onToken('');
              setError('La verificación no pudo completarse. Reintenta.');
            }
          },
        });
      })
      .catch((error) => {
        if (alive) setError((error as Error).message);
      });
    return () => {
      alive = false;
      if (widget) window.turnstile?.remove(widget);
    };
  }, [siteKey, onToken, retry, action]);
  return (
    <div>
      <div ref={container} aria-label="Verificación contra registros automatizados" />
      {error && (
        <>
          <p className="v2-field-error" role="alert">
            {error}
          </p>
          <button
            type="button"
            className="text-link"
            onClick={() => setRetry((value) => value + 1)}
          >
            Reintentar verificación
          </button>
        </>
      )}
    </div>
  );
}
