import { useEffect, useRef } from 'react';
import { native } from './platform';

/** What there is to go back from, with whatever is on top last. */
interface Step {
  go: () => void;
  /** Shows where it leads while a finger is still deciding, from 0 to 1. Null if it stays after all. */
  lean?: (by: number | null) => void;
}
const steps: Step[] = [];
const watchers = new Set<() => void>();

/** A browser only says that somebody goes back if there is a page of ours to go back to. Without one it leaves the site. */
export function holdPlace(path = location.pathname) {
  if (!native && !(history.state?.held && location.pathname === path)) history.pushState({ held: true }, '', path);
}

/** While this is on screen, going back does `go`. The Android button and gesture, and back in a browser, all end up here. */
export function useBack(go: () => void, on = true, lean?: Step['lean']) {
  const step = useRef<Step>({ go, lean });
  useEffect(() => {
    Object.assign(step.current, { go, lean });
  });
  useEffect(() => {
    if (!on) return;
    const mine = step.current;
    steps.push(mine);
    holdPlace();
    watchers.forEach((fn) => fn());
    return () => {
      steps.splice(steps.indexOf(mine), 1);
      watchers.forEach((fn) => fn());
    };
  }, [on]);
}

/** One step up. False when there is nothing left to go back from. */
export function goBack(): boolean {
  const top = steps.at(-1);
  top?.go();
  return !!top;
}

export const leanBack = (by: number | null) => steps.at(-1)?.lean?.(by);

/** Whether there is anything to go back from, now and whenever that changes. */
export function watchSteps(fn: (any: boolean) => void): () => void {
  const tell = () => fn(steps.length > 0);
  watchers.add(tell);
  tell();
  return () => void watchers.delete(tell);
}
