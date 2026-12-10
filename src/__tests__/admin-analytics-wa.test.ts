/**
 * The control-room WhatsApp funnel: the `wa_%` aggregate over
 * `univerlab_funnel` answers per-day per-origin stage counts beside the
 * funnel and installs rows, handoffs stay separate from the six booking
 * stages, and the panel renders the table in funnel order with the handoff
 * label — while unconfigured answers the explicit state, never zeros.
 */

import {
  buildWaFunnelQuery,
  handleAdminAnalytics,
  type AnalyticsDeps,
  type AnalyticsEnv,
} from '../lib/admin/analytics';
import { renderWaTable, sortWaRows } from '../lib/admin/wa-funnel';

const OWNER = 'owner@univerlab.org';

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
  clone(): StubRequest {
    return new StubRequest(this.url);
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
    const marker = body.includes("LIKE 'wa_%'") ? 'wa' : body.includes('univerlab_funnel') ? 'funnel' : 'installs';
    return new Response(JSON.stringify({ data: dataByMarker[marker] ?? [] }), { status: 200 });
  }) as unknown as typeof fetch;
}

describe('whatsapp funnel query', () => {
  it('reads aggregate day/event/stage/origin counts filtered to wa_ events', () => {
    for (const days of [7, 30, 90] as const) {
      const q = buildWaFunnelQuery(days);
      expect(q).toContain('toDate(timestamp)');
      expect(q).toContain('blob1 AS event');
      expect(q).toContain('blob2 AS stage');
      expect(q).toContain('blob3 AS origin');
      expect(q).toContain('SUM(_sample_interval)');
      expect(q).toContain(`INTERVAL '${days}' DAY`);
      expect(q).toContain("LIKE 'wa_%'");
      expect(q).toContain('GROUP BY day, event, stage, origin');
      expect(q).toContain('univerlab_funnel');
      expect(q).not.toMatch(/INSERT|UPDATE|DELETE/i);
    }
  });
});

describe('whatsapp funnel endpoint', () => {
  it('answers wa rows alongside funnel and installs, grouped per day and origin', async () => {
    const seen: string[] = [];
    const wa = [
      { day: '2026-12-01', event: 'wa_first_contact', stage: 'first_contact', origin: 'canopy', count: 9 },
      { day: '2026-12-01', event: 'wa_first_contact', stage: 'first_contact', origin: 'direct', count: 4 },
      { day: '2026-12-02', event: 'wa_first_contact', stage: 'first_contact', origin: 'canopy', count: 7 },
      { day: '2026-12-02', event: 'wa_booking_confirmed', stage: 'booking_confirmed', origin: 'canopy', count: 2 },
    ];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=30', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel: [], installs: [], wa }, seen),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body['ok']).toBe(true);
    expect(body['wa']).toEqual(wa);
    expect(seen.some((q) => q.includes("LIKE 'wa_%'"))).toBe(true);
  });

  it('keeps handoff rows separate from the six booking stages', async () => {
    const wa = [
      { day: '2026-12-01', event: 'wa_slot_held', stage: 'slot_held', origin: 'canopy', count: 3 },
      { day: '2026-12-01', event: 'wa_booking_confirmed', stage: 'booking_confirmed', origin: 'canopy', count: 1 },
      { day: '2026-12-01', event: 'wa_handoff', stage: 'held', origin: 'canopy', count: 2 },
      { day: '2026-12-01', event: 'wa_handoff', stage: 'intake', origin: 'direct', count: 1 },
    ];
    const res = await handleAdminAnalytics(get('/api/admin-analytics?window=7', 'owner-jwt'), envOf(creds()), {
      ...deps,
      fetchImpl: sqlFetch({ funnel: [], installs: [], wa }, []),
    });
    const body = (await res.json()) as Record<string, unknown>;
    const rows = body['wa'] as { event: string; stage: string; count: number }[];
    const handoffs = rows.filter((r) => r.event === 'wa_handoff');
    const stages = rows.filter((r) => r.event !== 'wa_handoff');
    expect(handoffs).toHaveLength(2);
    expect(handoffs.map((r) => r.stage).sort()).toEqual(['held', 'intake']);
    expect(stages.map((r) => r.event).sort()).toEqual(['wa_booking_confirmed', 'wa_slot_held']);
    expect(stages.every((r) => r.event !== 'wa_handoff')).toBe(true);
  });

  it('answers the unconfigured state without touching the SQL API', async () => {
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
    expect(body).not.toHaveProperty('wa');
    expect(called).toBe(0);
  });
});

