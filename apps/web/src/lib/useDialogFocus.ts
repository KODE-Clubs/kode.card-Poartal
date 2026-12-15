import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/// Keyboard behaviour every modal dialog needs, in one place:
///  - focus moves into the dialog when it opens, and back to the button that opened it on close;
///  - Tab and Shift+Tab stay inside the dialog instead of wandering into the page behind it;
///  - the page behind does not scroll while the dialog is open.
/// Put the returned ref on the element that has role="dialog".
export function useDialogFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const items = () => dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null) : [];
    // Prefer the first form field over the close button, so typing can start straight away.
    const first = dialog?.querySelector<HTMLElement>('input:not([disabled]):not([type=hidden]),select,textarea') ?? items()[0] ?? dialog;
    first?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialog) return;
      const list = items();
      if (!list.length) { event.preventDefault(); return; }
      const head = list[0]!; const tail = list[list.length - 1]!;
      if (event.shiftKey && (document.activeElement === head || !dialog.contains(document.activeElement))) { event.preventDefault(); tail.focus(); }
      else if (!event.shiftKey && (document.activeElement === tail || !dialog.contains(document.activeElement))) { event.preventDefault(); head.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, []);
  return ref;
}
