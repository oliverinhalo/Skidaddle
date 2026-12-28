import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { Replay, StateMsg } from '../../shared/protocol';
import { refreshAccount, updateAccount, useAccount, type AccountInfo } from '../account';
import { SERVER } from '../platform';
import { Icon } from '../ui/icons';
import { Sheet, toast } from '../ui/kit';
import './account.css';

interface BoardRow {
  name: string;
  games: number;
  wins: number;
  score: number;
  catches: number;
  distance: number;
}

interface RunSummary {
  id: string;
  createdAt: number;
  winner: 'hunters' | 'runners' | null;
  place: string;
  players: number;
  score: number;
  won: boolean;
  catches: number;
  distance: number;
}

const ArchivedRun = lazy(() => import('./ArchivedRun'));

interface Stats {
  access: { day: string; source: string; device: string; count: number }[];
  modes: { day: string; mode: string; count: number }[];
  accounts: number;
  paymentsReady: boolean;
}

interface AdminAccount {
  name: string;
  email: string;
  lifetime: number;
  gamePasses: number;
  paidGamePasses: number;
}

// Kept for the life of the page so reopening the sheet refreshes quietly instead of flashing empty.
const runCache = new Map<string, RunSummary[]>();
let leadersCache: BoardRow[] | null = null;

const accessSource = (source: string) => source === 'internal' ? 'Within Skiddadle'
  : source === 'direct' ? 'Direct or unknown' : source === 'search' ? 'Search engine' : source;

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SERVER}${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', ...init?.headers },
  });
  const body = await response.json().catch(() => null) as { error?: string } | null;
  if (!response.ok) throw new Error(body?.error || 'That did not work. Try again.');
  return body as T;
}

