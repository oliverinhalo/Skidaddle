import {
  type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState,
  useSyncExternalStore,
} from 'react';
import { useBack } from '../back';
import { play } from '../fx';
import type { MapEngine } from '../map/engine';
import { Icon, type IconName } from './icons';
import { calm, letGo, springy, wide } from './motion';
import { type Choice, setTheme, useKeptDark, useThemeChoice } from './theme';

export * from './motion';

/**
 * For the heading of a screen that takes the place of another. Whatever had the focus went with the old one, so without
 * this a keyboard starts again at the top of the page, and a screen reader says nothing.
 */
export const arrive = (heading: HTMLElement | null) => {
  if (heading && document.activeElement === document.body) heading.focus({ preventScroll: true });
};

// ---- toasts ---------------------------------------------------------------------

export interface Toast {
  id: number;
  text: string;
  tone: 'plain' | 'hunter' | 'runner' | 'warn' | 'all';
  /** Somebody said it out loud. It can still grow, so screen readers are told of it only once it is whole. */
  said?: { who: string; size: 'big' | 'body' | 'small' };
  /** Only for people who listen to the screen. */
  unseen?: boolean;
  /** Takes back what it says. */
  undo?: () => void;
  /** On its way out. */
  leaves?: boolean;
}
let toasts: Toast[] = [];
let toastId = 0;
const toastSubs = new Set<() => void>();
const setToasts = (next: Toast[]) => {
  toasts = next;
  toastSubs.forEach((fn) => fn());
};

/** As long as `leave` in kit.css. */
const LEAVING = 160;
/** Long enough to read it, be startled and find the button. */
const REGRET = 7000;
const lasting = (t: Toast) => t.said || t.unseen || t.undo;
const ends = new Map<number, number>();
function show(next: Toast[], id: number, ms: number) {
  setToasts(next);
  clearTimeout(ends.get(id));
  ends.set(id, window.setTimeout(() => end(id), ms));
}
function end(id: number) {
  clearTimeout(ends.get(id));
  setToasts(toasts.map((t) => (t.id === id ? { ...t, leaves: true } : t)));
  ends.set(id, window.setTimeout(() => {
    ends.delete(id);
    setToasts(toasts.filter((t) => t.id !== id));
  }, LEAVING));
}

export function toast(text: string, tone: Toast['tone'] = 'plain') {
  const id = ++toastId;
  const old = toasts.filter((t) => !lasting(t) && t.text !== text).slice(-1);
  show([...toasts.filter(lasting), ...old, { id, text, tone }], id, 4200);
}

