/**
 * `pageModified` — the landing's own pages as a git-dated source — and the
 * two places its answer lands: the sitemap `lastmod` and the JSON-LD
 * `dateModified` on the home and experiment pages.
 *
 * The invariant is the same one `doc-last-modified.test.ts` guards for docs:
 * a page either carries its file's own last commit date or carries nothing.
 * A shallow clone's "newest commit" is its checkout time, so every git
 * failure mode must answer `null`, never the build clock.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { experimentModified, newestDate, pageContentModified, pageModified } from '../lib/doc-last-modified';
import { pageFileForUrl, sitemapSerialize } from '../lib/sitemap-lastmod';
import { experimentAppNode, webSiteNode } from '../lib/structured-data';
import type { Experiment } from '../lib/experiments';

const ROOT = process.cwd();

function git(dir: string, args: string[], env: Record<string, string> = {}): string {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

/** A throwaway repo with a committed `src/pages/letria.astro`. */
function makeRepo(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'page-mod-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'test@example.com']);
  git(dir, ['config', 'user.name', 'Test']);
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function commitFile(dir: string, rel: string, content: string, date: string): void {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  git(dir, ['add', rel]);
  git(dir, ['commit', '-qm', 'update'], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
}

const OLD = '2020-01-02T03:04:05+00:00';
const NEW = '2021-06-07T08:09:10+00:00';

describe('pageModified', () => {
  it('returns the newest commit’s %cI for the file', () => {
    const { dir, cleanup } = makeRepo();
    try {
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      commitFile(dir, 'src/pages/letria.astro', 'v2', NEW);
      expect(Date.parse(pageModified('src/pages/letria.astro', dir) ?? '')).toBe(Date.parse(NEW));
    } finally {
      cleanup();
    }
  });

  it('returns null for an untracked file', () => {
    const { dir, cleanup } = makeRepo();
    try {
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      writeFileSync(join(dir, 'src/pages/canopy.astro'), 'untracked');
      expect(pageModified('src/pages/canopy.astro', dir)).toBeNull();
    } finally {
      cleanup();
    }
  });

  it('returns null inside a shallow clone', () => {
    const { dir, cleanup } = makeRepo();
    const clone = mkdtempSync(join(tmpdir(), 'page-mod-clone-'));
    try {
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      execFileSync('git', ['clone', '--depth', '1', `file://${dir}`, clone], { stdio: 'ignore' });
      expect(git(clone, ['rev-parse', '--is-shallow-repository']).trim()).toBe('true');
      expect(pageModified('src/pages/letria.astro', clone)).toBeNull();
    } finally {
      cleanup();
      rmSync(clone, { recursive: true, force: true });
    }
  });

  it('returns null when root is not a repository', () => {
    const dir = mkdtempSync(join(tmpdir(), 'page-mod-nogit-'));
    try {
      expect(pageModified('src/pages/letria.astro', dir)).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('pageFileForUrl', () => {
  it('maps covered URLs with or without the trailing slash', () => {
    expect(pageFileForUrl('https://univerlab.org/')).toBe('src/pages/index.astro');
    expect(pageFileForUrl('https://univerlab.org')).toBe('src/pages/index.astro');
    expect(pageFileForUrl('https://univerlab.org/es/')).toBe('src/pages/es/index.astro');
    expect(pageFileForUrl('https://univerlab.org/letria/')).toBe('src/pages/letria.astro');
    expect(pageFileForUrl('https://univerlab.org/letria')).toBe('src/pages/letria.astro');
    expect(pageFileForUrl('https://univerlab.org/es/letria/')).toBe('src/pages/es/letria.astro');
    expect(pageFileForUrl('https://univerlab.org/astro-denoise/')).toBe('src/pages/astro-denoise.astro');
  });

  it('returns null for everything else', () => {
    expect(pageFileForUrl('https://univerlab.org/gitkit/docs/')).toBeNull();
    expect(pageFileForUrl('https://univerlab.org/experiments/')).toBeNull();
    expect(pageFileForUrl('https://univerlab.org/es/experiments/')).toBeNull();
    expect(pageFileForUrl('https://univerlab.org/not-an-experiment/')).toBeNull();
  });
});

describe('pageContentModified', () => {
  it('a newer commit in the view the page renders dates the page', () => {
    const { dir, cleanup } = makeRepo();
    try {
      commitFile(dir, 'src/pages/es/letria.astro', "---\nimport Letria from '../../views/experiments/Letria.astro';\n---\n<Letria />\n", OLD);
      commitFile(dir, 'src/views/experiments/Letria.astro', 'v2', NEW);
      expect(Date.parse(pageContentModified('src/pages/es/letria.astro', dir) ?? '')).toBe(Date.parse(NEW));
    } finally {
      cleanup();
    }
  });

  it('an experiment is dated by its own block of copy, not by its neighbour’s', () => {
    const { dir, cleanup } = makeRepo();
    const copy = (a: string, b: string) => `export const x = {\n    letria: {\n      t: '${a}',\n    },\n    'quorum': {\n      t: '${b}',\n    },\n};\n`;
    try {
      for (const id of ['letria', 'quorum']) commitFile(dir, `src/pages/${id}.astro`, 'v1', OLD);
      commitFile(dir, 'src/i18n/en-experiments.ts', copy('a', 'b'), OLD);
      commitFile(dir, 'src/i18n/en-experiments.ts', copy('a', 'c'), NEW);
      expect(Date.parse(experimentModified('quorum', 'en', dir) ?? '')).toBe(Date.parse(NEW));
      expect(Date.parse(experimentModified('letria', 'en', dir) ?? '')).toBe(Date.parse(OLD));
    } finally {
      cleanup();
    }
  });

  it('newestDate skips empty and unreadable values', () => {
    expect(newestDate(OLD, null, 'x', NEW, undefined)).toBe(NEW);
    expect(newestDate(null, undefined)).toBeNull();
  });
});

describe('sitemapSerialize', () => {
  type Item = { url: string; lastmod?: string | Date };
  const serialize = (item: Item, root: string) => sitemapSerialize<Item>(item, root);

  it('sets lastmod on covered URLs from their own page file', () => {
    const { dir, cleanup } = makeRepo();
    try {
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      commitFile(dir, 'src/pages/es/letria.astro', 'v1', NEW);
      expect(Date.parse(String(serialize({ url: 'https://univerlab.org/letria/' }, dir).lastmod))).toBe(Date.parse(OLD));
      expect(Date.parse(String(serialize({ url: 'https://univerlab.org/es/letria/' }, dir).lastmod))).toBe(Date.parse(NEW));
    } finally {
      cleanup();
    }
  });

  it('sets no lastmod on a non-covered URL', () => {
    const { dir, cleanup } = makeRepo();
    try {
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      const item = serialize({ url: 'https://univerlab.org/gitkit/docs/' }, dir);
      expect(item.lastmod).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it('sets no lastmod when pageModified has no honest date', () => {
    const { dir, cleanup } = makeRepo();
    const empty = mkdtempSync(join(tmpdir(), 'page-mod-empty-'));
    try {
      // canopy.astro was never committed: the log is empty.
      commitFile(dir, 'src/pages/letria.astro', 'v1', OLD);
      expect(serialize({ url: 'https://univerlab.org/canopy/' }, dir).lastmod).toBeUndefined();
      // Not a repository at all: git fails, so the covered URL stays bare.
      expect(serialize({ url: 'https://univerlab.org/letria/' }, empty).lastmod).toBeUndefined();
    } finally {
      cleanup();
      rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('JSON-LD dateModified', () => {
  const site = new URL('https://univerlab.org/');
  const exp = (over: Partial<Experiment> = {}): Experiment => ({
    id: 'letria',
    name: 'Letria',
    ipa: '/ˈlɛ.tri.a/',
    number: 'EXP-001',
    status: 'active',
    essenceHex: '#e06fc0',
    github: 'https://github.com/UniverLab/letria',
    license: 'MIT',
    motif: 'x',
    thread: '@i18n',
    builtWith: ['canopy'],
    install: { unix: 'curl x | sh' },
    ...over,
  });
  const DATE = '2026-12-01T10:00:00-05:00';

  it('the WebSite node carries dateModified when a date exists and omits it otherwise', () => {
    const withDate = webSiteNode(site, { description: 'd', inLanguage: 'en', dateModified: DATE });
    expect(withDate.dateModified).toBe(DATE);
    for (const value of [null, undefined, '']) {
      const node = webSiteNode(site, { description: 'd', inLanguage: 'en', dateModified: value });
      expect('dateModified' in node).toBe(false);
    }
  });

  it('the SoftwareApplication node carries dateModified when a date exists and omits it otherwise', () => {
    const withDate = experimentAppNode({
      site,
      exp: exp(),
      tagline: 't',
      pageUrl: 'https://univerlab.org/letria/',
      dateModified: DATE,
    })!;
    expect(withDate.dateModified).toBe(DATE);
    const without = experimentAppNode({ site, exp: exp(), tagline: 't', pageUrl: 'https://univerlab.org/letria/' })!;
    expect('dateModified' in without).toBe(false);
    const nulled = experimentAppNode({
      site,
      exp: exp(),
      tagline: 't',
      pageUrl: 'https://univerlab.org/letria/',
      dateModified: null,
    })!;
    expect('dateModified' in nulled).toBe(false);
  });

  it('the WebApplication literal carries it too', () => {
    const node = experimentAppNode({
      site,
      exp: exp({ install: undefined, url: 'https://quorum.univerlab.org' }),
      tagline: 't',
      pageUrl: 'https://univerlab.org/quorum/',
      dateModified: DATE,
    })!;
    expect(node['@type']).toBe('WebApplication');
    expect(node.dateModified).toBe(DATE);
  });

  it('both layouts read the date from their own page file', () => {
    const home = execFileSync('cat', [resolve(ROOT, 'src/views/Home.astro')], { encoding: 'utf8' });
    const layout = execFileSync('cat', [resolve(ROOT, 'src/layouts/ExperimentLayout.astro')], { encoding: 'utf8' });
    // Home: en and es are different files, so each locale asks for its own.
    expect(home).toContain("pageContentModified(lang === 'es' ? 'src/pages/es/index.astro' : 'src/pages/index.astro')");
    expect(home).toContain('webSiteNode(');
    // Experiment pages: the es twin's file dates the es page.
    expect(layout).toContain("newestDate(experimentModified(id, lang), release?.publishedAt)");
    expect(layout).toContain('dateModified: modified');
  });
});
