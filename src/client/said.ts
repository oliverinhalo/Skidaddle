import type { Line } from '../shared/protocol';

/** A minute's talk, and the time it takes to write it down. What was said before that is no news. */
const OLD = 80_000;

export interface News {
  line: Line;
  /** How many letters are new. */
  more: number;
  /** The first that is heard of this line. */
  first: boolean;
  /** No more words will come. True once for each line. */
  over: boolean;
}

/** Keeps up with lines that grow while somebody talks, so that every word is news once. */
export class Said {
  private known = new Map<number, Line>();

  news(lines: Line[], now: number): News[] {
    return lines.flatMap((line) => {
      const was = this.known.get(line.id);
      if (!line.said || was === line) return [];
      this.known.set(line.id, line);
      const more = line.text.length - (was?.text.length ?? 0);
      const over = line.said === 'whole' && was?.said !== 'whole';
      return now - line.at > OLD || (!more && !over) ? [] : [{ line, more, first: !was, over }];
    });
  }
}

/** Long enough to read that many letters, for somebody who has just looked up from the path. */
export const readingTime = (letters: number) => Math.min(12_000, Math.max(4200, 2500 + letters * 60));
