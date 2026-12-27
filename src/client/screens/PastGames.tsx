import { useMemo, useState } from 'react';
import { type LatLng, toXY } from '../../shared/geo';
import { type Zone, zoneCenter } from '../../shared/zone';
import { type PastGame, won } from '../history';
import { type LogLine, fateOf, logLines } from '../log';
import { rivals } from '../rivals';
import { clock, metres, wide } from '../ui/format';
import { Icon } from '../ui/icons';
import { Sheet } from '../ui/kit';
import { zoneWidth } from '../zones';
import './history.css';

const mine = (g: PastGame) => g.players.find((p) => p.id === g.me)!;

/** Such as "Sat 27 Dec, 14:05". The year only once it is another one. */
function when(at: number): string {
  const day = new Date(at);
  const year = day.getFullYear() === new Date().getFullYear() ? undefined : 'numeric';
  return day.toLocaleString(navigator.language, { weekday: year ? undefined : 'short', day: 'numeric', month: 'short', year, hour: 'numeric', minute: '2-digit' });
}

/** Enough to see at a glance. Who you met once is not what people look for. */
const RIVALS = 5;

/** Who you play with most, and who gets whom. */
export function Rivals({ games }: { games: PastGame[] }) {
  const all = useMemo(() => rivals(games), [games]);
  const [more, setMore] = useState(false);
  if (!all.length) return null;
  return (
    <section>
      <table className="rivals">
        <caption className="unseen">Who you play with, and how often you caught each other</caption>
        <thead><tr><th scope="col">Playing with</th><th scope="col">You caught</th><th scope="col">Caught you</th></tr></thead>
        <tbody>
          {(more ? all : all.slice(0, RIVALS)).map((r) => (
            <tr key={r.name}><th scope="row">{r.name}<small>{r.games} game{r.games === 1 ? '' : 's'}</small></th>{[r.yours, r.theirs].map((n, i) => <td key={i} className={n ? undefined : 'none'}>{n}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {!more && all.length > RIVALS && <button type="button" className="button past-more" onClick={() => setMore(true)}>Show all {all.length}</button>}
    </section>
  );
}

/** One row for each game. */
export function PastList({ games, onPick }: { games: PastGame[]; onPick: (game: PastGame) => void }) {
  return (
    <ul className="past-list">
      {games.map((g) => (
        <li key={g.id}>
          <button type="button" onClick={() => onPick(g)}>
            <i className={`mark ${mine(g).startRole}`} />
            <span>
              <b>{fateOf(mine(g), g)}</b>
              <small>{[when(g.endedAt), g.practice ? 'practice' : g.place].filter(Boolean).join(', ')}</small>
            </span>
            <span className="count">{won(g) ? 'Won' : 'Lost'}</span>
            <Icon name="chevron" size={20} turn={-90} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Everything this phone kept of one game. */
export function PastSheet({ game, onClose, onForget }: { game: PastGame; onClose: () => void; onForget: () => void }) {
  const [sure, setSure] = useState(false);
  const me = mine(game);
  const lines = useMemo(() => logLines(game), [game]);
  const facts = [
    ['Played', clock(game.endedAt - game.startedAt)],
    ['You went', metres(me.distance)],
    game.zone && ['Zone', `${wide(zoneWidth(game.zone))} wide`],
    ['Players', String(game.players.length)],
  ].filter((f) => f !== null);
  const order = [...game.players].sort((a, b) =>
    Number(a.startRole === 'hunter') - Number(b.startRole === 'hunter') || (b.caughtAt ?? Infinity) - (a.caughtAt ?? Infinity) || b.catches - a.catches);
  return (
    <Sheet title={game.winner === 'hunters' ? 'Hunters won' : 'Runners won'} onClose={onClose} className="past-sheet">
      <p className="past-when">{[when(game.endedAt), game.practice ? 'practice' : game.place].filter(Boolean).join(', ')}</p>
      {game.zone && <Way zone={game.zone} route={game.route} />}
      <dl className="record">{facts.map(([what, much]) => <div key={what}><dt>{what}</dt><dd>{much}</dd></div>)}</dl>
      <section>
        <h3>What happened</h3>
        <LogList lines={lines} />
      </section>
      <section>
        <h3>Players</h3>
        <ul className="players">
          {order.map((p) => (
            <li key={p.id}>
              <i className={`mark ${p.startRole}`} />
              <span className="who"><b>{p.name}{p.id === game.me && ' (you)'}</b><small>{[game.teams?.[p.team!]?.name, fateOf(p, game)].filter(Boolean).join(', ')}</small></span>
              <span className="far">{metres(p.distance)}</span>
            </li>
          ))}
        </ul>
      </section>
      <p className="aside" role="status">{sure ? 'Remove this game for good? You cannot get it back.' : 'Kept only on this phone, with your route and nobody else\'s.'}</p>
      <div className="menu-tools record-end">
        {sure && <button type="button" className="button" onClick={() => setSure(false)}>Keep it</button>}
        <button type="button" className={`button ${sure ? 'danger' : ''}`} onClick={() => (sure ? onForget() : setSure(true))}>
          {sure ? 'Yes, remove it' : 'Remove this game'}
        </button>
      </div>
    </Sheet>
  );
}

/** What happened, one line under the other. With `onPick`, each takes you to that moment. */
export function LogList({ lines, onPick }: { lines: LogLine[]; onPick?: (at: number) => void }) {
  return (
    // As wide as the longest time needs, and no wider.
    <ol className="log" style={{ '--time': lines.at(-1)!.at >= 3600_000 ? '3.9em' : '2.7em' } as React.CSSProperties}>
      {lines.map((l, i) => {
        const inside = <>
          <time>{clock(l.at)}</time>
          <i className={l.side ? `mark ${l.side}` : 'dot'} />
          {l.big ? <b>{l.text}</b> : <span>{l.text}</span>}
        </>;
        return <li key={i}>{onPick ? <button type="button" onClick={() => onPick(l.at)}>{inside}</button> : inside}</li>;
      })}
    </ol>
  );
}

const [WIDE, HIGH, EDGE] = [320, 200, 14];

/** The zone and the way this phone went, drawn as on an orienteering map: a triangle at the start, two rings at the finish. */
function Way({ zone, route }: { zone: Zone; route: PastGame['route'] }) {
  const { outline, off, way, ends } = useMemo(() => {
    const mid = zoneCenter(zone);
    const points = route.map(([lat, lng]) => ({ lat, lng }));
    const ring = zone.type === 'polygon' ? zone.points.map((p) => toXY(p, mid))
      : Array.from({ length: 72 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 36) * zone.radius, y: Math.sin((i * Math.PI) / 36) * zone.radius }));
    const all = [...ring, ...points.map((p) => toXY(p, mid))];
    const [xs, ys] = [all.map((p) => p.x), all.map((p) => p.y)];
    const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const scale = Math.min((WIDE - EDGE * 2) / (right - left), (HIGH - EDGE * 2) / (high - low));
    const put = ({ x, y }: { x: number; y: number }) => [WIDE / 2 + (x - (left + right) / 2) * scale, HIGH / 2 - (y - (low + high) / 2) * scale];
    const line = (list: number[][]) => list.map((p) => p.map((n) => n.toFixed(1)).join(',')).join(' ');
    const drawn = points.map((p: LatLng) => put(toXY(p, mid)));
    return {
      outline: line(ring.map(put)),
      off: (zone.off ?? []).map((area) => line(area.map((p) => put(toXY(p, mid))))),
      way: line(drawn),
      ends: drawn.length > 1 ? [drawn[0], drawn.at(-1)!] : null,
    };
  }, [zone, route]);
  return (
    <svg className="past-way" viewBox={`0 0 ${WIDE} ${HIGH}`} role="img" aria-label={ends ? 'The zone, and your route through it' : 'The zone'}>
      <polygon className="ring" points={outline} />
      {off.map((points, i) => <polygon key={i} className="off" points={points} />)}
      <polyline className="way" points={way} />
      {ends && <>
        <path className="end" d={`M${ends[0][0]} ${ends[0][1] - 7}l6.5 11.2h-13z`} />
        <circle className="end" cx={ends[1][0]} cy={ends[1][1]} r="6.5" /><circle className="end" cx={ends[1][0]} cy={ends[1][1]} r="3.2" />
      </>}
    </svg>
  );
}
