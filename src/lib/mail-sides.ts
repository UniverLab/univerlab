// The two sides of a letter that does not fit one sheet — pure decisions, no
// DOM. The mailbox script measures (the caller passes the three checks) and
// paints the result: the front keeps the start of the text, the back the rest.

import { fitText } from './mail';

/** The checks the mailbox script answers from the page's own layout. */
export interface SideMeasure {
  /** Does this text fit the front's body, with everything else on the front? */
  fitsFront: (candidate: string) => boolean;
  /** How many lines this text takes on the back's body. */
  backLines: (candidate: string) => number;
  /** Does this text fit the back's body, with everything else on the back? */
  fitsBack: (candidate: string) => boolean;
}

export interface SideSplit {
  /** The start of the text, ending on the last word that fits the front. */
  front: string;
  /** The whitespace between the two parts: `front + gap + back` is the text. */
  gap: string;
  /** The rest of the text; cut with an ellipsis only when it does not fit. */
  back: string;
  /** True when the back's text had to be cut to fit. */
  cut: boolean;
}

/** Word boundaries: the index just after each word of `text`. */
function wordEnds(text: string): number[] {
  return [...text.matchAll(/\S+/g)].map((m) => (m.index ?? 0) + m[0].length);
}

/**
 * Split `text` between the front and the back of a letter.
 *
 * The front takes the longest run of whole words that fits it. The back must
 * hold at least two lines of text, so words are handed back to the front one
 * at a time until it does (or the front is empty). Only if the back still does
 * not fit is its text cut, with the same `fitText` a single sheet uses.
 * `front` is empty when not even one word fits the front: the caller then
 * shows the whole letter on one side, cut.
 */
export function splitSides(text: string, m: SideMeasure): SideSplit {
  const ends = wordEnds(text);
  if (!ends.length) return { front: '', gap: '', back: '', cut: false };

  // The longest prefix of whole words that fits the front (fit is monotone in
  // length, so a binary search finds it).
  const prefix = (n: number) => text.slice(0, ends[n - 1]);
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (m.fitsFront(prefix(mid))) low = mid;
    else high = mid - 1;
  }

  // Words move from the front to the back until the back holds two lines.
  const rest = (n: number) => {
    const after = text.slice(ends[n - 1]);
    const gap = /^\s*/.exec(after)?.[0] ?? '';
    return { gap, back: after.slice(gap.length) };
  };
  let n = low;
  while (n > 0 && m.backLines(rest(n).back) < 2) n -= 1;
  if (n === 0) return { front: '', gap: '', back: text, cut: false };

  const { gap, back } = rest(n);
  if (m.fitsBack(back)) return { front: prefix(n), gap, back, cut: false };
  return { front: prefix(n), gap, back: fitText(back, m.fitsBack), cut: true };
}
