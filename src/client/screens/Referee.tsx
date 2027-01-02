import { type LatLng, bearing, distance } from '../../shared/geo';
import { type StateMsg, isReferee } from '../../shared/protocol';
import { listed } from '../listed';
import { net } from '../net';
import { watchOver } from '../referee';
import { metres } from '../ui/format';
import { Icon } from '../ui/icons';
import { Sheet, Toggle } from '../ui/kit';
import { TalkKey } from './Talk';

/** Everyone may know that somebody sees where they are, or did. */
export function refereeLine({ game, you, players }: StateMsg, over = false): string | null {
  const names = players.filter((p) => isReferee(p, game.phase)).map((p) => (p.id === you.id ? 'You' : p.name));
  if (!names.length) return null;
  const one = names.length === 1;
  const them = one && names[0] !== 'You';
  const what = `the referee${one ? '' : 's'}`;
  if (over) return `${listed(names)} ${them ? 'was' : 'were'} ${what}.`;
  return `${listed(names)} ${them ? 'is' : 'are'} ${what} and ${them ? 'does' : 'do'} not play. A referee sees ${game.settings.indoors ? 'who is on which side, and can stop the game' : 'where everyone is'}.`;
}

/** For the host: who looks after the game instead of playing it. */
export function PickReferee({ state, onClose }: { state: StateMsg; onClose: () => void }) {
  const { game, you, players } = state;
  return (
    <Sheet title="Who is the referee?" onClose={onClose}>
      <p className="aside">For a teacher, a leader or anyone who does not want to run. A referee sees {game.settings.indoors ? 'who is on which side' : 'everyone live'}, talks to everyone, can pause the game and decides if a catch is in doubt.</p>
      <div className="rows">
        {players.map((p) => <Toggle key={p.id} label={`${p.name}${p.id === you.id ? ' (you)' : ''}`} value={p.pin === 'referee'}
          onChange={(on) => net.send({ t: 'pin', id: p.id, pin: on ? 'referee' : 'auto' })} />)}
      </div>
      <button type="button" className="slab go" onClick={onClose}>Done</button>
    </Sheet>
  );
}

/** Under the map: everyone, whoever may need somebody first, and what a referee can do. */
export function RefereePanel({ state, me, now, bearingOf, onPick }: {
  state: StateMsg; me: LatLng | null; now: number; bearingOf: number; onPick: (at: LatLng) => void;
}) {
  const { game } = state;
  return (
    <>
      <ul className="targets" aria-label="Everyone who plays">
        {watchOver(state, net.live, now).map(({ p, at, trouble }) => (
          <li key={p.id}>
            <button type="button" className={trouble ? 'exposed' : ''} disabled={!at} onClick={() => at && onPick(at)}>
              <b><i className={`mark ${p.role === 'hunter' ? 'hunter' : 'runner'}`} /> {p.name}</b>
              {me && at && <span><Icon name="arrow" size={18} turn={bearing(me, at) - bearingOf} />{metres(distance(me, at))}</span>}
              <small>{trouble ?? (!at ? 'Not on the map yet' : p.waiting ? 'Caught' : p.id === game.vip ? 'VIP' : p.role === 'hunter' ? (p.catches ? `${p.catches} caught` : 'Hunter') : 'Runner')}</small>
            </button>
          </li>
        ))}
      </ul>
      <div className="actions">
        <TalkKey state={state} small />
        <button type="button" className="button primary" onClick={() => net.send({ t: 'pause' })}><Icon name="pause" /> Pause the game</button>
      </div>
    </>
  );
}
