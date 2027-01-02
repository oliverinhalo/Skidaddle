import { NOISES } from '../shared/protocol';
import { SITE_NAME } from '../shared/vars';
import { Shell, hasShell, isIOS, native, shellCan, store } from './platform';

/** [frequency, start, length, volume, glide-to] */
type Note = [number, number, number, number, number?];
interface Effect {
  type: OscillatorType;
  notes: Note[];
  /** Milliseconds on, off, on, and so on. Empty for what happens so often that it would be a nuisance. */
  buzz: number[];
}

/** Phone speakers hardly play anything below 400 Hz, so whatever matters starts above it. */
const SOUNDS = {
  tap: { type: 'triangle', notes: [[660, 0, 0.05, 0.12]], buzz: [] },
  ping: { type: 'sine', notes: [[1320, 0, 0.7, 0.42, 1180], [1320, 0.16, 0.6, 0.16, 1180]], buzz: [30, 60, 30] },
  caught: { type: 'square', notes: [[659, 0, 0.12, 0.16], [494, 0.13, 0.12, 0.16], [392, 0.26, 0.32, 0.18, 294]], buzz: [120, 50, 200] },
  gotcha: { type: 'square', notes: [[523, 0, 0.09, 0.11], [784, 0.09, 0.09, 0.11], [1047, 0.18, 0.32, 0.13]], buzz: [50, 40, 50, 40, 220] },
  alert: { type: 'sawtooth', notes: [[880, 0, 0.16, 0.32], [880, 0.22, 0.16, 0.32], [880, 0.44, 0.2, 0.32]], buzz: [200, 80, 200, 80, 200] },
  // Out of the zone, where only seconds are left. The one thing here that is meant to be too much.
  siren: { type: 'sawtooth', notes: [[740, 0, 0.34, 0.6, 1480], [740, 0.38, 0.34, 0.6, 1480], [740, 0.76, 0.44, 0.6, 1480]], buzz: [400, 100, 400, 100, 700] },
  go: { type: 'triangle', notes: [[440, 0, 0.12, 0.25], [440, 0.18, 0.12, 0.25], [880, 0.36, 0.5, 0.3]], buzz: [60, 60, 60, 60, 250] },
  beat: { type: 'triangle', notes: [[620, 0, 0.13, 0.34, 90], [520, 0.18, 0.15, 0.27, 75]], buzz: [] },
  // Someone is coming: one buzz when they are near, two when they are close, three when they are right here.
  near1: { type: 'triangle', notes: [[523, 0, 0.55, 0.62, 554]], buzz: [240] },
  near2: { type: 'triangle', notes: [[622, 0, 0.18, 0.44, 659], [622, 0.24, 0.24, 0.44, 659]], buzz: [150, 100, 150] },
  near3: { type: 'triangle', notes: [[784, 0, 0.12, 0.48, 831], [784, 0.16, 0.12, 0.48, 831], [784, 0.32, 0.24, 0.5, 988]], buzz: [100, 60, 100, 60, 180] },
  clear: { type: 'sine', notes: [[784, 0, 0.18, 0.13], [587, 0.16, 0.36, 0.13]], buzz: [25] },
  edge: { type: 'square', notes: [[466, 0, 0.09, 0.2], [466, 0.14, 0.09, 0.2]], buzz: [45, 80, 45] },
  win: { type: 'triangle', notes: [[523, 0, 0.14, 0.25], [659, 0.13, 0.14, 0.25], [784, 0.26, 0.14, 0.25], [1047, 0.39, 0.6, 0.3]], buzz: [50, 50, 50, 50, 300] },
  lose: { type: 'triangle', notes: [[587, 0, 0.2, 0.26], [494, 0.2, 0.2, 0.26], [392, 0.4, 0.6, 0.3]], buzz: [300] },
  drop: { type: 'triangle', notes: [[1175, 0, 0.12, 0.2], [988, 0.1, 0.12, 0.2], [1319, 0.2, 0.4, 0.24]], buzz: [40, 40, 90] },
  power: { type: 'sine', notes: [[440, 0, 0.28, 0.3, 1320]], buzz: [15, 30, 40] },
  slip: { type: 'sine', notes: [[990, 0, 0.5, 0.2, 247]], buzz: [20, 40, 20, 40, 20] },
  scan: { type: 'sine', notes: [[500, 0, 0.42, 0.24, 1500], [1500, 0.45, 0.4, 0.16, 1480]], buzz: [20, 30, 40, 30, 80] },
  tick: { type: 'square', notes: [[880, 0, 0.08, 0.3]], buzz: [18] },
  said: { type: 'sine', notes: [[784, 0, 0.08, 0.24], [1047, 0.09, 0.14, 0.24]], buzz: [35, 40, 35] },
  back: { type: 'triangle', notes: [[587, 0, 0.1, 0.2], [880, 0.1, 0.25, 0.22]], buzz: [30] },
  // A hiding place indoors. It sweeps, and is full of overtones, because nobody can tell where a clean, steady note comes from.
  // Each player picks one of these six, so none may be harder to hear than the squeak, or everyone would hide with that.
  squeak: { type: 'square', notes: [0, 0.2, 0.4, 0.9, 1.1, 1.3, 1.8].map((start): Note => [1100, start, 0.15, 0.95, 3400]), buzz: [40, 60, 40] },
  quack: { type: 'square', notes: [0, 0.24, 0.48, 0.72, 1.15, 1.39, 1.63].map((start): Note => [1250, start, 0.21, 0.95, 640]), buzz: [40, 60, 40] },
  meow: { type: 'square', notes: [0, 1].flatMap((start): Note[] => [[800, start, 0.34, 0.95, 1500], [1500, start + 0.2, 0.7, 0.95, 620]]), buzz: [40, 60, 40] },
  cuckoo: { type: 'square', notes: [0, 0.8, 1.6].flatMap((start): Note[] => [[1400, start, 0.2, 0.95, 1340], [1110, start + 0.26, 0.34, 0.95, 1060]]), buzz: [40, 60, 40] },
  ring: { type: 'square', notes: [0, 1.15].flatMap((start) => Array.from({ length: 14 }, (_, i): Note => [i % 2 ? 2080 : 1560, start + i * 0.06, 0.06, 0.95])), buzz: [40, 60, 40] },
  robot: { type: 'square', notes: [0, 1.1].flatMap((start): Note[] => [[400, start, 0.16, 0.95, 2600], [1900, start + 0.2, 0.1, 0.95], [900, start + 0.34, 0.1, 0.95], [2800, start + 0.48, 0.3, 0.95, 500]]), buzz: [40, 60, 40] },
  join: { type: 'sine', notes: [[440, 0, 0.09, 0.2, 660]], buzz: [] },
  leave: { type: 'sine', notes: [[440, 0, 0.12, 0.16, 294]], buzz: [] },
} satisfies Record<string, Effect>;
export type Sound = keyof typeof SOUNDS;

