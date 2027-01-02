import { useEffect, useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { awaited, refreshAccount, useAccount } from '../account';
import { net } from '../net';
import { toast } from '../ui/kit';
import { AccountSheet } from './Account';

/** A guest whose round can still go in an account. */
export const mayKeep = ({ game, you, players }: StateMsg) => {
  const me = players.find((p) => p.id === you.id);
  return game.phase === 'ended' && !game.practice && !you.saved && me?.startRole !== 'out' && me?.archiveConsent !== false;
};

/** Not part of the results, because the host may play again while somebody is still typing in their email. */
export function useKeepGame(state: StateMsg) {
  const { phase } = state.game;
  const { account } = useAccount();
  // While somebody read the email with the code, their phone may have thrown the page away.
  const [open, setOpen] = useState(() => mayKeep(state) && !account && !!awaited()?.open);
  const between = phase === 'ended' || phase === 'lobby';
  useEffect(() => {
    if (!between) setOpen(false);
  }, [between]);
  const done = () => {
    setOpen(false);
    net.tellAccount();
  };
  return {
    /** Somebody who signed in on this phone after they joined only has to say so, unless they are signed out by now. */
    keep: async () => {
      if (!account) return setOpen(true);
      try {
        if (await refreshAccount(true)) done();
        else setOpen(true);
      } catch {
        toast('No signal. Try again in a moment.', 'warn');
      }
    },
    sheet: open && between && <AccountSheet keeping onClose={() => setOpen(false)} onReady={done} />,
  };
}

/** Says that the game is saved, or offers to. */
export function KeepLine({ state, onKeep }: { state: StateMsg; onKeep: () => void }) {
  const { indoors } = state.game.settings;
  if (state.you.saved) return <p className="aside keep-line">Saved in your account{indoors ? '' : ', with the replay'}.</p>;
  return mayKeep(state) && (
    <div className="row keep-line">
      <span className="row-label">Keep this game<small>{indoors ? 'A free account saves every game you play' : 'With a free account you can watch the replay again'}</small></span>
      <button type="button" className="button" onClick={onKeep}>Save it</button>
    </div>
  );
}

/** What becomes of where everyone was. */
export function whatStays({ game: { savedBy }, you }: StateMsg): string {
  const others = savedBy - (you.saved ? 1 : 0);
  const people = `${others} ${you.saved ? 'other ' : ''}player${others === 1 ? '' : 's'}`;
  const who = !you.saved ? people : others ? `you and ${people}` : 'you';
  return savedBy ? `The replay is saved for ${who}, without the routes of anyone who opted out. Everything else is deleted within 6 hours.`
    : 'Everyone’s locations are deleted within 6 hours.';
}
