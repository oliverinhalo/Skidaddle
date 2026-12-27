import { describe, expect, it } from 'vitest';
import { Said, readingTime } from '../../src/client/said';
import type { Line } from '../../src/shared/protocol';

const NOW = 1_700_000_000_000;
const line = (text: string, more: Partial<Line> = {}): Line => ({ id: 1, from: 'bob', name: 'Bob', to: 'team', text, at: NOW, said: 'part', ...more });

describe('what is new of what people say', () => {
  it('is only what was added to a line, and its end once', () => {
    const said = new Said();
    const first = line('Behind you.');
    expect(said.news([first], NOW)).toEqual([{ line: first, more: 11, first: true, over: false }]);
    // The list comes round again with every other message.
    expect(said.news([first], NOW)).toEqual([]);
    const grown = line('Behind you. Run!');
    expect(said.news([grown], NOW)).toEqual([{ line: grown, more: 5, first: false, over: false }]);
    const whole = line('Behind you. Run!', { said: 'whole' });
    expect(said.news([whole], NOW)).toEqual([{ line: whole, more: 0, first: false, over: true }]);
    // Everything comes again after a break in the signal.
    expect(said.news([{ ...whole }], NOW)).toEqual([]);
  });

  it('is not what was written, or what was said long ago', () => {
    const said = new Said();
    expect(said.news([line('On my way', { said: undefined })], NOW)).toEqual([]);
    expect(said.news([line('Behind you', { said: 'whole', at: NOW - 100_000 })], NOW)).toEqual([]);
    // A press can last a minute, and its last words are still news then.
    expect(said.news([line('Over', { id: 2, said: 'whole', at: NOW - 65_000 })], NOW)).toHaveLength(1);
  });
});

it('stays for as long as it takes to read, within reason', () => {
  expect(readingTime(5)).toBe(4200);
  expect(readingTime(100)).toBeGreaterThan(readingTime(50));
  expect(readingTime(1000)).toBe(12_000);
});
