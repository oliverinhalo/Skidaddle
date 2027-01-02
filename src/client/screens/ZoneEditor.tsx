import { type FormEvent, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LatLng } from '../../shared/geo';
import type { Place } from '../../shared/protocol';
import { OFF_LIMITS, type Zone, ZONE_LIMITS, baseRing, checkZone, insideBase, lastCircle, overlaps, zoneCenter } from '../../shared/zone';
import { areasOf, finish, moveCorner, remove, takeShape, tapArea, undo } from '../areas';
import { useBack } from '../back';
import { play } from '../fx';
import { UNDO_KEY, useKey } from '../keys';
import { locator, useMe } from '../location';
import type { MapEngine } from '../map/engine';
import { findPlaces } from '../places';
import { endWords, minutes, onFoot, wide } from '../ui/format';
import { Icon } from '../ui/icons';
import { Fold, IconButton, Key, Segmented, useClearance } from '../ui/kit';
import { type Named, type SavedZone, nameFor, notePlace, savedZones, zoneWidth } from '../zones';
import { ShapeOffer, useTapped } from './ShapeOffer';
import { YourZones } from './YourZones';

const MIN = Math.log(ZONE_LIMITS.minRadius);
const MAX = Math.log(5000);

/** A circle in the same place and of the same size. */
const roundOff = (z: Zone) => (z.type === 'circle' ? { center: z.center, radius: z.radius } : { center: zoneCenter(z), radius: zoneWidth(z) / 2 });

