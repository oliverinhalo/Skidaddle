import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { RESCUE_HOLD, type PublicPlayer, type StateMsg, type Warmth } from '../../shared/protocol';
import { vipOn } from '../../shared/settings';
import { useBack } from '../back';
import { timeCall } from '../callouts';
import { keepQuiet, nudge, play } from '../fx';
import { SOUNDS_LIKE, Squeaks, WAYS, inGroups, itFor, nextSqueak, noiseOf, sideName, standing } from '../indoors';
import { net, useNet } from '../net';
import { listed } from '../listed';
import { Holding } from '../objectives';
import { radio } from '../radio';
import { amReferee } from '../referee';
import { mySide } from '../rescue';
import { act } from '../signal';
import { canTurnUp, turnUp, useHush } from '../sound';
import { myTeam, withMe } from '../teams';
import { clock, initialOf, useClock } from '../ui/format';
import { Icon } from '../ui/icons';
import { Digits, HoldButton, IconButton, Sheet, arrive, toast } from '../ui/kit';
import { speak } from '../voice';
import { CatchSheet, ClaimSheets, FreeSheet, catchWords } from './Catching';
import { HouseRules } from './HouseRules';
import { Latecomer, Returned } from './Latecomer';
import { SaveToggle } from './Lobby';
import { LastSeconds, Menu, NoHelp, PausePanel, Pocket, Power, RoleReveal, useWaits } from './Play';
import { Asks, PocketTalk, TalkKey, TalkSheet, TalkTools } from './Talk';
import './play.css';
import './rescue.css';
import './objectives.css';
import './indoors.css';

/** How long a squeak goes on, and what the screen says about it. */
const SQUEAK = 2500;
/** With this long to go a hider has to keep still. */
const SOON = 5000;

