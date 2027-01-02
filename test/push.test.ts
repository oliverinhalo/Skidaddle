import { createECDH, createPublicKey, verify } from 'node:crypto';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanPush, newPushKeys, passFor, seal, toBytes, toText } from '../src/server/push';
import { type Note, SOON } from '../src/shared/protocol';
import { Room, type Socket } from './room';

// The example in RFC 8291, appendix A.
const ME = { public: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8', private: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
const PHONE = { public: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', private: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94' };
const TO = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: PHONE.public, auth: 'BTBZMqHH6r4Tts7J_aSIgg' };
const START = 1_700_000_000_000;
const HOUR = 3600_000;

/** What the browser does with it. */
async function open(sealed: Uint8Array): Promise<string> {
  const [salt, theirs, body] = [sealed.slice(0, 16), sealed.slice(21, 86), sealed.slice(86)];
  const ecdh = createECDH('prime256v1');
  ecdh.setPrivateKey(toBytes(PHONE.private));
  const stretch = async (from: Uint8Array, salt: Uint8Array, info: Uint8Array, bytes: number) => new Uint8Array(await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(salt), info: new Uint8Array(info) }, await crypto.subtle.importKey('raw', new Uint8Array(from), 'HKDF', false, ['deriveBits']), bytes * 8));
  const secret = await stretch(ecdh.computeSecret(theirs), toBytes(TO.auth), Buffer.concat([Buffer.from('WebPush: info\0'), toBytes(PHONE.public), theirs]), 32);
  const key = await crypto.subtle.importKey('raw', await stretch(secret, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
  const text = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: await stretch(secret, salt, Buffer.from('Content-Encoding: nonce\0'), 12) }, key, new Uint8Array(body)));
  expect(text.at(-1)).toBe(2);
  return Buffer.from(text.slice(0, -1)).toString();
}

it('seals a message as the standard says', async () => {
  const [x, y] = [toBytes(ME.public).slice(1, 33), toBytes(ME.public).slice(33)].map(toText);
  const agreeing = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = {
    publicKey: await crypto.subtle.importKey('raw', toBytes(ME.public), agreeing, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d: ME.private }, agreeing, true, ['deriveBits']),
  };
  const sealed = await seal(TO, 'When I grow up, I want to be a watermelon', pair, toBytes('DGv6ra1nlYgDCS1FRnbzlw'));
  expect(toText(sealed)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

it('says who is calling, to that service only and not for long', async () => {
  const keys = await newPushKeys();
  const pass = await passFor(keys, TO.endpoint, START);
  const [, head, body, signed, key] = pass.match(/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/)!;
  expect(key).toBe(keys.publicKey);
  const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
  expect(read(head)).toEqual({ typ: 'JWT', alg: 'ES256' });
  expect(read(body)).toEqual({ aud: 'https://fcm.googleapis.com', exp: START / 1000 + 12 * 3600, sub: expect.stringMatching(/^https:/) });
  const [x, y] = [toBytes(key).slice(1, 33), toBytes(key).slice(33)].map(toText);
  const theirs = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x, y }, format: 'jwk' });
  expect(verify('sha256', Buffer.from(`${head}.${body}`), { key: theirs, dsaEncoding: 'ieee-p1363' }, Buffer.from(signed, 'base64url'))).toBe(true);
});

it('only ever calls the browsers\' own services', () => {
  for (const host of ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com', 'wns2-by3p.notify.windows.com'])
    expect(cleanPush({ ...TO, endpoint: `https://${host}/a/b?c=d`, more: 1 })).toEqual({ ...TO, endpoint: `https://${host}/a/b?c=d` });
  for (const endpoint of ['http://fcm.googleapis.com/a', 'https://fcm.googleapis.com:8443/a', 'https://me@fcm.googleapis.com/a', 'https://fcm.googleapis.com.example.com/a', 'https://example.com/fcm.googleapis.com',
    'https://notpush.apple.com/a', 'https://127.0.0.1/a', 'nonsense', '', 7, null, `https://fcm.googleapis.com/${'a'.repeat(1000)}`]) expect(cleanPush({ ...TO, endpoint })).toBe(null);
  for (const wrong of [{ p256dh: 'short' }, { auth: 'short' }, { auth: undefined }]) expect(cleanPush({ ...TO, ...wrong })).toBe(null);
  for (const wrong of [null, 7, 'a', []]) expect(cleanPush(wrong)).toBe(null);
});

let room: Room;
let calls: { url: string; headers: Record<string, string>; note: Note }[];
let answer: number;

/** Ada hosts a game for in five hours, and Bob wants to hear about it. */
async function planned(): Promise<[Socket, Socket]> {
  const keys = await newPushKeys();
  room = await Room.open(false, { FREE_HOSTING: 'true', ACCOUNTS: { getByName: () => ({ pushKeys: async () => keys }) } });
  const ada = await room.phone({ t: 'join', name: 'Ada', hostKey: room.hostKey });
  const bob = await room.phone({ t: 'join', name: 'Bob' });
  await ada.say({ t: 'zone', zone: { type: 'circle', center: { lat: 51.5, lng: -0.16 }, radius: 500 } });
  await ada.say({ t: 'meet', at: START + 5 * HOUR });
  await bob.say({ t: 'remind', to: TO });
  await settle();
  return [ada, bob];
}
/** What goes out is sealed beside the clock of the game, and that takes real time. */
async function settle() {
  await vi.advanceTimersByTimeAsync(1000);
  await room.settled();
  await vi.advanceTimersByTimeAsync(1000);
}
const kinds = () => calls.map(({ note }) => note.kind);

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  calls = [];
  answer = 201;
  vi.stubGlobal('fetch', async (url: string, { headers, body }: { headers: Record<string, string>; body: Uint8Array }) => {
    calls.push({ url, headers, note: JSON.parse(await open(body)) });
    return new Response(null, { status: answer });
  });
});
afterEach(() => void vi.useRealTimers());

