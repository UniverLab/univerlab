/**
 * The control-room analytics endpoint and panel: owner-only aggregates over
 * `univerlab_funnel` and `univerlab_installs`, an explicit unconfigured
 * state instead of zeros, window allowlisting, edge caching, and a panel
 * that renders the notice — never zero-filled rows.
 */

import {
  buildCanopyReadsQuery,
  buildFunnelQuery,
  buildInstallsQuery,
  summarizeCanopyReads,
  coarseClientClass,
  handleAdminAnalytics,
  parseAnalyticsWindow,
  type AnalyticsDeps,
  type AnalyticsEnv,
} from '../lib/admin/analytics';
import {
  renderAnalytics,
  setInstallsFilter,
  statusFor,
  type AdminAnalyticsStrings,
} from '../lib/admin/panel-client';

const OWNER = 'owner@univerlab.org';

// The jsdom sandbox ships no Request or Response, and the analytics handler
// only needs headers, a JSON body and a status — the same stand-ins as the
// admin panel-actions suite, plus `url` and `clone` for the cache key.
class StubHeaders {
  private readonly map: Map<string, string>;
  constructor(init?: Record<string, string>) {
    this.map = new Map(Object.entries(init ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  }
  get(name: string): string | null {
    return this.map.get(name.toLowerCase()) ?? null;
  }
}

class StubRequest {
  readonly headers: StubHeaders;
  readonly url: string;
  private readonly bodyText: string;
  constructor(url: string, init?: { headers?: Record<string, string>; method?: string; body?: string }) {
    void init?.method;
    this.url = String(url);
    this.headers = new StubHeaders(init?.headers);
    this.bodyText = init?.body ?? '';
  }
  async json(): Promise<unknown> {
    return JSON.parse(this.bodyText) as unknown;
  }
  async text(): Promise<string> {
    return this.bodyText;
  }
}

class StubResponse {
  readonly status: number;
  readonly ok: boolean;
  private readonly payload: string;
  constructor(body: string | null, init?: { status?: number }) {
    this.payload = body ?? '';
    this.status = init?.status ?? 200;
    this.ok = this.status >= 200 && this.status < 300;
  }
  async json(): Promise<unknown> {
    return JSON.parse(this.payload) as unknown;
  }
  async text(): Promise<string> {
    return this.payload;
  }
  clone(): StubResponse {
    return new StubResponse(this.payload, { status: this.status });
  }
}

(globalThis as Record<string, unknown>)['Request'] = StubRequest;
(globalThis as Record<string, unknown>)['Response'] = StubResponse;

const verify = async (token: string): Promise<string | null> => {
  if (token === 'owner-jwt') return OWNER;
  if (token === 'stranger-jwt') return 'stranger@example.com';
  return null;
};

const deps: AnalyticsDeps = { verify };

function envOf(extra: Partial<AnalyticsEnv> = {}): AnalyticsEnv {
  return { SIGN_OWNER_EMAILS: OWNER, ...extra };
}

function get(url: string, token: string | null): Request {
  const headers: Record<string, string> = {};
  if (token) headers['Cf-Access-Jwt-Assertion'] = token;
  return new Request(`https://univerlab.org${url}`, { headers });
}

function creds(): Partial<AnalyticsEnv> {
  return { CF_ACCOUNT_ID: 'acct123', CF_ANALYTICS_TOKEN: 'tok123' };
}

function sqlFetch(dataByMarker: Record<string, unknown[]>, seen: string[]) {
  return (async (_input: unknown, init?: { body?: unknown }) => {
    const body = String(init?.body ?? '');
    seen.push(body);
    const marker = body.includes('univerlab_funnel') ? 'funnel' : 'installs';
    return new Response(JSON.stringify({ data: dataByMarker[marker] ?? [] }), { status: 200 });
  }) as unknown as typeof fetch;
}

function cacheStub() {
  const store = new Map<string, Response>();
  let puts = 0;
  return {
    puts: () => puts,
    cache: {
      async match(request: Request): Promise<Response | undefined> {
        return store.get(request.url);
      },
      async put(request: Request, response: Response): Promise<void> {
        puts += 1;
        store.set(request.url, response);
      },
    },
  };
}

describe('admin analytics auth', () => {
  it('answers 401 without a token and 403 to a non-owner', async () => {
    const noToken = await handleAdminAnalytics(get('/api/admin-analytics', null), envOf(creds()), deps);
    expect(noToken.status).toBe(401);
    const stranger = await handleAdminAnalytics(
      get('/api/admin-analytics', 'stranger-jwt'),
      envOf(creds()),
      deps,
    );
    expect(stranger.status).toBe(403);
  });
});

describe('admin analytics unconfigured', () => {
  it('answers an explicit unconfigured state without touching the SQL API', async () => {
    let called = 0;
    const counting = (async () => {
      called += 1;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const res = await handleAdminAnalytics(get('/api/admin-analytics', 'owner-jwt'), envOf(), {
      ...deps,
      fetchImpl: counting,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(false);
    expect(body['state']).toBe('unconfigured');
    expect(called).toBe(0);
  });
});

describe('admin analytics queries', () => {
  it('build read-only aggregates with SUM, INTERVAL and GROUP BY', () => {
    for (const days of [7, 30, 90] as const) {
      const funnel = buildFunnelQuery(days);
      expect(funnel).toContain('SUM(_sample_interval)');
      expect(funnel).toContain(`INTERVAL '${days}' DAY`);
      expect(funnel).toContain('GROUP BY');
      expect(funnel).toContain('univerlab_funnel');
      expect(funnel).not.toMatch(/INSERT|UPDATE|DELETE/i);
      const installs = buildInstallsQuery(days);
      expect(installs).toContain('SUM(_sample_interval)');
      expect(installs).toContain(`INTERVAL '${days}' DAY`);
      expect(installs).toContain('GROUP BY');
      expect(installs).toContain('univerlab_installs');
    }
  });

  it('falls back to the 30-day window for a bad window value', async () => {
    const seen: string[] = [];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=banana', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel: [], installs: [] }, seen),
    });
    expect(res.status).toBe(200);
    expect(parseAnalyticsWindow('banana')).toBe(30);
    expect(seen.length).toBe(4);
    for (const body of seen) expect(body).toContain("INTERVAL '30' DAY");
  });

  it('returns funnel and installs rows without zero-filling', async () => {
    const funnel = [{ event: 'landing', utm_source: 'gh', utm_medium: 'readme', utm_campaign: 'launch', count: 12 }];
    const installs = [
      { tool: 'canopy', client_class: 'curl', outcome: 'redirect', count: 5 },
      { tool: 'canopy', client_class: 'browser', outcome: 'redirect', count: 2 },
    ];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=7', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel, installs }, []),
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    expect(body['window']).toBe(7);
    expect(body['funnel']).toEqual([
      {
        event: 'landing',
        tool: '',
        path: '',
        utm_source: 'gh',
        utm_medium: 'readme',
        utm_campaign: 'launch',
        count: 12,
      },
    ]);
    expect(body['installs']).toEqual([
      { tool: 'canopy', clientClass: 'curl', outcome: 'redirect', count: 5 },
      { tool: 'canopy', clientClass: 'browser', outcome: 'redirect', count: 2 },
    ]);
  });

  it('carries both Novena rows, arrivals and openings, for the gift campaign', async () => {
    const funnel = [
      { event: 'landing', path: '/novena', utm_source: 'whatsapp', utm_medium: 'chat', utm_campaign: 'novena-guia', count: 12 },
      { event: 'guide_open', path: '/novena', utm_source: 'whatsapp', utm_medium: 'chat', utm_campaign: 'novena-guia', count: 7 },
    ];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel, installs: [] }, []),
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    const rows = body['funnel'] as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(2);
    // No query change for the campaign: the aggregate already groups by
    // event and UTM, so arrivals and openings render as their own rows.
    expect(rows.find((r) => r['event'] === 'landing')).toMatchObject({
      path: '/novena',
      utm_source: 'whatsapp',
      utm_campaign: 'novena-guia',
      count: 12,
    });
    expect(rows.find((r) => r['event'] === 'guide_open')).toMatchObject({
      path: '/novena',
      utm_source: 'whatsapp',
      utm_campaign: 'novena-guia',
      count: 7,
    });
  });

  it('serves a cache hit without calling the SQL API', async () => {
    const { cache, puts } = cacheStub();
    const cached = new Response(JSON.stringify({ ok: true, window: 30, funnel: [], installs: [] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
    await cache.put(new Request('https://admin-analytics.local/api/admin-analytics?window=30'), cached);
    const before = puts();
    let called = 0;
    const counting = (async () => {
      called += 1;
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: counting,
      cache,
    });
    expect(res.status).toBe(200);
    expect(called).toBe(0);
    expect(puts()).toBe(before);
  });

  it('caches a live answer for later refreshes', async () => {
    const { cache, puts } = cacheStub();
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=90', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel: [], installs: [] }, []),
      cache,
    });
    expect(res.status).toBe(200);
    expect(puts()).toBe(1);
  });

  it('answers 502 unavailable when the SQL API fails', async () => {
    const failing = (async () => new Response('boom', { status: 500 })) as unknown as typeof fetch;
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: failing,
    });
    expect(res.status).toBe(502);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(false);
    expect(body['error']).toBe('unavailable');
  });

  it('logs the SQL status without ever logging the token', async () => {
    for (const sqlStatus of [500, 401]) {
      const failing = (async () => new Response('boom', { status: sqlStatus })) as unknown as typeof fetch;
      const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
      let logged = '';
      try {
        const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
          ...deps,
          fetchImpl: failing,
        });
        expect(res.status).toBe(502);
        logged = spy.mock.calls.map((args) => String(args[0] ?? '')).join('\n');
      } finally {
        spy.mockRestore();
      }
      expect(logged).toContain(`(${sqlStatus})`);
      expect(logged).not.toContain('tok123');
    }
  });
});

