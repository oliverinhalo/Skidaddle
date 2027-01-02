import type { Note, PushTo } from '../shared/protocol';
import { ADDRESSES } from '../shared/vars';

/**
 * Notifications for a browser whose page is closed (Web Push). The browser's maker runs the service that carries them,
 * which knows this server by its key (RFC 8292) and cannot read what it carries (RFC 8291).
 */

/** Only these, or anyone could have the server call any address they like. */
const SERVICES = /^(fcm\.googleapis\.com|([\w-]+\.)*(push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com))$/;

/** No service keeps anything for longer, in seconds. */
const LONGEST = 28 * 24 * 3600;

export interface PushKeys {
  publicKey: string;
  privateKey: JsonWebKey;
}
/** On its way to somebody who asked for it. `ttl` is for how many seconds it is worth anything. */
export interface Notice {
  id: string;
  to: PushTo;
  note: Note;
  ttl: number;
}

const encoder = new TextEncoder();
export const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
export const toBytes = (text: string) => Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]) => new Uint8Array(parts.flatMap((part) => [...part]));

/** What a phone sent, if it is an address at one of the services with the two keys that go with it. */
export function cleanPush(it: unknown): PushTo | null {
  const { endpoint, p256dh, auth } = (it ?? {}) as Record<string, unknown>;
  if (typeof endpoint !== 'string' || typeof p256dh !== 'string' || typeof auth !== 'string') return null;
  if (endpoint.length > 1000 || !/^[\w-]{87}$/.test(p256dh) || !/^[\w-]{22}$/.test(auth) || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  return url.protocol === 'https:' && !url.port && !url.username && !url.password && SERVICES.test(url.hostname) ? { endpoint, p256dh, auth } : null;
}

const signing = { name: 'ECDSA', namedCurve: 'P-256' };
const agreeing = { name: 'ECDH', namedCurve: 'P-256' };
const rawKey = async (key: CryptoKey) => new Uint8Array(await crypto.subtle.exportKey('raw', key) as ArrayBuffer);

export async function newPushKeys(): Promise<PushKeys> {
  const pair = await crypto.subtle.generateKey(signing, true, ['sign', 'verify']) as CryptoKeyPair;
  return { publicKey: toText(await rawKey(pair.publicKey)), privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey) as JsonWebKey };
}

/** Says who is calling, to this service and for the next twelve hours. */
export async function passFor(keys: PushKeys, endpoint: string, now: number): Promise<string> {
  const part = (it: object) => toText(encoder.encode(JSON.stringify(it)));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: `https://${ADDRESSES[0]}` })}`;
  const key = await crypto.subtle.importKey('jwk', keys.privateKey, signing, false, ['sign']);
  const signed = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(claim));
  return `vapid t=${claim}.${toText(new Uint8Array(signed))}, k=${keys.publicKey}`;
}

async function stretch(secret: Uint8Array<ArrayBuffer>, salt: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, bytes: number) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/** Only the browser that made the address can read this. `mine` and `salt` are new for every message. */
export async function seal(to: PushTo, text: string, mine?: CryptoKeyPair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  mine ??= await crypto.subtle.generateKey(agreeing, true, ['deriveBits']) as CryptoKeyPair;
  const [theirs, me] = [toBytes(to.p256dh), await rawKey(mine.publicKey)];
  // Cloudflare's types call it `$public`, and the real thing `public`.
  const agree = { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, agreeing, false, []) } as unknown as SubtleCryptoDeriveKeyAlgorithm;
  const shared = new Uint8Array(await crypto.subtle.deriveBits(agree, mine.privateKey, 256));
  const secret = await stretch(shared, toBytes(to.auth), join(encoder.encode('WebPush: info\0'), theirs, me), 32);
  const key = await crypto.subtle.importKey('raw', await stretch(secret, salt, encoder.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await stretch(secret, salt, encoder.encode('Content-Encoding: nonce\0'), 12);
  // The 2 says that this is all of it.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(encoder.encode(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, me.length]), me, sealed);
}

/** False once the address is no good any more: they turned it off, or the browser made a new one. */
export async function sendNotice(keys: PushKeys, { to, note, ttl }: Notice, now: number): Promise<boolean> {
  let body: Uint8Array;
  try {
    body = await seal(to, JSON.stringify(note));
  } catch {
    return false;
  }
  const res = await fetch(to.endpoint, {
    method: 'POST', body, redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: {
      authorization: await passFor(keys, to.endpoint, now),
      'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream',
      ttl: String(Math.min(ttl, LONGEST)), urgency: 'high',
      // Whoever was without signal hears only the last of these.
      topic: note.code,
    },
  });
  await res.body?.cancel();
  return res.status !== 404 && res.status !== 410;
}
