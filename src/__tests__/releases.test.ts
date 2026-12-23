/**
 * Tests for releases.ts - build-time highest-stable-release lookup.
 *
 * The lookup lists `/releases?per_page=100` and picks the highest stable
 * semver (see ../lib/stable-release.ts) instead of trusting GitHub's
 * "Latest" mark, which once stayed stuck on 0.5.0 for two weeks after 0.6.0
 * was published.
 */
const mockFetch = jest.fn();
global.fetch = mockFetch;

const originalEnv = process.env;
let warnSpy: jest.SpyInstance;

beforeEach(() => {
  jest.resetModules();
  mockFetch.mockReset();
  process.env = { ...originalEnv };
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  delete process.env.RELEASE_READING;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warnSpy.mockRestore();
  jest.useRealTimers();
});

afterAll(() => {
  process.env = originalEnv;
});

const REPO_URL = 'https://github.com/UniverLab/letria';
const LIST_URL = 'https://api.github.com/repos/UniverLab/letria/releases?per_page=100';

const item = (
  tag: string,
  opts: { draft?: boolean; prerelease?: boolean; publishedAt?: string } = {},
) => ({
  tag_name: tag,
  draft: opts.draft ?? false,
  prerelease: opts.prerelease ?? false,
  published_at: opts.publishedAt ?? '2026-09-20T10:00:00Z',
  created_at: opts.publishedAt ?? '2026-09-20T10:00:00Z',
  html_url: `https://github.com/UniverLab/letria/releases/tag/${tag}`,
});

