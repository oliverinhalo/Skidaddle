import { useEffect, useState } from 'react';
import type { Zone } from '../../shared/zone';
import type { MapEngine } from '../map/engine';
import { askedFor, saveMap } from '../map/kept';
import { Icon } from '../ui/icons';
import { toast } from '../ui/kit';

/** Offered for a zone too large for the whole map of it to have been on the screen, up close. Smaller ones are kept anyway. */
export function SaveMap({ map, zone, alone = false }: { map: MapEngine; zone: Zone; alone?: boolean }) {
  const key = JSON.stringify(zone);
  const [now, setNow] = useState<'nothing' | 'offer' | 'saving'>('nothing');
  useEffect(() => setNow(!globalThis.caches || askedFor(zone) || map.showsAll(zone) ? 'nothing' : 'offer'), [map, key]);
  if (now === 'nothing') return null;
  const button = (
    <button type="button" className="zone-card" disabled={now === 'saving'} onClick={() => {
      setNow('saving');
      saveMap(zone).then(() => {
        toast('Map saved. It works without signal now.');
        setNow('nothing');
      }, () => {
        toast('The map could not be saved. Try again with a better signal.', 'warn');
        setNow('offer');
      });
    }}>
      <Icon name="save" />
      <span>
        <b>{now === 'saving' ? 'Saving the map' : 'Save the map'}</b>
        <small>For places with no signal</small>
      </span>
    </button>
  );
  return alone ? <section className="zone-cards">{button}</section> : button;
}
