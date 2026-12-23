/**
 * Tests for the automatic site refresh (src/lib/tool-releases.ts and its two
 * `scripts/*.mjs` CLIs, wired in .github/workflows/site-refresh.yml).
 *
 * The refresh compares the releases the live site was built with
 * (`dist/tool-releases.json`, published by every site build) against the
 * newest releases published now, and deploys only when the live site version
 * equals the version of the release tag it built. A new, deleted or changed
 * newest release means rebuild. An unreadable live file (missing, an error
 * answer, not JSON) fails the run: it is never an outdated verdict, which
 * would redeploy every 30 minutes. A tool GitHub does not answer for fails
 * the run before the deploy, so a page never loses its version.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  checkForRefresh,
  compareToolReleases,
  LiveReleasesUnreadableError,
  readCurrentReleases,
  readLiveReleases,
  selectNewestRelease,
  SITE_KEY,
  ToolReleasesApiError,
  trackedTools,
  type FetchLike,
  type ToolReleaseMap,
  type TrackedExperiment,
} from '../lib/tool-releases';

const ROOT = resolve(__dirname, '..', '..');

const EXPS: TrackedExperiment[] = [
  { id: 'canopy', github: 'https://github.com/UniverLab/harness-canopy' },
  { id: 'letria', github: 'https://github.com/UniverLab/letria' },
];

// The production address of the Pages project: univerlab.org answers GitHub
// runners with a challenge, so the refresh must never read it from there.
const LIVE = 'https://univerlab.pages.dev';
const CANOPY = 'UniverLab/harness-canopy';
const LETRIA = 'UniverLab/letria';
const SITE = '1.41.1';

const release = (tag: string, publishedAt = '2026-09-20T10:00:00Z') => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  published_at: publishedAt,
  created_at: publishedAt,
  html_url: `https://github.com/UniverLab/x/releases/tag/${tag}`,
});

const entry = (tag: string) => ({
  version: tag,
  publishedAt: '2026-09-20T10:00:00Z',
  url: `https://github.com/UniverLab/x/releases/tag/${tag}`,
});

/** A live file as a build of `site` publishes it. */
const liveFile = (tools: ToolReleaseMap, site = SITE): Record<string, unknown> => ({
  [SITE_KEY]: site,
  ...tools,
});

interface StubOptions {
  liveBody?: unknown;
  liveStatus?: number;
  liveThrows?: boolean;
  lists?: Record<string, { status?: number; body?: unknown }>;
}

