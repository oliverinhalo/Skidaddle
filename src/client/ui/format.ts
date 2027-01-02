import { useEffect, useState } from 'react';
import type { GameInfo } from '../../shared/protocol';
import type { Circle, Zone } from '../../shared/zone';
import { net } from '../net';
import { capital, dayAndTime } from '../plans';

export function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const imperial = /-(US|LR|MM)$/i.test(navigator.language);

export function metres(m: number): string {
  if (imperial) {
    const ft = m * 3.28084;
    return ft < 1000 ? `${Math.round(ft / 5) * 5} ft` : `${(m / 1609.34).toFixed(m < 16_093 ? 1 : 0)} mi`;
  }
  return m < 995 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 9950 ? 1 : 0)} km`;
}

/** How wide a zone is. Nobody paces out a park to the metre. */
export function wide(m: number): string {
  const step = m < 100 ? 5 : 10;
  return metres(Math.round(m / step) * step);
}

/** What to write at the last circle. Only a spot the host chose is really where the zone will end. */
export const endWords = (z: Zone, last: Circle) => z.end ? 'Ends here' : `Ends about ${wide(last.r * 2)} wide`;

export function seconds(s: number): string {
  if (s < 60) return `${s} sec`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m}:${String(s % 60).padStart(2, '0')} min` : `${m} min`;
}

export const minutes = (m: number) =>
  m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;

/** Minutes to walk this far, at an easy pace. It says more about the size of a zone than its width does. */
export const onFoot = (m: number) => Math.max(1, Math.round(m / 80));

/** What it means to join now. */
export function aboutGame({ phase, players, full, ago, meetAt }: GameInfo): string {
  if (full) return `It is full, with ${players} players.`;
  if (meetAt && meetAt > net.now()) return `${capital(dayAndTime(meetAt, net.now()))}. ${players === 1 ? 'One player is' : `${players} players are`} in so far.`;
  if (phase === 'ended') return 'It is over. Join for the next one.';
  if (phase === 'lobby') return players === 1 ? 'You are the first to arrive.' : `${players} players are here. It has not begun.`;
  const began = ago < 60_000 ? 'It has just begun' : `It began ${minutes(Math.floor(ago / 60_000))} ago`;
  return `${began}, so you watch first.`;
}

/** Server time, refreshed on an interval. */
export function useClock(every = 500): number {
  const [now, set] = useState(net.now);
  useEffect(() => {
    const id = setInterval(() => set(net.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

// Not every browser that can run the game has one.
const letters = 'Segmenter' in Intl ? new Intl.Segmenter() : null;
/** What stands for somebody on the map. A flag or a family is one picture, though it takes several characters to write. */
export const initialOf = (name: string) => (letters ? [...letters.segment(name)][0]?.segment : [...name][0])?.toUpperCase() ?? '';
