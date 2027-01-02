import { useEffect, useRef } from 'react';

const isMac = /Mac|iP(hone|ad|od)/.test(navigator.platform);
/** As it is written on the keyboard in front of them. */
export const UNDO_KEY = isMac ? '⌘Z' : 'Ctrl Z';

/** Whether a key pressed there already means something: a letter in a field, or Space on a button. */
const taken = (on: Element, key: string) =>
  !!on.closest('input:not([type="range"], [type="checkbox"]), textarea, select') || (key === ' ' && !!on.closest('button, a, input'))
  || (key.startsWith('Arrow') && !!on.closest('input'));

/**
 * For people who host from a computer. `key` is as browsers call it, and with `mod` it takes Ctrl or ⌘ too. A dialog has
 * the keyboard to itself, so what is under it hears nothing. `inside` is for what is in one.
 */
export function useKey(key: string, go: () => void, { mod = false, on = true, inside = false } = {}) {
  const latest = useRef(go);
  latest.current = go;
  useEffect(() => {
    if (!on) return;
    const pressed = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.key.toLowerCase() !== key.toLowerCase() || (e.ctrlKey || e.metaKey) !== mod || e.altKey || e.shiftKey) return;
      if (taken(e.target as Element, e.key) || (!inside && document.querySelector('dialog[open]'))) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener('keydown', pressed);
    return () => window.removeEventListener('keydown', pressed);
  }, [key, mod, on, inside]);
}
