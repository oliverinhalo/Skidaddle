import type { Replay, StateMsg } from '../../shared/protocol';
import { POSTER, posterOn } from './poster';

/**
 * The chase as a short video, drawn like the poster and recorded on the phone itself. Recording takes as long as the
 * video lasts, so whoever waits for it gets to watch.
 */

/** The whole game, and then the poster, for long enough to read it. In milliseconds. */
const PLAY = 12_000;
const HOLD = 3000;
export const CLIP_LENGTH = PLAY + HOLD;
/** Large enough for a phone, and small enough for a phone to record. */
const SCALE = 2 / 3;
const FRAMES = 30;
const BITS = 4_000_000;

/** What chat apps can play comes first. Asking for plain MP4 may get something inside it that few of them know. */
const TYPES = ['video/mp4;codecs=avc1.64001F', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'];

/** Everything this browser says it can record, starting with the best. */
export const clipTypes = (): string[] =>
  typeof MediaRecorder !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype
    ? TYPES.filter((t) => MediaRecorder.isTypeSupported(t)) : [];

interface Watch {
  signal: AbortSignal;
  onTime: (into: number) => void;
}

/**
 * Plays the chase on the canvas once, and gives back the recording of it. Null if it was stopped halfway.
 * Some phones say they can record what they cannot. Most find out at the first frame, and then it starts again with the next type.
 * Others make a file that cannot be opened. That took as long as the video, so it is not tried again with the same kind of file.
 */
export async function recordClip(canvas: HTMLCanvasElement, types: string[], state: StateMsg, replay: Replay, watch: Watch): Promise<Blob | null> {
  canvas.width = POSTER.width * SCALE;
  canvas.height = POSTER.height * SCALE;
  const g = canvas.getContext('2d', { alpha: false })!;
  g.scale(SCALE, SCALE);
  const { poster, moment } = await posterOn(g, state, replay);
  const { startedAt, endedAt } = state.game;
  const pace = (endedAt - startedAt) / PLAY;
  const draw = (into: number) => (into < PLAY ? moment(startedAt + into * pace, pace) : poster());

  const bad = new Set<string>();
  for (const type of types) {
    if (watch.signal.aborted) return null;
    if (bad.has(kindOf(type))) continue;
    try {
      const clip = await record(canvas, type, draw, watch);
      if (clip && await opens(clip)) return clip;
      bad.add(kindOf(type));
    } catch { /* It did not even begin. */ }
  }
  if (watch.signal.aborted) return null;
  throw new Error('Nothing here can record it.');
}

const kindOf = (type: string) => type.split(';')[0];

/** Whether the phone can open what it has just made. */
const opens = (clip: Blob) => new Promise<boolean>((done) => {
  const url = URL.createObjectURL(clip);
  const video = document.createElement('video');
  const say = (yes: boolean) => {
    clearTimeout(timer);
    URL.revokeObjectURL(url);
    done(yes);
  };
  // A phone that saves power may not look at it before somebody presses play. That says nothing against it.
  const timer = setTimeout(() => say(true), 2000);
  video.onloadedmetadata = () => say(video.videoWidth > 0);
  video.onerror = () => say(false);
  video.muted = video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;
});

async function record(canvas: HTMLCanvasElement, type: string, draw: (into: number) => void, { signal, onTime }: Watch): Promise<Blob | null> {
  draw(0);
  const stream = canvas.captureStream(FRAMES);
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: BITS });
  } catch (e) {
    stream.getTracks().forEach((track) => track.stop());
    throw e;
  }
  const parts: Blob[] = [];
  recorder.ondataavailable = (e) => void (e.data.size && parts.push(e.data));
  const stopped = new Promise<void>((done, fail) => {
    recorder.onstop = () => done();
    recorder.onerror = () => fail(new Error('The recording failed.'));
  });
  // Nothing is drawn while the page is out of sight, so nothing is recorded either.
  const turn = () => {
    if (document.hidden && recorder.state === 'recording') recorder.pause();
    else if (!document.hidden && recorder.state === 'paused') recorder.resume();
  };
  document.addEventListener('visibilitychange', turn);
  let frame = 0;
  try {
    recorder.start();
    await Promise.race([stopped, new Promise<void>((done) => {
      signal.addEventListener('abort', () => done(), { once: true });
      let into = 0, last = performance.now();
      const loop = (now: number) => {
        // A phone that stutters gets a longer video, not one with holes in it.
        into += Math.min(100, Math.max(0, now - last));
        last = now;
        draw(into);
        onTime(into);
        if (into >= CLIP_LENGTH) done();
        else frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
    })]);
    if (recorder.state !== 'inactive') recorder.stop();
    await stopped;
  } finally {
    cancelAnimationFrame(frame);
    document.removeEventListener('visibilitychange', turn);
    stream.getTracks().forEach((track) => track.stop());
  }
  return signal.aborted || !parts.length ? null : new Blob(parts, { type: kindOf(type) });
}