/** Something is gone, and a slip of the thumb can have it back. That is quicker than asking everybody first whether they are sure. */
export function undoable(text: string, undo: () => void) {
  const id = ++toastId;
  // Only the last thing can be taken back.
  show([...toasts.filter((t) => t.said || t.unseen), { id, text, tone: 'plain', undo }], id, REGRET);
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
  const box = useRef<HTMLDivElement>(null);
  const tops = useRef(new Map<Element, number>());
  // When one goes, the ones under it move up into its place.
  useLayoutEffect(() => {
    const now = new Map([...box.current!.children].map((it) => [it, (it as HTMLElement).offsetTop]));
    for (const [it, top] of now) {
      const was = tops.current.get(it) ?? top;
      if (was !== top && !calm.matches) it.animate([{ translate: `0 ${was - top}px` }, { translate: '0 0' }], springy());
    }
    tops.current = now;
  }, [list]);
  return (
    <div ref={box} className="toasts" role="status" aria-live="polite">
      {list.map((t) => (t.unseen ? <div key={t.id} className="unseen">{t.text}</div> : t.said ? (
        <div key={t.id} className={`toast tone-${t.tone} said ${t.said.size} ${t.leaves ? 'leaves' : ''}`} aria-hidden="true">
          <Icon name="mic" size={16} /><b>{t.said.who}</b><p><span>{t.text}</span></p>
        </div>
      ) : (
        <div key={t.id} className={`toast tone-${t.tone} ${t.undo ? 'undoable' : ''} ${t.leaves ? 'leaves' : ''}`}>
          {t.text}
          {t.undo && <button type="button" aria-label={`Undo: ${t.text}`} disabled={t.leaves} onClick={() => { t.undo!(); end(t.id); }}>Undo</button>}
        </div>
      )))}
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
  /** Which way it went last, because the new number comes from there. */
  const turn = useRef({ value, way: '' });
  if (turn.current.value !== value) turn.current = { value, way: value > turn.current.value ? 'up' : 'down' };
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
        <output><span key={shown} className={turn.current.way}>{shown}</span></output>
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
    <div className="segmented" role="group" aria-label={label}
      style={{ '--of': options.length, '--at': options.findIndex((o) => o.value === value) } as CSSProperties}>
      <i />
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** The colours of the whole app. Left alone, they follow the phone, and how dark it is where the game is. */
export function Colours() {
  const kept = useKeptDark();
  return (
    <div className="row stack">
      <span className="row-label">Colours{kept && <small>Always dark while you hide</small>}</span>
      <Segmented<Choice> label="Colours" value={useThemeChoice()} onChange={setTheme}
        options={[{ value: 'auto', label: 'Automatic' }, { value: 'day', label: 'Day' }, { value: 'night', label: 'Night' }]} />
    </div>
  );
}

/** The key that does the same. Only where there is a mouse, because then there is a keyboard. */
export const Key = ({ children }: { children: string }) => <kbd aria-hidden="true">{children}</kbd>;

export function IconButton({ icon, label, onClick, className = '', turn, size, keyName }: {
  icon: IconName; label: string; onClick: () => void; className?: string; turn?: number; size?: number; keyName?: string;
}) {
  // One picture makes way for another, but the first one is simply there.
  const shown = useRef({ icon, swaps: 0 });
  if (shown.current.icon !== icon) shown.current = { icon, swaps: shown.current.swaps + 1 };
  const { swaps } = shown.current;
  return (
    <button type="button" className={`icon-button ${swaps ? 'swapped' : ''} ${className}`} aria-label={label} title={keyName ? `${label} (${keyName})` : label} onClick={onClick}>
      <Icon key={swaps} name={icon} turn={turn} size={size} />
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
    // It is still below the screen, and an iPhone would push the whole page up to look for it.
    (d.querySelector<HTMLElement>('input') ?? d.querySelector<HTMLElement>('h2'))?.focus({ preventScroll: true });
    return () => d.close();
  }, []);
}

let roomy = 0;
/** Lifts sheets clear of the keyboard on iPhones, which lay it over the page, and keeps what is typed in sight. */
function useKeyboardRoom() {
  useLayoutEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const root = document.documentElement;
    const fit = () => {
      // Zooming in on the page makes the view smaller too, and is not a keyboard.
      const keys = Math.max(0, Math.round(root.clientHeight - view.height * view.scale - (view.scale > 1.01 ? 0 : view.offsetTop)));
      root.style.setProperty('--keys', `${keys}px`);
      const on = document.activeElement;
      const body = keys > 0 && on?.matches('input, textarea') && on.closest('.sheet-body');
      if (body) body.scrollTop += Math.max(0, on!.getBoundingClientRect().bottom + 16 - body.getBoundingClientRect().bottom);
    };
    for (const type of ['resize', 'scroll']) view.addEventListener(type, fit);
    roomy++;
    fit();
    return () => {
      for (const type of ['resize', 'scroll']) view.removeEventListener(type, fit);
      if (!--roomy) root.style.removeProperty('--keys');
    };
  }, []);
}

/**
 * Pulls a sheet down with a finger, by its top, or by anywhere on it that is not further down than it can scroll.
 * Let go of it low enough, or with enough of a flick, and it closes.
 */
