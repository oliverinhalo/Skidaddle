import { expect, it, vi } from 'vitest';

const phone = vi.hoisted(() => ({ dark: false, stored: null as string | null, on: { theme: '' } }));
vi.hoisted(() => {
  vi.stubGlobal('matchMedia', () => ({ get matches() { return phone.dark; }, addEventListener: () => {} }));
  vi.stubGlobal('document', { documentElement: { dataset: phone.on, classList: { add: () => {}, remove: () => {} } } });
  vi.stubGlobal('requestAnimationFrame', () => 0);
});
vi.mock('../../src/client/platform', () => ({ native: false, store: { get: () => phone.stored, set: (_: string, to: string) => void (phone.stored = to) } }));

const open = (how: { dark?: boolean; stored?: string }) => {
  Object.assign(phone, { dark: false, stored: null }, how);
  vi.resetModules();
  return import('../../src/client/ui/theme');
};

it('turns to night colours in the dark, and back when it is light', async () => {
  const { darkOutside } = await open({});
  expect(phone.on.theme).toBe('day');
  expect(darkOutside(true)).toBe(true);
  expect(phone.on.theme).toBe('night');
  expect(darkOutside(true), 'once is enough').toBe(false);
  expect(darkOutside(false)).toBe(true);
  expect(phone.on.theme).toBe('day');
  expect(phone.stored, 'nobody chose anything').toBe(null);
});

it('leaves it alone for someone who chose, before or in the dark', async () => {
  const before = await open({ stored: 'day' });
  expect(before.darkOutside(true)).toBe(false);
  expect(phone.on.theme).toBe('day');

  const after = await open({});
  after.darkOutside(true);
  after.setTheme('day');
  expect([phone.on.theme, phone.stored]).toEqual(['day', 'day']);
  expect(after.darkOutside(true)).toBe(false);
  expect(phone.on.theme).toBe('day');
});

it('goes back to choosing by itself', async () => {
  const { darkOutside, setTheme } = await open({ stored: 'day' });
  darkOutside(true);
  setTheme('auto');
  expect([phone.on.theme, phone.stored]).toEqual(['night', null]);
  expect(darkOutside(false)).toBe(true);
  expect(phone.on.theme).toBe('day');
});

it('changes nothing on a phone that is dark already', async () => {
  const { darkOutside } = await open({ dark: true });
  expect(phone.on.theme).toBe('night');
  expect(darkOutside(true)).toBe(false);
  expect(darkOutside(false)).toBe(false);
  expect(phone.on.theme).toBe('night');
});