/** The game in a house: no map, because nobody's phone knows where it is. Phones are found by ear. */
export function IndoorPlay({ state }: { state: StateMsg }) {
  const { game, you, players } = state;
  const { settings, pause } = game;
  const way = WAYS[settings.play];
  const words = catchWords(settings);
  const tick = useClock(500);
  // While the game is paused, so is every clock on the screen.
  const now = pause?.at ?? tick;
  const hud = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<'menu' | 'catch' | 'caught' | 'free' | 'team' | 'all' | null>(null);
  const [pocket, setPocket] = useState(false);
  const waits = useWaits();
  useBack(() => setOpen('menu'));
  useEdges(hud, panel);

  const hiding = game.phase === 'hiding';
  const runner = you.role === 'runner';
  const hunter = you.role === 'hunter';
  const referee = amReferee(state);
  /** Caught, but a friend can still set me free. */
  const frozen = players.some((p) => p.id === you.id && p.waiting);
  const deadline = hiding ? game.hideUntil : game.endsAt;
  const squeak = useSqueaks();
  const loud = !hiding && !pause && tick - squeak.at < SQUEAK;
  const next = nextSqueak(game);
  const safe = you.safeUntil !== null && you.safeUntil > now;
  const settling = !hiding && now - deadline > 2500 && net.get().link === 'open';
  // Also for whoever said "Not now" in the lobby: it is how the others find them.
  const why = useHush('');
  const friends = runner ? players.filter((p) => p.waiting && withMe(state, p)) : [];
  const calling = useNet().unsent.find(({ m }) => m.t === 'pause' && m.help);
  const [heardOut, setHeardOut] = useState(0);

  // A phone in a hiding place makes no sound but its squeak. In tag nobody hides.
  const hush = runner && !pause && settings.play !== 'tag';
  useEffect(() => {
    if (!hush) return;
    keepQuiet(true);
    radio.keepDown(true);
    return () => {
      keepQuiet(false);
      radio.keepDown(false);
    };
  }, [hush]);

  const { warmth } = you;
  const warm = useRef<Warmth | null>(null);
  useEffect(() => {
    const before = warm.current;
    warm.current = warmth;
    if (pause || hiding || before === null || warmth === null || before === warmth) return;
    // Only when it gets warmer. That it gets colder can be seen.
    if (warmth === 'hot') play('near2');
    else if (warmth === 'warm' && before === 'cold') play('near1');
    if (hunter) speak(warmth === 'hot' ? 'Hot' : warmth === 'warm' ? 'Warm' : 'Cold');
  }, [warmth]);
  useEffect(() => {
    if (!you.armed) return;
    play('power');
    toast('Your phone keeps quiet at the next squeak.');
  }, [you.armed]);
  // A hider feels it coming, and can hold still for it.
  const soon = runner && !hiding && !pause && !you.armed && next !== null && next - now < SOON && next > now;
  useEffect(() => {
    if (soon) nudge();
  }, [soon]);
  const clockWas = useRef(0);
  useEffect(() => {
    if (!hiding && !pause) speak(timeCall(clockWas.current, deadline - now));
    clockWas.current = hiding ? 0 : deadline - now;
  }, [now]);
  useEffect(() => {
    if (!runner) setOpen((was) => (was === 'caught' || was === 'free' ? null : was));
    if (!hunter) setOpen((was) => (was === 'catch' ? null : was));
    setPocket(false);
  }, [you.role]);
  useEffect(() => {
    if (!pause) return;
    setOpen(null);
    setPocket(false);
  }, [!pause]);

  const neverIn = players.find((p) => p.id === you.id)?.startRole === 'out';
  const urgent = pause ? (pause.help.length ? pause.help.map((id) => (id === you.id ? 'The game has stopped and everyone knows.' : `${players.find((p) => p.id === id)?.name ?? 'Someone'} needs help.`)).join(' ') : 'Paused') : '';
  return (
    <>
      <p className="unseen" role="alert">{urgent}</p>
      {runner && <div className={`vignette ${warmth === 'hot' && !pause ? 'near' : ''}`} />}
      {frozen && !pause ? <Frozen state={state} now={now} />
        : <section className={`inside ${hunter && !pause && !hiding && warmth ? `is-${warmth}` : ''}`} aria-label={way.name}>
          <Ring state={state} now={now} loud={loud} mine={squeak.mine} soon={soon} next={next} />
          {hiding ? <p className="inside-how">{runner ? way.run : hunter ? (settings.play === 'tag' ? 'Everyone is getting away. Go when the ring has closed.' : 'Close your eyes and count. Go when the ring has closed.') : ''}</p>
            : <>
              {warmth && !pause && <WarmthBar warmth={warmth} runner={runner} />}
              {settings.play === 'tag' ? <Ranking state={state} now={now} /> : <Groups state={state} />}
            </>}
        </section>}

      <div className="hud" ref={hud}>
        <div className={`score side-${you.role}`}>
          <div className="board">
            <div className={`clock ${deadline - now < 60_000 ? 'soon' : ''} ${deadline - now > 3600_000 ? 'long' : ''} ${pause ? 'held' : ''}`}>
              <b><Digits label={hiding ? 'Head start' : 'Time left'}>{clock(deadline - now)}</Digits></b>
            </div>
            <div className="side">
              <h1 className={`side-chip side-${you.role}`} ref={arrive} tabIndex={-1}>{frozen ? 'Frozen' : referee ? 'Referee' : you.role === 'out' ? 'Watching' : game.vip === you.id ? 'VIP' : sideName(settings, you.role)}</h1>
              <small>{pause ? 'Paused' : hiding ? 'Head start' : settling ? (game.awaits?.length ? 'Waiting for signal' : 'Settling a catch') : standing(state, now)}</small>
            </div>
            {game.swapAt > 0 && !hiding && <div className={`next ${game.swapAt - now < 10_000 ? 'soon' : ''}`}>
              <i className="closing" style={{ '--left': Math.max(0, Math.min(1, (game.swapAt - now) / (settings.swap * 60_000))) } as React.CSSProperties} />
              <small>Swap in</small>
              <b><Digits label="Sides change in">{clock(game.swapAt - now)}</Digits></b>
            </div>}
            <IconButton icon="menu" label="Menu" onClick={() => setOpen('menu')} />
          </div>
        </div>
        {safe && <div className="free-band"><span>Nobody can catch you</span><b>{clock(you.safeUntil! - now)}</b></div>}
        {runner && (why === 'off' || why === 'down') && (
          <button type="button" className="alarm gps" onClick={() => void turnUp().catch(() => toast('Your phone did not allow that. Use the buttons on its side.', 'warn'))}>
            <Icon name="mute" size={22} />
            <span><b>Nobody can hear your phone</b><small>{why === 'off' || canTurnUp ? 'Tap to turn the sound on. The game needs it.' : 'Turn it up with the buttons on its side.'}</small></span>
          </button>
        )}
      </div>

      <TalkTools state={state} onOpen={setOpen} />
      {you.role !== 'out' && !pause && <div className="map-tools float"><IconButton icon="pocket" label="Pocket screen" onClick={() => setPocket(true)} /></div>}

      <div ref={panel} className="panel play">
        <Asks state={state} />
        <Returned state={state} />
        <Latecomer state={state} />
        {pause ? <>
          <TalkKey state={state} />
          <PausePanel state={state} me={null} bearingOf={0} onPick={() => {}} />
        </> : <>
          {friends.length > 0 && <FriendLine state={state} friends={friends} now={now} onFree={() => setOpen('free')} />}
          {you.role === 'out' ? <>
            <p className="watching">{frozen ? (game.teams ? 'If everyone is frozen, your team is out.' : 'If everyone is frozen, the hunters win.')
              : referee ? 'You see who is on which side, and can stop the game.'
              : neverIn ? `This game started without you. ${you.host ? 'Give yourself a side in the menu' : `${players.find((p) => p.id === game.hostId)?.name ?? 'The host'} can give you a side`}.`
              : 'You are out of this one.'}</p>
            {neverIn && !referee && <><HouseRules state={state} /><SaveToggle state={state} /></>}
            {referee ? <div className="actions">
              <TalkKey state={state} small />
              <button type="button" className="button primary" onClick={() => net.send({ t: 'pause' })}><Icon name="pause" /> Pause the game</button>
            </div> : <TalkKey state={state} />}
          </> : <div className="actions">
            <TalkKey state={state} small />
            {runner && (settings.powerups > 0 || you.powerups.ghost > 0) && (
              <Power icon="ghost" name="Hush" left={you.powerups.ghost} ready={!!you.armed} waits={waits('ghost')} disabled={!!you.armed} onClick={() => act({ t: 'ghost' })} />
            )}
            {hunter && you.powerups.scan > 0 && (
              <Power icon="scan" name="Squeak" left={you.powerups.scan} waits={waits('scan')} disabled={hiding} onClick={() => act({ t: 'scan' })} />
            )}
            <button type="button" className="button primary" disabled={hiding} onClick={() => setOpen(runner ? 'caught' : 'catch')}>
              <Icon name="hand" /> {runner ? words.button : words.mine}
            </button>
          </div>}
        </>}
      </div>

      {!pause && deadline - now < 11_500 && <LastSeconds at={deadline} />}
      {!pause && game.swapAt > 0 && game.swapAt - now < 11_500 && <LastSeconds at={game.swapAt} />}
      <RoleReveal role={mySide(state)} referee={referee} startedAt={game.startedAt} waits={game.hideUntil > now} now={now} objectives={0} way={way}
        vip={vipOn(settings) ? (game.vip === you.id ? 'you' : players.find((p) => p.id === game.vip)?.name ?? 'someone') : undefined}
        team={myTeam(state)?.name} against={game.teams?.list[game.teams.hunting].name} />
      {(open === 'team' || open === 'all') && <TalkSheet state={state} start={open} onClose={() => setOpen(null)} />}
      {pocket && you.role !== 'out' && (
        <Pocket role={you.role} called={sideName(settings, you.role)} left={clock(deadline - now)} hiding={hiding} outside={null} nearest={null} lead={null} me={null} now={now}
          note={next === null ? 'No more squeaks' : `Next squeak in ${clock(next - now)}`} onOpen={() => setPocket(false)}><PocketTalk state={state} /></Pocket>
      )}
      {open === 'menu' && <Menu state={state} onClose={() => setOpen(null)} />}
      {calling && calling.n !== heardOut && !open && <NoHelp me={null} onClose={() => setHeardOut(calling.n)} />}
      {open === 'catch' && hunter && <CatchSheet state={state} now={now} onClose={() => setOpen(null)} />}
      {open === 'caught' && runner && <CaughtSheet state={state} onClose={() => setOpen(null)} />}
      {open === 'free' && friends.length > 0 && <FreeSheet frozen={friends.map((p) => p.name)} onClose={() => setOpen(null)} />}
      {!pause && <ClaimSheets state={state} now={now} />}
    </>
  );
}

