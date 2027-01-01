import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { Replay, StateMsg } from '../../shared/protocol';
import { ACCOUNT_TITLE, HOST_PASSES, LEGAL_CONSENT_ERROR, LEGAL_LINKS, type HostPass, formatPrice } from '../../shared/vars';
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

// Kept for the life of the page so reopening the sheet refreshes quietly instead of flashing empty.
const runCache = new Map<string, RunSummary[]>();
let leadersCache: BoardRow[] | null = null;

type PaymentStatus = 'paid' | 'pending' | 'failed';
type PaymentState = 'checking' | 'confirmed' | 'failed' | 'timedOut';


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

const checkPayment = (reference: string) =>
  request<{ status: PaymentStatus }>(`/api/payments/status?reference=${encodeURIComponent(reference)}`);

function ConsentField({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="consent-field">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} required />
      <span>
        I agree to the <a href={LEGAL_LINKS.terms.href}>{LEGAL_LINKS.terms.consentLabel}</a>,{' '}
        <a href={LEGAL_LINKS.privacy.href}>{LEGAL_LINKS.privacy.consentLabel}</a>, and the{' '}
        <a href={LEGAL_LINKS.refunds.href}>{LEGAL_LINKS.refunds.consentLabel}</a>
      </span>
    </label>
  );
}

