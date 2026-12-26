import { Capacitor, type PluginListenerHandle, registerPlugin } from '@capacitor/core';
import { native } from './platform';

/** A tag held to this phone. */
export interface Seen {
  /** The tag's own number, or nothing if it would not say. */
  id: string;
  /** The link on it, if there is one. */
  link: string | null;
  /** Certain to have nothing on it at all. */
  blank: boolean;
}

/** `gone`: it was taken away too soon. */
export type Written = 'done' | 'gone' | 'locked' | 'small';

/** The Android app's own way to tags, in NfcPlugin.java. */
interface NfcPlugin {
  about(): Promise<{ has: boolean; on: boolean }>;
  /** While this is on, a tag held to the phone comes here, and Android opens nothing by itself. */
  listen(o: { on: boolean }): Promise<void>;
  /** Only for the tag that was seen last, while it is still there. */
  write(o: { id: string; link: string }): Promise<{ how: Written }>;
  addListener(event: 'tag', fn: (seen: Seen) => void): Promise<PluginListenerHandle>;
}
const Nfc = registerPlugin<NfcPlugin>('Nfc');
/** Apps installed before it existed do not have it, and neither does the iPhone app. */
const inApp = native && Capacitor.isPluginAvailable('Nfc');

/** Chrome on Android. TypeScript does not know it yet. */
interface WebReader extends EventTarget {
  scan(o: { signal: AbortSignal }): Promise<void>;
  write(m: { records: { recordType: string; data: string }[] }, o: { overwrite: boolean; signal: AbortSignal }): Promise<void>;
}
interface WebReading extends Event {
  serialNumber: string;
  message: { records: { recordType: string; data?: DataView }[] };
}
const Web = (globalThis as { NDEFReader?: new () => WebReader }).NDEFReader;

/** Whether this phone may be able to write a tag. A browser only finds out by trying. */
export const canWrite = async () => (inApp ? (await Nfc.about().catch(() => ({ has: false }))).has : !native && !!Web);

let taker: ((seen: Seen) => void) | null = null;
let wanted = false;
const listen = () => void Nfc.listen({ on: wanted || !!taker }).catch(() => {});

/** The Android app: hears of the tags held to it while it is `on`, and of one that opened it. */
export function followTags(fn: (seen: Seen) => void): { on: (on: boolean) => void; stop: () => void } {
  if (!inApp) return { on: () => {}, stop: () => {} };
  // Somebody setting up a tag does not want it to count as touched.
  const handle = Nfc.addListener('tag', (seen) => (taker ?? fn)(seen));
  return {
    on: (on) => {
      if (on === wanted) return;
      wanted = on;
      listen();
    },
    stop: () => void handle.then((h) => h.remove()),
  };
}

export type Trouble = 'off' | 'none' | 'refused' | 'unreadable';
interface Pad {
  /** `write` works on the tag just seen, and only while it is still held there. */
  seen: (seen: Seen, write: (link: string) => Promise<Written>) => void;
  trouble: (what: Trouble) => void;
}
/** A tag that is not written by then has been taken away. Longer, and it could be another tag that gets the link. */
const PATIENCE = 2500;

/** Waits for tags, one after another, until it is stopped. */
export async function readTags(pad: Pad): Promise<() => void> {
  if (inApp) {
    if (!(await Nfc.about()).on) pad.trouble('off');
    taker = (seen) => pad.seen(seen, async (link) => (await Nfc.write({ id: seen.id, link }).catch(() => ({ how: 'gone' as const }))).how);
    listen();
    return () => {
      taker = null;
      listen();
    };
  }
  const gate = new AbortController();
  const stop = () => gate.abort();
  if (!Web) {
    pad.trouble('none');
    return stop;
  }
  const reader = new Web();
  reader.addEventListener('readingerror', () => pad.trouble('unreadable'));
  reader.addEventListener('reading', (e) => {
    const { serialNumber: id, message: { records } } = e as WebReading;
    // A tag that was never made ready for links shows one empty record. It may hold something Chrome cannot read.
    const seen = { id, link: linkOf(records), blank: !records.length };
    pad.seen(seen, async (link) => {
      const signal = AbortSignal.any([gate.signal, AbortSignal.timeout(PATIENCE)]);
      try {
        await reader.write({ records: [{ recordType: 'url', data: link }] }, { overwrite: !seen.blank, signal });
        return 'done';
      } catch (e) {
        return (e as Error).name === 'NotSupportedError' ? 'locked' : 'gone';
      }
    });
  });
  await reader.scan({ signal: gate.signal }).catch((e: Error) => {
    if (e.name !== 'AbortError') pad.trouble(e.name === 'NotReadableError' ? 'off' : e.name === 'NotAllowedError' ? 'refused' : 'none');
  });
  return stop;
}

function linkOf(records: WebReading['message']['records']): string | null {
  const [first] = records;
  return first?.data && /^(absolute-)?url$/.test(first.recordType) ? new TextDecoder().decode(first.data) : null;
}
