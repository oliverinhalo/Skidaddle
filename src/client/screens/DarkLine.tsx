import type { Settings } from '../../shared/settings';
import { type Zone, zoneCenter } from '../../shared/zone';
import { darkBetween } from '../sun';
import { useClock } from '../ui/format';
import { Icon } from '../ui/icons';

const FIVE = 5 * 60_000;

/** Says so when it gets dark before a game that starts now would be over. */
export function DarkLine({ settings: s, zone }: { settings: Settings; zone: Zone }) {
  const now = useClock(30_000);
  const dark = darkBetween(now, now + s.headStart * 1000 + s.duration * 60_000, zoneCenter(zone));
  if (!dark) return null;
  return (
    <div className="zone-card">
      <Icon name="moon" />
      <span>
        <b>Dark by {new Date(Math.ceil(dark / FIVE) * FIVE).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</b>
        <small>Before this game ends. Bring a light.</small>
      </span>
    </div>
  );
}
