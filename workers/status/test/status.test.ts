/**
 * @jest-environment node
 */
import worker from '../src/index';
import type { Env } from '../src/index';
import { HISTORY_LIMIT, computeOverall, pushHistory } from '../src/probes';
import type { HistoryEntry } from '../src/probes';

const NOW = '2026-06-01T12:00:00.000Z';

function kvStore(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    ns: {
      get: jest.fn(async (key: string) => map.get(key) ?? null),
      put: jest.fn(async (key: string, value: string) => {
        map.set(key, value);
      }),
    } as unknown as KVNamespace,
  };
}

function bindingOk(): Fetcher {
  return {
    fetch: jest.fn(async () => new Response('ok', { status: 200 })),
  } as unknown as Fetcher;
}

function bindingDown(): Fetcher {
  return {
    fetch: jest.fn(async () => new Response('boom', { status: 500 })),
  } as unknown as Fetcher;
}

const publicOk = jest.fn(async () => new Response('<html></html>', { status: 200 }));

function fullEnv(publicFetch: typeof fetch = publicOk as unknown as typeof fetch): Env {
  return {
    STATUS_KV: kvStore().ns,
    WHATSAPP: bindingOk(),
    BOOKING: bindingOk(),
    ANNOUNCEMENTS: bindingOk(),
    GET_WORKER: bindingOk(),
  } as unknown as Env;
}

