import { type FormEvent, type SyntheticEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CODE_LENGTH, type GameInfo, NAME_LENGTH, cleanCode, isCode } from '../../shared/protocol';
import { ACCOUNT_TITLE, LEGAL_MENU, SITE_NAME } from '../../shared/vars';
import { type AppUpdate, dismissPermission, updateApp, useAppUpdate } from '../appUpdate';
import { canDraw } from '../map/can';
import { net, useNet } from '../net';
import { refreshAccount, useAccount } from '../account';
import { APK_URL, Shell, androidAppLink, appLink, iPhoneBrowser, isIOS, mayScan, native, shellCan, store, triedApp } from '../platform';
import { Wordmark } from '../ui/Wordmark';
import { aboutGame } from '../ui/format';
import { Icon } from '../ui/icons';
import { Colours, IconButton, QrCode, Sheet, toast, wide } from '../ui/kit';
import { useTheme } from '../ui/theme';
import { pastCount } from '../history';
import { readTally } from '../record';
import { type Scene, startChase } from './chase';
import { NoMap } from './NoMap';
import { PastGames } from './Record';
import { Scanner } from './Scan';
import { AccountSheet } from './Account';
import './home.css';

/** What the little game on the map is showing, for someone who has never played. */
const SCENES = ['Runners scatter. Hunters wait.', 'Pings show hunters where the runners are.', 'Then the zone closes in on everyone.'];
/** At a computer, where nobody can play. */
const desk = matchMedia('(min-width: 900px) and (min-height: 700px) and (hover: hover) and (pointer: fine)');
const useDesk = () => useSyncExternalStore((fn) => {
  desk.addEventListener('change', fn);
  return () => desk.removeEventListener('change', fn);
}, () => desk.matches);

