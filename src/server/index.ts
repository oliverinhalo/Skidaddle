import { DurableObject } from 'cloudflare:workers';
import {
  type Answer,
  CODE_ALPHABET,
  CODE_LENGTH,
  type Channel,
  type ClientMsg,
  type GameInfo,
  LETTER_PART,
  type Letter,
  type Line,
  MAX_PLAYERS,
  type Replay,
  type Role,
  type Sent,
  type ServerMsg,
  type StateMsg,
  type Track,
  VOICE,
  isCode,
} from '../shared/protocol';
import { pageHeaders } from '../shared/headers';
import { HOST_PASSES, SITE_NAME } from '../shared/vars';
import { findPlaces } from './places';
import { Game, type GameData, type Player, Refused, type Speech, type Step, randomId, tidyName } from './game';
import { passwordHash, same } from './password';
import { Scribe, type Speaker } from './scribe';
import { AccountStore, COPIED, type OpenPayment, prepareArchivedRun } from './accounts';
import { setupLink } from './totp';
export { AccountStore };

interface Env {
  GAMES: DurableObjectNamespace<GameRoom>;
  ACCOUNTS: DurableObjectNamespace<AccountStore>;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ADMIN_EMAIL?: string;
  ADMIN_ACCOUNTS?: string;
  SUMUP_API_KEY?: string;
  SUMUP_MERCHANT_CODE?: string;
  /** Local tests only; never set on the deployed Worker. */
  DEV_UNPAID_HOSTING?: string;
  AUTH: RateLimit;
  /** Turns speech into words. The game works without. */
  AI?: Ai;
  ASSETS: Fetcher;
  LIMITER: RateLimit;
  /** Looser: a whole school can share one address. Tight enough to make guessing codes hopeless. */
  DOOR: RateLimit;
}

/** Chat apps need whole addresses, and a game link should say which game it is. */
async function page(request: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response> {
  const file = await env.ASSETS.fetch(request);
  if (!file.headers.get('content-type')?.startsWith('text/html')) return file;
  const res = new Response(file.body, file);
  for (const [name, value] of Object.entries(pageHeaders(url))) res.headers.set(name, value);
  if (request.method !== 'GET') return res;
  const referrer = request.headers.get('referer');
  let source = 'direct';
  if (referrer) {
    try {
      const host = new URL(referrer).hostname.toLowerCase();
      source = host === url.hostname ? 'internal'
        : /google|bing|duckduckgo|yahoo|ecosia/.test(host) ? 'search' : host.slice(0, 100);
    } catch {
      source = 'other';
    }
  }
  const agent = request.headers.get('user-agent') ?? '';
  const device = /bot|crawler|spider/i.test(agent) ? 'bot'
    : /tablet|ipad/i.test(agent) ? 'tablet'
      : /mobile|android|iphone/i.test(agent) ? 'phone' : 'computer';
  const day = new Date().toISOString().slice(0, 10);
  ctx.waitUntil(env.ACCOUNTS.getByName('global').recordAccess(day, source, device));
  const code = url.pathname.slice(1).toUpperCase();
  const title = isCode(code) ? `Join game ${code} on ${SITE_NAME}` : SITE_NAME;
  return new HTMLRewriter()
    .on('meta[property="og:title"]', { element: (e) => void e.setAttribute('content', title) })
    .on('meta[property="og:image"]', { element: (e) => void e.setAttribute('content', `${url.origin}/preview.png`) })
    .transform(res);
}

/** Every home and phone on IPv6 has a block of addresses to pick from, so the block is what counts. */
function caller(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [start, end = ''] = ip.split('::').map((s) => s.split(':').filter(Boolean));
  const gap = Array(Math.max(0, 8 - start.length - end.length)).fill('0');
  return [...start, ...gap, ...end].slice(0, 4).join(':');
}

async function tooMany(request: Request, limiter: RateLimit, what: string): Promise<boolean> {
  const from = request.headers.get('cf-connecting-ip');
  return !!from && !(await limiter.limit({ key: `${what}:${caller(from)}` })).success;
}

/**
 * A class on one wifi, or half a town on one phone network, comes from a single address. So what is counted tightly is
 * tries at one account, or emails to one address, and not people.
 */
const wornOut = async (env: Env, what: string) => !(await env.AUTH.limit({ key: what })).success;
const WAIT = 'Too many attempts. Wait a minute.';

/** What was sent, or null if it is not JSON or is more than any of this needs. */
async function bodyOf(request: Request, most = 8192): Promise<unknown> {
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

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

const ACCOUNT_COOKIE = 'skiddadle_session';
const SESSION_FOR = 30 * 24 * 60 * 60_000;
const CODE_FOR = 10 * 60_000;
const encoder = new TextEncoder();
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)));
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))));
const emailPattern = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;
const ACCOUNT_NAME = 40;
/** How long somebody else's service gets to answer. */
const PATIENCE = 10_000;
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const validPassword = (password: string) => password.length >= 12 && password.length <= 128;
const sixDigitCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');

function sessionCookie(token: string, maxAge: number) {
  return `${ACCOUNT_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}

function sessionToken(request: Request): string | null {
  const cookie = request.headers.get('cookie') ?? '';
  return cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${ACCOUNT_COOKIE}=`))
    ?.slice(ACCOUNT_COOKIE.length + 1) ?? null;
}

async function currentAccount(request: Request, env: Env) {
  const token = sessionToken(request);
  return token ? env.ACCOUNTS.getByName('global').accountForSession(await sha256(token)) : null;
}

async function verifySumupCheckout(
  payment: Pick<OpenPayment, 'id' | 'amount' | 'currency'>,
  checkoutId: string,
  env: Env,
): Promise<'paid' | 'pending' | 'failed' | 'invalid' | null> {
  let checked: Response;
  try {
    checked = await fetch(`https://api.sumup.com/v0.1/checkouts/${encodeURIComponent(checkoutId)}`, {
      headers: { authorization: `Bearer ${env.SUMUP_API_KEY}` },
      signal: AbortSignal.timeout(PATIENCE),
    });
  } catch {
    return null;
  }
  if (!checked.ok) return null;
  let checkout: {
    checkout_reference?: string; status?: string; amount?: number; currency?: string; merchant_code?: string;
  };
  try {
    checkout = await checked.json() as typeof checkout;
  } catch {
    return null;
  }
  if (checkout.checkout_reference !== payment.id || checkout.merchant_code !== env.SUMUP_MERCHANT_CODE
    || Math.round(Number(checkout.amount) * 100) !== payment.amount || checkout.currency !== payment.currency) return 'invalid';
  if (checkout.status === 'PAID') {
    const granted = await env.ACCOUNTS.getByName('global').completePayment(checkoutId, payment.amount, payment.currency);
    return granted ? 'paid' : 'invalid';
  }
  return checkout.status === 'PENDING' ? 'pending' : 'failed';
}

async function sumupNotify(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
  if (!env.SUMUP_API_KEY || !env.SUMUP_MERCHANT_CODE) return json({ error: 'Payments are not configured.' }, 503);
  const event = await bodyOf(request) as { event_type?: unknown; id?: unknown } | null;
  if (event?.event_type !== 'CHECKOUT_STATUS_CHANGED' || typeof event.id !== 'string' || event.id.length > 100) {
    return json({ error: 'Invalid notification.' }, 400);
  }

  const accounts = env.ACCOUNTS.getByName('global');
  const payment = await accounts.paymentForReference(event.id);
  if (!payment) return json({ ok: true });
  const verified = await verifySumupCheckout(payment, event.id, env);
  if (verified === null) return json({ error: 'Could not confirm payment with SumUp.' }, 503);
  if (verified === 'invalid') return json({ error: 'Payment details did not match.' }, 400);
  if (verified === 'paid') await notifyPaid(env, accounts, event.id);
  return json({ ok: true });
}

async function notifyPaid(
  env: Env,
  accounts: {
    paymentForReference: (reference: string) => Promise<{ id: string } | null>;
    claimPaymentNotification: (id: string) => Promise<{ email: string; kind: string; amount: number } | null>;
    releasePaymentNotification: (id: string) => Promise<void>;
  },
  providerReference: string,
) {
  if (!env.ADMIN_EMAIL) return;
  const payment = await accounts.paymentForReference(providerReference);
  if (!payment) return;
  const claimed = await accounts.claimPaymentNotification(payment.id);
  if (!claimed) return;
  const kind = claimed.kind === 'lifetime' ? 'Lifetime hosting pass' : 'Single-game hosting pass';
  const amount = `£${(claimed.amount / 100).toFixed(2)}`;
  const payer = claimed.email || 'somebody who has deleted their account';
  const sent = await sendEmail(
    env,
    env.ADMIN_EMAIL,
    `${SITE_NAME}: payment received (${amount})`,
    `A ${kind.toLowerCase()} was paid for by ${payer}. Amount: ${amount}. Payment ID: ${payment.id}.`,
    `<p>A <strong>${kind.toLowerCase()}</strong> was paid for by <strong>${escapeHtml(payer)}</strong>.</p><p>Amount: <strong>${amount}</strong><br>Payment ID: <code>${payment.id}</code></p>`,
  );
  if (!sent) await accounts.releasePaymentNotification(payment.id);
}

