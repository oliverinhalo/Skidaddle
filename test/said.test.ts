import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wordsIn } from '../src/server/scribe';
import { Packer, unpack } from '../src/shared/adpcm';
import { offset } from '../src/shared/geo';
import { LINES_KEPT, type Line, SAID_LENGTH, VOICE } from '../src/shared/protocol';
import type { Settings } from '../src/shared/settings';
import { Room, type Socket } from './room';

const CENTER = { lat: 51.5073, lng: -0.1657 };
const FRAME = 160;
let room: Room;
let phones: Socket[];
/** What the model was sent, and what it says to each when its turn comes. */
let asked: { audio: string; initial_prompt: string }[];
let answer: (piece: number) => Promise<unknown> | unknown;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_700_000_000_000 });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  asked = [];
  answer = (piece) => ({ text: `Words ${piece}.` });
});
afterEach(() => void vi.useRealTimers());

const AI = { run: async (_: string, input: (typeof asked)[number]) => answer(asked.push(input)) };
const later = <T>(ms: number, what: T) => new Promise<T>((done) => setTimeout(done, ms, what));
const sleep = (seconds: number) => vi.advanceTimersByTimeAsync(seconds * 1000);

/** The first phone hosts and hunts, and the rest run. */
async function begin(players: number, patch: Partial<Settings> = {}, env: Record<string, unknown> = { AI }) {
  room = await Room.open(false, env);
  phones = [];
  for (let i = 0; i < players; i++) phones.push(await room.phone({ t: 'join', name: `P${i}`, hostKey: i ? undefined : room.hostKey }));
  await sleep(1);
  const [ada] = phones;
  await ada.say({ t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
  await ada.say({ t: 'pin', id: ada.id, pin: 'hunter' });
  await ada.say({ t: 'settings', patch: { infection: false, headStart: 0, ...patch } });
  await ada.say({ t: 'start' });
  for (const [i, p] of phones.entries()) await p.say({ t: 'loc', ...offset(CENTER, i * 5, i * 40), acc: 5 });
  await sleep(1);
}

/** Frames of a voice, or of next to nothing. */
const frame = (loud: number) => [...new Packer().pack(Float32Array.from({ length: VOICE.frame }, (_, i) => loud * Math.sin(i / 8)))];
const VOICED = frame(0.3);
const SILENT = frame(0.001);
async function hears(p: Socket, seconds: number, what = VOICED) {
  for (let i = 0; i < Math.round((seconds * 1000) / FRAME); i++) {
    await p.sound(...what);
    await vi.advanceTimersByTimeAsync(FRAME);
  }
}
const press = (p: Socket, to: 'team' | 'all' = 'team') => p.say({ t: 'talk', to, on: true });
const letGo = (p: Socket, to: 'team' | 'all' = 'team') => p.say({ t: 'talk', to, on: false });
async function speak(p: Socket, seconds: number, to: 'team' | 'all' = 'team') {
  await press(p, to);
  await hears(p, seconds);
  await letGo(p, to);
}

const lines = (p: Socket): Line[] => p.got.flatMap((m) => (m.t === 'said' ? m.lines : []));
const read = (p: Socket) => lines(p).map((l) => l.text);
/** Seconds of sound in a file that went to the model. */
const length = ({ audio }: { audio: string }) => {
  const file = Buffer.from(audio, 'base64');
  expect(file.toString('latin1', 0, 4) + file.toString('latin1', 8, 16)).toBe('RIFFWAVEfmt ');
  expect([file.readUInt32LE(4), file.readUInt32LE(24), file.readUInt32LE(40)]).toEqual([file.length - 8, VOICE.rate, file.length - 44]);
  return (file.length - 44) / 2 / VOICE.rate;
};

describe('who gets the words', () => {
  it('is whoever heard them, and never the other side', async () => {
    // Two on each side, and Eve only has the code.
    await begin(4, { hunters: 2 });
    const eve = await room.phone({ t: 'join', name: 'Eve' });
    const side = (role: string) => phones.filter((p) => p.state.you.role === role);
    const [[ann, abe], [bob, cat]] = [side('hunter'), side('runner')];
    await speak(bob, 2);
    await sleep(1);
    for (const p of [bob, cat]) expect(read(p)).toEqual(['Words 1.']);
    expect(lines(cat)[0]).toMatchObject({ from: bob.id, name: bob.state.players.find((p) => p.id === bob.id)!.name, to: 'team', said: 'whole' });
    await speak(ann, 2);
    await sleep(1);
    for (const p of [ann, abe]) expect(read(p)).toEqual(['Words 2.']);
    for (const p of [bob, cat]) expect(read(p)).toEqual(['Words 1.']);
    expect(read(eve)).toEqual([]);
    // Not to anyone who comes back, either.
    for (const [p, theirs] of [[abe, 'Words 2.'], [cat, 'Words 1.']] as const) {
      const token = p.last('welcome')!.token;
      await p.hangUp();
      expect(read(await room.phone({ t: 'resume', token }))).toEqual([theirs]);
    }
  });

  it('is only your own team, in a game with teams', async () => {
    room = await Room.open(false, { AI });
    phones = [];
    for (let i = 0; i < 6; i++) phones.push(await room.phone({ t: 'join', name: `P${i}`, hostKey: i ? undefined : room.hostKey }));
    const [ada] = phones;
    await ada.say({ t: 'zone', zone: { type: 'circle', center: CENTER, radius: 500 } });
    await ada.say({ t: 'settings', patch: { teams: 3, headStart: 0 } });
    await ada.say({ t: 'start' });
    await sleep(1);
    const team = (p: Socket) => p.state.players.find((q) => q.id === p.id)!.team;
    const bob = phones.find((p) => p.state.you.role === 'runner')!;
    await speak(bob, 2);
    await sleep(1);
    for (const p of phones) expect(read(p)).toEqual(team(p) === team(bob) ? ['Words 1.'] : []);
    expect(phones.filter((p) => read(p).length)).toHaveLength(2);
  });

  it('is everyone, for what is said to everyone, but not whoever joins later', async () => {
    await begin(3);
    const [ada, bob, cat] = phones;
    await speak(ada, 2, 'all');
    await sleep(1);
    for (const p of [ada, bob, cat]) expect(lines(p)).toEqual([expect.objectContaining({ text: 'Words 1.', to: 'all' })]);
    const eve = await room.phone({ t: 'join', name: 'Eve' });
    expect(read(eve)).toEqual([]);
    // It is still there after the next round is set up, for those who heard it.
    await ada.say({ t: 'end' });
    await ada.say({ t: 'again' });
    await sleep(1);
    const token = bob.last('welcome')!.token;
    await bob.hangUp();
    expect(read(await room.phone({ t: 'resume', token }))).toEqual(['Words 1.']);
  });

  it('stops with whoever is caught in the middle of a press, as the sound does', async () => {
    await begin(4, { infection: true });
    const [ada, bob, cat, dan] = phones;
    answer = (piece) => later(3000, { text: `Words ${piece}.` });
    await press(bob);
    await hears(bob, 2);
    // Cat hunts from here on. She heard the first part, and nothing after it.
    await ada.say({ t: 'catch', tag: cat.state.you.tag });
    expect(cat.state.you.role).toBe('hunter');
    await hears(bob, 2);
    await letGo(bob);
    await sleep(5);
    expect(read(cat)).toEqual(['Words 1.']);
    for (const p of [bob, dan]) expect(read(p)).toEqual(['Words 1.', 'Words 2.']);
    expect(new Set(lines(dan).map((l) => l.id)).size).toBe(2);
    expect(read(ada)).toEqual([]);
    // What the hunters say now is for her, and not for the runners.
    await speak(ada, 2);
    await sleep(5);
    expect(read(cat).at(-1)).toBe('Words 3.');
    for (const p of [bob, dan]) expect(read(p)).toHaveLength(2);
  });

  it('is settled when it is said, not when the words are there', async () => {
    await begin(4, { infection: true });
    const [ada, bob, cat, dan] = phones;
    answer = () => later(5000, { text: 'Behind the boat house.' });
    // The talker is caught, which cuts them off. Their words go to the runners who heard them, and no hunter.
    await press(bob);
    await hears(bob, 2);
    await ada.say({ t: 'catch', tag: bob.state.you.tag });
    // And somebody who was no part of it is a runner by the time there are words.
    const eve = await room.phone({ t: 'join', name: 'Eve' });
    await sleep(1);
    await ada.say({ t: 'role', id: eve.id, role: 'runner' });
    await sleep(6);
    expect(eve.state.you.role).toBe('runner');
    for (const p of [bob, cat, dan]) expect(read(p)).toEqual(['Behind the boat house.']);
    for (const p of [ada, eve]) expect(read(p)).toEqual([]);
  });

  it('is nobody, once the sides have been drawn again', async () => {
    await begin(3);
    const [ada, bob, cat] = phones;
    answer = () => later(5000, { text: 'Behind the boat house.' });
    await speak(bob, 2);
    await ada.say({ t: 'end' });
    await ada.say({ t: 'again' });
    await sleep(6);
    for (const p of [ada, bob, cat]) expect(read(p)).toEqual([]);
  });

  it('is nobody when the host has turned it off, and the voice goes on', async () => {
    await begin(3, { captions: false });
    const [, bob, cat] = phones;
    await speak(bob, 3);
    await sleep(1);
    expect(asked).toEqual([]);
    expect(read(cat)).toEqual([]);
    expect(cat.heard.length).toBeGreaterThan(15);
  });

  it('does not ask for words that nobody else could hear', async () => {
    await begin(2);
    await speak(phones[1], 3);
    await sleep(1);
    expect(asked).toEqual([]);
  });
});

describe('a long press', () => {
  it('comes in pieces that grow into one line, in order', async () => {
    await begin(3);
    const [, bob, cat] = phones;
    // The first takes longer than the second.
    answer = (piece) => later(piece === 1 ? 8000 : 1000, { text: ` Words ${piece}. ` });
    await press(bob);
    await hears(bob, 4);
    await hears(bob, 0.32, SILENT);
    expect(asked).toHaveLength(1);
    await hears(bob, 6.4);
    await hears(bob, FRAME / 1000, SILENT);
    await hears(bob, 1.6);
    expect(read(cat)).toEqual(['Words 1.', 'Words 1. Words 2.']);
    await letGo(bob);
    await sleep(2);
    expect(read(cat)).toEqual(['Words 1.', 'Words 1. Words 2.', 'Words 1. Words 2. Words 3.']);
    expect(lines(cat).map((l) => l.said)).toEqual(['part', 'part', 'whole']);
    expect(new Set(lines(cat).map((l) => `${l.id} ${l.at}`)).size).toBe(1);
    // Not a moment of it was left out or sent twice.
    expect(asked.map(length).reduce((a, b) => a + b)).toBeCloseTo((cat.heard.length * FRAME) / 1000);
  });

  it('is cut where somebody takes a breath, and never waits longer than seven seconds', async () => {
    await begin(3);
    const [, bob] = phones;
    await press(bob);
    // Too soon to stop, then the gap between two words, and then a breath.
    await hears(bob, 0.96);
    await hears(bob, 0.32, SILENT);
    await hears(bob, 0.96);
    await hears(bob, FRAME / 1000, SILENT);
    await hears(bob, 0.8);
    expect(asked).toEqual([]);
    await hears(bob, 0.32, SILENT);
    expect(asked.map(length)).toEqual([expect.closeTo(3.52)]);
    // After five seconds the gap is enough.
    await hears(bob, 5.12);
    await hears(bob, FRAME / 1000, SILENT);
    // Somebody who never stops at all, but is a little quieter once.
    await hears(bob, 4.8);
    await hears(bob, FRAME / 1000, frame(0.1));
    await hears(bob, 4);
    await letGo(bob);
    await sleep(1);
    expect(asked.map(length).slice(1)).toEqual([5.28, 4.96, 4].map((s) => expect.closeTo(s)));
  });

  it('does not send the silence before the first word', async () => {
    await begin(3);
    const [, bob, cat] = phones;
    await press(bob);
    await hears(bob, 4.8, SILENT);
    await hears(bob, 1.6);
    await letGo(bob);
    await sleep(1);
    expect(asked.map(length)).toEqual([expect.closeTo(1.6 + 4.8 % 2.08, 1)]);
    expect(lines(cat).map((l) => l.said)).toEqual(['whole']);
  });

  it('is over even when its end was silence', async () => {
    await begin(3);
    const [, bob, cat] = phones;
    await press(bob);
    await hears(bob, 6.4);
    await hears(bob, 2, SILENT);
    await sleep(1);
    expect(lines(cat).map((l) => l.said)).toEqual(['part']);
    await letGo(bob);
    await sleep(1);
    expect(lines(cat).map((l) => [l.text, l.said])).toEqual([['Words 1.', 'part'], ['Words 1.', 'whole']]);
    expect(asked).toHaveLength(1);
  });

  it('does not get longer than anyone can talk', async () => {
    await begin(3);
    const [, bob, cat] = phones;
    answer = () => ({ text: 'no '.repeat(800) });
    await speak(bob, 2);
    await sleep(1);
    expect(read(cat)[0].length).toBeLessThanOrEqual(SAID_LENGTH);
  });
});

describe('what the model is told', () => {
  const says = async (p: Socket, language: string) => {
    answer = () => ({ text: 'Words.', transcription_info: { language } });
    await speak(p, 1.6, 'all');
    await sleep(1);
    return asked.at(-1)!.initial_prompt;
  };
  const NAMES = 'P0, P1, P2.';

  it('is who is playing, so that it can write their names, and what the game is about once somebody speaks English', async () => {
    await begin(3);
    const [ada, bob] = phones;
    await ada.say({ t: 'grant', id: bob.id, ok: true });
    expect(await says(ada, 'en')).toBe(NAMES);
    expect(await says(ada, 'en')).toMatch(/^Hide and seek.* hunters.* P0, P1, P2\.$/);
    // Bob has said nothing yet, but his friends speak English. He does not.
    expect(await says(bob, 'de')).toMatch(/hunters/);
    expect(await says(bob, 'de')).toBe(NAMES);
    expect(await says(ada, 'en')).toMatch(/hunters/);
  });

  it('is only the names among people who speak something else', async () => {
    await begin(3);
    const [ada, bob] = phones;
    await ada.say({ t: 'grant', id: bob.id, ok: true });
    for (const p of [ada, bob, ada]) expect(await says(p, 'fr')).toBe(NAMES);
  });
});

describe('what is not worth reading', () => {
  it('is never sent to the model when it is silent, or too short for a word', async () => {
    await begin(3);
    const [, bob] = phones;
    await press(bob);
    await hears(bob, 9, SILENT);
    await letGo(bob);
    await speak(bob, FRAME / 1000);
    await sleep(1);
    expect(asked).toEqual([]);
  });

  it.each([
    '', ' ', '.', '...', ' you', 'You', 'Thank you.', ' Thank you very much.', 'Thank you. Thank you. Thank you.', 'Bye.', 'Thanks for watching!', 'Thank you for watching.',
    '♪', '♪ ♪', '[Music]', '(wind blowing)', '*coughs*', 'Please subscribe to my channel.', 'Subtitles by the Amara.org community',
    'Hide and seek outdoors: hunters, runners, the zone, a ping, a decoy. Ada, Bob.', 'Hunters, runners, the zone.',
    `${'thank you '.repeat(300)}`, null, undefined, 7,
  ])('is what the model makes of silence: %j', (text) => expect(wordsIn(text)).toBe(''));

  it.each([
    'Go', 'You go left.', 'Thank you, Bob, I am free', 'Thanks for watching my back', 'He is by the gate, bye', 'Two hunters in the zone', 'I used a decoy, then a ping came', 'Hinter dem Haus', '木の後ろにいる', '50 metres',
  ])('is not what somebody says: %j', (text) => expect(wordsIn(text)).toBe(text));

  it('goes from around the words', () => expect(wordsIn(' [Music]  Behind the\n wall ♪')).toBe('Behind the wall'));

  it('makes no line', async () => {
    await begin(3);
    answer = () => ({ text: 'Thank you.' });
    await speak(phones[1], 2);
    await sleep(1);
    expect(read(phones[2])).toEqual([]);
  });
});

describe('without words', () => {
  /** What Cat hears of three presses, whatever becomes of the words. */
  async function heard() {
    const [, bob, cat] = phones;
    for (let i = 0; i < 3; i++) await speak(bob, 11);
    await sleep(60);
    expect(cat.got.filter((m) => m.t === 'talk').map((m) => m.on)).toEqual([true, false, true, false, true, false]);
    return cat.heard.length;
  }
  const ALL = 3 * Math.round(11_000 / FRAME);

  it('the voice goes on where there is no model', async () => {
    await begin(3, {}, {});
    expect(await heard()).toBe(ALL);
    expect(read(phones[2])).toEqual([]);
  });

  it.each([
    ['fails', () => Promise.reject(new Error('4006: you have used up your daily free allocation of 10,000 neurons'))],
    ['fails at once', () => { throw new Error('Binding AI needs to be run remotely'); }],
    ['never answers', () => new Promise(() => {})],
    ['answers nonsense', () => undefined],
  ])('the voice goes on when the model %s', async (_, how) => {
    await begin(3);
    answer = how;
    expect(await heard()).toBe(ALL);
    expect(asked.length).toBeGreaterThan(3);
    expect(read(phones[2])).toEqual([]);
  });

  it('gives up on one piece that is too slow, and not on the next', async () => {
    await begin(3);
    answer = (piece) => (piece === 1 ? new Promise(() => {}) : { text: 'Over here.' });
    await speak(phones[1], 2);
    await sleep(30);
    await speak(phones[1], 2);
    await sleep(1);
    expect(read(phones[2])).toEqual(['Over here.']);
  });
});

it('leaves something of the day\'s allowance for other games', async () => {
  await begin(3);
  const [ada, bob] = phones;
  await ada.say({ t: 'end' });
  for (let i = 0; i < 45; i++) await speak(ada, 59.2, 'all');
  await sleep(1);
  const minutes = asked.map(length).reduce((a, b) => a + b) / 60;
  expect(minutes).toBeGreaterThan(39.8);
  expect(minutes).toBeLessThan(40.2);
  const words = lines(bob).length;
  // Not after the server has started again, and not in the next round. The voice goes on.
  await ada.say({ t: 'again' });
  await sleep(11);
  await room.wake();
  bob.heard.length = 0;
  await speak(ada, 5, 'all');
  await sleep(1);
  expect(bob.heard.length).toBeGreaterThan(25);
  expect(lines(bob).length).toBe(words);
}, 60_000);

it('keeps no sound once the model has it, and never writes any down', async () => {
  await begin(3);
  const [, bob] = phones;
  const talks = () => [...(room.object as unknown as { talks: Map<string, { notes: { scribe: { sound: unknown[] } } }> }).talks.values()];
  await press(bob);
  await hears(bob, 3);
  const { scribe } = talks()[0].notes;
  expect(scribe.sound.length).toBeGreaterThan(10);
  await hears(bob, 4);
  await hears(bob, FRAME / 1000, SILENT);
  expect(scribe.sound).toEqual([]);
  await hears(bob, 2);
  await letGo(bob);
  expect(scribe.sound).toEqual([]);
  expect(talks()).toEqual([]);
  await sleep(11);
  const stored = JSON.stringify([...room.kv]);
  expect(stored).toContain('Words 1. Words 2.');
  expect(stored).not.toContain(asked[0].audio.slice(1000, 1040));
  expect(stored.length).toBeLessThan(20_000);
});

it('lets the server sleep again as soon as the words are there', async () => {
  await begin(3);
  const [ada, bob] = phones;
  await ada.say({ t: 'end' });
  await sleep(15);
  const idle = vi.getTimerCount();
  answer = () => later(2000, { text: 'Well played.' });
  await speak(ada, 2, 'all');
  expect(vi.getTimerCount()).toBeGreaterThan(idle);
  await sleep(5);
  expect(read(bob)).toEqual(['Well played.']);
  expect(vi.getTimerCount()).toBe(idle);
});

it('finishes a line that the server was still working on when it went down', async () => {
  await begin(3);
  const [, bob, cat] = phones;
  await press(bob);
  await hears(bob, 4);
  await hears(bob, 0.32, SILENT);
  await sleep(11);
  expect(lines(cat).at(-1)!.said).toBe('part');
  const token = cat.last('welcome')!.token;
  for (const p of phones) p.close(1006);
  await room.wake();
  expect(lines(await room.phone({ t: 'resume', token }))).toEqual([expect.objectContaining({ text: 'Words 1.', said: 'whole' })]);
});

it('never lets talk push out what people wrote, or keep anyone from writing', async () => {
  await begin(3);
  const [, bob, cat] = phones;
  await bob.say({ t: 'text', to: 'team', text: 'Meet at the gate' });
  for (let i = 0; i < LINES_KEPT + 5; i++) {
    await speak(bob, 0.5);
    await sleep(1);
  }
  for (let i = 0; i < 5; i++) await bob.say({ t: 'text', to: 'team', text: `Quick ${i}` });
  expect(bob.count('error')).toBe(0);
  const token = cat.last('welcome')!.token;
  await cat.hangUp();
  const back = await room.phone({ t: 'resume', token });
  expect(back.last('lines')!.lines.map((l) => l.text)).toEqual(['Meet at the gate', ...Array.from({ length: 5 }, (_, i) => `Quick ${i}`)]);
  expect(back.last('lines')!.lines.some((l) => l.said)).toBe(false);
  expect(lines(back)).toHaveLength(LINES_KEPT);
  expect(lines(back).at(-1)!.text).toBe(`Words ${LINES_KEPT + 5}.`);
}, 60_000);

it('sends the model what was said, and not a copy that went wrong', async () => {
  await begin(3);
  await speak(phones[1], 1);
  const file = Buffer.from(asked[0].audio, 'base64');
  const first = unpack(new Uint8Array(VOICED));
  for (let i = 0; i < 2000; i += 97) expect(file.readInt16LE(44 + i * 2) / 32767).toBeCloseTo(first[i], 3);
});
