import type { Env } from './env';

/** Every home and phone on IPv6 has a block of addresses to pick from, so the block is what counts. */
export function caller(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [start, end = ''] = ip.split('::').map((s) => s.split(':').filter(Boolean));
  const gap = Array(Math.max(0, 8 - start.length - end.length)).fill('0');
  return [...start, ...gap, ...end].slice(0, 4).join(':');
}

export async function tooMany(request: Request, limiter: RateLimit, what: string): Promise<boolean> {
  const from = request.headers.get('cf-connecting-ip');
  return !!from && !(await limiter.limit({ key: `${what}:${caller(from)}` })).success;
}

/**
 * A class on one wifi, or half a town on one phone network, comes from a single address. So what is counted tightly is
 * tries at one account, or emails to one address, and not people.
 */
export const wornOut = async (env: Env, what: string) => !(await env.AUTH.limit({ key: what })).success;
export const WAIT = 'Too many attempts. Wait a minute.';

/** What was sent, or null if it is not JSON or is more than any of this needs. */
export async function bodyOf(request: Request, most = 8192): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > most) return null;
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = '';
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    // Whoever sends it need not say how much it is.
    if ((size += value.length) > most) return void reader.cancel().catch(() => {}), null;
    text += decoder.decode(value, { stream: true });
  }
  try {
    return JSON.parse(text + decoder.decode());
  } catch {
    return null;
  }
}

export const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
export const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)));
export const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));

/** How long somebody else's service gets to answer. */
export const PATIENCE = 10_000;
