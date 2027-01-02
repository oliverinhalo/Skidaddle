import type { AccountStore } from './accounts';
import type { GameRoom } from './room';

/** What Cloudflare hands the Worker: see wrangler.jsonc, and the README for the secrets. */
export interface Env {
  GAMES: DurableObjectNamespace<GameRoom>;
  ACCOUNTS: DurableObjectNamespace<AccountStore>;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  ADMIN_EMAIL?: string;
  ADMIN_ACCOUNTS?: string;
  SUMUP_API_KEY?: string;
  SUMUP_MERCHANT_CODE?: string;
  /** 'true' lets anyone host, without an account or a pass. */
  FREE_HOSTING?: string;
  AUTH: RateLimit;
  /** Turns speech into words. The game works without. */
  AI?: Ai;
  ASSETS: Fetcher;
  LIMITER: RateLimit;
  /** Looser: a whole school can share one address. Tight enough to make guessing codes hopeless. */
  DOOR: RateLimit;
}

export const freeHosting = (env: Env) => env.FREE_HOSTING === 'true';
