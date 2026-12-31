/**
 * The last time a docs source file actually changed, read from git.
 *
 * The freshness date on a docs page is not a build timestamp: a build that ran
 * one minute ago says nothing about when the document was written, and a
 * `dateModified` of "now" on every page is exactly the lie that makes
 * `dateModified` worthless to search and generative engines. The only honest
 * source is the file's own history in its own repository, so the date comes
 * from `git log -1 --format=%cI -- <file>` run in the sibling checkout the
 * page was rendered from.
 *
 * Two guards keep that honest:
 *
 *  - **Shallow check first.** A shallow clone's newest commit is its checkout
 *    time, so `git log -1` on one would report "the page was refreshed today"
 *    forever. `rev-parse --is-shallow-repository` runs *before* the log; when
 *    it answers `true` the date is omitted rather than guessed.
 *  - **Fail open to "no date".** A missing checkout, a file with no history, a
 *    broken git, a path outside `DOCS_BASES` — all return `null`, and a page
 *    with no date simply renders no date (FR4) and emits no `dateModified`
 *    (FR3). Never the build time, never a zero date.
 *
 * `git log -- <path>` needs a repo-relative path and must run with
 * `-C <repoRoot>`: passing `../harness-canopy/docs/x.md` matches nothing, which
 * is the silent version of the same bug — so `docsFileFor` resolves the repo
 * root and the in-repo path once, and everything downstream uses that pair.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { DOCS_BASES } from '../data/docs-bases';

/** Build cwd is the project root (npm scripts and jest both run from there). */
const ROOT = process.cwd();

/** How a `git` invocation is run. Injectable so the branches are testable
 *  without a repository; the default is what the build uses. */
export type GitExec = (cmd: string, args: string[]) => string;

const runGit: GitExec = (cmd, args) =>
  execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

/**
 * Which sibling repository a document belongs to, and where it sits inside it.
 *
 * Returns `null` for anything that is not one of the experiment docs folders —
 * "not ours" is a real answer, not an error, because the markdown pipeline also
 * compiles this repository's own files.
 */
export function docsFileFor(absPath: string): { repoRoot: string; repoRel: string } | null {
  if (!absPath) return null;
  const target = resolve(ROOT, absPath);
  for (const base of Object.values(DOCS_BASES)) {
    const docsRoot = resolve(ROOT, base);
    const within = relative(docsRoot, target);
    // `within` is '' when the path *is* the docs folder, and starts with '..'
    // when it escapes it — neither is a file of that collection.
    if (!within || within.startsWith('..') || isAbsolute(within)) continue;
    const repoRoot = resolve(ROOT, base, '..');
    return { repoRoot, repoRel: relative(repoRoot, target) };
  }
  return null;
}

/** Per-absolute-path memo: the plugin (rendering the markdown) and the layout
 *  (building the JSON-LD) ask the same question twice per document, and their
 *  two answers must not disagree. Only the real `git` path is memoized — an
 *  injected `exec` in a test always runs. */
const cache = new Map<string, string | null>();

function lastModified(absPath: string, exec: GitExec): string | null {
  const where = docsFileFor(absPath);
  if (!where) return null;
  const { repoRoot, repoRel } = where;

  let shallow: string;
  try {
    shallow = exec('git', ['-C', repoRoot, 'rev-parse', '--is-shallow-repository']).trim();
  } catch {
    return null; // no git, no repo, unreadable — no date, never a fake one
  }
  if (shallow === 'true') return null;

  try {
    const iso = exec('git', ['-C', repoRoot, 'log', '-1', '--format=%cI', '--', repoRel]).trim();
    return iso || null; // empty log = the file has no history yet
  } catch {
    return null;
  }
}

/**
 * Where the prebuild snapshot lives. `scripts/snapshot-docs-dates.ts` writes it
 * before Astro starts; `UNIVERLAB_DOCS_DATES_SNAPSHOT` overrides it for tests.
 */
function snapshotPath(): string {
  return process.env.UNIVERLAB_DOCS_DATES_SNAPSHOT ?? resolve(ROOT, '.astro/docs-last-modified.json');
}

/**
 * The prebuild snapshot table (`absolute path -> %cI date or null`), or `null`
 * when there is no usable snapshot and git is the source. A present snapshot
 * is a closed world: it was taken in one instant before the build, so every
 * call site that reads it agrees even when a sibling repo commits mid-build.
 */
function readSnapshotTable(): Record<string, unknown> | null {
  let raw: string;
  try {
    raw = readFileSync(snapshotPath(), 'utf8');
  } catch {
    return null; // no snapshot (dev, tests) — fall back to git
  }
  try {
    const data: unknown = JSON.parse(raw);
    return typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
  } catch {
    return null; // corrupt snapshot — fail open to git, never to a fake date
  }
}

