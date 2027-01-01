import { useSyncExternalStore } from 'react';
import { SERVER, store } from './platform';

export interface AccountInfo {
  id: string;
  email: string;
  name: string;
  admin: boolean;
  lifetime: boolean;
  gamePasses: number;
}

export interface AccountSnapshot {
  account: AccountInfo | null;
  /** Whether the account is known well enough to show either the account or sign-in form without waiting. */
  checked: boolean;
}

const isAccount = (value: Partial<AccountInfo> | null): value is AccountInfo =>
  !!value
  && typeof value.id === 'string'
  && typeof value.name === 'string'
  && typeof value.email === 'string'
  && typeof value.gamePasses === 'number';

const cached = store.get<Partial<AccountInfo> | null>('account', null);
const initial = isAccount(cached) ? cached : null;

let snapshot: AccountSnapshot = { account: initial, checked: !!initial };
let inFlight: Promise<AccountInfo | null> | null = null;
let generation = 0;
const subscribers = new Set<() => void>();

function publish(next: AccountSnapshot) {
  snapshot = next;
  subscribers.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
};

const getSnapshot = () => snapshot;

export function useAccount(): AccountSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Updates the account everywhere at once, without a loading flash. */
export function updateAccount(account: AccountInfo | null) {
  if (account) {
    store.set('account', account);
    store.set('name', account.name);
  } else {
    store.drop('account');
  }
  publish({ account, checked: true });
}

async function fetchAccount(): Promise<AccountInfo | null> {
  const response = await fetch(`${SERVER}/api/auth/me`, { credentials: 'same-origin', cache: 'no-store' });
  if (!response.ok) throw new Error('Could not check your account. Try again.');
  return await response.json() as AccountInfo | null;
}

/** Checks the session with the server, sharing one request between everything that asks at once. */
export function refreshAccount(force = false): Promise<AccountInfo | null> {
  if (inFlight && !force) return inFlight;
  const run = ++generation;
  const request = fetchAccount().then((account) => {
    if (run === generation) updateAccount(account);
    return account;
  }).finally(() => {
    if (inFlight === request) inFlight = null;
  });
  inFlight = request;
  return request;
}

/** Asks the server for something, and puts what it says went wrong into an error. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SERVER}${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(body?.error || 'That did not work. Try again.');
  return body as T;
}
