// The mail queue — pure decisions about what waits in the mailbox, what has
// been opened today and what each letter carries. No DOM here; the mailbox
// script runs these and paints the result.

import { dayKey, passagesText, summaryText } from './science-filter';
import { entryTexts } from './field-notes';

/** One announcement of the public feed (GET https://announcements.univerlab.org). */
export interface Announcement {
  id: string;
  /** ISO timestamp of publication. */
  date: string;
  title: string;
  body: string;
  title_es?: string | null;
  body_es?: string | null;
  type?: string | null;
  topic?: string | null;
  link?: string | null;
}

/** What a lab letter needs to know about the experiment it belongs to. */
export interface ExperimentInfo {
  id: string;
  name: string;
  number: string;
  essenceHex: string;
}

/** Lab mail: an announcement from the lab, airmail-bordered in its
 *  experiment's colour (or the lab's own garnet when it names no experiment). */
export interface LabLetter {
  kind: 'lab';
  id: string;
  title: string;
  /** First paragraph of the entry, ready to type. */
  body: string;
  type: string;
  link: string;
  /** ISO publication date — its postmark carries today, its age is this. */
  date: string;
  /** The experiment of the entry's topic, when the topic is one. */
  exp?: ExperimentInfo;
}

/** A letter from the past: today's science fact, written the day it happened
 *  and many years on its way. */
export interface PastLetter {
  kind: 'past';
  id: string;
  year: string;
  text: string;
  link: string;
  /** The event's own page summary, when the feed carried one. */
  summary?: string;
  /** True when the extract held more than `summary` shows. */
  summaryCut?: boolean;
  /** The fallback body when the event has no text of its own: one passage
   *  per linked page that carries text, each naming its source page. */
  passages?: { page: string; text: string }[];
  /** What the fact is: an event (the default) or, when the day has none, a
   *  birth or a death of science. */
  factKind?: 'event' | 'born' | 'died';
  /** The person a birth or a death names: the fact's page title. */
  name?: string;
}

export type MailLetter = LabLetter | PastLetter;

const DAY = 86400000;
/** Lab mail stays fresh a week: older entries are not worth the slot. */
export const LAB_MAIL_MAX_AGE_MS = 7 * DAY;

/** A new arrival goes first in the queue (and never duplicates an id). */
export function enqueue(queue: MailLetter[], letter: MailLetter): MailLetter[] {
  return [letter, ...queue.filter((l) => l.id !== letter.id)];
}

