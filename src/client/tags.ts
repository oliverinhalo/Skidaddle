import { useSyncExternalStore } from 'react';
import { isKey } from '../shared/protocol';
import { locator } from './location';
import { net } from './net';
import { type Seen, followTags } from './nfc';
import { SERVER, store } from './platform';
import { tellProblem, toast } from './ui/kit';

/**
 * NFC tags that runners wear. A tag holds one link, SERVER/t/KEY, so any phone can read it. For a hunter in a game
 * opening it is a catch, and for anyone else it makes the tag theirs. The server decides which. See `touch` in game.ts.
 */

export const tagLink = (key: string) => `${SERVER}/t/${key}`;
/** The same for the iPhone app, which a web link cannot open. */
export const appLink = (key: string) => `skiddadle://t/${key}`;

/** The key in a tag's link, if it is one of ours. */
export function tagIn(link: string | null): string | null {
  if (!link) return null;
  let path = '';
  try {
    const url = new URL(link, SERVER);
    // Browsers do not agree on which part of such a link is the path.
    if (url.protocol === 'skiddadle:') path = link.replace(/^skiddadle:\/*/i, '/');
    else if (url.host === new URL(SERVER).host) path = url.pathname;
  } catch {
    // Whatever that is, it is not a link.
  }
  const key = path.match(/^\/t\/([^/?#]+)/i)?.[1].toLowerCase();
  return isKey(key) ? key : null;
}

/** 32 of them, so that every byte is as good as any other. Without l and o, which look like digits. */
const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
export const newKey = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => LETTERS[b % 32]).join('');

/** What to do with a tag held to the phone to set it up. `agreed` is the tag somebody has said may be written over. */
export function plan({ id, link, blank }: Seen, agreed: string | null): 'keep' | 'write' | 'ask' {
  if (tagIn(link)) return 'keep';
  return blank || (id && id === agreed) ? 'write' : 'ask';
}

// ---- a tag that was touched ----------------------------------------------------------

/** Held there a moment too long, a phone reads the same tag again. */
const AGAIN = 4000;
/** With no signal for this long, it is too late to count. */
const LATE = 30_000;
/** A touch only counts from a phone that says where it is, so that nobody can use a link they kept. The browser may have to ask first. */
const LOCATING = 15_000;
const STARTING = 1000;
/** Refusals come back at once. */
const ANSWER = 2000;

/** Looking for the game this phone is in, or a tag touched by a phone that is in none. */
type Page = 'looking' | { key: string } | null;
let page: Page = null;
const subs = new Set<() => void>();
function show(next: Page) {
  page = next;
  subs.forEach((fn) => fn());
}
export const useTagPage = () =>
  useSyncExternalStore((fn) => {
    subs.add(fn);
    return () => void subs.delete(fn);
  }, () => page);
export const closeTagPage = () => show(null);

let last = { key: '', at: 0 };
let waiting: { key: string; at: number; ready: number } | null = null;
let sent: { key: string; wore: boolean; at: number } | null = null;

const me = () => {
  const { state } = net.get();
  return state?.players.find((p) => p.id === state.you.id);
};
/** Whether a sheet is open that shows by itself that they wear one now. */
let shown = false;
export const showsTag = (on: boolean) => void (shown = on);
/** The last tag that was theirs, so that in the next game nobody has to touch it again. */
export const lastTag = () => store.get<string | null>('tag', null);

/** Goes back into the game this phone is in, if it is not there already, and tells the server once. */
export async function touched(key: string) {
  const at = Date.now();
  const again = key === last.key && at - last.at < AGAIN;
  last = { key, at };
  if (again) return;
  const mine = { key, at, ready: 0 };
  waiting = mine;
  const { code } = net.get();
  if (!code || !net.token(code)) {
    show('looking');
    const found = await net.current();
    if (waiting !== mine) return;
    show(found ? null : { key });
    if (!found) return void (waiting = null);
    net.visit(found);
  }
  pass();
}

export function takeOff() {
  last.at = 0;
  if (!net.send({ t: 'touch', key: null })) tellProblem('No signal. Try again in a moment.');
}

/** Runs whenever something it waits for may have changed. */
function pass() {
  const now = Date.now();
  if (sent && me()?.wears && (!sent.wore || now - sent.at > ANSWER)) {
    store.set('tag', sent.key);
    if (sent.wore || !shown) toast('This tag is yours now');
    sent = null;
  }
  if (sent && now - sent.at > LATE) sent = null;
  if (!waiting) return;
  const { key, at } = waiting;
  if (now - at > LATE) {
    waiting = null;
    return tellProblem('No signal, so the tag did not count. Touch it again.');
  }
  const { state, link } = net.get();
  if (!state || link !== 'open') return;
  waiting.ready ||= now;
  const hunting = state.game.phase === 'active' && state.you.role === 'hunter';
  if (hunting) {
    const { me: here, gps } = locator.get();
    if (!here && now - waiting.ready < (gps === 'asking' ? LOCATING : gps === 'none' ? STARTING : 0)) return;
  } else if (me()?.wears && key === lastTag()) {
    waiting = null;
    return toast('You are wearing this tag');
  }
  if (!net.send({ t: 'touch', key })) return;
  waiting = null;
  if (!hunting) sent = { key, wore: !!me()?.wears, at: now };
}

/** Listens for as long as the app is open. */
export function watchTags(): () => void {
  // After everybody else has heard, so that where this phone is has gone to the server before the touch does.
  const soon = () => void setTimeout(pass);
  const tags = followTags((seen) => {
    const key = tagIn(seen.link);
    if (key) void touched(key);
  });
  const follow = () => {
    tags.on(!!net.get().state);
    if (waiting || sent) soon();
  };
  const stop = [
    net.subscribe(follow),
    locator.subscribe(() => waiting && soon()),
    net.onError(() => {
      sent = null;
      // Refused, so trying again straight away is meant.
      last.at = 0;
    }),
    tags.stop,
  ];
  const timer = setInterval(() => (waiting || sent) && pass(), 500);
  follow();
  return () => {
    clearInterval(timer);
    stop.forEach((fn) => fn());
  };
}
