import './game.css';
import { useEffect, useRef, useState } from 'react';
import type { Replay, StateMsg } from '../../shared/protocol';
import { baseRing, zoneStateAt } from '../../shared/zone';
import { chaseAt } from '../moments';
import { MapEngine, type Pip, type Trail } from '../map/engine';
import { clock } from '../ui/format';
import { Icon } from '../ui/icons';
import { IconButton, Sheet } from '../ui/kit';
import { useTheme } from '../ui/theme';

export default function ArchivedRun({ run, onClose }: {
  run: { state: StateMsg; replay: Replay };
  onClose: () => void;
}) {
  const { state, replay } = run;
  const { game, players, you } = state;
  const box = useRef<HTMLDivElement>(null);
  const head = useRef(game.startedAt);
  const [map, setMap] = useState<MapEngine | null>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const theme = useTheme();
  const span = Math.max(1000, game.endedAt - game.startedAt);

  useEffect(() => {
    const engine = new MapEngine(box.current!, theme);
    setMap(engine);
    return () => engine.destroy();
  }, []);

  useEffect(() => {
    map?.setTheme(theme);
  }, [map, theme]);

  useEffect(() => {
    if (!map || !game.zone) return;
    map.setZone(game.zone);
    map.fit(baseRing(game.zone));
    return () => {
      map.setPips([]);
      map.setTrails([]);
    };
  }, [map, game.zone]);

  useEffect(() => {
    if (!map || !game.zone) return;
    const now = game.startedAt + at * span;
    head.current = now;
    map.setZone(game.zone, zoneStateAt(replay.plan, now), () => head.current);
    const pips: Pip[] = [];
    const trails: Trail[] = [];
    for (const { p, here, side } of chaseAt(game, players, replay, now)) {
      pips.push({ id: p.id, kind: p.id === you.id ? 'me' : side, side, label: p.name, ...here });
      const from = now - Math.max(30_000, span * 0.12);
      const recent = (replay.tracks[p.id] ?? []).filter((step) => step[0] >= from && step[0] <= now)
        .map(([, lat, lng]) => ({ lat, lng }));
      trails.push({ side, kind: 'track', points: recent });
    }
    map.setPips(pips, { glide: false });
    map.setTrails(trails);
  }, [map, at, game, players, replay, span, you.id]);

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = now - last;
      if (dt < 40) return;
      last = now;
      setAt((was) => {
        const next = was + dt / 30_000;
        if (next >= 1) setPlaying(false);
        return Math.min(1, next);
      });
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  return (
    <Sheet title="Past run replay" onClose={onClose} className="archived-run">
      <div ref={box} className="archive-map" role="img" aria-label="Map replay of the saved run" />
      <div className="replay">
        <IconButton icon={playing ? 'pause' : 'play'} label={playing ? 'Pause replay' : 'Play replay'} onClick={() => {
          if (at >= 1) setAt(0);
          setPlaying(!playing);
        }} />
        <div className="scrub">
          <input type="range" min={0} max={1000} value={Math.round(at * 1000)} aria-label="Replay position"
            aria-valuetext={clock(at * span)} onChange={(e) => {
              setPlaying(false);
              setAt(Number(e.target.value) / 1000);
            }} />
        </div>
        <b>{clock(at * span)}</b>
      </div>
      <p className="aside">Players who opted out appear as Anonymous, and their routes are not included.</p>
      <button type="button" className="button" onClick={onClose}><Icon name="close" /> Close replay</button>
    </Sheet>
  );
}