/** Keeps --hud and --deck up to date, which everything over the middle of the screen goes by. */
function useEdges(hud: RefObject<HTMLDivElement | null>, panel: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const root = document.documentElement;
    const measure = () => {
      root.style.setProperty('--hud', `${hud.current?.offsetHeight ?? 0}px`);
      root.style.setProperty('--deck', `${panel.current ? root.clientHeight - panel.current.offsetTop : 0}px`);
    };
    const watch = new ResizeObserver(measure);
    watch.observe(hud.current!);
    watch.observe(panel.current!);
    window.addEventListener('resize', measure);
    return () => {
      watch.disconnect();
      window.removeEventListener('resize', measure);
      root.style.removeProperty('--hud');
      root.style.removeProperty('--deck');
    };
  }, []);
}

const myNoise = ({ you, players }: StateMsg) => noiseOf(players.find((p) => p.id === you.id));

/** Makes this phone squeak when it is time. Says when that last was, by the server's clock, and whether this phone was heard. */
function useSqueaks(): { at: number; mine: boolean } {
  const [last, setLast] = useState({ at: -Infinity, mine: false });
  useEffect(() => {
    const squeaks = new Squeaks();
    const go = (mine: boolean) => {
      setLast({ at: net.now(), mine });
      // Everyone else gets to listen, so for them it is no more than a nudge.
      if (mine) play(myNoise(net.get().state!));
      else nudge();
    };
    const stop = net.onEvent((e, s) => {
      if (e.kind === 'squeak' && squeaks.told(net.now())) go(e.loud && s.you.role === 'runner');
    });
    const id = setInterval(() => {
      const { state: s } = net.get();
      if (s && squeaks.due(s.game, net.now(), !!s.you.armed)) go(s.you.role === 'runner' && !squeaks.hushed);
    }, 100);
    return () => {
      stop();
      clearInterval(id);
    };
  }, []);
  return last;
}

