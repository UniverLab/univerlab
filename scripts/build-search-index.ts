import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { NOINDEX } from './build-md.ts';
import {
  buildIndex,
  serializeIndex,
  type BuildPage,
  type SearchIndex,
  type SearchLang,
  type SectionDoc,
} from '../src/lib/search-index.ts';

/**
 * Writes `dist/search-index/` from the pages of the sitemap: one page per
 * sitemap `loc`, its text taken from the Markdown twin the build just wrote
 * (`index.md`), cut by heading. Pages marked noindex are skipped, as the
 * sitemap and the twins skip them. Runs after build-md, before build-llms.
 */

const decode = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** The `<loc>` values of a sitemap, in document order. */
export function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => decode(m[1]));
}

/** Markdown to the plain text the index holds: links keep their label, markup goes. */
export function plainText(md: string): string {
  return md
    .replace(/\\(?=[^\w\s])/g, '') // Markdown escapes: `3\.` reads `3.`
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[`*_>|#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A heading's key for matching the twin's heading to the HTML id: letters and digits only. */
const headingKey = (s: string): string => s.replace(/[^\p{L}\p{N}]+/gu, '').toLowerCase();

/** The anchors of the page's `h2`–`h4` elements, keyed by heading text. */
export function headingAnchors(html: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of html.matchAll(/<h([2-4])\b[^>]*?\bid="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const text = decode(m[3].replace(/<[^>]+>/g, ' '));
    const key = headingKey(text);
    if (key && !out.has(key)) out.set(key, m[2]);
  }
  return out;
}

/** The title and the sections of a twin: a section starts at each `##` or `###` heading. */
export function twinSections(twin: string, anchors: Map<string, string>): { title: string; sections: SectionDoc[] } {
  const fm = twin.match(/^---\n([\s\S]*?)\n---\n/);
  const body = fm ? twin.slice(fm[0].length) : twin;
  const fmTitle = fm?.[1].match(/^title: "((?:[^"\\]|\\.)*)"/m)?.[1].replace(/\\(.)/g, '$1') ?? '';
  const h1 = body.match(/^# (.+)$/m)?.[1].trim() ?? '';
  const title = fmTitle || h1;

  const sections: SectionDoc[] = [];
  let heading = title;
  let anchor = '';
  let chunk: string[] = [];
  const flush = () => {
    sections.push({ h: plainText(heading), a: anchor, x: plainText(chunk.join('\n')) });
  };
  for (const line of body.split('\n')) {
    if (/^# /.test(line)) continue;
    const h = /^(##|###) (.+)$/.exec(line);
    if (!h) {
      chunk.push(line);
      continue;
    }
    flush();
    heading = h[2].trim();
    anchor = anchors.get(headingKey(plainText(heading))) ?? '';
    chunk = [];
  }
  flush();
  return { title: plainText(title), sections };
}

/** Every indexable page of `dist`, in sitemap order: URL, title, language and sections. */
export function collectPages(distDir: string): BuildPage[] {
  const sitemap = resolve(distDir, 'sitemap-0.xml');
  if (!existsSync(sitemap)) return [];
  const pages: BuildPage[] = [];
  for (const loc of sitemapLocs(readFileSync(sitemap, 'utf-8'))) {
    const path = new URL(loc).pathname;
    const dir = resolve(distDir, path.replace(/^\//, ''));
    const htmlFile = resolve(dir, 'index.html');
    const twinFile = resolve(dir, 'index.md');
    if (!existsSync(htmlFile)) throw new Error(`build-search-index: sitemap lists ${loc} but ${htmlFile} is missing`);
    const html = readFileSync(htmlFile, 'utf-8');
    if (NOINDEX.test(html)) continue;
    if (!existsSync(twinFile)) throw new Error(`build-search-index: ${loc} has no markdown twin`);
    const lang = /<html[^>]*\blang="([a-zA-Z-]+)"/.exec(html)?.[1].toLowerCase().startsWith('es') ? 'es' : 'en';
    const { title, sections } = twinSections(readFileSync(twinFile, 'utf-8'), headingAnchors(html));
    pages.push({ u: loc, t: title, l: lang as SearchLang, sections });
  }
  return pages.sort((a, b) => (a.u < b.u ? -1 : a.u > b.u ? 1 : 0));
}

/** Writes the index for the pages of `distDir`. Returns the index it wrote. */
export function writeSearchIndex(distDir: string): SearchIndex {
  const index = buildIndex(collectPages(distDir));
  const root = resolve(distDir, 'search-index');
  rmSync(root, { recursive: true, force: true });
  for (const [rel, text] of serializeIndex(index)) {
    const file = resolve(root, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf-8');
  }
  return index;
}

export function main(distDir = resolve(process.cwd(), 'dist')): void {
  if (!existsSync(distDir)) {
    console.log('build-search-index: dist/ not found, skipping search index.');
    return;
  }
  const index = writeSearchIndex(distDir);
  console.log(
    `build-search-index: ${index.meta.pages.length} page(s), ${index.meta.sections} section(s).`,
  );
}

const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith('build-search-index.ts') || process.argv[1].endsWith('build-search-index.js')
);
if (isDirectRun) {
  main();
}