async function sendEmail(env: Env, to: string, subject: string, text: string, html: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) return false;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM ?? `${SITE_NAME} <onboarding@resend.dev>`, to: [to], subject, text, html }),
      signal: AbortSignal.timeout(PATIENCE),
    });
    // The person is told to try again. Why it happened, such as a used up daily number of emails, is for whoever runs the site.
    if (!response.ok) console.error('Resend refused an email', response.status, (await response.text()).slice(0, 300));
    return response.ok;
  } catch (e) {
    console.error('Resend did not answer', e);
    return false;
  }
}

type Purpose = 'verify' | 'reset' | 'second';

async function sendCode(env: Env, email: string, code: string, purpose: Purpose = 'verify'): Promise<boolean> {
  if (purpose === 'second') {
    const why = 'It is for setting up the authenticator app that opens the admin panel, and it expires in 10 minutes. If that was not you, somebody knows your password: change it now.';
    return sendEmail(env, email, `Set up ${SITE_NAME} admin`, `Your ${SITE_NAME} admin code is ${code}. ${why}`, `<p>Your ${SITE_NAME} admin code is <strong>${code}</strong>.</p><p>${why}</p>`);
  }
  const reset = purpose === 'reset';
  const subject = reset ? `Reset your ${SITE_NAME} password` : `Verify your ${SITE_NAME} email`;
  const text = reset
    ? `Your ${SITE_NAME} password reset code is ${code}. It expires in 10 minutes. If you did not ask for a password reset, you can ignore this email.`
    : `Your ${SITE_NAME} email verification code is ${code}. It expires in 10 minutes. You only need to verify your email once.`;
  const html = reset
    ? `<p>Your ${SITE_NAME} password reset code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. If you did not ask for a password reset, you can ignore this email.</p>`
    : `<p>Your ${SITE_NAME} email verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. You only need to verify your email once.</p>`;
  return sendEmail(env, email, subject, text, html);
}

