import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Just enough of React to put something on the screen and take it off again. */
let effects: (() => void | (() => void))[] = [];
vi.mock('react', () => ({
  useRef: (current: unknown) => ({ current }),
  useEffect: (fn: () => void | (() => void)) => void effects.push(fn),
}));
vi.mock('../../src/client/platform', () => ({ native: true }));

let back: typeof import('../../src/client/back');
beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('location', { pathname: '/' });
  back = await import('../../src/client/back');
});
afterEach(() => void (effects = []));

/** As a screen does it that is there from now on. */
function open(go: () => void, lean?: (by: number | null) => void) {
  effects = [];
  back.useBack(go, true, lean);
  const ends = effects.map((fn) => fn());
  return () => ends.forEach((end) => end?.());
}

it('goes back from whatever was opened last', () => {
  const done: string[] = [];
  const menu = open(() => done.push('menu'));
  const rules = open(() => done.push('rules'));
  expect(back.goBack()).toBe(true);
  rules();
  expect(back.goBack()).toBe(true);
  menu();
  expect(back.goBack()).toBe(false);
  expect(done).toEqual(['rules', 'menu']);
});

it('shows the finger only what is on top', () => {
  const [under, top] = [vi.fn(), vi.fn()];
  open(() => {}, under);
  const close = open(() => {}, top);
  back.leanBack(0.4);
  back.leanBack(null);
  expect(top.mock.calls).toEqual([[0.4], [null]]);
  expect(under).not.toHaveBeenCalled();
  close();
  back.leanBack(0.1);
  expect(under).toHaveBeenCalledWith(0.1);
});

it('does not mind a finger where there is nothing to show', () => {
  back.leanBack(0.5);
  open(() => {});
  back.leanBack(0.5);
});

it('says whenever there is something to go back from, and when there is no more', () => {
  const said: boolean[] = [];
  const stop = back.watchSteps((any) => said.push(any));
  const one = open(() => {});
  const two = open(() => {});
  one();
  two();
  stop();
  open(() => {});
  expect(said).toEqual([false, true, true, true, false]);
});
