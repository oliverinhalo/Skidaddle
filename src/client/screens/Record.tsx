import { useState } from 'react';
import { type PastGame, forgetGames, pastCount, pastGames } from '../history';
import { clearTally, inFull, inShort, readTally } from '../record';
import { Icon } from '../ui/icons';
import { Sheet, undoable } from '../ui/kit';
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
  if (!tally.games && !count) return null;
  const close = () => {
    setGames(null);
    setAll(false);
  };
  const clear = () => {
    const undo = [clearTally(), forgetGames()];
    const show = () => {
      setTally(readTally());
      setCount(pastCount());
    };
    close();
    show();
    undoable('Your past games are cleared', () => {
      for (const back of undo) back();
      show();
    });
  };
  const forget = (id: string) => {
    const undo = forgetGames([id]);
    setPicked(null);
    setCount(pastCount());
    // The totals stay: the game was still played.
    const left = pastGames();
    if (left.length || tally.games) setGames(left);
    else close();
    undoable('The game is removed', () => {
      undo();
      setCount(pastCount());
      // Unless they have closed the list by now.
      setGames((open) => open && pastGames());
    });
  };
  return <>
    <button type="button" className="menu-row" onClick={() => setGames(pastGames())}>
      <span><b>Past games</b> <span className="count">{inShort(tally) || count}</span></span>
      <Icon name="chevron" turn={-90} />
    </button>
    {picked ? <PastSheet game={picked} onClose={() => setPicked(null)} onForget={() => forget(picked.id)} /> : games && (
      <Sheet title="Past games" onClose={close}>
        {tally.games > 0 && <dl className="record">
          {inFull(tally).map(([what, much]) => <div key={what}><dt>{what}</dt><dd>{much}</dd></div>)}
        </dl>}
        {games.length > 0 && <PastList games={all ? games : games.slice(0, FIRST)} onPick={setPicked} />}
        {!all && games.length > FIRST && <button type="button" className="button past-more" onClick={() => setAll(true)}>Show all {games.length}</button>}
        <Rivals games={games} />
        <p className="aside">Kept only on this phone.</p>
        <div className="record-end"><button type="button" className="button" onClick={clear}>Clear past games</button></div>
      </Sheet>
    )}
  </>;
}