/** The one thing to look at: how long until the next squeak, or until the head start is over. */
function Ring({ state, now, loud, mine, soon, next }: { state: StateMsg; now: number; loud: boolean; mine: boolean; soon: boolean; next: number | null }) {
  const { game, you } = state;
  const { settings } = game;
  const hiding = game.phase === 'hiding';
  const runner = you.role === 'runner';
  const noise = SOUNDS_LIKE[myNoise(state)];
  const at = hiding ? game.hideUntil : next;
  const all = (hiding ? settings.headStart : settings.pingEvery) * 1000;
  const left = at === null ? 0 : Math.max(0, Math.min(1, (at - now) / Math.max(1, all)));
  const small = loud ? '' : hiding ? (runner ? (settings.play === 'tag' ? 'Get away' : 'Hide') : 'Wait here')
    : at === null ? '' : runner ? (you.armed ? 'Quiet in' : `Your phone ${noise.does} in`) : 'Next squeak in';
  return (
    <div className={`ring ${loud ? 'loud' : ''} ${soon ? 'soon' : ''}`}>
      <svg viewBox="0 0 200 200" aria-hidden="true">
        <circle cx="100" cy="100" r="92" />
        <circle className="go" cx="100" cy="100" r="92" pathLength="1" style={{ strokeDasharray: `${left} 2` }} />
      </svg>
      {loud && <><i /><i /><i /></>}
      <div>
        {small && <small>{small}</small>}
        {loud ? <b className="word" role="status">{!runner ? 'Listen!' : mine ? noise.loud : 'Shh!'}</b>
          : at === null ? <b className="word">No more squeaks</b>
          : <b><Digits label={small}>{clock(at - now)}</Digits></b>}
      </div>
    </div>
  );
}

const WARM: Record<Warmth, { level: number; hunter: string; runner: string }> = {
  cold: { level: 1, hunter: 'Cold', runner: 'Nobody near' },
  warm: { level: 2, hunter: 'Warm', runner: 'Somebody is near' },
  hot: { level: 3, hunter: 'Hot', runner: 'Right here' },
};

/** What Bluetooth makes of it, and no more than that: it has no idea of which way. */
function WarmthBar({ warmth, runner }: { warmth: Warmth; runner: boolean }) {
  const { level } = WARM[warmth];
  return (
    <div className="warmth">
      <b role="status">{WARM[warmth][runner ? 'runner' : 'hunter']}</b>
      <span aria-hidden="true">{[1, 2, 3].map((n) => <i key={n} className={n <= level ? 'on' : ''} />)}</span>
      <small>By Bluetooth. It feels how near, not which way.</small>
    </div>
  );
}

/** What to listen for. */
const Sound = ({ of: { noise } }: { of: PublicPlayer }) => noise ? <small>{SOUNDS_LIKE[noise].name.toLowerCase()}</small> : null;