export function Home() {
  const { code, link, bye } = useNet();
  const { account } = useAccount();
  const theme = useTheme();
  const canvas = useRef<HTMLCanvasElement>(null);
  const update = useAppUpdate();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [open, setOpen] = useState<'help' | 'start' | 'join' | 'iphone' | 'account' | 'more' | null>(
    () => (new URLSearchParams(location.search).has('payment') ? 'account' : null),
  );
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  /** Whoever wanted to start a game and first needs an account or a pass. It is made as soon as they have one. */
  const [wanted, setWanted] = useState<string | null>(null);
  const head = useRef<HTMLElement>(null);
  const card = useRef<HTMLElement>(null);
  const [scene, setScene] = useState<Scene>(0);
  const [isNew] = useState(() => !pastCount() && !readTally().games);
  const atDesk = useDesk();

  useEffect(() => startChase(canvas.current!, () => themeRef.current, () => {
    const [top, below] = [head.current!.getBoundingClientRect(), card.current!.getBoundingClientRect()];
    return wide.matches ? { left: below.right, top: 0, right: innerWidth, bottom: innerHeight } : { left: 0, top: top.bottom, right: innerWidth, bottom: below.top };
  }, [head.current!, card.current!], setScene), []);

  useEffect(() => {
    void refreshAccount().catch(() => {});
  }, []);

  const [unfinished, setUnfinished] = useState<string | null>(null);
  useEffect(() => {
    let here = true;
    if (!code) void net.unfinished().then((found) => here && setUnfinished(found));
    return () => {
      here = false;
    };
  }, [code]);

  const returning = !!code && link !== 'idle' && !!net.token(code);

  const make = async (name: string, practice: boolean) => {
    if (busy) return;
    setProblem('');
    setBusy(true);
    try {
      await net.create(name, practice);
    } catch (e) {
      if (e instanceof Error && (e.message.startsWith('Sign in to host') || e.message.startsWith('Buy a single-game'))) {
        setWanted(name);
        setOpen('account');
      } else setProblem(explain(e));
    }
    setBusy(false);
  };

  // Better now than after they have joined. It takes a moment, which the first picture does not wait for.
  const [blind, setBlind] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setBlind(!canDraw()), 300);
    return () => clearTimeout(id);
  }, []);

  const closeAccount = () => {
    setOpen(null);
    setWanted(null);
  };

  return (
    <main className="home">
      <div className="chase-box"><canvas ref={canvas} className="chase" aria-hidden="true" /></div>
      <div className="home-side">
        <header ref={head} className="home-head">
          <Wordmark />
          <p className="lede">Hide and seek, all over town.</p>
        </header>
        <section ref={card} className="home-card">
          {(bye || problem) && <div className="notice"><p role="alert">{problem || bye}</p>
            {bye && !problem && <IconButton icon="close" label="Dismiss" className="small" onClick={() => net.dismissBye()} />}
          </div>}
          {blind ? <NoMap /> : returning ? (
            <div className="rejoin">
              <p role="status">Getting you back into <b className="code">{code}</b></p>
              <button type="button" className="button" onClick={() => net.visit(null)}>Cancel</button>
            </div>
          ) : code ? <JoinForm key={code} code={code} /> : <>
            {update ? <UpdateLine update={update} /> : <LinksLine />}
            {isNew ? <p key={scene} className="home-scene" aria-hidden="true">{SCENES[scene]}</p> : <PastGames />}
            <div className="home-main">
              {unfinished && <button type="button" className="slab go back" onClick={() => net.visit(unfinished)}>Back to game {unfinished}</button>}
              <button type="button" className={`slab ${unfinished ? '' : 'go'}`} disabled={busy}
                onClick={() => (savedName() ? void make(savedName(), false) : setOpen('start'))}>
                {busy ? 'Making your game' : 'Start a game'}
              </button>
              <button type="button" className="slab" disabled={busy} onClick={() => setOpen('join')}>Join a game</button>
            </div>
            <nav className="home-links">
              <button type="button" className="text-button" disabled={busy} onClick={() => void make(savedName() || 'Player 1', true)}>Play against bots</button>
              <IconButton icon="person" label={account ? `Signed in as ${account.name}` : ACCOUNT_TITLE} onClick={() => setOpen('account')} />
              <IconButton icon="more" label="More" onClick={() => setOpen('more')} />
            </nav>
          </>}
        </section>
        {atDesk && !native && !code && (
          <aside className="home-phone">
            <QrCode text={location.origin} label={`QR code to open ${SITE_NAME} on your phone`} />
            <p><b>You play it on your phone</b> Scan this with the camera, and go outside.</p>
          </aside>
        )}
      </div>
      {open === 'help' && <Help onClose={() => setOpen(null)} />}
      {open === 'more' && <Sheet title="More" onClose={() => setOpen(null)}>
        <button type="button" className="menu-row" onClick={() => setOpen('help')}>How to play <Icon name="chevron" turn={-90} /></button>
        {iPhoneBrowser && <button type="button" className="menu-row" onClick={() => setOpen('iphone')}>iPhone app <Icon name="chevron" turn={-90} /></button>}
        {APK_URL && <>
          <a className="menu-row" href={androidAppLink()}>Open the Android app <Icon name="chevron" turn={-90} /></a>
          <a className="menu-row" href={APK_URL} download>Download the Android app <Icon name="save" /></a>
        </>}
        {LEGAL_MENU.map(({ href, label }) => (
          <a key={href} className="menu-row" href={href} target="_blank" rel="noopener noreferrer">{label}</a>
        ))}
        <Colours />
      </Sheet>}
      {open === 'iphone' && (
        <Sheet title="Put it on your iPhone" onClose={() => setOpen(null)}>
          <ol className="steps">
            <li><span><b>Tap Share</b> <Icon name="share" size={20} /> in Safari. If you cannot see it, look under the three dots.</span></li>
            <li><span><b>Choose Add to Home Screen.</b> You may need to scroll down.</span></li>
            <li><span><b>Open {SITE_NAME} from its new icon.</b> It fills the screen, like any other app.</span></li>
          </ol>
          <p className="aside">Keep the screen on during a game. iPhones stop a web page sharing your location when they lock.</p>
        </Sheet>
      )}
      {open === 'join' && <JoinSheet onClose={() => setOpen(null)} />}
      {open === 'account' && <AccountSheet hosting={wanted !== null} onClose={closeAccount} onReady={() => {
        const name = wanted;
        closeAccount();
        if (name !== null) void make(name, false);
        else if (savedName()) void make(savedName(), false);
        else setOpen('start');
      }} />}
      {open === 'start' && (
        <Sheet title="Start a game" onClose={() => setOpen(null)}>
          <NameForm action="Make the game" onDone={(name) => { setOpen(null); void make(name, false); }} />
        </Sheet>
      )}
    </main>
  );
}

