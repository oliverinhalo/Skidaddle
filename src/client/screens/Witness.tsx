import { useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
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
  const [asking, setAsking] = useState(false);
  // One thing at a time: without their location they cannot play at all.
  if (!phone || (!phone.sends && !phone.listens) || state.game.practice || gps !== 'ok') return null;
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
          {!refused ? 'Your phone checks who is really next to you when someone is caught. It uses Bluetooth, and only during the game.'
            : `Tap to open the settings and allow ${isIOS ? 'Bluetooth' : 'nearby devices'}, so your phone can settle catches`}
        </small>
      </span>
      <Icon name="chevron" turn={-90} />
    </button>
  );
}