export function AccountSheet({ onClose }: { onClose: () => void }) {
  const { account, checked } = useAccount();
  const [checking, setChecking] = useState(!checked);
  const [leaders, setLeaders] = useState<BoardRow[] | null>(() => leadersCache);
  const [runs, setRuns] = useState<RunSummary[] | null>(() => account ? runCache.get(account.id) ?? null : null);
  const [pickedRun, setPickedRun] = useState<{ state: StateMsg; replay: Replay } | null>(null);
  const [removingRun, setRemovingRun] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [accountSearch, setAccountSearch] = useState('');
  const [accountResultsQuery, setAccountResultsQuery] = useState('');
  const [accountResults, setAccountResults] = useState<AdminAccount[] | null>(null);
  const [accountNextOffset, setAccountNextOffset] = useState<number | null>(null);
  const [searchingAccounts, setSearchingAccounts] = useState(false);
  const [revokingEmail, setRevokingEmail] = useState<string | null>(null);
  const [buyingPass, setBuyingPass] = useState<'game' | 'lifetime' | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [grant, setGrant] = useState('');
  const [creating, setCreating] = useState(false);
  const [starting, setStarting] = useState(false);
  const startingRef = useRef(false);
  const [agree, setAgree] = useState(false);
  const [payAgree, setPayAgree] = useState(false);
  const [problem, setProblem] = useState('');
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [paymentTimedOut, setPaymentTimedOut] = useState(false);
  const [paymentFailed, setPaymentFailed] = useState(false);

  const accountId = account?.id ?? null;

  useEffect(() => {
    let here = true;
    void refreshAccount()
      .catch((e: Error) => { if (here) setProblem(e.message); })
      .finally(() => { if (here) setChecking(false); });
    if (leadersCache) setLeaders(leadersCache);
    void request<{ leaders: BoardRow[] }>('/api/leaderboard')
      .then((board) => {
        leadersCache = board.leaders;
        if (here) setLeaders(board.leaders);
      })
      .catch((e: Error) => {
        if (here) {
          setProblem(e.message);
          setLeaders((current) => current ?? []);
        }
      });
    return () => { here = false; };
  }, []);

  useEffect(() => {
    if (!accountId) {
      setRuns(null);
      return;
    }
    let here = true;
    setRuns(runCache.get(accountId) ?? null);
    void request<{ runs: RunSummary[] }>('/api/account/runs')
      .then(({ runs }) => {
        runCache.set(accountId, runs);
        if (here) setRuns(runs);
      })
      .catch((e: Error) => {
        if (here) {
          setProblem(e.message);
          setRuns((current) => current ?? []);
        }
      });
    return () => { here = false; };
  }, [accountId]);

  const begin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (startingRef.current) return;
    startingRef.current = true;
    setStarting(true);
    setProblem('');
    try {
      const result = await request<{ challenge: string; message: string } | AccountInfo>('/api/auth/start', {
        method: 'POST',
        body: JSON.stringify({ email, password, name, create: creating }),
      });
      if ('challenge' in result) {
        setChallenge(result.challenge);
      } else {
        updateAccount(result);
        setPassword('');
        toast(`Welcome back, ${result.name}.`);
      }
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      startingRef.current = false;
      setStarting(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblem('');
    try {
      const next = await request<AccountInfo>('/api/auth/verify', {
        method: 'POST',
        body: JSON.stringify({ challenge, code }),
      });
      updateAccount(next);
      setChallenge('');
      setPassword('');
      toast(creating ? `Welcome, ${next.name}. Your free game pass is ready.` : `Welcome, ${next.name}.`);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const admin = async () => {
    try {
      setStats(await request<Stats>('/api/admin/stats'));
      setProblem('');
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const addGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetEmail = grant.trim().toLowerCase();
      await request('/api/admin/grant', { method: 'POST', body: JSON.stringify({ email: targetEmail }) });
      setGrant('');
      setAccountResults((current) => current?.map((result) => result.email === targetEmail
        ? { ...result, lifetime: 1 }
        : result) ?? null);
      toast('Lifetime access granted.');
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const searchAccounts = async (e: React.FormEvent) => {
    e.preventDefault();
    setProblem('');
    setSearchingAccounts(true);
    const query = accountSearch.trim();
    try {
      const result = await request<{ accounts: AdminAccount[]; nextOffset: number | null }>(
        `/api/admin/accounts?q=${encodeURIComponent(query)}`,
      );
      setAccountResults(result.accounts);
      setAccountNextOffset(result.nextOffset);
      setAccountResultsQuery(query);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setSearchingAccounts(false);
    }
  };

  const loadMoreAccounts = async () => {
    if (accountNextOffset === null) return;
    setProblem('');
    setSearchingAccounts(true);
    try {
      const result = await request<{ accounts: AdminAccount[]; nextOffset: number | null }>(
        `/api/admin/accounts?q=${encodeURIComponent(accountResultsQuery)}&offset=${accountNextOffset}`,
      );
      setAccountResults((current) => [...(current ?? []), ...result.accounts]);
      setAccountNextOffset(result.nextOffset);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setSearchingAccounts(false);
    }
  };

  const revokeAccountAccess = async (target: AdminAccount) => {
    if (!window.confirm(`Revoke all unused hosting passes from ${target.name} (${target.email})?`)) return;
    setProblem('');
    setRevokingEmail(target.email);
    try {
      await request('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ email: target.email }) });
      toast('Unused hosting access revoked.');
      setAccountResults((current) => current?.map((result) => result.email === target.email
        ? { ...result, lifetime: 0, gamePasses: 0, paidGamePasses: 0 }
        : result) ?? null);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setRevokingEmail(null);
    }
  };

  const buyPass = async (pass: 'game' | 'lifetime') => {
    if (!payAgree) return setProblem('Please agree to the Terms of Service, Privacy Policy, and digital refund waiver before buying.');
    setProblem('');
    setBuyingPass(pass);
    try {
      const result = await request<{ url: string }>('/api/payments/checkout', {
        method: 'POST',
        body: JSON.stringify({ pass }),
      });
      location.assign(result.url);
    } catch (error) {
      setProblem((error as Error).message);
      setBuyingPass(null);
    }
  };

  const params = new URLSearchParams(location.search);
  const paymentReturn = params.get('payment');
  const paymentReference = params.get('reference') ?? '';
  useEffect(() => {
    if (paymentReturn !== 'complete' || !/^[a-f0-9]{32}$/.test(paymentReference)) return;
    let attempts = 0;
    const check = async () => {
      attempts++;
      try {
        const status = await request<{ status: 'paid' | 'pending' | 'failed' }>(`/api/payments/status?reference=${encodeURIComponent(paymentReference)}`);
        if (status.status === 'paid') {
          await refreshAccount(true);
          setPaymentConfirmed(true);
          clearInterval(timer);
        } else if (status.status === 'failed') {
          setPaymentFailed(true);
          clearInterval(timer);
        } else if (attempts >= 30) {
          setPaymentTimedOut(true);
          clearInterval(timer);
        }
      } catch (error) {
        setProblem((error as Error).message);
        if (attempts >= 30) clearInterval(timer);
      }
    };
    const timer = window.setInterval(() => void check(), 2000);
    void check();
    return () => clearInterval(timer);
  }, []);

  return (
    <Sheet title="Accounts & scores" onClose={onClose} className="account-sheet">
      {paymentReturn === 'complete' && <p className="aside" role="status">{paymentConfirmed
        ? 'Payment confirmed. Your pass is ready.'
        : paymentFailed ? 'Payment did not complete. No pass was issued; you can try again below.'
        : paymentTimedOut ? 'Payment confirmation is taking longer than expected. Use Refresh pass status to check again.'
          : 'Checking your payment with SumUp…'}</p>}
      {paymentReturn === 'cancelled' && <p className="aside" role="status">Payment cancelled. You have not been charged.</p>}
      {!checked && checking ? <p className="aside" role="status">Checking your account…</p> : account ? <>
        <p className="account-hello"><b>{account.name}</b><small>Signed in · {account.email}</small></p>
        {account.lifetime && <p className="account-pass">Lifetime pass</p>}
        <section>
          <h3>Host passes</h3>
          {account.lifetime ? <p className="aside">Your lifetime pass lets you host as many games as you like.</p> : <>
            <p className="aside">{account.gamePasses} single-game pass{account.gamePasses === 1 ? '' : 'es'} available. Each covers one new hosted game. Joining games is free.</p>
            <p className="aside">Payments are processed by SumUp. Paid passes may not be available until your merchant account is verified and online payments are enabled.</p>
            {paymentReturn === 'complete' && <button type="button" className="text-button" onClick={async () => {
              try {
                const status = await request<{ status: 'paid' | 'pending' | 'failed' }>(`/api/payments/status?reference=${encodeURIComponent(paymentReference)}`);
                if (status.status === 'paid') {
                  await refreshAccount(true);
                  setPaymentConfirmed(true);
                  setPaymentTimedOut(false);
                  setPaymentFailed(false);
                } else if (status.status === 'failed') {
                  setPaymentFailed(true);
                }
              } catch (error) {
                setProblem((error as Error).message);
              }
            }}>Refresh pass status</button>}
            <label className="field">
              <span>I agree to the <a href="/terms" style={{ color: '#ffd700' }}>Terms of Service</a>, <a href="/privacy" style={{ color: '#ffd700' }}>Privacy Policy</a>, and the <a href="/refunds" style={{ color: '#ffd700' }}>digital refund waiver</a></span>
              <input type="checkbox" checked={payAgree} onChange={(e) => setPayAgree(e.target.checked)} required />
            </label>
            <div className="host-pass-options">
              <button type="button" className="button" disabled={!!buyingPass || !payAgree} onClick={() => void buyPass('game')}>
                {buyingPass === 'game' ? 'Opening checkout…' : 'Buy one game · £1'}
              </button>
              <button type="button" className="button" disabled={!!buyingPass || !payAgree} onClick={() => void buyPass('lifetime')}>
                {buyingPass === 'lifetime' ? 'Opening checkout…' : 'Buy lifetime hosting · £10'}
              </button>
            </div>
          </>}
          {problem && <p className="problem" role="alert">{problem}</p>}
        </section>
        <button type="button" className="button account-logout" onClick={async () => {
          try {
            await request('/api/auth/logout', { method: 'POST' });
            runCache.clear();
            updateAccount(null);
            setRuns(null);
            setStats(null);
          } catch (error) {
            setProblem((error as Error).message);
          }
        }}>Sign out</button>
        <section>
          <h3>Saved runs</h3>
          {runs === null ? <p className="aside" role="status">Loading saved runs…</p> : runs.length ? <ul className="account-runs">{runs.map((run) => (
            <li key={run.id}>
              <button type="button" onClick={async () => {
                try {
                  setPickedRun(await request<{ state: StateMsg; replay: Replay }>(`/api/account/runs/${encodeURIComponent(run.id)}`));
                } catch (error) {
                  setProblem((error as Error).message);
                }
              }}>
                <span><b>{run.won ? 'Won' : 'Played'} · {new Date(run.createdAt).toLocaleDateString()}</b>
                  <small>{run.place} · {run.players} players · {run.score} points · {run.catches} catches</small></span>
                <Icon name="chevron" turn={-90} />
              </button>
              {removingRun === run.id ? <p className="account-remove">
                Remove this replay? <button type="button" className="text-button" onClick={async () => {
                  try {
                    await request(`/api/account/runs/${encodeURIComponent(run.id)}`, { method: 'DELETE' });
                    const next = (runs ?? []).filter((item) => item.id !== run.id);
                    setRuns(next);
                    if (accountId) runCache.set(accountId, next);
                    setRemovingRun(null);
                  } catch (error) {
                    setProblem((error as Error).message);
                  }
                }}>Yes, remove</button>
                <button type="button" className="text-button" onClick={() => setRemovingRun(null)}>Keep</button>
              </p> : <button type="button" className="text-button" onClick={() => setRemovingRun(run.id)}>Remove saved replay</button>}
            </li>
          ))}</ul> : <p className="aside">No cloud replays saved yet.</p>}
        </section>
      </> : challenge ? (
        <form onSubmit={verify}>
          <p className="aside">Enter the six-digit code sent to <b>{email}</b> to verify your email. You only need to do this once.</p>
          <label className="field"><span>Email code</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} />
          </label>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="slab go" disabled={code.length !== 6}>Verify email</button>
        </form>
      ) : (
        <form onSubmit={begin}>
          <p className="aside">Accounts are free. Verify your email once and get one free game pass to host your first game.</p>
          <div className="account-choice">
            <button type="button" aria-pressed={!creating} disabled={starting} onClick={() => setCreating(false)}>Sign in</button>
            <button type="button" aria-pressed={creating} disabled={starting} onClick={() => setCreating(true)}>Create account</button>
          </div>
          {creating && (
            <label className="field">
              <span>I agree to the <a href="/terms" style={{ color: '#ffd700' }}>Terms of Service</a>, <a href="/privacy" style={{ color: '#ffd700' }}>Privacy Policy</a>, and the <a href="/refunds" style={{ color: '#ffd700' }}>digital refund waiver</a></span>
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} required />
            </label>
          )}
          {creating && <label className="field"><span>Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={40} required />
          </label>}
          <label className="field"><span>Email</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" required />
          </label>
          <label className="field"><span>Password</span>
            <input value={password} onChange={(e) => setPassword(e.target.value)} type="password"
              autoComplete={creating ? 'new-password' : 'current-password'} minLength={12} maxLength={128} required />
          </label>
          <p className="aside">Use at least 12 characters. We only email a code when you create your account to verify your email.</p>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button className="slab go" disabled={starting}>
            {starting ? (creating ? 'Creating account…' : 'Signing in…') : creating ? 'Create account' : 'Sign in'} <Icon name="arrow" size={22} turn={90} />
          </button>
        </form>
      )}

      <section>
        <h3>Leaderboard</h3>
        {leaders === null ? <p className="aside" role="status">Loading leaderboard…</p> : leaders.length ? <ol className="account-leaders">
          {leaders.map((row, i) => <li key={`${row.name}-${i}`}><i>{i + 1}</i><b>{row.name}</b><span>{row.wins} wins · {row.score} points</span></li>)}
        </ol> : <p className="aside">No saved runs yet. Players who leave replay saving on receive a replay; anyone who opts out is anonymous and their route is excluded.</p>}
      </section>

      {account?.admin && <section>
        <button type="button" className="menu-row" aria-expanded={!!stats} onClick={() => stats ? setStats(null) : void admin()}>
          Admin panel <Icon name="chevron" turn={stats ? 180 : 0} />
        </button>
        {stats && <>
          <p className="aside">{stats.accounts} verified accounts. Lifetime and single-game hosting passes are available; creating accounts and joining games are free.</p>
          <form className="account-grant" onSubmit={addGrant}>
            <label className="field"><span>Grant lifetime access by email</span>
              <input value={grant} onChange={(e) => setGrant(e.target.value)} type="email" required />
            </label>
            <button className="button">Grant free pass</button>
          </form>
          <form className="account-search" role="search" onSubmit={searchAccounts}>
            <label className="field"><span>Find verified accounts by name or email</span>
              <input type="search" value={accountSearch} onChange={(e) => setAccountSearch(e.target.value)}
                maxLength={100} placeholder="Leave blank to view everyone" />
            </label>
            <button className="button" disabled={searchingAccounts}>
              {searchingAccounts ? 'Searching…' : accountSearch.trim() ? 'Search accounts' : 'View all accounts'}
            </button>
          </form>
          {accountResults && <ul className="admin-accounts" aria-live="polite">
            {accountResults.length ? accountResults.map((result) => (
              <li key={result.email}>
                <span className="admin-account-details"><b>{result.name}</b><small>{result.email}</small></span>
                <span className="admin-account-passes">
                  {result.lifetime > 0 && <small className="admin-pass admin-pass-lifetime">Lifetime</small>}
                  {result.paidGamePasses > 0 && <small className="admin-pass admin-pass-purchased">
                    {result.paidGamePasses} purchased game pass{result.paidGamePasses === 1 ? '' : 'es'}
                  </small>}
                  {result.gamePasses - result.paidGamePasses > 0 && <small className="admin-pass admin-pass-free">
                    {result.gamePasses - result.paidGamePasses} free game pass{result.gamePasses - result.paidGamePasses === 1 ? '' : 'es'}
                  </small>}
                  {!result.lifetime && result.gamePasses === 0 && <small className="admin-pass admin-pass-none">No hosting access</small>}
                  {(result.lifetime > 0 || result.gamePasses > 0) && <button type="button" className="text-button admin-revoke"
                    disabled={revokingEmail === result.email} onClick={() => void revokeAccountAccess(result)}>
                    {revokingEmail === result.email ? 'Revoking…' : 'Revoke access'}
                  </button>}
                </span>
              </li>
            )) : <li className="aside">No verified accounts found.</li>}
            {accountNextOffset !== null && <li className="admin-load-more">
              <button type="button" className="text-button" disabled={searchingAccounts} onClick={() => void loadMoreAccounts()}>
                {searchingAccounts ? 'Loading…' : 'Load more accounts'}
              </button>
            </li>}
          </ul>}
          <h4>Where visits come from</h4>
          <p className="aside">Each count is a page load. Within Skiddadle means a link from another page here; direct or unknown means the browser sent no referrer. Devices are estimated from the browser.</p>
          <ol className="account-stats">{stats.access.slice(0, 20).map((row, i) =>
            <li key={`${row.day}-${row.source}-${row.device}-${i}`}><span>{row.day} · {accessSource(row.source)} · {row.device}</span><b>{row.count}</b></li>)}</ol>
          <h4>Game modes</h4>
          <p className="aside">Completed games counted once per mode, by day.</p>
          <ol className="account-stats">{stats.modes.length ? stats.modes.slice(0, 20).map((row, i) =>
            <li key={`${row.day}-${row.mode}-${i}`}><span>{row.day} · {row.mode}</span><b>{row.count}</b></li>)
            : <li className="aside">No completed mode data yet.</li>}</ol>
        </>}
      </section>}
      {pickedRun && <Suspense fallback={<Sheet title="Loading replay" onClose={() => setPickedRun(null)}><p className="aside">Loading the map…</p></Sheet>}>
        <ArchivedRun run={pickedRun} onClose={() => setPickedRun(null)} />
      </Suspense>}
    </Sheet>
  );
}
