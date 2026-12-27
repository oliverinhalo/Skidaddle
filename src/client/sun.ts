import type { LatLng } from '../shared/geo';

const RAD = Math.PI / 180;
/** Noon on 1 January 2000, which the sums below count from. */
const EPOCH = 946_728_000_000;

/** How high the sun stands, in degrees above the horizon. Right to a small part of a degree, which is a minute or so. */
export function sunHeight(when: number, { lat, lng }: LatLng): number {
  const days = (when - EPOCH) / 86_400_000;
  const orbit = (357.529 + 0.98560028 * days) * RAD;
  const along = (280.459 + 0.98564736 * days + 1.915 * Math.sin(orbit) + 0.02 * Math.sin(2 * orbit)) * RAD;
  const tilt = 23.439 * RAD;
  const north = Math.asin(Math.sin(tilt) * Math.sin(along));
  const east = Math.atan2(Math.cos(tilt) * Math.sin(along), Math.cos(along));
  const turned = (280.46062 + 360.98564737 * days + lng) * RAD - east;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(north) + Math.cos(lat * RAD) * Math.cos(north) * Math.cos(turned)) / RAD;
}

/** The sun is this far down when the last of the light goes, about half an hour after it sets. */
const DARK = -6;

export const isDark = (when: number, at: LatLng) => sunHeight(when, at) < DARK;

/** When it gets dark there, if that is between these two times. Null as well if it is dark already. */
export function darkBetween(from: number, to: number, at: LatLng): number | null {
  if (isDark(from, at)) return null;
  for (let when = from; when <= to; when += 60_000) if (isDark(when, at)) return when;
  return null;
}
