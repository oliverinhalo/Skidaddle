import { useEffect, useState } from 'react';
import type { ClientMsg } from '../../shared/protocol';
import { type Settings, mergeSettings } from '../../shared/settings';
import { net, useNet } from '../net';

/** Longer than a poor signal usually takes to answer. */
const HOLD = 3000;

/**
 * The game's settings, with this phone's own changes in them at once. Buttons that step up and down go on from
 * what they show, so without this a second quick tap would start again from the old number.
 */
export function useSettings(said: Settings): [Settings, (patch: Partial<Settings>) => void] {
  const [held, setHeld] = useState<Partial<Settings> | null>(null);
  useEffect(() => {
    if (!held) return;
    // After this, whatever the server says is right.
    const timer = setTimeout(() => setHeld(null), HOLD);
    return () => clearTimeout(timer);
  }, [held]);
  // With no signal it takes longer than that, and then it is still what they chose.
  const waiting = useNet().unsent.find((u) => u.m.t === 'settings')?.m as Extract<ClientMsg, { t: 'settings' }> | undefined;
  return [held || waiting ? mergeSettings(said, { ...waiting?.patch, ...held }) : said, (patch) => {
    setHeld((was) => ({ ...was, ...patch }));
    net.send({ t: 'settings', patch });
  }];
}
