import { useEffect, useRef, useState } from 'react';
import { cleanCode, isCode } from '../../shared/protocol';
import { ADDRESSES, SITE_NAME } from '../../shared/vars';
import { play } from '../fx';
import { SERVER } from '../platform';

/** Looking is hard work for a phone, so not at every frame. */
const EVERY = 160;
/** Plenty for a code that fills a third of the picture. */
const SIDE = 720;

/** The host's phone shows the address that it is on, and that may be another one of ours. */
const home = new URL(SERVER).host;
const ours = (ADDRESSES.includes(home) ? ADDRESSES : [home]).map((host) => `https://${host}/`);

/** The game in a scanned code, or null for a code that is about something else. */
export const gameIn = (text: string): string | null => {
  const code = cleanCode(text);
  const at = text.toLowerCase();
  return (at.startsWith(`${SERVER}/`) || ours.some((it) => at.startsWith(it))) && isCode(code) ? code : null;
};

/** The camera, until it sees the code on somebody else's phone. */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [problem, setProblem] = useState('');
  const found = useRef(onCode);
  found.current = onCode;

  useEffect(() => {
    let here = true;
    let stream: MediaStream | null = null;
    let timer = 0;
    const picture = document.createElement('canvas');
    const g = picture.getContext('2d', { willReadFrequently: true })!;
    const start = async () => {
      // Both at once, so that it can read by the time there is something to see.
      const [camera, { decodeQR }] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }),
        import('qr/decode.js'),
      ]);
      stream = camera;
      if (!here) return stop();
      const el = video.current!;
      el.srcObject = camera;
      await el.play();
      const look = () => {
        if (!here) return;
        timer = window.setTimeout(look, EVERY);
        if (!el.videoWidth || document.hidden) return;
        const size = Math.min(1, SIDE / Math.min(el.videoWidth, el.videoHeight));
        picture.width = Math.round(el.videoWidth * size);
        picture.height = Math.round(el.videoHeight * size);
        g.drawImage(el, 0, 0, picture.width, picture.height);
        let text: string;
        try {
          text = decodeQR(g.getImageData(0, 0, picture.width, picture.height), { timeLimit: 60 });
        } catch {
          return;
        }
        const code = gameIn(text);
        if (!code) return setProblem(`That code is not for a ${SITE_NAME} game.`);
        play('said');
        found.current(code);
      };
      look();
    };
    const stop = () => {
      here = false;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    start().catch((e: DOMException) => here && setProblem(
      e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in your phone’s settings, or type the code.'
        : e.name === 'NotFoundError' ? 'This phone has no camera to use. Type the code.'
        : 'The camera did not start. Type the code, or try again.'));
    return stop;
  }, []);

  return (
    <div className="scanner">
      <video ref={video} muted playsInline aria-label="What the camera sees" />
      <p className={problem ? 'problem' : 'aside'} role={problem ? 'alert' : undefined}>{problem || 'Point it at the code on the other phone.'}</p>
    </div>
  );
}
