import { useEffect, useRef, useState } from 'react';
import cloudsDay from '../art/clouds-day.webp';
import cloudsNight from '../art/clouds-night.webp';
import groundDay from '../art/ground-day.webp';
import groundNight from '../art/ground-night.webp';
import hunter1 from '../art/hunter-1.webp';
import hunter2 from '../art/hunter-2.webp';
import parkDay from '../art/park-day.webp';
import parkNight from '../art/park-night.webp';
import pin1 from '../art/pin-1.webp';
import pin2 from '../art/pin-2.webp';
import townDay from '../art/town-day.webp';
import townNight from '../art/town-night.webp';
import { calm } from '../ui/kit';
import { useTheme } from '../ui/theme';
import './chase.css';

/** Strips that repeat sideways. The nearer one is, the faster it goes past. */
const WORLD = {
  day: { clouds: cloudsDay, skyline: townDay, town: townDay, land: groundDay, park: parkDay },
  night: { clouds: cloudsNight, skyline: townNight, town: townNight, land: groundNight, park: parkNight },
};
const STRIPS = ['clouds', 'skyline', 'town', 'land', 'park'] as const;
const PIN = [pin1, pin2];
const HUNTER = [hunter1, hunter2];

/** It runs on the spot with two pictures: legs apart, and legs passing. */
const Running = ({ poses }: { poses: string[] }) => <i className="bob">{poses.map((src) => <img key={src} src={src} alt="" draggable={false} />)}</i>;

/** The first screen's picture: a pin runs through town, with hunters behind it, in a zone that tightens. `gone` sends it out of sight, and it comes back after. */
export function Chase({ gone }: { gone: boolean }) {
  const theme = useTheme();
  /** Whose pictures are all here. Until then, and with no signal, there is a ring with only the sky and the path in it. Nothing on the page waits. */
  const [shown, setShown] = useState<typeof theme | null>(null);
  const pin = useRef<HTMLElement>(null);

  useEffect(() => {
    let here = true;
    void Promise.all([...new Set([...Object.values(WORLD[theme]), ...PIN, ...HUNTER])].map((src) => {
      const picture = new Image();
      picture.src = src;
      return picture.decode();
    })).then(() => here && setShown(theme), () => {});
    return () => {
      here = false;
    };
  }, [theme]);

  const jump = () => {
    if (calm.matches) return;
    pin.current!.animate([
      { transform: 'none', easing: 'ease-out' },
      { transform: 'translateY(3%) scale(1.1, 0.86)', offset: 0.14, easing: 'cubic-bezier(0.2, 0.8, 0.4, 1)' },
      { transform: 'translateY(-46%) scale(0.95, 1.07) rotate(-9deg)', offset: 0.48, easing: 'cubic-bezier(0.6, 0, 0.8, 0.3)' },
      { transform: 'translateY(2%) scale(1.13, 0.84)', offset: 0.8, easing: 'ease-out' },
      { transform: 'none' },
    ], 720);
  };

  return (
    <div className="chase-room" aria-hidden="true">
      <div className={`chase ${shown ?? ''}`}>
        <div className="world">
          <div className="sky" />
          {shown && STRIPS.map((strip) => <div key={strip} className={`strip ${strip}`} style={{ backgroundImage: `url(${WORLD[shown][strip]})` }} />)}
        </div>
        <div className="zone-ring" />
        {shown && <>
          <div className="enter after">
            <div className="cast cast-two"><Running poses={HUNTER} /></div>
            <div className="cast cast-one"><Running poses={HUNTER} /></div>
          </div>
          <div className={`enter ${gone ? 'gone' : ''}`}>
            <div className="cast cast-pin">
              <b className="ripple" /><b className="ripple" /><s className="puff" /><s className="puff" /><s className="puff" />
              <i className="leap" ref={pin}><Running poses={PIN} /></i>
            </div>
          </div>
          <div className="tap" onPointerDown={jump} />
        </>}
      </div>
    </div>
  );
}