/** Android app only: a newer version of the app itself is out. */
function UpdateLine({ update }: { update: AppUpdate }) {
  if (update.step === 'byHand') {
    return (
      <a className="update-line" href={update.url} target="_blank" rel="noreferrer">
        <span><b>Get the new app</b><small>Do this once. After that it updates itself.</small></span>
        <Icon name="save" size={22} />
      </a>
    );
  }
  if (update.step === 'getting' || update.step === 'installing') {
    return (
      <div className="update-line">
        <span><b>{update.step === 'getting' ? `Getting the update, ${update.percent}%` : 'Installing the update'}</b>
          <small>The app will close. Open it again to play.</small></span>
        <i role="progressbar" aria-label="Update" aria-valuenow={update.step === 'getting' ? update.percent : 100}
          style={{ transform: `scaleX(${update.step === 'getting' ? update.percent / 100 : 1})` }} />
      </div>
    );
  }
  return <>
    <button type="button" className="update-line" onClick={() => updateApp()}>
      <span><b>Update the app</b><small>{update.step === 'ready' && update.quiet ? 'Or leave it, and it updates when you put the app away.' : 'It takes a few seconds.'}</small></span>
      <Icon name="save" size={22} />
    </button>
    {update.step === 'permission' && (
      <Sheet title="Let it update itself" onClose={dismissPermission}>
        <ol className="steps">
          <li><span><b>Switch on Allow from this source</b> on the page that opens next.</span></li>
          <li><span><b>Come back here.</b> The update starts by itself.</span></li>
        </ol>
        <p className="aside">You only do this once.</p>
        <button type="button" className="slab go" onClick={() => updateApp(true)}>Open that page</button>
      </Sheet>
    )}
  </>;
}

/** Newer Androids check with the website before links may open here. That takes a moment after the app is installed. */
const PATIENCE = 10 * 60_000;

/** Android app only: links to a game, and the code to scan, open a browser. One look at the settings, and it is not brought up again. */
function LinksLine() {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    if (!shellCan('links') || store.get('links.asked', false)) return;
    void Shell.links().then(({ open }) => {
      const since = store.get<number | null>('links.shut', null);
      if (open !== (since === null)) store.set('links.shut', open ? null : Date.now());
      setShut(!open && since !== null && Date.now() - since > PATIENCE);
    }).catch(() => {});
  }, []);
  if (!shut) return null;
  return (
    <button type="button" className="update-line" onClick={() => {
      store.set('links.asked', true);
      Shell.allowLinks().then(({ open }) => {
        setShut(false);
        if (open) toast('Links to a game open here now.');
      }, () => toast(`Your phone could not open that. Look for ${SITE_NAME} in its settings, under Open by default.`, 'warn'));
    }}>
      <span><b>Open links to a game here</b><small>They open your browser now. Switch on Open supported links.</small></span>
      <Icon name="chevron" turn={-90} />
    </button>
  );
}

/** In a browser, for whoever scanned a code or tapped a link and has the app. */
function AppLine({ code }: { code: string }) {
  const link = appLink(code);
  if (!link) return null;
  // Android came back here, because there was no app to open.
  if (triedApp) {
    return APK_URL && (
      <a className="update-line" href={APK_URL}>
        <span><b>Get the Android app</b><small>It is not on this phone yet. Or play right here.</small></span>
        <Icon name="save" size={22} />
      </a>
    );
  }
  return (
    <a className="update-line" href={link}>
      <span><b>Open in the app</b><small>{isIOS ? 'If you have it on this iPhone.' : 'If you have it. It keeps going with the screen off.'}</small></span>
      <Icon name="chevron" turn={-90} />
    </a>
  );
}

const explain = (e: unknown) =>
  e instanceof TypeError ? 'Could not reach the server. Check your signal.' : (e as Error).message;

