/**
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import worker from '../src/index';
import type { Env } from '../src/index';
import { HISTORY_LIMIT, computeOverall, pushHistory } from '../src/probes';
import type { HistoryEntry } from '../src/probes';
import {
  PLATE_SWAP_SCRIPT,
  PLATE_SWAP_SCRIPT_CSP_HASH,
  THEME_SCRIPT,
  THEME_SCRIPT_CSP_HASH,
  checkedLabel,
} from '../src/render';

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

const publicOk = jest.fn(async (url: unknown) => {
  // The relay probe speaks WebSocket: six ticks then a clean close.
  if (String(url).includes('/ws/probe')) {
    const listeners = new Map<string, Array<(event: unknown) => void>>();
    const emit = (type: string, event: unknown): void => {
      for (const fn of listeners.get(type) ?? []) fn(event);
    };
    const socket = {
      accept(): void {
        queueMicrotask(() => {
          for (let n = 1; n <= 6; n += 1) emit('message', { data: JSON.stringify({ t: 'tick', n }) });
          emit('close', { code: 1000, reason: 'done' });
        });
      },
      close(): void {},
      addEventListener(type: string, fn: (event: unknown) => void): void {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
    };
    return { status: 101, webSocket: socket } as unknown as Response;
  }
  return new Response('<html></html>', { status: 200 });
});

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
      'remote-websocket',
      'graphs',
      'quorum',
      'whatsapp-agent',
      'announcements',
      'booking',
      'installer',
    ].map((id) => ({
      id,
      group: (['site', 'remote', 'remote-websocket', 'graphs', 'quorum'].includes(id)
        ? 'public'
        : 'workers') as 'public' | 'workers',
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

describe('checkedLabel', () => {
  it('shows the hour of a check in UTC', () => {
    expect(checkedLabel('2026-12-22T16:20:52.000Z')).toBe('16:20 UTC');
  });

  it('keeps a value that is not a date', () => {
    expect(checkedLabel('never')).toBe('never');
  });
});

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

  it('all healthy -> operational, 200s, both groups and 48 bars per service', async () => {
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
    expect(body.services).toHaveLength(9);

    // Seed a full 24h window so the page has 48 half-hour bars per service.
    store.map.set(
      'state',
      JSON.stringify({
        latest: { overall: 'operational', updated_at: NOW, services: body.services },
        history: healthyHistory().map((entry) => ({
          ...entry,
          services: body.services.map((s) => ({
            id: s.id,
            group: ['site', 'remote', 'remote-websocket', 'graphs', 'quorum'].includes(s.id)
              ? 'public'
              : 'workers',
            ok: true,
            status_code: 200,
            latency_ms: 42,
            checked_at: NOW,
          })),
        })),
      })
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
      expect(tickCount).toBe(9 * 48);
    }
    const en = await (await worker.fetch(new Request('https://status.univerlab.org/en'), env)).text();
    expect(en).toContain('Public surfaces');
  });

  it('page wears the UniverLab retro look: parchment/slate, plate, mark and states', async () => {
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);
    const state = JSON.parse(store.map.get('state')!) as {
      latest: { overall: string; services: Array<{ id: string; group: string }> };
      history: unknown[];
    };
    const latest = state.latest;
    store.map.set(
      'state',
      JSON.stringify({
        latest,
        history: healthyHistory().map((entry) => ({
          ...entry,
          services: latest.services.map((s) => ({
            id: s.id,
            group: s.group,
            ok: true,
            status_code: 200,
            latency_ms: 42,
            checked_at: NOW,
          })),
        })),
      })
    );

    const res = await worker.fetch(new Request('https://status.univerlab.org/'), env);
    const html = await res.text();

    // No Canopy colour remains (tokens, comment, diamond).
    for (const token of [
      '#011d1c',
      '#012624',
      '#003734',
      '#edfffe',
      '#bbc7c6',
      '#9aa8a7',
      '#3fb8b0',
      '#3fd07a',
      '#e09a2b',
      '#e08086',
      'rgba(255,255,255,.10)',
      '--card-r:16px',
      '--ctl-r:6px',
      '◆',
      'circadian',
      'Canopy',
    ]) {
      expect(html).not.toContain(token);
    }

    // Parchment by day, slate by night, chosen the site's way with a no-JS fallback.
    for (const hex of [
      '#f4f0ea',
      '#eee7dc',
      '#1d1510',
      '#6b5a43',
      '#5d5852',
      '#d9cfbf',
      '#87222c',
      '#9a5530',
      '#2c5e3b',
      '#8a5a10',
      '#222928',
      '#1a201f',
      '#ecebe4',
      '#b9bdb5',
      '#9aa198',
      '#3a4240',
      '#c9a227',
      '#d9b878',
      '#78b88a',
      '#d9b04e',
      '#e0a2a6',
    ]) {
      expect(html).toContain(hex);
    }
    expect(html).toContain('pergamino.webp');
    expect(html).toContain('pizarra.webp');
    expect(html).toContain('color-scheme:light');
    expect(html).toContain('color-scheme:dark');
    expect(html).toContain("data-bench-theme='night'");
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).toContain('univerlab-theme');

    // Theme and plate-swap scripts are inline and their sha256s are allow-listed in CSP.
    expect(createHash('sha256').update(THEME_SCRIPT, 'utf8').digest('base64')).toBe(
      THEME_SCRIPT_CSP_HASH
    );
    expect(createHash('sha256').update(PLATE_SWAP_SCRIPT, 'utf8').digest('base64')).toBe(
      PLATE_SWAP_SCRIPT_CSP_HASH
    );
    expect(html).toContain(`<script>${THEME_SCRIPT}</script>`);
    expect(html).toContain(`</figure><script>${PLATE_SWAP_SCRIPT}</script>`);
    const csp = res.headers.get('Content-Security-Policy') ?? '';
    expect(csp).toContain(`script-src 'sha256-${THEME_SCRIPT_CSP_HASH}' 'sha256-${PLATE_SWAP_SCRIPT_CSP_HASH}'`);
    expect(csp).toContain('img-src https://univerlab.org');

    // Non-overlapping desktop/mobile plate breakpoint and styled alt fallback.
    expect(html).toContain('@media (max-width:63.99rem)');
    expect(html).toContain('@media (min-width:64rem)');
    expect(html).toContain('font-style:italic');

    // Status plate from univerlab.org: day/night, mobile/desktop, avif+webp.
    for (const url of [
      'https://univerlab.org/bench/postcards/status-day-mobile.avif',
      'https://univerlab.org/bench/postcards/status-day-mobile.webp',
      'https://univerlab.org/bench/postcards/status-day-800.avif',
      'https://univerlab.org/bench/postcards/status-day-1600.webp',
      'https://univerlab.org/bench/postcards/status-night-mobile.avif',
      'https://univerlab.org/bench/postcards/status-night-mobile.webp',
      'https://univerlab.org/bench/postcards/status-night-800.avif',
      'https://univerlab.org/bench/postcards/status-night-1600.webp',
    ]) {
      expect(html).toContain(url);
    }
    expect(html).toContain(
      'alt="Un escritorio grabado con un teletipo bajo una campana de cristal, un libro abierto y una lámpara de latón"'
    );
    expect(html).toContain('decoding="async"');
    expect(html).toContain('fetchpriority="high"');
    expect(html).toContain('loading="lazy"');

    // UniverLab brand mark, inlined (three faces, current-colour fill).
    expect(html).toContain('<svg width="18" height="18" viewBox="0 0 500 500"');
    expect(html).toContain('fill="currentColor"');
    expect(html).toContain('UniverLab · Status');

    // Retro rules: hairlines, flat 2px corners, tabular numerals.
    expect(html).toContain('1px solid var(--line)');
    expect(html).toContain('border-radius:2px');
    expect(html).toContain('tabular-nums');
    expect(html).not.toContain('box-shadow:0 0 12px');

    // Fonts from Google Fonts with the required fallbacks.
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

    // One card per service: name, state text with adjacent dot, latency, last check.
    for (const svc of latest.services) {
      expect(html).toContain(`>${svc.id}<`);
    }
    expect(html).toMatch(/class="lat">(\d+ ms|—)</);
    expect(html).toContain(NOW);
    expect(html).toMatch(/<span class="pill p-operational"><i class="sdot s-up"[^>]*><\/i>Operativo<\/span>/);
    // History strip: 6px tall bars, one per half hour.
    expect(html).toContain('height:6px');
    expect(html).toContain('title="bar 1/48: up"');

    // 360px: clipped overflow, wrapped header/footer, single column.
    expect(html).toContain('overflow-x:clip');
    expect(html).toContain('@media (max-width:600px)');
    expect(html).toContain('grid-template-columns:1fr');
    expect(html).toContain('flex-wrap:wrap');

    // Copy and group contract unchanged.
    expect(html).toContain('Superficies públicas');
    expect(html).toContain('Workers y agentes');
    expect(html).toContain('GET /api/status (JSON)');
  });

  it('theme and plate-swap scripts honour stored expiry, solar day length and phase swap', () => {
    function runTheme(opts: {
      nowIso: string;
      stored?: Record<string, string>;
      dst?: boolean;
    }): { theme: string; stored: Map<string, string> } {
      const stored = new Map<string, string>(Object.entries(opts.stored ?? {}));
      const fixedNow = Date.parse(opts.nowIso);
      const RealDate = Date;
      class FakeDate extends RealDate {
        constructor(...args: unknown[]) {
          if (args.length === 0) super(fixedNow);
          else super(...(args as [number]));
        }
        static now() {
          return fixedNow;
        }
        override getTimezoneOffset() {
          if (!opts.dst) return 0;
          return this.getMonth() >= 3 && this.getMonth() <= 9 ? 240 : 300;
        }
      }
      const dataset: Record<string, string> = {};
      vm.runInNewContext(THEME_SCRIPT, {
        Date: FakeDate,
        localStorage: {
          getItem: (k: string) => stored.get(k) ?? null,
          removeItem: (k: string) => {
            stored.delete(k);
          },
        },
        document: { documentElement: { dataset } },
      });
      return { theme: dataset.benchTheme ?? '', stored };
    }

    // Stored future choice wins over the clock.
    const nightOverride = runTheme({
      nowIso: '2026-06-21T12:00:00',
      stored: {
        'univerlab-theme': 'night',
        'univerlab-theme-until': String(Date.parse('2026-06-21T18:00:00')),
      },
    });
    expect(nightOverride.theme).toBe('night');

    // Expired choice is dropped and falls back to solar time.
    const expired = runTheme({
      nowIso: '2026-06-21T12:00:00',
      stored: {
        'univerlab-theme': 'night',
        'univerlab-theme-until': String(Date.parse('2026-06-21T06:00:00')),
      },
    });
    expect(expired.theme).toBe('day');
    expect(expired.stored.has('univerlab-theme')).toBe(false);
    expect(expired.stored.has('univerlab-theme-until')).toBe(false);

    // Solar day-of-year uses 864e5 (ms/day): in DST northern hemisphere,
    // 05:00 local is daytime at summer solstice and nighttime at winter solstice.
    expect(runTheme({ nowIso: '2026-06-21T05:00:00', dst: true }).theme).toBe('day');
    expect(runTheme({ nowIso: '2026-12-21T05:00:00', dst: true }).theme).toBe('night');

    // Plate swap flips eager/lazy based on dataset.benchTheme.
    function makeImg(init: Record<string, string>) {
      const attrs = new Map<string, string>(Object.entries(init));
      return {
        attrs,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
      };
    }
    function runSwap(theme: 'day' | 'night') {
      const dayImg = makeImg({ fetchpriority: 'high' });
      const nightImg = makeImg({ loading: 'lazy' });
      vm.runInNewContext(PLATE_SWAP_SCRIPT, {
        document: {
          documentElement: { dataset: { benchTheme: theme } },
          querySelector: (sel: string) =>
            sel === 'picture.pc-day > img' ? dayImg : sel === 'picture.pc-night > img' ? nightImg : null,
        },
      });
      return { dayImg, nightImg };
    }
    const nightSwap = runSwap('night');
    expect(nightSwap.dayImg.attrs.get('loading')).toBe('lazy');
    expect(nightSwap.dayImg.attrs.has('fetchpriority')).toBe(false);
    expect(nightSwap.nightImg.attrs.get('fetchpriority')).toBe('high');
    expect(nightSwap.nightImg.attrs.has('loading')).toBe(false);

    const daySwap = runSwap('day');
    expect(daySwap.dayImg.attrs.get('fetchpriority')).toBe('high');
    expect(daySwap.dayImg.attrs.has('loading')).toBe(false);
    expect(daySwap.nightImg.attrs.get('loading')).toBe('lazy');
    expect(daySwap.nightImg.attrs.has('fetchpriority')).toBe(false);
  });

  it('english page carries the english plate alt text', async () => {
    const env = fullEnv();
    const html = await (
      await worker.fetch(new Request('https://status.univerlab.org/en'), env)
    ).text();
    expect(html).toContain(
      'alt="An engraved desk with a ticker under a glass dome, an open ledger and a brass lamp"'
    );
    expect(html).toContain('https://univerlab.org/bench/postcards/status-day-800.webp');
  });

  it('every state stays readable as text, class and colour in both palettes', async () => {
    const env = fullEnv();
    const cases: Array<{ overall: string; hero: string; pill: RegExp; dot: string }> = [
      {
        overall: 'operational',
        hero: 'All systems operational',
        pill: /<span class="pill p-operational">.*Operational<\/span>/,
        dot: 'class="dot d-up"',
      },
      {
        overall: 'degraded',
        hero: 'Partial degradation',
        pill: /<span class="pill p-degraded">.*Degraded<\/span>/,
        dot: 'class="dot d-warn"',
      },
      {
        overall: 'outage',
        hero: 'Active outage',
        pill: /<span class="pill p-outage">.*Down<\/span>/,
        dot: 'class="dot d-down"',
      },
    ];
    for (const c of cases) {
      const store = kvStore();
      const withEnv = { ...env, STATUS_KV: store.ns };
      store.map.set(
        'state',
        JSON.stringify({
          latest: {
            overall: c.overall,
            updated_at: NOW,
            services: [
              {
                id: 'site',
                group: 'public',
                ok: c.overall !== 'outage',
                status_code: c.overall === 'outage' ? 500 : 200,
                latency_ms: c.overall === 'degraded' ? 2500 : 42,
                checked_at: NOW,
              },
            ],
          },
          history: [],
        })
      );
      const html = await (
        await worker.fetch(new Request('https://status.univerlab.org/en'), withEnv)
      ).text();
      expect(html).toContain(c.hero);
      expect(html).toContain(c.dot);
      expect(html).toMatch(c.pill);
    }
    const html = await (
      await worker.fetch(new Request('https://status.univerlab.org/'), env)
    ).text();
    // State colours exist in both the day and the night palettes.
    for (const hex of ['#2c5e3b', '#8a5a10', '#87222c', '#78b88a', '#d9b04e', '#e0a2a6']) {
      expect(html).toContain(hex);
    }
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

    const state = JSON.parse(store.map.get('state')!) as {
      latest: { overall: string };
      history: HistoryEntry[];
    };
    expect(state.latest.overall).toBe('degraded');
    expect(state.history).toHaveLength(1);
    // Exactly 1 KV write per run.
    expect(store.ns.put).toHaveBeenCalledTimes(1);
    expect(store.ns.put).toHaveBeenCalledWith('state', expect.any(String));
  });

  it('site + remote down -> outage', async () => {
    const down = jest.fn(async () => new Response('down', { status: 503 }));
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, down as unknown as typeof fetch);
    const state = JSON.parse(store.map.get('state')!) as { latest: { overall: string } };
    expect(state.latest.overall).toBe('outage');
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
    store.map.set('state', JSON.stringify({ latest, history }));
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    return env;
  }

  async function ariaLabels(env: Env, path: string): Promise<string[]> {
    const page = await worker.fetch(new Request(`https://status.univerlab.org${path}`), env);
    expect(page.status).toBe(200);
    const html = await page.text();
    return [...html.matchAll(/aria-label="([^"]*)"/g)].map((m) => m[1]);
  }

  it('one failed check marks its whole half-hour bar as down', async () => {
    const history = Array.from({ length: 288 }, (_, i) =>
      entryWith(siteEntry(i !== 100), `2026-05-31T00:${String(i % 60).padStart(2, '0')}:00.000Z`)
    );
    const html = await (await worker.fetch(new Request('https://status.univerlab.org/en'), seedPage(history))).text();
    expect((html.match(/class="t-down"/g) ?? []).length).toBe(1);
    expect(html).toContain('title="bar 17/48: down"');
  });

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
    expect(tickCount).toBe(48);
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
    expect(tickCount).toBe(48);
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

  it('scheduled writes a single state key holding latest and history, never the old keys', async () => {
    const store = kvStore();
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    expect(store.ns.put).toHaveBeenCalledTimes(1);
    const [key, value] = (store.ns.put as jest.Mock).mock.calls[0] as [string, string];
    expect(key).toBe('state');
    const state = JSON.parse(value) as { latest: { overall: string }; history: HistoryEntry[] };
    expect(state.latest.overall).toBe('operational');
    expect(state.history).toHaveLength(1);
    // The pre-update keys are never written.
    expect(store.map.has('latest')).toBe(false);
    expect(store.map.has('history')).toBe(false);
  });

  it('steady state costs one KV read', async () => {
    const store = kvStore({
      state: JSON.stringify({
        latest: { overall: 'operational', updated_at: NOW, services: [] },
        history: [],
      }),
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    const gets = (store.ns.get as jest.Mock).mock.calls.map((c) => c[0] as string);
    expect(gets).toEqual(['state']);
    expect(store.ns.put).toHaveBeenCalledTimes(1);
  });

  it('first run after the update migrates the legacy keys and caps at 288', async () => {
    const legacyHistory = healthyHistory(288);
    const legacyLatest = {
      overall: 'operational',
      updated_at: NOW,
      services: legacyHistory[0].services,
    };
    const store = kvStore({
      latest: JSON.stringify(legacyLatest),
      history: JSON.stringify(legacyHistory),
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    // One write to `state`; the old keys are left untouched.
    expect(store.ns.put).toHaveBeenCalledTimes(1);
    const [key, value] = (store.ns.put as jest.Mock).mock.calls[0] as [string, string];
    expect(key).toBe('state');
    const state = JSON.parse(value) as { latest: { overall: string }; history: HistoryEntry[] };
    expect(state.history).toHaveLength(288);
    expect(state.latest.overall).toBe('operational');
    // The 24h strip survives: all but the oldest legacy entry plus the new tick.
    expect(state.history[state.history.length - 1].checked_at).toBe(NOW);

    // The page and the API answer from the migrated state.
    const api = await worker.fetch(new Request('https://status.univerlab.org/api/status'), env);
    const body = (await api.json()) as { history_24h: { samples: number } };
    expect(body.history_24h.samples).toBe(288);
  });

  it('pre-update fetch serves the legacy keys without a state key', async () => {
    const seeded = healthyHistory(3);
    const store = kvStore({
      latest: JSON.stringify({ overall: 'operational', updated_at: NOW, services: seeded[0].services }),
      history: JSON.stringify(seeded),
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    const api = await worker.fetch(new Request('https://status.univerlab.org/api/status'), env);
    expect(api.status).toBe(200);
    const body = (await api.json()) as {
      overall: string;
      history_24h: { samples: number };
    };
    expect(body.overall).toBe('operational');
    expect(body.history_24h.samples).toBe(3);
    // One `state` probe (absent) followed by the parallel legacy read.
    const gets = (store.ns.get as jest.Mock).mock.calls.map((c) => c[0] as string);
    expect(gets).toEqual(['state', 'latest', 'history']);
  });

  it('empty legacy history with a valid latest seeds one entry from latest', async () => {
    const services = healthyHistory(1)[0].services;
    const store = kvStore({
      latest: JSON.stringify({ overall: 'degraded', updated_at: '2026-05-31T11:55:00.000Z', services }),
      history: JSON.stringify([]),
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    const state = JSON.parse(store.map.get('state')!) as { history: HistoryEntry[] };
    // One seeded entry from the legacy latest plus the new tick.
    expect(state.history).toHaveLength(2);
    expect(state.history[0].checked_at).toBe('2026-05-31T11:55:00.000Z');
    expect(state.history[0].overall).toBe('degraded');
    expect(state.history[0].services).toEqual(services);
  });

  it('corrupt legacy history with a valid latest still seeds from latest', async () => {
    const services = healthyHistory(1)[0].services;
    const store = kvStore({
      latest: JSON.stringify({ overall: 'operational', updated_at: NOW, services }),
      history: 'not-json{{{',
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await runScheduled(env, publicOk as unknown as typeof fetch);

    const state = JSON.parse(store.map.get('state')!) as { history: HistoryEntry[] };
    expect(state.history).toHaveLength(2);
    expect(state.history[0].checked_at).toBe(NOW);
  });

  it('a failed KV read skips the write and serves degraded, never throwing', async () => {
    const store = kvStore();
    store.ns.get = jest.fn(async () => {
      throw new Error('kv down');
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await expect(runScheduled(env, publicOk as unknown as typeof fetch)).resolves.toBeUndefined();
    expect(store.ns.put).not.toHaveBeenCalled();

    const api = await worker.fetch(new Request('https://status.univerlab.org/api/status'), env);
    expect(api.status).toBe(200);
    const body = (await api.json()) as { overall: string; updated_at: null };
    expect(body.overall).toBe('degraded');
    expect(body.updated_at).toBeNull();
  });

  it('a failed KV write resolves without throwing', async () => {
    const store = kvStore();
    store.ns.put = jest.fn(async () => {
      throw new Error('kv down');
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };
    await expect(runScheduled(env, publicOk as unknown as typeof fetch)).resolves.toBeUndefined();
  });

  it('a corrupt state key self-heals and never resurrects the legacy keys', async () => {
    const store = kvStore({
      state: 'corrupt{{{',
      latest: JSON.stringify({ overall: 'outage', updated_at: '2020-01-01T00:00:00.000Z', services: [] }),
      history: JSON.stringify(healthyHistory(10)),
    });
    const env = { ...fullEnv(), STATUS_KV: store.ns };

    // Fetch degrades instead of serving the stale legacy snapshot.
    const api = await worker.fetch(new Request('https://status.univerlab.org/api/status'), env);
    const body = (await api.json()) as { overall: string; history_24h: { samples: number } };
    expect(body.overall).toBe('degraded');
    expect(body.history_24h.samples).toBe(0);

    // Scheduled starts a fresh window: one entry, not the 10 stale ones.
    await runScheduled(env, publicOk as unknown as typeof fetch);
    const state = JSON.parse(store.map.get('state')!) as { history: HistoryEntry[] };
    expect(state.history).toHaveLength(1);
    expect(state.history[0].checked_at).toBe(NOW);
  });
});
