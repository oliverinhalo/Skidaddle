import type { StyleSpecification } from 'maplibre-gl';

export type Theme = 'day' | 'night';

/**
 * A quiet map, so that the zone and the people on it are what stands out: pale land, soft greens, white roads with a thin
 * edge, and buildings hardly darker than the ground. Everyone here is on foot, so paths are drawn more clearly than on
 * a map for drivers.
 */
const INK = {
  day: {
    ground: '#f4f2ed', built: '#efece6', green: '#dbebc8', park: '#cde6b7', wood: '#b9d9a3', sand: '#f3e7c6',
    water: '#a5d7ef', waterLine: '#84c4e3', pitch: '#bfdfa9',
    road: '#ffffff', roadMain: '#ffeab0', casing: '#d3cdc1', mainCasing: '#e3bf62', path: '#94846c', pathCase: '#fffdf8', rail: '#bdb7ae',
    building: '#e4dfd6', buildingTop: '#d8d2c7',
    label: '#5f5b55', halo: '#ffffff', place: '#1f1f22', waterLabel: '#24688f', parkLabel: '#3b6b2c',
  },
  night: {
    ground: '#212327', built: '#25282c', green: '#22322a', park: '#23392c', wood: '#1c3b29', sand: '#37342b',
    water: '#14334d', waterLine: '#225073', pitch: '#2a4a36',
    road: '#4a4e56', roadMain: '#696d76', casing: '#17191c', mainCasing: '#17191c', path: '#8d897f', pathCase: '#1b1d20', rail: '#50545a',
    building: '#31353b', buildingTop: '#3d424a',
    label: '#b9bcc2', halo: '#1a1c1f', place: '#ffffff', waterLabel: '#86bbdd', parkLabel: '#95c9a2',
  },
};

/** The phone's own letters, as everywhere else. The map reads the weight from the first name, which is of no real font. */
const face = (weight: string) => [`Map ${weight}`, '-apple-system', 'system-ui', 'Roboto', 'sans-serif'];

type Stops = (number | [number, number])[];
const width = (...stops: [number, number][]) =>
  ['interpolate', ['exponential', 1.6], ['zoom'], ...(stops.flat() as Stops)] as unknown as number;

