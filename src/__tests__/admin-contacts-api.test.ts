/** @jest-environment node */
// The Pages door behind the WhatsApp contacts view: owner-only, it proxies
// the worker's /internal/contacts list (GET) and /internal/contacts/trail
// (POST) behind the shared WA_CONTACTS_SECRET. A missing secret or worker
// origin answers `unconfigured`; an unreachable or refusing worker answers
// `unavailable` — never an empty list. The trail carries the phone in the
// POST body, never the URL, and rejects a missing phone before any fetch.
// Every answer carries `no-store`: contacts are never cached.
import {
  handleAdminContactTrail,
  handleAdminContactsList,
  type ContactsEnv,
} from '../lib/admin/contacts';

const OWNER = 'owner@univerlab.org';
const SECRET = 'contacts-secret';
const ORIGIN = 'https://wa.example';

function env(extra: Partial<ContactsEnv> = {}): ContactsEnv {
  return {
    SIGN_OWNER_EMAILS: OWNER,
    ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
    ACCESS_AUD: 'aud',
    WA_CONTACTS_SECRET: SECRET,
    WA_API_URL: ORIGIN,
    ...extra,
  };
}

function authed(url: string, init?: RequestInit): Request {
  return new Request(url, { ...init, headers: { ...init?.headers, 'Cf-Access-Jwt-Assertion': 'owner-jwt' } });
}

const verifyOwner = jest.fn(async () => OWNER);

function workerReturning(value: unknown, status = 200): jest.Mock {
  return jest.fn(async () => new Response(JSON.stringify(value), { status }));
}