/** Letter ids opened on `day`, remembered per day in localStorage. */
export function readOpened(day: string = dayKey()): string[] {
  try {
    const raw = localStorage.getItem(`univerlab-mail-${day}`);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch (e) {
    return [];
  }
}

export function writeOpened(ids: string[], day: string = dayKey()): void {
  try {
    localStorage.setItem(`univerlab-mail-${day}`, JSON.stringify(ids));
  } catch (e) {}
}

/** Lab letters opened in this browser, kept across days: a release letter
 *  opened once never comes back the next morning. Only the newest ids are
 *  kept — the API's own window (7 days, 5 entries) is far smaller. */
export const LAB_SEEN_KEY = 'univerlab-mail-lab';
export const LAB_SEEN_MAX = 50;

export function readLabSeen(): string[] {
  try {
    const raw = localStorage.getItem(LAB_SEEN_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : [];
  } catch (e) {
    return [];
  }
}

export function writeLabSeen(ids: string[]): void {
  try {
    localStorage.setItem(LAB_SEEN_KEY, JSON.stringify(ids.slice(-LAB_SEEN_MAX)));
  } catch (e) {}
}

export function isSeen(id: string, opened: string[]): boolean {
  return opened.indexOf(id) !== -1;
}

/** Remember one more opened letter without losing the ones already marked. */
export function markSeen(id: string, opened: string[]): string[] {
  return isSeen(id, opened) ? opened : opened.concat(id);
}

/** The entry's first paragraph — what the letter types out. */
export function firstParagraph(body: string): string {
  const text = (body || '').trim();
  if (!text) return '';
  return text.split(/\n{2,}/)[0].trim();
}

/** Today's lab mail: the entries published in the last 7 days that this
 *  browser has not opened, newest first, each wearing its experiment. */
export function labLetters(
  entries: Announcement[],
  opened: string[],
  now: Date,
  exps: ExperimentInfo[],
  lang: 'en' | 'es' = 'en',
): LabLetter[] {
  const floor = now.getTime() - LAB_MAIL_MAX_AGE_MS;
  return (entries || [])
    .filter((e) => {
      const t = Date.parse(e?.date || '');
      return Number.isFinite(t) && t >= floor && !isSeen(e.id, opened);
    })
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .map((e) => {
      const topic = typeof e.topic === 'string' ? e.topic.toLowerCase() : '';
      const exp = exps.find((x) => x.id === topic);
      const texts = entryTexts(e, lang);
      return {
        kind: 'lab' as const,
        id: e.id,
        title: texts.title,
        body: firstParagraph(texts.body),
        type: e.type || '',
        // The letter opens its own announcement first on the classifieds page.
        link: `${lang === 'es' ? '/es' : ''}/newspaper/?entry=${encodeURIComponent(e.id)}#lab`,
        date: e.date,
        exp,
      };
    });
}

/** Today's letter from the past: one per day, id bound to the calendar day. */
export function pastLetter(
  fact: {
    year: string;
    text: string;
    link: string;
    summary?: string;
    summaryCut?: boolean;
    passages?: { page: string; text: string }[];
    kind?: 'event' | 'born' | 'died';
    page?: string;
  },
  now: Date,
): PastLetter {
  const person = fact.kind === 'born' || fact.kind === 'died';
  return {
    kind: 'past',
    id: `past-${dayKey(now)}`,
    year: fact.year,
    text: fact.text,
    link: fact.link,
    ...(fact.summary !== undefined ? { summary: fact.summary } : {}),
    ...(fact.summaryCut !== undefined ? { summaryCut: fact.summaryCut } : {}),
    ...(fact.passages !== undefined ? { passages: fact.passages } : {}),
    ...(person ? { factKind: fact.kind, name: fact.page || '' } : {}),
  };
}

/** How a past letter prints: with a summary, the one-line text is the
 *  headline and the summary the body; with passages, the text is the
 *  headline and the passages the body; with neither, the text is the body. */
export interface PastLetterParts {
  headline: string;
  body: string;
  linkLabel: string;
}

/** The copy a past letter prints with; the birth and death keys are only
 *  read when the day had no event. */
export interface PastLetterCopy {
  readWikipedia: string;
  continuesWikipedia: string;
  bornHead?: string;
  diedHead?: string;
  bornNone?: string;
  diedNone?: string;
}

export function pastLetterParts(l: PastLetter, copy: PastLetterCopy): PastLetterParts {
  if (l.factKind === 'born' || l.factKind === 'died') {
    // A birth or a death has no summary: its name heads the letter and its
    // text is the body. Without a name, the generic headline stands in.
    const named = !!l.name;
    const template =
      l.factKind === 'born'
        ? named ? copy.bornHead : copy.bornNone
        : named ? copy.diedHead : copy.diedNone;
    const headline = named ? (template || '').replace('{name}', l.name as string) : (template || '');
    return { headline, body: l.text, linkLabel: copy.readWikipedia };
  }
  if (l.summary) {
    const linkLabel = l.summaryCut ? copy.continuesWikipedia : copy.readWikipedia;
    return { headline: l.text, body: summaryText(l), linkLabel };
  }
  if (l.passages?.length) {
    return { headline: l.text, body: passagesText(l.passages), linkLabel: copy.readWikipedia };
  }
  return { headline: '', body: l.text, linkLabel: copy.readWikipedia };
}

/** One fact per day: the pool is shuffled per click in the old popup, but the
 *  letter must be stable all day (and across reloads), so the day picks it. */
export function dailyFact<T>(items: T[], now: Date): T | null {
  if (!items || !items.length) return null;
  const key = dayKey(now);
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return items[h % items.length];
}

/** Today's letter from the day's pool: an event when the day has one, else
 *  a birth, else a death. Each group keeps dailyFact's pick, so it holds all
 *  day; null when the pool has no fact of any kind. */
export function pastFact<T extends { kind: string }>(pool: T[], now: Date): T | null {
  const of = (kind: string) => (pool || []).filter((f) => f.kind === kind);
  return dailyFact(of('event'), now) ?? dailyFact(of('born'), now) ?? dailyFact(of('died'), now);
}

/** A letter opened today opens straight onto the letter: the ritual (out of
 *  the slot, turn, seal) is for the first time only, and reduced motion
 *  always skips it. */
export function letterMode(
  letter: MailLetter,
  opened: string[],
  reducedMotion: boolean,
): 'ritual' | 'straight' {
  return reducedMotion || isSeen(letter.id, opened) ? 'straight' : 'ritual';
}

/** The mailbox's accessible name: the count of unopened letters. */
export function boxLabel(
  copy: { open: string; openOne: string; openNone: string },
  n: number,
): string {
  if (n === 0) return copy.openNone;
  if (n === 1) return copy.openOne;
  return copy.open.replace('{n}', String(n));
}

/** The longest start of `text` that `fits`, cut between words and closed with
 *  an ellipsis; the whole text when it fits, and nothing when not even one
 *  word does. */
export function fitText(text: string, fits: (candidate: string) => boolean): string {
  if (fits(text)) return text;
  const ends = [...text.matchAll(/\S+/g)].map((m) => m.index + m[0].length);
  const cut = (n: number) => text.slice(0, ends[n - 1]).replace(/[\s.,;:—–-]+$/u, '') + '…';
  let low = 0;
  let high = ends.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (fits(cut(mid))) low = mid;
    else high = mid - 1;
  }
  return low > 0 ? cut(low) : '';
}
