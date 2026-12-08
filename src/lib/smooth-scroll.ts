import { useEffect, useState } from 'react';
import Lenis from 'lenis';

/**
 * Scroll suave (Lenis) para páginas de marketing, con:
 * - progreso de lectura en la variable CSS --rn-scroll (0 a 1) del <html>,
 * - parallax en elementos con data-parallax="factor",
 * - anclas internas (#seccion) con desplazamiento suave y compensación de la cabecera.
 * Con movimiento reducido no se activa Lenis y el navegador desplaza normal.
 */
export function useSmoothScroll() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const parallax = Array.from(document.querySelectorAll<HTMLElement>('[data-parallax]'));
    const update = (y: number) => {
      const max = Math.max(1, root.scrollHeight - window.innerHeight);
      root.style.setProperty('--rn-scroll', String(Math.min(1, y / max)));
      setScrolled(y > 24);
      if (reduced) return;
      // En celular el mapa del hero queda pegado al texto: sin parallax.
      const narrow = window.innerWidth < 900;
      for (const el of parallax) {
        if (narrow) {
          el.style.transform = '';
          continue;
        }
        const factor = Number(el.dataset.parallax) || 0.1;
        el.style.transform = `translate3d(0, ${(y * factor).toFixed(1)}px, 0)`;
      }
    };
    if (reduced) {
      const onScroll = () => update(window.scrollY);
      window.addEventListener('scroll', onScroll, { passive: true });
      update(window.scrollY);
      return () => window.removeEventListener('scroll', onScroll);
    }
    const lenis = new Lenis({ duration: 1.15, smoothWheel: true, wheelMultiplier: 0.95 });
    root.classList.add('rn-smooth');
    lenis.on('scroll', ({ scroll }: { scroll: number }) => update(scroll));
    let frame = requestAnimationFrame(function raf(time) {
      lenis.raf(time);
      frame = requestAnimationFrame(raf);
    });
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a[href^="#"]');
      const hash = link?.getAttribute('href');
      if (!hash || hash.length < 2) return;
      const target = document.querySelector<HTMLElement>(hash);
      if (!target) return;
      event.preventDefault();
      lenis.scrollTo(target, { offset: -84 });
      history.replaceState(null, '', hash);
    };
    document.addEventListener('click', onClick);
    update(window.scrollY);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click', onClick);
      root.classList.remove('rn-smooth');
      lenis.destroy();
    };
  }, []);
  return scrolled;
}
