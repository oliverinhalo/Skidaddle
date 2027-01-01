import { expect, it } from 'vitest';
import { codeAt, newSecret, setupLink, stepOf } from '../src/server/totp';

// The secret and the times are the examples in RFC 6238, which has eight digits where apps show the last six.
const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])(
  'makes the code of the standard at %i seconds', async (at, code) => expect(await codeAt(SECRET, Math.floor(at / 30))).toBe(code));

it('allows for a clock that is half a minute off, and no more', async () => {
  const now = 1_800_000_000_000;
  const step = now / 30_000;
  for (const off of [-1, 0, 1]) expect(await stepOf(SECRET, await codeAt(SECRET, step + off), now)).toBe(step + off);
  for (const off of [-2, 2]) expect(await stepOf(SECRET, await codeAt(SECRET, step + off), now)).toBe(null);
});

it('makes a different secret each time, in letters that every app takes', () => {
  const made = Array.from({ length: 50 }, newSecret);
  expect(new Set(made).size).toBe(50);
  for (const it of made) expect(it).toMatch(/^[A-Z2-7]{32}$/);
  // Every letter of the alphabet turns up, so no bits are lost.
  expect(new Set(made.join('')).size).toBe(32);
});

it('says whose it is in the picture to scan', () =>
  expect(setupLink('Skidaddle', "o'b+1@example.com", 'ABC')).toBe("otpauth://totp/Skidaddle:o'b%2B1%40example.com?secret=ABC&issuer=Skidaddle"));
