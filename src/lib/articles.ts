/**
 * Evergreen articles: guides, comparisons of tools and use cases. Not a news
 * blog (news stays in the logbook), and invisible until the first article is
 * published: with no `draft: false` entry nothing here reaches the built site.
 *
 * This module is node-safe (no `astro:content`): the sitemap, the llms.txt
 * generator and the jest suite read the same source files through it. The
 * Astro side (`articles-query.ts`) feeds the collection entries through the
 * same checks, so a broken article fails the build naming its slug.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { experiments } from './experiments';

export const ARTICLE_KINDS = ['guide', 'comparison', 'use-case'] as const;
export type ArticleKind = (typeof ARTICLE_KINDS)[number];

export const ARTICLE_LANGS = ['en', 'es'] as const;
export type ArticleLang = (typeof ARTICLE_LANGS)[number];

/** The byline every article carries (the founder, linked to /contributors/). */
export const ARTICLE_AUTHOR = 'Jheison Martinez Bolivar';

/** Character bounds for the frontmatter copy. */
export const TITLE_LENGTH = { min: 30, max: 90 } as const;
export const DESCRIPTION_LENGTH = { min: 120, max: 160 } as const;

const ROOT = process.cwd();
const ARTICLES_DIR = 'src/content/articles';

/** The frontmatter of one language file, after the checks that need no context. */
export interface ArticleData {
  title: string;
  description: string;
  kind: ArticleKind;
  /** An experiment id from `src/lib/experiments.ts`, when the article is about a tool. */
  tool?: string;
  published: Date;
  updated: Date;
  draft: boolean;
}

/** One language file of one article: `slug` is its folder, `lang` its file name. */
export interface ArticleSource {
  slug: string;
  lang: ArticleLang;
  data: ArticleData;
}

/** `YYYY-MM-DD` of a date, as the sitemap and the JSON-LD print it. */
export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/**
 * Newest `updated` first, then newest `published`, then slug ascending. Index
 * pages and a tool's list both use this order.
 */
export function compareArticles(
  a: { slug: string; data: Pick<ArticleData, 'updated' | 'published'> },
  b: { slug: string; data: Pick<ArticleData, 'updated' | 'published'> },
): number {
  return (
    b.data.updated.getTime() - a.data.updated.getTime() ||
    b.data.published.getTime() - a.data.published.getTime() ||
    (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)
  );
}

/** The articles of one kind group together, kinds in the order `ARTICLE_KINDS` lists them. */
export function groupByKind<T extends { data: Pick<ArticleData, 'kind'> }>(items: T[]): [ArticleKind, T[]][] {
  return ARTICLE_KINDS.map((kind) => [kind, items.filter((i) => i.data.kind === kind)] as [ArticleKind, T[]]).filter(
    ([, list]) => list.length > 0,
  );
}

/** Converts raw frontmatter into `ArticleData`, naming `where` on any bad value. */
export function toArticleData(fm: Record<string, unknown>, where: string): ArticleData {
  const str = (key: string): string => {
    const v = fm[key];
    if (typeof v !== 'string' || v.trim() === '') throw new Error(`${where}: "${key}" must be a non-empty string`);
    return v;
  };
  const date = (key: string): Date => {
    const v = fm[key];
    const d = v instanceof Date ? v : new Date(String(v));
    if (v === undefined || isNaN(d.getTime())) throw new Error(`${where}: "${key}" must be a date`);
    return d;
  };
  const kind = str('kind');
  if (!(ARTICLE_KINDS as readonly string[]).includes(kind)) {
    throw new Error(`${where}: "kind" is ${JSON.stringify(kind)}, expected one of ${ARTICLE_KINDS.join(', ')}`);
  }
  if (fm.draft !== undefined && typeof fm.draft !== 'boolean') throw new Error(`${where}: "draft" must be a boolean`);
  if (fm.tool !== undefined && typeof fm.tool !== 'string') throw new Error(`${where}: "tool" must be a string`);
  return {
    title: str('title'),
    description: str('description'),
    kind: kind as ArticleKind,
    tool: typeof fm.tool === 'string' ? fm.tool : undefined,
    published: date('published'),
    updated: date('updated'),
    draft: fm.draft === undefined ? true : (fm.draft as boolean),
  };
}