describe('coarse client class', () => {
  it('groups installer CLIs apart from browsers', () => {
    expect(coarseClientClass('curl')).toBe('installer');
    expect(coarseClientClass('wget')).toBe('installer');
    expect(coarseClientClass('powershell')).toBe('installer');
    expect(coarseClientClass('browser')).toBe('browser');
    expect(coarseClientClass('other')).toBe('other');
    expect(coarseClientClass('')).toBe('other');
  });
});

function analyticsStrings(): AdminAnalyticsStrings & { loadError: string } {
  return {
    loadError: 'load error',
    analyticsUnconfigured: 'not configured',
    analyticsUnavailable: 'service silent',
    analyticsUnauthorized: 'not allowed',
    analyticsError: 'failed ({status})',
    analyticsEmpty: 'empty window',
    analyticsSummary: '{funnel} funnel · {installs} installs',
    analyticsFunnelTitle: 'Funnel',
    analyticsInstallsTitle: 'Installs',
    thEvent: 'Event',
    thSource: 'Source',
    thMedium: 'Medium',
    thCampaign: 'Campaign',
    thTool: 'Tool',
    thClient: 'Client',
    thCount: 'Count',
    thPage: 'Page',
    thStatus: 'Status',
    analyticsFilterReal: 'Real tools',
    analyticsFilterProbes: '404 / probes',
    analyticsFilterAll: 'All',
    analyticsClientInstaller: 'installer',
    analyticsClientBrowser: 'browser',
    analyticsClientOther: 'other',
  };
}