/** Our own look over OpenFreeMap's free vector tiles: no key, no quota. */
export function mapStyle(theme: Theme): StyleSpecification {
  const c = INK[theme];
  const name = ['coalesce', ['get', 'name:latin'], ['get', 'name']] as unknown as string;
  const cls = (...v: string[]) => ['match', ['get', 'class'], v, true, false] as never;
  const src = 'osm';
  const major = ['motorway', 'trunk', 'primary'];
  const mid = ['secondary', 'tertiary'];
  const minor = ['minor', 'service', 'track', 'busway'];
  const paths = ['all', ['==', ['geometry-type'], 'LineString'], cls('path')] as never;
  const round = { 'line-cap': 'round', 'line-join': 'round' } as const;

  return {
    version: 8,
    sources: { [src]: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
    light: { anchor: 'viewport', color: '#ffffff', intensity: theme === 'day' ? 0.25 : 0.35 },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      { id: 'built', type: 'fill', source: src, 'source-layer': 'landuse', filter: cls('residential', 'commercial', 'industrial', 'retail'), paint: { 'fill-color': c.built } },
      { id: 'grass', type: 'fill', source: src, 'source-layer': 'landcover', filter: cls('grass', 'farmland', 'wetland'), paint: { 'fill-color': c.green, 'fill-opacity': 0.8 } },
      { id: 'sand', type: 'fill', source: src, 'source-layer': 'landcover', filter: cls('sand'), paint: { 'fill-color': c.sand } },
      { id: 'park', type: 'fill', source: src, 'source-layer': 'park', paint: { 'fill-color': c.park } },
      { id: 'cemetery', type: 'fill', source: src, 'source-layer': 'landuse', filter: cls('cemetery', 'playground', 'zoo'), paint: { 'fill-color': c.park } },
      { id: 'wood', type: 'fill', source: src, 'source-layer': 'landcover', filter: cls('wood'), paint: { 'fill-color': c.wood, 'fill-opacity': 0.8 } },
      { id: 'pitch', type: 'fill', source: src, 'source-layer': 'landuse', filter: cls('pitch', 'track', 'stadium'), paint: { 'fill-color': c.pitch } },
      { id: 'water', type: 'fill', source: src, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'fill-color': c.water } },
      { id: 'shore', type: 'line', source: src, 'source-layer': 'water', filter: ['!=', ['get', 'brunnel'], 'tunnel'], paint: { 'line-color': c.waterLine, 'line-width': width([13, 0.6], [18, 2.5]) } },
      { id: 'waterway', type: 'line', source: src, 'source-layer': 'waterway', filter: ['!=', ['get', 'brunnel'], 'tunnel'], layout: round, paint: { 'line-color': c.waterLine, 'line-width': width([12, 1], [18, 6]) } },
      { id: 'pier', type: 'fill', source: src, 'source-layer': 'transportation', filter: ['all', ['==', ['geometry-type'], 'Polygon'], cls('pier', 'path')], paint: { 'fill-color': c.road } },
      { id: 'rail', type: 'line', source: src, 'source-layer': 'transportation', filter: cls('rail', 'transit'), paint: { 'line-color': c.rail, 'line-width': width([13, 0.6], [18, 3]) } },
      { id: 'path-case', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 14.5, filter: paths, layout: round, paint: { 'line-color': c.pathCase, 'line-width': width([14.5, 1.8], [18, 6]) } },
      { id: 'path', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 13.5, filter: paths, layout: round, paint: { 'line-color': c.path, 'line-width': width([14, 0.8], [18, 2]), 'line-dasharray': [0.1, 2.4] } },
      { id: 'minor-case', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 14, filter: cls(...minor), layout: round, paint: { 'line-color': c.casing, 'line-width': width([14, 2.6], [18, 13.6]) } },
      { id: 'mid-case', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 11, filter: cls(...mid), layout: round, paint: { 'line-color': c.casing, 'line-width': width([11, 1.5], [14, 4.8], [18, 20.4]) } },
      { id: 'major-case', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 7, filter: cls(...major), layout: round, paint: { 'line-color': c.mainCasing, 'line-width': width([7, 1], [14, 6.8], [18, 25.6]) } },
      { id: 'minor', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 12.5, filter: cls(...minor), layout: round, paint: { 'line-color': c.road, 'line-width': width([12.5, 0.6], [14, 1.7], [18, 12.5]) } },
      { id: 'mid', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 10, filter: cls(...mid), layout: round, paint: { 'line-color': c.road, 'line-width': width([10, 0.6], [14, 3.8], [18, 19]) } },
      { id: 'major', type: 'line', source: src, 'source-layer': 'transportation', minzoom: 6, filter: cls(...major), layout: round, paint: { 'line-color': c.roadMain, 'line-width': width([6, 0.6], [14, 5.8], [18, 24]) } },
      {
        id: 'buildings', type: 'fill-extrusion', source: src, 'source-layer': 'building', minzoom: 14,
        filter: ['!=', ['get', 'hide_3d'], true],
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6], 0, c.building, 40, c.buildingTop],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['*', 0.7, ['coalesce', ['get', 'render_height'], 6]]],
          'fill-extrusion-base': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['*', 0.7, ['coalesce', ['get', 'render_min_height'], 0]]],
          'fill-extrusion-opacity': 1,
        },
      },
      {
        id: 'water-name', type: 'symbol', source: src, 'source-layer': 'water_name', minzoom: 12,
        layout: { 'text-field': name, 'text-font': face('Medium Italic'), 'text-size': 12.5, 'text-max-width': 6 },
        paint: { 'text-color': c.waterLabel, 'text-halo-color': c.water, 'text-halo-width': 1 },
      },
      {
        id: 'street-name', type: 'symbol', source: src, 'source-layer': 'transportation_name', minzoom: 14.5,
        layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': face('Medium'), 'text-size': width([14, 10.5], [18, 13.5]), 'symbol-spacing': 320 },
        paint: { 'text-color': c.label, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
      },
      {
        id: 'spot-name', type: 'symbol', source: src, 'source-layer': 'poi', minzoom: 15.5,
        filter: ['all', ['<=', ['coalesce', ['get', 'rank'], 99], 12], cls('park', 'attraction', 'museum', 'school', 'college', 'stadium', 'railway', 'library', 'place_of_worship', 'castle', 'playground')],
        layout: { 'text-field': name, 'text-font': face('Medium'), 'text-size': 11.5, 'text-max-width': 7, 'text-padding': 12 },
        paint: { 'text-color': ['match', ['get', 'class'], 'park', c.parkLabel, c.label], 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
      },
      {
        id: 'place-name', type: 'symbol', source: src, 'source-layer': 'place', maxzoom: 15.5,
        filter: cls('city', 'town', 'village', 'suburb', 'quarter', 'neighbourhood', 'country'),
        layout: {
          'text-field': name, 'text-font': face('Semibold'), 'text-max-width': 7, 'text-padding': 14,
          'text-size': ['match', ['get', 'class'], 'country', 15, 'city', 16, 'town', 14, 12],
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        },
        paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 1.6 },
      },
    ],
  };
}
