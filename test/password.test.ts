import { describe, expect, it } from 'vitest';
import { passwordHash } from '../src/server/password';

describe('password hashing', () => {
  it('uses the same hash for a password and salt, and different hashes for different inputs', async () => {
    const hash = await passwordHash('a secure password', 'unique salt');
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(await passwordHash('a secure password', 'unique salt')).toBe(hash);
    expect(await passwordHash('a different password', 'unique salt')).not.toBe(hash);
    expect(await passwordHash('a secure password', 'another salt')).not.toBe(hash);
  });
});