/** Tap to place a circle, or tap out the corners of any shape, then of any part of it that is off limits, and then where it ends. */
export function ZoneEditor({ map, zone, near, finalPct, wander, onSave, onCancel }: {
  map: MapEngine; zone: Zone | null; near: LatLng | null; finalPct: number | null; wander: boolean; onSave: (z: Zone) => void; onCancel: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useBack(onCancel);
  const { me, gps } = useMe();
  const [mode, setMode] = useState<Zone['type']>(zone?.type ?? 'circle');
  const [circle, setCircle] = useState(() => (zone ? roundOff(zone) : { center: near ?? map.center, radius: 300 }));
  const [points, setPoints] = useState<LatLng[]>(zone?.type === 'polygon' ? zone.points : []);
  const [areas, setAreas] = useState(() => areasOf(zone?.off));
  const [end, setEnd] = useState<LatLng | null>(zone?.end ?? null);
  const [part, setPart] = useState<'off' | 'end' | null>(null);
  const marking = part === 'off';
  const ending = part === 'end';
  const show = (tab: Zone['type'] | 'off' | 'end') => {
    setAreas(finish);
    setPart(tab === 'off' || tab === 'end' ? tab : null);
    if (tab !== 'off' && tab !== 'end') setMode(tab);
  };
  useBack(() => show(mode), part !== null);
  // What the place is called, for when this zone is offered again.
  const [place, setPlace] = useState<Named | null>(() => zone && nameFor(zone));

  const drawn = mode === 'circle' || points.length >= 3;
  const base: Zone = mode === 'circle' ? { type: 'circle', ...circle } : { type: 'polygon', points };
  const draft: Zone = { ...base, off: areas.list };
  // Areas that the zone has been moved away from do no harm, and count again if it comes back.
  const area = areas.active === null ? null : areas.list[areas.active];
  const begun = !!area && area.length < 3;
  const inside = drawn ? areas.list.filter((a) => a.length > 2 && (a === area || overlaps(base, a))) : [];
  // The same goes for where it ends.
  const chosen = drawn && end && insideBase(base, end) ? end : undefined;
  const checked = checkZone({ ...base, off: inside, end: chosen });
  const problem = typeof checked === 'string' ? checked : null;
  const last = typeof checked !== 'string' && finalPct ? lastCircle(checked, finalPct) : null;
  /** As near to there as the last circle can go, which is where it is shown. */
  const endAt = (p: LatLng) => typeof checked !== 'string' && finalPct && setEnd(lastCircle({ ...checked, end: p }, finalPct).c);

  // Before the first fit, so it has something to fit to.
  useLayoutEffect(() => {
    if (drawn) map.setZone(draft);
  }, []);
  useClearance(map, panel, 66, () => map.fitZone());
  // The button that opened this has gone, so the keyboard and screen reader start again at the top.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    map.setZone(drawn ? draft : null);
    map.setGhost(last, last ? endWords(checked as Zone, last) : '');
    if (ending) {
      map.setCorners(last ? [last.c] : [], (_, p) => endAt(p), 'end');
    } else if (marking) {
      map.setCorners(area ?? [], (i, p) => setAreas((all) => moveCorner(all, i, p)), 'area');
    } else if (mode === 'circle') {
      map.setCorners([circle.center], (_, center) => setCircle((c) => ({ ...c, center })), 'centre');
    } else {
      map.setCorners(points, (i, p) => setPoints((all) => all.map((q, j) => (j === i ? p : q))));
    }
  }, [map, mode, circle, points, areas, end, part, finalPct]);

  useEffect(() => {
    map.onTap = (p) => {
      play('tap');
      if (ending) endAt(p);
      else if (marking) drawn && setAreas((all) => tapArea(all, p));
      else if (mode === 'circle') setCircle((c) => ({ ...c, center: p }));
      else setPoints((all) => (all.length < ZONE_LIMITS.maxPoints ? [...all, p] : all));
    };
    return () => {
      map.onTap = null;
    };
  }, [map, mode, part, drawn, ending && checked]);

  // Jump to the player once, if they ask for it before the GPS has settled.
  const [seeking, setSeeking] = useState(false);
  useEffect(() => {
    if (!seeking || !me) return;
    setSeeking(false);
    if (mode === 'circle' && !part) setCircle((c) => ({ ...c, center: me }));
    map.goTo(me, 15.5);
  }, [seeking, me]);

  // Only until there is a shape, which it would replace.
  const spot = ending ? null : marking ? (begun ? area.at(-1)! : null) : mode === 'circle' ? circle.center : points.length < 3 ? points.at(-1) ?? null : null;
  const [offer, take] = useTapped(map, spot, (shape) => typeof checkZone(marking ? { ...base, off: [...inside.filter((a) => a !== area), shape] } : { type: 'polygon', points: shape }) !== 'string',
    marking && drawn ? baseRing(base) : undefined);

  const size = drawn ? zoneWidth(base) : 0;
  const walk = `${minutes(onFoot(size))} on foot`;
  const wrong = drawn && !begun ? problem : null;
  const tip = ending
    ? !drawn ? 'Draw the zone first' : chosen ? 'Everyone will see this spot' : 'Drag it, or tap where it should end'
    : !marking
    ? mode === 'circle' ? 'Tap the map to move the circle' : !points.length ? 'Tap a park, or add corners' : points.length < 3 ? 'Tap the map to add corners' : 'Drag corners, or tap to add'
    : !drawn ? 'Draw the zone first'
    : begun ? 'Tap the map to add corners'
    : area ? (area.length < OFF_LIMITS.maxPoints ? 'Drag corners, or tap to add' : 'Drag corners to move them')
    : !areas.list.length ? 'Tap a pond or a building, or add corners'
    : areas.list.length < OFF_LIMITS.most ? 'Tap one to change it, or mark another' : 'Tap one to change it';

  const back = () => (marking ? setAreas(undo) : setPoints(points.slice(0, -1)));
  useKey('z', back, { mod: true, on: marking ? areas.past.length > 0 : !ending && mode === 'polygon' && points.length > 0 });

  return (
    <>
      <h1 className="unseen" ref={title} tabIndex={-1}>Draw the zone</h1>
      <PlaceSearch map={map} title={title} onPick={(p) => {
        // A town is not a zone. Go there, but start from a size people can run around.
        const reach = p.radius && p.radius < 2500 ? p.radius : 0;
        const radius = reach ? Math.max(100, Math.round(reach / 25) * 25) : 300;
        if (part) return map.goTo(p, 16);
        setPlace({ name: p.name, lat: p.lat, lng: p.lng, reach });
        if (mode === 'circle') {
          setCircle({ center: { lat: p.lat, lng: p.lng }, radius });
          map.setZone({ type: 'circle', center: p, radius });
          map.fitZone();
        } else map.goTo(p, 15.5);
      }} onReuse={({ zone: again, name }) => {
        setPlace(name ? { name, ...zoneCenter(again), reach: 0 } : null);
        show(again.type);
        setAreas(areasOf(again.off));
        setEnd(again.end ?? null);
        setCircle(roundOff(again));
        setPoints(again.type === 'polygon' ? again.points : []);
        map.setZone(again);
        map.fitZone();
      }} />
      <div ref={panel} className="panel editor">
        <Segmented label="What to draw" value={part ?? mode} onChange={show}
          options={[{ value: 'circle', label: 'Circle' }, { value: 'polygon', label: 'Shape' }, { value: 'off', label: 'Off limits' }, ...(finalPct ? [{ value: 'end' as const, label: 'End' }] : [])]} />
        <div className="editor-tip">
          {offer ? (
            <ShapeOffer name={offer.name} onClick={() => take((shape) => {
              if (marking) return setAreas((all) => takeShape(all, shape));
              setMode('polygon');
              setPoints(shape);
              map.setZone({ ...draft, type: 'polygon', points: shape });
              map.fitZone();
            })} />
          ) : wrong ? <p className="problem" role="alert">{wrong}</p> : <span>{tip}</span>}
          {ending ? <output>{last && (chosen ? `${wide(last.r * 2)} wide` : wander ? 'A secret' : 'In the middle')}</output>
            : marking ? <output>{begun ? `${area.length} of 3 corners` : wrong ? '' : area ? `${wide(zoneWidth({ type: 'polygon', points: area }))} wide` : drawn && `${areas.list.length} of ${OFF_LIMITS.most}`}</output>
            : mode === 'circle' ? <p className="size" aria-hidden="true">{walk} <b>{wide(size)}</b></p>
            : points.length < 3 ? <output>{points.length} of 3 corners</output>
            : <output className="size">{!wrong && <>{walk} <b>{wide(size)}</b></>}</output>}
        </div>
        {ending ? (
            <div className="shape-tools">
              <button type="button" className="button" disabled={!chosen} onClick={() => setEnd(null)}><Icon name="undo" /> {wander ? 'Keep it a secret' : 'Back to the middle'}</button>
            </div>
          ) : marking ? (
            <div className="shape-tools">
              <button type="button" className="button" disabled={!areas.past.length} onClick={back}><Icon name="undo" /> Undo <Key>{UNDO_KEY}</Key></button>
              {area && <button type="button" className="button" onClick={() => setAreas(remove)}><Icon name="trash" /> Remove</button>}
              {area && !begun && !problem && <button type="button" className="button" onClick={() => setAreas(finish)}><Icon name="check" /> Done</button>}
            </div>
          ) : mode === 'circle' ? (
            <label className="slider">
              <span className="unseen">Size</span>
              <input type="range" min={0} max={1000} aria-valuetext={`${wide(size)} wide, ${walk}`}
                value={Math.round(((Math.log(circle.radius) - MIN) / (MAX - MIN)) * 1000)}
                onChange={(e) => {
                  const r = Math.exp(MIN + (Number(e.target.value) / 1000) * (MAX - MIN));
                  setCircle((c) => ({ ...c, radius: r < 200 ? Math.round(r / 5) * 5 : Math.round(r / 25) * 25 }));
                }}
                onPointerUp={() => map.fitZone()} onKeyUp={() => map.fitZone()} />
            </label>
          ) : (
            <div className="shape-tools">
              <button type="button" className="button" disabled={!points.length} onClick={back}><Icon name="undo" /> Undo <Key>{UNDO_KEY}</Key></button>
              <button type="button" className="button" disabled={!points.length} onClick={() => setPoints([])}><Icon name="trash" /> Clear</button>
            </div>
          )}
        <IconButton icon="target" className="locate float" label="Go to my location" onClick={() => {
            setSeeking(true);
            if (gps !== 'ok') void locator.start();
          }} />
        <div className="editor-actions">
          <button type="button" className="button" onClick={onCancel}>Cancel</button>
          <button type="button" className="button primary" disabled={!!problem || begun} onClick={() => {
            if (typeof checked === 'string') return;
            notePlace(place);
            onSave(checked);
          }}>Use this zone</button>
        </div>
      </div>
    </>
  );
}

