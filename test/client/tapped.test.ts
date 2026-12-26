import type { Map as MapLibre } from 'maplibre-gl';
import { describe, expect, it } from 'vitest';
import { PLACES, tapped } from '../../src/client/map/tapped';
import { type LatLng, type XY, fromXY, ringArea, toXY } from '../../src/shared/geo';
import { checkZone } from '../../src/shared/zone';

const MID: LatLng = { lat: 51.5, lng: -0.16 };
const at = (x: number, y: number) => fromXY({ x, y }, MID);
const box = (left: number, low: number, right: number, high: number) =>
  [[left, low], [right, low], [right, high], [left, high], [left, low]].map(([x, y]) => {
    const p = at(x, y);
    return [p.lng, p.lat];
  });
interface Area { layer: string; kind: string; id: number; rings: number[][][] }
const area = (layer: string, kind: string, id: number, ...rings: number[][][]): Area => ({ layer, kind, id, rings });

/** As much of a map as is asked: what is loaded, and this many metres of it on the screen each way. */
const map = (areas: Area[], view = 1000) => ({
  getSource: () => ({}),
  getZoom: () => 15.2,
  getBounds: () => {
    const [a, b] = [at(-view, -view), at(view, view)];
    return { getWest: () => a.lng, getEast: () => b.lng, getSouth: () => a.lat, getNorth: () => b.lat };
  },
  querySourceFeatures: (_: string, { sourceLayer }: { sourceLayer: string }) => areas.filter((a) => a.layer === sourceLayer).map((a) => ({
    id: a.id, properties: { class: a.kind, subclass: a.layer === 'landcover' ? a.kind : undefined }, geometry: { type: 'Polygon', coordinates: a.rings },
  })),
}) as unknown as MapLibre;
const fits = (points: LatLng[]) => typeof checkZone({ type: 'polygon', points }) !== 'string';
const tap = (areas: Area[], x = 0, y = 0, view?: number) => {
  const found = tapped(map(areas, view), at(x, y), PLACES, 16, fits);
  return found && [found.name, Math.round(Math.sqrt(ringArea(found.points.map((p): XY => toXY(p, MID)))) / 10) * 10];
};

const park = area('landcover', 'park', 1, box(-400, -400, 400, 400));
const wood = area('landcover', 'wood', 2, box(-600, -100, 600, 100));
const homes = area('landuse', 'residential', 3, box(-900, -900, 900, 900));
const lake = area('water', 'lake', 4, box(-50, -50, 50, 50));

describe('what somebody means by a tap on the map', () => {
  it('is the park, whatever else is there', () => {
    expect(tap([homes, wood, lake, park, area('landuse', 'pitch', 5, box(-60, -60, 60, 60))])).toEqual(['park', 800]);
  });

  it('is only the park that was tapped, and not the one next to it', () => {
    const next = area('landcover', 'park', 9, box(395, -400, 900, 400));
    expect(tap([park, next])).toEqual(['park', 800]);
  });

  it('is whatever else there is to play in, where there is no park', () => {
    expect(tap([homes, wood], 500)).toEqual(['wood', 490]);
    expect(tap([homes, area('landuse', 'school', 6, box(-100, -100, 100, 100))])).toEqual(['school', 200]);
  });

  it('is nothing among houses, on water, or in a hole in the park', () => {
    expect(tap([homes, lake])).toBeNull();
    expect(tap([area('landcover', 'park', 1, box(-400, -400, 400, 400), box(-50, -50, 50, 50))])).toBeNull();
    expect(tap([])).toBeNull();
  });

  it('passes over what is too small to play in', () => {
    expect(tap([wood, area('landuse', 'playground', 7, box(-15, -15, 15, 15))])).toEqual(['wood', 490]);
  });

  it('says when it goes on past the edge of what is loaded', () => {
    expect(tap([area('landcover', 'park', 1, box(-6000, -400, 400, 400))])).toEqual(['park', 0]);
    expect(tap([area('landcover', 'park', 1, box(-6000, -400, 400, 400))], 0, 0, 7000)?.[1]).toBeGreaterThan(2000);
  });
});
