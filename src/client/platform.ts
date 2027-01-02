import { Capacitor, CapacitorHttp, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import type { LatLng } from '../shared/geo';
import { SITE_NAME } from '../shared/vars';

export const native = Capacitor.isNativePlatform();
export const isIOS =
  Capacitor.getPlatform() === 'ios' ||
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** The apps open the live site too, so this is always the game's own server. */
export const SERVER = location.origin;

/** Where the newest Android app is. Set by the Ship workflow. */
export const LATEST_APK = (import.meta.env.VITE_APK_URL as string | undefined) || null;
/** Offered only where it can be installed. */
export const APK_URL = !native && /Android/.test(navigator.userAgent) ? LATEST_APK : null;

export interface BackgroundUse {
  allowed: boolean;
  restricted: boolean;
  /** Whether the location service is running, which keeps the game going out of sight. */
  kept?: boolean;
}

/** The Android app's own abilities, in ShellPlugin.java. */
export interface ShellPlugin {
  /** `back` is whether Android shows where back leads while the finger is still on its way. Apps from before that do not say. */
  about(): Promise<{ version: number; shell: string; allowed: boolean; quiet: boolean; back?: boolean }>;
  /** Such as #0e0e0e, for behind the clock. In older versions of Android's browser the page does not reach that far. */
  paint(o: { colour: string }): Promise<void>;
  allow(): Promise<{ allowed: boolean }>;
  download(o: { url: string; version: number }): Promise<void>;
  install(o: { version: number }): Promise<void>;
  /** `strength` is from 0 to 1. Apps from before it existed buzz at their strongest. */
  buzz(o: { pattern: number[]; strength?: number }): Promise<void>;
  /** Lights up the screen and, unless told not to, sounds a siren as loud as the phone's alarm clock. */
  alarm(o: { sound: boolean }): Promise<void>;
  /** Keeps the screen and the phone from going to sleep, and the game on top of the lock screen. */
  awake(o: { on: boolean }): Promise<void>;
  /** No text means stop talking. */
  speak(o: { text: string; now: boolean }): Promise<void>;
  /** Whether Android lets the app run for as long as it likes, and whether the person has turned that off altogether. */
  background(): Promise<BackgroundUse>;
  /** Asks them, or opens the settings where it was turned off. */
  allowBackground(): Promise<BackgroundUse>;
  /** Whether links to a game open in the app. */
  links(): Promise<{ open: boolean }>;
  /** Opens the settings where that can be changed. */
  allowLinks(): Promise<{ open: boolean }>;
  /** How far up the volume is, from 0 to 1. */
  volume(): Promise<{ level: number }>;
  /** Loud enough to hear outdoors, and never down. Do Not Disturb can forbid it. */
  turnUp(): Promise<{ level: number }>;
  /** Hands a file to another app, for the person to pick. `data` is in base64. */
  share(o: { name: string; type: string; data: string }): Promise<void>;
  addListener(event: 'progress', fn: (e: { percent: number }) => void): Promise<PluginListenerHandle>;
}
export const Shell = registerPlugin<ShellPlugin>('Shell');
/** Apps installed before it existed do not have it. */
export const hasShell = native && Capacitor.isPluginAvailable('Shell');
/** Whether the installed app is new enough to have a given ability. */
const can = (plugin: string, what: string): boolean => {
  const { PluginHeaders } = Capacitor as { PluginHeaders?: { name: string; methods: { name: string }[] }[] };
  return native && !!PluginHeaders?.find((p) => p.name === plugin)?.methods.some((m) => m.name === what);
};
export const appCan = (what: string): boolean => can('App', what);
export const shellCan = (what: keyof ShellPlugin): boolean => can('Shell', what);

/** What someone sees of the game while the app is not in front. */
export interface LiveView {
  side: 'hunter' | 'runner' | 'out';
  /** The big words, such as "Hunter 70 m" or "12 minutes left". */
  title: string;
  /** One short line under them. */
  detail: string;
  /** What the clock counts down to, and what it is called: "Time left" or "Head start". */
  clock: string;
  startedAt: number;
  endsAt: number;
  /** The next ping, or 0 for none. */
  pingAt: number;
  /** Something is wrong right now, such as being outside the zone. */
  urgent: boolean;
  /** When the game was stopped, or 0 while it runs. The clock stands still at this moment. */
  pausedAt: number;
}

/**
 * The game outside the app. On Android, LivePlugin.java: a live notification, and a small floating map when
 * the app is left. On iPhones, LivePlugin.swift: a Live Activity on the lock screen and Dynamic Island.
 */
export interface Charge {
  percent: number;
  charging: boolean;
}

export interface LivePlugin {
  /** Starts it, or changes what it says. Times are this phone's own clock, in milliseconds. */
  show(view: LiveView): Promise<void>;
  end(): Promise<void>;
  /** Whether leaving the app should shrink it to a small floating map. Android only. Java will not have a method called float. */
  floating(o: { on: boolean }): Promise<void>;
  /** iPhone only: an Android page can ask by itself. */
  battery(): Promise<Charge>;
  /** iPhone only: how far up the volume is, from 0 to 1. */
  volume(): Promise<{ level: number }>;
  /** The app has become a small floating window, or stopped being one. */
  addListener(event: 'mini', fn: (e: { on: boolean }) => void): Promise<PluginListenerHandle>;
}
export const Live = registerPlugin<LivePlugin>('Live');
export const hasLive = native && Capacitor.isPluginAvailable('Live');
/** Whether the iPhone app can say how full the battery is. Nowhere else on an iPhone can. */
export const liveKnowsBattery = can('Live', 'battery');
/** How far up the phone's volume is. A web page cannot find out, and nor can older apps. */
export const readVolume = shellCan('volume') ? () => Shell.volume() : can('Live', 'volume') ? () => Live.volume() : null;
/** Older apps may not use the camera. Both abilities came at the same time. */
export const mayScan = !!navigator.mediaDevices?.getUserMedia && (!native || !!readVolume) && matchMedia('(pointer: coarse)').matches;
/** Apps from before the live view never asked for the microphone, so nothing in the phone's settings can allow it. */
export const tooOldToTalk = native && !hasLive;

/** What Bluetooth can do on this phone just now. */
export interface WitnessState {
  /** Whether the person lets this app use Bluetooth, or has not been asked yet. */
  allowed: 'yes' | 'no' | 'ask';
  /** Whether Bluetooth is switched on. */
  on: boolean;
  /** Whether anything else stops it, such as a phone that can only listen. */
  sends: boolean;
  listens: boolean;
}

/** Bluetooth, for knowing who was next to whom when someone is caught. WitnessPlugin.java and WitnessPlugin.swift. */
export interface WitnessPlugin {
  /** Never asks the person anything. */
  state(): Promise<WitnessState>;
  /** Asks to use Bluetooth, if they have not answered yet. */
  allow(): Promise<WitnessState>;
  /** What to send out and what to listen for from now on. `hard` listens as well as the phone can, for a short while. */
  be(o: { beacon: string | null; listen: string[]; hard: boolean }): Promise<void>;
  /** The strongest of each in about the last second, in dBm. */
  addListener(event: 'heard', fn: (e: { heard: [beacon: string, dbm: number][] }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'state', fn: (e: WitnessState) => void): Promise<PluginListenerHandle>;
}
export const Witness = registerPlugin<WitnessPlugin>('Witness');
export const hasWitness = native && Capacitor.isPluginAvailable('Witness');

/** An iPhone showing the website in a browser, rather than from its own icon. */
export const iPhoneBrowser =
  !native && isIOS && !matchMedia('(display-mode: standalone)').matches && !(navigator as { standalone?: boolean }).standalone;

/** Long enough for very little signal. */
const ANSWER_WITHIN = 20_000;

/** One request to the server, and its answer. Null if nothing came of it. */
export async function post<T>(path: string, token: string, data: object): Promise<T | null> {
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${token}` };
  // Out of sight, Android can freeze the page's own networking. Then it goes through the system's.
  if (native && document.hidden) {
    const late = new Promise<null>((done) => setTimeout(done, ANSWER_WITHIN, null));
    const asked = CapacitorHttp.post({ url: SERVER + path, headers, data, connectTimeout: ANSWER_WITHIN, readTimeout: ANSWER_WITHIN })
      .then((res) => (res.status === 200 ? (res.data as T) : null), () => null);
    return Promise.race([asked, late]);
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ANSWER_WITHIN);
  try {
    const res = await fetch(SERVER + path, { method: 'POST', headers, body: JSON.stringify(data), signal: stop.signal });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export const joinLink = (code: string) => `${SERVER}/${code}`;

/** Opens the installed Android app directly; if it is not installed, stay on the website. */
export const androidAppLink = () =>
  `intent://${location.host}/#Intent;scheme=https;package=app.skiddadle;` +
  `S.browser_fallback_url=${encodeURIComponent(`${SERVER}/`)};end`;

/** Where Android's browsers go when a link into the app finds no app. */
const NO_APP = '?noapp';
export const triedApp = location.search === NO_APP;
/**
 * From a browser into the app. Phones do it by themselves for a link in a chat, but the camera, and many apps, hand
 * the link straight to a browser. An iPhone cannot say whether it has the app, and shows an error if not.
 */
export const appLink = (code: string): string | null =>
  native ? null
    : android
      ? `intent://${location.host}/${code}#Intent;scheme=https;package=app.skiddadle;S.browser_fallback_url=${encodeURIComponent(joinLink(code) + NO_APP)};end`
    : iPhoneBrowser ? `skiddadle://join/${code}` : null;

const android = /Android/.test(navigator.userAgent);
/**
 * Puts a planned game in somebody's calendar. iPhones and computers open the file for it. Android would only save that,
 * and its apps not even so much, but it has a calendar that takes a link.
 */
export function calendarLink({ code, name, at, lasts }: { code: string; name: string; at: number; lasts: number }): string {
  if (!android) return `${SERVER}/api/games/${code}/calendar`;
  const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '');
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: name, dates: `${stamp(at)}/${stamp(at + lasts)}`, details: `The code is ${code}. Open this to join: ${joinLink(code)}`,
  })}`;
}

/** In a browser the file opens over the page, or is saved. Anywhere else it would take the place of the game. */
export const calendarInPlace = !android && !native && (!isIOS || iPhoneBrowser);

/** The way there, in the phone's own maps. */
export const directionsLink = ({ lat, lng }: LatLng) => {
  const to = `${lat.toFixed(5)},${lng.toFixed(5)}`;
  return isIOS ? `https://maps.apple.com/?daddr=${to}` : `https://www.google.com/maps/dir/?api=1&destination=${to}`;
};

