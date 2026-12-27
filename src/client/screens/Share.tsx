import { useEffect, useRef, useState } from 'react';
import type { Replay, StateMsg } from '../../shared/protocol';
import { shareFile, waysOut } from '../platform';
import { Icon } from '../ui/icons';
import { Segmented, Sheet, toast } from '../ui/kit';
import { CLIP_LENGTH, clipTypes, recordClip } from './clip';
import { drawPoster } from './poster';

type Kind = 'video' | 'picture';

const nameOf = (type: string) => `skiddadle.${type.split(/[/;]/)[1]}`;

/** What this phone says it can record and also send. */
const clipsHere = () => clipTypes().filter((type) => waysOut(new File([], nameOf(type), { type: type.split(';')[0] })));

/** The game to send round, as a video of the chase or as one picture of all of it. */
export function ShareSheet({ state, replay, onClose }: { state: StateMsg; replay: Replay; onClose: () => void }) {
  const [types] = useState(clipsHere);
  // Whoever asked for less motion starts with the one that keeps still.
  const [kind, setKind] = useState<Kind>(types.length && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'video' : 'picture');
  /** Made once, and kept until the sheet closes. */
  const [made, setMade] = useState<Partial<Record<Kind, File>>>({});
  const keep = (file: File) => setMade((was) => ({ ...was, [kind]: file }));
  const file = made[kind];
  const failed = () => {
    toast(`Could not make the ${kind}.`, 'warn');
    if (kind === 'video') setKind('picture');
    else onClose();
  };
  return (
    <Sheet title="The whole chase" onClose={onClose} className="poster-sheet">
      {types.length > 0 && <Segmented label="What to share" value={kind} onChange={setKind} options={[{ value: 'video', label: 'Video' }, { value: 'picture', label: 'Picture' }]} />}
      {file ? <Made key={kind} kind={kind} file={file} />
        : kind === 'video' ? <Recording types={types} state={state} replay={replay} onDone={keep} onFail={failed} />
        : <Drawing state={state} replay={replay} onDone={keep} onFail={failed} />}
    </Sheet>
  );
}

const HOW = 'It shows the shape of the game, with no streets or place names.';

function Drawing({ state, replay, onDone, onFail }: { state: StateMsg; replay: Replay; onDone: (file: File) => void; onFail: () => void }) {
  useEffect(() => {
    let live = true;
    drawPoster(state, replay).then((blob) => {
      if (!live) return;
      if (blob) onDone(new File([blob], nameOf(blob.type), { type: blob.type }));
      else onFail();
    }, () => live && onFail());
    return () => void (live = false);
  }, []);
  return <div className="poster" />;
}

/** It plays while it is being recorded, so nobody has to look at a bar filling up. */
function Recording({ types, state, replay, onDone, onFail }: {
  types: string[]; state: StateMsg; replay: Replay; onDone: (file: File) => void; onFail: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [left, setLeft] = useState(Math.ceil(CLIP_LENGTH / 1000));
  useEffect(() => {
    const stop = new AbortController();
    recordClip(canvas.current!, types, state, replay, { signal: stop.signal, onTime: (into) => setLeft(Math.max(1, Math.ceil((CLIP_LENGTH - into) / 1000))) })
      .then((blob) => {
        if (stop.signal.aborted) return;
        if (blob) onDone(new File([blob], nameOf(blob.type), { type: blob.type }));
        else onFail();
      }, () => stop.signal.aborted || onFail());
    return () => stop.abort();
  }, []);
  return <>
    <canvas ref={canvas} className="poster" role="img" aria-label="The chase, from start to finish" />
    <p className="aside">{HOW}</p>
    <button type="button" className="slab go" disabled>Ready in {left} s</button>
  </>;
}

/** Nothing at all. Without it, Android's web view puts a large grey picture of its own there until the video plays. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

function Made({ kind, file }: { kind: Kind; file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  const [how] = useState(() => waysOut(file));
  if (!url) return <div className="poster" />;
  return <>
    {kind === 'video' ? <video className="poster" src={url} poster={BLANK} autoPlay loop muted playsInline aria-label="Video of the chase" />
      : <img className="poster" src={url} alt="Poster showing who won and everyone's route" />}
    <p className="aside">{HOW}</p>
    {how === 'share' ? (
      <button type="button" className="slab go" onClick={() => shareFile(file).catch((e: Error) => {
        // Closing the list of apps is not a problem.
        if (e.name !== 'AbortError') toast('Your phone could not share it.', 'warn');
      })}>Share <Icon name="share" size={22} /></button>
    ) : how === 'save' ? (
      <a className="slab go" href={url} download={file.name}>Save the {kind} <Icon name="arrow" size={22} turn={180} /></a>
    ) : <p className="aside">Take a screenshot to share it from this app.</p>}
  </>;
}
