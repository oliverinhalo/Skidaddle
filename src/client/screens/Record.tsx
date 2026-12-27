import { useState } from 'react';
import { type PastGame, forgetGame, forgetGames, pastCount, pastGames } from '../history';
import { clearTally, inFull, inShort, readTally } from '../record';
import { Icon } from '../ui/icons';
import { Sheet, toast } from '../ui/kit';
import { PastList, PastSheet, Rivals } from './PastGames';
import './record.css';

/** Enough to see at a glance. The rest waits behind a button. */
const FIRST = 5;

/** One quiet line on the first screen, for people who have finished a game. */
export function PastGames() {
  const [tally, setTally] = useState(readTally);
  const [count, setCount] = useState(pastCount);
  /** Read only when somebody looks. */
  const [games, setGames] = useState<PastGame[] | null>(null);
  const [all, setAll] = useState(false);
  const [picked, setPicked] = useState<PastGame | null>(null);
  const [sure, setSure] = useState(false);
  if (!tally.games && !count) return null;
  const close = () => {
    setGames(null);
    setAll(false);
    setSure(false);
  };
  const clear = () => {
    clearTally();
    forgetGames();
    close();
    setTally(readTally());
    setCount(0);
    toast('Your past games are cleared');
  };
  const forget = (id: string) => {
    forgetGame(id);
    setPicked(null);
    setCount(pastCount());
    // The totals stay: the game was still played.
    const left = pastGames();
    if (left.length || tally.games) setGames(left);
    else close();
    toast('The game is removed');
  };
  return <>
    <button type="button" className="record-line" onClick={() => setGames(pastGames())}>
      <span><b>Past games</b> <span className="count">{inShort(tally) || count}</span></span>
      <Icon name="chevron" size={20} turn={-90} />
    </button>
    {picked ? <PastSheet game={picked} onClose={() => setPicked(null)} onForget={() => forget(picked.id)} /> : games && (
      <Sheet title="Past games" onClose={close}>
        {tally.games > 0 && <dl className="record">
          {inFull(tally).map(([what, much]) => <div key={what}><dt>{what}</dt><dd>{much}</dd></div>)}
        </dl>}
        {games.length > 0 && <PastList games={all ? games : games.slice(0, FIRST)} onPick={setPicked} />}
        {!all && games.length > FIRST && <button type="button" className="button past-more" onClick={() => setAll(true)}>Show all {games.length}</button>}
        <Rivals games={games} />
        <p className="aside" role="status">{sure ? 'Clear every game and your totals for good? You cannot get them back.' : 'Kept only on this phone.'}</p>
        <div className="menu-tools record-end">
          {sure && <button type="button" className="button" onClick={() => setSure(false)}>Keep them</button>}
          <button type="button" className={`button ${sure ? 'danger' : ''}`} onClick={() => (sure ? clear() : setSure(true))}>
            {sure ? 'Yes, clear them' : 'Clear past games'}
          </button>
        </div>
      </Sheet>
    )}
  </>;
}
