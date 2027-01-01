import { type ChangeEvent, useRef, useState } from 'react';
import { request } from '../account';
import { toast } from '../ui/kit';

type Row = Record<string, string | number | null>;
/** Accounts go first, because the rest belongs to them. */
const TABLES = ['accounts', 'payments', 'entitlements', 'host_passes', 'runs', 'mode_events', 'access_daily', 'welcomed'];
/** Letters in one request. */
const PIECE = 4_000_000;

/** A copy of everything to keep somewhere other than Cloudflare, and the way back. */
export function Copies() {
  const [doing, setDoing] = useState('');
  const [problem, setProblem] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const run = async (what: string, work: () => Promise<void>) => {
    setProblem('');
    setDoing(what);
    try {
      await work();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setDoing('');
    }
  };

  const save = () => run('Making a copy', async () => {
    const tables: Record<string, Row[]> = {};
    for (const table of TABLES) {
      tables[table] = [];
      for (let after: number | null = 0; after !== null;) {
        const piece: { rows: Row[]; next: number | null } = await request(`/api/admin/copy?table=${table}&after=${after}`);
        tables[table].push(...piece.rows);
        after = piece.next;
      }
    }
    const made = new Date().toISOString();
    const url = URL.createObjectURL(new Blob([JSON.stringify({ skidaddle: 1, made, tables })], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: `skidaddle-${made.slice(0, 10)}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  });

  const putBack = (e: ChangeEvent<HTMLInputElement>) => {
    const chosen = e.target.files?.[0];
    e.target.value = '';
    if (chosen) void run('Putting back', async () => {
      let tables: Record<string, Row[]>;
      try {
        ({ tables } = JSON.parse(await chosen.text()));
        if (!TABLES.every((table) => Array.isArray(tables[table]))) throw new Error();
      } catch {
        throw new Error('That file is not a copy from here.');
      }
      let added = 0;
      for (const table of TABLES) {
        let rows: Row[] = [];
        const send = async () => {
          if (rows.length) added += (await request<{ added: number }>('/api/admin/copy', { method: 'POST', body: JSON.stringify({ table, rows }) })).added;
          rows = [];
        };
        let size = 0;
        for (const row of tables[table]) {
          rows.push(row);
          size += JSON.stringify(row).length;
          if (size > PIECE || rows.length === 1000) {
            await send();
            size = 0;
          }
        }
        await send();
      }
      toast(added ? `Put back ${added} missing entr${added === 1 ? 'y' : 'ies'}.` : 'Nothing was missing.');
    });
  };

  return (
    <section>
      <h3>Copy of everything</h3>
      <p className="aside">Accounts, payments, passes and saved runs, without passwords. It holds people's email addresses, so keep it safe and delete it after 30 days. Putting one back adds what is missing now and changes nothing else. People it brings back choose a new password by email.</p>
      <div className="admin-copies">
        <button type="button" className="button" disabled={!!doing} onClick={() => void save()}>{doing === 'Making a copy' ? doing : 'Download a copy'}</button>
        <button type="button" className="button" disabled={!!doing} onClick={() => file.current?.click()}>{doing === 'Putting back' ? doing : 'Put a copy back'}</button>
        <input ref={file} type="file" accept="application/json,.json" hidden aria-label="Copy to put back" onChange={putBack} />
      </div>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}
