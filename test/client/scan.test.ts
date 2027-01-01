import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../src/client/fx', () => ({ play() {} }));
vi.mock('../../src/client/platform', () => ({ SERVER: 'https://skiddadle.example' }));
const { gameIn } = await import('../../src/client/screens/Scan');

it('finds the game in a code from this website', () => {
  expect(gameIn('https://skiddadle.example/BCDFG')).toBe('BCDFG');
  expect(gameIn('HTTPS://SKIDDADLE.EXAMPLE/BCDFG')).toBe('BCDFG');
});

it.each(['https://elsewhere.example/BCDFG', 'https://skiddadle.example/', 'https://skiddadle.example.evil.test/BCDFG', 'WIFI:S:BCDFG;;', 'BCDFG', 'https://skiddadle.example/menu'])(
  'takes no notice of %s', (text) => expect(gameIn(text)).toBe(null));

afterEach(() => void vi.resetModules());

it('takes a code from any address of the same website, and from no other', async () => {
  vi.doMock('../../src/client/platform', () => ({ SERVER: 'https://skiddadle.jacobelilevy.workers.dev' }));
  const { gameIn } = await import('../../src/client/screens/Scan');
  expect(gameIn('https://skidaddle.jacoblevy.co.uk/BCDFG')).toBe('BCDFG');
  expect(gameIn('https://skiddadle.jacoblevy.co.uk/BCDFG')).toBe('BCDFG');
  expect(gameIn('https://skidaddle.app/BCDFG')).toBe(null);
  expect(gameIn('https://skidaddle.jacoblevy.co.uk.evil.test/BCDFG')).toBe(null);
});

it('on a site of its own, does not take codes from this one', () =>
  expect(gameIn('https://skidaddle.jacoblevy.co.uk/BCDFG')).toBe(null));