export function NameForm({ action, onDone }: { action: string; onDone: (name: string) => void }) {
  const [name, setName] = useState(savedName);
  const [problem, setProblem] = useState('');
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!name.trim()) return setProblem('Add your name so people know who you are.');
      store.set('name', name.trim());
      onDone(name.trim());
    }}>
      <NameField value={name} onChange={setName} autoFocus />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="slab go">{action}</button>
    </form>
  );
}

function NameField({ value, onChange, autoFocus }: { value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="field">
      <span>Your name</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} maxLength={NAME_LENGTH} autoFocus={autoFocus}
        autoComplete="nickname" autoCapitalize="words" enterKeyHint="done" placeholder="What friends call you" />
    </label>
  );
}

const savedName = () => store.get('name', '');

function JoinForm({ code }: { code: string }) {
  const { link } = useNet();
  const [name, setName] = useState(savedName);
  const [problem, setProblem] = useState('');
  const [game, setGame] = useState<GameInfo | null>(null);
  useEffect(() => {
    net.find(code).then(
      (found) => {
        setGame(found);
        if (!found) setProblem(`There is no game with the code ${code}. Check it with the host.`);
      },
      (error) => setProblem(explain(error)),
    );
  }, [code]);
  const join = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return setProblem('Add your name so people know who you are.');
    store.set('name', name.trim());
    setProblem('');
    net.join(name);
  };
  return (
    <form className="home-join" onSubmit={join}>
      <AppLine code={code} />
      <div className="joining">
        <p>{game?.host ? `${game.host}’s game` : 'You are joining'}</p>
        <b className="code">{code}</b>
        {/* It has its place before the answer comes, so that the code and the map do not jump. */}
        <small>{game ? aboutGame(game) : '\u00A0'}</small>
      </div>
      <NameField value={name} onChange={setName} autoFocus={!name} />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button className="slab go" disabled={link !== 'idle'}>{link === 'idle' ? 'Join game' : 'Joining'}</button>
      <button type="button" className="text-button other-code" onClick={() => net.visit(null)}>Use a different code</button>
    </form>
  );
}

const canPaste = !!navigator.clipboard?.readText;

function JoinSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(savedName);
  /** As the keyboard has it. Some build up a word before they hand it over, and lose their place if it is changed meanwhile. */
  const [typed, setTyped] = useState('');
  const code = cleanCode(typed);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const [scanning, setScanning] = useState(false);
  const [game, setGame] = useState<GameInfo | null>(null);
  const nobody = `There is no game with the code ${code}. Check it with the host.`;

  // Better to hear that a code is wrong now than after a name as well. Without signal it waits until they join.
  useEffect(() => {
    setGame(null);
    if (!isCode(code)) return;
    let here = true;
    net.find(code).then((found) => {
      if (!here) return;
      setGame(found);
      if (!found) setProblem(nobody);
    }, () => {});
    return () => void (here = false);
  }, [code]);
  const wrong = `Codes have ${CODE_LENGTH} letters and no vowels.`;
  const take = (text: string, building = false) => {
    const next = cleanCode(text);
    setTyped(building ? text : next);
    // Said again by whoever finds it out, if it still holds.
    if (next !== code) setProblem(next.length === CODE_LENGTH && !isCode(next) ? wrong : '');
  };
  /** Its own cursor cannot be seen, so it is always where the next letter shows. */
  const toEnd = ({ currentTarget: it }: SyntheticEvent<HTMLInputElement>) => {
    const end = it.value.length;
    if (it.selectionStart !== end) it.setSelectionRange(end, end);
  };
  const toName = () => form.current!.querySelector<HTMLInputElement>('.field input')!.focus();

  const join = async (e: FormEvent) => {
    e.preventDefault();
    if (!isCode(code)) return setProblem(wrong);
    if (!name.trim()) {
      toName();
      return setProblem('Add your name so people know who you are.');
    }
    store.set('name', name.trim());
    setProblem('');
    setBusy(true);
    try {
      if (!(await net.find(code))) throw new Error(nobody);
      net.visit(code);
      if (!net.token(code)) net.join(name);
    } catch (err) {
      setProblem(explain(err));
    }
    setBusy(false);
  };

  if (scanning) {
    return (
      <Sheet title="Scan the code" onClose={onClose}>
        <Scanner onCode={(code) => { onClose(); net.visit(code); }} />
        <button type="button" className="button" onClick={() => setScanning(false)}>Type it instead</button>
      </Sheet>
    );
  }
  return (
    <Sheet title="What is the code?" onClose={onClose}>
      <form ref={form} onSubmit={join}>
        <label className="cells">
          <input value={typed} onChange={(e) => take(e.target.value, (e.nativeEvent as InputEvent).isComposing)}
            onCompositionEnd={(e) => take(e.currentTarget.value)}
            onSelect={toEnd} onKeyDown={(e) => {
              toEnd(e);
              if (e.key !== 'Enter' || !isCode(code) || name.trim()) return;
              e.preventDefault();
              toName();
            }}
            aria-label="Game code" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
            inputMode="text" enterKeyHint="next"
            // Room for a whole pasted link; cleanCode finds the code in it.
            maxLength={200} />
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <i key={i} className={i === Math.min(code.length, CODE_LENGTH - 1) ? 'here' : code[i] ? 'full' : ''}>{code[i]}</i>
          ))}
        </label>
        {/* Always there, so that nothing jumps when the answer comes. */}
        <p className={problem ? 'problem' : 'aside'} role={problem ? 'alert' : 'status'}>
          {problem || (game ? [game.host && `${game.host}’s game`, aboutGame(game)].filter(Boolean).join(', ') : `The host sees it at the top of their screen.`)}
        </p>
        <div className="code-ways">
          {canPaste && <button type="button" className="button" onClick={() => navigator.clipboard.readText().then((text) => {
            if (cleanCode(text)) take(text);
            else setProblem('There is no code to paste. Copy the link you were sent first.');
          }, () => {})}><Icon name="copy" /> Paste</button>}
          {mayScan && <button type="button" className="button" onClick={() => setScanning(true)}><Icon name="qr" /> Scan it instead</button>}
        </div>
        <NameField value={name} onChange={setName} />
        <button className="slab go" disabled={busy}>Join</button>
      </form>
    </Sheet>
  );
}

function Help({ onClose }: { onClose: () => void }) {
  return (
    <Sheet title="How to play" onClose={onClose}>
      <ol className="steps">
        <li><span><b>Gather.</b> One person starts a game and shares the code. Everyone else joins on their phone.</span></li>
        <li><span><b>Draw the zone.</b> The host marks where you can play: a circle, or any shape they tap out.</span></li>
        <li><span><b>Scatter.</b> Runners get a head start. Hunters wait.</span></li>
        <li><span><b>Hunt.</b> Every few minutes a ping shows hunters where each runner is at that moment. Runners see the hunters live.</span></li>
        <li><span><b>Close in.</b> The zone keeps shrinking. Stay outside too long and hunters see you live.</span></li>
        <li><span><b>Grab supply drops.</b> They land in the zone, and the first player there gets a power-up.</span></li>
        <li><span><b>Stick together.</b> Hold the button to talk to your side, or write if you need to keep quiet. The other side gets none of it.</span></li>
        <li><span><b>Follow the compass.</b> It points to the nearest player or objective, and turns with your phone.</span></li>
        <li><span><b>Catch.</b> Touch a runner, then tap their name and your phones settle it, or type the 4 digits on their screen. If anyone is still free when time is up, the runners win.</span></li>
        <li><span><b>Mix it up.</b> The host can add objectives for the runners to reach in time, give the hunters only a compass to go by, let runners set caught friends free, or make one runner the VIP that the rest protect.</span></li>
      </ol>
      {!native && (
        <p className="aside">
          {isIOS
            ? 'Keep the screen on during a game. iPhones stop a web page sharing your location when they lock.'
            : 'Keep this page open with the screen on during a game. Browsers stop sharing your location when the phone locks. The Android app keeps going in your pocket.'}
        </p>
      )}
      <p className="aside">Look up when you cross roads, and stay off private land.</p>
    </Sheet>
  );
}