function mountAnalytics(): void {
  document.body.innerHTML =
    '<section id="admin-analytics">' +
    '<p id="admin-analytics-notice" hidden></p>' +
    '<table id="admin-analytics-funnel-table" hidden><tbody id="admin-analytics-funnel"></tbody></table>' +
    '<p><button type="button" data-installs-filter="real" aria-current="true">Real tools</button>' +
    '<button type="button" data-installs-filter="probes">404 / probes</button>' +
    '<button type="button" data-installs-filter="all">All</button></p>' +
    '<table id="admin-analytics-installs-table" hidden><tbody id="admin-analytics-installs"></tbody></table>' +
    '</section><p id="admin-analytics-counts"></p>';
}

describe('admin analytics panel', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('renders the unconfigured notice instead of zeros', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    global.fetch = (async () =>
      new Response(JSON.stringify({ ok: false, state: 'unconfigured', window: 30 }), { status: 200 })) as unknown as typeof fetch;
    await renderAnalytics(analyticsStrings(), 30);
    const notice = document.getElementById('admin-analytics-notice') as HTMLElement;
    expect(notice.textContent).toBe('not configured');
    expect(notice.hidden).toBe(false);
    expect(document.getElementById('admin-analytics-funnel')?.textContent).toBe('');
    expect(document.getElementById('admin-analytics-installs')?.textContent).toBe('');
    expect(document.getElementById('admin-analytics-counts')?.textContent ?? '').not.toContain('0');
  });

  it('groups installer CLIs under the installer label', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    global.fetch = (async () =>
      new Response(
        JSON.stringify({
          ok: true,
          window: 30,
          funnel: [{ event: 'landing', utm_source: 'gh', utm_medium: '', utm_campaign: '', count: 4 }],
          installs: [
            { tool: 'canopy', clientClass: 'curl', outcome: 'redirect', count: 5 },
            { tool: 'canopy', clientClass: 'powershell', outcome: 'redirect', count: 3 },
            { tool: 'canopy', clientClass: 'browser', outcome: 'redirect', count: 2 },
          ],
        }),
        { status: 200 },
      )) as unknown as typeof fetch;
    await renderAnalytics(analyticsStrings(), 30);
    const installs = document.getElementById('admin-analytics-installs')?.textContent ?? '';
    expect(installs).toContain('canopy');
    expect(installs).toContain('installer');
    expect(installs).toContain('8');
    expect(installs).toContain('browser');
    expect(document.getElementById('admin-analytics-counts')?.textContent).toBe('4 funnel · 10 installs');

    // Switching to an empty window clears the stale glance count.
    global.fetch = (async () =>
      new Response(JSON.stringify({ ok: true, window: 7, funnel: [], installs: [] }), { status: 200 })) as unknown as typeof fetch;
    await renderAnalytics(analyticsStrings(), 7);
    expect(document.getElementById('admin-analytics-counts')?.textContent).toBe('');
    expect((document.getElementById('admin-analytics-notice') as HTMLElement).textContent).toBe('empty window');
  });
});