function usePull(ref: RefObject<HTMLDialogElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const d = ref.current!;
    let from: { x: number; y: number; pulls: boolean } | null = null;
    let [at, was, when, speed, caught] = [0, 0, 0, 0, 0];
    /** Something here has been scrolled down, so a finger going down scrolls it back up. */
    const scrolled = (el: Element | null): boolean => !!el && el !== d && (el.scrollTop > 0 || scrolled(el.parentElement));
    const start = (on: Element, x: number, y: number) => {
      from = wide.matches || on.closest('input, textarea, .hold') || scrolled(on) ? null : { x, y, pulls: false };
      [at, speed] = [0, 0];
    };
    /** Says whether the finger moves the sheet, and nothing else should follow it. */
    const move = (x: number, y: number, t: number) => {
      if (!from) return false;
      const [across, down] = [Math.abs(x - from.x), y - from.y];
      if (!from.pulls) {
        if (Math.max(across, Math.abs(down)) < 6) return false;
        if (down < across) {
          from = null;
          return false;
        }
        // It may still be on its way up, or back. Then the finger takes it from where it is.
        caught = new DOMMatrix(getComputedStyle(d).transform).m42;
        for (const moving of d.getAnimations()) moving.cancel();
        from = { x, y: y - caught, pulls: true };
        [was, when] = [y, t];
      }
      at = y - from.y;
      // It gives a little the other way too.
      if (at < 0) at = -Math.sqrt(-at);
      if (t > when) speed = 0.6 * ((y - was) / (t - when)) + 0.4 * speed;
      [was, when] = [y, t];
      d.style.transform = `translateY(${at}px)`;
      return true;
    };
    const end = (t: number) => {
      const pulled = from?.pulls;
      from = null;
      if (!pulled) return;
      // A finger that stopped before it let go did not flick.
      const flick = t - when > 90 ? 0 : speed * 160;
      if (at > 0 && at - caught + flick > Math.min(220, d.offsetHeight * 0.4)) {
        thrown = flick && speed;
        return close.current();
      }
      d.style.transform = '';
      if (!calm.matches) d.animate(...letGo(at, flick && speed, (y) => ({ transform: `translateY(${y}px)` })));
    };
    const touchStart = (e: TouchEvent) => (e.touches.length === 1 ? start(e.target as Element, e.touches[0].clientX, e.touches[0].clientY) : end(e.timeStamp));
    const touchMove = (e: TouchEvent) => {
      // Once a browser scrolls, it goes on scrolling.
      if (from && !from.pulls && !e.cancelable) from = null;
      if (move(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp) && e.cancelable) e.preventDefault();
    };
    const lift = (e: Event) => end(e.timeStamp);
    const mouseDown = (e: PointerEvent) => {
      const on = e.target as Element;
      if (e.pointerType === 'touch' || e.button || !on.closest('header') || on.closest('button')) return;
      start(on, e.clientX, e.clientY);
      const slide = (e: PointerEvent) => move(e.clientX, e.clientY, e.timeStamp);
      window.addEventListener('pointermove', slide);
      window.addEventListener('pointerup', (e) => {
        window.removeEventListener('pointermove', slide);
        end(e.timeStamp);
      }, { once: true });
    };
    d.addEventListener('touchstart', touchStart, { passive: true });
    d.addEventListener('touchmove', touchMove, { passive: false });
    d.addEventListener('touchend', lift);
    d.addEventListener('touchcancel', lift);
    d.addEventListener('pointerdown', mouseDown);
    return () => {
      d.removeEventListener('touchstart', touchStart);
      d.removeEventListener('touchmove', touchMove);
      d.removeEventListener('touchend', lift);
      d.removeEventListener('touchcancel', lift);
      d.removeEventListener('pointerdown', mouseDown);
    };
  }, []);
}

/** How much of a sheet goes down while a finger only looks at what is behind it. */
const PEEK = 0.3;
/** Going back in the app starts with the finger, and can still be called off. `by` is from 0 to 1, or null for that. */
function lean(d: HTMLDialogElement, by: number | null) {
  if (calm.matches) return;
  const far = d.offsetHeight * PEEK;
  const at = new DOMMatrix(getComputedStyle(d).transform);
  const how = (by: number) => (wide.matches ? `scale(${1 - 0.06 * by})` : `translateY(${far * by}px)`);
  if (by !== null) {
    for (const moving of d.getAnimations()) moving.cancel();
    d.style.transform = how(by);
    return;
  }
  d.style.transform = '';
  d.animate(...letGo(wide.matches ? (1 - at.a) / 0.06 : at.m42 / far, 0, (by) => ({ transform: how(by) })));
}

/** How fast the finger was going that threw the sheet away, in pixels a millisecond. */
let thrown = 0;

/**
 * A closed sheet is gone at once, so that nobody waits for it before the next tap. What is seen sliding away is a picture
 * of it, which can do nothing.
 */
