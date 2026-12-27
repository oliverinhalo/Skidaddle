import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ on: true, level: 0.8, tells: true, stored: {} as Record<string, unknown>, tried: 0 }));
vi.mock('../../src/client/fx', () => ({
  soundOn: () => phone.on,
  setSound: (on: boolean) => void (phone.on = on),
  tryOut: async () => void phone.tried++,
}));
vi.mock('../../src/client/platform', () => ({
  Shell: { turnUp: async () => ({ level: (phone.level = 0.7) }) },
  get readVolume() { return phone.tells ? async () => ({ level: phone.level }) : null; },
  shellCan: () => phone.tells,
  store: { get: (key: string, fallback: unknown) => phone.stored[key] ?? fallback, set: (key: string, value: unknown) => void (phone.stored[key] = value) },
}));
vi.stubGlobal('document', { visibilityState: 'visible' });

const open = async (how: Partial<typeof phone>) => {
  Object.assign(phone, { on: true, level: 0.8, tells: true, stored: {}, tried: 0 }, how);
  vi.resetModules();
  const sound = await import('../../src/client/sound');
  if (phone.tells) await sound.look();
  return sound;
};

describe('whether a phone will be heard', () => {
  beforeEach(() => void vi.useRealTimers());

  it('has nothing to say about one that is on and turned up', async () => expect((await open({})).hush()).toBe(null));
  it('sees that the volume is down', async () => expect((await open({ level: 0.1 })).hush()).toBe('down'));
  it('puts the switch in the game before the volume', async () => expect((await open({ on: false, level: 0.1 })).hush()).toBe('off'));

  it('turns up the phone and switches on the game, with a sound to show for it', async () => {
    const sound = await open({ on: false, level: 0 });
    await sound.turnUp();
    expect(phone).toMatchObject({ on: true, level: 0.7, tried: 1 });
    expect(sound.hush()).toBe(null);
  });

  it('leaves a phone alone that is loud enough', async () => {
    const sound = await open({ on: false, level: 1 });
    await sound.turnUp();
    expect(phone.level).toBe(1);
  });

  it('asks where the phone does not tell, and again the next day', async () => {
    const sound = await open({ tells: false });
    expect(sound.hush()).toBe('unsure');
    sound.heard();
    expect(sound.hush()).toBe(null);
    vi.useFakeTimers({ now: Date.now() + 24 * 3600_000 });
    expect(sound.hush()).toBe('unsure');
  });
});
