import { type FormEvent, useState } from 'react';
import { type GameView, PLAN_AHEAD, SOON, type StateMsg } from '../../shared/protocol';
import { SITE_NAME } from '../../shared/vars';
import { inPlay, zoneCenter } from '../../shared/zone';
import { useMe } from '../location';
import { net } from '../net';
import { capital, dayAndTime, forField, ideas, timeLeft } from '../plans';
import { calendarInPlace, calendarLink, directionsLink, native } from '../platform';
import { canRemind, remind, useReminded } from '../remind';
import { useClock } from '../ui/format';
import { Icon } from '../ui/icons';
import { Problem, Sheet, toast } from '../ui/kit';

/** When this game is, if it was planned and that is still to come. Until it is `soon`, nobody has to be there. */
export function usePlan({ meetAt }: GameView): { at: number; now: number; soon: boolean } | null {
  const now = useClock(5000);
  return meetAt > now ? { at: meetAt, now, soon: meetAt - now <= SOON } : null;
}

/** When and where, for everyone who said they would come. */
export function PlanLine({ state }: { state: StateMsg }) {
  const { game, you, players } = state;
  const plan = usePlan(game);
  const { me } = useMe();
  const [changing, setChanging] = useState(false);
  const reminded = useReminded(state);
  const [asking, setAsking] = useState(false);
  if (!plan) return null;
  const { at, now, soon } = plan;
  const { zone, settings } = game;
  const host = players.find((p) => p.id === game.hostId)?.name;
  const tell = async () => {
    setAsking(true);
    const how = await remind(state, !reminded);
    setAsking(false);
    if (how === 'refused') toast(`Notifications are off for ${SITE_NAME}. You can turn them on in the settings of your ${native ? 'phone' : 'browser'}.`, 'warn');
    if (how === 'failed') toast('This browser cannot send you notifications. Add the game to your calendar instead.', 'warn');
  };
  const out = { target: '_blank', rel: 'noopener noreferrer' };
  return (
    <section className="plan">
      <h2>{capital(dayAndTime(at, now))}</h2>
      <p>{[timeLeft(at, now), !soon && `Your place is kept, so you can close this.${reminded ? native ? ' Your phone reminds you.' : ' You hear if the time changes, and before it starts.' : ''}`].filter(Boolean).join(' ')}</p>
      <div className="plan-ways">
        <a className="button" {...(calendarInPlace ? {} : out)} href={calendarLink({ code: game.code, at, name: host ? `${SITE_NAME} with ${host}` : SITE_NAME, lasts: settings.headStart * 1000 + settings.duration * 60_000 })}>Add to calendar</a>
        {zone && !(me && inPlay(zone, me)) && <a className="button" {...out} href={directionsLink(zoneCenter(zone))}>Directions</a>}
        {canRemind && !soon && <button type="button" className="button" aria-pressed={reminded} disabled={asking} onClick={tell}><Icon name={reminded ? 'check' : 'bell'} /> Notify me</button>}
        {you.host && <button type="button" className="button" aria-label="Change the time" onClick={() => setChanging(true)}>Change</button>}
      </div>
      {changing && <PlanSheet was={at} onClose={() => setChanging(false)} />}
    </section>
  );
}

/** For the host, beside the button that starts it now. */
export function PlanButton() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="slab" aria-haspopup="dialog" onClick={() => setOpen(true)}><Icon name="clock" /> Later</button>
    {open && <PlanSheet was={0} onClose={() => setOpen(false)} />}
  </>;
}

function PlanSheet({ was, onClose }: { was: number; onClose: () => void }) {
  const [now] = useState(net.now);
  const [times] = useState(() => ideas(now));
  const [value, setValue] = useState(() => (was ? forField(was) : ''));
  const [problem, setProblem] = useState('');
  const pick = (value: string) => {
    setValue(value);
    setProblem('');
  };
  const plan = (at: number) => {
    net.send({ t: 'meet', at });
    onClose();
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    const at = value ? new Date(value).getTime() : NaN;
    if (!Number.isFinite(at)) return setProblem('Pick a day and a time.');
    if (at <= net.now()) return setProblem('That time has passed.');
    if (at > net.now() + PLAN_AHEAD) return setProblem('Pick a day within a month.');
    plan(at);
  };
  return (
    <Sheet title="When do you play?" onClose={onClose}>
      <form className="plan-form" noValidate onSubmit={save}>
        <div className="presets" role="group" aria-label="Ideas">
          {times.map((at) => {
            const [day, time] = capital(dayAndTime(at, now)).split(' at ');
            return <button key={at} type="button" aria-pressed={forField(at) === value} onClick={() => pick(forField(at))}><b>{day}</b><small>{time}</small></button>;
          })}
        </div>
        <label className="field">
          <span>Another day or time</span>
          <input type="datetime-local" value={value} min={forField(now)} max={forField(now + PLAN_AHEAD)} onChange={(e) => pick(e.target.value)} />
        </label>
        {problem && <Problem of=".field input">{problem}</Problem>}
        <button className="slab go">Save</button>
        {was > 0 && <button type="button" className="slab" onClick={() => plan(0)}>Play now instead</button>}
      </form>
    </Sheet>
  );
}
