import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import chaseMap from '../art/chase.webp';
import pingMap from '../art/ping.webp';
import { clock } from '../ui/format';
import { calm } from '../ui/kit';
import './reel.css';

/**
 * The first screen's moving picture: cards to swipe through, each a live piece of the game itself. Everything on a card is
 * laid out on 300 by 430, and the card is made as large as there is room for. The maps are the game's own, and everyone keeps to the streets.
 */
const [WIDE, HIGH] = [300, 430];
/** How long a card has the middle before the next one comes. */
const STAY = 4800;

/** How many times `every` has gone by since a card got the middle. */
function useTicks(on: boolean, every: number, most: number) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!on) return;
    if (calm.matches) return setN(most);
    const id = setInterval(() => setN((was) => Math.min(most, was + 1)), every);
    return () => clearInterval(id);
  }, [on, every, most]);
  return n;
}

function Score({ side, left, who, ping }: { side: 'hunter' | 'runner'; left: number; who: string; ping: number }) {
  return (
    <div className={`reel-score reel-${side}`}>
      <b>{clock(left * 1000)}</b>
      <span>{side === 'hunter' ? 'Hunter' : 'Runner'}<small>{who}</small></span>
      <i />
      <span className="reel-next"><small>Ping in</small>{clock(ping * 1000)}</span>
    </div>
  );
}
const Map = ({ src, children }: { src: string; children: ReactNode }) => (
  <div className="reel-map"><div className="reel-ground"><img src={src} alt="" draggable={false} />{children}</div><small>© OpenMapTiles © OpenStreetMap</small></div>
);

function Chase({ on }: { on: boolean }) {
  const gone = useTicks(on, 1000, 5);
  return <>
    <Map src={chaseMap}>
      <i className="reel-zone" />
      <b className="reel-pip reel-hunter reel-second">K</b><b className="reel-pip reel-hunter reel-first">M</b><b className="reel-pip reel-me" />
    </Map>
    <Score side="runner" left={252 - gone} who="2 hunters" ping={8 - gone} />
  </>;
}

const Sides = () => <>
  {([['hunter', 'Hunter', 'Catch them all before time is up.'], ['runner', 'Runner', 'Get away, stay in the zone, outlast the clock.']] as const).map(([side, what, how]) => (
    <div key={side} className={`reel-side reel-${side}`}><span>You are a</span><b>{what}</b><p>{how}</p></div>
  ))}
</>;

function Ping({ on }: { on: boolean }) {
  const gone = useTicks(on, 1000, 5);
  return <>
    <Map src={pingMap}>
      <i className="reel-zone" />
      {['Ivy', 'Sam', 'Leo'].map((name, i) => <span key={name} className="reel-seen" style={{ '--i': i } as CSSProperties}><i /><i /><b />{name}</span>)}
      <b className="reel-pip reel-me reel-hunter" />
    </Map>
    <Score side="hunter" left={724 - gone} who="3 runners" ping={gone < 2 ? 1 - gone : 182 - gone} />
  </>;
}

function Compass({ on }: { on: boolean }) {
  const near = useTicks(on, 90, 40) / 40;
  return (
    <div className="reel-compass">
      <svg viewBox="-100 -100 200 200">
        <g className="reel-rose">
          <circle r="92" className="reel-marks" pathLength="360" /><circle r="90.5" className="reel-marks reel-long" pathLength="360" />
          {['N', 'E', 'S', 'W'].map((l, i) => <g key={l} transform={`rotate(${i * 90}) translate(0 -76)`}><text className={l === 'N' ? 'reel-north' : ''} style={{ '--at': `${i * 90}deg` } as CSSProperties}>{l}</text></g>)}
        </g>
        <path className="reel-needle" d="M0 -31L23 -4L8.5 -8V29H-8.5V-8L-23 -4z" />
        <rect className="reel-ahead" x="-1.5" y="-103" width="3" height="15" rx="1.5" />
      </svg>
      <span>Ivy</span>
      <b>{Math.round(86 - 74 * near ** 1.4)} m</b>
      <small>{near < 0.35 ? 'To your right' : 'Straight ahead'}</small>
    </div>
  );
}