function PlaceSearch({ map, title, onPick, onReuse }: {
  map: MapEngine; title: RefObject<HTMLElement | null>; onPick: (p: Place) => void; onReuse: (s: SavedZone) => void;
}) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  const [note, setNote] = useState('');
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  const [zones, setZones] = useState(savedZones);
  const [listed, setListed] = useState(false);
  const [placed, setPlaced] = useState('');
  const toggle = useRef<HTMLButtonElement>(null);
  const again = useRef<HTMLButtonElement>(null);
  // Removing the last one takes the list and its button away, so start again at the top.
  const had = useRef(zones.length);
  useEffect(() => {
    if (had.current && !zones.length) title.current?.focus();
    had.current = zones.length;
  }, [zones]);

  const search = async (e: FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    (document.activeElement as HTMLElement | null)?.blur();
    running.current?.abort();
    const mine = (running.current = new AbortController());
    setFound(null);
    setNote('Searching');
    try {
      const places = await findPlaces(query.trim(), map.center, AbortSignal.any([mine.signal, AbortSignal.timeout(12_000)]));
      setFound(places);
      setNote(places.length ? '' : 'Nothing found. Try a nearby street or town.');
    } catch {
      if (!mine.signal.aborted) setNote('Search is not working right now. You can still drag the map.');
    }
  };
  const clear = () => {
    running.current?.abort();
    setFound(null);
    setNote('');
    setListed(false);
  };
  const close = () => {
    setListed(false);
    toggle.current?.focus();
  };
  useBack(clear, !!(note || found?.length));
  useBack(close, listed);
  return (
    <div className="place-search" onKeyDown={(e) => listed && e.key === 'Escape' && !(e.target as Element).closest('dialog') && close()}>
      <form role="search" onSubmit={search}>
        <div className="place-field">
          <Icon name="search" size={20} />
          <input type="search" aria-label="Find a place" placeholder={zones.length ? 'Find a place' : 'Find a park, street or town'} value={query}
            enterKeyHint="search" autoComplete="off" onChange={(e) => { setQuery(e.target.value); clear(); }} />
          {query ? <button ref={again} type="submit">Search</button> : zones.length > 0 && (
            <button ref={toggle} type="button" className="zones-button" aria-expanded={listed} aria-controls="your-zones" onClick={() => setListed(!listed)}>Your zones</button>
          )}
        </div>
      </form>
      {(note || found?.length) ? (
        <div className="place-results" role="status">
          {note && <p>{note}</p>}
          {found?.map((p, i) => (
            <button key={i} type="button" onClick={() => {
              setQuery(p.name);
              clear();
              // The list goes away with the button that was pressed. Not the search box, which would bring up the keyboard.
              again.current?.focus();
              setPlaced(`${p.name} is on the map.`);
              onPick(p);
            }}>
              <b>{p.name}</b>{p.where && <small>{p.where}</small>}
            </button>
          ))}
        </div>
      ) : null}
      <Fold open={listed}>
        <YourZones zones={zones} onPick={(s, title) => {
          setPlaced(`${title} is on the map.`);
          close();
          onReuse(s);
        }} onChange={(left) => {
          setZones(left);
          if (!left.length) setListed(false);
        }} />
      </Fold>
      <p className="unseen" role="status">{placed}</p>
    </div>
  );
}
