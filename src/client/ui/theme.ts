import { useSyncExternalStore } from 'react';
import type { Theme } from '../map/style';
import { native, store } from '../platform';

const dark = matchMedia('(prefers-color-scheme: dark)');
let choice = store.get<Theme | null>('theme', null);
/** Whether it is dark where the game is. */
let outside = false;
/** Hiding in a house, where a bright screen in a cupboard gives somebody away at any time of day. */
let hidden = false;
const subs = new Set<() => void>();

const current = (): Theme => hidden ? 'night' : choice ?? (dark.matches || outside ? 'night' : 'day');

/** What the clock and battery sit on in the apps, when it is not the plain background. */
let under: 'light' | 'dark' | null = null;
export function statusBarOn(shade: typeof under) {
  under = shade;
  paintStatusBar();
}
function paintStatusBar() {
  if (!native) return;
  const dark = under ? under === 'dark' : current() === 'night';
  void import('@capacitor/status-bar').then(({ StatusBar, Style }) =>
    StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }),
  ).catch(() => {});
}

function apply() {
  const root = document.documentElement;
  if (root.dataset.theme && root.dataset.theme !== current()) {
    // All of it at once. Left to fade at its own pace, each part would show the old colours next to the new ones.
    root.classList.add('recolours');
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('recolours')));
  }
  root.dataset.theme = current();
  paintStatusBar();
  subs.forEach((fn) => fn());
}
dark.addEventListener('change', apply);
apply();

/** A bright screen gives a runner away in the dark. Says whether this changed the colours, which it never does for someone who chose them. */
export function darkOutside(now: boolean): boolean {
  const was = current();
  outside = now;
  if (current() === was) return false;
  apply();
  return true;
}

/** Night colours whatever somebody chose, for as long as they hide. */
export function keepDark(on: boolean) {
  hidden = on;
  apply();
}

export type Choice = Theme | 'auto';
export function setTheme(to: Choice) {
  choice = to === 'auto' ? null : to;
  store.set('theme', choice);
  apply();
}

const follow = (fn: () => void) => {
  subs.add(fn);
  return () => void subs.delete(fn);
};
export const useTheme = () => useSyncExternalStore(follow, current);
export const useKeptDark = () => useSyncExternalStore(follow, () => hidden);
export const useThemeChoice = () => useSyncExternalStore(follow, (): Choice => choice ?? 'auto');
