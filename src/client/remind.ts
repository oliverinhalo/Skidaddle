import { useSyncExternalStore } from 'react';
import { type PushTo, SOON, type StateMsg } from '../shared/protocol';
import { SITE_NAME } from '../shared/vars';
import { net } from './net';
import { SERVER, isIOS, native, store } from './platform';
import { timeOf } from './plans';

/**
 * Hearing about a planned game while the page is closed. A browser is told by the server: a new time, half an hour
 * before, and when it begins. An app has no such line, so the phone itself is set to say something half an hour before.
 */

/** An iPhone's browser only has this for websites on the home screen. */
export const canRemind = native || ('PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window);

/** In the apps: which games the phone will say something about, and when they were to begin. */
type Kept = Record<string, number>;
let kept = store.get<Kept>('remind', {});
const subs = new Set<() => void>();
const keep = (next: Kept) => {
  kept = next;
  store.set('remind', kept);
  subs.forEach((fn) => fn());
};

/** The same number for the same game, far from those of other messages. */
const idOf = (code: string) => 800_000_000 + [...code].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 100_000_000, 0);
const phone = () => import('@capacitor/local-notifications').then((it) => it.LocalNotifications);

async function setPhone(code: string, at: number) {
  const notes = await phone();
  const id = idOf(code);
  await notes.cancel({ notifications: [{ id }] });
  if (at - SOON <= Date.now()) return;
  // The host may have moved it since.
  const body = `Your game is planned for ${timeOf(at)}. Open it to see if that still holds.`;
  await notes.schedule({ notifications: [{ id, title: SITE_NAME, body, schedule: { at: new Date(at - SOON), allowWhileIdle: true }, isExactNotification: false, ...(isIOS && { sound: 'default' }) }] });
}

/** Moves with the game, and goes with it. */
function follow() {
  for (const [code, at] of Object.entries(kept)) {
    const now = net.planOf(code);
    if (now === at) continue;
    const { [code]: _, ...others } = kept;
    keep(now ? { ...others, [code]: now } : others);
    void setPhone(code, now).catch(() => {});
  }
}
if (native) {
  net.subscribe(follow);
  follow();
}

const bytesOf = (key: string) => Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const textOf = (key: ArrayBuffer | null) => btoa(String.fromCharCode(...new Uint8Array(key ?? []))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

/** Where the server can reach this browser. Asks for it, if it has none or one that goes with another key. */
async function address(): Promise<PushTo> {
  const { key } = await (await fetch(`${SERVER}/api/push`)).json() as { key: string };
  await navigator.serviceWorker.register('/sw.js');
  const { pushManager } = await navigator.serviceWorker.ready;
  const old = await pushManager.getSubscription();
  const good = old && textOf(old.options.applicationServerKey) === key;
  if (old && !good) await old.unsubscribe();
  const sub = good ? old : await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) });
  return { endpoint: sub.endpoint, p256dh: textOf(sub.getKey('p256dh')), auth: textOf(sub.getKey('auth')) };
}

export type Outcome = 'done' | 'refused' | 'failed';

/** Only ever after a tap, as the phone asks for leave. */
export async function remind({ game: { code, meetAt } }: StateMsg, on: boolean): Promise<Outcome> {
  try {
    if (native) {
      if (on && (await (await phone()).requestPermissions()).display !== 'granted') return 'refused';
      const { [code]: _, ...others } = kept;
      await setPhone(code, on ? meetAt : 0);
      keep(on ? { ...others, [code]: meetAt } : others);
      return 'done';
    }
    if (on && (await Notification.requestPermission()) !== 'granted') return 'refused';
    // The address stays, because another game may use it too.
    net.send({ t: 'remind', to: on ? await address() : null });
    return 'done';
  } catch {
    return 'failed';
  }
}

export function useReminded({ game, you }: StateMsg): boolean {
  const here = useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => game.code in kept);
  return native ? here : you.reminded;
}
