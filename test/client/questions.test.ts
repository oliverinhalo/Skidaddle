import { describe, expect, it, vi } from 'vitest';
import { askedWords, clueWords, questionsLeft, shareOf } from '../../src/client/questions';
import { fromXY } from '../../src/shared/geo';
import type { Ask, Clue } from '../../src/shared/questions';
import type { ZoneState } from '../../src/shared/zone';

vi.hoisted(() => vi.stubGlobal('navigator', { language: 'en-GB' }));
vi.mock('../../src/client/net', () => ({ net: { now: () => 0 } }));

const C = { lat: 51.5, lng: -0.1 };
const at = (x: number, y = 0) => fromXY({ x, y }, C);
const circle = { c: C, r: 500 };
const zone: ZoneState = { base: { type: 'circle', center: C, radius: 500 }, from: circle, to: circle, stage: 0, stages: 0, start: Infinity, end: Infinity };
const clue = (ask: Ask, yes: string[], no: string[], spot = C, metres = 200): Clue => ({ by: 'ada', ask, at: spot, metres, yes, no });
const nameOf = (id: string) => id[0].toUpperCase() + id.slice(1);

describe('what a question brought', () => {
  it('names who it is true of first, and then the others', () => {
    expect(clueWords(clue('near', ['bob'], ['cat']), 'you', nameOf)).toBe('Within 200 m of you: Bob. Further away: Cat.');
    expect(clueWords(clue('north', ['bob', 'cat'], []), 'you', nameOf)).toBe('North of you: Bob and Cat.');
    expect(clueWords(clue('east', [], ['bob', 'cat', 'dan']), 'Ada', nameOf)).toBe('West of Ada: Bob, Cat and Dan.');
    expect(clueWords(clue('middle', ['bob'], ['cat']), 'Ada', nameOf)).toBe('Nearer the middle than Ada: Bob. Further out: Cat.');
  });

  it('counts a crowd, and says when there is nobody to tell of', () => {
    expect(clueWords(clue('north', ['a', 'b', 'c', 'd', 'e'], ['bob']), 'you', nameOf)).toBe('North of you: 5 runners. South: Bob.');
    expect(clueWords(clue('north', [], []), 'you', nameOf)).toBe('No answer. The last ping saw nobody.');
  });

  it('tells a runner what is known, and when it was the decoy that answered', () => {
    const asked = (ask: Ask, yes: boolean, decoy?: true) => askedWords({ kind: 'asked', id: 'ada', ask, metres: 200, yes, ...(decoy && { decoy }) }, 'Ada');
    expect(asked('near', true)).toBe('Ada knows you were within 200 m of them');
    expect(asked('near', false)).toBe('Ada knows you were more than 200 m away');
    expect(asked('middle', false)).toBe('Ada knows you were further out than them');
    expect(asked('east', true, true)).toBe('Ada thinks you were east of them. That was your decoy.');
  });

  it('counts the questions left', () => {
    const left = (n: number) => questionsLeft({ at: 0, near: 200, left: n, clues: [] });
    expect([2, 1, 0].map(left)).toEqual(['2 questions left', '1 question left', 'No questions until the next ping']);
  });
});

describe('how much of the zone is left', () => {
  const share = (clues: Clue[], id = 'bob') => shareOf(zone, { at: 0, clues }, id);

  it('is nothing to speak of without an answer about them', () => {
    expect(share([])).toBeNull();
    expect(share([clue('north', ['cat'], [])])).toBeNull();
  });

  it('gets smaller with every answer', () => {
    expect(share([clue('north', ['bob'], [])])).toBe(50);
    expect(share([clue('north', ['bob'], []), clue('east', [], ['bob'])])).toBe(25);
    // A circle of 200 m in one of 500 m.
    expect(share([clue('near', ['bob'], [])])).toBeGreaterThanOrEqual(15);
    expect(share([clue('near', ['bob'], [])])).toBeLessThanOrEqual(17);
    expect(share([clue('near', [], ['bob'])])).toBeGreaterThanOrEqual(83);
  });

  it('is never none at all, as they are somewhere', () => {
    expect(share([clue('near', ['bob'], [], at(0), 5)])).toBe(1);
  });
});
