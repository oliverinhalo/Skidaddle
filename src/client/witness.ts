import { useSyncExternalStore } from 'react';
import { type StateMsg, TOUCH_DBM } from '../shared/protocol';
import { locator } from './location';
import { net } from './net';
import { Witness, type WitnessState, hasWitness } from './platform';

/**
 * Bluetooth as the witness when somebody is caught. A hunter's phone sends out a number that means something only in
 * this round, and a runner's phone listens for it and tells the server how strong it was. Only in the apps:
 * a website cannot do this.
 */

/** Fainter than this is somebody across the street. */
const FAINT = -85;
const SEND_EVERY = 2000;
/** The server counts the age of what was heard from when it is told, so nothing old may be sent. */
const STALE = 5000;
/** How long the server goes by a strong one. After that, the next is news again. */
const REMEMBERED = 10_000;
/** Long enough for an answer before telling the server the same thing twice. */
const AGAIN = 3000;

export interface Duty {
  beacon: string | null;
  listen: string[];
  hard: boolean;
}
const NOTHING: Duty = { beacon: null, listen: [], hard: false };

/** What this phone should send out and listen for. The server decides, and gives runners nothing to send. */
export function duty(s: StateMsg | null): Duty {
  if (!s || s.game.practice) return NOTHING;
  const { game, you } = s;
  // Someone says they caught me, or is about to: now is when it matters.
  const hard = !game.pause && (!!you.grab || game.claims.some((c) => c.id === you.id));
  return { beacon: you.beacon, listen: you.listen, hard };
}

/** Whether this phone can do its part just now. The host goes by this in an argument, so it has to be true. */
export function able(phone: WitnessState, { game, you }: StateMsg): boolean {
  const hunting = you.role === 'hunter' && (game.phase === 'hiding' || game.phase === 'active');
  return phone.allowed === 'yes' && phone.on && (hunting ? phone.sends : phone.listens);
}

let phone: WitnessState | null = null;
const subs = new Set<() => void>();
let following = false;

function see(next: WitnessState) {
  phone = next;
  subs.forEach((fn) => fn());
  follow();
}
/** Asks the phone, never the person. */
const look = () => void Witness.state().then(see).catch(() => {});

/** Asks the person. Only ever from a button. */
export const allowWitness = async () => see(await Witness.allow());

/** Android passes on what it hears only to an app that may know where it is. Asks for that, and lets go of it again. */
export async function allowPlace(): Promise<boolean> {
  void locator.start();
  // Inside a house it can take very long to find out where that is, and nobody needs to know.
  for (let i = 0; i < 90 && !phone?.listens && locator.get().gps === 'asking'; i++) {
    await new Promise((go) => setTimeout(go, 400));
    see(await Witness.state());
  }
  locator.stop();
  return !!phone?.listens;
}

/** What Bluetooth can do on this phone, or null on the website and in apps too old for it. */
export const useWitness = () =>
  useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => void subs.delete(fn);
  }, () => phone);

// ---- telling the phone and the server ------------------------------------------------

let doing = '';
let told: { on: boolean; at: number } | null = null;

function follow() {
  const { state, link } = net.get();
  const now = following && phone?.allowed === 'yes' ? duty(state) : NOTHING;
  const words = JSON.stringify(now);
  if (words !== doing) {
    doing = words;
    void Witness.be(now).catch(() => (doing = ''));
  }

  if (link !== 'open') told = null;
  const me = state?.players.find((p) => p.id === state.you.id);
  if (!following || !phone || !me || link !== 'open' || state!.game.practice) return;
  const on = able(phone, state!);
  if (me.witness === on) told = null;
  else if (told?.on !== on || Date.now() - told.at > AGAIN) {
    told = { on, at: Date.now() };
    net.send({ t: 'witness', on });
  }
}

// ---- what was heard ----------------------------------------------------------------------

const heard = new Map<string, { dbm: number; at: number }>();
/** When each was last said to be right here. */
const near = new Map<string, number>();
let saidAt = 0;
let later: ReturnType<typeof setTimeout> | undefined;

function hear(list: [string, number][]) {
  if (!following) return;
  const now = Date.now();
  let news = false;
  for (const [beacon, dbm] of list) {
    if (dbm < FAINT) continue;
    const was = heard.get(beacon);
    if (!was || dbm >= was.dbm || now - was.at > STALE) heard.set(beacon, { dbm, at: now });
    if (dbm >= TOUCH_DBM && now - (near.get(beacon) ?? 0) > REMEMBERED) news = true;
  }
  say(news);
}

/** Everything still worth telling, once. */
function take(): [string, number][] {
  const now = Date.now();
  const list = [...heard].filter(([, h]) => now - h.at <= STALE).map(([beacon, h]): [string, number] => [beacon, h.dbm]);
  heard.clear();
  if (!list.length) return list;
  saidAt = now;
  for (const [beacon, dbm] of list) if (dbm >= TOUCH_DBM) near.set(beacon, now);
  return list;
}

function say(news = false) {
  clearTimeout(later);
  if (!heard.size) return;
  const wait = saidAt + SEND_EVERY - Date.now();
  if (!news && wait > 0) {
    later = setTimeout(say, wait);
    return;
  }
  if (net.lively) {
    const list = take();
    if (list.length) net.send({ t: 'heard', heard: list });
  } else if (news) {
    // In a pocket the page's own line can be asleep. The rest goes along with the next position.
    locator.detour();
  }
}

if (hasWitness) {
  void Witness.addListener('heard', (e) => hear(e.heard)).catch(() => {});
  void Witness.addListener('state', see).catch(() => {});
  locator.heard = take;
  // Opened again after the page went away: whatever the phone was still doing for a game stops here.
  follow();
}

/** Does this phone's part in the game from now on, until it is stopped. */
export function followWitness(): (() => void) | undefined {
  if (!hasWitness) return;
  following = true;
  let { gps } = locator.get();
  // Android only passes on what it hears to an app that may know where it is.
  const located = () => {
    if (locator.get().gps === gps) return;
    ({ gps } = locator.get());
    look();
  };
  const stop = [net.subscribe(follow), locator.subscribe(located)];
  // Back from the phone's settings, perhaps.
  const back = () => document.visibilityState === 'visible' && look();
  document.addEventListener('visibilitychange', back);
  look();
  return () => {
    following = false;
    stop.forEach((fn) => fn());
    document.removeEventListener('visibilitychange', back);
    clearTimeout(later);
    heard.clear();
    near.clear();
    follow();
  };
}
