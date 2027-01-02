import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ClientMsg } from '../src/shared/protocol';
import type { Zone } from '../src/shared/zone';
import { Room, type Socket } from './room';

const ZONE: Zone = { type: 'circle', center: { lat: 51.5, lng: -0.12 }, radius: 400 };
let room: Room;

beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2027, 0, 2, 12) }); });
afterEach(() => { vi.useRealTimers(); });

/** Ada hosts, Bob and Cat play. */
async function begin(bob?: string) {
  room = await Room.open();
  const ada = await room.phone({ t: 'join', name: 'Ada', hostKey: room.hostKey });
  const old = await room.phone({ t: 'join', name: 'Bob' }, bob);
  const cat = await room.phone({ t: 'join', name: 'Cat' });
  await ada.say({ t: 'zone', zone: ZONE });
  for (const s of [ada, old, cat]) await s.say({ t: 'loc', lat: 51.5, lng: -0.12, acc: 5 } as ClientMsg);
  await tick();
  await ada.say({ t: 'pin', id: ada.id, pin: 'hunter' });
  return { ada, old, cat };
}
const tick = (ms = 1500) => vi.advanceTimersByTimeAsync(ms);
const key = (s: Socket) => s.last('welcome')!.token;
const names = (s: Socket) => s.state.players.map((p) => p.name);

it('lets the host say that somebody new is Bob on another phone', async () => {
  const { ada, old, cat } = await begin();
  await ada.say({ t: 'start' });
  await tick();
  const was = { id: old.id, tag: old.state.you.tag, key: key(old) };
  expect(old.state.you.role).toBe('runner');
  const next = await room.phone({ t: 'join', name: 'bob' });
  await tick();
  expect(next.state.you.role).toBe('out');
  // Bob's phone is still there, so this is somebody else for now.
  expect(ada.state.you.alike).toBeUndefined();
  await old.hangUp();
  await tick();
  expect(ada.state.you.alike).toEqual([{ id: next.id, was: was.id }]);
  expect(cat.state.you.alike).toBeUndefined();

  // Only the host can say so.
  await cat.say({ t: 'same', id: next.id, yes: true });
  expect(names(cat)).toHaveLength(4);
  await next.say({ t: 'text', to: 'all', text: 'It is me', n: 1 } as ClientMsg);
  await ada.say({ t: 'same', id: next.id, yes: true });
  await tick();
  expect(next.id).toBe(was.id);
  expect(next.state.you).toMatchObject({ role: 'runner', tag: was.tag });
  expect(names(ada)).toEqual(['Ada', 'Bob', 'Cat']);
  expect(ada.state.players[1].online).toBe(true);
  expect(ada.state.you.alike).toBeUndefined();

  // What is numbered from here on still counts.
  await next.say({ t: 'battery', low: 9, n: 2 } as ClientMsg);
  await tick();
  expect(next.state.players[1].battery).toBe(9);
  // The old phone wakes up, and cannot push the new one out.
  const woken = await room.phone({ t: 'resume', token: was.key });
  expect(woken.last('bye')?.why).toBe('gone');
  expect(next.readyState).toBe(WebSocket.OPEN);
  // The new one loses signal, and is back as Bob.
  const now = key(next);
  await next.hangUp();
  const again = await room.phone({ t: 'resume', token: now });
  await tick();
  expect(again.id).toBe(was.id);
});

it('gives nobody a beacon twice after one of them is gone from the list', async () => {
  const { ada, old } = await begin();
  for (const s of [ada, old]) await s.say({ t: 'witness', on: true });
  await ada.say({ t: 'start' });
  const next = await room.phone({ t: 'join', name: 'Bob' });
  const dan = await room.phone({ t: 'join', name: 'Dan' });
  await tick();
  await ada.say({ t: 'role', id: dan.id, role: 'runner' });
  await old.hangUp();
  await ada.say({ t: 'same', id: next.id, yes: true });
  const eve = await room.phone({ t: 'join', name: 'Eve' });
  await tick();
  await ada.say({ t: 'role', id: eve.id, role: 'runner' });
  const beacons = (room.object as unknown as { game: { d: { players: { beacon: string }[] } } }).game.d.players.map((p) => p.beacon).filter(Boolean);
  expect(beacons.length).toBeGreaterThan(3);
  expect(new Set(beacons).size).toBe(beacons.length);
});

it('takes no for an answer, and does not ask about somebody who already plays', async () => {
  const { ada, old } = await begin();
  await ada.say({ t: 'start' });
  const next = await room.phone({ t: 'join', name: 'Bob' });
  await old.hangUp();
  await tick();
  await ada.say({ t: 'same', id: next.id, yes: false });
  await tick();
  expect(ada.state.you.alike).toBeUndefined();
  expect(names(ada)).toEqual(['Ada', 'Bob', 'Cat', 'Bob 2']);

  const third = await room.phone({ t: 'join', name: 'Bob' });
  await tick();
  expect(ada.state.you.alike).toHaveLength(1);
  await ada.say({ t: 'role', id: third.id, role: 'hunter' });
  await tick();
  expect(ada.state.you.alike).toBeUndefined();
  await ada.say({ t: 'same', id: third.id, yes: true });
  expect(names(ada)).toHaveLength(5);
});

it('asks in the lobby too', async () => {
  const { ada, old } = await begin();
  await ada.say({ t: 'pin', id: old.id, pin: 'hunter' });
  await old.hangUp();
  const next = await room.phone({ t: 'join', name: 'Bob' });
  await tick();
  expect(next.state.players.at(-1)!.name).toBe('Bob 2');
  await ada.say({ t: 'same', id: next.id, yes: true });
  await tick();
  expect(names(next)).toEqual(['Ada', 'Bob', 'Cat']);
  expect(next.state.players[1].pin).toBe('hunter');
});

it('knows whoever is signed in without asking, but leaves two phones that are both there alone', async () => {
  const { ada, old } = await begin('bobs-account');
  await ada.say({ t: 'start' });
  const second = await room.phone({ t: 'join', name: 'Bob' }, 'bobs-account');
  await tick();
  expect(second.state.players.at(-1)!.name).toBe('Bob 2');
  const was = { id: old.id, key: key(old) };
  await old.hangUp();
  // The same name is not enough.
  const other = await room.phone({ t: 'join', name: 'Bob' }, 'another-account');
  await tick();
  expect(other.id).not.toBe(was.id);
  const next = await room.phone({ t: 'join', name: 'Bob' }, 'bobs-account');
  await tick();
  expect(next.id).toBe(was.id);
  expect(next.state.you.role).toBe('runner');
  const woken = await room.phone({ t: 'resume', token: was.key });
  expect(woken.last('bye')?.why).toBe('gone');
});