describe('admin analytics failure messages', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function mockAnswer(status: number, body: string): void {
    global.fetch = (async () => new Response(body, { status })) as unknown as typeof fetch;
  }

  function noticeOf(): HTMLElement {
    return document.getElementById('admin-analytics-notice') as HTMLElement;
  }

  function tablesHiddenAndEmpty(): void {
    expect(document.getElementById('admin-analytics-funnel')?.textContent).toBe('');
    expect(document.getElementById('admin-analytics-installs')?.textContent).toBe('');
    expect(document.getElementById('admin-analytics-counts')?.textContent ?? '').not.toContain('0');
  }

  it('keeps the unconfigured message only for the unconfigured state', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    mockAnswer(200, JSON.stringify({ ok: false, state: 'unconfigured', window: 30 }));
    await renderAnalytics(analyticsStrings(), 30);
    expect(noticeOf().textContent).toBe('not configured');
    expect(noticeOf().hidden).toBe(false);
    tablesHiddenAndEmpty();
  });

  it('says the service is silent on an unavailable error', async () => {
    for (const status of [502, 200]) {
      setInstallsFilter('real');
      mountAnalytics();
      mockAnswer(status, JSON.stringify({ ok: false, error: 'unavailable', window: 30 }));
      await renderAnalytics(analyticsStrings(), 30);
      expect(noticeOf().textContent).toBe('service silent');
      expect(noticeOf().hidden).toBe(false);
      tablesHiddenAndEmpty();
    }
  });

  it('says the session is not allowed on 401 or 403, JSON or not', async () => {
    for (const status of [401, 403]) {
      for (const body of [JSON.stringify({ ok: false, error: 'unauthorized' }), 'denied']) {
        setInstallsFilter('real');
        mountAnalytics();
        mockAnswer(status, body);
        await renderAnalytics(analyticsStrings(), 30);
        expect(noticeOf().textContent).toBe('not allowed');
        expect(noticeOf().hidden).toBe(false);
        tablesHiddenAndEmpty();
      }
    }
  });

  it('names the HTTP status on any other failure', async () => {
    const cases: Array<[number, string]> = [
      [500, JSON.stringify({ ok: false, error: 'boom' })],
      [200, JSON.stringify({ ok: false })],
      [200, 'not json{{'],
      [200, JSON.stringify([])],
      [200, JSON.stringify('oops')],
    ];
    for (const [status, body] of cases) {
      setInstallsFilter('real');
      mountAnalytics();
      mockAnswer(status, body);
      await renderAnalytics(analyticsStrings(), 30);
      expect(noticeOf().textContent).toBe(`failed (${status})`);
      expect(noticeOf().hidden).toBe(false);
      tablesHiddenAndEmpty();
    }
  });

  it('falls back to the English default when a dataset string is empty', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    mockAnswer(502, JSON.stringify({ ok: false, error: 'unavailable', window: 30 }));
    await renderAnalytics({ ...analyticsStrings(), analyticsUnavailable: '' }, 30);
    expect(noticeOf().textContent).toBe('The analytics service did not answer. The numbers will return on the next load.');
    expect(noticeOf().hidden).toBe(false);
    tablesHiddenAndEmpty();
  });
});

