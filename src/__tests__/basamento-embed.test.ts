/**
 * The console's teaching projection. The golden values are the first three
 * components of the port of the mockup script; if they move, the console
 * explains a different idea than the one the page describes.
 */
import { DIM, cosine, embedText, l2Norm, normalizeText, rankClosest, tokenize, type Section } from '../lib/basamento-embed';

describe('basamento embed: the projection', () => {
  it('projects any text onto a unit vector of 64 values', () => {
    for (const text of ['search by meaning', 'basalt', 'Configuración, búsqueda']) {
      const v = embedText(text);
      expect(v).toHaveLength(DIM);
      expect(l2Norm(v)).toBeCloseTo(1, 9);
    }
  });

  it('fixes the vector of three texts', () => {
    const cases: [string, number[]][] = [
      ['search by meaning', [-0.247091399571, 0.031097674939, 0.240675731826]],
      ['basalt', [0.063283028925, -0.006686426855, -0.086951673546]],
      ['Configuración, búsqueda', [-0.058590470401, -0.189788084471, 0.093890579228]],
    ];
    for (const [text, first] of cases) {
      const v = embedText(text);
      expect(v[0]).toBeCloseTo(first[0], 9);
      expect(v[1]).toBeCloseTo(first[1], 9);
      expect(v[2]).toBeCloseTo(first[2], 9);
    }
  });

  it('returns zeros for empty or symbol-only text', () => {
    expect(normalizeText('   ')).toBe('');
    expect(Array.from(embedText(''))).toEqual(new Array(DIM).fill(0));
    expect(Array.from(embedText('¿¡!?'))).toEqual(new Array(DIM).fill(0));
  });

  it('lower-cases and drops accents before projecting', () => {
    expect(normalizeText('  Café,  DATOS! ')).toBe('cafe datos');
    expect(Array.from(embedText('Café'))).toEqual(Array.from(embedText('cafe')));
  });

  it('gives identical texts an identical cosine of 1 and unrelated ones less', () => {
    const a = embedText('vector store');
    expect(cosine(a, embedText('vector store'))).toBeCloseTo(1, 9);
    expect(cosine(a, embedText('zzqx plorf'))).toBeLessThan(0.9);
  });
});

describe('basamento embed: pieces', () => {
  it('keeps short words whole and cuts long words in two, the second marked ##', () => {
    // "configuration" has 13 letters: ceil(13 * 0.62) = 9 characters in the first piece.
    expect(tokenize('configuration').map((p) => p.piece)).toEqual(['configura', '##tion']);
    expect(tokenize('basalt').map((p) => p.piece)).toEqual(['basalt']);
    expect(tokenize('')).toEqual([]);
  });

  it('gives each piece a stable identifier under 32768', () => {
    const first = tokenize('basalt configuration');
    const again = tokenize('basalt configuration');
    expect(first).toEqual(again);
    for (const p of first) expect(p.id).toBeLessThan(32768);
  });
});

describe('basamento embed: ranking the closest sections', () => {
  const sections: Section[] = [
    { id: 'bs-a', title: 'Chunks', text: 'a chunk is a cut of a document' },
    { id: 'bs-b', title: 'Store', text: 'the store keeps the vectors on disk' },
    { id: 'bs-c', title: 'Eval', text: 'eval measures recall and ndcg' },
    { id: 'bs-d', title: 'Other', text: 'the weather is mild in spring' },
    { id: 'bs-e', title: 'Copy', text: 'the store keeps the vectors on disk' },
    { id: 'bs-f', title: 'More', text: 'parent and context settings' },
  ];

  it('lists the four closest, the closest first', () => {
    const hits = rankClosest('which store keeps vectors on disk', sections);
    expect(hits).toHaveLength(4);
    expect(hits[0].score).toBeGreaterThanOrEqual(hits[1].score);
    expect(hits[1].score).toBeGreaterThanOrEqual(hits[2].score);
    expect(hits[2].score).toBeGreaterThanOrEqual(hits[3].score);
    expect(['bs-b', 'bs-e']).toContain(hits[0].id);
  });

  it('breaks equal scores by the order of the page', () => {
    // bs-b and bs-e have the same text, so the same score: bs-b comes first.
    const hits = rankClosest('the store keeps the vectors on disk', sections, 6);
    const ia = hits.findIndex((h) => h.id === 'bs-b');
    const ib = hits.findIndex((h) => h.id === 'bs-e');
    expect(hits[ia].score).toBe(hits[ib].score);
    expect(ia).toBeLessThan(ib);
  });

  it('ranks nothing for a query without words', () => {
    expect(rankClosest('   ', sections)).toEqual([]);
    expect(rankClosest('¿?', sections)).toEqual([]);
  });

  it('honours k and returns nothing for an empty page', () => {
    expect(rankClosest('chunk', sections, 2)).toHaveLength(2);
    expect(rankClosest('chunk', [], 4)).toEqual([]);
  });
});
