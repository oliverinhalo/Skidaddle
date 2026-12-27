import {
  type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState,
  useSyncExternalStore,
} from 'react';
import { useBack } from '../back';
import { play } from '../fx';
import type { MapEngine } from '../map/engine';
import { Icon, type IconName } from './icons';

// ---- toasts ---------------------------------------------------------------------

export interface Toast {
  id: number;
  text: string;
  tone: 'plain' | 'hunter' | 'runner' | 'warn' | 'all';
  /** Somebody said it out loud. It can still grow, so screen readers are told of it only once it is whole. */
  said?: { who: string; size: 'big' | 'body' | 'small' };
  /** Only for people who listen to the screen. */
  unseen?: boolean;
}
let toasts: Toast[] = [];
let toastId = 0;
const toastSubs = new Set<() => void>();
const setToasts = (next: Toast[]) => {
  toasts = next;
  toastSubs.forEach((fn) => fn());
};

const lasting = (t: Toast) => t.said || t.unseen;
const ends = new Map<number, number>();
function show(next: Toast[], id: number, ms: number) {
  setToasts(next);
  clearTimeout(ends.get(id));
  ends.set(id, window.setTimeout(() => {
    ends.delete(id);
    setToasts(toasts.filter((t) => t.id !== id));
  }, ms));
}

export function toast(text: string, tone: Toast['tone'] = 'plain') {
  const id = ++toastId;
  const old = toasts.filter((t) => !lasting(t) && t.text !== text).slice(-1);
  show([...toasts.filter(lasting), ...old, { id, text, tone }], id, 4200);
}

/** What somebody says, with whatever is new of it on the end. Above the news, so that nothing moves it while it is being read. */
export function caption(line: number, text: string, tone: Toast['tone'], said: Toast['said'], ms: number) {
  const id = -line;
  const now: Toast = { id, text, tone, said };
  const others = toasts.filter((t) => t.said && t.id !== id);
  show(toasts.some((t) => t.id === id) ? toasts.map((t) => (t.id === id ? now : t)) : [...others.slice(-1), now, ...toasts.filter((t) => !t.said)], id, ms);
}

/** The words are on the screen in another place now. */
export const uncaption = (lines: number[]) => setToasts(toasts.filter((t) => !t.said || !lines.includes(-t.id)));

/** For people who listen to the screen, about something it shows in another way. */
export function announce(text: string) {
  const id = ++toastId;
  show([...toasts, { id, text, tone: 'plain', unseen: true }], id, 4200);
}

/** News of a game means nothing once you have left it. */
export const clearToasts = () => setToasts([]);
/** Nor does it once there is something else to look at, but somebody can still be talking. */
export const clearNews = () => setToasts(toasts.filter((t) => t.said));

let inPlace: ((problem: string) => void) | null = null;
/** For a screen that shows problems beside what caused them, so that they are not told as news as well. */
export function useProblems(show: (problem: string) => void) {
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => {
    const here = (problem: string) => latest.current(problem);
    inPlace = here;
    return () => void (inPlace === here && (inPlace = null));
  }, []);
}
export const tellProblem = (problem: string) => (inPlace ? inPlace(problem) : toast(problem, 'warn'));

export function Toasts() {
  const list = useSyncExternalStore((fn) => {
    toastSubs.add(fn);
    return () => void toastSubs.delete(fn);
  }, () => toasts);
  return (
    <div className="toasts" role="status" aria-live="polite">
      {list.map((t) => (t.unseen ? <div key={t.id} className="unseen">{t.text}</div> : t.said ? (
        <div key={t.id} className={`toast tone-${t.tone} said ${t.said.size}`} aria-hidden="true">
          <Icon name="mic" size={16} /><b>{t.said.who}</b><p><span>{t.text}</span></p>
        </div>
      ) : <div key={t.id} className={`toast tone-${t.tone}`}>{t.text}</div>))}
    </div>
  );
}

/** A clock whose digits roll as they change. Screen readers can look at it, but are not told every second. */
export function Digits({ label, children }: { label: string; children: string }) {
  return (
    <span className="digits" role="timer" aria-label={`${label} ${children}`}>
      {[...children].map((c, i) => <i key={`${children.length - i}${c}`} aria-hidden="true">{c}</i>)}
    </span>
  );
}

// ---- controls --------------------------------------------------------------------

