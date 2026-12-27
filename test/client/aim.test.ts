import { describe, expect, it } from 'vitest';
import { aim } from '../../src/client/map/aim';

const W = 390, H = 844;
const room = { top: 104, bottom: 330, left: 28, right: 28 };
/** A circle, a thousandth of a map width across. */
const ring = Array.from({ length: 64 }, (_, i): [number, number] => [
  0.5 + 0.0005 * Math.cos((i * Math.PI) / 32),
  0.33 + 0.0005 * Math.sin((i * Math.PI) / 32),
]);

/** Where the places come out on the screen, worked out the long way: turn the ground, then look at it from the eye. */
function box(places: [number, number][], view: { zoom: number; x: number; y: number }, lean: number) {
  const scale = 512 * 2 ** view.zoom, a = (lean * Math.PI) / 180, eye = 1.5 * H;
  const seen = places.map(([x, y]) => {
    const right = (x - view.x / 512) * scale, down = (y - view.y / 512) * scale;
    const point = [right, down * Math.cos(a), -down * Math.sin(a)];
    const near = eye / (eye + point[2]);
    return [W / 2 + point[0] * near, H / 2 + point[1] * near];
  });
  const xs = seen.map(([x]) => x), ys = seen.map(([, y]) => y);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

describe('aim', () => {
  for (const lean of [0, 30, 60]) {
    it(`fills the room and stays in the middle of it, leaning ${lean} degrees`, () => {
      const { left, right, top, bottom } = box(ring, aim(ring, W, H, room, lean, 17.5)!, lean);
      expect((left + right) / 2).toBeCloseTo(W / 2, 1);
      expect((top + bottom) / 2).toBeCloseTo((room.top + H - room.bottom) / 2, 1);
      const wide = (right - left) / (W - room.left - room.right), high = (bottom - top) / (H - room.top - room.bottom);
      expect(Math.max(wide, high)).toBeCloseTo(1, 3);
    });
  }

  it('comes no closer than it may, also for one place', () => {
    const { zoom, x, y } = aim([[0.5, 0.33]], W, H, room, 30, 17.5)!;
    expect(zoom).toBeCloseTo(17.5, 6);
    const at = box([[0.5, 0.33]], { zoom, x, y }, 30);
    expect(at.left).toBeCloseTo(W / 2, 1);
    expect(at.top).toBeCloseTo((room.top + H - room.bottom) / 2, 1);
  });

  it('has nothing to say about a map that is not on the screen', () => {
    expect(aim(ring, 0, 0, room, 30, 17.5)).toBeNull();
    expect(aim([], W, H, room, 30, 17.5)).toBeNull();
  });
});
