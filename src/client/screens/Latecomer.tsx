import { useState } from 'react';
import { type StateMsg, isReferee } from '../../shared/protocol';
import { sideName } from '../indoors';
import { net } from '../net';
import { IconButton } from '../ui/kit';

/** The host gives whoever came after the start a side, without leaving the map. One at a time. */
export function Latecomer({ state: { game, you, players } }: { state: StateMsg }) {
  const [watching, setWatching] = useState<string[]>([]);
  const late = you.host && !game.practice && players.find((p) =>
    p.startRole === 'out' && p.role === 'out' && p.online && p.id !== you.id && !isReferee(p, game.phase) && !watching.includes(p.id));
  if (!late) return null;
  const { id, name } = late;
  return (
    <div className="asks latecomer-line" role="group" aria-label={`A side for ${name}`}>
      <p><b>{name}</b> came late</p>
      <button type="button" className="button yes" onClick={() => net.send({ t: 'role', id, role: 'runner' })}>{sideName(game.settings, 'runner')}</button>
      <button type="button" className="button yes" onClick={() => net.send({ t: 'role', id, role: 'hunter' })}>{sideName(game.settings, 'hunter')}</button>
      <IconButton icon="close" label={`Let ${name} watch`} onClick={() => setWatching([...watching, id])} />
    </div>
  );
}
