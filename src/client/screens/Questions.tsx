import { useMemo } from 'react';
import { type LatLng, bearing, distance } from '../../shared/geo';
import type { PublicPlayer, StateMsg } from '../../shared/protocol';
import { ASKS, ASKS_EACH, type Ask } from '../../shared/questions';
import { nextPingOf } from '../live';
import { useNet } from '../net';
import { questionsLeft, shareOf } from '../questions';
import { act } from '../signal';
import { clock, metres } from '../ui/format';
import { Icon } from '../ui/icons';
import { NO_PING } from './Compass';
import './questions.css';

const SHORT: Record<Ask, (near: number) => string> = {
  near: (near) => `Within ${metres(near)}`, north: () => 'North or south', east: () => 'East or west', middle: () => 'Nearer the middle',
};
const LONG: Record<Ask, (near: number) => string> = {
  near: (near) => `Were they within ${metres(near)} of here?`,
  north: () => 'Were they north or south of here?',
  east: () => 'Were they east or west of here?',
  middle: () => 'Were they nearer the middle of the zone than you are now?',
};

/** For a hunter who sees nothing of a ping: what to ask about it, and what is known so far. */
export function QuestionPanel({ state, me, now, up, seen, only, onOnly, onPick }: {
  state: StateMsg; me: LatLng | null; now: number; up: number;
  /** Whoever is outside the zone, and so on the map after all. */
  seen: { p: PublicPlayer; at: LatLng; live: boolean }[];
  /** The one runner the map is about, if not all of them. */
  only: string | null; onOnly: (id: string | null) => void; onPick: (at: LatLng) => void;
}) {
  const { game: { asking, live }, you, players } = state;
  const { unsent } = useNet();
  const runners = players.filter((p) => p.role === 'runner' && !seen.some((t) => t.p.id === p.id));
  const key = JSON.stringify([asking?.clues, runners.map((p) => p.id)]);
  const known = useMemo(
    () => runners.map((p) => ({ p, share: asking && live ? shareOf(live, asking, p.id) : null })).sort((a, b) => (a.share ?? 101) - (b.share ?? 101)),
    [key],
  );
  const mine = asking?.clues.filter((c) => c.by === you.id) ?? [];
  const any = !!asking?.clues.length;
  return (
    <>
      {asking ? <p className="caption asked"><span>Last ping, {clock(now - asking.at)} ago</span><span>{questionsLeft(asking)}</span></p>
        : !seen.length && <p className="empty"><b>Nothing to ask about yet.</b> {nextPingOf(state.game) ? `You can ask ${ASKS_EACH} questions after the first ping. Head for the middle.` : NO_PING}</p>}
      {(any || seen.length > 0) && (
        <ul className="targets">
          {seen.map(({ p, at }) => (
            <li key={p.id}>
              <button type="button" className="exposed" onClick={() => onPick(at)}>
                <b>{p.name}</b>
                <span>{me && <Icon name="arrow" size={18} turn={bearing(me, at) - up} />}{me ? metres(distance(me, at)) : 'On map'}</span>
                <small>Live now</small>
              </button>
            </li>
          ))}
          {any && known.map(({ p, share }) => (
            <li key={p.id}>
              <button type="button" aria-pressed={only === p.id} disabled={share === null} onClick={() => onOnly(only === p.id ? null : p.id)}>
                <b>{p.name}</b>
                <span>{share === null ? '?' : `${share}%`}</span>
                <small>{share === null ? 'No answer' : 'of the zone'}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
      {asking && asking.left > 0 && (
        <div className="ask-ways" role="group" aria-label="Ask about the last ping">
          {ASKS.map((ask) => {
            const waits = unsent.some(({ m }) => m.t === 'question' && m.ask === ask);
            return (
              <button key={ask} type="button" aria-label={LONG[ask](asking.near)} disabled={waits || mine.some((c) => c.ask === ask)} onClick={() => act({ t: 'question', ask })}>
                <Icon name={ask} size={20} /><span>{waits ? 'Waiting' : SHORT[ask](asking.near)}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
