import { useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { SITE_NAME } from '../../shared/vars';
import { allowBackground, notNow, useBackground } from '../background';
import { useMe } from '../location';
import { Icon } from '../ui/icons';
import { toast } from '../ui/kit';

const failed = () => toast(`Your phone could not open that. Look for ${SITE_NAME} in its battery settings.`, 'warn');

/** Asks to keep the game going in a pocket, once their location is on. Takes the place of the card that asked for that. */
export function BackgroundCard({ state }: { state: StateMsg }) {
  const { use, ask } = useBackground();
  const { gps } = useMe();
  const [asking, setAsking] = useState(false);
  if (!use || !ask || state.game.practice || gps !== 'ok') return null;
  return (
    <div className="location-card">
      <b>{use.restricted ? 'Background use is turned off' : 'Keep playing with the screen off'}</b>
      <p>
        {use.restricted ? 'Your phone stops the game as soon as you put it away. Open the settings, tap Battery, and allow background use.'
          : 'To save battery, Android may stop the game while your phone is in your pocket. Allow background use, and it goes on.'}
      </p>
      <div className="two">
        <button type="button" className="button primary" disabled={asking} onClick={() => {
          setAsking(true);
          allowBackground().catch(failed).finally(() => setAsking(false));
        }}>{use.restricted ? 'Open settings' : 'Allow'}</button>
        <button type="button" className="button" onClick={notNow}>Not now</button>
      </div>
    </div>
  );
}

/** For those who said no and think again. */
export function BackgroundLine({ state }: { state: StateMsg }) {
  const { use, ask } = useBackground();
  if (!use || (use.allowed && !use.restricted) || state.game.practice) return null;
  if (ask && state.game.phase === 'lobby') return null;
  return (
    <button type="button" className="setting-line" onClick={() => void allowBackground().catch(failed)}>
      <span>Background use <span className="count">{use.restricted ? 'Off' : 'Limited'}</span></span> <Icon name="chevron" turn={-90} />
    </button>
  );
}
