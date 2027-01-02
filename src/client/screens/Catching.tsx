import { useEffect, useRef, useState } from 'react';
import { distance } from '../../shared/geo';
import { type Claim, type ClientMsg, GRAB_HOLD, type PublicPlayer, type StateMsg, askTime, isReferee, judgeTime } from '../../shared/protocol';
import type { Play, Settings } from '../../shared/settings';
import { play } from '../fx';
import { useMe } from '../location';
import { net, useNet } from '../net';
import { clock, metres } from '../ui/format';
import { Icon } from '../ui/icons';
import { Digits, HoldButton, Problem, Segmented, Sheet, useProblems } from '../ui/kit';
import './catching.css';

const nameIn = (state: StateMsg, id: string) => state.players.find((p) => p.id === id)?.name ?? 'Someone';
const NO_SIGNAL = 'No signal. Try again in a moment.';

/** Where the signal is too poor for the answer to come at once: that it will go by itself. */
function Going({ what }: { what: ClientMsg['t'][] }) {
  const { unsent } = useNet();
  return unsent.some((u) => what.includes(u.m.t)) && (
    <p className="claim-going" role="status">{what.includes('catch') || what.includes('free') ? `No signal. The ${what.includes('catch') ? 'catch' : 'code'} goes out by itself as soon as there is some, so you can close this.` : 'No signal. Your answer goes out as soon as there is some.'}</p>
  );
}

/** Time running out, as a bar and in seconds. */
function Countdown({ until, of, now, label }: { until: number; of: number; now: number; label: string }) {
  const left = Math.max(0, until - now);
  return (
    <div className="claim-time">
      <i style={{ transform: `scaleX(${Math.min(1, left / of)})` }} />
      <span>{label} <Digits label={label}>{clock(left)}</Digits></span>
    </div>
  );
}

/** Whoever is nearest on this hunter's own map comes first. The rest tell nothing by where they stand in the list. */
export function byNearness(state: StateMsg, me: { lat: number; lng: number } | null): PublicPlayer[] {
  const away = (p: PublicPlayer) => {
    const at = state.pings[p.id]?.[0];
    return me && at ? distance(me, at) : Infinity;
  };
  return state.players.filter((p) => p.role === 'runner')
    .map((p) => ({ p, m: away(p) }))
    .sort((a, b) => (a.m === b.m ? a.p.name.localeCompare(b.p.name) : a.m - b.m))
    .map(({ p }) => p);
}

/** Whether there is anyone to decide if the two do not agree: the referee, the host, or somebody who is out. The server picks. */
export const hasJudge = ({ game, players }: StateMsg, { by, id }: Pick<Claim, 'by' | 'id'>) => players.some((p) =>
  p.online && !p.bot && p.id !== by && p.id !== id && (p.id === game.hostId || isReferee(p, game.phase) || (p.role === 'out' && p.startRole !== 'out' && !p.waiting)));

interface Code {
  tag: string;
  setTag: (tag: string) => void;
  /** Digits that were not right. They are seen to go. */
  refused: string;
  problem: string;
  setProblem: (problem: string) => void;
  press: (digit: string) => void;
}

/** The 4 digits on somebody else's screen, which go out by themselves. The server is the judge, and what it does not like comes up here. */
function useCode(say: (tag: string) => ClientMsg, on = true): Code {
  const [tag, setTag] = useState('');
  const [refused, setRefused] = useState('');
  const [problem, setProblem] = useState('');
  useProblems((msg) => {
    setRefused(tag);
    setTag('');
    setProblem(msg);
    play('back');
  });
  const press = (d: string) => {
    if (tag.length >= 4) return;
    const next = tag + d;
    setProblem('');
    setRefused('');
    setTag(next);
    if (next.length === 4 && !net.send(say(next))) {
      setTag('');
      setProblem(NO_SIGNAL);
    }
    // It is kept, and there may be another one to type before it can go.
    if (next.length === 4 && net.get().link !== 'open') setTag('');
  };
  useEffect(() => {
    if (!on) return;
    const key = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') setTag((t) => t.slice(0, -1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return { tag, setTag, refused, problem, setProblem, press };
}

function Keypad({ code: { tag, setTag, refused, problem, press } }: { code: Code }) {
  return <>
    <output className="tag-entry" aria-label="Digits so far">
      {[0, 1, 2, 3].map((i) => <i key={i} className={i === tag.length ? 'here' : ''}>{tag[i] ?? <s aria-hidden="true">{refused[i]}</s>}</i>)}
    </output>
    {problem && <Problem of={!!refused && '.tag-entry'}>{problem}</Problem>}
    <div className="keypad">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0'].map((d) =>
        d ? <button key={d} type="button" onClick={() => press(d)}>{d}</button> : <span key="gap" />)}
      <button type="button" aria-label="Delete" onClick={() => setTag(tag.slice(0, -1))}><Icon name="back" /></button>
    </div>
  </>;
}

