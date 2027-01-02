import { useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { useBackground } from '../background';
import { locator, useMe } from '../location';
import { isIOS } from '../platform';
import { Icon } from '../ui/icons';
import { toast } from '../ui/kit';
import { allowPlace, allowWitness, useWitness } from '../witness';

/** Lets the phone settle catches over Bluetooth, for people in the app. Nobody has to, and it goes away once it works. */
export function WitnessLine({ state }: { state: StateMsg }) {
  const phone = useWitness();
  const { gps } = useMe();
  const background = useBackground();
  const [asking, setAsking] = useState(false);
  // One thing at a time: without their location they cannot play at all.
  const { indoors } = state.game.settings;
  if (!phone || (!phone.sends && !phone.listens) || state.game.practice || (!indoors && (background.ask || gps !== 'ok'))) return null;
  if (phone.allowed === 'yes' && phone.on) {
    // Only Android wants that, and outdoors it has it anyway.
    return indoors && !phone.listens ? (
      <button type="button" className="zone-card witness-line" disabled={asking} onClick={() => {
        setAsking(true);
        void allowPlace().then((ok) => ok || toast('Allow location for the app, and turn it on in your phone settings.', 'warn')).finally(() => setAsking(false));
      }}>
        <Icon name="phone" />
        <span><b>Allow location for hot and cold</b><small>Android only lets an app hear other phones with that. Where you are is not sent to anyone</small></span>
        <Icon name="chevron" turn={-90} />
      </button>
    ) : null;
  }

  if (phone.allowed === 'yes') {
    return (
      <div className="zone-card witness-line">
        <Icon name="phone" />
        <span>
          <b>Bluetooth is off</b>
          <small>{indoors ? 'Turn it on, and your phone can tell when somebody is near' : 'Turn it on, and your phone can tell who was really next to you'}</small>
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
        <b>{refused ? 'Bluetooth is not allowed' : indoors ? 'Play hot and cold' : 'Let phones settle catches'}</b>
        <small>
          {!refused ? indoors ? 'Your phone feels over Bluetooth how near the others are. Only during a game.' : 'When someone is caught, your phone checks over Bluetooth who is really next to you. Only during a game.'
            : `Tap to open the settings and allow ${isIOS ? 'Bluetooth' : 'nearby devices'}, so your phone can ${indoors ? 'feel who is near' : 'settle catches'}`}
        </small>
      </span>
      <Icon name="chevron" turn={-90} />
    </button>
  );
}
