import type { AccountStore } from './accounts';
import type { Env } from './env';
import { sha256 } from './http';

const ACCOUNT_COOKIE = 'skiddadle_session';
export const SESSION_FOR = 30 * 24 * 60 * 60_000;

export const emailPattern = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function sessionCookie(token: string, maxAge: number) {
  return `${ACCOUNT_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

export function sessionToken(request: Request): string | null {
  const cookie = request.headers.get('cookie') ?? '';
  return cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${ACCOUNT_COOKIE}=`))
    ?.slice(ACCOUNT_COOKIE.length + 1) ?? null;
}

export async function currentAccount(request: Request, env: Env) {
  const token = sessionToken(request);
  return token ? env.ACCOUNTS.getByName('global').accountForSession(await sha256(token)) : null;
}

export async function accountPayload(
  account: { id: string; email: string; name: string },
  accounts: Pick<DurableObjectStub<AccountStore>, 'isAdmin' | 'hasLifetimePass' | 'availableHostPasses'>,
) {
  return {
    ...account,
    admin: await accounts.isAdmin(account.email),
    lifetime: await accounts.hasLifetimePass(account.id, account.email),
    gamePasses: await accounts.availableHostPasses(account.id),
  };
}

export function accountJson(payload: unknown, token: string): Response {
  return new Response(JSON.stringify(payload), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': sessionCookie(token, SESSION_FOR / 1000) },
  });
}