/** What catching is called in each game, on both sides of it. */
const CAUGHT = { title: 'Caught someone?', button: 'Caught?', mine: 'Catch someone', past: 'caught', who: 'who you caught', count: 'is still in the game', did: 'catch you' };
const WORDS: Record<Play, typeof CAUGHT> = {
  hide: CAUGHT,
  freeze: { ...CAUGHT, mine: 'Freeze someone' },
  tag: { ...CAUGHT, title: 'Tagged someone?', button: 'Tagged?', mine: 'Tag someone', past: 'tagged', who: 'who you tagged', did: 'tag you' },
  sardines: { title: 'Found them?', button: 'Found?', mine: 'I found them', past: 'found', who: 'who you found', count: 'has not been found yet', did: 'find you' },
};

export const catchWords = ({ play }: Pick<Settings, 'play'>) => WORDS[play];

/** For hunters: name who you caught, or type their code. */
export function CatchSheet({ state, now, onClose }: { state: StateMsg; now: number; onClose: () => void }) {
  const [how, setHow] = useState<'name' | 'code'>('name');
  const code = useCode((tag) => ({ t: 'catch', tag }), how === 'code');
  const { problem, setProblem } = code;
  const { me } = useMe();
  const words = WORDS[state.game.settings.play];
  const mine = state.players.find((p) => p.id === state.you.id)!.catches;
  const before = useRef(mine);
  const claim = state.game.claims.find((c) => c.by === state.you.id);
  // The server is the judge: close when the catch counts, clear when it does not.
  useEffect(() => {
    if (mine > before.current) onClose();
  }, [mine]);
  const last = useRef(claim);
  useEffect(() => {
    if (last.current && !claim && mine === before.current) setProblem(`That one does not count. ${nameIn(state, last.current.id)} ${words.count}.`);
    last.current = claim;
  }, [claim]);
  const name = (id: string) => {
    setProblem('');
    if (!net.send({ t: 'claim', id })) setProblem(NO_SIGNAL);
  };
  return (
    <Sheet title={words.title} onClose={onClose} className="tag-sheet">
      <Segmented label="How to show it" value={how} onChange={(v) => { setHow(v); setProblem(''); }}
        options={[{ value: 'name', label: 'Say who' }, { value: 'code', label: 'Their code' }]} />
      <Going what={['catch', 'claim']} />
      {how === 'code' ? <>
        <p className="aside">Type the 4 digits on their screen. They tap “{words.button}” to show them.</p>
        <Keypad code={code} />
      </> : claim ? <Waiting state={state} claim={claim} now={now} /> : <>
        <p className="aside">Tap {words.who}, and stay next to them. If your phones cannot tell, {state.game.settings.indoors ? 'they are' : 'the runner is'} asked.</p>
        {problem && <Problem>{problem}</Problem>}
        <ul className="claim-names">
          {byNearness(state, me).map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => name(p.id)}><b>{p.name}</b></button>
            </li>
          ))}
        </ul>
      </>}
    </Sheet>
  );
}

/** Freeze tag: whoever is free types the code of whoever is frozen. */
export function FreeSheet({ frozen, onClose }: { frozen: string[]; onClose: () => void }) {
  const code = useCode((tag) => ({ t: 'free', tag }));
  const before = useRef(frozen.length);
  useEffect(() => {
    if (frozen.length < before.current) onClose();
    before.current = frozen.length;
  }, [frozen.length]);
  return (
    <Sheet title={frozen.length === 1 ? `Free ${frozen[0]}` : 'Free a friend'} onClose={onClose} className="tag-sheet">
      <Going what={['free']} />
      <p className="aside">Type the 4 digits on their screen.</p>
      <Keypad code={code} />
    </Sheet>
  );
}