it('tells whoever asked that a planned game has another time, comes soon and has begun', async () => {
  const [ada, bob] = await planned();
  expect(bob.state.you.reminded).toBe(true);
  expect(ada.state.you.reminded).toBe(false);
  expect(JSON.stringify([ada.state, bob.state])).not.toContain('googleapis');
  await bob.hangUp();
  await ada.say({ t: 'meet', at: START + 6 * HOUR });
  await settle();
  expect(calls).toHaveLength(1);
  const [{ url, headers, note }] = calls;
  expect(url).toBe(TO.endpoint);
  expect(headers).toMatchObject({ 'content-encoding': 'aes128gcm', topic: 'BCDFG' });
  expect(Number(headers.ttl)).toBeGreaterThan(5.9 * 3600);
  expect(note).toEqual({ kind: 'meet', at: START + 6 * HOUR, code: 'BCDFG', host: 'Ada' });

  // Everybody is away, and the server has been asleep since.
  await ada.hangUp();
  await room.wake();
  await vi.advanceTimersByTimeAsync(5 * HOUR);
  await settle();
  expect(calls).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(HOUR - SOON);
  await settle();
  expect(calls.slice(1).map((c) => c.note)).toEqual([{ kind: 'soon', at: START + 6 * HOUR, code: 'BCDFG', host: 'Ada' }]);
  await vi.advanceTimersByTimeAsync(SOON);
  await settle();
  expect(calls).toHaveLength(2);

  const back = await room.phone({ t: 'resume', token: ada.last('welcome')!.token });
  // Nobody else is there, so it cannot begin yet, and nobody is told that it has.
  await back.say({ t: 'start' });
  await settle();
  expect(calls).toHaveLength(2);
  expect(back.state.game).toMatchObject({ phase: 'lobby', meetAt: START + 6 * HOUR });
  await room.phone({ t: 'join', name: 'Cat' });
  await back.say({ t: 'start' });
  await settle();
  expect(back.state.game.phase).toBe('hiding');
  expect(kinds()).toEqual(['meet', 'soon', 'began']);
  // That was the last of it.
  expect(JSON.stringify(room.kv.get('game'))).not.toContain('googleapis');
});

it('tells nobody who did not ask, no longer wants it, or has left', async () => {
  const [ada, bob] = await planned();
  await bob.say({ t: 'remind', to: null });
  await ada.say({ t: 'meet', at: START + 6 * HOUR });
  await settle();
  expect(bob.state.you.reminded).toBe(false);
  await bob.say({ t: 'remind', to: TO });
  await bob.say({ t: 'leave' });
  await ada.say({ t: 'meet', at: 0 });
  await settle();
  expect(calls).toEqual([]);
});

it('says once that a game can begin at any time, or within half an hour', async () => {
  const [ada] = await planned();
  await ada.say({ t: 'meet', at: 0 });
  await settle();
  await ada.say({ t: 'meet', at: START + SOON });
  await settle();
  await vi.advanceTimersByTimeAsync(SOON);
  await settle();
  expect(kinds()).toEqual(['now', 'meet']);
});

it('forgets an address that is no good any more, and keeps one whose service is down', async () => {
  const [ada, bob] = await planned();
  answer = 503;
  await ada.say({ t: 'meet', at: START + 6 * HOUR });
  await settle();
  expect(bob.state.you.reminded).toBe(true);
  answer = 410;
  await ada.say({ t: 'meet', at: START + 7 * HOUR });
  await settle();
  expect(bob.state.you.reminded).toBe(false);
  await ada.say({ t: 'meet', at: START + 8 * HOUR });
  await settle();
  expect(calls).toHaveLength(2);
});

it('does not ring all day for a host who cannot make up their mind', async () => {
  const [ada] = await planned();
  for (let i = 1; i <= 30; i++) {
    await ada.say({ t: 'meet', at: START + 5 * HOUR + i * 60_000 });
    await settle();
  }
  expect(calls).toHaveLength(20);
});

it('refuses an address that is not a browser\'s', async () => {
  const [, bob] = await planned();
  await bob.say({ t: 'remind', to: { ...TO, endpoint: 'https://example.com/' } });
  await settle();
  expect(bob.last('error')!.msg).toMatch(/cannot be reached/);
});

it('leaves the plan as it is when a game with teams cannot begin', async () => {
  const [ada, bob] = await planned();
  const cat = await room.phone({ t: 'join', name: 'Cat' });
  await ada.say({ t: 'settings', patch: { teams: 2 } });
  await ada.say({ t: 'team', id: ada.id, team: 0 });
  await ada.say({ t: 'team', id: cat.id, team: 0 });
  await ada.say({ t: 'team', id: bob.id, team: 1 });
  for (const hunting of [0, 1]) {
    await ada.say({ t: 'hunting', team: hunting });
    if (!hunting) {
      await bob.hangUp();
      await vi.advanceTimersByTimeAsync(2 * HOUR);
    }
    await ada.say({ t: 'start' });
    await settle();
    expect(ada.state.game).toMatchObject({ phase: 'lobby', meetAt: START + 5 * HOUR });
    expect(ada.state.players.map((p) => p.name)).toEqual(['Ada', 'Bob', 'Cat']);
  }
  expect(calls).toEqual([]);
});
