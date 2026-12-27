import { beforeEach, describe, expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ native: true, hidden: false, mini: false, sent: [] as { id: number; body: string; isExactNotification?: boolean }[] }));
vi.stubGlobal('navigator', {});
vi.stubGlobal('window', { addEventListener() {} });
vi.stubGlobal('document', {
  get hidden() { return phone.hidden; },
  addEventListener() {},
  documentElement: { hasAttribute: (name: string) => name === 'data-mini' && phone.mini },
});
vi.mock('../../src/client/platform', () => ({
  Shell: {}, hasShell: false, isIOS: false,
  get native() { return phone.native; },
  store: { get: (_: string, fallback: unknown) => fallback, set() {} },
}));
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { schedule: async ({ notifications }: { notifications: typeof phone.sent }) => void phone.sent.push(...notifications) },
}));
const { notify } = await import('../../src/client/fx');

/** What the phone puts above everything else when news comes. */
const news = async (how: Partial<typeof phone>) => {
  Object.assign(phone, { native: true, hidden: false, mini: false }, how);
  notify('Bob: over here');
  await vi.dynamicImportSettled();
  return phone.sent.length;
};

describe('news outside the app', () => {
  beforeEach(() => void (phone.sent = []));

  it('comes with the phone in a pocket', async () => expect(await news({ hidden: true })).toBe(1));
  it('comes while the map floats, where there is no room to read it', async () => expect(await news({ mini: true })).toBe(1));
  it('stays away while the game is on the screen', async () => expect(await news({})).toBe(0));
  it('never waits for leave to set an alarm clock, which Android would open its settings for', async () => {
    await news({ hidden: true });
    expect(phone.sent).toEqual([expect.objectContaining({ body: 'Bob: over here', isExactNotification: false })]);
  });
  it('is only for the apps', async () => expect(await news({ native: false, hidden: true })).toBe(0));
});

it('lets a message that grows take the place of what came before, and no other message', async () => {
  Object.assign(phone, { native: true, hidden: true, mini: false });
  phone.sent.length = 0;
  notify('Bob: behind', { as: 700_001 });
  notify('Bob: behind you', { as: 700_001 });
  notify('Cat: on my way');
  await vi.dynamicImportSettled();
  const ids = phone.sent.map((n) => n.id);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[0]);
});
