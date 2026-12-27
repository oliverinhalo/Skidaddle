import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BackgroundUse } from '../../src/client/platform';

/** A stand-in for the phone: what it says now, and what it says once the person has answered. */
let says: BackgroundUse;
let answer: BackgroundUse;
let can = true;
let kept: Record<string, unknown> = {};
const Shell = {
  background: vi.fn(async () => says),
  allowBackground: vi.fn(async () => (says = answer)),
};
let back: () => void = () => {};
const renew = vi.fn();

vi.mock('../../src/client/platform', () => ({
  Shell,
  shellCan: () => can,
  store: { get: (key: string, or: unknown) => kept[key] ?? or, set: (key: string, value: unknown) => void (kept[key] = value) },
}));
vi.mock('../../src/client/location', () => ({ locator: { renew } }));
vi.mock('react', () => ({ useSyncExternalStore: (_: unknown, get: () => unknown) => get() }));

const saving = { allowed: false, restricted: false };
const off = { allowed: false, restricted: true };
const free = { allowed: true, restricted: false };

let app: typeof import('../../src/client/background');
let stop: (() => void) | undefined;
/** Opens the app afresh. What the phone keeps stays. */
async function open(use: BackgroundUse) {
  says = use;
  vi.resetModules();
  app = await import('../../src/client/background');
  stop = app.followBackground();
  await settle();
}
const settle = () => new Promise((done) => setTimeout(done));
const now = () => app.useBackground();

beforeEach(() => {
  can = true;
  kept = {};
  answer = free;
  vi.clearAllMocks();
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: (_: string, fn: () => void) => (back = fn),
    removeEventListener: () => (back = () => {}),
  });
});
afterEach(() => {
  stop?.();
  vi.unstubAllGlobals();
});

it('asks once, and is done when they allow it', async () => {
  await open(saving);
  expect(now()).toEqual({ use: saving, ask: true });
  expect(Shell.allowBackground).not.toHaveBeenCalled();
  await app.allowBackground();
  expect(now()).toEqual({ use: free, ask: false });
  await open(free);
  expect(now().ask).toBe(false);
});

it('takes no for an answer, in Android\'s own question or in ours', async () => {
  answer = saving;
  await open(saving);
  await app.allowBackground();
  expect(now()).toEqual({ use: saving, ask: false });
  await open(saving);
  expect(now().ask).toBe(false);

  kept = {};
  await open(saving);
  app.notNow();
  expect(now().ask).toBe(false);
  await open(saving);
  expect(now().ask).toBe(false);
});

it('brings it up each time the app opens while it is turned off, because then the game stops', async () => {
  kept = { 'background.no': true };
  await open(off);
  expect(now().ask).toBe(true);
  app.notNow();
  expect(now().ask).toBe(false);
  back();
  await settle();
  expect(now().ask).toBe(false);
  await open(off);
  expect(now().ask).toBe(true);
});

it('does not take a look around the settings for a no', async () => {
  answer = off;
  await open(off);
  await app.allowBackground();
  expect(now()).toEqual({ use: off, ask: true });
  // Turned on again there, and Android goes back to saving battery, which is a question of its own.
  answer = saving;
  await app.allowBackground();
  expect(now()).toEqual({ use: saving, ask: true });
});

it('sees what was changed in the settings meanwhile', async () => {
  await open(saving);
  says = free;
  back();
  await settle();
  expect(now()).toEqual({ use: free, ask: false });
});

it('has the location service started again once it is allowed again, which Android does not do by itself', async () => {
  await open(saving);
  says = off;
  back();
  await settle();
  expect(renew).not.toHaveBeenCalled();
  says = saving;
  back();
  await settle();
  back();
  await settle();
  expect(renew).toHaveBeenCalledTimes(1);
});

it('has it started again when it is gone, also when nobody saw that background use was off', async () => {
  await open({ ...free, kept: true });
  back();
  await settle();
  expect(renew).not.toHaveBeenCalled();
  says = { ...free, kept: false };
  back();
  await settle();
  expect(renew).toHaveBeenCalledTimes(1);
});

it('stays quiet on the website, on iPhones and in older apps', async () => {
  can = false;
  await open(saving);
  back();
  expect(now()).toEqual({ use: null, ask: false });
  expect(Shell.background).not.toHaveBeenCalled();
});
