import { useMemo, useRef } from 'react';
import { type LatLng, bearing, distance } from '../../shared/geo';
import type { Replay } from '../../shared/protocol';
import { wayWords } from '../callouts';
import { type Me, useMe } from '../location';
import type { MapEngine } from '../map/engine';
import { metres } from '../ui/format';
import { Icon } from '../ui/icons';
import { type Stage, stageAt, startOf } from '../wayback';
import './wayback.css';

export interface WayBack {
  start: LatLng;
  me: Me;
  far: number;
}

/** The way from here to where the game began, and whether this player has been back there since. */
export function useWayBack(replay: Replay | null, startedAt: number, off: boolean): { way: WayBack | null; back: boolean } {
  const { me } = useMe();
  const start = useMemo(() => (replay && !off ? startOf(replay.tracks, startedAt) : null), [replay, startedAt, off]);
  const far = start && me ? distance(me, start) : null;
  const stage = useRef<Stage>('new');
  stage.current = stageAt(stage.current, far);
  return {
    way: start && me && far !== null && stage.current === 'going' ? { start, me, far } : null,
    back: stage.current === 'back',
  };
}

/** Under the result. Tapping it puts the way on the map instead of the replay. */
export function WayBackLine({ way, on, map, onClick }: { way: WayBack; on: boolean; map: MapEngine; onClick: () => void }) {
  const to = bearing(way.me, way.start);
  return (
    <button type="button" className="line way-back" aria-pressed={on} onClick={onClick}
      aria-label={`Back to the start, ${metres(way.far)}, ${wayWords(to, null)}`}>
      <i className="line-mark"><Icon name="start" size={18} /></i>
      <span><b>Back to the start</b></span>
      <em><Icon name="arrow" size={18} turn={to - map.map.getBearing()} /> {metres(way.far)}</em>
    </button>
  );
}