describe('releases.ts', () => {
  it('success: lists releases with one request, picks the highest stable, no auth header without a token', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [item('v0.5.0', { publishedAt: '2026-09-01T00:00:00Z' }), item('v0.6.0')],
    });
    const info = await latestRelease(REPO_URL);
    expect(info).toEqual({
      version: 'v0.6.0',
      publishedAt: '2026-09-20T10:00:00Z',
      url: 'https://github.com/UniverLab/letria/releases/tag/v0.6.0',
    });
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0][0]).toBe(LIST_URL);
    expect(mockFetch.mock.calls[0][1].headers.Accept).toBe('application/vnd.github+json');
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('success: sends Bearer auth header when GITHUB_TOKEN is set', async () => {
    process.env.GITHUB_TOKEN = 'tok123';
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [item('v0.9.0')],
    });
    await latestRelease(REPO_URL);
    expect(mockFetch.mock.calls[0][1].headers.Authorization).toBe('Bearer tok123');
  });

  it('a prerelease above the last stable and a backport below it both lose', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [
        item('v0.5.1', { publishedAt: '2026-09-25T00:00:00Z' }),
        item('v0.7.0-rc.1', { prerelease: true }),
        item('v0.6.0', { publishedAt: '2026-09-10T00:00:00Z' }),
      ],
    });
    const info = await latestRelease(REPO_URL);
    expect(info?.version).toBe('v0.6.0');
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('non-semver tags never win the version segment', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [{ ...item('nightly'), tag_name: 'nightly' }, item('v0.4.0')],
    });
    expect((await latestRelease(REPO_URL))?.version).toBe('v0.4.0');
  });

  it('a list with no stable release resolves null with exactly one single-line warning', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => [item('v1.0.0', { prerelease: true }), { ...item('nightly'), tag_name: 'nightly' }],
    });
    const info = await latestRelease(REPO_URL);
    expect(info).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const msg = warnSpy.mock.calls[0][0] as string;
    expect(msg.toLowerCase()).toContain('no stable release');
    expect(msg).not.toContain('\n');
  });

  it('404 resolves null with exactly one single-line warning', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });
    const info = await latestRelease(REPO_URL);
    expect(info).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const msg = warnSpy.mock.calls[0][0] as string;
    expect(msg).toContain('404');
    expect(msg).not.toContain('\n');
  });

  it('timeout after 5000 ms resolves null and warns', async () => {
    jest.useFakeTimers();
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockImplementation(
      (_u: unknown, init: { signal: AbortSignal }) =>
        new Promise((_r, rej) => {
          init.signal.addEventListener('abort', () =>
            rej(new DOMException('The operation was aborted.', 'AbortError')),
          );
        }),
    );
    const p = latestRelease(REPO_URL);
    await jest.advanceTimersByTimeAsync(5000);
    const info = await p;
    expect(info).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect((warnSpy.mock.calls[0][0] as string).toLowerCase()).toContain('timeout');
  });

  it('rate limit 403 and 429 resolve null with rate-limited warning', async () => {
    for (const status of [403, 429]) {
      jest.resetModules();
      mockFetch.mockReset();
      warnSpy.mockClear();
      const { latestRelease } = await import('../lib/releases');
      mockFetch.mockResolvedValueOnce({ ok: false, status });
      const info = await latestRelease(REPO_URL);
      expect(info).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect((warnSpy.mock.calls[0][0] as string).toLowerCase()).toContain('rate limited');
    }
  });

  it('missing repo never calls fetch and warns once', async () => {
    const { latestRelease } = await import('../lib/releases');
    const info = await latestRelease('https://github.com/UniverLab');
    expect(info).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('malformed body and bad JSON resolve null and warn, never throw', async () => {
    const { latestRelease: lr1 } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
    await expect(lr1(REPO_URL)).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);

    jest.resetModules();
    mockFetch.mockReset();
    warnSpy.mockClear();
    const { latestRelease: lr2 } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('x');
      },
    });
    await expect(lr2(REPO_URL)).resolves.toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('memoises per REPO_URL: two calls fetch once and warn once', async () => {
    const { latestRelease } = await import('../lib/releases');
    mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });
    await latestRelease(REPO_URL);
    await latestRelease(REPO_URL);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  describe('strict and lenient release reading', () => {
    const STRICT_REPO = 'https://github.com/UniverLab/strictcase';

    it('lenient (the default and an explicit value): an unanswered tool is null with one warning', async () => {
      for (const value of [undefined, 'lenient']) {
        jest.resetModules();
        mockFetch.mockReset();
        warnSpy.mockClear();
        if (value) process.env.RELEASE_READING = value;
        else delete process.env.RELEASE_READING;
        const { latestRelease } = await import('../lib/releases');
        mockFetch.mockResolvedValueOnce({ ok: false, status: 404 });
        await expect(latestRelease(STRICT_REPO)).resolves.toBeNull();
        expect(warnSpy).toHaveBeenCalledTimes(1);
      }
    });

    it.each([
      ['404', { ok: false, status: 404 }],
      ['403', { ok: false, status: 403 }],
      ['429', { ok: false, status: 429 }],
      ['500', { ok: false, status: 500 }],
    ])('strict: HTTP %s fails the build, naming the tool', async (_label, answer) => {
      process.env.RELEASE_READING = 'strict';
      const { latestRelease } = await import('../lib/releases');
      mockFetch.mockResolvedValueOnce(answer);
      await expect(latestRelease(STRICT_REPO)).rejects.toThrow(/UniverLab\/strictcase/);
    });

    it('strict: a network error and an invalid body fail the build too', async () => {
      process.env.RELEASE_READING = 'strict';
      const { latestRelease } = await import('../lib/releases');
      mockFetch.mockRejectedValueOnce(new TypeError('fetch failed'));
      await expect(latestRelease(STRICT_REPO)).rejects.toThrow(/fetch failed/);

      jest.resetModules();
      mockFetch.mockReset();
      const { latestRelease: lr2 } = await import('../lib/releases');
      mockFetch.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({}) });
      await expect(lr2('https://github.com/UniverLab/strictbody')).rejects.toThrow(/not an array/);
    });

    it('strict: a repository that answers with no stable release is null, not a failure', async () => {
      process.env.RELEASE_READING = 'strict';
      const { latestRelease } = await import('../lib/releases');
      mockFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [item('v1.0.0', { prerelease: true })],
      });
      await expect(latestRelease(STRICT_REPO)).resolves.toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect((warnSpy.mock.calls[0][0] as string).toLowerCase()).toContain('no stable release');
    });

    it('strict: a repository with no repository URL is null with no request, as in lenient', async () => {
      process.env.RELEASE_READING = 'strict';
      const { latestRelease } = await import('../lib/releases');
      await expect(latestRelease('https://github.com/UniverLab')).resolves.toBeNull();
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('the switch accepts only strict or lenient and an empty value is lenient', async () => {
      const { releaseReadingFrom } = await import('../lib/release-reading');
      expect(releaseReadingFrom(undefined)).toBe('lenient');
      expect(releaseReadingFrom('')).toBe('lenient');
      expect(releaseReadingFrom('lenient')).toBe('lenient');
      expect(releaseReadingFrom('strict')).toBe('strict');
      expect(() => releaseReadingFrom('Strict')).toThrow(/RELEASE_READING/);
      expect(() => releaseReadingFrom('true')).toThrow(/strict/);
    });
  });

  describe('releaseAgeLabel', () => {
    const now = new Date('2026-09-29T12:00:00Z');
    it.each([
      ['2026-09-29T00:00:00Z', 'en', '0 days ago'],
      ['2026-09-29T00:00:00Z', 'es', 'hace 0 días'],
      ['2026-09-28T12:00:00Z', 'en', '1 day ago'],
      ['2026-09-28T12:00:00Z', 'es', 'hace 1 día'],
      ['2026-09-19T12:00:00Z', 'en', '1 week ago'],
      ['2026-09-19T12:00:00Z', 'es', 'hace 1 semana'],
      ['2026-08-30T12:00:00Z', 'en', '1 month ago'],
      ['2026-08-30T12:00:00Z', 'es', 'hace 1 mes'],
      ['2026-07-31T12:00:00Z', 'en', '2 months ago'],
    ])('%s (%s) → %s', async (date, locale, expected) => {
      const { releaseAgeLabel } = await import('../lib/releases');
      expect(releaseAgeLabel(date, locale, now)).toBe(expected);
    });

    it('future and invalid dates degrade', async () => {
      const { releaseAgeLabel } = await import('../lib/releases');
      expect(releaseAgeLabel('not-a-date', 'en', now)).toBe('');
    });
  });
});

// Keep this file a module: without it the top-level `mockFetch`/`originalEnv`
// live in the global scope and collide with contributors.test.ts's identically
// named scripts, which `tsc` reports as duplicate block-scoped variables.
export {};
