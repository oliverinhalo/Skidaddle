import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const wide = matchMedia('(min-width: 900px), (orientation: landscape) and (min-width: 600px)');

/** The springs of tokens.css, for what is moved from here. */
export const springy = (): KeyframeAnimationOptions => {
  const css = getComputedStyle(document.documentElement);
  return { duration: parseFloat(css.getPropertyValue('--t-spring')) * 1000, easing: css.getPropertyValue('--spring').trim() || 'ease-out' };
};

/** How stiff that spring is, for each millisecond. It is at rest after about as long as the ones above. */
const STIFF = 0.0155;
/** Any faster, and it would shoot further past its place than there is paper under it. */
const FASTEST = 2.5;

/**
 * Something let go of `from` pixels away from where it belongs. It starts off as fast as the finger was going, in pixels a
 * millisecond, so that nobody sees where the finger stopped and the spring began.
 */
export function letGo(from: number, speed: number, draw: (at: number) => Keyframe): [Keyframe[], KeyframeAnimationOptions] {
  const push = Math.max(-FASTEST, Math.min(FASTEST, speed)) + STIFF * from;
  const frames: Keyframe[] = [];
  const step = 1000 / 60;
  for (let t = 0; t < 800; t += step) {
    const at = (from + push * t) * Math.exp(-STIFF * t);
    if (t > 120 && Math.abs(at) < 0.4) break;
    frames.push(draw(at));
  }
  frames.push(draw(0));
  return [frames, { duration: (frames.length - 1) * step, easing: 'linear' }];
}

/** What a row opens. It comes out from under the row and goes back under it, and can change its mind half way. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [there, setThere] = useState(open);
  if (open && !there) setThere(true);
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(open);
  const moving = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    const it = ref.current!;
    const gap = parseFloat(getComputedStyle(it.parentElement!).rowGap) || 0;
    const now = moving.current ? [it.offsetHeight, parseFloat(getComputedStyle(it).marginTop)] : open ? [0, -gap] : [it.offsetHeight, 0];
    moving.current?.cancel();
    const end = open ? [it.offsetHeight, 0] : [0, -gap];
    const done = () => {
      moving.current = null;
      it.style.overflow = '';
      if (!open) setThere(false);
    };
    if (calm.matches) return done();
    it.style.overflow = 'clip';
    const at = ([height, marginTop]: number[], opacity: number) => ({ height: `${height}px`, marginTop: `${marginTop}px`, opacity });
    const slide = it.animate([at(now, open ? 0 : 1), at(end, open ? 1 : 0)], { ...springy(), fill: 'forwards' });
    moving.current = slide;
    slide.finished.then(() => {
      done();
      if (open) slide.cancel();
    }, () => {});
  }, [open]);
  return there ? <div ref={ref} inert={!open}>{children}</div> : null;
}

/**
 * One step of a few, or one tab. The next one comes in from the side it is on, so that it is clear which way is back, and a
 * sheet that grows or shrinks with it slides to its new height.
 */
export function Slide({ at, children }: { at: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const was = useRef(at);
  const tall = useRef(0);
  useLayoutEffect(() => {
    const sheet = ref.current!.closest<HTMLElement>('.sheet');
    if (!sheet) return;
    const watch = new ResizeObserver(() => void (tall.current = sheet.offsetHeight));
    watch.observe(sheet);
    return () => watch.disconnect();
  }, []);
  useLayoutEffect(() => {
    const way = Math.sign(at - was.current);
    was.current = at;
    if (!way || calm.matches) return;
    const it = ref.current!;
    it.animate([{ transform: `translateX(${way * 32}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], springy());
    const sheet = it.closest<HTMLElement>('.sheet');
    const grew = sheet && tall.current && !wide.matches && !sheet.style.transform ? sheet.offsetHeight - tall.current : 0;
    if (grew) sheet!.animate([{ transform: `translateY(${grew}px)` }, { transform: 'none' }], springy());
  }, [at]);
  return <div ref={ref} key={at} className="slide">{children}</div>;
}

const shake = (it: HTMLElement) => {
  if (!calm.matches) it.animate([0, -10, 10, -6, 6, -3, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: 360, easing: 'ease-in-out' });
};

/** Shakes what was typed wrong and turns it red, or the words about it if that was not the matter. `of` finds it in the form. */
export function useWrong<T extends HTMLElement>(text: string, of?: string | false) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (!text) return;
    const typed = of ? ref.current!.closest('form, .sheet-body')?.querySelector<HTMLElement>(of) : null;
    shake(typed ?? ref.current!);
    if (!typed) return;
    const input = typed.matches('input') ? typed : typed.querySelector('input');
    typed.setAttribute('data-wrong', '');
    input?.setAttribute('aria-invalid', 'true');
    return () => {
      typed.removeAttribute('data-wrong');
      input?.removeAttribute('aria-invalid');
    };
  }, [text]);
  return ref;
}

export function Problem({ children, of }: { children: string; of?: string | false }) {
  return <p ref={useWrong(children, of)} className="problem" role="alert">{children}</p>;
}

/** Where a list will be, while it is on its way. */
export const Loading = ({ label, rows = 4 }: { label: string; rows?: number }) => (
  <div className="loading-rows" role="status">
    <span className="unseen">{label}</span>
    {Array.from({ length: rows }, (_, i) => <i key={i} aria-hidden="true" style={{ '--i': i } as CSSProperties} />)}
  </div>
);

/** Words about something that is being done right now. */
export const Busy = ({ children }: { children: ReactNode }) => <span className="busy">{children}</span>;
