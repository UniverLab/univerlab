/**
 * Tests for the shared highest-stable-release rule (src/lib/stable-release.ts)
 * and its two consumers: the build action (scripts/stable-release-tag.ts +
 * .github/actions/build-site/action.yml) and the tool pages (LabPlate + seal).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { selectStableRelease } from '../lib/stable-release';

const REPO = resolve(__dirname, '..', '..');

const stable = (tag: string, publishedAt = '2026-02-01T00:00:00Z', htmlUrl = '') => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: publishedAt,
  created_at: publishedAt,
  html_url: htmlUrl || `https://github.com/UniverLab/x/releases/tag/${tag}`,
});

describe('selectStableRelease', () => {
  it('ignores order: an older release listed first still loses to the newer stable', () => {
    // astro-denoise showed 0.5.0 for two weeks because the "Latest" mark
    // stayed on it after 0.6.0 was published — order must never decide.
    const won = selectStableRelease([stable('v0.5.0', '2026-01-01T00:00:00Z'), stable('v0.6.0')]);
    expect(won?.version).toBe('v0.6.0');
    const reversed = selectStableRelease([stable('v0.6.0'), stable('v0.5.0', '2026-01-01T00:00:00Z')]);
    expect(reversed?.version).toBe('v0.6.0');
  });

  it('ignores a prerelease higher than the last stable', () => {
    const won = selectStableRelease([
      stable('v0.6.0'),
      { ...stable('v0.7.0-rc.1'), prerelease: true },
    ]);
    expect(won?.version).toBe('v0.6.0');
  });

  it('ignores drafts', () => {
    const won = selectStableRelease([
      stable('v0.6.0'),
      { ...stable('v1.0.0'), draft: true },
    ]);
    expect(won?.version).toBe('v0.6.0');
  });

  it('a backport published after a higher version still loses to it', () => {
    const won = selectStableRelease([
      stable('v0.6.0', '2026-02-01T00:00:00Z'),
      stable('v0.5.1', '2026-03-01T00:00:00Z'),
    ]);
    expect(won?.version).toBe('v0.6.0');
  });

  it('ignores tags that are not semantic versions', () => {
    const won = selectStableRelease([
      { ...stable('nightly'), tag_name: 'nightly' },
      { ...stable('v1.2'), tag_name: 'v1.2' },
      { ...stable('2026.01'), tag_name: '2026.01' },
      { ...stable('v1.2.3.4'), tag_name: 'v1.2.3.4' },
      stable('v0.4.0'),
    ]);
    expect(won?.version).toBe('v0.4.0');
  });

  it('compares numerically, so v0.10.0 beats v0.9.0', () => {
    expect(selectStableRelease([stable('v0.9.0'), stable('v0.10.0')])?.version).toBe('v0.10.0');
  });

  it('returns null when no release is stable', () => {
    expect(selectStableRelease([])).toBeNull();
    expect(selectStableRelease(null)).toBeNull();
    expect(selectStableRelease(undefined)).toBeNull();
    expect(selectStableRelease('nope' as unknown as [])).toBeNull();
    expect(
      selectStableRelease([
        { ...stable('v1.0.0'), prerelease: true },
        { ...stable('v0.9.0'), draft: true },
      ]),
    ).toBeNull();
    expect(selectStableRelease([{ ...stable('nightly'), tag_name: 'nightly' }])).toBeNull();
  });

  it('keeps the tag verbatim and falls back to created_at and the slug URL', () => {
    const won = selectStableRelease(
      [{ tag_name: '1.2.3', draft: false, prerelease: false, created_at: '2026-04-01T00:00:00Z' }],
      'UniverLab/x',
    );
    expect(won).toEqual({
      version: '1.2.3',
      publishedAt: '2026-04-01T00:00:00Z',
      url: 'https://github.com/UniverLab/x/releases/tag/1.2.3',
    });
  });
});

describe('build action uses the shared rule', () => {
  const action = readFileSync(resolve(REPO, '.github/actions/build-site/action.yml'), 'utf8');
  const script = readFileSync(resolve(REPO, 'scripts/stable-release-tag.ts'), 'utf8');

  it('lists releases through stable-release-tag instead of the Latest mark', () => {
    expect(action).toContain('stable-release-tag');
    expect(action).toContain('releases?per_page=100');
    expect(action).not.toContain('release view');
    expect(action).not.toContain('releases/latest');
  });

  it('keeps the empty-tag error so a repo with no stable release fails loudly', () => {
    expect(action).toMatch(/\[\s*-n\s*"\$tag"\s*\]\s*\|\|\s*\{\s*echo "::error::/);
  });

  it('the tag script shares the rule instead of reimplementing it', () => {
    expect(script).toContain('selectStableRelease');
    expect(script).toContain('src/lib/stable-release.ts');
  });
});

describe('docs tag choice for the stable docs checkouts', () => {
  // Runs the real tag script the build action pipes `gh api` into.
  const TAG_SCRIPT = resolve(REPO, 'scripts/stable-release-tag.ts');
  const tagFor = (stdin: string) =>
    spawnSync(process.execPath, [TAG_SCRIPT], { input: stdin, encoding: 'utf8' });

  it('prints the highest stable tag of a list that was read', () => {
    const res = tagFor(JSON.stringify([stable('v0.5.0'), stable('v0.6.0')]));
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('v0.6.0\n');
  });

  it('a list that was read with no stable release prints nothing and exits 0: the default branch stays', () => {
    const res = tagFor(JSON.stringify([{ ...stable('v1.0.0'), prerelease: true }]));
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('an unreadable list fails: empty input, not JSON, or not a list', () => {
    for (const stdin of ['', 'Not Found', '{"message":"Not Found"}']) {
      const res = tagFor(stdin);
      expect(res.status).not.toBe(0);
      expect(res.stdout).toBe('');
      expect(res.stderr).toMatch(/stable-release-tag: the releases list is not/);
    }
  });

  it('the build action fails on an unreadable list instead of falling back to the default branch', () => {
    const action = readFileSync(resolve(REPO, '.github/actions/build-site/action.yml'), 'utf8');
    expect(action).toContain('list=$(gh api "repos/UniverLab/${repo}/releases?per_page=100")');
    expect(action).toContain('tag=$(printf \'%s\' "$list" | node scripts/stable-release-tag.ts)');
    expect(action).not.toMatch(/stable-release-tag\.ts \|\| true/);
  });
});

describe('concept-DOI label covers all versions', () => {
  const plate = readFileSync(resolve(REPO, 'src/components/LabPlate.astro'), 'utf8');
  const layout = readFileSync(resolve(REPO, 'src/layouts/ExperimentLayout.astro'), 'utf8');

  it('both languages carry the covers-all-versions label', () => {
    expect(en.plate.doiAllVersions).toBe('covers all versions');
    expect(es.plate.doiAllVersions).toBe('cubre todas las versiones');
  });

  it('the plate DOI link shows the label and names it accessibly; href and value unchanged', () => {
    expect(plate).toContain('DOI ${exp.citation.doi} · ${t.plate.doiAllVersions}');
    expect(plate).toContain('aria-label={`DOI ${exp.citation.doi} · ${t.plate.doiAllVersions}`}');
    expect(plate).toContain('href={`https://doi.org/${exp.citation.doi}`}');
  });

  it('the seal keys the DOI with the same label and name; the value and link stay exact', () => {
    expect(layout).toContain('seal-doi');
    expect(layout).toContain('DOI · {t.plate.doiAllVersions}');
    expect(layout).toContain('aria-label={`DOI ${exp.citation.doi} · ${t.plate.doiAllVersions}`}');
    expect(layout).toContain('<span class="seal-val">{exp.citation.doi}</span>');
    expect(layout).toContain('href={`https://doi.org/${exp.citation.doi}`}');
  });

  it('the longer seal key wraps instead of overflowing a 360 px viewport', () => {
    expect(layout).toContain('.seal-doi { flex-wrap: wrap; }');
  });
});

// Keep this file a module: without it the top-level `stable` helper would
// collide with other test files' same-named scripts, which `tsc` reports as
// duplicate block-scoped variables.
export {};