function slideAway(d: HTMLDialogElement) {
  const body = d.querySelector('.sheet-body');
  const speed = thrown;
  thrown = 0;
  if (calm.matches || !body) return;
  const { left, top, width, height } = d.getBoundingClientRect();
  const gone = document.createElement('div');
  const dim = document.createElement('div');
  gone.className = `${d.className} sheet-gone`;
  dim.className = 'sheet-dim';
  for (const it of [gone, dim]) {
    it.inert = true;
    it.setAttribute('aria-hidden', 'true');
  }
  const copy = body.cloneNode(true) as Element;
  for (const it of copy.querySelectorAll('[id]')) it.removeAttribute('id');
  gone.append(copy);
  Object.assign(gone.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  document.body.append(dim, gone);
  copy.scrollTop = body.scrollTop;
  const far = innerHeight - top;
  // By itself it starts slowly. Thrown, it goes on as fast as it was thrown.
  const how = { fill: 'forwards', ...(speed > far / 480 && !wide.matches ? { duration: Math.max(110, Math.min(240, far / speed)), easing: 'linear' } : { duration: 240, easing: 'cubic-bezier(0.4, 0, 0.9, 0.6)' }) } as const;
  dim.animate([{ opacity: 1 }, { opacity: 0 }], how);
  gone.animate(wide.matches ? [{}, { opacity: 0, transform: 'scale(0.97)' }] : [{}, { transform: `translateY(${far}px)` }], how)
    .finished.catch(() => {}).then(() => {
      dim.remove();
      gone.remove();
    });
}

export function Sheet({ title, onClose, children, className = '' }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  /** Where the press began. One that slides off a button or out of a text is not meant to close anything. */
  const pressed = useRef<{ on: Element; x: number; y: number; early: boolean } | null>(null);
  const id = useId();
  useLayoutEffect(() => {
    const d = ref.current!;
    return () => slideAway(d);
  }, []);
  useDialog(ref);
  useBack(onClose, true, (by) => lean(ref.current!, by));
  usePull(ref, onClose);
  useKeyboardRoom();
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
          <IconButton icon="close" size={16} label="Close" onClick={onClose} />
        </header>
        {children}
      </div>
      <Toasts />
    </dialog>
  );
}

/** Not part of the first download. A lobby fetches it early, so that it is there when somebody asks for the code. */
export const loadQr = () => import('qr');

export function QrCode({ text, label = 'QR code to join this game' }: { text: string; label?: string }) {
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
    <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

// ---- layout ------------------------------------------------------------------------

/** Tells the map which part of itself is hidden, and calls back when that changes. */
export function useClearance(map: MapEngine, panel: RefObject<HTMLElement | null>, top: number, after: () => void) {
  const latest = useRef(after);
  latest.current = after;
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    let first = true;
    // Below the clock and battery on phones where the page goes under them.
    const inset = parseFloat(getComputedStyle(el.closest('.game')!).paddingTop) || 0;
    const tall = el.closest<HTMLElement>('.tall');
    const measure = () => {
      // A card that comes up over the map goes back, so where it rests is what counts.
      if (tall?.matches('[data-up], [data-moves]') && !wide.matches) return;
      // And so does one that has only just come, wherever it is on its way.
      const { top: y, right } = tall ? { top: tall.offsetTop, right: tall.offsetLeft + tall.offsetWidth } : el.getBoundingClientRect();
      map.setPadding(wide.matches ? { left: right, top: 16 } : { bottom: Math.max(0, document.documentElement.clientHeight - y), top: inset + top });
      if (first) latest.current();
      first = false;
    };
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    tall?.addEventListener('rest', measure);
    measure();
    return () => {
      watch.disconnect();
      tall?.removeEventListener('rest', measure);
    };
  }, [map, panel, top]);
}

/**
 * The card of the lobby and the results. It rests half way up the screen, and comes up over the map when it is pulled,
 * flicked or scrolled, or by its handle. Then it scrolls like any other list, and from its top it can be pulled down again.
 *
 * It is no bigger than what is seen of it. It used to reach over the map and let touches through there, but iPhones do not
 * scroll anything that lets touches through.
 */
