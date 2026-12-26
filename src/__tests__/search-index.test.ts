/**
 * The site search's words, ranking and answer text (src/lib/search-index.ts),
 * and the index the build writes from the sitemap (scripts/build-search-index.ts).
 *
 * @jest-environment node
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  MAX_EXCERPT,
  answerSearch,
  buildIndex,
  bucketOf,
  createReader,
  excerptOf,
  normalizeWord,
  queryWords,
  searchIndex,
  serializeIndex,
  tokens,
  type BuildPage,
  type IndexReader,
} from '../lib/search-index';
import { collectPages, headingAnchors, sitemapLocs, twinSections, writeSearchIndex } from '../../scripts/build-search-index.ts';

const PAGES: BuildPage[] = [
  {
    u: 'https://univerlab.org/canopy/',
    t: 'Harness Canopy',
    l: 'en',
    sections: [
      { h: 'Harness Canopy', a: '', x: 'A graph engine for coding agents with a roadmap of lanes.' },
      { h: 'Installation', a: 'installation', x: 'Install the binary and run the first graph.' },
    ],
  },
  {
    u: 'https://univerlab.org/es/canopy/',
    t: 'Harness Canopy',
    l: 'es',
    sections: [
      { h: 'Harness Canopy', a: '', x: 'Un motor de grafos para agentes con hoja de ruta.' },
    ],
  },
  {
    u: 'https://univerlab.org/letria/',
    t: 'Letria',
    l: 'en',
    sections: [{ h: 'Letria', a: '', x: 'A LaTeX workspace. Canción y diseño sin esfuerzo.' }],
  },
  {
    u: 'https://univerlab.org/notes/',
    t: 'Field notes',
    l: 'en',
    sections: [
      { h: 'Field notes', a: '', x: 'Plain notes about the experiments.' },
      { h: 'Solar', a: 'solar', x: 'Something about the sun.' },
    ],
  },
  {
    u: 'https://univerlab.org/zeta/',
    t: 'Zeta',
    l: 'en',
    sections: [{ h: 'Zeta', a: '', x: 'Lorem solar solar solar.' }],
  },
  {
    u: 'https://univerlab.org/solar/',
    t: 'Solar',
    l: 'en',
    sections: [{ h: 'Solar', a: '', x: 'Plans for the lab.' }],
  },
];

/** A reader over an in-memory index, the way the function reads the static files. */
function memoryReader(pages: BuildPage[]): IndexReader {
  const files = serializeIndex(buildIndex(pages));
  return createReader(async (path) => {
    const body = files.get(path.replace(/^\/search-index\//, ''));
    if (body === undefined) return new Response(null, { status: 404 });
    return new Response(body, { status: 200 });
  });
}

const reader = memoryReader(PAGES);

describe('words', () => {
  it('drops accents and case, so Canción and cancion are one word', () => {
    expect(normalizeWord('Canción')).toBe('cancion');
    expect(tokens('CANCIÓN cancion').map((t) => t.w)).toEqual(['cancion', 'cancion']);
  });

  it('drops one-character words and the stop words of both languages', () => {
    expect(tokens('a the el de lab').map((t) => t.w)).toEqual(['lab']);
  });

  it('spends no word of the limit on short function words', () => {
    expect(queryWords('how to install canopy in my computer').words).toEqual(['install', 'canopy', 'computer']);
  });

  it('keeps the words of a query in order, distinct, at most eight', () => {
    const q = queryWords('beta alpha beta gamma delta epsilon zeta eta theta iota kappa');
    expect(q.words).toEqual(['beta', 'alpha', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta']);
    expect(q.truncated).toBe(true);
  });

  it('hashes every word into one of the 64 parts', () => {
    for (const w of ['roadmap', 'constructor', 'canopy', 'ñandú']) {
      const b = bucketOf(w);
      expect(b).toBeGreaterThanOrEqual(0);
      expect(b).toBeLessThan(64);
    }
  });
});

describe('ranking', () => {
  it('finds the same page whatever the case or accents of the query', async () => {
    const a = await answerSearch({ q: 'CANCION' }, reader);
    const b = await answerSearch({ q: 'cancion' }, reader);
    expect(a.status).toBe(200);
    expect(a.body).toBe(b.body);
    expect(a.body).toContain('[Letria]');
  });

  it('puts a word in the title above the same word in the text', async () => {
    const { results } = await searchIndex('solar', undefined, reader);
    expect(results[0].title).toBe('Solar');
    expect(results.map((r) => r.title)).toContain('Zeta');
    expect(results.findIndex((r) => r.title === 'Zeta')).toBeGreaterThan(0);
  });

  it('gives the same order for the same index and query', async () => {
    const first = await answerSearch({ q: 'lab solar agentes' }, reader);
    const second = await answerSearch({ q: 'lab solar agentes' }, reader);
    expect(first).toEqual(second);
  });

  it('links to the section anchor when the page has one', async () => {
    const { results } = await searchIndex('installation binary', undefined, reader);
    expect(results[0].url).toBe('https://univerlab.org/canopy/#installation');
    expect(results[0].heading).toBe('Installation');
  });

  it('lists a page once when both languages match, the better one', async () => {
    const any = await searchIndex('grafos hoja graph', undefined, reader);
    expect(any.results.filter((r) => r.url.includes('canopy/')).length).toBe(1);
    const es = await searchIndex('grafos hoja graph', 'es', reader);
    expect(es.results.every((r) => r.lang === 'es')).toBe(true);
    expect(es.results[0].url).toBe('https://univerlab.org/es/canopy/');
  });

  it('keeps only one language with lang', async () => {
    const en = await searchIndex('canopy', 'en', reader);
    expect(en.results.every((r) => r.lang === 'en')).toBe(true);
    const es = await searchIndex('canopy', 'es', reader);
    expect(es.results.map((r) => r.lang)).toEqual(['es']);
  });

  it('keeps an excerpt of at most 600 characters', () => {
    const text = 'filler '.repeat(400) + 'target word ' + 'filler '.repeat(400);
    const excerpt = excerptOf(text, ['target']);
    expect(excerpt.length).toBeLessThanOrEqual(MAX_EXCERPT);
    expect(excerpt).toContain('target');
  });
});

describe('answers', () => {
  it('answers 200 with the heading and the results as Markdown', async () => {
    const res = await answerSearch({ q: 'canopy' }, reader);
    expect(res.status).toBe(200);
    expect(res.body.startsWith('# Search results')).toBe(true);
    // Both languages of the page match; only the better one is listed.
    expect(res.body).toMatch(/\(https:\/\/univerlab\.org\/(es\/)?canopy\/\) \((en|es)\)/);
    expect(res.body.match(/^\d+\. /gm)?.length).toBe(1);
  });

  it('says nothing was found, with the link to llms.txt, when no word matches', async () => {
    const res = await answerSearch({ q: 'zzzqqq' }, reader);
    expect(res.status).toBe(200);
    expect(res.body).toContain('Nothing was found');
    expect(res.body).toContain('https://univerlab.org/llms.txt');
  });

  it('answers 200 with no match for a query of stop words only', async () => {
    const res = await answerSearch({ q: 'a the' }, reader);
    expect(res.status).toBe(200);
    expect(res.body).toContain('Nothing was found');
  });

  it('answers 400 with a short Markdown body for an empty or missing query', async () => {
    for (const q of [undefined, '', '   ']) {
      const res = await answerSearch({ q }, reader);
      expect(res.status).toBe(400);
      expect(res.body).toContain('?q=');
      expect(res.body).not.toContain('<');
    }
  });

  it('cuts a long query to 200 characters and says so when more than eight words came in', async () => {
    const long = 'solar ' + Array.from({ length: 300 }, (_, i) => `word${i}`).join(' ');
    const res = await answerSearch({ q: long }, reader);
    expect(res.status).toBe(200);
    expect(res.body).toContain('Only the first 8 different words were used.');
    expect(res.body).toContain('[Solar]');
    expect(res.body).not.toContain('word9');
    expect(queryWords(long).words.length).toBe(8);
  });

  it('never writes the query back: markup stays inert', async () => {
    const res = await answerSearch({ q: '<script>alert(1)</script> [x](javascript:void)' }, reader);
    expect(res.status).toBe(200);
    expect(res.body).not.toContain('<script');
    expect(res.body).not.toContain('javascript:');
  });

  it('treats property names as plain words', async () => {
    for (const q of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
      const res = await answerSearch({ q }, reader);
      expect(res.status).toBe(200);
      expect(res.body).toContain('Nothing was found');
    }
  });

  it('answers 503 when the index cannot be read', async () => {
    const broken = createReader(async () => new Response(null, { status: 404 }));
    const res = await answerSearch({ q: 'canopy' }, broken);
    expect(res.status).toBe(503);
  });

  it('escapes page text and titles in the Markdown it writes', async () => {
    const tricky = memoryReader([
      {
        u: 'https://univerlab.org/tricky/',
        t: 'Use [brackets] and <tags>',
        l: 'en',
        sections: [{ h: 'Use [brackets] and <tags>', a: '', x: 'the *star* and <b>bold</b>' }],
      },
    ]);
    const res = await answerSearch({ q: 'brackets' }, tricky);
    expect(res.body).toContain('\\[brackets\\]');
    expect(res.body).not.toContain('<tags>');
  });

  it('answers in Spanish with lang=es', async () => {
    const res = await answerSearch({ q: 'canopy', lang: 'es' }, reader);
    expect(res.body.startsWith('# Search results')).toBe(true);
    const none = await answerSearch({ q: 'zzzqqq', lang: 'es' }, reader);
    expect(none.body).toContain('No se encontró nada');
  });
});

describe('build', () => {
  const dir = mkdtempSync(join(tmpdir(), 'search-build-'));
  const LOCS = [
    'https://univerlab.org/',
    'https://univerlab.org/es/',
    'https://univerlab.org/private/',
  ];

  beforeAll(() => {
    writeFileSync(
      join(dir, 'sitemap-0.xml'),
      `<?xml version="1.0"?><urlset>${LOCS.map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`,
    );
    const page = (path: string, lang: string, extra = '') => {
      mkdirSync(join(dir, path), { recursive: true });
      writeFileSync(
        join(dir, path, 'index.html'),
        `<html lang="${lang}"><head><title>T</title>${extra}</head><body><main>` +
          `<h2 id="start">Start here</h2></main></body></html>`,
      );
      writeFileSync(
        join(dir, path, 'index.md'),
        `---\ntitle: "Home ${lang}"\n---\n\n# Home ${lang}\n\n## Start here\n\nWelcome text about the lab.\n`,
      );
    };
    page('', 'en');
    page('es', 'es');
    // A noindex page is in no sitemap and gets no twin; it must not be indexed.
    mkdirSync(join(dir, 'private'), { recursive: true });
    writeFileSync(
      join(dir, 'private', 'index.html'),
      '<html lang="en"><head><meta name="robots" content="noindex, nofollow" /></head></html>',
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('reads the sitemap locs in order, decoding entities', () => {
    expect(sitemapLocs('<urlset><url><loc>https://a/?x=1&amp;y=2</loc></url></urlset>')).toEqual([
      'https://a/?x=1&y=2',
    ]);
  });

  it('indexes exactly the pages of the sitemap, without the noindex ones', () => {
    const pages = collectPages(dir).map((p) => p.u);
    expect(pages).toEqual(['https://univerlab.org/', 'https://univerlab.org/es/']);
  });

  it('writes the index files the function reads', () => {
    const index = writeSearchIndex(dir);
    const meta = JSON.parse(readFileSync(join(dir, 'search-index', 'meta.json'), 'utf-8'));
    expect(meta.pages.map((p: { u: string }) => p.u)).toEqual(
      LOCS.filter((u) => !u.endsWith('private/')),
    );
    expect(index.meta.sections).toBe(4);
    expect(readFileSync(join(dir, 'search-index', 'terms', '3f.json'), 'utf-8')).toBeTruthy();
  });

  it('cuts the twin by heading and takes the anchor from the page HTML', () => {
    const anchors = headingAnchors('<h2 id="start">Start here</h2>');
    const { title, sections } = twinSections(
      '---\ntitle: "Home"\n---\n\n# Home\n\nIntro words.\n\n## Start here\n\nWelcome.\n',
      anchors,
    );
    expect(title).toBe('Home');
    expect(sections.map((s) => [s.h, s.a])).toEqual([
      ['Home', ''],
      ['Start here', 'start'],
    ]);
    expect(sections[1].x).toBe('Welcome.');
  });

  it('reads an escaped heading as plain text', () => {
    const { sections } = twinSections('# Terms\n\n## 3\\. Published audits\n\nText.\n', new Map());
    expect(sections[1].h).toBe('3. Published audits');
  });
});
