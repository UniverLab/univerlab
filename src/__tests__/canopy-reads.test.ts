/**
 * The anonymous canopy read count on the announcements worker: which user
 * agents and routes write a point, the exact content of the point, and that
 * the feed answers the same without the binding and when the write throws.
 */

jest.mock('cloudflare:workers', () => ({ DurableObject: class {} }), { virtual: true });

import { canopyVersion, recordCanopyRead } from '../../workers/announcements/src/canopy-reads';
import worker, { type Env } from '../../workers/announcements/src/index';

type ExecCtx = Parameters<typeof worker.fetch>[2];

// The jsdom sandbox ships no Request or Response: the worker reads only the
// URL, the method, the headers, and builds a JSON or text body.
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
  readonly url: string;
  readonly method: string;
  readonly headers: StubHeaders;
  constructor(url: string, init?: { headers?: Record<string, string>; method?: string }) {
    this.url = url;
    this.method = init?.method ?? 'GET';
    this.headers = new StubHeaders(init?.headers);
  }
}
class StubResponse {
  readonly status: number;
  private readonly payload: string;
  constructor(body: string | null, init?: { status?: number }) {
    this.payload = body ?? '';
    this.status = init?.status ?? 200;
  }
  async json(): Promise<unknown> {
    return JSON.parse(this.payload) as unknown;
  }
  async text(): Promise<string> {
    return this.payload;
  }
}
(globalThis as Record<string, unknown>)['Request'] = StubRequest;
(globalThis as Record<string, unknown>)['Response'] = StubResponse;

describe('canopyVersion', () => {
  it('accepts canopy/<semver> with an optional pre-release part', () => {
    expect(canopyVersion('canopy/1.2.3')).toBe('1.2.3');
    expect(canopyVersion('canopy/0.10.0-rc.1')).toBe('0.10.0-rc.1');
    expect(canopyVersion('canopy/2.0.0-beta-3')).toBe('2.0.0-beta-3');
  });

  it('refuses every other user agent', () => {
    for (const ua of [
      null,
      '',
      'canopy/',
      'canopy/v1.2.3',
      'canopy/1.2.3+build.5',
      'canopy/1.2',
      'canopy/1.2.3 extra',
      ' canopy/1.2.3',
      'canopy/1.2.3/',
      'curl/8.0.1',
      'Mozilla/5.0 canopy/1.2.3',
    ]) {
      expect(canopyVersion(ua)).toBeNull();
    }
  });

  it('refuses a version longer than 32 characters', () => {
    const long = `1.2.3-${'a'.repeat(26)}`; // 32 characters: accepted
    expect(long.length).toBe(32);
    expect(canopyVersion(`canopy/${long}`)).toBe(long);
    expect(canopyVersion(`canopy/${long}a`)).toBeNull();
  });
});

describe('recordCanopyRead', () => {
  it('writes one point with the index canopy, the version as blob1 and 1 as double1', () => {
    const writeDataPoint = jest.fn();
    recordCanopyRead({ CANOPY_READS: { writeDataPoint } as unknown as NonNullable<Env['CANOPY_READS']> }, '1.2.3');
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    expect(writeDataPoint).toHaveBeenCalledWith({ indexes: ['canopy'], blobs: ['1.2.3'], doubles: [1] });
  });

  it('does nothing and does not throw without the binding', () => {
    expect(() => recordCanopyRead({}, '1.2.3')).not.toThrow();
  });

  it('swallows a write that throws', () => {
    const writeDataPoint = jest.fn(() => {
      throw new Error('boom');
    });
    expect(() =>
      recordCanopyRead({ CANOPY_READS: { writeDataPoint } as unknown as NonNullable<Env['CANOPY_READS']> }, '1.2.3'),
    ).not.toThrow();
  });
});

describe('GET / feed answer', () => {
  const kv = (entries: unknown[]) =>
    ({ get: async () => JSON.stringify(entries) }) as unknown as Env['ANNOUNCEMENTS'];
  const entries = [
    { id: 'a1', date: '2026-12-01', title: 'One', body: 'x', topic: 'news' },
    { id: 'a2', date: '2026-12-02', title: 'Two', body: 'y', topic: 'news' },
  ];
  const ctx = () => {
    const pending: Promise<unknown>[] = [];
    return { waitUntil: (p: Promise<unknown>) => pending.push(p), pending };
  };
  const req = (ua: string | null) =>
    new Request('https://announcements.univerlab.org/?limit=10', {
      headers: ua === null ? {} : { 'User-Agent': ua },
    });

  it('writes a point for a canopy read and answers the feed', async () => {
    const writeDataPoint = jest.fn();
    const env = { ANNOUNCEMENTS: kv(entries), CANOPY_READS: { writeDataPoint } } as unknown as Env;
    const c = ctx();
    const res = await worker.fetch(req('canopy/1.4.0'), env, c as unknown as ExecCtx);
    await Promise.all(c.pending);
    expect(res.status).toBe(200);
    expect((await res.json()) as { total: number }).toMatchObject({ total: 2 });
    expect(writeDataPoint).toHaveBeenCalledWith({ indexes: ['canopy'], blobs: ['1.4.0'], doubles: [1] });
  });

  it('writes nothing for another user agent', async () => {
    const writeDataPoint = jest.fn();
    const env = { ANNOUNCEMENTS: kv(entries), CANOPY_READS: { writeDataPoint } } as unknown as Env;
    const c = ctx();
    await worker.fetch(req('Mozilla/5.0'), env, c as unknown as ExecCtx);
    await worker.fetch(req(null), env, c as unknown as ExecCtx);
    await Promise.all(c.pending);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it('writes nothing for another route', async () => {
    const writeDataPoint = jest.fn();
    const env = { ANNOUNCEMENTS: kv(entries), CANOPY_READS: { writeDataPoint } } as unknown as Env;
    const c = ctx();
    await worker.fetch(
      new Request('https://announcements.univerlab.org/feed.atom', { headers: { 'User-Agent': 'canopy/1.4.0' } }),
      env,
      c as unknown as ExecCtx,
    );
    await Promise.all(c.pending);
    expect(writeDataPoint).not.toHaveBeenCalled();
  });

  it('answers the same without the binding and when the write throws', async () => {
    const plainEnv = { ANNOUNCEMENTS: kv(entries) } as unknown as Env;
    const throwingEnv = {
      ANNOUNCEMENTS: kv(entries),
      CANOPY_READS: {
        writeDataPoint: () => {
          throw new Error('boom');
        },
      },
    } as unknown as Env;
    const plain = await worker.fetch(req('canopy/1.4.0'), plainEnv, ctx() as unknown as ExecCtx);
    const thrown = await worker.fetch(req('canopy/1.4.0'), throwingEnv, ctx() as unknown as ExecCtx);
    expect(plain.status).toBe(200);
    expect(thrown.status).toBe(200);
    expect(await thrown.text()).toBe(await plain.text());
  });
});
