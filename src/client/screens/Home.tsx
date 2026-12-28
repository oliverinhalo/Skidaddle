import { type FormEvent, useEffect, useRef, useState } from 'react';
import { CODE_LENGTH, type GameInfo, NAME_LENGTH, cleanCode, isCode } from '../../shared/protocol';
import { type AppUpdate, dismissPermission, updateApp, useAppUpdate } from '../appUpdate';
import { canDraw } from '../map/can';
import { net, useNet } from '../net';
import { APK_URL, SERVER, Shell, androidAppLink, appLink, iPhoneBrowser, isIOS, mayScan, native, shellCan, store, triedApp } from '../platform';
import { Wordmark } from '../ui/Wordmark';
import { aboutGame } from '../ui/format';
import { Icon } from '../ui/icons';
import { IconButton, Sheet, toast } from '../ui/kit';
import { toggleTheme, useTheme } from '../ui/theme';
import { startChase } from './chase';
import { NoMap } from './NoMap';
import { PastGames } from './Record';
import { Scanner } from './Scan';
import { AccountSheet } from './Account';

export function Home() {
  const { code, link, bye } = useNet();
  const theme = useTheme();
  const canvas = useRef<HTMLCanvasElement>(null);
  const update = useAppUpdate();
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const [open, setOpen] = useState<'help' | 'start' | 'join' | 'iphone' | 'account' | 'more' | null>(
    () => new URLSearchParams(location.search).get('payment') === 'complete' ? 'account' : null,
  );
  const [accountName, setAccountName] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => startChase(canvas.current!, () => themeRef.current), []);

  useEffect(() => {
    let here = true;
    void fetch(`${SERVER}/api/auth/me`, { credentials: 'same-origin' })
      .then((response) => response.ok ? response.json() as Promise<{ name?: string } | null> : null)
      .then((account) => { if (here) setAccountName(account?.name ?? ''); })
      .catch(() => { if (here) setAccountName(''); });
    return () => { here = false; };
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
    setProblem('');
    setBusy(true);
    try {
      await net.create(name, practice);
    } catch (e) {
      setProblem(explain(e));
      if (e instanceof Error && (e.message.startsWith('Sign in to host') || e.message.startsWith('Buy a single-game'))) {
        setOpen('account');
      }
    }
    setBusy(false);
  };

  // Better now than after they have joined. It takes a moment, which the first picture does not wait for.
  const [blind, setBlind] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setBlind(!canDraw()), 300);
    return () => clearTimeout(id);
  }, []);

  return (
    <main className="home">
      <header className="home-head">
        <Wordmark />
        <p className="lede">Hide and seek, all over town.</p>
        <IconButton icon={theme === 'night' ? 'sun' : 'moon'} label={theme === 'night' ? 'Day colours' : 'Night colours'} onClick={toggleTheme} />
      </header>
      <div className="chase-box"><canvas ref={canvas} className="chase" aria-hidden="true" /></div>
      <section className="home-foot">
        {(bye || problem) && <p className="notice" role="alert">{problem || bye}</p>}
        {blind ? <NoMap /> : returning ? (
          <div className="rejoin">
            <p role="status">Getting you back into <b className="code">{code}</b></p>
            <button type="button" className="text-button" onClick={() => net.visit(null)}>Cancel</button>
          </div>
        ) : code ? <JoinForm key={code} code={code} /> : <>
          <PastGames />
          {update ? <UpdateLine update={update} /> : <LinksLine />}
          <div className="slabs">
            {unfinished && (
              <button type="button" className="slab back" onClick={() => net.visit(unfinished)}>
                Back to game {unfinished} <Icon name="arrow" size={22} turn={90} />
              </button>
            )}
            <button type="button" className="slab go" disabled={busy}
              onClick={() => (savedName() ? void make(savedName(), false) : setOpen('start'))}>
              {busy ? 'Making your game' : 'Start a game'} <Icon name="arrow" size={22} turn={90} />
            </button>
            <button type="button" className="slab ink" disabled={busy} onClick={() => setOpen('join')}>
              Join a game <Icon name="arrow" size={22} turn={90} />
            </button>
          </div>
          <nav className="home-links">
            <button type="button" className="text-button" disabled={busy} onClick={() => make(savedName() || 'Player 1', true)}>Play against bots</button>
            <button type="button" className="text-button" onClick={() => setOpen('account')}>
              {accountName ? `Signed in as ${accountName}` : 'Accounts & scores'}
            </button>
            <button type="button" className="text-button" onClick={() => setOpen('more')}>More</button>
          </nav>
        </>}
      </section>
      {open === 'help' && <Help onClose={() => setOpen(null)} />}
      {open === 'more' && <Sheet title="More" onClose={() => setOpen(null)}>
        <button type="button" className="menu-row" onClick={() => setOpen('help')}>How to play <Icon name="chevron" turn={-90} /></button>
        {iPhoneBrowser && <button type="button" className="menu-row" onClick={() => setOpen('iphone')}>iPhone app <Icon name="chevron" turn={-90} /></button>}
        {APK_URL && <a className="menu-row" href={androidAppLink(APK_URL)}>Open or get the Android app <Icon name="arrow" turn={180} /></a>}
        <a className="menu-row" href="/terms.html" target="_blank" rel="noopener noreferrer">Terms of Service</a>
        <a className="menu-row" href="/privacy.html" target="_blank" rel="noopener noreferrer">Privacy Policy</a>
        <a className="menu-row" href="/refunds.html" target="_blank" rel="noopener noreferrer">Refund & Virtual Goods Policy</a>
      </Sheet>}
      {open === 'iphone' && (
        <Sheet title="Put it on your iPhone" onClose={() => setOpen(null)}>
          <ol className="steps">
            <li><span><b>Tap Share</b> <Icon name="share" size={20} /> in Safari. If you cannot see it, look under the three dots.</span></li>
            <li><span><b>Choose Add to Home Screen.</b> You may need to scroll down.</span></li>
            <li><span><b>Open Skiddadle from its new icon.</b> It fills the screen, like any other app.</span></li>
          </ol>
          <p className="aside">Keep the screen on during a game. iPhones stop a web page sharing your location when they lock.</p>
        </Sheet>
      )}
      {open === 'join' && <JoinSheet onClose={() => setOpen(null)} />}
      {open === 'account' && <AccountSheet onClose={() => setOpen(null)} onAccountChange={(account) => setAccountName(account?.name ?? '')} />}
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
        <Icon name="arrow" size={22} turn={180} />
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
      <Icon name="arrow" size={22} turn={180} />
    </button>
    {update.step === 'permission' && (
      <Sheet title="Let it update itself" onClose={dismissPermission}>
        <ol className="steps">
          <li><span><b>Switch on Allow from this source</b> on the page that opens next.</span></li>
          <li><span><b>Come back here.</b> The update starts by itself.</span></li>
        </ol>
        <p className="aside">You only do this once.</p>
        <button type="button" className="slab go" onClick={() => updateApp(true)}>Open that page <Icon name="arrow" size={22} turn={90} /></button>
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
      }, () => toast('Your phone could not open that. Look for Skiddadle in its settings, under Open by default.', 'warn'));
    }}>
      <span><b>Open links to a game here</b><small>They open your browser now. Switch on Open supported links.</small></span>
      <Icon name="arrow" size={22} turn={90} />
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
        <Icon name="arrow" size={22} turn={180} />
      </a>
    );
  }
  return (
    <a className="update-line" href={link}>
      <span><b>Open in the app</b><small>{isIOS ? 'If you have it on this iPhone.' : 'If you have it. It keeps going with the screen off.'}</small></span>
      <Icon name="arrow" size={22} turn={90} />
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
      <button className="slab go">{action} <Icon name="arrow" size={22} turn={90} /></button>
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
      () => {},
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
    <form onSubmit={join}>
      <AppLine code={code} />
      <div className="home-join">
        <div className="joining">
          <p>{game?.host ? `${game.host}’s game` : 'You are joining'}</p>
          <b className="code">{code}</b>
          {/* It has its place before the answer comes, so that the code and the map do not jump. */}
          <small>{game ? aboutGame(game) : '\u00A0'}</small>
        </div>
        <NameField value={name} onChange={setName} autoFocus={!name} />
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
      <button className="slab go" disabled={link !== 'idle'}>{link === 'idle' ? 'Join game' : 'Joining'} <Icon name="arrow" size={22} turn={90} /></button>
      <nav className="home-links">
        <button type="button" className="text-button" onClick={() => net.visit(null)}>Use a different code</button>
      </nav>
    </form>
  );
}

function JoinSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(savedName);
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);

  const join = async (e: FormEvent) => {
    e.preventDefault();
    if (!isCode(code)) return setProblem(`Codes have ${CODE_LENGTH} letters and no vowels.`);
    if (!name.trim()) return setProblem('Add your name so people know who you are.');
    store.set('name', name.trim());
    setProblem('');
    setBusy(true);
    try {
      if (!(await net.find(code))) throw new Error(`There is no game with the code ${code}.`);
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
      <form onSubmit={join}>
        <label className="cells">
          <input value={code} onChange={(e) => { setCode(cleanCode(e.target.value)); setProblem(''); }}
            aria-label="Game code" autoFocus autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false}
            inputMode="text" enterKeyHint="next"
            // Room for a whole pasted link; cleanCode finds the code in it.
            maxLength={200} />
          {Array.from({ length: CODE_LENGTH }, (_, i) => (
            <i key={i} className={i === Math.min(code.length, CODE_LENGTH - 1) ? 'next' : code[i] ? 'full' : ''}>{code[i]}</i>
          ))}
        </label>
        {mayScan && <button type="button" className="button" onClick={() => setScanning(true)}><Icon name="qr" /> Scan it instead</button>}
        <NameField value={name} onChange={setName} />
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="slab go" disabled={busy}>Join <Icon name="arrow" size={22} turn={90} /></button>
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
