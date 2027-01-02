import { type LatLng, toXY } from '../../shared/geo';
import { SITE_NAME } from '../../shared/vars';
import type { PublicPlayer, Replay, StateMsg } from '../../shared/protocol';
import { baseRing, circleAt, zoneCenter, zoneRing, zoneStateAt } from '../../shared/zone';
import { logLines } from '../log';
import { chaseAt, closeUp, placeAt, waitingAt } from '../moments';
import { verdictOf } from '../objectives';
import { standings } from '../teams';
import { clock, metres } from '../ui/format';

const W = 1080;
const H = 1350;
const EDGE = 60;
const FONT = '"Archivo Variable", system-ui, sans-serif';
export const POSTER = { width: W, height: H };
const C = { paper: '#ffffff', ink: '#111111', hunter: '#ff5a1f', course: '#c4007a', ground: '#f1eee8', closed: '#fafafa', soft: '#666666' };
/** Milliseconds of video for which a catch is news. */
const NEWS = 1300;
/** And for how long the picture moves when the zone has shrunk. */
const GLIDE = 1200;
/** Pixels to a metre. Any closer, and all there is to see is how unsure phones are of where they are. */
const CLOSEST = 8;

/** A picture of the game to send round afterwards. */
export async function drawPoster(state: StateMsg, replay: Replay): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  (await posterOn(canvas.getContext('2d')!, state, replay)).poster();
  return new Promise((done) => canvas.toBlob(done, 'image/png'));
}

/**
 * Draws the game as a poster, once it is over or at any moment of it. It shows the shape of the chase
 * and no streets or place names, so it does not say where anyone was.
 */
