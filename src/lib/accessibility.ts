import { useEffect, useRef, useState, type RefObject } from 'react';

const focusableSelector =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function useFocusScope(
  scope: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape: () => void,
) {
  const escape = useRef(onEscape);
  useEffect(() => {
    escape.current = onEscape;
  }, [onEscape]);
  useEffect(() => {
    const container = scope.current;
    if (!active || !container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const changed: { element: HTMLElement; inert: boolean }[] = [];
    let branch: HTMLElement = container;
    while (branch.parentElement) {
      for (const element of Array.from(branch.parentElement.children)) {
        if (
          element instanceof HTMLElement &&
          element !== branch &&
          !element.hasAttribute('data-focus-dismiss')
        ) {
          changed.push({ element, inert: element.inert });
          element.inert = true;
        }
      }
      branch = branch.parentElement;
      if (branch === document.body) break;
    }
    const targets = () =>
      Array.from(container.querySelectorAll<HTMLElement>(focusableSelector)).filter(
        (element) => element.getClientRects().length && !element.closest('[inert]'),
      );
    const focusFirst = () => (targets()[0] || container).focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = requestAnimationFrame(focusFirst);
    const keydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        escape.current();
      } else if (event.key === 'Tab') {
        const items = targets();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first) {
          event.preventDefault();
          container.focus();
          return;
        }
        if (
          event.shiftKey &&
          (document.activeElement === first || !container.contains(document.activeElement))
        ) {
          event.preventDefault();
          last.focus();
        } else if (
          !event.shiftKey &&
          (document.activeElement === last || !container.contains(document.activeElement))
        ) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const focusin = (event: FocusEvent) => {
      if (!container.contains(event.target as Node)) focusFirst();
    };
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', focusin, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', focusin, true);
      changed.forEach(({ element, inert }) => {
        element.inert = inert;
      });
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus();
    };
  }, [scope, active]);
}

export function useMobileMenu() {
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 700px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 700px)');
    const update = () => setMobile(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return mobile;
}