export function AccountSheet({ onClose, onReady: _onReady, hosting: _hosting = false }: {
  onClose: () => void;
  onReady?: () => void;
  hosting?: boolean;
}) {
  const { account, checked } = useAccount();
  const [checking, setChecking] = useState(!checked);
  const [leaders, setLeaders] = useState<BoardRow[] | null>(() => leadersCache);
  const [runs, setRuns] = useState<RunSummary[] | null>(() => account ? runCache.get(account.id) ?? null : null);
  const [pickedRun, setPickedRun] = useState<{ state: StateMsg; replay: Replay } | null>(null);
  const [removingRun, setRemovingRun] = useState<string | null>(null);
  const [buyingPass, setBuyingPass] = useState<'game' | 'lifetime' | null>(null);
  const [publicPrices, setPublicPrices] = useState<{ game: number; lifetime: number } | null>(null);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [code, setCode] = useState('');
  const [challenge, setChallenge] = useState('');
  const [creating, setCreating] = useState(false);
  const [authStep, setAuthStep] = useState<'form' | 'verify' | 'forgot' | 'reset'>('form');
  const [starting, setStarting] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const startingRef = useRef(false);
  const [agree, setAgree] = useState(false);
  const [payAgree, setPayAgree] = useState(false);
  const [problem, setProblem] = useState('');
  const [passwordProblem, setPasswordProblem] = useState('');
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [paymentState, setPaymentState] = useState<PaymentState>('checking');

  const accountId = account?.id ?? null;

  useEffect(() => {
    let here = true;
    void request<{ game: number; lifetime: number }>('/api/payments/prices')
      .then((next) => { if (here) setPublicPrices(next); })
      .catch(() => {});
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
        setCode('');
        setAuthStep('verify');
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
      setCode('');
      setPassword('');
      setAuthStep('form');
      toast(creating ? `Welcome, ${next.name}. Your free game pass is ready.` : `Welcome, ${next.name}.`);
    } catch (error) {
      setProblem((error as Error).message);
    }
  };

  const sendReset = async () => {
    if (sendingCode) return;
    setSendingCode(true);
    setPasswordProblem('');
    try {
      const result = await request<{ challenge: string; message: string }>('/api/auth/forgot', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setChallenge(result.challenge);
      setCode('');
      setResetMessage(result.message);
      setAuthStep('reset');
    } catch (error) {
      setPasswordProblem((error as Error).message);
    } finally {
      setSendingCode(false);
    }
  };

  const reset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setSavingPassword(true);
    setPasswordProblem('');
    try {
      const next = await request<AccountInfo>('/api/auth/reset', {
        method: 'POST',
        body: JSON.stringify({ challenge, code, password: newPassword }),
      });
      updateAccount(next);
      setChallenge('');
      setCode('');
      setNewPassword('');
      setPassword('');
      setResetMessage('');
      setAuthStep('form');
      toast(`Password updated. Welcome back, ${next.name}.`);
    } catch (error) {
      setPasswordProblem((error as Error).message);
    } finally {
      setSavingPassword(false);
    }
  };

  const change = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPassword) return;
    setSavingPassword(true);
    setPasswordProblem('');
    try {
      await request('/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ current: currentPassword, password: newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      toast('Password changed.');
    } catch (error) {
      setPasswordProblem((error as Error).message);
    } finally {
      setSavingPassword(false);
    }
  };

  const backToSignIn = () => {
    setAuthStep('form');
    setChallenge('');
    setCode('');
    setNewPassword('');
    setResetMessage('');
    setPasswordProblem('');
    setProblem('');
  };

  const buyPass = async (pass: HostPass) => {
    if (!payAgree) return setProblem(LEGAL_CONSENT_ERROR);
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
        const { status } = await checkPayment(paymentReference);
        if (status === 'paid') {
          await refreshAccount(true);
          setPaymentState('confirmed');
          clearInterval(timer);
        } else if (status === 'failed') {
          setPaymentState('failed');
          clearInterval(timer);
        } else if (attempts >= 30) {
          setPaymentState('timedOut');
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
  }, [paymentReturn, paymentReference]);

  const paymentMessage = paymentState === 'confirmed' ? 'Payment confirmed. Your pass is ready.'
    : paymentState === 'failed' ? 'Payment did not complete. No pass was issued; you can try again below.'
    : paymentState === 'timedOut' ? 'Payment confirmation is taking longer than expected. Use Refresh pass status to check again.'
    : 'Checking your payment with SumUp…';

  return (
    <Sheet title={ACCOUNT_TITLE} onClose={onClose} className="account-sheet">
      {paymentReturn === 'complete' && <p className="aside" role="status">{paymentMessage}</p>}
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
                const { status } = await checkPayment(paymentReference);
                if (status === 'paid') {
                  await refreshAccount(true);
                  setPaymentState('confirmed');
                } else if (status === 'failed') {
                  setPaymentState('failed');
                }
              } catch (error) {
                setProblem((error as Error).message);
              }
            }}>Refresh pass status</button>}
            <ConsentField checked={payAgree} onChange={setPayAgree} />
            <div className="host-pass-options">
              {(['game', 'lifetime'] as const).map((pass) => (
                <button key={pass} type="button" className="button pass-choice" disabled={!!buyingPass || !payAgree} onClick={() => void buyPass(pass)}>
                  <b>{pass === 'game' ? 'One game' : 'Lifetime hosting'}</b>
                  <strong>{buyingPass === pass ? 'Opening checkout…' : formatPrice(publicPrices?.[pass] ?? HOST_PASSES[pass].amount)}</strong>
                  <small>{pass === 'game' ? 'Used when that game starts' : 'Host as many games as you like'}</small>
                </button>
              ))}
            </div>
          </>}
          {problem && <p className="problem" role="alert">{problem}</p>}
        </section>
        <section>
          <button type="button" className="menu-row" aria-expanded={passwordOpen} onClick={() => setPasswordOpen((open) => !open)}>
            Change password <Icon name="chevron" turn={passwordOpen ? 180 : 0} />
          </button>
          {passwordOpen && <form onSubmit={change}>
            <p className="aside">Changing your password signs out your other devices.</p>
            <label className="field"><span>Current password</span>
              <input value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} type="password"
                autoComplete="current-password" required />
            </label>
            <label className="field"><span>New password</span>
              <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="password"
                autoComplete="new-password" minLength={12} maxLength={128} required />
            </label>
            <p className="aside">Use between 12 and 128 characters.</p>
            {passwordProblem && <p className="problem" role="alert">{passwordProblem}</p>}
            <button className="button" disabled={savingPassword}>
              {savingPassword ? 'Changing…' : 'Change password'}
            </button>
          </form>}
        </section>
        <button type="button" className="button account-logout" onClick={async () => {
          try {
            await request('/api/auth/logout', { method: 'POST' });
            runCache.clear();
            updateAccount(null);
            setRuns(null);

            setCurrentPassword('');
            setNewPassword('');
            setPasswordProblem('');
            backToSignIn();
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
      </> : authStep === 'verify' ? (
        <form onSubmit={verify}>
          <p className="aside">Enter the six-digit code sent to <b>{email}</b> to verify your email. You only need to do this once.</p>
          <label className="field"><span>Email code</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} />
          </label>
          {problem && <p className="problem" role="alert">{problem}</p>}
          <button type="button" className="text-button" onClick={backToSignIn}>Back to sign in</button>
          <button className="slab go" disabled={code.length !== 6}>Verify email</button>
        </form>
      ) : authStep === 'forgot' ? (
        <form onSubmit={(e) => { e.preventDefault(); void sendReset(); }}>
          <p className="aside">Enter the email for your account. We will send a six-digit code so you can choose a new password.</p>
          <label className="field"><span>Email</span>
            <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="email" autoFocus required />
          </label>
          {passwordProblem && <p className="problem" role="alert">{passwordProblem}</p>}
          <button type="button" className="text-button" onClick={backToSignIn}>Back to sign in</button>
          <button className="slab go" disabled={sendingCode}>
            {sendingCode ? 'Sending code…' : 'Send reset code'} <Icon name="arrow" size={22} turn={90} />
          </button>
        </form>
      ) : authStep === 'reset' ? (
        <form onSubmit={reset}>
          <p className="aside">{resetMessage || `Enter the six-digit code sent to ${email} and choose a new password.`}</p>
          <label className="field"><span>Reset code</span>
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} />
          </label>
          <label className="field"><span>New password</span>
            <input value={newPassword} onChange={(e) => setNewPassword(e.target.value)} type="password"
              autoComplete="new-password" minLength={12} maxLength={128} required />
          </label>
          <p className="aside">Use between 12 and 128 characters. The code expires in 10 minutes.</p>
          {passwordProblem && <p className="problem" role="alert">{passwordProblem}</p>}
          <div className="account-links">
            <button type="button" className="text-button" onClick={backToSignIn}>Back to sign in</button>
            <button type="button" className="text-button" disabled={sendingCode} onClick={() => void sendReset()}>
              {sendingCode ? 'Sending…' : 'Send another code'}
            </button>
          </div>
          <button className="slab go" disabled={code.length !== 6 || newPassword.length < 12 || savingPassword}>
            {savingPassword ? 'Saving…' : 'Set new password'} <Icon name="arrow" size={22} turn={90} />
          </button>
        </form>
      ) : (
        <form onSubmit={begin}>
          <p className="aside">Accounts are free. Verify your email once and get one free game pass to host your first game.</p>
          <div className="account-choice" role="group" aria-label="Account action">
            <button type="button" aria-pressed={!creating} disabled={starting} onClick={() => {
              setCreating(false);
              setProblem('');
            }}>Sign in</button>
            <button type="button" aria-pressed={creating} disabled={starting} onClick={() => {
              setCreating(true);
              setProblem('');
            }}>Create account</button>
          </div>
          {creating && <ConsentField checked={agree} onChange={setAgree} />}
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
          <p className="aside">Use at least 12 characters. We email a code when you create your account or reset a forgotten password.</p>
          {!creating && <button type="button" className="text-button" onClick={() => {
            setAuthStep('forgot');
            setPasswordProblem('');
            setProblem('');
          }}>Forgot password?</button>}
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

      {pickedRun && <Suspense fallback={<Sheet title="Loading replay" onClose={() => setPickedRun(null)}><p className="aside">Loading the map…</p></Sheet>}>
        <ArchivedRun run={pickedRun} onClose={() => setPickedRun(null)} />
      </Suspense>}
    </Sheet>
  );
}
