/**
 * Site search for agents: the index format, the word rules, BM25 ranking and
 * the answer text. One module, three users: the build that writes the index
 * (`scripts/build-search-index.ts`), the `/.well-known/search` function, and
 * the `search_site` tool (`src/lib/lab-tools.ts`).
 *
 * The index is static JSON under `/search-index/`, written at build time and
 * read through a reader, so a request never parses the whole index:
 *   - `meta.json`: section count, average section length, and the page list
 *     (URL, title, language) — the page's position in that list is its id `p`.
 *   - `terms/<00-3f>.json`: 64 parts chosen by FNV-1a of the word modulo 64.
 *     Each word maps to its postings `[p, k, weighted count, length]`, where
 *     `k` is the section's index inside page `p`.
 *   - `pages/<p>.json`: the title and the sections (heading, anchor, text) of
 *     one page.
 */
import { enSearchCopy, type SearchCopy } from '../i18n/en-search.ts';
import { esSearchCopy } from '../i18n/es-search.ts';

export const INDEX_DIR = '/search-index';
export const SEARCH_PARTS = 64;
export const MAX_WORDS = 8;
export const MAX_RESULTS = 10;
export const MAX_QUERY = 200;
export const MAX_EXCERPT = 600;
const K1 = 1.2;
const B = 0.75;
/** A word in the page title, in a heading, in the text: its weight in BM25. */
export const WEIGHT_TITLE = 5;
export const WEIGHT_HEADING = 3;
export const WEIGHT_TEXT = 1;

export type SearchLang = 'en' | 'es';
/** `[page id, section index, weighted count, section length]`. */
export type Posting = [number, number, number, number];

export interface MetaPage {
  u: string;
  t: string;
  l: SearchLang;
}
export interface Meta {
  v: 1;
  sections: number;
  avg: number;
  pages: MetaPage[];
}
export interface SectionDoc {
  /** Heading text; for section 0 the page title. */
  h: string;
  /** The heading's anchor on the page, or '' when the page has none. */
  a: string;
  /** Plain text of the section body. */
  x: string;
}
export interface PageDoc {
  t: string;
  s: SectionDoc[];
}
export interface BuildPage {
  u: string;
  t: string;
  l: SearchLang;
  sections: SectionDoc[];
}
export interface SearchIndex {
  meta: Meta;
  /** Bucket number → word → postings. */
  terms: Map<number, Record<string, Posting[]>>;
  pages: PageDoc[];
}

/** What the search reads. `part` is an empty map when the bucket is missing. */
export interface IndexReader {
  meta(): Promise<Meta>;
  part(bucket: number): Promise<Map<string, Posting[]>>;
  page(p: number): Promise<PageDoc | null>;
}

export interface SearchResult {
  title: string;
  heading: string;
  url: string;
  lang: SearchLang;
  excerpt: string;
}

export interface SearchAnswer {
  status: 200 | 400 | 503;
  body: string;
}

// ------------------------------------------------------------------ words

/** Stop words dropped from index and query alike: short English and Spanish function words. */
const STOP = new Set([
  'of', 'to', 'in', 'is', 'on', 'or', 'an', 'as', 'at', 'be', 'by', 'it', 'do', 'if', 'we', 'my', 'me', 'so', 'no', 'does',
  'when', 'where', 'why',
  'the', 'and', 'for', 'are', 'was', 'were', 'not', 'but', 'you', 'your', 'with', 'this', 'that',
  'from', 'what', 'which', 'who', 'how', 'its', 'our', 'has', 'have', 'had', 'can', 'will',
  'su', 'mi', 'tu', 'te', 'si', 'le', 'ya', 'cual', 'porque',
  'el', 'la', 'de', 'en', 'un', 'al', 'lo', 'se', 'es', 'los', 'las', 'del', 'por', 'para', 'con', 'una', 'uno', 'unos', 'unas', 'que', 'como',
  'pero', 'sus', 'este', 'esta', 'esto', 'ese', 'esa', 'son', 'fue', 'ser', 'hay', 'muy', 'mas',
  'sin', 'sobre', 'entre', 'cuando', 'donde', 'quien',
]);

const RUN = /[\p{L}\p{N}\p{M}]+/gu;

