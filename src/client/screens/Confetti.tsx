import { type RefObject, useEffect, useRef, useState } from 'react';
import { calm, wide } from '../ui/kit';

const SECONDS = 2.6;
const PIECES = 90;

interface Piece {
  x: number; y: number; vx: number; vy: number;
  size: number; turn: number; spin: number; flip: number;
  /** A hunter's mark is a square, and a runner's a disc, as on the map. */
  square: boolean;
  colour: string;
}

/** For whoever won: the marks of the game, thrown up from behind the card. It is over before the replay gets going. */
export function Confetti({ from }: { from: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [over, setOver] = useState(calm.matches);
  useEffect(() => {
    const it = canvas.current;
    const brush = it?.getContext('2d');
    if (!it || !brush) return;
    const css = getComputedStyle(document.documentElement);
    const [hunter, runner, sun, course] = ['--hunter', '--runner', '--sun', '--course'].map((name) => css.getPropertyValue(name).trim());
    const { clientWidth: w, clientHeight: h } = it;
    const sharp = Math.min(2, devicePixelRatio);
    Object.assign(it, { width: w * sharp, height: h * sharp });
    const card = from.current!.getBoundingClientRect();
    // At the side of a wide screen the card leaves the bottom of the map free.
    const [left, right, top] = wide.matches ? [card.right, w, h] : [0, w, card.top];
    const reach = Math.sqrt(2 * 1500 * top * 0.8);
    const pieces = Array.from({ length: PIECES }, (_, i): Piece => {
      const side = i % 2 ? 1 : -1;
      const push = 0.45 + Math.random() * 0.6;
      return {
        x: side < 0 ? left + (right - left) * 0.18 : left + (right - left) * 0.82, y: top + 20,
        vx: -side * (Math.random() * 1.1 - 0.25) * (right - left) * 0.75, vy: -reach * push,
        size: 7 + Math.random() * 6, turn: Math.random() * 6, spin: Math.random() * 10 - 5, flip: 5 + Math.random() * 6,
        square: i % 4 < 2, colour: i % 4 < 2 ? hunter : i % 8 < 6 ? runner : i % 16 < 8 ? sun : course,
      };
    });
    const began = performance.now();
    let last = began;
    let frame = requestAnimationFrame(function draw(now) {
      const t = (now - began) / 1000;
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (t > SECONDS) return setOver(true);
      brush.setTransform(1, 0, 0, 1, 0, 0);
      brush.clearRect(0, 0, it.width, it.height);
      for (const p of pieces) {
        // Paper: it goes up fast, and comes down slowly.
        p.vx *= 1 - 1.1 * dt;
        p.vy = Math.min(260, p.vy + 1500 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        const a = p.turn + p.spin * t;
        const thin = Math.cos(p.flip * t);
        brush.setTransform(sharp * Math.cos(a), sharp * Math.sin(a), -sharp * Math.sin(a) * thin, sharp * Math.cos(a) * thin, sharp * p.x, sharp * p.y);
        brush.globalAlpha = Math.min(1, (SECONDS - t) * 2.5);
        brush.fillStyle = p.colour;
        brush.beginPath();
        if (p.square) brush.rect(-p.size / 2, -p.size / 2, p.size, p.size);
        else brush.arc(0, 0, p.size / 2, 0, 7);
        brush.fill();
      }
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return over ? null : <canvas ref={canvas} className="confetti" aria-hidden="true" />;
}
