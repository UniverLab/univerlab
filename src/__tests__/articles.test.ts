/**
 * Evergreen articles: the frontmatter rules, the index order, the sitemap date,
 * the Article JSON-LD and the llms.txt section. Every case reads fixture
 * articles under `fixtures/articles/<case>/src/content/articles`, never the real
 * collection, which stays empty until the first article is published.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  articleLastmod,
  checkArticlePairs,
  compareArticles,
  groupByKind,
  readArticleSources,
  type ArticleSource,
} from '../lib/articles';
import { sitemapSerialize } from '../lib/sitemap-lastmod';
import { articleNode, experimentAppId, founderId } from '../lib/structured-data';
import { articlesBlock, generatedBlock, type DocsGroup } from '../../scripts/build-llms';

const FIXTURES = resolve(__dirname, 'fixtures/articles');
const rootOf = (name: string) => join(FIXTURES, name);
const dirOf = (name: string) => join(rootOf(name), 'src/content/articles');
const SITE = new URL('https://univerlab.org');

const made: string[] = [];
function emptyRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'articles-empty-'));
  made.push(dir);
  mkdirSync(join(dir, 'src/content/articles'), { recursive: true });
  return dir;
}
afterAll(() => {
  for (const d of made) rmSync(d, { recursive: true, force: true });
});

describe('published fixture: one guide with a tool and one comparison', () => {
  const sources = readArticleSources(dirOf('published'));

  it('reads both languages of both articles', () => {
    expect(sources.map((s) => `${s.slug}/${s.lang}`)).toEqual([
      'canopy-first-project/en',
      'canopy-first-project/es',
      'note-tools-compared/en',
      'note-tools-compared/es',
    ]);
  });

  it('passes every pair check', () => {
    expect(() => checkArticlePairs(sources)).not.toThrow();
  });

  it('groups by kind in kind order and drops empty kinds', () => {
    const groups = groupByKind(sources.filter((s) => s.lang === 'en'));
    expect(groups.map(([kind]) => kind)).toEqual(['guide', 'comparison']);
    const onlyGuides = groupByKind(sources.filter((s) => s.lang === 'en' && s.data.kind === 'guide'));
    expect(onlyGuides.map(([kind]) => kind)).toEqual(['guide']);
  });

  it('lists the newest updated first inside a kind', () => {
    const list = sources.filter((s) => s.lang === 'en');
    const sorted = [...list].sort(compareArticles).map((s) => s.slug);
    expect(sorted).toEqual(['canopy-first-project', 'note-tools-compared']);
  });

  it('dates the sitemap URL with `updated`, in both languages', () => {
    const root = rootOf('published');
    expect(articleLastmod('https://univerlab.org/articles/canopy-first-project/', root)).toBe('2026-04-10');
    expect(articleLastmod('https://univerlab.org/es/articles/canopy-first-project/', root)).toBe('2026-04-10');
    expect(articleLastmod('https://univerlab.org/articles/note-tools-compared/', root)).toBe('2026-02-01');
  });

  it('writes `lastmod` into the sitemap item through the serializer', () => {
    const item = sitemapSerialize(
      { url: 'https://univerlab.org/articles/canopy-first-project/' } as { url: string; lastmod?: string },
      rootOf('published'),
    );
    expect(item.lastmod).toBe('2026-04-10');
  });

  it('leaves non-article URLs without a date', () => {
    expect(articleLastmod('https://univerlab.org/articles/', rootOf('published'))).toBeNull();
    expect(articleLastmod('https://univerlab.org/articles/missing-one/', rootOf('published'))).toBeNull();
  });

  it('emits an Article node that references the founder and the tool node', () => {
    const node = articleNode(SITE, {
      url: 'https://univerlab.org/articles/canopy-first-project/',
      lang: 'en',
      headline: 'x',
      description: 'y',
      published: '2026-03-01',
      updated: '2026-04-10',
      tool: 'canopy',
    });
    expect(node['@type']).toBe('Article');
    expect(node.datePublished).toBe('2026-03-01');
    expect(node.dateModified).toBe('2026-04-10');
    expect(node.inLanguage).toBe('en');
    expect(node.author).toEqual({ '@id': founderId(SITE) });
    expect(node.about).toEqual({ '@id': experimentAppId('https://univerlab.org/canopy/') });
  });

  it('omits `about` when the article names no tool', () => {
    const node = articleNode(SITE, {
      url: 'https://univerlab.org/articles/note-tools-compared/',
      lang: 'en',
      headline: 'x',
      description: 'y',
      published: '2026-02-01',
      updated: '2026-02-01',
    });
    expect('about' in node).toBe(false);
  });
});

describe('draft fixture: a valid pair that is not published', () => {
  it('reads as a draft and still passes the pair checks', () => {
    const sources = readArticleSources(dirOf('draft'));
    expect(sources.every((s) => s.data.draft)).toBe(true);
    expect(() => checkArticlePairs(sources)).not.toThrow();
  });

  it('is excluded from the published set and never dated', () => {
    const published = readArticleSources(dirOf('draft')).filter((s) => !s.data.draft);
    expect(published).toEqual([]);
    expect(articleLastmod('https://univerlab.org/articles/unfinished-guide/', rootOf('draft'))).toBeNull();
  });
});

describe('no articles: nothing reaches the site', () => {
  it('reads an empty collection and checks it cleanly', () => {
    const dir = join(emptyRoot(), 'src/content/articles');
    expect(readArticleSources(dir)).toEqual([]);
    expect(() => checkArticlePairs([])).not.toThrow();
  });

  it('gives no sitemap date, no llms.txt section and no link line', () => {
    const root = emptyRoot();
    expect(articleLastmod('https://univerlab.org/articles/canopy-first-project/', root)).toBeNull();
    const item = sitemapSerialize(
      { url: 'https://univerlab.org/articles/canopy-first-project/' } as { url: string; lastmod?: string },
      root,
    );
    expect(item.lastmod).toBeUndefined();
    const dist = join(emptyRoot(), 'dist');
    mkdirSync(dist, { recursive: true });
    expect(articlesBlock(dist)).toBe('');
    const groups: DocsGroup[] = [];
    expect(generatedBlock(groups, articlesBlock(dist))).not.toMatch(/Articles/);
  });
});

describe('broken articles fail the build, naming the slug', () => {
  const cases: [string, RegExp[]][] = [
    ['missing-language', [/"solo-english"/, /es\.md/]],
    ['kind-mismatch', [/"split-kind"/, /"kind"/]],
    ['updated-before', [/"backwards-dates"/, /"updated"/, /before "published"/]],
    ['unknown-tool', [/"ghost-tool"/, /"no-such-tool"/]],
    ['short-title', [/"tiny"/, /title is 9 characters/]],
  ];
  it.each(cases)('%s', (name, patterns) => {
    const sources: ArticleSource[] = readArticleSources(dirOf(name));
    let message = '';
    try {
      checkArticlePairs(sources);
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).not.toBe('');
    for (const p of patterns) expect(message).toMatch(p);
  });
});

describe('llms.txt articles section', () => {
  it('lists each built article page, with its own description and canonical link', () => {
    const dist = join(emptyRoot(), 'dist');
    const page = (lang: 'en' | 'es', slug: string, title: string, desc: string) => {
      const path = lang === 'en' ? `articles/${slug}` : `es/articles/${slug}`;
      mkdirSync(join(dist, path), { recursive: true });
      const canonical = `https://univerlab.org/${path}/`;
      writeFileSync(
        join(dist, path, 'index.html'),
        `<html><head><title>${title}</title><meta name="description" content="${desc}"><link rel="canonical" href="${canonical}"></head></html>`,
      );
    };
    page('en', 'canopy-first-project', 'Set up canopy', 'A guide to a first project.');
    page('es', 'canopy-first-project', 'Configurar canopy', 'Una guía para un primer proyecto.');
    const block = articlesBlock(dist);
    expect(block).toMatch(/^## Articles/);
    expect(block).toContain('- [Set up canopy](https://univerlab.org/articles/canopy-first-project/index.md): A guide to a first project.');
    expect(block).toContain('- [Configurar canopy](https://univerlab.org/es/articles/canopy-first-project/index.md)');
    expect(generatedBlock([], block)).toContain('## Articles');
  });
});