/** Who is on which side, in as few words as there are names. */
function Groups({ state }: { state: StateMsg }) {
  return (
    <dl className="groups">
      {inGroups(state).map(({ title, side, members }) => members.length > 0 && (
        <div key={title}>
          <dt>{title}</dt>
          <dd>{members.map((p) => <span key={p.id} className={p.id === state.you.id ? 'mine' : ''}><i className={`mark ${side}`} />{p.id === state.you.id ? 'You' : p.name}{side === 'runner' && <Sound of={p} />}</span>)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Tag: the least time as it is on top. */
function Ranking({ state: { you, players }, now }: { state: StateMsg; now: number }) {
  const all = players.filter((p) => p.it && p.role !== 'out').map((p) => ({ p, ms: itFor(p, now) })).sort((a, b) => a.ms - b.ms);
  return (
    <ol className="ranking" aria-label="Time as it, the least first">
      {all.map(({ p, ms }) => (
        <li key={p.id} className={`${p.role === 'hunter' ? 'it' : ''} ${p.id === you.id ? 'mine' : ''}`}>
          <b>{p.id === you.id ? 'You' : p.name}</b>{p.role === 'hunter' ? <em>It</em> : <Sound of={p} />}<span>{clock(ms)}</span>
        </li>
      ))}
    </ol>
  );
}

/** Fills the gaps between what the server says about somebody being set free. */
function useThaw(state: StateMsg, now: number): { id: string; done: number } | null {
  const holding = useRef(new Holding(RESCUE_HOLD));
  const { thaw } = state.you;
  return thaw && { id: thaw.id, done: holding.current.now(thaw, now) };
}
const toGo = (done: number) => {
  const s = Math.max(1, Math.ceil(((1 - done) * RESCUE_HOLD) / 1000));
  return `${s} second${s === 1 ? '' : 's'}`;
};

/** Freeze tag, for whoever is still free: who to go and help. */
function FriendLine({ state, friends, now, onFree }: { state: StateMsg; friends: PublicPlayer[]; now: number; onFree: () => void }) {
  const thaw = useThaw(state, now);
  const beside = thaw && friends.find((p) => p.id === thaw.id);
  const { safeUntil } = state.you;
  const wait = safeUntil !== null && safeUntil > now ? Math.ceil((safeUntil - now) / 1000) : 0;
  const names = friends.map((p) => p.name);
  const first = beside ?? friends[0];
  return (
    <div className="lines">
      <button type="button" className={`line goal-line ${beside ? 'here' : ''}`} disabled={wait > 0} onClick={onFree}>
        {beside && <i className="goal-fill" style={{ transform: `scaleX(${thaw.done})` }} />}
        <i className="goal-mark friend" aria-hidden="true">{initialOf(first.name)}</i>
        <span>
          <b>{beside ? `Stay with ${beside.name}` : names.length === 1 ? `Free ${names[0]}` : 'Free a friend'}</b>
          <small>{wait ? `You can set others free in ${wait} second${wait === 1 ? '' : 's'}` : beside ? `Free in ${toGo(thaw.done)}, or type their code`
            : names.length === 1 ? 'Find them, and type the code on their phone' : `${names.length > 3 ? `${names.length} friends` : listed(names)} are frozen`}</small>
        </span>
        <Icon name="chevron" size={20} turn={-90} />
      </button>
    </div>
  );
}

/** Takes the place of the ring for somebody frozen. A friend reads the code off it. */
function Frozen({ state, now }: { state: StateMsg; now: number }) {
  const thaw = useThaw(state, now);
  return (
    <section className="inside frozen" aria-label="You are frozen">
      <h2>Freeze!</h2>
      <p>Stay where you are and call for help. A friend types this code to free you.</p>
      <b className="tag-code" aria-label={`Code ${[...state.you.tag].join(' ')}`}>{state.you.tag}</b>
      {thaw && <>
        <p role="status"><b>Free in {toGo(thaw.done)}</b></p>
        <div className="caught-bar" role="progressbar" aria-label="Being set free" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(thaw.done * 100)}><i style={{ transform: `scaleX(${thaw.done})` }} /></div>
      </>}
    </section>
  );
}

/** For whoever was caught: the code for the one who did it, or who that was. */
function CaughtSheet({ state, onClose }: { state: StateMsg; onClose: () => void }) {
  const { you, players, game } = state;
  const words = catchWords(game.settings);
  const hunters = players.filter((p) => p.role === 'hunter');
  const [who, setWho] = useState(false);
  const say = (by: string) => {
    act({ t: 'caught', by });
    onClose();
  };
  return (
    <Sheet title={who ? `Who ${words.past} you?` : `Been ${words.past}?`} onClose={onClose} className="tag-sheet">
      {who ? (
        <ul className="claim-names">{hunters.map((p) => <li key={p.id}><button type="button" onClick={() => say(p.id)}><b>{p.name}</b></button></li>)}</ul>
      ) : <>
        <p className="aside">Show this to whoever {words.past} you.</p>
        <p className="tag-code">{you.tag}</p>
        <HoldButton className="slab" onHeld={() => (hunters.length === 1 ? say(hunters[0].id) : setWho(true))}>Or hold to say you are {words.past}</HoldButton>
      </>}
    </Sheet>
  );
}
