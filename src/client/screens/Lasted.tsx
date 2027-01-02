import type { StateMsg } from '../../shared/protocol';
import type { Play } from '../../shared/settings';
import { type Lasted, together } from '../lasted';
import './indoors.css';

const TITLES: Record<Play, string> = {
  hide: 'How long each stayed free', freeze: 'How long each stayed free', tag: 'How long each was it', sardines: 'Who found them when',
};

/** One bar for each player. The name and the time say it all, and the bars let you compare. */
export function Bars({ bars, play, you }: { bars: Lasted[]; play: Play; you: StateMsg['you']['id'] }) {
  if (!bars.length) return null;
  return (
    <section>
      <h2>{TITLES[play]}</h2>
      <ol className="lasted">
        {together(bars, you).map((b, i) => (
          <li key={b.id} className={`${b.side} ${b.id === you ? 'mine' : ''}`} style={{ '--i': i } as React.CSSProperties}>
            <b>{b.id === you ? 'You' : b.name}</b><span>{b.words}</span>
            <i aria-hidden="true"><i style={{ width: `${b.share * 100}%` }} /></i>
          </li>
        ))}
      </ol>
    </section>
  );
}