/** `when` for a game that was planned, in words that are still right on another day. */
export async function shareGame(code: string, when?: string): Promise<'shared' | 'copied' | 'failed'> {
  const data = { title: SITE_NAME, text: `Join my ${SITE_NAME} game${when ? ` on ${when}` : ''}. The code is ${code}.`, url: joinLink(code) };
  try {
    if (native) {
      const { Share } = await import('@capacitor/share');
      await Share.share(data);
      return 'shared';
    }
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share(data);
      return 'shared';
    }
  } catch (e) {
    // Closing the share sheet is not a failure.
    if ((e as Error).name === 'AbortError' || /cancel/i.test((e as Error).message)) return 'shared';
  }
  try {
    await navigator.clipboard.writeText(data.url);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** Whether this phone can pass a file on to another app, keep it as a download, or neither. */
export function waysOut(file: File): 'share' | 'save' | null {
  if (shellCan('share') || navigator.canShare?.({ files: [file] })) return 'share';
  return native ? null : 'save';
}

export async function shareFile(file: File): Promise<void> {
  if (!shellCan('share')) return navigator.share({ files: [file] });
  const data = await new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done((reader.result as string).split(',')[1]);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(file);
  });
  return Shell.share({ name: file.name, type: file.type, data });
}

export const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(`skiddadle.${key}`);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  /** Whether there was room for it. */
  set(key: string, value: unknown): boolean {
    try {
      localStorage.setItem(`skiddadle.${key}`, JSON.stringify(value));
      return true;
    } catch {
      // Private browsing with storage off: nothing to remember, nothing to break.
      return false;
    }
  },
  drop(key: string) {
    try {
      localStorage.removeItem(`skiddadle.${key}`);
    } catch {
      // As above.
    }
  },
};