function stubFetch(opts: StubOptions = {}): FetchLike {
  const { liveBody = {}, liveStatus = 200, liveThrows = false, lists = {} } = opts;
  return async (url: string) => {
    if (url === `${LIVE}/tool-releases.json`) {
      if (liveThrows) throw new Error('socket hang up');
      return {
        ok: liveStatus >= 200 && liveStatus < 300,
        status: liveStatus,
        json: async () => {
          if (liveBody instanceof Error) throw liveBody;
          return liveBody;
        },
      };
    }
    const m = /^https:\/\/api\.github\.com\/repos\/([^/]+\/[^/]+)\/releases/.exec(url);
    if (m) {
      const list = lists[m[1]] ?? { body: [] };
      const status = list.status ?? 200;
      return {
        ok: status >= 200 && status < 300,
        status,
        json: async () => list.body,
      };
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
}

describe('selectNewestRelease', () => {
  it('picks the newest by published date, not list order', () => {
    const won = selectNewestRelease(
      [release('v0.6.0', '2026-02-01T00:00:00Z'), release('v0.5.1', '2026-03-01T00:00:00Z')],
      'UniverLab/x',
    );
    expect(won?.version).toBe('v0.5.1');
  });

  it('counts prereleases: the newest published release wins, stable or not', () => {
    const won = selectNewestRelease([
      release('v0.6.0', '2026-09-01T00:00:00Z'),
      { ...release('v0.7.0-rc.1', '2026-09-20T10:00:00Z'), prerelease: true },
    ]);
    expect(won?.version).toBe('v0.7.0-rc.1');
  });

  it('ignores drafts', () => {
    const won = selectNewestRelease([release('v0.6.0'), { ...release('v0.7.0'), draft: true }]);
    expect(won?.version).toBe('v0.6.0');
  });

  it('returns null when no release is published', () => {
    expect(selectNewestRelease([])).toBeNull();
    expect(selectNewestRelease(null)).toBeNull();
    expect(selectNewestRelease(undefined)).toBeNull();
    expect(selectNewestRelease([{ ...release('v1.0.0'), draft: true }])).toBeNull();
    expect(selectNewestRelease([{ ...release('v1.0.0'), tag_name: '  ' }])).toBeNull();
  });

  it('falls back to created_at and the slug URL', () => {
    const won = selectNewestRelease(
      [{ tag_name: 'v1.0.0', draft: false, created_at: '2026-04-01T00:00:00Z' }],
      'UniverLab/x',
    );
    expect(won).toEqual({
      version: 'v1.0.0',
      publishedAt: '2026-04-01T00:00:00Z',
      url: 'https://github.com/UniverLab/x/releases/tag/v1.0.0',
    });
  });
});

describe('trackedTools', () => {
  it('reads the tool list from the site data, skipping entries without a repository', () => {
    expect(trackedTools(EXPS)).toEqual([
      { id: 'canopy', slug: CANOPY },
      { id: 'letria', slug: LETRIA },
    ]);
    expect(trackedTools([{ id: 'ghost', github: 'not-a-repository-url' }])).toEqual([]);
  });

  it('defaults to every live experiment with a repository', () => {
    const tools = trackedTools();
    expect(tools.length).toBeGreaterThan(0);
    for (const { slug } of tools) expect(slug).toMatch(/^[\w.-]+\/[\w.-]+$/);
  });
});

describe('compareToolReleases', () => {
  const tools: ToolReleaseMap = { [CANOPY]: entry('v0.6.0'), [LETRIA]: entry('v0.9.0') };
  const live = liveFile(tools);

  it('matches when the site version and every release are the newest published', () => {
    expect(compareToolReleases(live, { ...tools }, SITE)).toEqual({
      outdated: false,
      reason: 'live tool releases match the newest published releases',
    });
  });

  it('is outdated when a newer release is published', () => {
    const res = compareToolReleases(live, { ...tools, [CANOPY]: entry('v0.7.0') }, SITE);
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain(CANOPY);
  });

  it('is outdated when the newest release was deleted', () => {
    // v0.9.0 deleted on GitHub: v0.8.0 is newest again, but the live site
    // was built with v0.9.0.
    const res = compareToolReleases(live, { ...tools, [LETRIA]: entry('v0.8.0') }, SITE);
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain(LETRIA);
  });

  it('is outdated when a tool loses all its releases', () => {
    const res = compareToolReleases(live, { ...tools, [LETRIA]: null }, SITE);
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain(LETRIA);
  });

  it('is outdated when the live file tracks a tool the site no longer does', () => {
    const res = compareToolReleases(
      { ...live, 'UniverLab/retired': entry('v1.0.0') },
      tools,
      SITE,
    );
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain('UniverLab/retired');
  });

  it('never counts the site key as a tool the site no longer tracks', () => {
    expect(compareToolReleases(live, { ...tools }, SITE).outdated).toBe(false);
  });

  it('equal live site version: compares the tools and deploys when one moved', () => {
    const res = compareToolReleases(live, { ...tools, [CANOPY]: entry('v0.7.0') }, SITE);
    expect(res.outdated).toBe(true);
  });

  it('different live site version: skips the deploy and names both versions', () => {
    // A newer site release is live before its tag exists: the built tag is
    // still 1.41.1 here while the live file says 1.42.0.
    const res = compareToolReleases(liveFile(tools, '1.42.0'), { ...tools, [CANOPY]: entry('v0.7.0') }, SITE);
    expect(res.outdated).toBe(false);
    expect(res.reason).toContain('1.42.0');
    expect(res.reason).toContain(SITE);
    expect(res.reason).toMatch(/skipping the deploy/);
  });

  it('a live file without the site key (predates it) skips the deploy and says so', () => {
    const res = compareToolReleases({ ...tools }, { ...tools, [CANOPY]: entry('v0.7.0') }, SITE);
    expect(res.outdated).toBe(false);
    expect(res.reason).toContain('null');
    expect(res.reason).toContain(SITE);
  });
});

describe('checkForRefresh with a stubbed fetch', () => {
  const listsFor = (canopyTag: string | null, letriaTag = 'v0.9.0') => ({
    [CANOPY]: { body: canopyTag ? [release(canopyTag)] : [] },
    [LETRIA]: { body: [release(letriaTag)] },
  });
  const tools: ToolReleaseMap = { [CANOPY]: entry('v0.6.0'), [LETRIA]: entry('v0.9.0') };

  it('does nothing when the live releases match the newest published', () => {
    return expect(
      checkForRefresh(LIVE, stubFetch({ liveBody: liveFile(tools), lists: listsFor('v0.6.0') }), undefined, EXPS, SITE),
    ).resolves.toEqual({
      outdated: false,
      reason: 'live tool releases match the newest published releases',
    });
  });

  it('rebuilds when a newer release is published', async () => {
    const res = await checkForRefresh(
      LIVE,
      stubFetch({ liveBody: liveFile(tools), lists: listsFor('v0.7.0') }),
      undefined,
      EXPS,
      SITE,
    );
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain(CANOPY);
  });

  it('rebuilds when the newest release was deleted', async () => {
    const live = liveFile({ [CANOPY]: entry('v0.7.0'), [LETRIA]: entry('v0.9.0') });
    const res = await checkForRefresh(
      LIVE,
      stubFetch({ liveBody: live, lists: listsFor('v0.6.0') }),
      undefined,
      EXPS,
      SITE,
    );
    expect(res.outdated).toBe(true);
    expect(res.reason).toContain(CANOPY);
  });

  it('skips a deploy whose live site version differs from the built tag', async () => {
    const res = await checkForRefresh(
      LIVE,
      stubFetch({ liveBody: liveFile(tools, '1.42.0'), lists: listsFor('v0.7.0') }),
      undefined,
      EXPS,
      SITE,
    );
    expect(res.outdated).toBe(false);
    expect(res.reason).toContain('1.42.0');
  });

  it('reads the live file from the Pages production address, never univerlab.org', async () => {
    const seen: string[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      seen.push(url);
      return stubFetch({ liveBody: liveFile(tools), lists: listsFor('v0.6.0') })(url, init);
    };
    await checkForRefresh(LIVE, fetchFn, undefined, EXPS, SITE);
    expect(seen).toContain('https://univerlab.pages.dev/tool-releases.json');
    expect(seen.map((u) => new URL(u).hostname)).not.toContain('univerlab.org');
  });

  it('fails the run, not an outdated verdict, when the live file is missing', async () => {
    const err = await checkForRefresh(
      LIVE,
      stubFetch({ liveStatus: 404, lists: listsFor('v0.6.0') }),
      undefined,
      EXPS,
      SITE,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LiveReleasesUnreadableError);
    expect((err as Error).message).toMatch(/HTTP 404/);
    expect((err as Error).message).toContain(`${LIVE}/tool-releases.json`);
  });

  it('fails the run, not an outdated verdict, when the live file cannot be reached', async () => {
    await expect(
      checkForRefresh(LIVE, stubFetch({ liveThrows: true, lists: listsFor('v0.6.0') }), undefined, EXPS, SITE),
    ).rejects.toBeInstanceOf(LiveReleasesUnreadableError);
  });

  it('fails the run, not an outdated verdict, when the live file is unreadable', async () => {
    for (const liveBody of [new SyntaxError('bad json'), 'not an object', [entry('v0.6.0')], null]) {
      const err = await checkForRefresh(
        LIVE,
        stubFetch({ liveBody, lists: listsFor('v0.6.0') }),
        undefined,
        EXPS,
        SITE,
      ).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(LiveReleasesUnreadableError);
      expect((err as Error).message).toContain('tool-releases.json');
    }
  });

  it('fails when GitHub does not answer, naming the tool', async () => {
    await expect(
      checkForRefresh(
        LIVE,
        stubFetch({
          liveBody: liveFile(tools),
          lists: { ...listsFor('v0.6.0'), [CANOPY]: { status: 500, body: [] } },
        }),
        undefined,
        EXPS,
        SITE,
      ),
    ).rejects.toThrow(new RegExp(`${CANOPY}.*HTTP 500`));
  });
});

describe('readLiveReleases', () => {
  it('returns the parsed object, site key included', async () => {
    const body = liveFile({ [CANOPY]: entry('v0.6.0') });
    await expect(readLiveReleases(LIVE, stubFetch({ liveBody: body }))).resolves.toEqual(body);
  });
});

describe('readCurrentReleases', () => {
  it('sends the Bearer header when a token is set', async () => {
    const calls: { url: string; init?: object }[] = [];
    const fetchFn: FetchLike = async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200, json: async () => [release('v0.6.0')] };
    };
    await readCurrentReleases(fetchFn, 'tok123', EXPS);
    expect(calls).toHaveLength(2);
    for (const { init } of calls) {
      expect((init as { headers: Record<string, string> }).headers.Authorization).toBe(
        'Bearer tok123',
      );
    }
  });

  it('records null with one warning per unreadable tool when fail-open', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const current = await readCurrentReleases(
        stubFetch({ lists: { [CANOPY]: { status: 403, body: [] }, [LETRIA]: { body: [release('v0.9.0')] } } }),
        undefined,
        EXPS,
        { failOpen: true },
      );
      expect(current[CANOPY]).toBeNull();
      expect(current[LETRIA]?.version).toBe('v0.9.0');
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(String(warnSpy.mock.calls[0][0])).toContain(CANOPY);
    } finally {
      warnSpy.mockRestore();
    }
  });
});

