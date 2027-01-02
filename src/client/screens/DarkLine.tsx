import type { Settings } from '../../shared/settings';
import { type Zone, zoneCenter } from '../../shared/zone';
import { darkBetween } from '../sun';
import { useClock } from '../ui/format';
import { Icon } from '../ui/icons';

const FIVE = 5 * 60_000;

/** Says so when it gets dark before a game would be over that starts now, or when it was planned for. */
export function DarkLine({ settings: s, zone, meetAt }: { settings: Settings; zone: Zone; meetAt: number }) {
  const now = Math.max(useClock(30_000), meetAt);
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