/** NFD, marks removed, lower case: `Canción` and `cancion` are one word. */
export function normalizeWord(raw: string): string {
  return raw.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** The indexed words of a text with their offsets in it. One-character words and stop words are dropped. */
export function tokens(text: string): { w: string; at: number }[] {
  const out: { w: string; at: number }[] = [];
  for (const m of text.matchAll(RUN)) {
    const w = normalizeWord(m[0]);
    if (w.length < 2 || STOP.has(w)) continue;
    out.push({ w, at: m.index ?? 0 });
  }
  return out;
}

/** FNV-1a (32-bit) of the word, modulo the part count. */
export function bucketOf(word: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h % SEARCH_PARTS;
}

/** The query's distinct words in the order given, cut the way the endpoint cuts it. */
export function queryWords(q: string): { words: string[]; truncated: boolean } {
  const cut = Array.from(q.trim()).slice(0, MAX_QUERY).join('');
  const seen = new Set<string>();
  const words: string[] = [];
  for (const t of tokens(cut)) {
    if (seen.has(t.w)) continue;
    seen.add(t.w);
    words.push(t.w);
  }
  return { words: words.slice(0, MAX_WORDS), truncated: words.length > MAX_WORDS };
}

export function normalizeLang(v: unknown): SearchLang | undefined {
  return v === 'en' || v === 'es' ? v : undefined;
}

// ------------------------------------------------------------------ build

/** Builds every part of the index from the pages, in the order given. */
export function buildIndex(pages: BuildPage[]): SearchIndex {
  const terms = new Map<number, Record<string, Posting[]>>();
  const meta: MetaPage[] = [];
  const docs: PageDoc[] = [];
  let sections = 0;
  let total = 0;

  pages.forEach((page, p) => {
    meta.push({ u: page.u, t: page.t, l: page.l });
    docs.push({ t: page.t, s: page.sections });
    const titleWords = tokens(page.t).map((t) => t.w);

    page.sections.forEach((sec, k) => {
      const counts = new Map<string, number>();
      const bump = (w: string, weight: number) => counts.set(w, (counts.get(w) ?? 0) + weight);
      // The page title is section 0's heading: counted there only, so one title
      // match does not fill several result slots with sections of one page.
      if (k === 0) for (const w of titleWords) bump(w, WEIGHT_TITLE);
      let length = 0;
      // Section 0's heading is the page title, already counted above.
      if (k > 0) {
        for (const t of tokens(sec.h)) {
          bump(t.w, WEIGHT_HEADING);
          length++;
        }
      }
      for (const t of tokens(sec.x)) {
        bump(t.w, WEIGHT_TEXT);
        length++;
      }
      sections++;
      total += length;

      for (const [w, count] of counts) {
        const bucket = bucketOf(w);
        let part = terms.get(bucket);
        if (!part) {
          part = Object.create(null) as Record<string, Posting[]>;
          terms.set(bucket, part);
        }
        (part[w] ??= []).push([p, k, count, length]);
      }
    });
  });

  return {
    meta: { v: 1, sections, avg: sections ? total / sections : 1, pages: meta },
    terms,
    pages: docs,
  };
}

/** The files the build writes, by path under `/search-index/`. */
export function serializeIndex(index: SearchIndex): Map<string, string> {
  const files = new Map<string, string>();
  files.set('meta.json', JSON.stringify(index.meta));
  for (let b = 0; b < SEARCH_PARTS; b++) {
    const name = `terms/${b.toString(16).padStart(2, '0')}.json`;
    files.set(name, JSON.stringify(index.terms.get(b) ?? Object.create(null)));
  }
  index.pages.forEach((doc, p) => files.set(`pages/${p}.json`, JSON.stringify(doc)));
  return files;
}

// ------------------------------------------------------------------ read

/** The reader over the static assets: `get(path)` fetches `/search-index/...` paths. */
export function createReader(get: (path: string) => Promise<Response>): IndexReader {
  return {
    async meta() {
      const res = await get(`${INDEX_DIR}/meta.json`);
      if (!res.ok) throw new Error(`search index meta: ${res.status}`);
      const m = (await res.json()) as Partial<Meta>;
      if (!m || typeof m.sections !== 'number' || !Array.isArray(m.pages)) {
        throw new Error('search index meta: malformed');
      }
      return m as Meta;
    },
    async part(bucket) {
      const name = `${INDEX_DIR}/terms/${bucket.toString(16).padStart(2, '0')}.json`;
      const res = await get(name);
      if (res.status === 404) return new Map();
      if (!res.ok) throw new Error(`search index part: ${res.status}`);
      return new Map(Object.entries((await res.json()) as Record<string, Posting[]>));
    },
    async page(p) {
      const res = await get(`${INDEX_DIR}/pages/${p}.json`);
      if (!res.ok) return null;
      return (await res.json()) as PageDoc;
    },
  };
}

interface Scored {
  p: number;
  k: number;
  score: number;
}

/** The page's base address without its `/es` prefix: the two languages of one page share it. */
const baseOf = (u: string): string => new URL(u).pathname.replace(/^\/es(?=\/|$)/, '');

/** Ranks the sections that hold the words (BM25), best first, one language per page. */
export async function rank(
  words: string[],
  lang: SearchLang | undefined,
  reader: IndexReader,
): Promise<{ meta: Meta; hits: Scored[] }> {
  const meta = await reader.meta();
  if (words.length === 0) return { meta, hits: [] };

  const buckets = [...new Set(words.map(bucketOf))];
  const parts = new Map<number, Map<string, Posting[]>>();
  await Promise.all(
    buckets.map(async (b) => {
      parts.set(b, await reader.part(b));
    }),
  );

  const scores = new Map<string, Scored>();
  for (const w of words) {
    const list = parts.get(bucketOf(w))?.get(w) ?? [];
    if (list.length === 0) continue;
    const df = list.length;
    const idf = Math.log(1 + (meta.sections - df + 0.5) / (df + 0.5));
    for (const [p, k, count, len] of list) {
      const page = meta.pages[p];
      if (!page || (lang && page.l !== lang)) continue;
      const norm = count + K1 * (1 - B + (B * len) / Math.max(meta.avg, 1));
      const key = `${p}:${k}`;
      const entry = scores.get(key) ?? { p, k, score: 0 };
      entry.score += (idf * count * (K1 + 1)) / norm;
      scores.set(key, entry);
    }
  }

  const ranked = [...scores.values()].sort(
    (a, b) =>
      b.score - a.score ||
      (meta.pages[a.p].u < meta.pages[b.p].u ? -1 : meta.pages[a.p].u > meta.pages[b.p].u ? 1 : 0) ||
      a.k - b.k,
  );

  // The same page in both languages lists once: the better match wins.
  const langOf = new Map<string, SearchLang>();
  const hits: Scored[] = [];
  for (const r of ranked) {
    const page = meta.pages[r.p];
    const base = baseOf(page.u);
    const seen = langOf.get(base);
    if (seen && seen !== page.l) continue;
    langOf.set(base, page.l);
    hits.push(r);
    if (hits.length === MAX_RESULTS) break;
  }
  return { meta, hits };
}

/** At most 600 characters of the section around its first matching word. */
export function excerptOf(text: string, words: string[]): string {
  const want = new Set(words);
  let at = 0;
  for (const t of tokens(text)) {
    if (want.has(t.w)) {
      at = t.at;
      break;
    }
  }
  let start = Math.max(0, at - 200);
  if (start > 0) {
    const space = text.indexOf(' ', start);
    if (space !== -1 && space < at) start = space + 1;
  }
  return text.slice(start, start + MAX_EXCERPT).replace(/\s+/g, ' ').trim();
}

/** The results for a query, best first. Pages that cannot be read are left out. */
export async function searchIndex(
  q: string,
  lang: SearchLang | undefined,
  reader: IndexReader,
): Promise<{ truncated: boolean; results: SearchResult[] }> {
  const { words, truncated } = queryWords(q);
  const { meta, hits } = await rank(words, lang, reader);

  const pageIds = [...new Set(hits.map((h) => h.p))];
  const docs = new Map<number, PageDoc | null>();
  await Promise.all(
    pageIds.map(async (p) => {
      docs.set(p, await reader.page(p));
    }),
  );

  const results: SearchResult[] = [];
  for (const h of hits) {
    const page = meta.pages[h.p];
    const sec = docs.get(h.p)?.s[h.k];
    if (!sec) continue;
    results.push({
      title: page.t,
      heading: sec.h,
      url: h.k > 0 && sec.a ? `${page.u}#${sec.a}` : page.u,
      lang: page.l,
      excerpt: excerptOf(sec.x, words),
    });
  }
  return { truncated, results };
}

// ------------------------------------------------------------------ answer

/** Markdown-safe text: the query never reaches the answer, but page text and titles are escaped. */
export function escapeMd(s: string): string {
  return s.replace(/[\\`*_[\]<>|]/g, '\\$&');
}

function render(
  copy: SearchCopy,
  results: SearchResult[],
  truncated: boolean,
): string {
  const lines = [`# ${copy.title}`, ''];
  if (results.length === 0) {
    lines.push(copy.none, '', copy.seeLlms);
    return lines.join('\n') + '\n';
  }
  if (truncated) lines.push(copy.truncated.replace('{n}', String(MAX_WORDS)), '');
  results.forEach((r, i) => {
    const label = r.heading && r.heading !== r.title ? `${r.title}: ${r.heading}` : r.title;
    lines.push(`${i + 1}. [${escapeMd(label)}](${r.url}) (${r.lang})`);
    if (r.excerpt) lines.push(`   ${escapeMd(r.excerpt)}`);
  });
  return lines.join('\n') + '\n';
}

/**
 * The whole answer to one request: status and Markdown body. Used by the
 * function (GET, HEAD, QUERY) and by the `search_site` tool, so both return the
 * same text. `q` and `lang` are raw input; anything malformed is treated as absent.
 */
export async function answerSearch(
  input: { q?: unknown; lang?: unknown },
  reader: IndexReader,
): Promise<SearchAnswer> {
  const lang = normalizeLang(input.lang);
  const copy = lang === 'es' ? esSearchCopy : enSearchCopy;
  const q = typeof input.q === 'string' ? Array.from(input.q.trim()).slice(0, MAX_QUERY).join('') : '';
  if (!q) {
    return { status: 400, body: `# ${copy.title}\n\n${copy.howToAsk}\n` };
  }
  try {
    const { truncated, results } = await searchIndex(q, lang, reader);
    return { status: 200, body: render(copy, results, truncated) };
  } catch {
    return { status: 503, body: `# ${copy.title}\n\n${copy.unavailable}\n` };
  }
}

