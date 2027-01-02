import { type PublicPlayer, type StateMsg, isReferee } from '../../shared/protocol';
import { act } from '../signal';
import { Sheet } from '../ui/kit';

/** Who could be the host instead. During a game nobody who came late and has no side: a host can see who is where. */
export const heirs = ({ game, you, players }: StateMsg): PublicPlayer[] => players.filter((p) =>
  !p.bot && p.online && p.id !== you.id && (game.phase === 'lobby' || p.role !== 'out' || p.startRole !== 'out' || isReferee(p, game.phase)));

/** For the host: somebody else looks after the game from here on. */
export function PickHost({ state, onClose }: { state: StateMsg; onClose: () => void }) {
  return (
    <Sheet title="Who takes over?" onClose={onClose}>
      <p className="aside">They get the rules, the start and the end of the game. You still play.</p>
      {heirs(state).map((p) => (
        <button key={p.id} type="button" className="menu-row" onClick={() => { act({ t: 'host', id: p.id }); onClose(); }}>{p.name}</button>
      ))}
    </Sheet>
  );
}
