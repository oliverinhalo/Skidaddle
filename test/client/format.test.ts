import { expect, it, vi } from 'vitest';
import { initialOf, metres, wide } from '../../src/client/ui/format';

vi.hoisted(() => vi.stubGlobal('navigator', { language: 'en-GB' }));
vi.mock('../../src/client/net', () => ({ net: {} }));

it('rounds the size of a zone, but not how far away something is', () => {
  expect([555, 600, 1000, 83, 97, 326].map(wide)).toEqual(['560 m', '600 m', '1.0 km', '85 m', '95 m', '330 m']);
  expect(wide(996)).toBe('1.0 km');
  expect(metres(83)).toBe('83 m');
});

it('shows one whole character for somebody', () => {
  expect(['bob', '', 'éa', '\u{1F1EC}\u{1F1E7} Tom', '\u{1F468}\u200D\u{1F469}\u200D\u{1F466}x'].map(initialOf))
    .toEqual(['B', '', 'É', '\u{1F1EC}\u{1F1E7}', '\u{1F468}\u200D\u{1F469}\u200D\u{1F466}']);
});
