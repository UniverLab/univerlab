/**
 * Tests for status-live.ts: the status rows take the version and date of the
 * newest published GitHub release. No test touches the network: global.fetch
 * is a mock that answers per repository, and RELEASE_READING picks the mode.
 *
 * The letria row (UniverLab/letria) is the case under test; its status.json
 * row is 1.0.1 deployed 2026-12-10.
 */
const mockFetch = jest.fn();
global.fetch = mockFetch;

const originalEnv = process.env;
let warnSpy: jest.SpyInstance;

const LETRIA_LIST = 'https://api.github.com/repos/UniverLab/letria/releases?per_page=100';
const QUORUM_LIST = 'https://api.github.com/repos/UniverLab/quorum/releases?per_page=100';

beforeEach(() => {
  jest.resetModules();
  jest.unmock('../lib/experiments');
  mockFetch.mockReset();
  process.env = { ...originalEnv };
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  delete process.env.RELEASE_READING;
  warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warnSpy.mockRestore();
});

afterAll(() => {
  process.env = originalEnv;
});

const item = (
  tag: string,
  opts: { draft?: boolean; prerelease?: boolean; publishedAt?: string } = {},
) => ({
  tag_name: tag,
  draft: opts.draft ?? false,
  prerelease: opts.prerelease ?? false,
  published_at: opts.publishedAt ?? '2026-12-20T10:00:00Z',
  created_at: opts.publishedAt ?? '2026-12-20T10:00:00Z',
  html_url: `https://github.com/UniverLab/letria/releases/tag/${tag}`,
});

/** Answer each `/releases` request from `lists`, keyed by the list URL.
 *  A URL missing from `lists` answers an empty list (no published release).
 *  An Error value is thrown as a network failure. */
function answer(lists: Record<string, unknown>) {
  mockFetch.mockImplementation(async (url: string) => {
    const v = lists[url] ?? [];
    if (v instanceof Error) throw v;
    return { ok: true, status: 200, json: async () => v };
  });
}

async function live(mode?: 'strict' | 'lenient') {
  if (mode) process.env.RELEASE_READING = mode;
  const { loadLiveStatus } = await import('../lib/status-live');
  return loadLiveStatus();
}

const row = (rows: Array<{ id: string; version: string; deployedAt: string }>, id: string) =>
  rows.find((r) => r.id === id);

describe('loadLiveStatus', () => {
  it('a newer release replaces the status.json version and date', async () => {
    answer({
      [LETRIA_LIST]: [item('v1.1.0', { publishedAt: '2026-12-26T10:00:00Z' }), item('v1.0.1', { publishedAt: '2026-12-10T00:00:00Z' })],
    });
    const rows = await live();
    expect(row(rows, 'letria')).toEqual({
      id: 'letria',
      site: '/letria/',
      version: '1.1.0',
      deployedAt: '2026-12-26',
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('a prerelease newer than the stable release wins', async () => {
    answer({
      [LETRIA_LIST]: [
        item('v1.0.1', { publishedAt: '2026-12-10T00:00:00Z' }),
        item('v1.1.0-rc.1', { prerelease: true, publishedAt: '2026-12-24T08:30:00Z' }),
      ],
    });
    const rows = await live();
    expect(row(rows, 'letria')).toMatchObject({ version: '1.1.0-rc.1', deployedAt: '2026-12-24' });
  });

  it('a draft is ignored, even when it is newer', async () => {
    answer({
      [LETRIA_LIST]: [
        item('v9.0.0', { draft: true, publishedAt: '2026-12-28T00:00:00Z' }),
        item('v1.0.1', { publishedAt: '2026-12-10T00:00:00Z' }),
      ],
    });
    const rows = await live();
    expect(row(rows, 'letria')).toMatchObject({ version: '1.0.1', deployedAt: '2026-12-10' });
  });

  it('a tool with no published release keeps its row, silently', async () => {
    answer({ [LETRIA_LIST]: [item('v9.0.0', { draft: true })] });
    const rows = await live();
    expect(row(rows, 'letria')).toEqual({
      id: 'letria',
      site: '/letria/',
      version: '1.0.1',
      deployedAt: '2026-12-10',
    });
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('lenient: a tool GitHub does not answer for keeps its row and warns once, naming the tool', async () => {
    answer({ [LETRIA_LIST]: new Error('socket hang up') });
    const rows = await live('lenient');
    expect(row(rows, 'letria')).toMatchObject({ version: '1.0.1', deployedAt: '2026-12-10' });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('UniverLab/letria');
  });

  it('lenient: an HTTP error from GitHub is also a warning, not a failure', async () => {
    mockFetch.mockImplementation(async (url: string) =>
      url === LETRIA_LIST
        ? { ok: false, status: 500, json: async () => ({}) }
        : { ok: true, status: 200, json: async () => [] },
    );
    const rows = await live('lenient');
    expect(row(rows, 'letria')).toMatchObject({ version: '1.0.1' });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(String(warnSpy.mock.calls[0][0])).toContain('UniverLab/letria');
  });

  it('strict: a tool GitHub does not answer for fails the build, naming the tool', async () => {
    answer({ [LETRIA_LIST]: new Error('socket hang up') });
    await expect(live('strict')).rejects.toThrow('UniverLab/letria');
  });

  it('an invalid tag fails the build naming the tool and the tag, in lenient mode', async () => {
    answer({ [LETRIA_LIST]: [item('release-1')] });
    await expect(live('lenient')).rejects.toThrow(/letria.*"release-1"/);
  });

  it('an invalid tag fails the build naming the tool and the tag, in strict mode', async () => {
    answer({ [LETRIA_LIST]: [item('release-1')] });
    await expect(live('strict')).rejects.toThrow(/letria.*"release-1"/);
  });

  it('requests each tool at most once per build, across two calls', async () => {
    answer({
      [LETRIA_LIST]: [item('v1.1.0')],
      [QUORUM_LIST]: [item('v1.0.2')],
    });
    const { loadLiveStatus } = await import('../lib/status-live');
    await loadLiveStatus();
    await loadLiveStatus();
    const calls = mockFetch.mock.calls.map((c) => c[0] as string);
    expect(calls.filter((u) => u === LETRIA_LIST)).toHaveLength(1);
    expect(calls.filter((u) => u === QUORUM_LIST)).toHaveLength(1);
  });

  it('a row whose experiment has no GitHub repository keeps its row with no request', async () => {
    jest.doMock('../lib/experiments', () => {
      const real = jest.requireActual('../lib/experiments');
      return {
        ...real,
        experiments: real.experiments.map((e: { id: string; github: string }) =>
          e.id === 'letria' ? { ...e, github: '' } : e,
        ),
      };
    });
    answer({});
    const rows = await live('strict');
    expect(row(rows, 'letria')).toMatchObject({ version: '1.0.1', deployedAt: '2026-12-10' });
    expect(mockFetch.mock.calls.map((c) => c[0] as string)).not.toContain(LETRIA_LIST);
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it('sends the build token, as releases.ts does, when one is set', async () => {
    process.env.GITHUB_TOKEN = 'test-token';
    answer({ [LETRIA_LIST]: [item('v1.1.0')] });
    await live('strict');
    const init = mockFetch.mock.calls.find((c) => c[0] === LETRIA_LIST)?.[1] as {
      headers: Record<string, string>;
    };
    expect(init.headers.Authorization).toBe('Bearer test-token');
  });
});

export {};