async function accountPayload(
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

function accountJson(payload: unknown, token: string): Response {
  return new Response(JSON.stringify(payload), {
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': sessionCookie(token, SESSION_FOR / 1000) },
  });
}

/** Finds out how an open payment ended, and hands over the pass if it was paid. */
async function settle(payment: OpenPayment, env: Env) {
  const accounts = env.ACCOUNTS.getByName('global');
  const how = await verifySumupCheckout(payment, payment.providerRef!, env);
  if (how === 'paid') await notifyPaid(env, accounts, payment.providerRef!);
  if (how === 'failed' || how === 'invalid') await accounts.closePayment(payment.id);
  return how;
}

const NO_MAIL = 'The email did not go out. Try again in a few minutes.';
async function mailCode(env: Env, email: string, save: (challenge: string, codeHash: string) => Promise<unknown>, purpose: Purpose = 'verify'): Promise<Response> {
  const code = sixDigitCode();
  const challenge = randomHex(16);
  await save(challenge, await sha256(`${challenge}:${code}`));
  if (!(await sendCode(env, email, code, purpose))) return json({ error: NO_MAIL }, 502);
  return json({ challenge, message: 'Check your email for a six-digit verification code.' });
}

/** An admin's password alone opens nothing. The code from their authenticator app does, and setting that app up takes their mailbox. */
async function secondStep(request: Request, env: Env, path: string, tokenHash: string, admin: { id: string; email: string; step: 'open' | 'code' | 'setup' }): Promise<Response> {
  const accounts = env.ACCOUNTS.getByName('global');
  if (path === '/api/admin/step' && request.method === 'GET') return json({ step: admin.step });
  if (request.method !== 'POST') return json({ error: 'Not found.' }, 404);
  if (await wornOut(env, `${path}:${admin.id}`)) return json({ error: WAIT }, 429);
  const body = await bodyOf(request) as { challenge?: unknown; code?: unknown } | null;
  if (path === '/api/admin/step/email') {
    if (admin.step !== 'setup') return json({ error: 'An authenticator app is set up already.' }, 409);
    return mailCode(env, admin.email, (challenge, hash) => accounts.createChallenge(challenge, admin.id, hash, Date.now() + CODE_FOR, 'second'), 'second');
  }
  if (typeof body?.code !== 'string' || !/^\d{6}$/.test(body.code)) return json({ error: 'Type the six digits.' }, 400);
  if (path === '/api/admin/step/setup') {
    if (typeof body.challenge !== 'string') return json({ error: 'Ask for a new code.' }, 400);
    const secret = await accounts.startSecondFactor(admin.id, body.challenge, await sha256(`${body.challenge}:${body.code}`));
    if (!secret) return json({ error: 'That code has expired or is not correct.' }, 401);
    return json({ secret, link: setupLink(SITE_NAME, admin.email, secret) });
  }
  if (path === '/api/admin/step') {
    if (!(await accounts.passSecondFactor(tokenHash, admin.id, body.code))) return json({ error: 'That code is not correct. Type the one that shows now.' }, 401);
    return json({ step: 'open' });
  }
  return json({ error: 'Not found.' }, 404);
}

async function authApi(request: Request, env: Env, path: string): Promise<Response | null> {
  const accounts = env.ACCOUNTS.getByName('global');
  if (path === '/api/auth/me' && request.method === 'GET') {
    const account = await currentAccount(request, env);
    if (!account) return json(null);
    // Somebody whose signal went while paying, and SumUp never called back. Nearly always there is nothing to look into.
    if (env.SUMUP_API_KEY) {
      for (const payment of await accounts.openPayments(account.id)) await settle(payment, env);
    }
    return json(await accountPayload(account, accounts));
  }
  if (path === '/api/auth/logout' && request.method === 'POST') {
    const token = sessionToken(request);
    if (token) await accounts.revokeSession(await sha256(token));
    return new Response(null, { status: 204, headers: { 'cache-control': 'no-store', 'set-cookie': sessionCookie('', 0) } });
  }
  if (path === '/api/auth/start' && request.method === 'POST') {
    const body = await bodyOf(request) as { email?: unknown; password?: unknown; name?: unknown; create?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const create = body?.create === true;
    const name = tidyName(body?.name, ACCOUNT_NAME);
    if (!emailPattern.test(email) || email.length > 254) return json({ error: 'Enter a valid email address.' }, 400);
    if (!validPassword(password)) return json({ error: 'Use a password between 12 and 128 characters.' }, 400);
    if (create && !name) return json({ error: 'Add your name.' }, 400);
    if (await wornOut(env, create ? `mail:${email}` : `in:${email}:${caller(request.headers.get('cf-connecting-ip') ?? '')}`)) return json({ error: WAIT }, 429);
    let userId: string;
    if (create) {
      if (!env.RESEND_API_KEY) return json({ error: 'Email verification is not configured yet.' }, 503);
      userId = randomHex(16);
      const salt = randomHex(16);
      if (!(await accounts.createAccount(email, name, salt, await passwordHash(password, salt), userId))) {
        return json({ error: 'An account already uses that email. Choose Sign in instead.' }, 409);
      }
    } else {
      const stored = await accounts.loginAccount(email);
      if (!stored || !same(await passwordHash(password, stored.salt), stored.password)) {
        return json({ error: 'Email or password is not correct.' }, 401);
      }
      if (stored.verified === 1) {
        const token = randomHex(32);
        const account = await accounts.createSessionForVerifiedAccount(email, await sha256(token), Date.now() + SESSION_FOR);
        if (!account) return json({ error: 'This account still needs email verification.' }, 403);
        return accountJson(await accountPayload(account, accounts), token);
      }
      if (!env.RESEND_API_KEY) return json({ error: 'Email verification is not configured yet.' }, 503);
      userId = stored.id;
    }
    return mailCode(env, email, (challenge, hash) => accounts.createChallenge(challenge, userId, hash, Date.now() + CODE_FOR));
  }
  if (path === '/api/auth/resend' && request.method === 'POST') {
    const body = await bodyOf(request) as { challenge?: unknown } | null;
    const old = typeof body?.challenge === 'string' ? body.challenge : '';
    const late = json({ error: 'That took too long. Go back and sign in with your email and password.' }, 410);
    if (!/^[a-f0-9]{32}$/.test(old)) return late;
    if (await wornOut(env, `again:${old}`)) return json({ error: WAIT }, 429);
    const code = sixDigitCode();
    const challenge = randomHex(16);
    const email = await accounts.renewChallenge(old, challenge, await sha256(`${challenge}:${code}`), Date.now() + CODE_FOR);
    if (!email) return late;
    return json({ challenge, sent: await sendCode(env, email, code) });
  }
  if (path === '/api/auth/verify' && request.method === 'POST') {
    const body = await bodyOf(request) as { challenge?: unknown; code?: unknown } | null;
    if (typeof body?.challenge !== 'string' || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
      return json({ error: 'Enter the six-digit code from your email.' }, 400);
    }
    const token = randomHex(32);
    const account = await accounts.verifyChallenge(
      body.challenge,
      await sha256(`${body.challenge}:${body.code}`),
      await sha256(token),
      Date.now() + SESSION_FOR,
    );
    if (!account) return json({ error: 'That code has expired or is not correct. Request another one.' }, 401);
    return accountJson(await accountPayload(account, accounts), token);
  }
  if (path === '/api/auth/forgot' && request.method === 'POST') {
    const body = await bodyOf(request) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!emailPattern.test(email) || email.length > 254) return json({ error: 'Enter a valid email address.' }, 400);
    if (!env.RESEND_API_KEY) return json({ error: 'Password reset emails are not configured yet.' }, 503);
    if (await wornOut(env, `mail:${email}`)) return json({ error: WAIT }, 429);
    const stored = await accounts.loginAccount(email);
    const challenge = randomHex(16);
    if (stored && stored.verified === 1) {
      const code = sixDigitCode();
      await accounts.createChallenge(challenge, stored.id, await sha256(`${challenge}:${code}`), Date.now() + CODE_FOR, 'reset');
      // Do not reveal delivery failures here: the response must remain identical for every email.
      await sendCode(env, email, code, 'reset');
    }
    // The same answer either way, so this cannot be used to check whether an email has an account.
    return json({ challenge, message: 'If an account uses that email, we sent a six-digit reset code. It expires in 10 minutes.' });
  }
  if (path === '/api/auth/reset' && request.method === 'POST') {
    const body = await bodyOf(request) as { challenge?: unknown; code?: unknown; password?: unknown } | null;
    const password = typeof body?.password === 'string' ? body.password : '';
    if (typeof body?.challenge !== 'string' || typeof body.code !== 'string' || !/^\d{6}$/.test(body.code)) {
      return json({ error: 'Enter the six-digit code from your email.' }, 400);
    }
    if (!validPassword(password)) return json({ error: 'Use a password between 12 and 128 characters.' }, 400);
    const salt = randomHex(16);
    const account = await accounts.resetPassword(
      body.challenge,
      await sha256(`${body.challenge}:${body.code}`),
      salt,
      await passwordHash(password, salt),
    );
    if (!account) return json({ error: 'That code has expired or is not correct. Request another one.' }, 401);
    const token = randomHex(32);
    await accounts.createSessionForVerifiedAccount(account.email, await sha256(token), Date.now() + SESSION_FOR);
    return accountJson(await accountPayload(account, accounts), token);
  }
  if (path === '/api/account/password' && request.method === 'POST') {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to change your password.' }, 401);
    const body = await bodyOf(request) as { current?: unknown; password?: unknown } | null;
    const current = typeof body?.current === 'string' ? body.current : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    if (!current) return json({ error: 'Enter your current password.' }, 400);
    if (await wornOut(env, `password:${account.id}`)) return json({ error: WAIT }, 429);
    if (!validPassword(password)) return json({ error: 'Use a password between 12 and 128 characters.' }, 400);
    const stored = await accounts.loginAccount(account.email);
    if (!stored || !same(await passwordHash(current, stored.salt), stored.password)) {
      return json({ error: 'Your current password is not correct.' }, 401);
    }
    const token = sessionToken(request)!;
    const salt = randomHex(16);
    const changed = await accounts.changePassword(
      account.id,
      stored.password,
      salt,
      await passwordHash(password, salt),
      await sha256(token),
    );
    if (!changed) return json({ error: 'Your current password is not correct.' }, 401);
    return json({ ok: true });
  }
  if (path === '/api/account/delete' && request.method === 'POST') {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to delete your account.' }, 401);
    const body = await bodyOf(request) as { password?: unknown } | null;
    const password = typeof body?.password === 'string' ? body.password : '';
    if (await wornOut(env, `password:${account.id}`)) return json({ error: WAIT }, 429);
    const stored = await accounts.loginAccount(account.email);
    if (!stored || !password || password.length > 128 || !same(await passwordHash(password, stored.salt), stored.password)) {
      return json({ error: 'That password is not correct.' }, 401);
    }
    await accounts.deleteAccount(account.id);
    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': sessionCookie('', 0) },
    });
  }
  if (path === '/api/account/runs' && request.method === 'GET') {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to see saved runs.' }, 401);
    const runs = await accounts.listRuns(account.id);
    return json({ runs: runs.map((run) => {
      const state = JSON.parse(run.state) as StateMsg;
      return {
        id: run.id,
        createdAt: run.createdAt,
        winner: state.game.winner,
        place: state.game.zone ? 'Game zone' : 'Unknown place',
        players: state.players.length,
        score: run.score,
        won: !!run.won,
        catches: run.catches,
        distance: run.distance,
      };
    }) });
  }
  const savedRun = path.match(/^\/api\/account\/runs\/([^/]+)$/);
  if (savedRun && (request.method === 'GET' || request.method === 'DELETE')) {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to see saved runs.' }, 401);
    let id: string;
    try {
      id = decodeURIComponent(savedRun[1]);
    } catch {
      return json({ error: 'Invalid saved run id.' }, 400);
    }
    if (!/^[A-Z]+:\d+$/.test(id)) return json({ error: 'Invalid saved run id.' }, 400);
    if (request.method === 'DELETE') {
      await accounts.deleteRun(id, account.id);
      return json({ ok: true });
    }
    const run = await accounts.getRun(id, account.id);
    if (!run) return json({ error: 'No saved run with that id.' }, 404);
    return json({ state: JSON.parse(run.state), replay: run.replay });
  }
  if (path === '/api/leaderboard' && request.method === 'GET') return json({ leaders: await accounts.leaderboard() });
  if (path === '/api/payments/prices' && request.method === 'GET') {
    return json(await accounts.getPrices());
  }
  if (path === '/api/payments/checkout' && request.method === 'POST') {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to buy a hosting pass.' }, 401);
    if (!env.SUMUP_API_KEY || !env.SUMUP_MERCHANT_CODE) return json({ error: 'Payments are not configured yet.' }, 503);
    const body = await bodyOf(request) as { pass?: unknown } | null;
    if (body?.pass !== 'game' && body?.pass !== 'lifetime') return json({ error: 'Choose a valid hosting pass.' }, 400);
    const accounts = env.ACCOUNTS.getByName('global');
    const prices = await accounts.getPrices();
    const kind = body.pass;
    const pass = { ...HOST_PASSES[kind], amount: prices[kind] };
    if (await wornOut(env, `pay:${account.id}`)) return json({ error: WAIT }, 429);
    if (await accounts.hasLifetimePass(account.id, account.email)) return json({ error: 'You already have a lifetime pass.' }, 409);
    const begin = () => accounts.beginPayment(randomHex(16), account.id, account.email, kind, pass.amount);
    let { fresh, payment } = await begin();
    if (!fresh) {
      // Tapped twice, or back from the payment page. One page for both, so that nobody can pay twice.
      if (!payment.url) return json({ error: 'The payment page is already opening. Give it a few seconds.' }, 409);
      const how = await settle(payment, env);
      if (how === 'paid') return json({ paid: true });
      if (how !== 'failed' && how !== 'invalid') return json({ url: payment.url });
      ({ fresh, payment } = await begin());
      if (!fresh) return json({ error: 'The payment page is already opening. Give it a few seconds.' }, 409);
    }
    const { id } = payment;
    const origin = new URL(request.url).origin;
    let checkout: { id?: string; hosted_checkout_url?: string } | null = null;
    try {
      const response = await fetch('https://api.sumup.com/v0.1/checkouts', {
        method: 'POST',
        headers: { authorization: `Bearer ${env.SUMUP_API_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          checkout_reference: id,
          amount: pass.amount / 100,
          currency: 'GBP',
          merchant_code: env.SUMUP_MERCHANT_CODE,
          description: pass.description,
          valid_until: new Date(Date.now() + 30 * 60_000).toISOString(),
          redirect_url: `${origin}/?payment=complete&reference=${encodeURIComponent(id)}`,
          return_url: `${origin}/api/payments/sumup-notify`,
          hosted_checkout: { enabled: true },
        }),
        signal: AbortSignal.timeout(PATIENCE),
      });
      if (response.ok) checkout = await response.json();
      else console.error('SumUp refused a checkout', response.status, (await response.text()).slice(0, 300));
    } catch (e) {
      console.error('SumUp did not answer', e);
    }
    if (!checkout?.id || !checkout.hosted_checkout_url?.startsWith('https://checkout.sumup.com/')) {
      await accounts.closePayment(id);
      return json({
        error: 'SumUp could not start checkout. Confirm your merchant identity is verified and online payments are enabled, then try again.',
      }, 502);
    }
    await accounts.setPaymentReference(id, checkout.id, checkout.hosted_checkout_url);
    return json({ url: checkout.hosted_checkout_url });
  }
  // One door for all of it, so that nothing under this address can be left open by mistake.
  if (path.startsWith('/api/admin/')) {
    const token = sessionToken(request);
    const admin = token ? await accounts.adminSession(await sha256(token)) : null;
    if (!token || !admin) return json({ error: 'Not allowed.' }, 403);
    if (path.startsWith('/api/admin/step')) return secondStep(request, env, path, await sha256(token), admin);
    if (admin.step !== 'open') return json({ error: 'Type the code from your authenticator app first.', step: admin.step }, 403);
  }
  if (path === '/api/admin/weekly-report' && request.method === 'GET') {
    return json(await accounts.weeklyReport(Date.now() - 7 * 24 * 60 * 60_000));
  }
  if (path === '/api/payments/status' && request.method === 'GET') {
    const account = await currentAccount(request, env);
    if (!account) return json({ error: 'Sign in to check your pass.' }, 401);
    if (!env.SUMUP_API_KEY || !env.SUMUP_MERCHANT_CODE) return json({ error: 'Payments are not configured yet.' }, 503);
    const reference = new URL(request.url).searchParams.get('reference') ?? '';
    if (!/^[a-f0-9]{32}$/.test(reference)) return json({ error: 'Invalid payment reference.' }, 400);
    const accounts = env.ACCOUNTS.getByName('global');
    const payment = await accounts.paymentById(reference, account.id);
    if (!payment) return json({ error: 'Payment not found.' }, 404);
    if (payment.status === 'paid') return json({ status: 'paid' });
    if (!payment.providerRef) return json({ status: 'pending' });
    const verified = await verifySumupCheckout(payment, payment.providerRef, env);
    if (verified === null) return json({ error: 'Could not confirm payment with SumUp.' }, 503);
    if (verified === 'invalid') return json({ error: 'Payment details did not match.' }, 502);
    if (verified === 'paid') await notifyPaid(env, accounts, payment.providerRef);
    return json({ status: verified });
  }
  if (path === '/api/admin/prices' && request.method === 'GET') {
    return json(await accounts.getPrices());
  }
  if (path === '/api/admin/prices' && request.method === 'POST') {
    const body = await bodyOf(request) as { game?: unknown; lifetime?: unknown } | null;
    const prices = { game: Number(body?.game), lifetime: Number(body?.lifetime) };
    if (![prices.game, prices.lifetime].every((amount) => Number.isSafeInteger(amount) && amount >= 0 && amount <= 100000)) {
      return json({ error: 'Prices must be whole pence from £0 to £1,000.' }, 400);
    }
    await accounts.setPrice('game', prices.game);
    await accounts.setPrice('lifetime', prices.lifetime);
    return json(prices);
  }
  if (path === '/api/admin/stats' && request.method === 'GET') {
    return json(await accounts.adminStats());
  }
  if (path === '/api/admin/accounts' && request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const query = (params.get('q') ?? '').trim();
    const rawOffset = params.get('offset') ?? '0';
    const offset = Number(rawOffset);
    if (query.length > 100 || !/^\d+$/.test(rawOffset) || !Number.isSafeInteger(offset)) {
      return json({ error: 'Use a search of up to 100 characters and a valid result offset.' }, 400);
    }
    const results = await accounts.searchAccounts(query, offset);
    const hasMore = results.length > 50;
    return json({ accounts: results.slice(0, 50), nextOffset: hasMore ? offset + 50 : null });
  }
  if (path === '/api/admin/revoke' && request.method === 'POST') {
    const body = await bodyOf(request) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!emailPattern.test(email) || email.length > 254) {
      return json({ error: 'Enter a valid email address.' }, 400);
    }
    if (!(await accounts.revokeHostingAccess(email))) return json({ error: 'Verified account not found.' }, 404);
    return json({ ok: true });
  }
  if (path === '/api/admin/game-passes' && request.method === 'POST') {
    const body = await bodyOf(request) as { email?: unknown; change?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const change = Number(body?.change);
    if (!emailPattern.test(email) || email.length > 254 || !Number.isInteger(change) || ![-1, 1].includes(change)) {
      return json({ error: 'Choose a valid account and add or remove one pass.' }, 400);
    }
    if (!(await accounts.adjustFreePasses(email, change))) return json({ error: 'Verified account not found.' }, 404);
    return json({ ok: true });
  }
  if (path === '/api/admin/grant' && request.method === 'POST') {
    const body = await bodyOf(request) as { email?: unknown } | null;
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!emailPattern.test(email) || email.length > 254) return json({ error: 'Enter a valid email address.' }, 400);
    await accounts.grantLifetime(email, randomHex(16));
    return json({ ok: true }, 201);
  }
  // A copy of everything to keep somewhere else, and putting back what is missing. In pieces, as it can be a lot.
  if (path === '/api/admin/copy' && request.method === 'GET') {
    const params = new URL(request.url).searchParams;
    const table = params.get('table') ?? '';
    const after = params.get('after') ?? '0';
    if (!Object.hasOwn(COPIED, table) || !/^\d{1,15}$/.test(after)) return json({ error: 'Not found.' }, 404);
    return json(await accounts.copyOut(table as keyof typeof COPIED, Number(after)));
  }
  if (path === '/api/admin/copy' && request.method === 'POST') {
    const body = await bodyOf(request, 24_000_000) as { table?: unknown; rows?: unknown } | null;
    if (typeof body?.table !== 'string' || !Object.hasOwn(COPIED, body.table) || !Array.isArray(body.rows)) return json({ error: 'That is not a copy from here.' }, 400);
    const added = await accounts.copyIn(body.table as keyof typeof COPIED, body.rows);
    return added === null ? json({ error: 'That is not a copy from here.' }, 400) : json({ added });
  }
  return null;
}

function newCode(): string {
  let code = '';
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1));
    // Reject the uneven tail so every letter is equally likely.
    if (byte < 256 - (256 % CODE_ALPHABET.length)) code += CODE_ALPHABET[byte % CODE_ALPHABET.length];
  }
  return code;
}

async function sendWeeklyReport(env: Env) {
  if (!env.ADMIN_EMAIL || !env.RESEND_API_KEY) return;
  const report = await env.ACCOUNTS.getByName('global').weeklyReport(Date.now() - 7 * 24 * 60 * 60_000);
  const lifetime = report.lifetime.length
    ? report.lifetime.map((p) => `${p.email} (£${(p.amount / 100).toFixed(2)})`).join('\n')
    : 'None';
  const text = [
    `${SITE_NAME} weekly report`,
    `Signups: ${report.signups}`,
    `Games played: ${report.games}`,
    `Amount earned: £${(report.earned / 100).toFixed(2)}`,
    '', 'Paid lifetime passes:', lifetime,
  ].join('\n');
  const html = `<h1>${SITE_NAME} weekly report</h1><ul><li>Signups: ${report.signups}</li><li>Games played: ${report.games}</li><li>Amount earned: £${(report.earned / 100).toFixed(2)}</li></ul><h2>Paid lifetime passes</h2><pre>${escapeHtml(lifetime)}</pre>`;
  await sendEmail(env, env.ADMIN_EMAIL, `${SITE_NAME} weekly report`, text, html);
}

async function api(request: Request, env: Env, url: URL, path: string): Promise<Response> {
  if (path === '/api/payments/sumup-notify') return sumupNotify(request, env);
  if (path.startsWith('/api/auth/') || path.startsWith('/api/account/') || path.startsWith('/api/admin/')
    || path.startsWith('/api/payments/') || path === '/api/leaderboard') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'Cross-site request refused.' }, 403);
    if (request.method !== 'GET' || path === '/api/payments/status') {
      if (await tooMany(request, path.startsWith('/api/auth/') ? env.LIMITER : env.DOOR, `account:${path}`)) return json({ error: WAIT }, 429);
    }
    const auth = await authApi(request, env, path);
    if (auth) return auth;
  }

  // A rough starting view for the map, before anyone is asked for GPS.
  if (path === '/api/where') {
    const lat = Number(request.cf?.latitude);
    const lng = Number(request.cf?.longitude);
    const known = request.cf?.latitude != null && Number.isFinite(lat) && Number.isFinite(lng);
    return json(known ? { lat, lng } : {});
  }

  if (path === '/api/places') {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100);
    if (!q) return json({ places: [] });
    if (await tooMany(request, env.LIMITER, 'places')) return json({ error: 'Too many searches. Wait a minute.' }, 429);
    const lat = Number(url.searchParams.get('lat') ?? NaN);
    const lng = Number(url.searchParams.get('lng') ?? NaN);
    const near = Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
    const places = await findPlaces(q, near);
    return places ? json({ places }) : json({ error: 'Search is not working right now.' }, 502);
  }

  if (path === '/api/games' && request.method === 'POST') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'Cross-site request refused.' }, 403);
    if (await tooMany(request, env.LIMITER, 'games')) return json({ error: 'Too many games. Wait a minute.' }, 429);
    const body = await bodyOf(request) as { practice?: unknown; key?: unknown } | null;
    const practice = body?.practice === true;
    // From the phone, and new for every game. Only whoever has it gets the same game again.
    const key = typeof body?.key === 'string' && /^[\w-]{20,64}$/.test(body.key) ? body.key : null;
    const account = !practice && env.DEV_UNPAID_HOSTING !== 'true' ? await currentAccount(request, env) : null;
    if (!practice && env.DEV_UNPAID_HOSTING !== 'true' && !account) {
      return json({ error: 'Sign in to host a game. Creating an account is free.' }, 401);
    }
    const accounts = account && env.ACCOUNTS.getByName('global');
    if (account && accounts && !(await accounts.canHost(account.id, account.email))) {
      return json({ error: 'Buy a single-game or lifetime hosting pass to start a game.' }, 402);
    }
    for (let i = 0; i < 5; i++) {
      const code = key ? await codeFrom(key, i, env) : newCode();
      const hostKey = await env.GAMES.getByName(code).create(code, practice, account?.id ?? null, key);
      if (hostKey) return json({ code, hostKey }, 201);
    }
    return json({ error: 'Could not make a game. Try again.' }, 503);
  }

  const match = path.match(/^\/api\/games\/([A-Z]+)(?:\/(ws|loc|letter|leave))?$/);
  if (match && isCode(match[1])) {
    const moving = match[2] === 'loc' || match[2] === 'letter';
    if (!moving && (await tooMany(request, env.DOOR, 'door'))) return json({ error: 'Too many tries. Wait a minute.' }, 429);
    if (moving && (await tooMany(request, env.DOOR, 'location'))) return json({ error: 'Too many location updates. Wait a minute.' }, 429);
    const room = env.GAMES.getByName(match[1]);
    if (match[2] === 'ws') {
      if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'Expected a WebSocket.' }, 426);
      const headers = new Headers(request.headers);
      headers.delete('x-skiddadle-account');
      const account = await currentAccount(request, env);
      if (account) headers.set('x-skiddadle-account', account.id);
      return room.fetch(new Request(request, { headers }));
    }
    const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
    if (match[2] === 'leave' && request.method === 'POST') {
      return (await room.leave(token)) ? json({ ok: true }) : json({ error: 'Unknown player.' }, 401);
    }
    if (match[2] === 'letter' && request.method === 'POST') {
      const answer = await room.letter(token, await bodyOf(request, MAX_LETTER));
      return answer ? json(answer) : json({ error: 'Unknown player.' }, 401);
    }
    if (match[2] === 'loc' && request.method === 'POST') {
      const loc = await bodyOf(request);
      return (await room.locate(token, loc)) ? json({ ok: true }) : json({ error: 'Unknown player.' }, 401);
    }
    if (!match[2] && request.method === 'GET') {
      const info = await room.info();
      return info ? json(info) : json({ error: 'No game with that code.' }, 404);
    }
  }
  return json({ error: 'Not found.' }, 404);
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(sendWeeklyReport(env));
  },
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!path.startsWith('/api/')) return page(request, env, url, ctx);
    try {
      return await api(request, env, url, path);
    } catch (e) {
      // What went wrong is for the log. Whoever asked gets a plain answer, and the app can say it.
      console.error(request.method, path, e);
      return json({ error: 'Something went wrong here. Try again.' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;

const TICK = 1000;
/** A phone on a poor line hears where people are once in this many ticks. */
const WEAK_TICKS = 4;
const SAVE_EVERY = 10_000;
/** Changes closer together than this share one write, and one message to each phone. */
const SAVE_GAP = 1000;
const TELL_GAP = 200;
/** With nobody connected and nothing heard for this long, the clock stops until somebody is back. */
const EMPTY_AFTER = 60_000;
const MAX_MESSAGE = 8192;
/** As many steps as there can be in one message, and some messages besides. */
const MAX_LETTER = 24_000;
/** Steps of a route closer together than this are the same one twice. */
const STEP_GAP = 2500;
/** Per connection, per second. Far more than the app ever sends. */
const MAX_RATE = 30;
/** Bits of sound per connection. Talking takes 6.25 a second, and a stalled phone catches up in one go. */
const SOUND_RATE = 10;
const SOUND_BURST = 40;
/** Starting to talk uses up this many, so that nobody can click on and off at everyone. */
const START_COST = 5;
/** Its header, and at least something to hear. */
const MIN_SOUND = 5;
/** A phone this many bytes behind, about two seconds, is better off missing a little. */
const BACKED_UP = 24_000;

/** Somebody talking just now. Never stored. */
let salt: string | undefined;
/**
 * The same key always gives the same codes, so that asking twice for one game finds the first. Nobody can work out which
 * ones, or they could wait behind the link to an old game for people to come back to it.
 */
async function codeFrom(key: string, attempt: number, env: Env): Promise<string> {
  salt ??= await env.ACCOUNTS.getByName('global').salt();
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt} ${key} ${attempt}`)));
  const even = [...bytes].filter((byte) => byte < 256 - (256 % CODE_ALPHABET.length));
  return even.slice(0, CODE_LENGTH).map((byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join('');
}

/** The round before, for guests who make an account once it is over. Goes when the room goes. */
interface LastRound {
  runId: string;
  guests: string[];
  d: GameData;
  anonymous: string[];
  replay: Replay;
}

interface Talk {
  ws: WebSocket;
  to: Channel;
  /** Stands for them in front of every bit of sound. */
  n: number;
  /** Their side when they began. What they started saying to one side must not end on the other. */
  role: Role;
  /** The phones that know they are talking. */
  told: Set<WebSocket>;
  timer: ReturnType<typeof setTimeout>;
  /** Writes down what those who hear it now are told. */
  notes: { speech: Speech; scribe: Scribe } | null;
}

/** One of these per game code. Holds the sockets, the clock and the storage. */
/** Where the answer to something goes: down the line it came by, or into the reply to a letter. */
type Back = WebSocket | ((problem: string) => void);

/** What a phone does not have yet. A line that was still growing when it lost its signal comes again. */
const linesSince = (lines: Line[], since: unknown) => (typeof since === 'number' ? lines.filter((l) => l.id > since) : lines);

export class GameRoom extends DurableObject<Env> {
  private game: Game | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private savedAt = 0;
  private saving: ReturnType<typeof setTimeout> | null = null;
  private toldAt = 0;
  private telling: ReturnType<typeof setTimeout> | null = null;
  private alarmAt = 0;
  /** All that each phone was last sent, apart from the time and the live positions. */
  private views = new WeakMap<WebSocket, string>();
  /** The live positions each phone was last sent. */
  private shown = new WeakMap<WebSocket, string>();
  /** Phones on a poor line, which are told where people are less often. */
  private weak = new WeakSet<WebSocket>();
  private ticks = 0;
  private rates = new WeakMap<WebSocket, { second: number; count: number }>();
  /** By player. */
  private talks = new Map<string, Talk>();
  private speakers = new Map<string, Speaker>();
  private sound = new WeakMap<WebSocket, { left: number; at: number }>();
  private accountPlayers: Record<string, string> = {};
  /** Steps came in after the end, so what is in the accounts lacks them. */
  private patched = false;
  private saves: Promise<void> = Promise.resolve();
  /** Who can still get the last round, once that has been looked up. */
  private guests: string[] | null = null;
  /** Whose hosting pass pays for this room, claimed when the game actually starts. */
  private ownerAccountId: string | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<GameData>('game');
      this.accountPlayers = await ctx.storage.get<Record<string, string>>('accountPlayers') ?? {};
      this.ownerAccountId = await ctx.storage.get<string | null>('ownerAccountId') ?? null;
      if (!saved) return;
      this.game = new Game(saved);
      for (const id of Object.keys(this.accountPlayers)) this.game.holders.add(id);
      this.makeTrail(saved.startedAt);
      // Sockets survive hibernation but not a crash, so trust them over the saved flags.
      const open = new Set(this.sockets().map(([, id]) => id));
      for (const p of saved.players) if (!p.bot) this.game.setOnline(p.id, open.has(p.id), Date.now());
      this.run();
      if (saved.phase === 'ended') ctx.waitUntil(this.archiveFinished());
    });
  }

  async create(code: string, practice: boolean, ownerAccountId: string | null = null, key: string | null = null): Promise<string | null> {
    if (this.game) return key && key === (await this.ctx.storage.get('madeWith')) && ownerAccountId === this.ownerAccountId ? this.game.d.hostKey : null;
    const hostKey = randomId(24);
    this.makeTrail(0);
    this.game = new Game(Game.create(code, hostKey, practice, Date.now()));
    this.ownerAccountId = ownerAccountId;
    if (ownerAccountId) await this.ctx.storage.put('ownerAccountId', ownerAccountId);
    if (key) await this.ctx.storage.put('madeWith', key);
    await this.save();
    return hostKey;
  }

  /** Claims the host's pass the first time this room starts, not when the lobby is created. */
  private async startPassProblem(): Promise<string | null> {
    const game = this.game;
    if (!game || game.d.practice || this.env.DEV_UNPAID_HOSTING === 'true' || !this.ownerAccountId) return null;
    const claimed = await this.env.ACCOUNTS.getByName('global')
      .claimHostPass(this.ownerAccountId, `${game.d.code}:${game.d.createdAt}`);
    return claimed ? null : 'Buy a single-game or lifetime hosting pass to start a game.';
  }

  /** Everyone's steps, a batch to a row, because writes are what the free plan has least of. */
  private makeTrail(startedAt: number) {
    const { sql } = this.ctx.storage;
    sql.exec('CREATE TABLE IF NOT EXISTS trail (steps TEXT)');
    // Games begun before the last update kept a row for each step.
    if (!sql.exec("SELECT name FROM sqlite_master WHERE name = 'track'").toArray().length) return;
    const old = sql.exec<{ player: string; at: number; lat: number; lng: number }>('SELECT player, at, lat, lng FROM track ORDER BY at').toArray();
    const steps = old.map((r): Step => [r.player, r.at - startedAt, r.lat, r.lng]);
    while (steps.length) this.addToTrail(steps.splice(0, 5000));
    sql.exec('DROP TABLE track');
  }

  private addToTrail(steps: Step[]) {
    this.ctx.storage.sql.exec('INSERT INTO trail VALUES (?)', JSON.stringify(steps));
  }

  info(): GameInfo | null {
    const d = this.game?.d;
    if (!d) return null;
    const { phase, practice, players } = d;
    return {
      phase, practice,
      indoors: d.settings.indoors,
      host: players.find((p) => p.id === d.hostId)?.name ?? '',
      players: players.length,
      full: players.length >= MAX_PLAYERS,
      ago: phase === 'lobby' ? 0 : Date.now() - d.startedAt,
    };
  }

  /** Used by the native apps while backgrounded, when their WebSocket may be asleep. */
  async locate(token: string, loc: unknown): Promise<boolean> {
    const p = token && this.game?.d.players.find((q) => q.token === token);
    if (!p) return false;
    const { lat, lng, acc, heard } = (loc ?? {}) as { lat: number; lng: number; acc: number; heard?: [string, number][] };
    this.apply(() => {
      this.game!.handle(p.id, { t: 'loc', lat, lng, acc }, Date.now());
      if (heard) this.game!.handle(p.id, { t: 'heard', heard }, Date.now());
    });
    return true;
  }

  /** Everything somebody has to say and to know in one request, when they cannot keep a line open. */
  async letter(token: string, letter: unknown): Promise<Answer | null> {
    const p = token && this.game?.d.players.find((q) => q.token === token);
    if (!p) return null;
    const now = Date.now();
    const { loc, heard, steps, sent, since } = (letter ?? {}) as Letter;
    const problems: string[] = [];
    const turnedDown = (why: string) => void problems.push(why);
    if (!p.online) p.offlineAt = now;
    if (loc) this.apply(() => this.game!.handle(p.id, { t: 'loc', lat: loc.lat, lng: loc.lng, acc: loc.acc }, now));
    if (heard) this.apply(() => this.game!.handle(p.id, { t: 'heard', heard }, now));
    const kept = Array.isArray(steps) && steps.length ? this.fillIn(p.id, steps, now) : undefined;
    for (const m of Array.isArray(sent) ? sent.slice(0, LETTER_PART) : []) {
      if (m && typeof m === 'object') await this.act(p.id, m, now, turnedDown);
    }
    const { game } = this;
    // The game can have ended meanwhile, or they have left it with this.
    const me = game?.player(p.id);
    if (!game || me?.token !== token) return null;
    return { state: game.viewFor(me, now), lines: linesSince(game.linesFor(me), since), got: me.got ?? 0, kept, problems };
  }

  /** For someone who left with no signal, and whose phone can only say so later. */
  async leave(token: string): Promise<boolean> {
    const p = token && this.game?.d.players.find((q) => q.token === token);
    if (!p) return false;
    this.apply(() => this.game!.handle(p.id, { t: 'leave' }, Date.now()));
    this.seeOut(p.id, 'gone');
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    server.serializeAttachment({ accountId: request.headers.get('x-skiddadle-account') });
    this.ctx.acceptWebSocket(server);
    if (!this.game) {
      this.send(server, { t: 'bye', why: 'gone' });
      server.close(4004, 'gone');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (!this.game) return ws.close(4004, 'gone');
    if ((typeof raw === 'string' ? raw.length : raw.byteLength) > MAX_MESSAGE) return ws.close(1009, 'too big');
    if (typeof raw !== 'string') return this.passOn(ws, raw);
    if (this.flooding(ws)) return;
    let m: Sent;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    if (!m || typeof m !== 'object') return;

    const now = Date.now();
    const id = this.idOf(ws);
    if (!id) return this.greet(ws, m, now);

    if (m.t === 'replay') {
      const p = this.game.player(id);
      const replay = p && this.game.insider(p) && this.replay();
      if (replay) this.send(ws, { t: 'replay', replay });
      return;
    }
    if (m.t === 'trail') {
      const until = this.fillIn(id, m.steps, now, ws);
      if (until !== undefined) this.send(ws, { t: 'kept', until });
      return;
    }
    if (m.t === 'line') return void (m.weak === true ? this.weak.add(ws) : this.weak.delete(ws));
    if (m.t === 'talk') return this.apply(() => (m.on === true ? this.startTalk(ws, id, m.to) : this.endTalk(id)), ws);
    await this.act(id, m, now, ws);
    if (Number.isSafeInteger(m.n)) this.send(ws, { t: 'got', n: m.n! });

    // Everyone else can wait a moment, but the next tap goes on from what this one did.
    const p = this.game?.player(id);
    if (p && this.game!.dirty && m.t !== 'loc' && m.t !== 'leave') this.show(ws, p, now);
  }

  /** One thing somebody did, whichever way it got here. */
  private async act(id: string, m: Sent, now: number, back: Back) {
    const who = this.game?.player(id);
    if (!this.game || !who) return;
    if (Number.isSafeInteger(m.n)) {
      // It is here already, and only the answer never got there.
      if (m.n! <= (who.got ?? 0)) return;
      who.got = m.n;
    }
    if (m.t === 'start' && this.game.d.hostId === id && this.game.d.phase === 'lobby' && !this.game.startBlocker()) {
      const passProblem = await this.startPassProblem();
      if (passProblem) return this.refuse(back, passProblem);
      if (!this.game) return;
    }
    // The next round clears this one away, so it has to be in the accounts by then. Nobody has to wait for that to work.
    if (m.t === 'again' && this.game.d.hostId === id) {
      await this.archiveFinished().catch(() => {});
      if (!this.game) return;
    }
    this.apply(() => this.game!.handle(id, m, now), back);

    const target = m.t === 'leave' ? id : m.t === 'kick' ? m.id : null;
    if (target && !this.game.player(target)?.online) this.seeOut(target, m.t === 'kick' ? 'kicked' : 'gone');
  }

  /**
   * Someone is back who had no signal for a while. If the game is over by now, everyone's replay is missing a piece.
   * Says up to when the steps were that have arrived.
   */
  private fillIn(id: string, steps: Track, now: number, back?: Back): number | undefined {
    let used = 0;
    this.apply(() => void (used = this.game!.fillIn(id, steps, now)), back);
    if (used) this.passOnSteps();
    const until = Array.isArray(steps) ? Number(steps.at(-1)?.[0]) : NaN;
    return Number.isFinite(until) ? until : undefined;
  }

  private passOnSteps() {
    this.patched = true;
    this.saveSoon();
    const replay = this.replay();
    if (!replay) return;
    const raw = JSON.stringify({ t: 'replay', replay } satisfies ServerMsg);
    for (const [socket, owner] of this.sockets()) {
      const p = this.game!.player(owner);
      if (p && this.game!.insider(p)) this.push(socket, raw);
    }
  }

  private replay(): Replay | null {
    const game = this.game!;
    const { phase, plan } = game.d;
    const { indoors } = game.d.settings;
    return phase === 'ended' && (plan || indoors) ? { tracks: this.tracks(), freed: game.freed(), late: game.late(), log: game.log(), turns: game.turns(), plan } : null;
  }

  /** Closes whatever is still open to someone who is no longer in the game. */
  private seeOut(id: string, why: 'kicked' | 'gone') {
    for (const [socket, owner] of this.sockets()) {
      if (owner !== id) continue;
      this.send(socket, { t: 'bye', why });
      socket.serializeAttachment(null);
      socket.close(4001, 'left');
    }
  }

  private flooding(ws: WebSocket): boolean {
    const second = Math.floor(Date.now() / 1000);
    const rate = this.rates.get(ws);
    if (rate?.second === second) return ++rate.count > MAX_RATE;
    this.rates.set(ws, { second, count: 1 });
    return false;
  }

  private async greet(ws: WebSocket, m: ClientMsg, now: number) {
    const game = this.game!;
    const accountId = (ws.deserializeAttachment() as { accountId?: string | null } | null)?.accountId ?? null;
    if (m.t === 'resume') {
      const known = () => game.d.players.find((q) => !q.bot && q.token === m.token);
      if (!known()) this.apply(() => void game.comeBack(m.token, now), ws);
      const p = known();
      if (!p) {
        this.send(ws, { t: 'bye', why: 'gone' });
        return ws.close(4004, 'gone');
      }
      // The same player on a second tab or device: newest wins.
      for (const [old, id] of this.sockets()) {
        if (id !== p.id) continue;
        old.serializeAttachment(null);
        this.send(old, { t: 'bye', why: 'replaced' });
        old.close(4000, 'replaced');
      }
      this.endTalk(p.id);
      if (accountId && !this.accountPlayers[p.id]) this.hasAccount(p.id, accountId);
      if (accountId) this.ctx.waitUntil(this.inTurn(() => this.saveLate(p.id)).catch(() => {}));
      ws.serializeAttachment({ id: p.id, accountId: this.accountPlayers[p.id] ?? null });
      this.send(ws, { t: 'welcome', id: p.id, token: p.token, got: p.got ?? 0 });
      this.sendLines(ws, p, m.since);
      this.apply(() => {
        game.setOnline(p.id, true, now);
        game.dirty = true;
      }, ws);
    } else if (m.t === 'join') {
      this.apply(() => {
        const p = game.join(m.name, m.hostKey, now);
        if (accountId) this.hasAccount(p.id, accountId);
        ws.serializeAttachment({ id: p.id, accountId: accountId });
        this.send(ws, { t: 'welcome', id: p.id, token: p.token });
        this.sendLines(ws, p);
      }, ws);
    }
  }

  private hasAccount(id: string, accountId: string) {
    this.accountPlayers[id] = accountId;
    this.game!.holders.add(id);
    this.ctx.waitUntil(this.ctx.storage.put('accountPlayers', this.accountPlayers));
  }

  private sendLines(ws: WebSocket, p: Player, since?: number) {
    const lines = linesSince(this.game!.linesFor(p), since);
    const said = lines.filter((l) => l.said);
    this.send(ws, { t: 'lines', lines: lines.filter((l) => !l.said) });
    if (said.length) this.send(ws, { t: 'said', lines: said });
  }

  // ---- talking ---------------------------------------------------------------

  private startTalk(ws: WebSocket, id: string, to: Channel) {
    const p = this.game!.player(id);
    if (!p) return;
    this.endTalk(id);
    let barred = to === 'team' || to === 'all' ? this.game!.barred(p, to) : 'You cannot talk there.';
    if (!barred && !this.spendSound(ws, START_COST)) barred = 'Wait a moment before you talk again.';
    if (barred) {
      // Their phone takes it that they are talking unless it hears otherwise.
      this.sayTalk(ws, id, { n: 0, to }, false);
      throw new Refused(barred);
    }
    const taken = new Set([...this.talks.values()].map((t) => t.n));
    let n = 0;
    while (taken.has(n)) n++;
    const timer = setTimeout(() => this.endTalk(id, true), VOICE.longest);
    const talk: Talk = { ws, to, n, role: this.game!.side(p), told: new Set(), timer, notes: null };
    this.talks.set(id, talk);
    this.listeners(id, talk);
  }

  /** `cut` when it was not their own doing, so their phone needs telling too. */
  private endTalk(id: string, cut = false) {
    const talk = this.talks.get(id);
    if (!talk) return;
    clearTimeout(talk.timer);
    this.talks.delete(id);
    talk.notes?.scribe.end();
    for (const ws of cut ? [...talk.told, talk.ws] : talk.told) this.sayTalk(ws, id, talk, false);
  }

  private sayTalk(ws: WebSocket, id: string, { n, to }: Pick<Talk, 'n' | 'to'>, on: boolean) {
    this.send(ws, { t: 'talk', id, n, to, on });
  }

  /** Cuts off anyone who may no longer say what they are saying to the people they are saying it to. */
  private checkTalks() {
    const game = this.game!;
    for (const [id, talk] of this.talks) {
      const p = game.player(id);
      if (!p?.online || game.barred(p, talk.to) || (talk.to === 'team' && game.side(p) !== talk.role)) this.endTalk(id, true);
    }
  }

  /** Who hears it at this moment. Anyone who has just begun to, or just stopped, is told so. */
  private listeners(id: string, talk: Talk): WebSocket[] {
    const game = this.game!;
    const p = game.player(id)!;
    const hear: WebSocket[] = [];
    for (const [ws, other] of this.sockets()) {
      const q = game.player(other);
      if (q && game.reaches(p, talk.to, q)) hear.push(ws);
    }
    for (const ws of hear) if (!talk.told.has(ws)) this.sayTalk(ws, id, talk, true);
    for (const ws of talk.told) if (!hear.includes(ws)) this.sayTalk(ws, id, talk, false);
    talk.told = new Set(hear);
    return hear;
  }

  /** Runs many times a second for each person talking, so it never touches the storage. */
  private passOn(ws: WebSocket, raw: ArrayBuffer) {
    const id = this.idOf(ws);
    const talk = id && this.talks.get(id);
    if (!talk) return;
    if (raw.byteLength < MIN_SOUND || raw.byteLength > VOICE.maxBytes || !this.spendSound(ws, 1)) return;
    const frame = new Uint8Array(raw.byteLength + 1);
    frame[0] = talk.n;
    frame.set(new Uint8Array(raw), 1);
    for (const to of this.listeners(id, talk)) if (!(to.bufferedAmount > BACKED_UP)) this.push(to, frame);
    if (this.env.AI && this.game!.d.settings.captions) this.takeNotes(this.env.AI, id, talk, frame.subarray(1));
  }

  /** Has it written down for the people who hear it. When those change, what was said to the ones before ends there. */
  private takeNotes(ai: Ai, id: string, talk: Talk, sound: Uint8Array) {
    const game = this.game!;
    const p = game.player(id)!;
    if (talk.notes && !game.sameEars(talk.notes.speech, p)) {
      talk.notes.scribe.end();
      talk.notes = null;
    }
    if (!talk.notes) {
      const speech = game.speech(p, talk.to, Date.now());
      // Friends mostly speak the same language, so the others are a fair guess for somebody who has said nothing yet.
      const speaker = this.speakers.get(id) ?? { language: [...this.speakers.values()].find((s) => s.language)?.language };
      this.speakers.set(id, speaker);
      const scribe = new Scribe(ai, game.d, speaker, game.d.players.map((q) => q.name), (words, over) => {
        // Nothing to add, or the game is gone by now.
        if (this.game === game && (words || speech.id)) this.apply(() => game.writeDown(speech, words, over));
      });
      talk.notes = { speech, scribe };
    }
    // Nobody has to read what nobody else could hear.
    if (talk.notes.speech.for.length > 1) talk.notes.scribe.hear(sound);
  }

  private spendSound(ws: WebSocket, cost: number): boolean {
    const now = Date.now();
    const was = this.sound.get(ws) ?? { left: SOUND_BURST, at: now };
    const left = Math.min(SOUND_BURST, was.left + ((now - was.at) / 1000) * SOUND_RATE);
    const ok = left >= cost;
    this.sound.set(ws, { left: ok ? left - cost : left, at: now });
    return ok;
  }

  async webSocketClose(ws: WebSocket) {
    this.dropped(ws);
  }

  async webSocketError(ws: WebSocket) {
    this.dropped(ws);
  }

  private dropped(ws: WebSocket) {
    const id = this.idOf(ws);
    if (!id || !this.game) return;
    ws.serializeAttachment(null);
    if (this.sockets().some(([, other]) => other === id)) return;
    this.apply(() => this.game!.setOnline(id, false, Date.now()));
  }

  async alarm() {
    this.alarmAt = 0;
    if (!this.game) return;
    if (Date.now() >= this.game.expiresAt()) {
      for (const ws of this.ctx.getWebSockets()) {
        this.send(ws, { t: 'bye', why: 'gone' });
        ws.close(4004, 'gone');
      }
      this.stop();
      for (const id of [...this.talks.keys()]) this.endTalk(id);
      this.game = null;
      await this.ctx.storage.deleteAlarm();
      await this.ctx.storage.deleteAll();
      return;
    }
    this.apply(() => this.game!.advance(Date.now()));
    if (!this.alarmAt) await this.save();
  }

  // ---- plumbing --------------------------------------------------------------

  /** Tells whoever asked why not. */
  private refuse(back: Back, msg: string) {
    if (typeof back === 'function') back(msg);
    else this.send(back, { t: 'error', msg });
  }

  /** Runs one change, then delivers whatever it caused. */
  private apply(change: () => void, back?: Back) {
    const game = this.game!;
    try {
      // The clock stops while nobody is here, so catch up first.
      if (!this.timer) game.advance(Date.now());
      change();
    } catch (e) {
      if (!(e instanceof Refused)) throw e;
      if (back) this.refuse(back, e.message);
    }
    if (game.clearTracks) {
      game.clearTracks = false;
      this.ctx.storage.sql.exec('DELETE FROM trail');
    }
    this.checkTalks();
    if (game.dirty || game.fresh.size || game.outbox.length || game.post.length) this.tellSoon();
    this.run();
  }

  /** Full states are big, and one person tapping fast must not swamp everyone else's phone. */
  private tellSoon() {
    const wait = this.toldAt + TELL_GAP - Date.now();
    if (wait <= 0) this.tell();
    else this.telling ??= setTimeout(() => this.tell(), wait);
  }

  private tell() {
    if (this.telling) clearTimeout(this.telling);
    this.telling = null;
    const { game } = this;
    if (!game) return;
    const now = Date.now();
    this.toldAt = now;
    const { dirty, fresh } = game;
    const sockets = this.sockets();
    for (const [socket, id] of dirty || fresh.size ? sockets : []) {
      const p = game.player(id);
      if (!p || !(dirty || fresh.has(id))) continue;
      this.show(socket, p, now);
    }
    fresh.clear();
    game.dirty = false;
    const events = game.outbox.splice(0);
    const post = game.post.splice(0);
    const byId = new Map(sockets.map(([socket, id]) => [id, socket]));
    const say = (to: string, m: ServerMsg) => {
      const socket = byId.get(to);
      if (socket) this.send(socket, m);
    };
    for (const { to, line } of post) say(to, { t: line.said ? 'said' : 'lines', lines: [line] });
    for (const { to, event } of events) say(to, { t: 'event', e: event });
    // While a game is on it is saved every few seconds anyway, which is soon enough for a line.
    if (dirty || (post.length && !game.running)) this.saveSoon();
  }

  /**
   * Nothing goes out when nothing has changed that this player may know. An update that says nothing new still
   * says that something happened, and a hunter could tell from it that a runner used a power-up or left the zone.
   * For the same reason somebody who has only moved waits for the next tick, which comes at its own pace.
   */
  private show(ws: WebSocket, p: Player, now: number) {
    const view = this.game!.viewFor(p, now);
    const text = JSON.stringify({ ...view, now: 0, live: 0 });
    if (text === this.views.get(ws)) return;
    this.views.set(ws, text);
    this.shown.set(ws, JSON.stringify(view.live));
    this.send(ws, view);
  }

  private run() {
    if (!this.game?.running || this.empty) return this.stop();
    this.timer ??= setInterval(() => this.tick(), TICK);
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Friends often just close the page, and a clock nobody sees still uses up the day's allowance. */
  private get empty(): boolean {
    return Date.now() - this.game!.d.touchedAt > EMPTY_AFTER && !this.sockets().length;
  }

  private tick() {
    const game = this.game;
    if (!game?.running) return this.stop();
    const now = Date.now();
    this.apply(() => game.advance(now));
    this.ticks++;
    if (game.moved) {
      game.moved = false;
      for (const [socket, id] of this.sockets()) {
        const p = game.player(id);
        if (!p) continue;
        if (this.ticks % WEAK_TICKS && this.weak.has(socket)) {
          // They get it at the next turn, also if nobody takes another step.
          game.moved = true;
          continue;
        }
        // Hunters mostly have nobody to see, and every message wakes a phone's radio.
        const live = game.liveFor(p);
        const text = JSON.stringify(live);
        if (text === this.shown.get(socket)) continue;
        this.shown.set(socket, text);
        this.send(socket, { t: 'pos', now, live });
      }
    }
    if (now - this.savedAt >= SAVE_EVERY || !this.timer) this.ctx.waitUntil(this.save());
  }

  private saveSoon() {
    const wait = this.savedAt + SAVE_GAP - Date.now();
    if (wait <= 0) this.ctx.waitUntil(this.save());
    else this.saving ??= setTimeout(() => void this.save(), wait);
  }

  private async save() {
    if (this.saving) clearTimeout(this.saving);
    this.saving = null;
    const { game } = this;
    if (!game) return;
    const now = Date.now();
    this.savedAt = now;
    if (game.tracks.length) this.addToTrail(game.tracks.splice(0));
    // Moving the alarm is a write too, and one that comes early only sets the next.
    const wake = game.nextWake(now, this.empty);
    const move = this.alarmAt <= now || this.alarmAt > wake;
    if (move) this.alarmAt = wake;
    await this.ctx.storage.put('game', game.d);
    if (move) await this.ctx.storage.setAlarm(wake);
    if (game.d.phase === 'ended') await this.archiveFinished();
  }

  /** One after the other, as they look at what the one before has saved. */
  private inTurn(job: () => Promise<void>): Promise<void> {
    const done = this.saves.then(job);
    this.saves = done.catch(() => {});
    return done;
  }
  private archiveFinished = () => this.inTurn(() => this.archive());

  private async archive() {
    const game = this.game;
    if (!game || game.d.phase !== 'ended' || game.d.practice || !this.env.ACCOUNTS) return;
    // One game is many rounds, and each of them is a run.
    const runId = `${game.d.code}:${game.d.startedAt}`;
    const done = await this.ctx.storage.get('archived') === runId;
    const { patched } = this;
    if (done && !patched) return;
    this.patched = false;
    const day = new Date(game.d.endedAt).toISOString().slice(0, 10);
    const settings = game.d.settings;
    const modes = ['all games'];
    if (settings.teams) modes.push('teams');
    if (settings.objectives) modes.push('objectives');
    if (settings.compassOnly) modes.push('compass only');
    if (settings.indoors) modes.push('indoors', `indoors: ${settings.play}`);
    else if (settings.rescue) modes.push('rescue');
    if (settings.vip) modes.push('VIP');
    if (settings.infection) modes.push('infection');
    if (settings.autoCatch) modes.push('automatic catches');
    if (settings.swap) modes.push('sides change');
    if (settings.patchy) modes.push('poor signal');

    // All of it before anything is sent, because the next round may begin meanwhile.
    const people = game.d.players.filter((p) => !p.bot);
    const replay = this.replay();
    const anonymousIds = new Set(people.filter((p) => p.archiveConsent === false).map((p) => p.id));
    const keepers = people.filter((p) => Game.keeps(p));
    const runs = replay ? keepers.filter((p) => this.accountPlayers[p.id]).map((p) => ({
      accountId: this.accountPlayers[p.id], score: p.earned ?? p.points, ...prepareArchivedRun(game.viewFor(p, Date.now()), replay, anonymousIds),
    })) : [];

    // Guests may still make an account, and by then the next round may be on.
    const guests = replay ? keepers.filter((p) => !this.accountPlayers[p.id]).map((p) => p.id) : [];
    const last: LastRound | null = guests.length ? {
      runId, guests, d: game.d, anonymous: [...anonymousIds],
      replay: prepareArchivedRun(game.viewFor(people[0], Date.now()), replay!, anonymousIds).replay,
    } : null;

    const accounts = this.env.ACCOUNTS.getByName('global');
    // Those who do have an account get theirs, whatever becomes of this.
    const before = this.guests;
    this.guests = guests;
    if (last) await this.ctx.storage.put('lastRound', last).catch(() => void (this.guests = []));
    else if (before?.length !== 0) await this.ctx.storage.delete('lastRound');
    if (!done) await accounts.recordModes(runId, day, modes);
    for (const { accountId, score, state, replay } of runs) {
      if (done) await accounts.completeRun(runId, accountId, state, replay);
      else await accounts.recordRun(runId, accountId, state, replay, score);
    }
    await this.ctx.storage.put('archived', runId);
  }

  /** Somebody made an account after the round, so it goes in there after all. */
  private async saveLate(id: string) {
    // Phones come back all the time, and hardly any of them for this.
    if (this.guests && !this.guests.includes(id)) return;
    const last = await this.ctx.storage.get<LastRound>('lastRound');
    const accountId = this.accountPlayers[id];
    this.guests = last?.guests ?? [];
    if (!last?.guests.includes(id) || !accountId || !this.env.ACCOUNTS) return;
    const p = last.d.players.find((q) => q.id === id)!;
    const accounts = this.env.ACCOUNTS.getByName('global');
    // Somebody else may have deleted theirs meanwhile, and nobody gets to save them after that.
    const gone = new Set(await accounts.gone(Object.values(this.accountPlayers)));
    const anonymous = new Set([...last.anonymous, ...Object.keys(this.accountPlayers).filter((it) => gone.has(this.accountPlayers[it]))]);
    const { state, replay } = prepareArchivedRun(new Game(last.d).viewFor(p, last.d.endedAt), last.replay, anonymous);
    if (!await accounts.recordRun(last.runId, accountId, state, replay, p.earned ?? p.points)) return;
    this.guests = last.guests.filter((it) => it !== id);
    await this.ctx.storage.put('lastRound', { ...last, guests: this.guests });
    if (this.game) this.apply(() => this.game!.outbox.push({ to: id, event: { kind: 'saved' } }));
  }

  private idOf(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { id: string } | null)?.id ?? null;
  }

  private sockets(): [WebSocket, string][] {
    return this.ctx.getWebSockets().flatMap((ws) => {
      const id = this.idOf(ws);
      return id && ws.readyState === WebSocket.OPEN ? [[ws, id] as [WebSocket, string]] : [];
    });
  }

  private send(ws: WebSocket, m: ServerMsg) {
    this.push(ws, JSON.stringify(m));
  }

  private push(ws: WebSocket, raw: string | Uint8Array) {
    try {
      ws.send(raw);
    } catch {
      // Already closing; webSocketClose will tidy up.
    }
  }

  private tracks(): Record<string, Track> {
    const all: Record<string, Track> = {};
    const { tracks, d } = this.game!;
    const add = ([id, at, lat, lng]: Step) => void (all[id] ??= []).push([d.startedAt + at, lat, lng]);
    for (const { steps } of this.ctx.storage.sql.exec<{ steps: string }>('SELECT steps FROM trail ORDER BY rowid')) {
      (JSON.parse(steps) as Step[]).forEach(add);
    }
    tracks.forEach(add);
    for (const [id, track] of Object.entries(all)) {
      // What a phone kept while it had no signal comes later, and some of it had got through after all.
      let last = -Infinity;
      const whole = track.sort((a, b) => a[0] - b[0]).filter(([at]) => at - last >= STEP_GAP && ((last = at), true));
      const every = Math.ceil(whole.length / 600);
      all[id] = every > 1 ? whole.filter((_, i) => i % every === 0 || i === whole.length - 1) : whole;
    }
    return all;
  }
}