/**
 * The commit date of a docs source file as `git log --format=%cI` reports it
 * (`2026-09-19T01:10:27-05:00`), or `null` when there is no trustworthy date.
 *
 * During a build the answer comes from the prebuild snapshot, not from git:
 * the content sync (the visible line) and the page render (`dateModified`)
 * run minutes apart, and a sibling commit between them used to give the two
 * renderings two different dates and fail `check-seo`.
 */
export function docLastModified(absPath: string, exec?: GitExec): string | null {
  const key = resolve(ROOT, absPath);
  if (exec) return lastModified(key, exec);
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const table = readSnapshotTable();
  const value = table ? (typeof table[key] === 'string' ? (table[key] as string) : null) : lastModified(key, runGit);
  cache.set(key, value);
  return value;
}

/** Per-`(root, path)` memo: the sitemap serializer and each page frontmatter
 *  ask about the same page file, and the answers must agree. */
const pageCache = new Map<string, string | null>();
/** `rev-parse --is-shallow-repository` is a property of the checkout, not the
 *  file, so it runs once per root per build. */
const shallowCache = new Map<string, boolean>();

function gitIn(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
}

/**
 * The last commit date of a file inside *this* repository — the same `%cI`
 * answer `docLastModified` gives for sibling docs, for the landing's own
 * pages. `path` is relative to `root` (the repo root; defaults to the build
 * cwd) and git runs with `cwd = root`, because `git log -- <path>` matches
 * nothing on a repo-relative-looking path that is not one.
 *
 * Same honesty rules as the docs reader: a shallow clone's newest commit is
 * its checkout time, so the date is omitted rather than reported as "today";
 * an untracked file, an empty log, a missing git or a non-repo `root` all
 * answer `null`.
 */
export function pageModified(path: string, root: string = ROOT): string | null {
  const key = `${root}\n${path}`;
  const hit = pageCache.get(key);
  if (hit !== undefined) return hit;

  let value: string | null = null;
  try {
    let shallow = shallowCache.get(root);
    if (shallow === undefined) {
      shallow = gitIn(root, ['rev-parse', '--is-shallow-repository']).trim() === 'true';
      shallowCache.set(root, shallow);
    }
    if (!shallow) {
      const iso = gitIn(root, ['log', '-1', '--format=%cI', '--', path]).trim();
      value = iso || null;
    }
  } catch {
    value = null; // no git, no repo, unreadable path — no date, never a fake one
  }
  pageCache.set(key, value);
  return value;
}

/** The later of several ISO dates; empty and unreadable values are ignored. */
export function newestDate(...dates: (string | null | undefined)[]): string | null {
  let newest: string | null = null;
  for (const date of dates) {
    if (!date || Number.isNaN(Date.parse(date))) continue;
    if (newest === null || Date.parse(date) > Date.parse(newest)) newest = date;
  }
  return newest;
}

/**
 * When a page's content last changed: the newest commit among the page file
 * and the view it renders. The files under `src/pages` only import a view and
 * hardly ever change, so their own date says nothing about what is read there.
 */
export function pageContentModified(path: string, root: string = ROOT): string | null {
  const own = pageModified(path, root);
  if (own === null) return null;
  let view: string | undefined;
  try {
    view = /from\s+['"](\.[^'"]*\/views\/[^'"]+\.astro)['"]/.exec(readFileSync(resolve(root, path), 'utf8'))?.[1];
  } catch {
    return own;
  }
  return view ? newestDate(own, pageModified(relative(root, resolve(root, dirname(path), view)), root)) : own;
}

/**
 * When an experiment's landing page last changed: its page file, its view, or
 * its own block of copy in the dictionary. The dictionary holds every
 * experiment, so git is asked for that block's lines, not for the whole file.
 */
export function experimentModified(id: string, lang: 'en' | 'es', root: string = ROOT): string | null {
  const page = pageContentModified(`src/pages/${lang === 'es' ? 'es/' : ''}${id}.astro`, root);
  if (page === null) return null;
  const key = `${root}\n${lang}:${id}`;
  let copy = pageCache.get(key);
  if (copy === undefined) {
    try {
      const block = `/^    '\\{0,1\\}${id}'\\{0,1\\}: {/,/^    },/:src/i18n/${lang}-experiments.ts`;
      copy = gitIn(root, ['log', '-1', '-s', '--format=%cI', '-L', block]).trim().split('\n')[0] || null;
    } catch {
      copy = null;
    }
    pageCache.set(key, copy);
  }
  return newestDate(page, copy);
}
