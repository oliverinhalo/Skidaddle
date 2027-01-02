import { type LatLng, distance } from './geo';
import { type ZoneState, circleAt, finalRadius } from './zone';

/** What a hunter can ask about the last ping, in a game where pings show no spots. */
export const ASKS = ['near', 'north', 'east', 'middle'] as const;
export type Ask = (typeof ASKS)[number];

/** How many each hunter may ask at each ping. */
export const ASKS_EACH = 2;
/** Shorter than this between pings, and there is no time to ask, think and run. In seconds. */
export const ASKS_TIME = 60;

/**
 * A question and what came of it. Yes means within `metres` of `at`, or further north or east than that.
 * For `middle` that is the middle of the zone, and how far from it the hunter was.
 */
export interface Clue {
  by: string;
  ask: Ask;
  at: LatLng;
  metres: number;
  /** Runners. Whoever is in neither was not seen by the ping. */
  yes: string[];
  no: string[];
}

/** What the hunters have found out about the last ping. */
export interface Asking {
  /** When the ping was. Where everyone was then is what they ask about. */
  at: number;
  /** How far "near" is, in metres. */
  near: number;
  /** How many questions you have left. */
  left: number;
  clues: Clue[];
}

export const isYes = ({ ask, at, metres }: Pick<Clue, 'ask' | 'at' | 'metres'>, spot: LatLng) =>
  ask === 'north' ? spot.lat > at.lat : ask === 'east' ? spot.lng > at.lng : distance(spot, at) <= metres;

/** Whether somebody could have been there, by every answer about them. */
export const mayBe = (clues: Clue[], id: string, spot: LatLng) =>
  clues.every((c) => (c.yes.includes(id) ? isYes(c, spot) : !c.no.includes(id) || !isYes(c, spot)));

const ROUND = [10, 15, 20, 30, 40, 50, 75, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 4000];
/** How far "near" is in a zone of this size: far enough that a yes is not luck, and near enough to be worth something. */
export function askRange(zone: ZoneState, now: number): number {
  const wanted = 0.4 * Math.min(finalRadius(zone.base, 100), circleAt(zone, now).r);
  return ROUND.reduce((best, n) => (Math.abs(n - wanted) < Math.abs(best - wanted) ? n : best));
}
