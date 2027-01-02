import { useState } from 'react';
import { type StateMsg, isReferee } from '../../shared/protocol';
import { sideName } from '../indoors';
import { net } from '../net';
import { IconButton } from '../ui/kit';

/** Whoever comes back on another phone gets their place again, once the host says that it is them. One at a time. */
export function Returned({ state: { you, players } }: { state: StateMsg }) {
  const one = you.alike?.[0];
  const [now, was] = [one?.id, one?.was].map((id) => players.find((p) => p.id === id));
  if (!now || !was) return null;
  const say = (yes: boolean) => net.send({ t: 'same', id: now.id, yes });
  return (
    <div className="asks returned-line" role="group" aria-label={`Is ${now.name} the same person as ${was.name}?`}>
      <p>{now.id === you.id ? <>Are you <b>{was.name}</b>, on another phone?</> : <>Is <b>{now.name}</b> really <b>{was.name}</b>, on another phone?</>}</p>
      <button type="button" className="button" onClick={() => say(false)}>No</button>
      <button type="button" className="button yes" onClick={() => say(true)}>Yes</button>
    </div>
  );
}

/** The host gives whoever came after the start a side, without leaving the map. One at a time. */
export function Latecomer({ state: { game, you, players } }: { state: StateMsg }) {
  const [watching, setWatching] = useState<string[]>([]);
  const late = you.host && !game.practice && players.find((p) =>
    p.startRole === 'out' && p.role === 'out' && p.online && p.id !== you.id && !isReferee(p, game.phase) && !watching.includes(p.id));
  // First whether they are new at all.
  if (!late || you.alike?.length) return null;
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
