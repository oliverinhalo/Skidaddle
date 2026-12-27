import { useEffect, useRef, useState } from 'react';
import type { StateMsg } from '../../shared/protocol';
import { useBack } from '../back';
import { type Seen, type Trouble, type Written, canWrite, readTags } from '../nfc';
import { iPhoneBrowser, isIOS, native, store } from '../platform';
import { appLink, closeTagPage, lastTag, newKey, plan, showsTag, tagIn, tagLink, takeOff, touched } from '../tags';
import { Wordmark } from '../ui/Wordmark';
import { Icon } from '../ui/icons';
import { Sheet, toast } from '../ui/kit';
import './tags.css';

/** What a phone that is in no game shows for a tag. */
export function TagPage({ tag }: { tag: string }) {
  useBack(closeTagPage);
  return (
    <main className="tag-page">
      <Wordmark />
      <section>
        <h2>This is a player’s tag</h2>
        <p>Skiddadle is hide and seek, all over town. Runners wear a tag like this one, and a hunter who touches it with a phone has caught them.</p>
        <p>This phone is not in a game. Join one, then touch the tag again.</p>
        {iPhoneBrowser && <p className="aside">Playing in the app? Open it there. Playing from an icon on your Home Screen? Tags cannot open that, so type the code on the runner’s screen instead.</p>}
      </section>
      <div className="tag-ways">
        {iPhoneBrowser && <a className="slab ink" href={appLink(tag)}>Open it in the app <Icon name="arrow" size={22} turn={90} /></a>}
        <button type="button" className="slab go" onClick={closeTagPage}>Join or start a game <Icon name="arrow" size={22} turn={90} /></button>
      </div>
    </main>
  );
}

/** One line, because most people have no tag. During a game it is only there for those who wear one. */
export function TagLine({ state }: { state: StateMsg }) {
  const { game, you, players } = state;
  const [open, setOpen] = useState(false);
  const wears = !!players.find((p) => p.id === you.id)?.wears;
  if (game.practice) return null;
  if (game.phase === 'hiding' || game.phase === 'active') {
    return wears ? <p className="aside tag-worn">You wear an NFC tag. {you.role === 'runner' ? 'A hunter who touches it with a phone has caught you.' : 'It only counts for runners.'}</p> : null;
  }
  return <>
    <button type="button" className="tag-line" onClick={() => setOpen(true)}>
      <span>NFC tag <span className="count">{wears ? 'You wear one' : 'None'}</span></span> <Icon name="chevron" turn={-90} />
    </button>
    {open && <TagSheet wears={wears} onClose={() => setOpen(false)} />}
  </>;
}

function TagSheet({ wears, onClose }: { wears: boolean; onClose: () => void }) {
  const [writes, setWrites] = useState<boolean | null>(null);
  const [setting, setSetting] = useState(false);
  useEffect(() => void canWrite().then(setWrites), []);
  useEffect(() => {
    showsTag(true);
    return () => showsTag(false);
  }, []);
  useEffect(() => {
    if (wears) setSetting(false);
  }, [wears]);
  const known = lastTag();
  if (wears) {
    return (
      <Sheet title="You wear a tag" onClose={onClose}>
        <p role="status">When you are a runner, a hunter who touches it with a phone has caught you. Wear it where a hand can reach it.</p>
        <button type="button" className="slab ink" onClick={takeOff}>Take it off</button>
      </Sheet>
    );
  }
  if (setting) return <SetUp onClose={onClose} />;
  return (
    <Sheet title="Wear an NFC tag" onClose={onClose}>
      <p role="status">With a sticker or a wristband that holds a tag, a hunter’s touch is proof of a catch, and nobody has to type a code.</p>
      {(writes || iPhoneBrowser || (native && isIOS)) && <p className="aside">Has yours been set up before? Hold it to this phone now.</p>}
      {writes === false && <ByHand />}
      {(known || writes) && (
        <div className="tag-ways">
          {known && <button type="button" className="slab ink" onClick={() => void touched(known)}>Wear your last tag again</button>}
          {writes && <button type="button" className="slab course" onClick={() => setSetting(true)}>Set up a tag <Icon name="arrow" size={22} turn={90} /></button>}
        </div>
      )}
    </Sheet>
  );
}

