import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Replay, StateMsg } from '../../src/shared/protocol';

vi.mock('../../src/client/screens/poster', () => ({
  POSTER: { width: 1080, height: 1350 },
  posterOn: async () => ({ poster() {}, moment() {} }),
}));

type How = 'works' | 'fails' | 'throws' | 'stays empty' | 'cannot be opened' | 'is not looked at';
/** What each type does on this phone. One that is not here is not even said to work. */
let phone: Record<string, How> = {};
let tried: string[] = [];
let running = 0;
class FakeRecorder {
  static isTypeSupported = (type: string) => type in phone;
  state = 'inactive';
  onstop = () => {};
  onerror = () => {};
  ondataavailable = (_: { data: Blob }) => {};
  private how: How;
  constructor(_: unknown, { mimeType }: { mimeType: string }) {
    tried.push(mimeType);
    this.how = phone[mimeType];
    if (this.how === 'throws') throw new Error('NotSupportedError');
  }
  start() {
    this.state = 'recording';
    if (this.how !== 'fails') return;
    // As in a browser: only once there is something to record, and then it is over.
    setTimeout(() => {
      this.state = 'inactive';
      this.onerror();
      this.onstop();
    }, 40);
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable({ data: new Blob(this.how === 'stays empty' ? [] : [this.how]) });
    this.onstop();
  }
}
const canvas = {
  getContext: () => ({ scale() {} }),
  captureStream: () => {
    running++;
    return { getTracks: () => [{ stop: () => void running-- }] };
  },
} as unknown as HTMLCanvasElement;

vi.stubGlobal('MediaRecorder', FakeRecorder);
vi.stubGlobal('HTMLCanvasElement', class { captureStream() {} });
/** Looks at a file as a browser does, and says what it found a moment later. */
class FakeVideo {
  videoWidth = 720;
  onloadedmetadata = () => {};
  onerror = () => {};
  set src(how: How) {
    if (how !== 'is not looked at') setTimeout(() => (how === 'works' ? this.onloadedmetadata() : this.onerror()), 10);
  }
}
vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {}, createElement: () => new FakeVideo() });
vi.spyOn(URL, 'createObjectURL').mockImplementation(() => phone[tried.at(-1)!]);
vi.useFakeTimers();
vi.stubGlobal('requestAnimationFrame', (fn: (now: number) => void) => setTimeout(() => fn(performance.now()), 50));
vi.stubGlobal('cancelAnimationFrame', clearTimeout);
const { clipTypes, recordClip } = await import('../../src/client/screens/clip');

const H264 = 'video/mp4;codecs=avc1.64001F';
const VP9 = 'video/webm;codecs=vp9';
const film = async (signal = new AbortController().signal) => {
  const clip = recordClip(canvas, clipTypes(), { game: { startedAt: 0, endedAt: 60_000 } } as StateMsg, {} as Replay, { signal, onTime() {} })
    .then((blob) => blob?.type ?? null, () => 'nothing');
  await vi.advanceTimersByTimeAsync(60_000);
  return clip;
};

describe('the chase as a video', () => {
  beforeEach(() => void (tried = []));

  it('is of the type that most apps can play', async () => {
    phone = { [VP9]: 'works', [H264]: 'works' };
    expect(await film()).toBe('video/mp4');
    expect(tried).toEqual([H264]);
  });

  it.each(['fails', 'throws', 'stays empty'] as const)('is of the next type when the first %s', async (how) => {
    phone = { [H264]: how, [VP9]: 'works' };
    expect(await film()).toBe('video/webm');
    expect(tried).toEqual([H264, VP9]);
    expect(running).toBe(0);
  });

  it('is of another kind when what came out cannot be opened, without another go at the same', async () => {
    phone = { [H264]: 'cannot be opened', 'video/mp4': 'works', [VP9]: 'works' };
    expect(await film()).toBe('video/webm');
    expect(tried).toEqual([H264, VP9]);
    expect(running).toBe(0);
  });

  it('is taken as good when the phone will not look at it yet', async () => {
    phone = { [H264]: 'is not looked at', [VP9]: 'works' };
    expect(await film()).toBe('video/mp4');
    expect(tried).toEqual([H264]);
  });

  it('is given up when nothing works, so that the picture comes instead', async () => {
    phone = { [H264]: 'fails', [VP9]: 'throws' };
    expect(await film()).toBe('nothing');
    expect(running).toBe(0);
  });

  it('does not start again after somebody closed it', async () => {
    phone = { [H264]: 'works', [VP9]: 'works' };
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 2000);
    expect(await film(stop.signal)).toBe(null);
    expect(tried).toEqual([H264]);
  });
});