describe('admin analytics copy parity', () => {
  it('carries the new analytics texts in both languages with {status}', async () => {
    const { admin: enAdmin } = await import('../i18n/en-admin');
    const { admin: esAdmin } = await import('../i18n/es-admin');
    for (const key of ['analyticsUnavailable', 'analyticsUnauthorized', 'analyticsError'] as const) {
      expect(typeof enAdmin[key]).toBe('string');
      expect(typeof esAdmin[key]).toBe('string');
      expect((enAdmin[key] as string).length).toBeGreaterThan(0);
      expect((esAdmin[key] as string).length).toBeGreaterThan(0);
    }
    expect(enAdmin['analyticsError'] as string).toContain('{status}');
    expect(esAdmin['analyticsError'] as string).toContain('{status}');
  });
});

describe('admin analytics outcome filtering', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  function mixedPayload() {
    return {
      ok: true,
      window: 30,
      funnel: [
        { event: 'landing', tool: 'canopy', path: '/es/canopy', utm_source: 'gh', utm_medium: '', utm_campaign: '', count: 4 },
        { event: 'view', utm_source: '', utm_medium: '', utm_campaign: '', count: 1 },
      ],
      installs: [
        { tool: 'canopy', clientClass: 'curl', outcome: 'redirect', count: 5 },
        { tool: '', clientClass: '', outcome: 'unknown-tool', count: 7 },
        { tool: '', clientClass: '', outcome: 'no-windows', count: 2 },
        { tool: '(root)', clientClass: 'browser', outcome: 'root', count: 3 },
        { tool: 'weird', clientClass: 'curl', outcome: 'teapot', count: 1 },
      ],
    };
  }

  function mockPayload(payload: unknown): void {
    global.fetch = (async () =>
      new Response(JSON.stringify(payload), { status: 200 })) as unknown as typeof fetch;
  }

  it('selects tool, path and outcome blobs in the read-only aggregates', () => {
    for (const days of [7, 30, 90] as const) {
      const funnel = buildFunnelQuery(days);
      expect(funnel).toContain('blob2 AS tool');
      expect(funnel).toContain('blob3 AS path');
      expect(funnel).toContain('univerlab_funnel');
      const installs = buildInstallsQuery(days);
      expect(installs).toContain('blob6 AS outcome');
      expect(installs).toContain('univerlab_installs');
    }
  });

  it('maps recorded outcomes to HTTP status labels', () => {
    expect(statusFor('redirect')).toBe('302');
    expect(statusFor('root')).toBe('302');
    expect(statusFor('unknown-tool')).toBe('404');
    expect(statusFor('no-windows')).toBe('404');
    expect(statusFor('teapot')).toBe('teapot');
  });

  it('renders the Page column and defaults to real tool redirects', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    mockPayload(mixedPayload());
    await renderAnalytics(analyticsStrings(), 30);
    const funnelText = document.getElementById('admin-analytics-funnel')?.textContent ?? '';
    expect(funnelText).toContain('/es/canopy (canopy)');
    const installsText = document.getElementById('admin-analytics-installs')?.textContent ?? '';
    expect(installsText).toContain('canopy');
    expect(installsText).toContain('302 · redirect');
    expect(installsText).not.toContain('unknown-tool');
    expect(installsText).not.toContain('no-windows');
    expect(installsText).not.toContain('(root)');
    expect(installsText).not.toContain('teapot');
    expect(document.getElementById('admin-analytics-counts')?.textContent).toBe('5 funnel · 5 installs');
  });

  it('switches between real, 404/probe and all filters', async () => {
    setInstallsFilter('real');
    mountAnalytics();
    mockPayload(mixedPayload());
    await renderAnalytics(analyticsStrings(), 30);
    const realBtn = document.querySelector('[data-installs-filter="real"]') as HTMLButtonElement;
    const probesBtn = document.querySelector('[data-installs-filter="probes"]') as HTMLButtonElement;
    const allBtn = document.querySelector('[data-installs-filter="all"]') as HTMLButtonElement;
    expect(realBtn.getAttribute('aria-current')).toBe('true');

    probesBtn.click();
    let text = document.getElementById('admin-analytics-installs')?.textContent ?? '';
    expect(text).toContain('404 · unknown-tool');
    expect(text).toContain('404 · no-windows');
    expect(text).not.toContain('302 · redirect');
    expect(text).not.toContain('302 · root');
    expect(probesBtn.getAttribute('aria-current')).toBe('true');
    expect(realBtn.getAttribute('aria-current')).toBeNull();

    allBtn.click();
    text = document.getElementById('admin-analytics-installs')?.textContent ?? '';
    expect(text).toContain('302 · redirect');
    expect(text).toContain('404 · unknown-tool');
    expect(text).toContain('404 · no-windows');
    expect(text).toContain('302 · root');
    expect(text).toContain('teapot');
    expect(allBtn.getAttribute('aria-current')).toBe('true');

    // The glance keeps counting real redirects only, whatever the filter.
    expect(document.getElementById('admin-analytics-counts')?.textContent).toBe('5 funnel · 5 installs');
  });

  it('labels every analytics cell for the mobile stacked cards', async () => {
    setInstallsFilter('all');
    mountAnalytics();
    mockPayload(mixedPayload());
    await renderAnalytics(analyticsStrings(), 30);
    const cells = document.querySelectorAll('#admin-analytics-funnel td, #admin-analytics-installs td');
    expect(cells.length).toBeGreaterThan(0);
    const labels = new Set<string>();
    cells.forEach((td) => {
      const label = (td as HTMLElement).dataset['label'] ?? (td as HTMLElement).getAttribute('data-label');
      expect(label).toBeTruthy();
      if (label) labels.add(label);
    });
    for (const expected of ['Event', 'Page', 'Source', 'Medium', 'Campaign', 'Count', 'Tool', 'Client', 'Status']) {
      expect(labels.has(expected)).toBe(true);
    }
  });
});

