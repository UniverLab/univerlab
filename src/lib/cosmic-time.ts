// Deep time of Plate I: the numbers behind the canvas and its sentences. One
// human life (80 years) lasts one second, so a span of years is a count of
// lives, and a count of lives is a duration. Every figure comes from the years
// in cosmos.timescales (src/i18n), never from a second copy. Pure functions,
// tested as behaviour; the drawing lives in src/scripts/cosmic-disc.ts.

/** Years one human life takes; one life is one second on the plate. */
export const YEARS_PER_LIFE = 80;

/** Indexes of cosmos.timescales, biggest span first. */
export const SCALE = { universe: 0, sun: 1, earth: 2, life: 3, species: 4, human: 5 } as const;

/** Milestones in lives (one life per dot): the counts the phases turn on. */
export interface Milestones {
  species: number;
  life: number;
  sun: number;
  universe: number;
}

/** Lives in each milestone span, from the years of cosmos.timescales. */
export function milestones(years: readonly number[]): Milestones {
  const lives = (i: number) => years[i] / YEARS_PER_LIFE;
  return { species: lives(SCALE.species), life: lives(SCALE.life), sun: lives(SCALE.sun), universe: lives(SCALE.universe) };
}

const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const logLerp = (a: number, b: number, x0: number, x1: number, p: number) =>
  Math.pow(10, lerp(Math.log10(a), Math.log10(b), smooth(x0, x1, p)));

/** Position 0…1 inside the deep-time phase, from the scroll progress 0…1. */
export function deepTimeProgress(prog: number, eFin: number): number {
  return clamp(((prog - eFin) / (1 - eFin)) * 1.06 - 0.06);
}

/** Lives in view at deep-time position p (0…1): the disc's N. Port of the
 *  prototype's vidas(): one life at the start, the species by 0.33, the
 *  Earth's life by 0.6, the Sun by 0.74, the universe by 0.89, then one. */
export function livesAt(p: number, m: Milestones): number {
  const E = m.species;
  const V = m.life;
  const S = m.sun;
  const U = m.universe;
  if (p < 0.12) return 1;
  if (p < 0.33) return 1 + (E * 1.08 - 1) * Math.pow((p - 0.12) / 0.21, 2.2);
  if (p < 0.41) return E * 1.08;
  if (p < 0.6) return logLerp(E * 1.08, V * 1.12, 0.41, 0.59, p);
  if (p < 0.65) return V * 1.12;
  if (p < 0.7) return logLerp(V * 1.12, S * 1.12, 0.65, 0.695, p);
  if (p < 0.74) return S * 1.12;
  if (p < 0.8) return logLerp(S * 1.12, U * 1.03, 0.74, 0.795, p);
  if (p < 0.89) return U * 1.03;
  return logLerp(U * 1.03, 1, 0.89, 0.935, p);
}

/** Where the sentence of the plate changes, as fractions of the deep-time
 *  position: phrases 0…5, the universe's line (6), blank (7), the coda (8). */
export const PHRASE_AT = [0, 0.17, 0.335, 0.42, 0.575, 0.685, 0.785, 0.89, 0.93] as const;

/** The index into PHRASE_AT that is showing at deep-time position p. */
export function phraseIndex(p: number): number {
  let k = 0;
  while (k < PHRASE_AT.length - 1 && p >= PHRASE_AT[k + 1]) k++;
  return k;
}

/** Words of a duration, from cosmos.time.duration. */
export interface DurationWords {
  units: Record<'second' | 'minute' | 'hour' | 'day' | 'month' | 'year', string[]>;
  and: string;
  half: string;
  halfOne: string;
  words: string[];
}

/** A count with its unit: "1 segundo", "5 años". */
function unitCount(n: number, unit: string[], tag: string): string {
  return `${fmt(n, tag)} ${n === 1 ? unit[0] : unit[1]}`;
}

/** Thousands and decimals in the locale's form (es: spaces; en: commas). */
export function fmt(n: number, tag: string): string {
  const s = Math.round(n).toLocaleString(tag);
  return tag.startsWith('es') ? s.replace(/[.,]/g, ' ') : s;
}

/** Seconds at one second per life, written as a duration in the locale.
 *  Under a day it is rounded to hours; past a day, to days and months. A
 *  year and a half reads as a half: "1 año y medio", "five and a half years". */
export function durationText(seconds: number, d: DurationWords, tag: string): string {
  const s = seconds;
  if (s < 60) return unitCount(Math.floor(s), d.units.second, tag);
  if (s < 3600) return unitCount(Math.round(s / 60), d.units.minute, tag);
  if (s < 86400) return unitCount(Math.round(s / 3600), d.units.hour, tag);
  const DAY = 86400;
  const MONTH = 2629800;
  if (s < 30 * DAY) return unitCount(Math.round(s / DAY), d.units.day, tag);
  const months = Math.round(s / MONTH);
  const years = Math.floor(months / 12);
  const rest = months % 12;
  if (years === 0) return unitCount(months, d.units.month, tag);
  if (rest === 6) {
    if (years === 1) return d.halfOne;
    const n = years < d.words.length ? d.words[years] : fmt(years, tag);
    return d.half.replace('{n}', n).replace('{unit}', years === 1 ? d.units.year[0] : d.units.year[1]);
  }
  if (rest === 0) return unitCount(years, d.units.year, tag);
  return `${unitCount(years, d.units.year, tag)} ${d.and} ${unitCount(rest, d.units.month, tag)}`;
}

/** Fills {name} placeholders of a sentence. */
export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/** The month in which the universe's age began, measured from the moment the
 *  page is read (one life a second): "habrías empezado en …". */
export function monthOfStart(now: number, universeSeconds: number, tag: string): string {
  return new Date(now - universeSeconds * 1000).toLocaleDateString(tag, { month: 'long', year: 'numeric' });
}
