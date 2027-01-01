/** Codes from an authenticator app, as RFC 6238 has them: six digits that change every 30 seconds. */
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP = 30_000;

export function newSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from({ length: 32 }, (_, i) => {
    const [at, shift] = [(i * 5) >> 3, (i * 5) & 7];
    return LETTERS[(((bytes[at] << 8) | (bytes[at + 1] ?? 0)) >> (11 - shift)) & 31];
  }).join('');
}

function bytesOf(secret: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.floor((secret.length * 5) / 8));
  let [held, bits, at] = [0, 0, 0];
  for (const letter of secret) {
    held = ((held << 5) | LETTERS.indexOf(letter)) & 0xfff;
    bits += 5;
    if (bits >= 8) out[at++] = (held >> (bits -= 8)) & 255;
  }
  return out;
}

export async function codeAt(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey('raw', bytesOf(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const count = new DataView(new ArrayBuffer(8));
  count.setBigUint64(0, BigInt(step));
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, count.buffer));
  return String((mac.getUint32(mac.getUint8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Which 30 seconds a code belongs to, with one on either side for clocks that are off, or null if it is wrong. */
export async function stepOf(secret: string, code: string, now: number): Promise<number | null> {
  const current = Math.floor(now / STEP);
  let found: number | null = null;
  // All three every time, so that how long it takes says nothing.
  for (const step of [current - 1, current, current + 1]) if ((await codeAt(secret, step)) === code) found = step;
  return found;
}

/** What the picture to scan says. */
export const setupLink = (site: string, email: string, secret: string) =>
  `otpauth://totp/${encodeURIComponent(site)}:${encodeURIComponent(email)}?secret=${secret}&issuer=${encodeURIComponent(site)}`;
