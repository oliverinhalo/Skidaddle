import { type FormEvent, useEffect, useState } from 'react';
import { SITE_NAME } from '../../shared/vars';
import { request } from '../account';
import { toast } from '../ui/kit';

interface Stats {
  access: { day: string; source: string; device: string; count: number }[];
  modes: { day: string; mode: string; count: number }[];
  accounts: number;
}

interface AdminAccount {
  name: string;
  email: string;
  lifetime: number;
  gamePasses: number;
  paidGamePasses: number;
}

const accessSource = (source: string) => source === 'internal' ? `Within ${SITE_NAME}`
  : source === 'direct' ? 'Direct or unknown' : source === 'search' ? 'Search engine' : source;
const passes = (n: number, kind: string) => `${n} ${kind} game pass${n === 1 ? '' : 'es'}`;

/** For whoever runs the site: who may host, and how much it is used. */
export default function Admin() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [grant, setGrant] = useState('');
  const [search, setSearch] = useState('');
  const [asked, setAsked] = useState('');
  const [found, setFound] = useState<AdminAccount[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const failed = (error: unknown) => setProblem((error as Error).message);

  useEffect(() => {
    let here = true;
    request<Stats>('/api/admin/stats').then((stats) => here && setStats(stats), (error) => here && failed(error));
    return () => void (here = false);
  }, []);

  const addGrant = async (e: FormEvent) => {
    e.preventDefault();
    setProblem('');
    const email = grant.trim().toLowerCase();
    try {
      await request('/api/admin/grant', { method: 'POST', body: JSON.stringify({ email }) });
      setGrant('');
      setFound((all) => all?.map((it) => (it.email === email ? { ...it, lifetime: 1 } : it)) ?? null);
      toast('Lifetime access granted.');
    } catch (error) {
      failed(error);
    }
  };

  /** The first page of a new search, or the next page of the last one. */
  const look = async (query: string, offset?: number) => {
    setProblem('');
    setSearching(true);
    try {
      const page = await request<{ accounts: AdminAccount[]; nextOffset: number | null }>(
        `/api/admin/accounts?q=${encodeURIComponent(query)}${offset === undefined ? '' : `&offset=${offset}`}`,
      );
      setFound((all) => (offset === undefined ? page.accounts : [...(all ?? []), ...page.accounts]));
      setNext(page.nextOffset);
      setAsked(query);
    } catch (error) {
      failed(error);
    } finally {
      setSearching(false);
    }
  };

  const revoke = async (email: string) => {
    setProblem('');
    setSure(null);
    setRevoking(email);
    try {
      await request('/api/admin/revoke', { method: 'POST', body: JSON.stringify({ email }) });
      toast('Unused hosting access revoked.');
      setFound((all) => all?.map((it) => (it.email === email ? { ...it, lifetime: 0, gamePasses: 0, paidGamePasses: 0 } : it)) ?? null);
    } catch (error) {
      failed(error);
    } finally {
      setRevoking(null);
    }
  };

  return (
    <div className="admin">
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!stats ? !problem && <p className="aside" role="status">Loading</p> : <>
        <p className="aside">{stats.accounts} verified accounts. Making an account and joining games are free.</p>
        <form onSubmit={addGrant}>
          <label className="field"><span>Give lifetime access by email</span>
            <input value={grant} onChange={(e) => setGrant(e.target.value)} type="email" autoComplete="off" required />
          </label>
          <button className="button">Give a free pass</button>
        </form>
        <form role="search" onSubmit={(e) => { e.preventDefault(); void look(search.trim()); }}>
          <label className="field"><span>Find verified accounts by name or email</span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} maxLength={100} placeholder="Leave empty to see everyone" />
          </label>
          <button className="button" disabled={searching}>{searching ? 'Searching' : search.trim() ? 'Search accounts' : 'View all accounts'}</button>
        </form>
        {found && <ul className="account-list" aria-live="polite">
          {found.map((it) => (
            <li key={it.email}>
              <span className="who"><b>{it.name}</b><small>{it.email}</small>
                <small>{[it.lifetime > 0 && 'Lifetime pass', it.paidGamePasses > 0 && passes(it.paidGamePasses, 'bought'),
                  it.gamePasses - it.paidGamePasses > 0 && passes(it.gamePasses - it.paidGamePasses, 'free')].filter(Boolean).join(', ') || 'Cannot host'}</small></span>
              {(it.lifetime > 0 || it.gamePasses > 0) && sure !== it.email && (
                <button type="button" className="text-button" disabled={revoking === it.email} onClick={() => setSure(it.email)}>{revoking === it.email ? 'Revoking' : 'Revoke'}</button>
              )}
              {sure === it.email && <div className="account-sure">
                <p>Take away every pass they have not used?</p>
                <button type="button" className="button" onClick={() => setSure(null)}>Keep</button>
                <button type="button" className="button danger" onClick={() => void revoke(it.email)}>Yes, revoke</button>
              </div>}
            </li>
          ))}
          {!found.length && <li className="aside">No verified accounts found.</li>}
        </ul>}
        {next !== null && <button type="button" className="button" disabled={searching} onClick={() => void look(asked, next)}>{searching ? 'Loading' : 'Load more accounts'}</button>}
        <section>
          <h3>Where visits come from</h3>
          <p className="aside">Each count is a page load. Within {SITE_NAME} means a link from another page here. Direct or unknown means the browser did not say. Devices are a guess from the browser.</p>
          <ol className="account-list">{stats.access.slice(0, 20).map((row, i) => (
            <li key={i}><span className="who"><b>{accessSource(row.source)}</b><small>{row.day}, {row.device}</small></span><b>{row.count}</b></li>
          ))}</ol>
        </section>
        <section>
          <h3>Game modes</h3>
          <p className="aside">Finished games, counted once for each mode, by day.</p>
          <ol className="account-list">{stats.modes.slice(0, 20).map((row, i) => (
            <li key={i}><span className="who"><b>{row.mode}</b><small>{row.day}</small></span><b>{row.count}</b></li>
          ))}
          {!stats.modes.length && <li className="aside">No finished games yet.</li>}</ol>
        </section>
      </>}
    </div>
  );
}