export function TallCard({ className, leaf, lower, children }: {
  className: string; leaf: RefObject<HTMLDivElement | null>; lower?: RefObject<(() => void) | null>; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [up, setUp] = useState(false);
  const settle = useRef<(to: boolean) => void>(() => {});
  useLayoutEffect(() => {
    const card = ref.current!;
    let from: { x: number; y: number; pulls: boolean; top: number; high: number; low: number } | null = null;
    let [at, was, when, speed] = [0, 0, 0, 0];
    let slide: Animation | undefined;
    const isUp = () => card.hasAttribute('data-up');
    /** Where it is when it is up, or at rest. */
    const place = (to: boolean) => {
      const had = isUp();
      card.toggleAttribute('data-up', to);
      const top = card.offsetTop;
      card.toggleAttribute('data-up', had);
      return top;
    };
    const go = (to: boolean, speed?: number) => {
      const start = card.offsetTop;
      slide?.cancel();
      card.style.top = '';
      card.toggleAttribute('data-up', to);
      card.setAttribute('data-moves', '');
      setUp(to);
      if (!to) card.scrollTo({ top: 0, behavior: 'instant' });
      const end = card.offsetTop;
      const done = () => {
        card.removeAttribute('data-moves');
        if (!to) card.dispatchEvent(new Event('rest'));
      };
      if (calm.matches || wide.matches || start === end) return done();
      slide = speed === undefined ? card.animate([{ top: `${start}px` }, { top: `${end}px` }], springy())
        : card.animate(...letGo(start - end, speed, (y) => ({ top: `${end + y}px` })));
      slide.finished.then(done, () => {});
    };
    settle.current = go;
    if (lower) lower.current = () => go(false);

    const start = (e: TouchEvent) => {
      if (e.touches.length > 1) return end(e);
      const on = e.target as Element;
      const { clientX: x, clientY: y } = e.touches[0];
      from = wide.matches || on.closest('input:not([type="checkbox"]), textarea, .hold') ? null : { x, y, pulls: false, top: 0, high: 0, low: 0 };
      speed = 0;
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const { clientX: x, clientY: y } = e.touches[0];
      if (!from.pulls) {
        const [across, down] = [Math.abs(x - from.x), y - from.y];
        if (Math.max(across, Math.abs(down)) < 6) return;
        // Sideways is for lists that go sideways. Once it is up it scrolls, unless it is pulled down from its top.
        if (Math.abs(down) < across || !e.cancelable || (isUp() && (down < 0 || card.scrollTop > 0))) {
          from = null;
          return;
        }
        const top = card.offsetTop;
        slide?.cancel();
        from = { x, y, pulls: true, top, high: place(true), low: place(false) };
        card.setAttribute('data-moves', '');
        [was, when] = [y, e.timeStamp];
      }
      e.preventDefault();
      at = from.top + y - from.y;
      // It gives a little past either end.
      if (at < from.high) at = from.high - Math.sqrt(from.high - at);
      if (at > from.low) at = from.low + Math.sqrt(at - from.low);
      if (e.timeStamp > when) speed = 0.6 * ((y - was) / (e.timeStamp - when)) + 0.4 * speed;
      [was, when] = [y, e.timeStamp];
      card.style.top = `${at}px`;
    };
    const end = (e: TouchEvent) => {
      const pulled = from?.pulls ? from : null;
      from = null;
      if (!pulled) {
        // Where the browser took the finger first, and let the list bounce at its top.
        if (isUp() && !wide.matches && card.scrollTop < -40) go(false);
        return;
      }
      // A finger that stopped before it let go did not flick. A third of the way is enough to mean it.
      if (e.timeStamp - when > 90) speed = 0;
      go(at + speed * 160 < pulled.low - (pulled.low - pulled.high) * (isUp() ? 2 / 3 : 1 / 3), speed);
    };
    /** By keys, a screen reader, or to show something in it. */
    const scroll = () => {
      if (card.scrollTop > 0 && !isUp() && !from?.pulls && !wide.matches) go(true);
    };
    const wheel = (e: WheelEvent) => {
      if (wide.matches || e.ctrlKey || !(isUp() ? e.deltaY < 0 && card.scrollTop <= 0 : e.deltaY > 0)) return;
      e.preventDefault();
      go(!isUp());
    };
    card.addEventListener('touchstart', start, { passive: true });
    card.addEventListener('touchmove', move, { passive: false });
    card.addEventListener('touchend', end);
    card.addEventListener('touchcancel', end);
    card.addEventListener('scroll', scroll, { passive: true });
    card.addEventListener('wheel', wheel, { passive: false });
    return () => {
      slide?.cancel();
      card.removeEventListener('touchstart', start);
      card.removeEventListener('touchmove', move);
      card.removeEventListener('touchend', end);
      card.removeEventListener('touchcancel', end);
      card.removeEventListener('scroll', scroll);
      card.removeEventListener('wheel', wheel);
    };
  }, []);
  return (
    <div ref={ref} className={`panel tall ${className}`}>
      <div ref={leaf} className="leaf">
        <button type="button" className="handle-bar" aria-expanded={up} aria-label={up ? 'Show the map' : 'Show all of this'} onClick={() => settle.current(!up)} />
        {children}
      </div>
    </div>
  );
}
