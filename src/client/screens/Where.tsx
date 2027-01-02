import { type Settings, mergeSettings } from '../../shared/settings';
import { canDraw } from '../map/can';
import { native, store } from '../platform';
import { act } from '../signal';
import { minutes } from '../ui/format';
import { Segmented, Stepper } from '../ui/kit';

/** What only holds for the people who are here now. */
const TODAY = ['teams', 'hunters', 'vip', 'powerups', 'captions', 'patchy'] as const;
/** How the host had it outdoors, in case they go back. */
let outdoors: Settings | null = null;

/** The next time indoors begins like this. */
export function rememberIndoors(s: Settings) {
  const kept: Partial<Settings> = { ...s };
  for (const key of TODAY) delete kept[key];
  store.set('indoors', kept);
}

/** With a map, or in a house without one. */
export function play(settings: Settings, indoors: boolean) {
  if (indoors === settings.indoors) return;
  if (indoors) outdoors = settings;
  const before = indoors ? store.get<Partial<Settings> | null>('indoors', null) : outdoors;
  act({ t: 'settings', patch: mergeSettings(settings, { ...before, indoors }) });
}

/** For the host. */
export function Where({ settings }: { settings: Settings }) {
  // Not for somebody who would have no map there.
  if (settings.indoors && !canDraw()) return <p className="aside">This {native ? 'app' : 'browser'} has no map, so you can only play indoors.</p>;
  return <Segmented label="Where you play" value={settings.indoors ? 'in' : 'out'} onChange={(to) => play(settings, to === 'in')}
    options={[{ value: 'out', label: 'Outdoors' }, { value: 'in', label: 'Indoors' }]} />;
}

const SWAPS = [0, 1, 2, 3, 4, 5, 7, 10, 15, 20, 30];

/** Sides change when nobody has been caught for a while. */
export function SwapStepper({ s, set }: { s: Settings; set: (patch: Partial<Settings>) => void }) {
  return <Stepper label="Sides change if nobody is caught for" value={s.swap} shown={s.swap ? minutes(s.swap) : 'Never'} steps={SWAPS} onChange={(swap) => set({ swap })} />;
}

export const whenSwaps = (s: Settings) => `If nobody is ${s.play === 'tag' ? 'tagged' : 'caught'} for ${minutes(s.swap)}, ${
  s.teams ? 'another team hunts.' : s.play === 'tag' ? 'somebody else is it.' : 'a hunter and a runner change places.'}`;