describe('canopy reads of the feed (univerlab_canopy_reads)', () => {
  const NOW = Date.UTC(2026, 11, 24, 12, 0, 0);
  const H = (hoursAgo: number) => NOW - hoursAgo * 3_600_000;

  it('builds an hourly, per-version query over the window', () => {
    const q = buildCanopyReadsQuery(7);
    expect(q).toContain('univerlab_canopy_reads');
    expect(q).toContain("INTERVAL '7' DAY");
    expect(q).toContain("toStartOfInterval(timestamp, INTERVAL '1' HOUR)");
    expect(q).toContain('GROUP BY hour, version');
  });

  it('answers the busiest hour, the average per hour and the last-24-hour shares', () => {
    const rows = [
      { hour: H(30), version: '0.9.0', count: 10 },
      { hour: H(2), version: '1.2.0', count: 30 },
      { hour: H(1), version: '1.1.0', count: 20 },
      { hour: H(1), version: '1.2.0', count: 5 },
    ];
    expect(summarizeCanopyReads(rows, NOW)).toEqual({
      ok: true,
      busiestHour: 30,
      // 65 reads over the 30 hours from the first read until now.
      averagePerHour: 2.2,
      // The 0.9.0 reads are older than 24 hours: the share base is 55.
      versions: [
        { version: '1.2.0', share: 63.6 },
        { version: '1.1.0', share: 36.4 },
      ],
    });
  });

  it('answers zeros and no versions without reads', () => {
    expect(summarizeCanopyReads([], NOW)).toEqual({ ok: true, busiestHour: 0, averagePerHour: 0, versions: [] });
  });

  it('divides by at least one hour', () => {
    expect(summarizeCanopyReads([{ hour: H(0), version: '1.0.0', count: 7 }], NOW)).toMatchObject({
      busiestHour: 7,
      averagePerHour: 7,
    });
  });

  const hourText = (ms: number) => new Date(ms).toISOString().slice(0, 13).replace('T', ' ') + ':00:00';
  const lastHour = Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3_600_000;

  function canopySql(canopy: 'fail' | Record<string, unknown>[], seen: string[]) {
    return (async (_input: unknown, init?: { body?: unknown }) => {
      const body = String(init?.body ?? '');
      seen.push(body);
      if (body.includes('univerlab_canopy_reads')) {
        if (canopy === 'fail') return new Response('boom', { status: 500 });
        return new Response(JSON.stringify({ data: canopy }), { status: 200 });
      }
      const marker = body.includes("LIKE 'wa_%'") ? 'wa' : body.includes('univerlab_funnel') ? 'funnel' : 'installs';
      const data = marker === 'funnel' ? [{ event: 'page_view', tool: '', path: '/', utm_source: '', utm_medium: '', utm_campaign: '', count: 4 }] : [];
      return new Response(JSON.stringify({ data }), { status: 200 });
    }) as unknown as typeof fetch;
  }

  it('adds canopyReads to the answer and caches it when every part succeeded', async () => {
    const { cache, puts } = cacheStub();
    const seen: string[] = [];
    const rows = [
      { hour: hourText(lastHour), version: '1.2.0', count: 12 },
      { hour: hourText(lastHour - 3_600_000), version: '1.1.0', count: 4 },
    ];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=7', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: canopySql(rows, seen),
      cache,
    });
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['canopyReads']).toMatchObject({
      ok: true,
      busiestHour: 12,
      versions: [
        { version: '1.2.0', share: 75 },
        { version: '1.1.0', share: 25 },
      ],
    });
    expect(puts()).toBe(1);
  });

  it('fails only the canopy query: the rest is delivered and the answer is not cached', async () => {
    const { cache, puts } = cacheStub();
    const seen: string[] = [];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: canopySql('fail', seen),
      cache,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    expect(body['canopyReads']).toEqual({ ok: false });
    expect(body['funnel']).toHaveLength(1);
    expect(puts()).toBe(0);
  });
});