function mountWaTable(): void {
  document.body.innerHTML =
    '<table id="admin-analytics-wa-table" hidden><tbody id="admin-analytics-wa"></tbody></table>';
}

describe('whatsapp funnel panel', () => {
  it('sorts by day, funnel order and origin with handoffs last', () => {
    const sorted = sortWaRows([
      { day: '2026-12-02', event: 'wa_first_contact', stage: 'first_contact', origin: 'direct', count: 1 },
      { day: '2026-12-01', event: 'wa_handoff', stage: 'held', origin: 'canopy', count: 2 },
      { day: '2026-12-01', event: 'wa_booking_confirmed', stage: 'booking_confirmed', origin: 'canopy', count: 1 },
      { day: '2026-12-01', event: 'wa_first_contact', stage: 'first_contact', origin: 'direct', count: 4 },
      { day: '2026-12-01', event: 'wa_first_contact', stage: 'first_contact', origin: 'canopy', count: 9 },
    ]);
    expect(sorted.map((r) => [r.day, r.event, r.origin])).toEqual([
      ['2026-12-01', 'wa_first_contact', 'canopy'],
      ['2026-12-01', 'wa_first_contact', 'direct'],
      ['2026-12-01', 'wa_booking_confirmed', 'canopy'],
      ['2026-12-01', 'wa_handoff', 'canopy'],
      ['2026-12-02', 'wa_first_contact', 'direct'],
    ]);
  });

  it('renders stages and handoffs with the handoff label, every cell labelled', () => {
    mountWaTable();
    renderWaTable(
      { analyticsWaHandoff: 'handoff', thDay: 'Day', thStage: 'Stage', thOrigin: 'Origin', thCount: 'Count' },
      [
        { day: '2026-12-01', event: 'wa_handoff', stage: 'held', origin: 'canopy', count: 2 },
        { day: '2026-12-01', event: 'wa_slot_held', stage: 'slot_held', origin: 'canopy', count: 3 },
      ],
    );
    const table = document.getElementById('admin-analytics-wa-table') as HTMLElement;
    expect(table.hidden).toBe(false);
    const text = document.getElementById('admin-analytics-wa')?.textContent ?? '';
    expect(text).toContain('slot_held');
    expect(text).toContain('handoff · held');
    expect(text).toContain('canopy');
    // Funnel order: the booking stage renders before the handoff.
    expect(text.indexOf('slot_held')).toBeLessThan(text.indexOf('handoff · held'));
    const cells = document.querySelectorAll('#admin-analytics-wa td');
    expect(cells.length).toBeGreaterThan(0);
    cells.forEach((td) => {
      expect((td as HTMLElement).dataset['label']).toBeTruthy();
    });
  });

  it('hides the table when the window holds no whatsapp rows', () => {
    mountWaTable();
    renderWaTable({}, [{ day: '2026-12-01', event: 'wa_first_contact', stage: 'first_contact', origin: 'x', count: 1 }]);
    expect((document.getElementById('admin-analytics-wa-table') as HTMLElement).hidden).toBe(false);
    renderWaTable({}, []);
    expect((document.getElementById('admin-analytics-wa-table') as HTMLElement).hidden).toBe(true);
    expect(document.getElementById('admin-analytics-wa')?.textContent).toBe('');
  });
});