const Won = () => (
  <div className="reel-won">
    <header><b>Runners win</b><span>2 of 4 got away</span></header>
    <svg viewBox="-104 -104 208 208">
      <circle r="100" className="reel-disc" /><circle r="62" className="reel-was" /><circle r="30" className="reel-was" />
      <g transform="scale(0.62) translate(-195 -298)">
        <path className="reel-trail reel-hunter" pathLength="1" d="M95 268L118 266L185 297L203 298L212 276L265 243L278 232" />
        <path className="reel-trail reel-hunter" pathLength="1" d="M70 365L140 408L215 445L245 367L228 343" />
        <path className="reel-trail" pathLength="1" d="M120 232L150 200L210 162L222 168L262 212L278 232L322 290" />
        {[[203, 298], [215, 445]].map(([x, y], i) => <path key={i} className="reel-caught" style={{ '--i': i } as CSSProperties} d={`M${x - 7} ${y - 7}l14 14m0 -14l-14 14`} />)}
        <path className="reel-trail" pathLength="1" d="M140 408L185 312L200 301L215 318L228 343L245 367L290 394" />
      </g>
    </svg>
    <dl>{[['24:10', 'played'], ['1.2 km', 'wide'], ['3.4 km', 'run by Ivy']].map(([much, what]) => <div key={what}><dt>{much}</dt><dd>{what}</dd></div>)}</dl>
  </div>
);

const CARDS = [Chase, Sides, Ping, Compass, Won];
/** What each card is about, to go under the headline. */
export const SCENES = ['Run, hide, stay in the zone.', 'Some of you hide, some hunt.', 'Pings give runners away.', 'Close in with the compass.', 'Outlast the clock to win.'];

/** Waits at its first moment, plays when `on`, and goes back to the start once it is out of sight. */
function Live({ on, children }: { on: boolean; children: ReactNode }) {
  const [round, setRound] = useState(0);
  const was = useRef(on);
  useEffect(() => {
    if (was.current && !on) setRound((n) => n + 1);
    was.current = on;
  }, [on]);
  return <div key={round} className={`reel-inside ${on ? 'reel-on' : ''}`}>{children}</div>;
}

