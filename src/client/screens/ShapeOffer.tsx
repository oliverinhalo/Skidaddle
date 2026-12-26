import { useEffect, useRef, useState } from 'react';
import type { LatLng } from '../../shared/geo';
import { OFF_LIMITS } from '../../shared/zone';
import type { MapEngine } from '../map/engine';
import { OFF_LIMITS_HERE, PLACES, type Tapped, onceSettled, tapped } from '../map/tapped';
import { Icon } from '../ui/icons';
import { toast } from '../ui/kit';

/** Few enough to drag about with a finger, and enough for the odd shapes that parks have. */
const CORNERS = 16;

/**
 * The park, wood or beach at a point, once the map there has been loaded. Or, for marking what is off limits in a zone,
 * the pond or building there, and as much of it as is near the zone.
 */
export function useTapped(map: MapEngine, at: LatLng | null, fits: (points: LatLng[]) => boolean, zone?: LatLng[]): [Tapped | null, (done: (points: LatLng[]) => void) => void] {
  const [found, setFound] = useState<Tapped | null>(null);
  const [busy, setBusy] = useState(false);
  const stop = useRef(() => {});
  const look = (p: LatLng) =>
    zone ? tapped(map.map, p, OFF_LIMITS_HERE, OFF_LIMITS.maxPoints, fits, { smallest: true, around: zone }) : tapped(map.map, p, PLACES, CORNERS, fits);
  useEffect(() => {
    setFound(null);
    setBusy(false);
    if (!at) return;
    // Not for every step of a finger dragging it.
    const timer = setTimeout(() => (stop.current = onceSettled(map.map, () => setFound(look(at)))), 200);
    return () => {
      clearTimeout(timer);
      stop.current();
    };
  }, [map, at?.lat, at?.lng, !zone]);

  const take = (done: (points: LatLng[]) => void, now = found, tries = 3) => {
    if (!now || !at) return;
    if (now.points.length) {
      setBusy(false);
      return done(now.points);
    }
    if (!tries) {
      setBusy(false);
      setFound(null);
      return toast(`That ${now.name} is too big. Tap out a part of it.`, 'warn');
    }
    // Part of it is off the screen, so look from further up.
    setBusy(true);
    map.map.easeTo({ center: [at.lng, at.lat], zoom: map.map.getZoom() - 1, duration: 350 });
    stop.current = onceSettled(map.map, () => take(done, look(at) ?? { ...now, points: [] }, tries - 1));
  };
  return [busy ? null : found, (done) => take(done)];
}

export function ShapeOffer({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button type="button" className="shape-offer" onClick={onClick}>
      <Icon name="shape" size={20} /> Use this {name}’s shape
    </button>
  );
}
