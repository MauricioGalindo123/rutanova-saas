import { useEffect, useState, type CSSProperties } from 'react';

/**
 * Barra de avance del formulario público. Solo mira el DOM del formulario (.pf-form):
 * cuenta los campos obligatorios visibles y cuántos ya son válidos. No toca su lógica.
 */
export function FormProgress() {
  const [state, setState] = useState({ done: 0, total: 0 });
  useEffect(() => {
    const update = (done: number, total: number) =>
      setState((prev) => (prev.done === done && prev.total === total ? prev : { done, total }));
    const measure = () => {
      const form = document.querySelector<HTMLFormElement>('.rn-public-form .pf-form');
      if (!form) return update(0, 0);
      const fields = Array.from(
        form.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
          'input[required]:not([type=hidden]):not([type=checkbox]), select[required], textarea[required]',
        ),
      ).filter((el) => el.offsetParent !== null);
      const radios = new Set(
        Array.from(form.querySelectorAll<HTMLInputElement>('input[type=radio][required]')).map(
          (r) => r.name,
        ),
      );
      const plain = fields.filter((el) => !(el instanceof HTMLInputElement && el.type === 'radio'));
      const done =
        // checkValidity() emits invalid events, which can focus other inputs while typing.
        plain.filter((el) => el.value.trim() !== '' && el.validity.valid).length +
        Array.from(radios).filter((name) =>
          form.querySelector(`input[type=radio][name="${CSS.escape(name)}"]:checked`),
        ).length;
      update(done, plain.length + radios.size);
    };
    measure();
    const observer = new MutationObserver(measure);
    const card = document.querySelector('.rn-public-form .public-card') ?? document.body;
    observer.observe(card, { childList: true, subtree: true });
    document.addEventListener('input', measure, true);
    document.addEventListener('change', measure, true);
    return () => {
      observer.disconnect();
      document.removeEventListener('input', measure, true);
      document.removeEventListener('change', measure, true);
    };
  }, []);
  if (!state.total) return null;
  const ratio = Math.min(1, state.done / state.total);
  const label =
    ratio >= 1 ? '¡Todo listo para enviar!' : ratio >= 0.5 ? 'Vas muy bien' : 'Empecemos';
  return (
    <div className="pf-progress" aria-hidden="true">
      <div className="pf-progress-text">
        <span>{label}</span>
        <strong>{Math.round(ratio * 100)}%</strong>
      </div>
      <div className="pf-progress-track">
        <i style={{ transform: `scaleX(${ratio})` }} />
      </div>
    </div>
  );
}

const colors = ['#F97316', '#FBBF24', '#111827', '#22C55E', '#FB923C', '#60A5FA'];

/** Lluvia de papel picado al registrar el envío (solo CSS, se respeta movimiento reducido). */
export function Confetti() {
  const [pieces] = useState(() =>
    Array.from({ length: 80 }, (_, i) => ({
      left: Math.random() * 100,
      delay: Math.random() * 0.9,
      top: -4 - Math.random() * 12,
      duration: 2.6 + Math.random() * 1.8,
      rotate: Math.random() * 360,
      drift: (Math.random() - 0.5) * 160,
      color: colors[i % colors.length],
      round: i % 3 === 0,
    })),
  );
  return (
    <div className="pf-confetti" aria-hidden="true">
      {pieces.map((p, i) => (
        <i
          key={i}
          className={p.round ? 'round' : ''}
          style={
            {
              left: p.left + '%',
              top: p.top + 'vh',
              background: p.color,
              animationDelay: p.delay + 's',
              animationDuration: p.duration + 's',
              '--r': p.rotate + 'deg',
              '--x': p.drift + 'px',
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
