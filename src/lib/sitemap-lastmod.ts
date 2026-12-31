/**
 * `lastmod` for the sitemap's covered pages, read from git.
 *
 * The sitemap used to carry no dates at all; the GEO audit flagged that the
 * pages an agent is most likely to cite — the home and the eight experiment
 * landings, English and Spanish — said nothing about when they last changed.
 * The date is the newest of the page's own content (`pageContentModified`) and,
 * for an experiment, the release its page shows: the same rule the JSON-LD
 * `dateModified` follows, so both tell one story. A shallow clone, an
 * untracked file or any git failure yields `null`, and the URL simply keeps
 * no `lastmod` — never the build clock.
 *
 * Coverage is a closed list, not a pattern: every other URL (docs pages,
 * listing pages, endpoints) keeps no `lastmod`, exactly as before.
 */
import { experimentModified, newestDate, pageContentModified } from './doc-last-modified';
import { articleLastmod } from './articles';
import { experiments } from './experiments';
import { latestRelease } from './releases';

const ROOT = process.cwd();

/** The experiment landings that get a date — the ids are the page filenames. */
const EXPERIMENT_PAGES = new Set([
  'letria',
  'canopy',
  'gitkit',
  'quorum',
  'demostage',
  'ghscaff',
  'facetmedia',
  'basamento',
  'astro-denoise',
]);

/**
 * The page file a sitemap URL is built from, or `null` when the URL is not
 * one of the covered pages. `trailingSlash: 'ignore'` means the sitemap can
 * carry either spelling, so the trailing slash is stripped before matching;
 * `/` itself strips to empty and is handled first.
 */
export function pageFileForUrl(url: string): string | null {
  let pathname: string;
  try {
    pathname = new URL(url).pathname;
  } catch {
    return null;
  }
  const bare = pathname.replace(/\/+$/, '');
  if (bare === '') return 'src/pages/index.astro';
  if (bare === '/es') return 'src/pages/es/index.astro';
  const en = /^\/([a-z0-9-]+)$/.exec(bare);
  if (en && EXPERIMENT_PAGES.has(en[1])) return `src/pages/${en[1]}.astro`;
  const es = /^\/es\/([a-z0-9-]+)$/.exec(bare);
  if (es && EXPERIMENT_PAGES.has(es[1])) return `src/pages/es/${es[1]}.astro`;
  // The product's capability index, one level below its landing.
  if (bare === '/facetmedia/capabilities') return 'src/pages/facetmedia/capabilities.astro';
  if (bare === '/es/facetmedia/capabilities') return 'src/pages/es/facetmedia/capabilities.astro';
  return null;
}

type SitemapItemLike = { url: string | URL; lastmod?: string | Date };

/**
 * The sitemap integration's `serialize` hook: stamps `lastmod` on the covered
 * URLs and returns every item otherwise untouched. `root` is the repo root
 * `pageContentModified` runs git in — injectable so tests can point at a fixture
 * repository; the build leaves it at the project root.
 */
export function sitemapSerialize<T extends SitemapItemLike>(item: T, root: string = ROOT): T {
  const file = pageFileForUrl(String(item.url));
  if (file) {
    const modified = pageContentModified(file, root);
    if (modified !== null) item.lastmod = modified;
  }
  // An article is dated by its own `updated` frontmatter, the date it states.
  const articled = articleLastmod(String(item.url), root);
  if (articled) item.lastmod = articled;
  return item;
}

/** `sitemapSerialize` for the real build: an experiment is dated by its page,
 *  its copy and its release, exactly as its JSON-LD is. */
export async function sitemapSerializeWithReleases<T extends SitemapItemLike>(item: T): Promise<T> {
  sitemapSerialize(item);
  const id = pageFileForUrl(String(item.url))?.split('/').pop()?.replace('.astro', '');
  const exp = experiments.find((e) => e.id === id);
  if (exp?.github) {
    const lang = pageFileForUrl(String(item.url))?.startsWith('src/pages/es/') ? 'es' : 'en';
    const modified = newestDate(experimentModified(exp.id, lang), (await latestRelease(exp.github))?.publishedAt);
    if (modified) item.lastmod = modified;
  }
  return item;
}
