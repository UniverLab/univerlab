/** @jest-environment node */
// The Pages door behind the control-room usage table: owner-only, it
// proxies the WhatsApp worker's /internal/usage-status with the shared
// WA_USAGE_SECRET. A missing secret or worker origin answers `unconfigured`;
// an unreachable or refusing worker answers `unavailable` — never zero use.
// A malformed worker answer is unavailable too, and the day window falls
// back to 30 when the query carries anything else.
import { handleAdminUsageStatus, type UsageStatusEnv } from '../lib/admin/usage-status';

const OWNER = 'owner@univerlab.org';
const SECRET = 'usage-secret';
const ORIGIN = 'https://wa.example';

function env(extra: Partial<UsageStatusEnv> = {}): UsageStatusEnv {
  return {
    SIGN_OWNER_EMAILS: OWNER,
    ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
    ACCESS_AUD: 'aud',
    ...extra,
  };
}

function request(query = '', headers: Record<string, string> = {}): Request {
  return new Request(`https://univerlab.org/api/admin-usage${query}`, { headers });
}

const authed = { 'Cf-Access-Jwt-Assertion': 'owner-jwt' };

const DAY = { day: '2026-12-20', received: 3, sent: 2, sendFailed: 0, providers: [] };

function fetchReturning(value: unknown, status = 200): jest.Mock {
  return jest.fn(async () => new Response(JSON.stringify(value), { status }));
}

describe('admin usage status handler', () => {
  it('refuses a request with no Access token', async () => {
    const verify = jest.fn(async () => OWNER);
    const res = await handleAdminUsageStatus(request(), env(), { verify });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(verify).not.toHaveBeenCalled();
  });

  it('refuses a token the verifier does not accept', async () => {
    const res = await handleAdminUsageStatus(request('', authed), env(), { verify: async () => null });
    expect(res.status).toBe(401);
  });

  it('refuses an authenticated caller who is not the owner', async () => {
    const res = await handleAdminUsageStatus(request('', authed), env({ SIGN_OWNER_EMAILS: 'someone@else' }), {
      verify: async () => OWNER,
    });
    expect(res.status).toBe(403);
  });

  it('answers unconfigured without a shared secret and never calls the worker', async () => {
    const fetchImpl = jest.fn();
    const res = await handleAdminUsageStatus(request('', authed), env({ WA_API_URL: ORIGIN }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, state: 'unconfigured', window: 30 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers unconfigured without a worker origin', async () => {
    const fetchImpl = jest.fn();
    const res = await handleAdminUsageStatus(request('', authed), env({ WA_USAGE_SECRET: SECRET }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(await res.json()).toEqual({ ok: false, state: 'unconfigured', window: 30 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('proxies the day window from the worker with the bearer', async () => {
    const fetchImpl = fetchReturning({ ok: true, window: 7, days: [DAY] });
    const res = await handleAdminUsageStatus(request('?window=7', authed), env({ WA_USAGE_SECRET: SECRET, WA_API_URL: ORIGIN }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledWith(`${ORIGIN}/internal/usage-status?window=7`, {
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, window: 7, days: [DAY] });
  });

  it('falls back to 30 days when the window is not 7, 30 or 90', async () => {
    const fetchImpl = fetchReturning({ ok: true, window: 30, days: [DAY] });
    const res = await handleAdminUsageStatus(request('?window=45', authed), env({ WA_USAGE_SECRET: SECRET, WA_API_URL: ORIGIN }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(fetchImpl).toHaveBeenCalledWith(`${ORIGIN}/internal/usage-status?window=30`, {
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    expect(await res.json()).toEqual({ ok: true, window: 30, days: [DAY] });
  });

  it('passes no phone, name or message text through, only counts', async () => {
    const fetchImpl = fetchReturning({ ok: true, window: 7, days: [DAY] });
    const res = await handleAdminUsageStatus(request('?window=7', authed), env({ WA_USAGE_SECRET: SECRET, WA_API_URL: ORIGIN }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    const body = await res.text();
    expect(body).not.toMatch(/\d{8,}/);
    expect(JSON.parse(body)).toEqual({ ok: true, window: 7, days: [DAY] });
  });

  const failures: Array<[string, () => Promise<unknown>]> = [
    ['the fetch throws', async () => Promise.reject(new Error('down'))],
    ['the worker answers an HTTP error', async () => new Response('down', { status: 503 })],
    ['the worker answers ok:false', async () => new Response(JSON.stringify({ ok: false, reason: 'nope' }))],
    ['the worker answers unreadable JSON', async () => new Response('not json')],
    ['the worker answers days that are not day rows', async () => new Response(JSON.stringify({ ok: true, days: [{ nope: 1 }] }))],
  ];

  for (const [name, respond] of failures) {
    it(`answers unavailable when ${name}`, async () => {
      const fetchImpl = jest.fn(respond);
      const res = await handleAdminUsageStatus(request('', authed), env({ WA_USAGE_SECRET: SECRET, WA_API_URL: ORIGIN }), {
        verify: async () => OWNER,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ ok: false, state: 'unavailable', window: 30 });
    });
  }
});