let ctx: AudioContext | null = null;
let out: AudioNode | null = null;
let on = store.get('sound', true);
let buzzing = store.get('buzz', true);

/** Somebody is hiding, and only what hunters are meant to hear may come out of this phone. */
let hiding = false;
export const keepQuiet = (quiet: boolean) => void (hiding = quiet);
export const keptQuiet = () => hiding;

export const soundOn = () => on;
export function setSound(next: boolean) {
  on = next;
  store.set('sound', next);
}
/** To find out whether anybody hears it. */
export async function tryOut() {
  await ctx?.resume();
  play('go');
}

/** iPhones do not let a web page buzz. */
export const canBuzz = native || 'vibrate' in navigator;
export const buzzOn = () => buzzing;
export function setBuzz(next: boolean) {
  buzzing = next;
  store.set('buzz', next);
  if (next) buzz(SOUNDS.near2.buzz);
}

/** The one way out for sound, for these effects and for the radio. A phone only likes to give a page one. */
export const speaker = () => ctx;

// Browsers only allow sound after a touch. Before anything else hears of it, because the touch may be on a talk button.
for (const type of ['pointerdown', 'click', 'keydown']) {
  window.addEventListener(type, () => {
    if (!ctx) {
      ctx = new AudioContext();
      // Evens out sounds that land together, so they can be loud enough to hear outdoors.
      const level = ctx.createDynamicsCompressor();
      const gain = ctx.createGain();
      gain.gain.value = 1.5;
      gain.connect(level).connect(ctx.destination);
      out = gain;
    }
    if (ctx.state !== 'running') void ctx.resume();
  }, { capture: true, passive: true });
}

// Every button answers a tap in the same way. Ones that are held say so for themselves.
window.addEventListener('click', (e) => {
  if (e.target instanceof Element && e.target.closest('button:not(.hold), a, [role=switch]')) play('tap');
}, { capture: true, passive: true });