function Waiting({ state, claim, now }: { state: StateMsg; claim: Claim; now: number }) {
  const runner = nameIn(state, claim.id);
  return (
    <div className="claim" aria-live="polite">
      <p className="claim-lead">{claim.judge ? `${nameIn(state, claim.judge)} decides` : `Asking ${runner}`}</p>
      <p className="aside">
        {claim.judge ? `${runner} ${claim.said === 'no' ? 'says no' : 'did not answer'}. Their code settles it at once.`
          : `Stay next to them. If ${runner} says no, ${hasJudge(state, claim) ? 'somebody else decides' : 'it does not count, but their code does'}.`}
      </p>
      <Countdown until={claim.until} of={(claim.judge ? judgeTime : askTime)(state.game.settings.patchy)} now={now} label={claim.judge ? 'Time to decide' : 'Time to answer'} />
    </div>
  );
}

/** For a runner: a hunter says they caught you. Yes has to be held, because the phone may be in a pocket. */
export function AskedSheet({ state, claim, now, onClose }: { state: StateMsg; claim: Claim; now: number; onClose: () => void }) {
  const answer = (yes: boolean) => net.send({ t: 'answer', by: claim.by, yes });
  return (
    <Sheet title={`Did ${nameIn(state, claim.by)} ${WORDS[state.game.settings.play].did}?`} onClose={onClose} className="tag-sheet claim-sheet">
      <p className="aside">{hasJudge(state, claim) ? 'Say no, or nothing, and somebody else decides. They see how far apart your phones were.'
        : 'Say no, or nothing, and it does not count. Nobody else is here to decide.'}</p>
      <Countdown until={claim.until} of={askTime(state.game.settings.patchy)} now={now} label="Time to answer" />
      <Going what={['answer']} />
      <div className="claim-answers">
        <HoldButton className="slab" onHeld={() => answer(true)}>Hold for yes</HoldButton>
        <button type="button" className="slab ink" onClick={() => answer(false)}>No, they did not</button>
      </div>
    </Sheet>
  );
}

/** For whoever has nothing to gain: the runner did not agree, and no phone could tell. */
export function JudgeSheet({ state, claim, now, onClose }: { state: StateMsg; claim: Claim; now: number; onClose: () => void }) {
  const hunter = nameIn(state, claim.by);
  const runner = nameIn(state, claim.id);
  const both = [claim.by, claim.id].every((id) => state.players.find((p) => p.id === id)?.witness);
  const judge = (yes: boolean) => net.send({ t: 'judge', by: claim.by, id: claim.id, yes });
  return (
    <Sheet title={`Was ${runner} caught?`} onClose={onClose} className="tag-sheet claim-sheet">
      <ul className="claim-facts">
        <li><b>{hunter}</b> says yes</li>
        <li><b>{runner}</b> {claim.said === 'no' ? 'says no' : 'has not answered'}</li>
        <li>{claim.metres === null ? 'Nobody knows how far apart their phones were' : <>Their phones were about <b>{metres(claim.metres)}</b> apart</>}</li>
        {both && <li>{runner}’s phone was listening, and did not hear {hunter} right beside it. A pocket can block that.</li>}
      </ul>
      <Countdown until={claim.until} of={judgeTime(state.game.settings.patchy)} now={now} label="Time to decide" />
      <Going what={['judge']} />
      <div className="claim-answers two">
        <button type="button" className="slab ink" onClick={() => judge(true)}>Caught</button>
        <button type="button" className="slab ink" onClick={() => judge(false)}>Not caught</button>
      </div>
    </Sheet>
  );
}

/** Comes up by itself, over whatever is open. Closing it leaves the question to run out. */
export function ClaimSheets({ state, now }: { state: StateMsg; now: number }) {
  const { claims } = state.game;
  const me = state.you.id;
  const [shut, setShut] = useState('');
  const asked = claims.find((c) => c.id === me && !c.judge);
  const deciding = claims.find((c) => c.judge === me);
  const it = asked ?? deciding;
  if (!it) return null;
  const key = `${it.by} ${it.id} ${it.judge}`;
  if (shut === key) return null;
  const props = { state, claim: it, now, onClose: () => setShut(key) };
  return asked ? <AskedSheet key={key} {...props} /> : <JudgeSheet key={key} {...props} />;
}

/** At the top of the map in a game with automatic catches: a hunter is right here. */
export function GrabAlarm({ state, now }: { state: StateMsg; now: number }) {
  const { grab } = state.you;
  if (!grab) return null;
  return (
    <div className="alarm grab">
      <span><b>Get away from {nameIn(state, grab.by)}</b><small>Caught in {clock(Math.max(0, grab.at - now))}</small></span>
      <i style={{ transform: `scaleX(${Math.max(0, Math.min(1, (grab.at - now) / GRAB_HOLD))})` }} />
    </div>
  );
}
