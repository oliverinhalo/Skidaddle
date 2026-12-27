import { unpack } from '../shared/adpcm';
import { VOICE } from '../shared/protocol';

const MODEL = '@cf/openai/whisper-large-v3-turbo';
/**
 * Minutes of sound that one game may have written down. The model costs 46.63 neurons a minute, and a free
 * account gets 10,000 neurons a day. That is 214 minutes, so five games as talkative as this fit in a day.
 */
const PER_GAME = 40;
/** Later than this, nobody is waiting for it any more. */
const PATIENCE = 20_000;

const FRAME = VOICE.frame / VOICE.rate;
/**
 * In frames. A piece ends when somebody takes a breath after `SOON`, so that each sentence can be read as soon as it is said.
 * After `LONG` a gap between two words will do, and by `LATE` it is cut at the quietest moment since `SOON`.
 */
const SOON = Math.ceil(2 / FRAME);
const LONG = Math.ceil(5 / FRAME);
const LATE = Math.floor(7 / FRAME);
const BREATH = 2;
/** Quieter than this is silence. People who hide whisper, so it is not much. */
const SILENCE = 0.004;
/** And next to the loudest of what was just said, this is a pause. */
const PAUSE = 0.12;
/** Frames with a voice in them that it takes to be a word. */
const WORD = 2;

/**
 * What the talk is likely to be about. A sentence is short, and through wind the model has little else to go on.
 * Only for somebody who speaks English: it writes bad German when it has just read this.
 */
const GAME = 'Hide and seek outdoors: hunters, runners, the zone, a ping, a decoy.';
/** Names in the hint. It only reads the last 224 tokens, so there is no use in more. */
const NAMES = 25;

/** What this model makes of wind and silence: the ends of the videos that it learned from, or the hint that it was given. */
const INVENTED = [
  /hide and seek outdoors|hunters, runners, the zone|the zone, a ping/i,
  /^[^\p{L}]*((thank you( very much| so much)?|you|bye)([^\p{L}]+|$))+$/iu,
  /^[^\p{L}]*(thanks|thank you)( very much| so much)? for (watching|listening)[^\p{L}]*$/iu,
  /\b(like and|please|to) subscribe\b|\bsubscribe to\b/i,
  /amara\.org|zeoranger|castingwords/i,
  /^[^\p{L}]*(sub(title)?s|captions|transcription) by /iu,
];
/** [Music], (wind blowing), *coughs* and the notes around a song. */
const NOT_WORDS = /\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♩♪♫♬]/g;

/** The words in an answer, if there are any that somebody said. */
export function wordsIn(text: unknown): string {
  const words = (typeof text === 'string' ? text : '').replace(NOT_WORDS, ' ').replace(/\s+/g, ' ').trim();
  return !/[\p{L}\p{N}]/u.test(words) || INVENTED.some((r) => r.test(words)) ? '' : words;
}

/** A sound file, as text, which is how the model wants it. */
export function wav(sound: Int16Array[]): string {
  const bytes = sound.reduce((sum, s) => sum + s.byteLength, 0);
  const file = new Uint8Array(44 + bytes);
  const head = new DataView(file.buffer);
  const word = (at: number, letters: string) => [...letters].forEach((c, i) => head.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  head.setUint32(4, 36 + bytes, true);
  word(8, 'WAVEfmt ');
  head.setUint32(16, 16, true);
  head.setUint16(20, 1, true);
  head.setUint16(22, 1, true);
  head.setUint32(24, VOICE.rate, true);
  head.setUint32(28, VOICE.rate * 2, true);
  head.setUint16(32, 2, true);
  head.setUint16(34, 16, true);
  word(36, 'data');
  head.setUint32(40, bytes, true);
  let at = 44;
  for (const s of sound) {
    file.set(new Uint8Array(s.buffer, s.byteOffset, s.byteLength), at);
    at += s.byteLength;
  }
  let text = '';
  for (let i = 0; i < file.length; i += 8192) text += String.fromCharCode(...file.subarray(i, i + 8192));
  return btoa(text);
}

/** Asks the model. Whatever goes wrong, such as the day's allowance being used up, there are just no words. */
async function listen(ai: Ai, audio: string, names: string, speaker: Speaker): Promise<string> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const hint = speaker.language === 'en' ? `${GAME} ${names}` : names;
  try {
    const answer = await Promise.race([
      // With `vad_filter` it skips what is not speech. What it wrote before must not talk it into writing that again.
      ai.run(MODEL, { audio, initial_prompt: hint, vad_filter: true, condition_on_previous_text: false }),
      new Promise<never>((_, fail) => (late = setTimeout(() => fail(new Error('Too slow')), PATIENCE))),
    ]);
    const words = wordsIn(answer.text);
    if (words) speaker.language = answer.transcription_info?.language;
    return words;
  } catch (e) {
    console.warn(`No words for what was said: ${e}`);
    return '';
  } finally {
    clearTimeout(late);
  }
}

/** Somebody who talks, and the language they were last heard in. */
export interface Speaker {
  language?: string;
}

/** Counts what a game has used of the speech model. */
export interface Meter {
  listened: number;
}

/**
 * Writes down what one person says to the same people in one go. It keeps the sound only until it is handed to
 * the model, in pieces, so that nobody waits a minute for the first words of somebody who talks for one.
 */
export class Scribe {
  private sound: Int16Array[] = [];
  /** How loud each of those is, from 0 to 1. */
  private levels: number[] = [];
  /** Answers can come in any order, and are passed on in the order they were asked for. */
  private last = Promise.resolve();

  /** With the names of who is playing, the model knows how to write them. */
  constructor(private ai: Ai, private meter: Meter, private speaker: Speaker, private names: string[], private write: (words: string, over: boolean) => void) {}

  hear(frame: Uint8Array) {
    const samples = unpack(frame);
    if (!samples.length) return;
    this.sound.push(Int16Array.from(samples, (v) => v * 32767));
    this.levels.push(Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length));
    const { levels } = this;
    if (levels.length < SOON) return;
    const quiet = Math.max(SILENCE, PAUSE * Math.max(...levels));
    if (levels.slice(levels.length < LONG ? -BREATH : -1).every((l) => l < quiet)) this.pass(levels.length, false);
    else if (levels.length >= LATE) {
      const late = levels.slice(SOON - 1);
      this.pass(SOON + late.indexOf(Math.min(...late)), false);
    }
  }

  end() {
    this.pass(this.sound.length, true);
  }

  /** Hands over the first `n` frames. */
  private pass(n: number, over: boolean) {
    const sound = this.sound.splice(0, n);
    const voiced = this.levels.splice(0, n).filter((l) => l >= SILENCE).length;
    const worth = voiced >= WORD && this.meter.listened < PER_GAME * 60;
    if (worth) this.meter.listened += sound.reduce((sum, s) => sum + s.length, 0) / VOICE.rate;
    if (!worth && !over) return;
    const words = worth ? listen(this.ai, wav(sound), `${this.names.slice(0, NAMES).join(', ')}.`, this.speaker) : '';
    this.last = this.last.then(async () => this.write(await words, over));
  }
}