/** How much of each buzz is left. The gaps stay as long as they are, so that one, two and three are easy to tell apart. */
const STRENGTH = 0.5;
/** And how hard it pushes, for phones that can do that by halves. */
const PUSH = 0.55;
/** Milliseconds. Many phones do not move at all for less, and an app's motor starts later than a web page's. */
const LEAST = native ? 12 : 8;

function buzz(full: number[], hard = false) {
  if (!buzzing || !full.length) return;
  const pattern = hard ? full : full.map((ms, i) => (i % 2 ? ms : Math.max(LEAST, Math.round(ms * STRENGTH))));
  if (!native) return void navigator.vibrate?.(pattern);
  // These come through from a pocket and in Do Not Disturb, like an alarm. A tap or a message should not.
  if (hasShell && Math.max(...full) >= 40) return void Shell.buzz({ pattern, strength: hard ? 1 : PUSH }).catch(() => {});
  void import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => {
    let at = 0;
    pattern.forEach((ms, i) => {
      if (i % 2 === 0) {
        const style = hard ? ImpactStyle.Heavy : ms < 45 ? ImpactStyle.Light : ImpactStyle.Medium;
        // An iPhone buzzes for one fixed length, so there a pattern is a row of knocks. On Android a knock is
        // never under 43 ms, which is far too much for every tap.
        setTimeout(() => void (isIOS ? Haptics.impact({ style }) : Haptics.vibrate({ duration: ms })).catch(() => {}), at);
      }
      at += ms;
    });
  }).catch(() => {});
}

/** One short buzz and no sound, for when a noise could give somebody away. */
export const nudge = () => buzz([60]);

/** `quiet` is softer, and does not buzz. */
export function play(name: Sound, { quiet = false }: { quiet?: boolean } = {}) {
  const effect: Effect = SOUNDS[name];
  if (!quiet) buzz(effect.buzz, name === 'siren');
  if (!on || !ctx || !out || ctx.state !== 'running' || (hiding && !(NOISES as readonly string[]).includes(name))) return;
  for (const [freq, start, length, volume, to] of effect.notes) {
    const at = ctx.currentTime + start;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = effect.type;
    osc.frequency.setValueAtTime(freq, at);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(quiet ? volume / 2 : volume, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + length + 0.02);
  }
}

let noteId = 1;
const unseen = () => native && (document.hidden || document.documentElement.hasAttribute('data-mini'));
/** An iPhone neither rings nor buzzes for a message without one. It has no sound of this name, so it plays its own. */
const RING = isIOS ? { sound: 'default' } : {};
/** Without this, Android first opens its settings to ask about exact alarms, and holds the message back until they return. */
const NOW = { isExactNotification: false };

/**
 * In the apps, news still arrives with the phone in a pocket, or while the game is too small to read it.
 * With the same `as`, it takes the place of what came before.
 */
export function notify(body: string, { ring = false, as }: { ring?: boolean; as?: number } = {}) {
  if (!unseen()) return;
  void import('@capacitor/local-notifications').then(({ LocalNotifications }) =>
    LocalNotifications.schedule({ notifications: [{ id: as ?? noteId++, title: SITE_NAME, body, ...NOW, ...(ring && RING) }] }),
  ).catch(() => {});
}

const ALARM = 911_000;
let alarmUp = false;

/** As hard as a phone allows: a siren, long buzzes, the screen on, and a message on top of whatever else is there. */
export function ring(title: string, body: string) {
  if (shellCan('alarm')) {
    void Shell.alarm({ sound: on }).catch(() => {});
    buzz(SOUNDS.siren.buzz, true);
  } else {
    play('siren');
  }
  if (!unseen()) return;
  alarmUp = true;
  void import('@capacitor/local-notifications').then(async ({ LocalNotifications }) => {
    if (!isIOS) await LocalNotifications.createChannel({ id: 'alarm', name: 'Out of the zone', importance: 5, visibility: 1, vibration: true });
    // The same one each time, so that it comes up again and does not pile up.
    await LocalNotifications.schedule({ notifications: [{ id: ALARM, title, body, channelId: 'alarm', interruptionLevel: 'timeSensitive', ...NOW, ...RING }] });
  }).catch(() => {});
}

/** Takes the message away once it is no longer true. */
export function stopRinging() {
  if (!alarmUp) return;
  alarmUp = false;
  void import('@capacitor/local-notifications').then(({ LocalNotifications }) => LocalNotifications.removeDeliveredNotificationsById({ ids: [ALARM] })).catch(() => {});
}