describe('site-refresh wiring', () => {
  const workflow = readFileSync(resolve(ROOT, '.github/workflows/site-refresh.yml'), 'utf8');
  const production = readFileSync(resolve(ROOT, '.github/workflows/deploy-production.yml'), 'utf8');
  const build = readFileSync(resolve(ROOT, '.github/actions/build-site/action.yml'), 'utf8');
  const verify = readFileSync(resolve(ROOT, 'scripts/verify-live.sh'), 'utf8');

  it('runs every 30 minutes and by hand, with read-only permissions', () => {
    expect(workflow).toContain("cron: '7,37 * * * *'");
    expect(workflow).toContain('workflow_dispatch:');
    expect(workflow).toMatch(/permissions:\s*\n\s*contents: read/);
  });

  it('rebuilds the last release tag through the shared build action at stable docs', () => {
    expect(workflow).toContain('git checkout "$TAG"');
    expect(workflow).not.toContain('checkout@v4\n        with:\n          ref: main');
    expect(workflow).toContain('uses: ./univerlab/.github/actions/build-site');
    expect(workflow).toContain('docs-source: stable');
    expect(build).toContain('docs-source:');
    expect(build).toContain('node scripts/emit-tool-releases.mjs');
  });

  it('reads the branch docs by default and the stable docs on request', () => {
    for (const repo of ['letria', 'gitkit', 'ghscaff', 'demostage']) {
      expect(build).toContain(`stable-docs.outputs.${repo}`);
    }
    expect(build).toContain("if: inputs.docs-source == 'stable'");
    expect(build).toContain('stable-release-tag.ts');
  });

  it('deploys only Pages from the site-refresh environment, naming each missing secret', () => {
    expect(workflow).toContain('environment: site-refresh');
    expect(workflow).toContain('site-refresh is missing the CLOUDFLARE_API_TOKEN secret');
    expect(workflow).toContain('site-refresh is missing the CLOUDFLARE_ACCOUNT_ID secret');
    expect(workflow).toContain('pages deploy dist --project-name=univerlab');
    expect(workflow.match(/wrangler-action/g)).toHaveLength(1);
    expect(workflow).not.toContain('workers/');
  });

  it('never deploys at the same time as a release, and re-checks after waiting', () => {
    expect(workflow).toContain('group: site-deploy');
    expect(workflow).toContain('cancel-in-progress: false');
    expect(production).toContain('group: site-deploy');
    expect(production).toContain('cancel-in-progress: false');
    expect(workflow).toContain('Re-check tool releases before deploying');
  });

  it('runs the same live checks as the site release, not a copy', () => {
    expect(verify).toContain('expect_content_type');
    expect(verify).toContain('wait_for_skill_url');
    expect(workflow).toContain('bash univerlab/scripts/verify-live.sh');
    expect(production).toContain('bash univerlab/scripts/verify-live.sh');
    expect(production).not.toContain('expect_content_type() {');
  });

  it('fails the run before the deploy when a tool release cannot be read', () => {
    // The check step has no `continue-on-error` and the CLI exits 1 on a
    // tool API error, so neither the refresh nor its re-check can deploy.
    expect(workflow).not.toContain('continue-on-error');
    const check = readFileSync(resolve(ROOT, 'scripts/check-tool-releases.mjs'), 'utf8');
    expect(check).toContain('process.exit(1)');
  });

  it('reads the live file from the Pages production address in the check and the re-check', () => {
    expect(workflow.match(/SITE_URL: https:\/\/univerlab\.pages\.dev/g)).toHaveLength(2);
    expect(workflow).not.toContain('SITE_URL: https://univerlab.org');
    const check = readFileSync(resolve(ROOT, 'scripts/check-tool-releases.mjs'), 'utf8');
    expect(check).toContain("'https://univerlab.pages.dev'");
    expect(check).not.toContain('https://univerlab.org');
  });

  it('builds the refresh with strict release reading, and only the refresh does', () => {
    expect(workflow.match(/release-reading: strict/g)).toHaveLength(1);
    expect(production).not.toContain('release-reading');
    expect(readFileSync(resolve(ROOT, '.github/workflows/deploy-preview.yml'), 'utf8')).not.toContain(
      'release-reading',
    );
    expect(build).toContain("default: 'lenient'");
    expect(build).toContain('RELEASE_READING: ${{ inputs.release-reading }}');
  });

  it('logs why a skipped deploy skipped, from the re-check reason', () => {
    expect(workflow).toContain("steps.recheck.outputs.reason");
    expect(workflow).toContain('Skipping the deploy:');
    expect(workflow).not.toContain('already matches the newest published releases');
  });

  it('skips quietly when the last release predates the refresh tracking', () => {
    // Between merging the refresh and the next site release, the last tag
    // has no compare script — and a refresh of that tag could not publish
    // tool-releases.json anyway. The check reports outdated=false instead
    // of failing every 30 minutes until the release ships the scripts.
    expect(workflow).toContain('if [ ! -f scripts/check-tool-releases.mjs ]');
    expect(workflow).toContain("echo 'outdated=false' >> \"$GITHUB_OUTPUT\"");
  });
});

// Keep this file a module: without it the top-level helpers would collide
// with other test files' same-named scripts, which `tsc` reports as
// duplicate block-scoped variables.
export {};