/** `onScene` hears which card has the middle. With `busy`, a game is being made, and only that card stays. */
export function Reel({ busy, onScene }: { busy: boolean; onScene: (scene: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ step: 0, scale: 1, count: CARDS.length, seen: 1 });
  /** Cards that have played, the newest last. They hold their last moment until they are out of sight. */
  const [played, setPlayed] = useState([0]);
  const now = played.at(-1)!;
  /** Where the row is, in cards, and how fast it goes. It is changed up to 120 times a second, so React has no part in it. */
  const row = useRef({ at: -1.15, to: 0, speed: 0, frame: 0, wait: 0 });

  useLayoutEffect(() => {
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = box.current!;
      const wide = Math.min((h - 28) * (WIDE / HIGH), w * 0.76, 500);
      if (wide < 60) return setSize({ step: 0, scale: 0, count: 0, seen: 1 });
      const step = wide * 1.055;
      const across = w / step;
      setSize({ step, scale: wide / WIDE, count: CARDS.length * Math.ceil((across + 2) / CARDS.length), seen: Math.ceil(across / 2 + 0.5) });
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  const { step, scale, count, seen } = size;
  const place = () => {
    const { at } = row.current;
    for (const [i, card] of [...box.current!.children].entries()) {
      // It goes round and round: whichever way is shorter.
      const off = ((((i - at) % count) + count * 1.5) % count) - count / 2;
      const turn = Math.max(-1.5, Math.min(1.5, off));
      (card as HTMLElement).style.transform = `translate(-50%, -50%) translate3d(${off * step}px, ${turn * turn * 9 * scale}px, 0) rotate(${turn * 2.2}deg) scale(${1 - Math.min(1, Math.abs(off)) * 0.06})`;
    }
  };

  /** Moves like something on a spring, which a finger can stop or throw at any time. */
  const go = (to: number) => {
    const it = row.current;
    it.to = to;
    clearTimeout(it.wait);
    const card = ((to % count) + count) % count;
    setPlayed((was) => (was.at(-1) === card ? was : [...was.filter((i) => i !== card), card].slice(-seen - 1)));
    if (!calm.matches) it.wait = window.setTimeout(next, STAY);
    cancelAnimationFrame(it.frame);
    if (calm.matches) {
      it.at = to;
      return place();
    }
    let last = performance.now();
    const move = (time: number) => {
      for (let left = Math.min(0.05, (time - last) / 1000); left > 0; left -= 0.004) {
        const dt = Math.min(0.004, left);
        it.speed += (120 * (it.to - it.at) - 19.5 * it.speed) * dt;
        it.at += it.speed * dt;
      }
      last = time;
      if (Math.abs(it.to - it.at) < 0.0005 && Math.abs(it.speed) < 0.005) it.at = it.to;
      else it.frame = requestAnimationFrame(move);
      place();
    };
    it.frame = requestAnimationFrame(move);
  };
  // Nobody is watching while something lies over it.
  const next = () => go(row.current.to + (document.querySelector('dialog[open]') ? 0 : 1));

  useLayoutEffect(() => {
    if (!count) return;
    place();
    if (!busy) go(Math.round(row.current.to));
    return () => {
      clearTimeout(row.current.wait);
      cancelAnimationFrame(row.current.frame);
    };
  }, [step, count, busy]);
  useEffect(() => onScene(now % CARDS.length), [now]);

  const grab = (e: PointerEvent) => {
    if (e.button || busy) return;
    const it = row.current;
    const [from, x0, y0] = [it.at, e.clientX, e.clientY];
    const pressed = (e.target as Element).closest('.reel-card');
    let [x, time, moved] = [x0, e.timeStamp, false];
    // It waits for as long as a finger is on it.
    clearTimeout(it.wait);
    const move = (e: globalThis.PointerEvent) => {
      if (!moved && Math.abs(e.clientX - x0) < 6) return;
      if (!moved) {
        moved = true;
        cancelAnimationFrame(it.frame);
        x = e.clientX;
      }
      const dt = Math.max(1, e.timeStamp - time) / 1000;
      it.speed = it.speed * 0.6 - ((e.clientX - x) / step / dt) * 0.4;
      [x, time] = [e.clientX, e.timeStamp];
      it.at = from - (x - x0) / step;
      place();
    };
    const end = (e: globalThis.PointerEvent) => {
      for (const [what, run] of [['pointermove', move], ['pointerup', end], ['pointercancel', end]] as const) removeEventListener(what, run);
      if (moved) {
        if (e.timeStamp - time > 90) it.speed = 0;
        // Where a throw would roll out to, as iOS works it out, but never far past the next card.
        return go(Math.round(it.at + Math.max(-0.7, Math.min(0.7, it.speed * 0.4))));
      }
      // A tap on a card at the side brings it to the middle.
      const i = pressed && e.type === 'pointerup' ? [...box.current!.children].indexOf(pressed) : -1;
      go(i >= 0 && Math.abs(e.clientY - y0) < 10 ? it.to + Math.round(((((i - it.to) % count) + count * 1.5) % count) - count / 2) : it.to);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
  };

  return (
    <div ref={box} className={`reel ${busy ? 'reel-busy' : ''}`} aria-hidden="true" onPointerDown={grab} style={{ '--scale': scale } as CSSProperties}>
      {Array.from({ length: count }, (_, i) => {
        const Card = CARDS[i % CARDS.length];
        const on = played.includes(i);
        return <div key={i} className={`reel-card ${i === now ? 'reel-now' : ''}`}><Live on={on}><Card on={on} /></Live></div>;
      })}
    </div>
  );
}
