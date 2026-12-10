/** @jest-environment node */
// The Pages door behind the control-room booking line: owner-only, it proxies
// the booking worker's /internal/operator-status with the shared
// SIGN_BOOKING_SECRET. A missing secret answers `unconfigured`; an
// unreachable or refusing worker answers `unavailable`, never a false "sent".
import { handleAdminBookingStatus, type BookingStatusEnv } from '../lib/admin/booking-status';

const OWNER = 'owner@univerlab.org';
const SECRET = 'booking-secret';

function env(extra: Partial<BookingStatusEnv> = {}): BookingStatusEnv {
  return {
    SIGN_OWNER_EMAILS: OWNER,
    ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
    ACCESS_AUD: 'aud',
    ...extra,
  };
}

function request(headers: Record<string, string> = {}): Request {
  return new Request('https://univerlab.org/api/admin-booking', { headers });
}

const authed = { 'Cf-Access-Jwt-Assertion': 'owner-jwt' };

function fetchReturning(value: unknown, status = 200): jest.Mock {
  return jest.fn(async () => new Response(JSON.stringify(value), { status }));
}

describe('admin booking status handler', () => {
  it('refuses a request with no Access token', async () => {
    const verify = jest.fn(async () => OWNER);
    const res = await handleAdminBookingStatus(request(), env(), { verify });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: 'unauthorized' });
    expect(verify).not.toHaveBeenCalled();
  });

  it('refuses a token the verifier does not accept', async () => {
    const res = await handleAdminBookingStatus(request(authed), env(), { verify: async () => null });
    expect(res.status).toBe(401);
  });

  it('refuses an authenticated caller who is not the owner', async () => {
    const res = await handleAdminBookingStatus(request(authed), env({ SIGN_OWNER_EMAILS: 'someone@else' }), {
      verify: async () => OWNER,
    });
    expect(res.status).toBe(403);
  });

  it('answers unconfigured without a shared secret and never calls the worker', async () => {
    const fetchImpl = jest.fn();
    const res = await handleAdminBookingStatus(request(authed), env(), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: false, state: 'unconfigured' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('proxies today\'s digest and note from the worker with the bearer', async () => {
    const digest = { state: 'sent', dateKey: '2026-12-10', at: 1, attempts: 1 };
    const note = { state: 'failed', reason: 'refused', at: 2, attempts: 3 };
    const fetchImpl = fetchReturning({ ok: true, dateKey: '2026-12-10', digest, note, store: true });

    const res = await handleAdminBookingStatus(request(authed), env({ SIGN_BOOKING_SECRET: SECRET }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(fetchImpl).toHaveBeenCalledWith('https://booking.univerlab.org/internal/operator-status', {
      headers: { Authorization: `Bearer ${SECRET}` },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, digest, note });
  });

  it('honours a custom booking origin and trims its trailing slash', async () => {
    const fetchImpl = fetchReturning({ ok: true, digest: null, note: null });
    await handleAdminBookingStatus(
      request(authed),
      env({ SIGN_BOOKING_SECRET: SECRET, BOOKING_API_URL: 'https://staging.example/' }),
      { verify: async () => OWNER, fetchImpl: fetchImpl as unknown as typeof fetch }
    );
    expect(fetchImpl).toHaveBeenCalledWith('https://staging.example/internal/operator-status', {
      headers: { Authorization: `Bearer ${SECRET}` },
    });
  });

  it('drops a digest entry that carries no state', async () => {
    const fetchImpl = fetchReturning({ ok: true, digest: { at: 1 }, note: null });
    const res = await handleAdminBookingStatus(request(authed), env({ SIGN_BOOKING_SECRET: SECRET }), {
      verify: async () => OWNER,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(await res.json()).toEqual({ ok: true, digest: null, note: null });
  });

  const failures: Array<[string, () => Promise<unknown>]> = [
    ['the fetch throws', async () => Promise.reject(new Error('down'))],
    ['the worker answers an HTTP error', async () => new Response('down', { status: 503 })],
    ['the worker answers ok:false', async () => new Response(JSON.stringify({ ok: false, reason: 'unavailable' }))],
    ['the worker answers unreadable JSON', async () => new Response('not json')],
  ];

  for (const [name, respond] of failures) {
    it(`answers unavailable when ${name}`, async () => {
      const fetchImpl = jest.fn(respond);
      const res = await handleAdminBookingStatus(request(authed), env({ SIGN_BOOKING_SECRET: SECRET }), {
        verify: async () => OWNER,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ ok: false, state: 'unavailable' });
    });
  }
});