function healthyHistory(n = HISTORY_LIMIT): HistoryEntry[] {
  return Array.from({ length: n }, (_, i) => ({
    checked_at: `2026-05-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
    overall: 'operational' as const,
    services: [
      'site',
      'remote',
      'graphs',
      'quorum',
      'whatsapp-agent',
      'announcements',
      'booking',
      'installer',
    ].map((id) => ({
      id,
      group: (['site', 'remote', 'graphs', 'quorum'].includes(id) ? 'public' : 'workers') as 'public' | 'workers',
      ok: true,
      status_code: 200,
      latency_ms: 42,
      checked_at: NOW,
    })),
  }));
}

function runScheduled(env: Env, fetchImpl: typeof fetch): Promise<void> {
  // The Cron handler reads the global fetch; swap it for the duration.
  const realFetch = globalThis.fetch;
  (globalThis as { fetch: typeof fetch }).fetch = fetchImpl;
  try {
    return (worker.scheduled as (e: { scheduledTime: number }, env: Env) => Promise<void>)(
      { scheduledTime: Date.parse(NOW) },
      env
    );
  } finally {
    globalThis.fetch = realFetch;
  }
}

describe('status worker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('GET /health answers 200 ok', async () => {
    const env = fullEnv();
    const res = await worker.fetch(new Request('https://status.univerlab.org/health'), env);
    expect(res.status).toBe(200);
    await expect(res.text()).resolves.toBe('ok');
  });

  it('all healthy -> operational, 200s, both groups and 288 ticks per service', async () => {
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    const api = await worker.fetch(new Request('https://status.univerlab.org/api/status'), env);
    expect(api.status).toBe(200);
    expect(api.headers.get('Cache-Control')).toBe('public, max-age=60');
    expect(api.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = (await api.json()) as {
      overall: string;
      services: Array<{ id: string }>;
      history_24h: { uptime_pct: number; samples: number };
    };
    expect(body.overall).toBe('operational');
    expect(body.services).toHaveLength(8);

    // Seed a full 24h window so the page has 288 ticks per service.
    store.map.set(
      'history',
      JSON.stringify(
        healthyHistory().map((entry) => ({
          ...entry,
          services: body.services.map((s) => ({
            id: s.id,
            group: ['site', 'remote', 'graphs', 'quorum'].includes(s.id) ? 'public' : 'workers',
            ok: true,
            status_code: 200,
            latency_ms: 42,
            checked_at: NOW,
          })),
        }))
      )
    );
    store.map.set(
      'latest',
      JSON.stringify({ overall: 'operational', updated_at: NOW, services: body.services })
    );

    for (const path of ['/', '/en']) {
      const page = await worker.fetch(new Request(`https://status.univerlab.org${path}`), env);
      expect(page.status).toBe(200);
      expect(page.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
      expect(page.headers.get('Content-Security-Policy')).toContain('fonts.googleapis.com');
      expect(page.headers.get('Content-Security-Policy')).toContain('fonts.gstatic.com');
      expect(page.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(page.headers.get('Referrer-Policy')).toBe('no-referrer');
      const html = await page.text();
      if (path === '/') {
        expect(html).toContain('Superficies públicas');
        expect(html).toContain('Workers y agentes');
      } else {
        expect(html).toContain('Public surfaces');
        expect(html).toContain('Workers &amp; agents');
      }
      const tickCount = (html.match(/class="t-/g) ?? []).length;
      expect(tickCount).toBe(8 * 288);
    }
    const en = await (await worker.fetch(new Request('https://status.univerlab.org/en'), env)).text();
    expect(en).toContain('Public surfaces');
  });

  it('page wears the Canopy look: tokens, fonts, cards, hero and responsive strip', async () => {
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);
    const latest = JSON.parse(store.map.get('latest')!) as {
      overall: string;
      services: Array<{ id: string; group: string }>;
    };
    store.map.set(
      'history',
      JSON.stringify(
        healthyHistory().map((entry) => ({
          ...entry,
          services: latest.services.map((s) => ({
            id: s.id,
            group: s.group,
            ok: true,
            status_code: 200,
            latency_ms: 42,
            checked_at: NOW,
          })),
        }))
      )
    );

    const html = await (
      await worker.fetch(new Request('https://status.univerlab.org/'), env)
    ).text();

    // Canopy palette tokens.
    for (const hex of [
      '#011d1c',
      '#012624',
      '#003734',
      '#edfffe',
      '#bbc7c6',
      '#9aa8a7',
      '#3fb8b0',
      '#011d1c',
      '#3fd07a',
      '#e09a2b',
      '#e08086',
      'rgba(255,255,255,.10)',
    ]) {
      expect(html).toContain(hex);
    }
    expect(html).toContain('--card-r:16px');

    // Canopy fonts from Google Fonts with the required fallbacks.
    expect(html).toContain('fonts.googleapis.com');
    expect(html).toContain('Old Standard TT');
    expect(html).toContain('EB Garamond');
    expect(html).toContain('Sometype Mono');
    expect(html).toContain('Georgia,serif');
    expect(html).toContain('ui-monospace,Menlo,monospace');

    // Hero: overall state as a large display-font line.
    expect(html).toContain('font-size:2rem');
    expect(html).toContain('Todos los sistemas operativos');
    expect(html).toContain('class="dot d-up"');

    // One card per service: name, state with adjacent dot, latency, last check.
    for (const svc of latest.services) {
      expect(html).toContain(`>${svc.id}<`);
    }
    expect(html).toMatch(/class="lat">(\d+ ms|—)</);
    expect(html).toContain(NOW);
    expect(html).toMatch(/<span class="pill p-operational"><i class="sdot s-up"[^>]*><\/i>Operativo<\/span>/);
    // History strip: 6px tall cells, one per five-minute check.
    expect(html).toContain('height:6px');
    expect(html).toContain('title="sample 1/288: up"');

    // Narrow screens: single full-width column, no fixed cell widths.
    expect(html).toContain('@media (max-width:600px)');
    expect(html).toContain('grid-template-columns:1fr');

    // Fixed palette: no circadian switch, no light-scheme overrides.
    expect(html).not.toContain('circadian');
    expect(html).not.toContain('prefers-color-scheme');

    // Copy and group contract unchanged.
    expect(html).toContain('◆');
    expect(html).toContain('UniverLab · Status');
    expect(html).toContain('Superficies públicas');
    expect(html).toContain('Workers y agentes');
    expect(html).toContain('GET /api/status (JSON)');
  });

  it('one non-core timeout -> degraded without failing the Cron run', async () => {
    const store = kvStore();
    const slowBinding: Fetcher = {
      fetch: jest.fn(
        (_req: Request) =>
          new Promise<Response>((_, reject) => {
            const err = new Error('aborted');
            err.name = 'AbortError';
            setTimeout(() => reject(err), 50);
          })
      ),
    } as unknown as Fetcher;
    const env = { ...fullEnv(), STATUS_KV: store.ns, BOOKING: slowBinding };
    await expect(runScheduled(env, publicOk as unknown as typeof fetch)).resolves.toBeUndefined();

    const latest = JSON.parse(store.map.get('latest')!) as { overall: string };
    expect(latest.overall).toBe('degraded');
    const history = JSON.parse(store.map.get('history')!) as HistoryEntry[];
    expect(history).toHaveLength(1);
    // Exactly 2 KV writes per run.
    expect(store.ns.put).toHaveBeenCalledTimes(2);
  });

  it('site + remote down -> outage', async () => {
    const down = jest.fn(async () => new Response('down', { status: 503 }));
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, down as unknown as typeof fetch);
    const latest = JSON.parse(store.map.get('latest')!) as { overall: string };
    expect(latest.overall).toBe('outage');
  });

  function siteEntry(ok: boolean): HistoryEntry['services'] {
    return [
      {
        id: 'site',
        group: 'public',
        ok,
        status_code: ok ? 200 : 500,
        latency_ms: 42,
        checked_at: NOW,
      },
    ];
  }

  function entryWith(services: HistoryEntry['services'], at: string): HistoryEntry {
    return { checked_at: at, overall: 'operational', services };
  }

  function seedPage(history: HistoryEntry[]) {
    const store = kvStore();
    const latest = {
      overall: 'operational',
      updated_at: NOW,
      services: [
        {
          id: 'site',
          group: 'public',
          ok: true,
          status_code: 200,
          latency_ms: 42,
          checked_at: NOW,
        },
      ],
    };
    store.map.set('history', JSON.stringify(history));
    store.map.set('latest', JSON.stringify(latest));
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    return env;
  }

  async function ariaLabels(env: Env, path: string): Promise<string[]> {
    const page = await worker.fetch(new Request(`https://status.univerlab.org${path}`), env);
    expect(page.status).toBe(200);
    const html = await page.text();
    return [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
  }

  it('full window: label counts 288/288 taken samples with no no-data suffix', async () => {
    const history = Array.from({ length: 288 }, (_, i) =>
      entryWith(siteEntry(true), `2026-05-31T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
    );
    const env = seedPage(history);
    const labels = await ariaLabels(env, '/en');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('288/288 samples ok');
    expect(labels[0]).not.toContain('no data');
    const tickCount = ((await (await worker.fetch(new Request('https://status.univerlab.org/en'), env)).text()).match(/class="t-/g) ?? []).length;
    expect(tickCount).toBe(288);
  });

  it('partial window without failures: label counts taken samples and names empty slots', async () => {
    const history = [
      ...Array.from({ length: 182 }, (_, i) =>
        entryWith([], `2026-05-30T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
      ),
      ...Array.from({ length: 106 }, (_, i) =>
        entryWith(siteEntry(true), `2026-05-31T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
      ),
    ];
    const env = seedPage(history);
    const labels = await ariaLabels(env, '/en');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('106/106 samples ok');
    expect(labels[0]).toContain('182 with no data');
    expect(labels[0]).not.toContain('106/288');
    const html = await (await worker.fetch(new Request('https://status.univerlab.org/en'), env)).text();
    const tickCount = (html.match(/class="t-/g) ?? []).length;
    expect(tickCount).toBe(288);
    expect(html).toContain('class="t-empty"');
    // Spanish twin reads correctly too.
    const esLabels = await ariaLabels(env, '/');
    expect(esLabels[0]).toContain('106/106');
    expect(esLabels[0]).toContain('182 sin datos');
  });

  it('partial window with failures: label counts ok over taken samples', async () => {
    const history = [
      ...Array.from({ length: 183 }, (_, i) =>
        entryWith([], `2026-05-30T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
      ),
      ...Array.from({ length: 100 }, (_, i) =>
        entryWith(siteEntry(true), `2026-05-31T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
      ),
      ...Array.from({ length: 5 }, (_, i) =>
        entryWith(siteEntry(false), `2026-05-31T01:${String(i % 60).padStart(2, '0')}:00.000Z`)
      ),
    ];
    const env = seedPage(history);
    const labels = await ariaLabels(env, '/en');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('100/105 samples ok');
    expect(labels[0]).toContain('183 with no data');
  });

  it('empty window: label says no data yet, never 0 ok', async () => {
    const history = Array.from({ length: 10 }, (_, i) =>
      entryWith([], `2026-05-31T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
    );
    const env = seedPage(history);
    const labels = await ariaLabels(env, '/en');
    expect(labels).toHaveLength(1);
    expect(labels[0]).toContain('no data yet');
    expect(labels[0]).not.toContain('0 ok');
    expect(labels[0]).not.toContain('0/0');
    const esLabels = await ariaLabels(env, '/');
    expect(esLabels[0]).toContain('sin datos aún');
    expect(esLabels[0]).not.toContain('0 ok');
  });

  it('rolling history truncates cleanly at 288 entries', () => {
    let history: HistoryEntry[] = healthyHistory(288);
    const extra: HistoryEntry = {
      checked_at: NOW,
      overall: 'operational',
      services: [],
    };
    history = pushHistory(history, extra);
    expect(history).toHaveLength(288);
    expect(history[history.length - 1]).toBe(extra);

    for (let i = 0; i < 12; i += 1) {
      history = pushHistory(history, { ...extra, checked_at: `${NOW}${i}` });
    }
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(computeOverall([])).toBe('operational');
  });
});
