import { expect, it, vi } from 'vitest';

vi.mock('../../src/client/fx', () => ({ play() {} }));
vi.mock('../../src/client/platform', () => ({ SERVER: 'https://skiddadle.example' }));
const { gameIn } = await import('../../src/client/screens/Scan');

it('finds the game in a code from this website', () => {
  expect(gameIn('https://skiddadle.example/BCDFG')).toBe('BCDFG');
  expect(gameIn('HTTPS://SKIDDADLE.EXAMPLE/BCDFG')).toBe('BCDFG');
});

it.each(['https://elsewhere.example/BCDFG', 'https://skiddadle.example/', 'https://skiddadle.example.evil.test/BCDFG', 'WIFI:S:BCDFG;;', 'BCDFG', 'https://skiddadle.example/menu'])(
  'takes no notice of %s', (text) => expect(gameIn(text)).toBe(null));
