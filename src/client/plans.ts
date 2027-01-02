// A game planned for later: the words for when it is, and where to put it so that nobody forgets.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** From this long before a planned game, its lobby is one like any other. */
export const SOON = 30 * MINUTE;

export const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const words = (at: number, options: Intl.DateTimeFormatOptions) => new Date(at).toLocaleDateString('en-GB', options);

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** Rounded, because one day in spring has 23 hours and one in autumn 25. */
const daysTo = (at: number, now: number) => Math.round((midnight(at) - midnight(now)) / DAY);

/** For somebody who may read it on another day. */
export const fullDay = (at: number) => `${words(at, { weekday: 'long' })} ${words(at, { day: 'numeric', month: 'long' })} at ${timeOf(at)}`;

/** The shortest that leaves no doubt today. */
export function dayAndTime(at: number, now: number): string {
  const days = daysTo(at, now);
  if (days > 6 || days < 0) return fullDay(at);
  return `${days === 0 ? 'today' : days === 1 ? 'tomorrow' : words(at, { weekday: 'long' })} at ${timeOf(at)}`;
}

/** On the day itself. Before that, the day says enough. */
export function timeLeft(at: number, now: number): string {
  const left = at - now;
  if (left < HOUR) return `In ${Math.max(1, Math.round(left / MINUTE))} min.`;
  const hours = Math.round(left / HOUR);
  return hours < 12 ? `In ${hours} hour${hours === 1 ? '' : 's'}.` : '';
}

export const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** So many days on from this one, at a whole hour. */
const later = (now: number, days: number, hour: number) => {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return d.setHours(hour, 0, 0, 0);
};

/** The times people are most likely to want: three, and the soonest first. */
export function ideas(now: number): number[] {
  const today = new Date(now).getDay();
  const weekend = [6, 7].map((day) => later(now, (day - today + 7) % 7, 14));
  const evenings = [0, 1, 2, 3].map((days) => later(now, days, 18));
  const open = (at: number) => at - now > HOUR;
  const first = [evenings[0], ...weekend].filter(open);
  return [...new Set([...first, ...evenings.filter(open)])].slice(0, 3).sort((a, b) => a - b);
}

/** What a field for a day and a time works with: this phone's own clock, to the minute. */
export function forField(at: number): string {
  const d = new Date(at);
  return new Date(at - d.getTimezoneOffset() * MINUTE).toISOString().slice(0, 16);
}
