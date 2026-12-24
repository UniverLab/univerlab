/**
 * The deep-time numbers of Plate I (src/lib/cosmic-time.ts), computed from the
 * years in the real dictionaries: the lives in view at the key points of the
 * scroll, the durations of the six spans at one second per life, the month of
 * the universe's start, and the two languages' copy.
 */
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import {
  YEARS_PER_LIFE,
  deepTimeProgress,
  durationText,
  fill,
  livesAt,
  milestones,
  monthOfStart,
  phraseIndex,
} from '../lib/cosmic-time';
import { E_FIN, progressToZ, SPACE_END, Z_END } from '../lib/cosmic-plate';

const TAG = { en: 'en-US', es: 'es-CO' } as const;
const years = (d: typeof en) => d.cosmos.timescales.map(([, , y]) => y);

describe('lives in view along the time phase', () => {
  const m = milestones(years(en));

  it('takes its milestones from the years of cosmos.timescales', () => {
    expect(YEARS_PER_LIFE).toBe(80);
    expect(m.species).toBe(3750);
    expect(m.life).toBeCloseTo(47.5e6, -1);
    expect(m.sun).toBeCloseTo(57.5e6, -1);
    expect(m.universe).toBeCloseTo(172.5e6, -1);
  });

  it('starts with one life, counts the species by a third of the time phase, and grows through the Earth and the Sun', () => {
    expect(livesAt(0, m)).toBe(1);
    expect(livesAt(0.33, m)).toBeCloseTo(4050, 0);
    expect(livesAt(0.41, m)).toBeCloseTo(4050, 0);
    expect(livesAt(0.6, m)).toBeCloseTo(m.life * 1.12, -2);
    expect(livesAt(0.74, m)).toBeCloseTo(m.sun * 1.12, -2);
  });

  it('reaches the universe and then falls back to one life', () => {
    const near = livesAt(0.9, m);
    expect(near).toBeGreaterThan(1e7);
    expect(near).toBeLessThan(3e7);
    expect(livesAt(1, m)).toBe(1);
  });

  it('maps the scroll to the time position after the space share', () => {
    expect(deepTimeProgress(E_FIN, E_FIN)).toBe(0);
    expect(deepTimeProgress(1, E_FIN)).toBe(1);
  });
});

describe('the scroll shares the plate between space and time', () => {
  it('spends the first share of the scroll on the space scenes, the rest on time', () => {
    expect(progressToZ(E_FIN)).toBeCloseTo(SPACE_END, 5);
    expect(progressToZ(1)).toBe(Z_END);
    expect(progressToZ(-1)).toBe(0);
  });
});

describe('durations at one second per life', () => {
  const spans = (d: typeof en) => d.cosmos.timescales.map(([, , y]) => durationText(y / YEARS_PER_LIFE, d.cosmos.time.duration, TAG.en));

  it('gives the six spans of the English list', () => {
    expect(spans(en)).toEqual([
      'five and a half years',
      '1 year and 10 months',
      '1 year and 9 months',
      'a year and a half',
      '1 hour',
      '1 second',
    ]);
  });

  it('gives the six spans of the Spanish list in Spanish', () => {
    const out = es.cosmos.timescales.map(([, , y]) => durationText(y / YEARS_PER_LIFE, es.cosmos.time.duration, TAG.es));
    expect(out).toEqual([
      'cinco años y medio',
      '1 año y 10 meses',
      '1 año y 9 meses',
      '1 año y medio',
      '1 hora',
      '1 segundo',
    ]);
  });

  it('fills the computed duration into the phrases', () => {
    expect(fill(en.cosmos.time.phrases[4], { life: 'a year and a half' })).toBe('Life on Earth: a year and a half.');
    expect(fill(en.cosmos.time.reducedSentence, { age: 'five and a half years' })).toBe(
      'If each life lasted one second, the universe would have been going for five and a half years.',
    );
  });
});

describe('the sentences of the plate', () => {
  it('picks the phrase in view at each point of the time phase', () => {
    expect(phraseIndex(0)).toBe(0);
    expect(phraseIndex(0.17)).toBe(1);
    expect(phraseIndex(0.6)).toBe(4);
    expect(phraseIndex(0.7)).toBe(5);
    expect(phraseIndex(0.8)).toBe(6);
    expect(phraseIndex(0.9)).toBe(7);
    expect(phraseIndex(0.95)).toBe(8);
  });

  it('computes the month the universe started, when the page is read', () => {
    const now = Date.parse('2026-12-24T00:00:00Z');
    expect(monthOfStart(now, years(en)[0] / YEARS_PER_LIFE, TAG.en)).toBe('July 2021');
  });

  it('keeps the same keys in English and Spanish', () => {
    const keys = (o: unknown): string[] =>
      o && typeof o === 'object' ? Object.keys(o).flatMap((k) => [k, ...keys((o as Record<string, unknown>)[k])]) : [];
    expect(keys(es.cosmos.time).sort()).toEqual(keys(en.cosmos.time).sort());
    expect(en.cosmos.time.phrases).toHaveLength(6);
    expect(es.cosmos.time.phrases).toHaveLength(6);
  });
});
