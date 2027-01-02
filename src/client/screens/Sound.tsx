import { useEffect, useRef } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { useBackground } from '../background';
import { useMe } from '../location';
import { canTurnUp, heard, hush, playWithout, turnUp, useHush, useTried } from '../sound';
import { toast } from '../ui/kit';

/**
 * Asks people to turn their sound on while there is still time. Location and background use go first: one question at a
 * time. With `wrong` it is only there when something is, and without it only when nobody knows yet.
 */
export function SoundCard({ state: { game }, wrong = false }: { state: StateMsg; wrong?: boolean }) {
  const { indoors } = game.settings;
  const why = useHush(game.code);
  const [tried, tryIt] = useTried();
  const { gps } = useMe();
  const background = useBackground();
  // A few minutes against bots are no reason to test the speaker.
  if (!why || wrong === (why === 'unsure') || (game.practice ? why === 'unsure' : !indoors && (gps !== 'ok' || background.ask))) return null;
  const down = why === 'down';
  const fix = () => void turnUp().catch(() => toast('Your phone did not allow that. Use the buttons on its side.', 'warn'));
  return (
    <div className={`location-card ${wrong ? '' : 'quiet'}`}>
      <b role="status">{why === 'off' ? 'Your sound is off' : down ? 'Your phone is turned down' : tried ? 'Did you hear that?' : 'Turn your sound on'}</b>
      <p>
        {tried && why === 'unsure' ? 'If not, turn the volume up and switch silent mode off. Then play it again.'
          : down && !canTurnUp ? `Press the volume button until this goes away, or ${indoors ? 'nobody can hear your phone squeak' : 'you will miss the pings, the alarm and your friends'}.`
          : indoors ? 'While you hide, your phone squeaks now and then, and that is how you are found. It has to be loud.'
          : 'The pings, the alarm and your friends’ voices all come out loud.'}
      </p>
      <div className="two">
        {why !== 'unsure' ? (down && !canTurnUp ? null : <button type="button" className="button primary" onClick={fix}>{down ? 'Turn it up' : 'Turn it on'}</button>)
          : tried ? <button type="button" className="button primary" onClick={heard}>I heard it</button>
          : <button type="button" className="button primary" onClick={tryIt}>Play a sound</button>}
        {why === 'unsure' && tried ? <button type="button" className="button" onClick={tryIt}>Play it again</button>
          : <button type="button" className="button" onClick={() => playWithout(game.code)}>Not now</button>}
      </div>
    </div>
  );
}

/** For whoever came in after the lobby, or turned it down since. Once, because hiding quietly can be the whole idea. */
export function useSoundWarning({ game, you }: StateMsg) {
  const why = useHush(game.code);
  const told = useRef(false);
  const on = (game.phase === 'hiding' || game.phase === 'active') && you.role !== 'out';
  useEffect(() => {
    if (!on || told.current || !why || why === 'unsure') return;
    told.current = true;
    toast(hush() === 'off' ? 'Your sound is off. You can turn it on in the menu.' : 'Your phone is turned down. You will not hear the pings.', 'warn');
  }, [on, why]);
}
