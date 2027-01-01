import { expect, it, vi } from 'vitest';

vi.hoisted(() => void vi.stubGlobal('matchMedia', () => ({ matches: false })));
const { letGo } = await import('../../src/client/ui/motion');

/** Where it is in every picture, and how long one lasts. */
function slide(from: number, speed: number) {
  const [frames, { duration }] = letGo(from, speed, (at) => ({ offset: null, at }));
  return { at: frames.map((f) => f.at as number), each: (duration as number) / (frames.length - 1) };
}

it('begins where the finger let go, and ends where it belongs', () => {
  for (const [from, speed] of [[120, 0], [120, -1.5], [-300, 2], [40, 0.4]]) {
    const { at, each } = slide(from, speed);
    expect(at[0]).toBe(from);
    expect(at.at(-1)).toBe(0);
    expect(Math.abs(at.at(-2)!), 'it does not jump at the end').toBeLessThan(1);
    expect(each * (at.length - 1), 'nobody waits for it').toBeLessThan(820);
  }
});

it('goes on as fast as the finger was going', () => {
  for (const speed of [-2, -0.8, 0.6, 2]) {
    const { at, each } = slide(0, speed);
    const first = (at[1] - at[0]) / each;
    expect(first / speed).toBeGreaterThan(0.7);
    expect(first / speed).toBeLessThanOrEqual(1);
  }
});

it('never shoots far past its place, however hard it was thrown', () => {
  const { at } = slide(0, -40);
  expect(Math.min(...at)).toBeGreaterThan(-62);
  expect(Math.max(...slide(200, 0).at.slice(1)), 'let go of without a push, it only comes back').toBeLessThan(200);
  expect(Math.min(...slide(200, 0).at)).toBe(0);
});
