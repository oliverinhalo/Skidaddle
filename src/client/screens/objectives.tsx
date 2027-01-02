import { useRef } from 'react';
import { type LatLng, bearing, distance } from '../../shared/geo';
import { OBJECTIVE_HOLD, type Objective, type StateMsg } from '../../shared/protocol';
import { ASKS_TIME } from '../../shared/questions';
import { DEFAULTS, RANGES, type Settings, objectivesFor, rescueOn, vipOn } from '../../shared/settings';
import type { Me } from '../location';
import { Holding, nearestOf, onIt } from '../objectives';
import { clock, metres } from '../ui/format';
import { Icon } from '../ui/icons';
import { Stepper } from '../ui/kit';
import './objectives.css';

/** How much of an objective has been done, for whoever may know. */
export function useHeld(now: number): (o: Objective) => number {
  const holding = useRef(new Holding());
  return (o) => holding.current.now(o, now);
}

/** One line under the map: for runners the nearest one to go for, and for hunters which ones to watch. */
export function ObjectiveLine({ state, me, now, up, held, onPick }: {
  state: StateMsg; me: Me | null; now: number; up: number; held: (o: Objective) => number; onPick: (points: LatLng[]) => void;
}) {
  const { you, game } = state;
  const all = game.objectives;
  if (!all || !all.open.length) return null;
  const count = `${all.taken} of ${all.total} taken`;
  if (you.role !== 'runner' || !me) {
    return (
      <button type="button" className="line goal-line" onClick={() => onPick(all.open)}>
        <span><b>Objectives</b><small>{count}</small></span>
        <span className="goal-marks" aria-label={`Open: ${all.open.map((o) => o.id).join(', ')}`}>{all.open.map((o) => <i key={o.id} className="goal-mark">{o.id}</i>)}</span>
      </button>
    );
  }
  const next = nearestOf(all.open, me);
  const away = distance(me, next);
  const done = held(next);
  const here = onIt(me, next);
  const soon = next.until - now;
  return (
    <button type="button" className={`line goal-line ${here ? 'here' : ''}`} onClick={() => onPick([next])}>
      {done > 0 && <i className="goal-fill" style={{ transform: `scaleX(${done})` }} />}
      <i className="goal-mark">{next.id}</i>
      {here ? <span><b>Stay here</b><small>{Math.max(1, Math.ceil(((1 - done) * OBJECTIVE_HOLD) / 1000))} seconds to go</small></span>
        : <span><b>{done > 0 ? 'Being taken' : 'Nearest objective'}</b><small>{soon < 60_000 ? `Moves in ${clock(soon)}` : count}</small></span>}
      {!here && <em><Icon name="arrow" size={18} turn={bearing(me, next) - up} /> {metres(away)}</em>}
    </button>
  );
}

export const mustReach = (n: number) =>
  `Runners must reach ${n === 1 ? 'the objective' : `all ${n} objectives`} before time is up, or the hunters win.`;
export const COMPASS_ONLY = 'Hunters get a direction and a distance at each ping, not a spot on the map.';

export const QUESTIONS = 'A ping shows hunters nothing. Each can ask two questions about it, and their map goes dark where nobody was.';

export const PATCHY = 'There is longer to answer a catch, time outside the zone waits for the signal, a missed ping comes as soon as the phone is back, and the end waits a minute for a last catch.';
export const VIP = 'One runner is the VIP, and only the runners know who. If the hunters catch that one, they win.';

/** In the lobby: the ways to make it a different game, in sight of anyone setting one up. */
export function Modes({ s, set }: { s: Settings; set: (patch: Partial<Settings>) => void }) {
  const goals = objectivesFor(s);
  const most = Math.min(RANGES.objectives[1], s.duration);
  const rescue = rescueOn(s);
  const vip = vipOn(s);
  // Neither works where caught runners change sides, so each turns that off, and the last one turns it back on.
  const joined = useRef(DEFAULTS.infection);
  const twist = (next: { rescue?: boolean; vip?: boolean }) => {
    if (!rescue && !vip) joined.current = s.infection;
    const on = { rescue, vip, ...next };
    set({ ...next, infection: on.rescue || on.vip ? false : joined.current });
  };
  // It takes time to ask, think and run. Without the questions, pings come as often as they did.
  const often = useRef(0);
  const ask = (on: boolean) => {
    if (on) often.current = s.pingEvery;
    const back = !on && s.pingEvery === ASKS_TIME && often.current ? often.current : s.pingEvery;
    set({ questions: on, compassOnly: false, pingEvery: on ? Math.max(ASKS_TIME, s.pingEvery) : back });
  };
  return <>
    <div className="modes">
      <button type="button" aria-pressed={goals > 0} onClick={() => set({ objectives: goals ? 0 : Math.min(5, most) })}>
        <b>Objectives</b><small>Places runners must reach</small>
      </button>
      <button type="button" aria-pressed={s.compassOnly} onClick={() => set({ compassOnly: !s.compassOnly, questions: false })}>
        <b>Compass only</b><small>Hunters only get directions</small>
      </button>
      <button type="button" aria-pressed={s.questions} onClick={() => ask(!s.questions)}>
        <b>Questions</b><small>Hunters ask where to look</small>
      </button>
      <button type="button" aria-pressed={rescue} onClick={() => twist({ rescue: !rescue })}>
        <b>Rescue</b><small>{s.teams ? 'Teams can free their own' : 'Friends can free caught runners'}</small>
      </button>
      <button type="button" aria-pressed={vip} disabled={!!s.teams} onClick={() => twist({ vip: !vip })}>
        <b>VIP</b><small>{s.teams ? 'Not with teams' : 'One runner to protect'}</small>
      </button>
      <button type="button" aria-pressed={s.patchy} onClick={() => set({ patchy: !s.patchy })}>
        <b>Poor signal</b><small>For woods, hills and crowds</small>
      </button>
    </div>
    {goals > 0 && (
      <Stepper label="How many objectives" value={goals} shown={String(goals)} steps={Array.from({ length: most }, (_, i) => i + 1)} onChange={(objectives) => set({ objectives })} />
    )}
  </>;
}
