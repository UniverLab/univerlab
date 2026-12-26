/** Teaching projection of text onto 64 values (design spec section 4, points 6 and 8).
 *
 *  Deterministic and browser-only: every word and every character trigram seeds
 *  a mulberry32 stream through FNV-1a, the streams are summed with weights and the
 *  sum is L2-normalised. It explains the idea of search by meaning; it is not the
 *  model Basamento uses. The functions are ported unchanged from the mockup script,
 *  so the vector of a given text never changes between builds.
 */

export const DIM = 64;
const WORD_WEIGHT = 1.6;
const TRIGRAM_WEIGHT = 0.65;

export interface Piece {
  piece: string;
  id: number;
}

/** A section of the page the console compares with: its anchor, heading and lede. */
export interface Section {
  id: string;
  title: string;
  text: string;
}

export interface Hit {
  id: string;
  title: string;
  score: number;
}

export function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s\-_]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words up to six characters stay whole; longer ones are cut in two pieces, the second marked `##`. */
export function tokenize(text: string): Piece[] {
  const clean = normalizeText(text);
  if (!clean) return [];
  const pieces: Piece[] = [];
  for (const w of clean.split(' ')) {
    if (w.length <= 6) {
      pieces.push({ piece: w, id: fnv1a('tok:' + w) % 32768 });
    } else {
      const cut = Math.ceil(w.length * 0.62);
      const p1 = w.slice(0, cut);
      const p2 = '##' + w.slice(cut);
      pieces.push({ piece: p1, id: fnv1a('tok:' + p1) % 32768 });
      pieces.push({ piece: p2, id: fnv1a('tok:' + p2) % 32768 });
    }
  }
  return pieces;
}

/** The unit vector of 64 values for a text. Empty or symbol-only text gives all zeros. */
export function embedText(text: string): Float64Array {
  const clean = normalizeText(text);
  const vec = new Float64Array(DIM);
  if (!clean) return vec;
  const features: { key: string; weight: number }[] = [];
  for (const w of clean.split(' ')) {
    features.push({ key: 'w:' + w, weight: WORD_WEIGHT });
    const padded = '<' + w + '>';
    for (let i = 0; i <= padded.length - 3; i++) {
      features.push({ key: 'g:' + padded.slice(i, i + 3), weight: TRIGRAM_WEIGHT });
    }
  }
  for (const f of features) {
    const rng = mulberry32(fnv1a(f.key));
    for (let d = 0; d < DIM; d++) {
      vec[d] += (rng() * 2 - 1) * f.weight;
    }
  }
  let normSq = 0;
  for (let d = 0; d < DIM; d++) normSq += vec[d] * vec[d];
  const norm = Math.sqrt(normSq) || 1;
  for (let d = 0; d < DIM; d++) vec[d] /= norm;
  return vec;
}

export function l2Norm(vec: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < vec.length; i++) s += vec[i] * vec[i];
  return Math.sqrt(s);
}

/** Cosine of two vectors; for unit vectors this is the dot product. */
export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0;
  for (let i = 0; i < DIM; i++) dot += a[i] * b[i];
  return dot;
}

/** The `k` sections closest to the query, by cosine; equal scores keep the page order.
 *  A query with no words ranks nothing. */
export function rankClosest(query: string, sections: readonly Section[], k = 4): Hit[] {
  if (normalizeText(query) === '') return [];
  const q = embedText(query);
  return sections
    .map((s, order) => ({ s, order, score: cosine(q, embedText(s.text)) }))
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, Math.max(0, k))
    .map(({ s, score }) => ({ id: s.id, title: s.title, score }));
}
