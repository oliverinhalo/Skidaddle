import { SITE_NAME } from '../shared/vars';

export interface Entry {
  code: string;
  host: string;
  at: number;
  /** Milliseconds from the start until it is over. */
  lasts: number;
  /** When the game was made. A code is used again once its game is gone. */
  made: number;
  /** Where people join it. */
  link: string;
}

const stamp = (at: number) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '');
const words = (text: string) => text.replace(/[\\;,]/g, '\\$&').replace(/\s+/g, ' ');

const encoder = new TextEncoder();
/** No line may be longer than 75 bytes. What goes over that carries on in the next, behind a space. */
function fold(line: string): string {
  let size = 0;
  let out = '';
  for (const char of line) {
    const more = encoder.encode(char).length;
    if (size + more > 75) {
      out += '\r\n ';
      size = 1;
    }
    out += char;
    size += more;
  }
  return out;
}

/** One planned game, as a file that any calendar can read. Adding it again after the time has changed moves it. */
export const calendarFile = ({ code, host, at, lasts, made, link }: Entry, now: number): string => [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  `PRODID:-//${SITE_NAME}//${SITE_NAME}//EN`,
  'METHOD:PUBLISH',
  'BEGIN:VEVENT',
  `UID:${code}-${made}@${new URL(link).hostname}`,
  `DTSTAMP:${stamp(now)}`,
  `SEQUENCE:${Math.max(0, Math.floor((now - made) / 1000))}`,
  `DTSTART:${stamp(at)}`,
  `DTEND:${stamp(at + lasts)}`,
  `SUMMARY:${words(host ? `${SITE_NAME} with ${host}` : SITE_NAME)}`,
  `DESCRIPTION:${words(`The code is ${code}. Open this to join`)}: ${link}`,
  `URL:${link}`,
  'BEGIN:VALARM',
  'ACTION:DISPLAY',
  `DESCRIPTION:${SITE_NAME}`,
  'TRIGGER:-PT1H',
  'END:VALARM',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].map(fold).join('\r\n');