/** Parses the frontmatter block of one markdown file. */
export function parseArticleFile(raw: string, where: string): ArticleData {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw);
  if (!m) throw new Error(`${where}: no frontmatter block`);
  const fm = parseYaml(m[1]) as Record<string, unknown> | null;
  if (!fm || typeof fm !== 'object') throw new Error(`${where}: frontmatter is not a mapping`);
  return toArticleData(fm, where);
}

/**
 * Every rule the build enforces across the two language files of each article.
 * Throws an Error whose message names the slug (and the field, or the two
 * values, that disagree). Drafts are checked too, so a broken draft shows early.
 */
export function checkArticlePairs(sources: ArticleSource[]): void {
  const bySlug = new Map<string, Partial<Record<ArticleLang, ArticleData>>>();
  for (const s of sources) {
    const slot = bySlug.get(s.slug) ?? {};
    if (slot[s.lang]) throw new Error(`article "${s.slug}": more than one ${s.lang} file`);
    slot[s.lang] = s.data;
    bySlug.set(s.slug, slot);
  }
  const toolIds = new Set<string>(experiments.map((e) => e.id));
  for (const [slug, langs] of bySlug) {
    for (const lang of ARTICLE_LANGS) {
      const d = langs[lang];
      if (!d) throw new Error(`article "${slug}": missing ${lang === 'en' ? 'en.md' : 'es.md'} (both languages are required)`);
      const titleLen = [...d.title].length;
      if (titleLen < TITLE_LENGTH.min || titleLen > TITLE_LENGTH.max) {
        throw new Error(`article "${slug}" (${lang}): title is ${titleLen} characters, expected ${TITLE_LENGTH.min} to ${TITLE_LENGTH.max}`);
      }
      const descLen = [...d.description].length;
      if (descLen < DESCRIPTION_LENGTH.min || descLen > DESCRIPTION_LENGTH.max) {
        throw new Error(`article "${slug}" (${lang}): description is ${descLen} characters, expected ${DESCRIPTION_LENGTH.min} to ${DESCRIPTION_LENGTH.max}`);
      }
      if (d.updated.getTime() < d.published.getTime()) {
        throw new Error(`article "${slug}" (${lang}): "updated" (${isoDay(d.updated)}) is before "published" (${isoDay(d.published)})`);
      }
      if (d.tool !== undefined && !toolIds.has(d.tool)) {
        throw new Error(`article "${slug}" (${lang}): tool "${d.tool}" is not an experiment id`);
      }
    }
    const en = langs.en!;
    const es = langs.es!;
    const fields: [string, string, string][] = [
      ['kind', en.kind, es.kind],
      ['tool', en.tool ?? '', es.tool ?? ''],
      ['published', isoDay(en.published), isoDay(es.published)],
      ['draft', String(en.draft), String(es.draft)],
    ];
    for (const [field, a, b] of fields) {
      if (a !== b) throw new Error(`article "${slug}": "${field}" differs between en.md (${a}) and es.md (${b})`);
    }
  }
}

/** Reads every `<slug>/en.md` and `<slug>/es.md` under `dir`, parsed and sorted by slug. */
export function readArticleSources(dir: string = resolve(ROOT, ARTICLES_DIR)): ArticleSource[] {
  if (!existsSync(dir)) return [];
  const out: ArticleSource[] = [];
  for (const lang of ARTICLE_LANGS) {
    for (const rel of globSync(`*/${lang}.md`, { cwd: dir })) {
      const slug = rel.split('/')[0];
      const file = resolve(dir, rel);
      out.push({ slug, lang, data: parseArticleFile(readFileSync(file, 'utf-8'), file) });
    }
  }
  return out.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
}

/** The article URL pattern: `/articles/<slug>/` and `/es/articles/<slug>/`. */
const ARTICLE_URL = /^\/(es\/)?articles\/([a-z0-9-]+)\/?$/;

/**
 * `lastmod` for an article's sitemap URL: its `updated` date, exactly as the
 * frontmatter states it. `null` for any other URL, a draft or a missing file.
 */
export function articleLastmod(url: string, root: string = ROOT): string | null {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const m = ARTICLE_URL.exec(pathname);
  if (!m) return null;
  const lang: ArticleLang = m[1] ? 'es' : 'en';
  const file = resolve(root, ARTICLES_DIR, m[2], `${lang}.md`);
  if (!existsSync(file)) return null;
  const data = parseArticleFile(readFileSync(file, 'utf-8'), file);
  // A draft is never built, so it has no URL to date.
  return data.draft ? null : isoDay(data.updated);
}