/** Kept until it is on a tag, because the app that writes it may push this page out of memory. */
function useKey(): string {
  const [key] = useState(() => store.get<string | null>('newTag', null) ?? newKey());
  useEffect(() => void store.set('newTag', key), []);
  return key;
}
const wear = (key: string) => {
  if (key === store.get('newTag', null)) store.set('newTag', null);
  void touched(key);
};

/** For phones that cannot write one from here. */
function ByHand() {
  const key = useKey();
  const [copied, setCopied] = useState(false);
  const link = tagLink(key);
  return (
    <div className="tag-link">
      <p>{isIOS ? 'iPhones cannot set one up from here.' : 'This phone cannot set one up from here.'} Put this link on a blank tag with any NFC writing app.</p>
      <b>{link.replace('https://', '')}</b>
      <div>
        <button type="button" className="button" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => toast('The link could not be copied. Type it instead.', 'warn'))}>
          {copied ? 'Copied' : 'Copy the link'}
        </button>
        <button type="button" className="button" onClick={() => wear(key)}>It is on my tag</button>
      </div>
    </div>
  );
}

const TROUBLE: Record<Trouble | Exclude<Written, 'done'>, string> = {
  off: 'NFC is off. Turn it on in your phone’s settings, then come back.',
  none: 'This phone has no NFC.',
  refused: 'This page is not allowed to use NFC. Allow it next to the address, then try again.',
  unreadable: 'That tag could not be read. Try another one.',
  gone: 'It moved away too soon. Hold it still.',
  locked: 'That tag is locked. Try another one.',
  small: 'That tag is too small for the link. Try another one.',
};

/** Waits for a tag to be held to the phone, and makes it theirs. */
function SetUp({ onClose }: { onClose: () => void }) {
  const key = useKey();
  const [trouble, setTrouble] = useState<string | null>(null);
  /** The tag with something else on it, and whether that may go. */
  const [other, setOther] = useState<{ id: string; agreed: boolean } | null>(null);
  const agreed = useRef<string | null>(null);
  agreed.current = other?.agreed ? other.id : null;

  useEffect(() => {
    let stop = () => {};
    let here = true;
    const seen = async (tag: Seen, write: (link: string) => Promise<Written>) => {
      const what = plan(tag, agreed.current);
      setTrouble(null);
      if (what === 'keep') return wear(tagIn(tag.link)!);
      if (what === 'ask') return setOther({ id: tag.id, agreed: false });
      if (tag.blank) setOther(null);
      const how = await write(tagLink(key));
      if (!here) return;
      if (how === 'done') wear(key);
      else setTrouble(TROUBLE[how]);
    };
    void readTags({ seen, trouble: (what) => here && setTrouble(TROUBLE[what]) }).then((done) => {
      if (here) stop = done;
      else done();
    });
    return () => {
      here = false;
      stop();
    };
  }, []);

  return (
    <Sheet title={other && !other.agreed ? 'Write over it?' : 'Hold it to your phone'} onClose={onClose}>
      {other && !other.agreed
        ? <p role="status">That tag has something else on it, and it would be lost.</p>
        : <p role="status">{other ? 'Hold the same tag there again.' : 'Put a blank tag flat against the back of your phone, near the top, and keep it there for a second.'}</p>}
      {trouble && <p className="problem" role="alert">{trouble}</p>}
      {other && !other.agreed && (
        <div className="tag-ways">
          <button type="button" className="slab ink" onClick={() => setOther(null)}>Use a different tag</button>
          <button type="button" className="slab course" onClick={() => setOther({ ...other, agreed: true })}>Write over it</button>
        </div>
      )}
    </Sheet>
  );
}