export async function posterOn(g: CanvasRenderingContext2D, state: StateMsg, replay: Replay) {
  const { game, players } = state;
  await document.fonts.load(`900 100px ${FONT}`);
  /** Writes one line, shrinking it if it would not fit. Returns its size. */
  const write = (text: string, x: number, y: number, size: number, weight: number, colour: string, room: number) => {
    g.font = `${weight} ${size}px ${FONT}`;
    const fits = Math.min(size, (size * room) / g.measureText(text).width);
    g.font = `${weight} ${fits}px ${FONT}`;
    g.fillStyle = colour;
    g.fillText(text, x, y);
    return fits;
  };

  const runners = players.filter((p) => p.startRole === 'runner');
  const banner = (big: string, small: string, back: string, on: string) => {
    g.fillStyle = C.paper;
    g.fillRect(0, 0, W, H);
    g.fillStyle = back;
    g.fillRect(0, 0, W, 300);
    write(big, EDGE, 180, 170, 900, on, W - EDGE * 2);
    write(small, EDGE, 250, 46, 600, on, W - EDGE * 2);
  };

  // The course, fitted to the space left for it.
  const box = { x: EDGE, y: 350, w: W - EDGE * 2, h: 740 };
  const base = replay.plan!.base;
  const mid = zoneCenter(base);
  const outline = baseRing(base).map((p) => toXY(p, mid));
  const xs = outline.map((p) => p.x), ys = outline.map((p) => p.y);
  const [left, right, low, high] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const k = Math.min(box.w / (right - left), box.h / (high - low)) * 0.96;
  const centre = [box.x + box.w / 2, box.y + box.h / 2];
  const onPaper = (p: LatLng): [number, number] => {
    const { x, y } = toXY(p, mid);
    return [centre[0] + (x - (left + right) / 2) * k, centre[1] - (y - (low + high) / 2) * k];
  };
  /** What is in the middle of the picture, and how many times larger than on the poster it is. */
  const whole = { x: centre[0], y: centre[1], zoom: 1 };
  let eye = whole;
  const seen = (x: number, y: number): [number, number] => [centre[0] + (x - eye.x) * eye.zoom, centre[1] + (y - eye.y) * eye.zoom];
  const at = (p: LatLng) => seen(...onPaper(p));
  const trace = (points: LatLng[], closed: boolean) => {
    g.beginPath();
    points.forEach((p, i) => (i ? g.lineTo(...at(p)) : g.moveTo(...at(p))));
    if (closed) g.closePath();
  };
  /** Slanted lines over every area that is off limits, as on the map, and only where it is inside the zone. */
  const hatchOff = () => {
    g.strokeStyle = C.course;
    g.lineWidth = 4;
    for (const area of base.off ?? []) {
      g.save();
      trace(baseRing(base), true);
      g.clip();
      trace(area, true);
      g.stroke();
      g.clip();
      g.beginPath();
      // They stay where they are on the ground when the picture moves.
      const [x0, y0] = seen(whole.x, whole.y);
      for (let x = ((x0 + y0) % 24) - 24 - H; x < W; x += 24) {
        g.moveTo(x, H);
        g.lineTo(x + H, 0);
      }
      g.stroke();
      g.restore();
    }
  };
  /** Everything on the course, and nothing over the edge of it. */
  const course = (draw: () => void) => {
    g.lineJoin = g.lineCap = 'round';
    g.save();
    g.beginPath();
    g.rect(0, 300, W, 840);
    g.clip();
    draw();
    g.restore();
  };
  const ground = (fill: string, line: number) => {
    trace(baseRing(base), true);
    g.fillStyle = fill;
    g.fill();
    hatchOff();
    trace(baseRing(base), true);
    g.lineWidth = line;
    g.stroke();
  };

  /** Everyone's route in dots on the paper, without those too close together to see. Hunters come last, and so on top. */
  const legs = (['runner', 'hunter'] as const).flatMap((side) => players.flatMap((p) => {
    const hunting = (t: number) => p.startRole === 'hunter' || (p.caughtAt !== null && t >= p.caughtAt);
    const dots: [t: number, x: number, y: number][] = [];
    for (const [t, lat, lng] of replay.tracks[p.id] ?? []) {
      if (hunting(t) !== (side === 'hunter')) continue;
      const [x, y] = onPaper({ lat, lng });
      const last = dots.at(-1);
      if (!last || Math.hypot(x - last[1], y - last[2]) > 3) dots.push([t, x, y]);
    }
    return dots.length > 1 ? [{ side, dots }] : [];
  }));
  const route = (dots: [number, number, number][]) => {
    g.beginPath();
    dots.forEach(([, x, y], i) => (i ? g.lineTo(...seen(x, y)) : g.moveTo(...seen(x, y))));
  };
  const colourOf = (side: 'runner' | 'hunter') => (side === 'hunter' ? C.hunter : C.ink);

  /** Hunters are squares and runners are discs, as on the map. */
  const pip = (side: 'runner' | 'hunter', x: number, y: number) => {
    for (const [colour, size] of [[C.paper, 21], [colourOf(side), 15]] as const) {
      g.fillStyle = colour;
      g.beginPath();
      if (side === 'hunter') g.rect(x - size, y - size, size * 2, size * 2);
      else g.arc(x, y, size, 0, Math.PI * 2);
      g.fill();
    }
  };
  const cross = (x: number, y: number) => {
    g.beginPath();
    g.moveTo(x - 15, y - 15);
    g.lineTo(x + 15, y + 15);
    g.moveTo(x + 15, y - 15);
    g.lineTo(x - 15, y + 15);
    for (const [colour, width] of [[C.paper, 20], [C.course, 9]] as const) {
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.stroke();
    }
  };
  /** Where a runner was when it was over for them, or at the end. */
  const lastOf = (p: PublicPlayer): [number, number] | null => {
    const track = replay.tracks[p.id];
    if (!track?.length) return null;
    const [, lat, lng] = track.findLast((s) => p.caughtAt === null || s[0] <= p.caughtAt) ?? track[0];
    return at({ lat, lng });
  };

  const best = [...players].sort((a, b) => b.distance - a.distance)[0];
  const facts: [string, string][] = [
    [clock(game.endedAt - game.startedAt), 'played'],
    [String(players.filter((p) => p.startRole !== 'out').length), 'players'],
    [metres(Math.max(right - left, high - low)), 'wide'],
  ];
  if (best?.distance > 0) facts.push([metres(best.distance), `run by ${best.name}`]);
  // Between teams, the score is what people want to show.
  const teams = standings(state);
  const row = teams.length ? teams.map((t): [string, string] => [String(t.points), t.name]) : facts;
  const inset = teams.length ? 24 : 0;
  const cell = (W - EDGE * 2) / row.length;
  const footer = () => {
    row.forEach(([big, small], i) => {
      const x = EDGE + i * cell;
      write(big, x + inset, 1200, 62, 850, C.ink, cell - 24 - inset);
      write(small, x + inset, 1238, 28, 500, C.soft, cell - 24 - inset);
      if (!inset) return;
      g.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(`--team-${teams[i].id}`);
      g.fillRect(x, 1152, 10, 92);
    });
    write(SITE_NAME, EDGE, 1310, 38, 900, C.ink, 400);
    g.textAlign = 'right';
    write(location.host, W - EDGE, 1310, 30, 500, C.soft, 560);
    g.textAlign = 'left';
  };

  const poster = () => {
    eye = whole;
    const hunters = game.winner === 'hunters';
    const free = runners.filter((p) => p.caughtAt === null).length;
    banner(
      hunters ? 'Hunters win' : 'Runners win',
      verdictOf(game, players) ?? (hunters ? `All ${runners.length} caught in ${clock(game.endedAt - game.startedAt)}` : `${free} of ${runners.length} got away`),
      ...(hunters ? [C.hunter, C.ink] as const : [C.ink, C.paper] as const),
    );
    course(() => {
      ground(C.ground, 9);
      g.lineWidth = 3;
      g.setLineDash([14, 12]);
      for (const circle of replay.plan!.circles.slice(1)) {
        const ring = zoneRing(base, circle);
        if (ring.length < 3) continue;
        trace(ring, true);
        g.stroke();
      }
      g.setLineDash([]);
      for (const { side, dots } of legs) {
        route(dots);
        g.strokeStyle = C.paper;
        g.lineWidth = 12;
        g.stroke();
        g.strokeStyle = colourOf(side);
        g.lineWidth = 6;
        g.stroke();
      }
      // A cross where each runner was caught, and a dot where the rest were still standing.
      for (const p of runners) {
        const spot = lastOf(p);
        if (spot && p.caughtAt !== null) cross(...spot);
        else if (spot) pip('runner', ...spot);
      }
    });
    footer();
  };

  const news = logLines({ ...game, log: replay.log ?? [], players, teams: game.teams?.list ?? null })
    .filter((l) => l.big && l.at < game.endedAt - game.startedAt);
  const caught = (replay.log ?? []).flatMap((e) => {
    const spot = e.kind === 'caught' && placeAt(replay.tracks[e.id] ?? [], e.at);
    return spot ? [{ at: e.at, spot }] : [];
  });

  /** The picture that goes with each size of the zone, as the replay's map has them. */
  const views = replay.plan!.circles.map((circle, i) => {
    const ring = i ? zoneRing(base, circle).map(onPaper) : [];
    if (ring.length < 3) return whole;
    const [l, r] = [Math.min(...ring.map((p) => p[0])), Math.max(...ring.map((p) => p[0]))];
    const [t, b] = [Math.min(...ring.map((p) => p[1])), Math.max(...ring.map((p) => p[1]))];
    return { x: (l + r) / 2, y: (t + b) / 2, zoom: Math.max(1, Math.min(CLOSEST / k, (box.w / (r - l)) * 0.96, (box.h / (b - t)) * 0.96)) };
  });
  const close = closeUp(game, players, replay);
  /** Between two pictures it is a little of both, so that it sets off and arrives gently. */
  const eyeAt = (t: number, pace: number) => {
    let x = 0, y = 0, zoom = 0, all = 0;
    // Many small steps, or it would stutter from one frame of the video to the next.
    for (let i = -49; i <= 49; i++) {
      const view = views[close(t + (i / 100) * GLIDE * pace)];
      const much = 1 + Math.cos((i / 50) * Math.PI);
      x += view.x * much;
      y += view.y * much;
      zoom += Math.log(view.zoom) * much;
      all += much;
    }
    return { x: x / all, y: y / all, zoom: Math.exp(zoom / all) };
  };

  /** The chase at one moment, when `pace` milliseconds of the game go by in each one of the video. */
  const moment = (t: number, pace: number) => {
    eye = eyeAt(t, pace);
    const line = news.findLast((l) => l.at <= t - game.startedAt && t - game.startedAt - l.at < NEWS * pace);
    const free = runners.filter((p) => (p.caughtAt === null || t < p.caughtAt) && !waitingAt(replay.freed, p.id, t)).length;
    banner(clock(t - game.startedAt), line?.text ?? `${free} of ${runners.length} still free`, ...(line?.side === 'hunter' ? [C.hunter, C.ink] as const : [C.ink, C.paper] as const));
    course(() => {
      ground(C.closed, 3);
      const ring = zoneRing(base, circleAt(zoneStateAt(replay.plan!, t), t));
      if (ring.length > 2) {
        trace(ring, true);
        g.fillStyle = C.ground;
        g.fill();
        g.save();
        g.clip();
        hatchOff();
        g.restore();
        trace(ring, true);
        g.strokeStyle = C.course;
        g.lineWidth = 9;
        g.stroke();
      }
      // The way they came fades into the paper, and the last bit of it stands out.
      const tail = t - Math.max(20_000, 900 * pace);
      for (const { side, dots } of legs) {
        const past = dots.filter(([when]) => when <= t);
        if (past.length < 2) continue;
        g.strokeStyle = colourOf(side);
        g.lineWidth = 5;
        g.globalAlpha = 0.18;
        route(past);
        g.stroke();
        g.globalAlpha = 1;
        const recent = past.filter(([when]) => when >= tail);
        if (recent.length < 2) continue;
        g.lineWidth = 8;
        route(recent);
        g.stroke();
      }
      for (const p of runners) {
        const spot = p.caughtAt !== null && t >= p.caughtAt && lastOf(p);
        if (spot) cross(...spot);
      }
      for (const c of caught) {
        const age = (t - c.at) / pace / NEWS;
        if (age < 0 || age >= 1) continue;
        g.globalAlpha = 1 - age;
        g.strokeStyle = C.hunter;
        g.lineWidth = 14 * (1 - age) + 2;
        g.beginPath();
        g.arc(...at(c.spot), 24 + 110 * age * (2 - age), 0, Math.PI * 2);
        g.stroke();
        g.globalAlpha = 1;
      }
      const chase = chaseAt(game, players, replay, t);
      for (const side of ['runner', 'hunter'] as const) {
        for (const one of chase) if (one.side === side) pip(side, ...at(one.here));
      }
    });
    footer();
  };
  return { poster, moment };
}