export function Stepper({ label, value, shown, steps, onChange, disabled }: {
  label: string;
  value: number;
  shown: string;
  /** Sensible stops, so one tap is always a meaningful change. */
  steps: readonly number[];
  onChange: (v: number) => void;
  disabled?: boolean;
}) {
  const down = steps.findLast((s) => s < value);
  const up = steps.find((s) => s > value);
  const id = useId();
  const go = (v: number | undefined) => {
    if (v !== undefined) onChange(v);
  };
  return (
    <div className="row" role="group" aria-labelledby={id}>
      <span className="row-label" id={id}>{label}</span>
      <span className="stepper">
        <button type="button" aria-label={`Less: ${label}`} disabled={disabled || down === undefined} onClick={() => go(down)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" /></svg>
        </button>
        <output>{shown}</output>
        <button type="button" aria-label={`More: ${label}`} disabled={disabled || up === undefined} onClick={() => go(up)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M8 3v10" /></svg>
        </button>
      </span>
    </div>
  );
}

export function Toggle({ label, hint, value, onChange }: {
  label: string; hint?: string; value: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <label className="row">
      <span className="row-label">{label}{hint && <small>{hint}</small>}</span>
      <input type="checkbox" role="switch" className="switch" checked={value}
        onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function IconButton({ icon, label, onClick, className = '', turn }: {
  icon: IconName; label: string; onClick: () => void; className?: string; turn?: number;
}) {
  return (
    <button type="button" className={`icon-button ${className}`} aria-label={label} title={label} onClick={onClick}>
      <Icon name={icon} turn={turn} />
    </button>
  );
}

/** Only lifting the finger lets go. Somebody in a hurry presses while the sheet is still sliding up, and the button leaves their finger behind. */
export function HoldButton({ children, onHeld, className = '' }: {
  children: ReactNode; onHeld: () => void; className?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(0);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const start = () => {
    if (holding) return;
    setHolding(true);
    play('tap');
    timer.current = window.setTimeout(() => {
      stop();
      onHeld();
    }, 1000);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button type="button" className={`button hold ${holding ? 'holding' : ''} ${className}`}
      onPointerDown={(e) => {
        if (e.button) return;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* It had already gone. */ }
        start();
      }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !e.repeat && start()} onKeyUp={stop} onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}>
      <span>{children}</span>
    </button>
  );
}

/** Opens a dialog on top of everything, puts the keyboard and screen reader in it, and puts them back afterwards. */
export function useDialog(ref: RefObject<HTMLDialogElement | null>) {
  // A layout effect, because by the time others are tidied up the dialog has gone and cannot hand focus back.
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    // Somewhere to type if there is one, or the title, so that opening it reads out what it is.
    (d.querySelector<HTMLElement>('input') ?? d.querySelector<HTMLElement>('h2'))?.focus();
    return () => d.close();
  }, []);
}

export function Sheet({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  /** Where the press began. One that slides off a button or out of a text is not meant to close anything. */
  const pressed = useRef<{ on: Element; x: number; y: number; early: boolean } | null>(null);
  const id = useId();
  useDialog(ref);
  useBack(onClose);
  return (
    <dialog ref={ref} className={`sheet ${className}`} aria-labelledby={id}
      onCancel={(e) => { e.preventDefault(); if (e.target === ref.current) onClose(); }}
      onPointerDown={(e) => {
        const on = e.target as Element;
        pressed.current = { on, x: e.clientX, y: e.clientY, early: ref.current!.getAnimations().length > 0 };
      }}
      onClickCapture={(e) => {
        // While the sheet slides up, a button leaves the finger that pressed it, and the tap would go to whatever is there instead.
        const { on, x, y, early } = pressed.current ?? {};
        const meant = early && on!.closest<HTMLElement>('button, a');
        if (!meant || !e.detail || meant.contains(e.target as Node) || Math.hypot(e.clientX - x!, e.clientY - y!) > 12) return;
        e.stopPropagation();
        e.preventDefault();
        pressed.current = null;
        meant.click();
      }}
      onClick={(e) => e.target === ref.current && pressed.current?.on === ref.current && !pressed.current.early && onClose()}>
      <div className="sheet-body">
        <header>
          <h2 id={id} tabIndex={-1}>{title}</h2>
          <IconButton icon="close" label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
      <Toasts />
    </dialog>
  );
}

/** Not part of the first download. A lobby fetches it early, so that it is there when somebody asks for the code. */
export const loadQr = () => import('qr');

export function QrCode({ text }: { text: string }) {
  const [{ size, path }, setCode] = useState({ size: 1, path: '' });
  // Before the first paint if it is here already. If not, its white square keeps the place.
  useLayoutEffect(() => {
    let here = true;
    loadQr().then(({ encodeQR }) => {
      if (!here) return;
      const rows = encodeQR(text, 'raw', { ecc: 'medium', border: 3 });
      setCode({ size: rows.length, path: rows.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('') });
    }, () => here && toast('The code to scan did not load. Use the letters below it.', 'warn'));
    return () => void (here = false);
  }, [text]);
  return (
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="QR code to join this game" shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

// ---- layout ------------------------------------------------------------------------

export const wide = matchMedia('(min-width: 900px), (orientation: landscape) and (min-width: 600px)');

/** Tells the map which part of itself is hidden, and calls back when that changes. */
export function useClearance(map: MapEngine, panel: RefObject<HTMLElement | null>, top: number, after: () => void) {
  const latest = useRef(after);
  latest.current = after;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    let first = true;
    // Below the clock and battery on phones where the page goes under them.
    const inset = parseFloat(getComputedStyle(el.parentElement!).paddingTop) || 0;
    const measure = () => {
      const r = el.getBoundingClientRect();
      map.setPadding(
        wide.matches ? { left: r.right, top: 16 } : { bottom: Math.max(0, document.documentElement.clientHeight - r.top), top: inset + top },
      );
      if (first) latest.current();
      first = false;
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    measure();
    return () => watch.disconnect();
  }, [map, panel, top]);
}
