import { useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { useBackground } from '../background';
import { locator, useMe } from '../location';
import { isIOS } from '../platform';
import { Icon } from '../ui/icons';
import { toast } from '../ui/kit';
import { allowWitness, useWitness } from '../witness';
import './witness.css';

/** Lets the phone settle catches over Bluetooth, for people in the app. Nobody has to, and it goes away once it works. */
export function WitnessLine({ state }: { state: StateMsg }) {
  const phone = useWitness();
  const { gps } = useMe();
  const background = useBackground();
  const [asking, setAsking] = useState(false);
  // One thing at a time: without their location they cannot play at all.
  if (background.ask || !phone || (!phone.sends && !phone.listens) || state.game.practice || gps !== 'ok') return null;
  if (phone.allowed === 'yes' && phone.on) return null;

  if (phone.allowed === 'yes') {
    return (
      <div className="zone-card witness-line">
        <Icon name="phone" />
        <span>
          <b>Bluetooth is off</b>
          <small>Turn it on, and your phone can tell who was really next to you</small>
        </span>
      </div>
    );
  }
  const refused = phone.allowed === 'no';
  return (
    <button type="button" className="zone-card witness-line" disabled={asking} onClick={() => {
      if (refused) return locator.openSettings();
      setAsking(true);
      allowWitness()
        .catch(() => toast('Your phone could not turn that on. The game works without it.', 'warn'))
        .finally(() => setAsking(false));
    }}>
      <Icon name="phone" />
      <span>
        <b>{refused ? 'Bluetooth is not allowed' : 'Let phones settle catches'}</b>
        <small>
          {!refused ? 'When someone is caught, your phone checks over Bluetooth who is really next to you. Only during a game.'
            : `Tap to open the settings and allow ${isIOS ? 'Bluetooth' : 'nearby devices'}, so your phone can settle catches`}
        </small>
      </span>
      <Icon name="chevron" turn={-90} />
    </button>
  );
}