const ROW = {
  phone: '573001112222',
  name: 'Ada',
  lang: 'es',
  origin: 'direct',
  first_at: 1000,
  last_at: 2000,
  stage: 'booking_started',
  last_action: 'reason',
  last_action_at: 2000,
  news_status: 'granted',
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('owner gate', () => {
  it('refuses list and trail without an Access token', async () => {
    const verify = jest.fn(async () => OWNER);
    const list = await handleAdminContactsList(new Request('https://univerlab.org/api/admin-contacts'), env(), {
      verify,
    });
    expect(list.status).toBe(401);
    expect(verify).not.toHaveBeenCalled();
    const trail = await handleAdminContactTrail(new Request('https://univerlab.org/api/admin-contacts'), env(), {
      verify,
    });
    expect(trail.status).toBe(401);
  });

  it('refuses an authenticated caller who is not the owner', async () => {
    const list = await handleAdminContactsList(authed('https://univerlab.org/api/admin-contacts'), env({ SIGN_OWNER_EMAILS: 'stranger@example.com' }), {
      verify: verifyOwner,
    });
    expect(list.status).toBe(403);
    const trail = await handleAdminContactTrail(
      authed('https://univerlab.org/api/admin-contacts', { method: 'POST', body: JSON.stringify({ phone: 'p1' }) }),
      env({ SIGN_OWNER_EMAILS: 'stranger@example.com' }),
      { verify: verifyOwner },
    );
    expect(trail.status).toBe(403);
  });

  it('answers unconfigured without a secret or origin and never calls the worker', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    for (const missing of [{ WA_CONTACTS_SECRET: '' }, { WA_API_URL: '' }, { WA_CONTACTS_SECRET: '', WA_API_URL: '' }]) {
      const list = await handleAdminContactsList(authed('https://univerlab.org/api/admin-contacts'), env(missing), {
        verify: verifyOwner,
        fetchImpl,
      });
      expect(list.status).toBe(200);
      expect(await list.json()).toEqual({ ok: false, state: 'unconfigured' });
      const trail = await handleAdminContactTrail(
        authed('https://univerlab.org/api/admin-contacts', { method: 'POST', body: JSON.stringify({ phone: 'p1' }) }),
        env(missing),
        { verify: verifyOwner, fetchImpl },
      );
      expect(trail.status).toBe(200);
      expect(await trail.json()).toEqual({ ok: false, state: 'unconfigured' });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('contact list', () => {
  it('forwards the worker filters and passes the page through with no-store', async () => {
    const fetchImpl = workerReturning({ ok: true, contacts: [ROW], nextCursor: '1' });
    const res = await handleAdminContactsList(
      authed('https://univerlab.org/api/admin-contacts?permission=granted&stage=booking_started&limit=10'),
      env(),
      { verify: verifyOwner, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, contacts: [ROW], nextCursor: '1' });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/internal/contacts?');
    expect(url).toContain('permission=granted');
    expect(url).toContain('stage=booking_started');
    expect(url).not.toContain('573001112222');
    expect((init.headers as Record<string, string>)['Authorization']).toBe(`Bearer ${SECRET}`);
  });

  it('answers unavailable when the worker refuses, misbehaves or is down', async () => {
    const cases: Array<{ name: string; fetchImpl: jest.Mock }> = [
      { name: 'worker 500', fetchImpl: workerReturning({ ok: false }, 500) },
      { name: 'worker non-ok', fetchImpl: workerReturning({ ok: true, contacts: 'nope', nextCursor: null }) },
      { name: 'worker garbage', fetchImpl: workerReturning([ROW]) },
      {
        name: 'transport failure',
        fetchImpl: jest.fn(async () => {
          throw new Error('down');
        }),
      },
      {
        name: 'unreadable body',
        fetchImpl: jest.fn(async () => ({ ok: true, status: 200, json: async () => { throw new Error('nope'); } })),
      },
    ];
    for (const { fetchImpl } of cases) {
      const res = await handleAdminContactsList(authed('https://univerlab.org/api/admin-contacts'), env(), {
        verify: verifyOwner,
        fetchImpl: fetchImpl as unknown as typeof fetch,
      });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ ok: false, state: 'unavailable' });
    }
  });
});

describe('contact trail', () => {
  it('rejects a missing, empty or unreadable phone before any fetch', async () => {
    const fetchImpl = jest.fn() as unknown as typeof fetch;
    for (const body of [JSON.stringify({}), JSON.stringify({ phone: '' }), JSON.stringify({ phone: '   ' }), 'nope']) {
      const res = await handleAdminContactTrail(
        authed('https://univerlab.org/api/admin-contacts', { method: 'POST', body }),
        env(),
        { verify: verifyOwner, fetchImpl },
      );
      expect(res.status).toBe(400);
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('keeps the phone in the POST body and passes the ordered trail through', async () => {
    const events = [
      { id: 1, action: 'reason', detail: null, at: 1000 },
      { id: 2, action: 'slot_held', detail: 'morning', at: 2000 },
    ];
    const fetchImpl = workerReturning({ ok: true, contact: ROW, events });
    const res = await handleAdminContactTrail(
      authed('https://univerlab.org/api/admin-contacts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: '573001112222' }),
      }),
      env(),
      { verify: verifyOwner, fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ ok: true, contact: ROW, events });
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ORIGIN}/internal/contacts/trail`);
    expect(url).not.toContain('573001112222');
    expect(JSON.parse(String(init.body))).toEqual({ phone: '573001112222' });
  });

  it('maps an unknown contact to 404 and a refusing worker to unavailable', async () => {
    const missing = await handleAdminContactTrail(
      authed('https://univerlab.org/api/admin-contacts', { method: 'POST', body: JSON.stringify({ phone: 'p9' }) }),
      env(),
      { verify: verifyOwner, fetchImpl: workerReturning({ ok: false }, 404) as unknown as typeof fetch },
    );
    expect(missing.status).toBe(404);
    const down = await handleAdminContactTrail(
      authed('https://univerlab.org/api/admin-contacts', { method: 'POST', body: JSON.stringify({ phone: 'p9' }) }),
      env(),
      { verify: verifyOwner, fetchImpl: workerReturning({ ok: false }, 500) as unknown as typeof fetch },
    );
    expect(down.status).toBe(502);
    expect(await down.json()).toEqual({ ok: false, state: 'unavailable' });
  });
});
