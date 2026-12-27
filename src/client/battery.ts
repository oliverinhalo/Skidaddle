import { useSyncExternalStore } from 'react';
import { LOW_BATTERY } from '../shared/protocol';
import { type Charge, Live, liveKnowsBattery } from './platform';

/**
 * Whether this phone is about to run out. A game keeps the screen and the GPS on, so a phone that starts with little
 * does not see the end of it. Safari does not say how full a battery is, so there only the app knows.
 */

interface Battery extends EventTarget {
  level: number;
  charging: boolean;
}

const LOOK = 60_000;

/** Percent, or null while there is enough, or nobody knows. */
let low: number | null = null;
const subs = new Set<() => void>();

function see({ percent, charging }: Charge) {
  const next = !charging && percent <= LOW_BATTERY ? Math.max(0, Math.round(percent)) : null;
  if (next === low) return;
  low = next;
  subs.forEach((fn) => fn());
}

async function watch() {
  if (liveKnowsBattery) {
    const look = () => void Live.battery().then(see).catch(() => {});
    setInterval(look, LOOK);
    return look();
  }
  const battery = await (navigator as { getBattery?: () => Promise<Battery> }).getBattery?.();
  if (!battery) return;
  const look = () => see({ percent: battery.level * 100, charging: battery.charging });
  battery.addEventListener('levelchange', look);
  battery.addEventListener('chargingchange', look);
  look();
}

let watching = false;
export const useLowBattery = () => useSyncExternalStore((fn) => {
  subs.add(fn);
  if (!watching) void watch().catch(() => {});
  watching = true;
  return () => void subs.delete(fn);
}, () => low);
