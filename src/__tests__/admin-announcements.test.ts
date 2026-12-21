/**
 * The site control room against the real announcements handlers: the panel
 * lists roadmap items with their state, publish needs the owner's explicit
 * OK with the draft in view, a second publish of the same piece answers
 * 409, and private `notes`/`refs` never ride the proxy GET back to the
 * browser. The worker Bearer lives in the environment only — the client
 * module carries no token string at all.
 *
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  entriesLineFor,
  publishDisabledFor,
  type AdminAnnouncementsStrings,
} from '../lib/admin-announcements';
import {
  handleAnnounceAction,
  handleListAnnouncements,
  type AdminAnnouncementsDeps,
  type AdminAnnouncementsEnv,
} from '../lib/admin/announcements';
import { isPublishable, stripPrivateItem } from '../lib/admin/announcement-items';

const OWNER = 'owner@univerlab.org';
const TOKEN = 'access-jwt';
const BEARER = 'worker-secret';

const env: AdminAnnouncementsEnv = {
  SIGN_OWNER_EMAILS: OWNER,
  ANNOUNCEMENTS_API_URL: 'https://announcements.test',
  AUTH_TOKEN: BEARER,
};

const deps: AdminAnnouncementsDeps = {
  verify: async (token) => (token === TOKEN ? OWNER : null),
};

function authed(path: string, init?: RequestInit): Request {
  return new Request(`https://univerlab.org${path}`, {
    ...init,
    headers: { ...(init?.headers ?? {}), 'Cf-Access-Jwt-Assertion': TOKEN },
  });
}

function workerJson(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

interface FetchCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
}

/** A stub worker: every call records its URL, method, headers and body;
 *  routes answer from the queue the test installs. */
function stubWorker(routes: Record<string, (call: FetchCall) => Response>) {
  const calls: FetchCall[] = [];
  const fetchImpl = jest.fn(async (url: unknown, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    const call: FetchCall = {
      url: String(url),
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: Object.fromEntries(headers.entries()),
      body: typeof init?.body === 'string' ? init.body : null,
    };
    calls.push(call);
    for (const [prefix, answer] of Object.entries(routes)) {
      if (call.url.startsWith(prefix)) return answer(call);
    }
    throw new Error(`unexpected worker call ${call.method} ${call.url}`);
  });
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch };
}

const item = (overrides: Record<string, unknown> = {}) => ({
  id: 'r1',
  title: 'Ship the roadmap panel',
  state: 'now',
  summary: 'One line.',
  shipped_at: null,
  notes: '## internal\n- Intelligence node `n-7`',
  refs: [{ kind: 'pr', id: '123' }],
  entries: { count: 0, last_date: null, last_id: null },
  ...overrides,
});

describe('panel list', () => {
  it('shows states and the entries roll-up, never notes/refs', async () => {
    const { fetchImpl } = stubWorker({
      'https://announcements.test/roadmap?private=1': () =>
        workerJson({ items: [item(), item({ id: 'r2', state: 'done', entries: { count: 2, last_date: '2026-09-20T00:00:00.000Z', last_id: 'e3' } })] }),
    });
    const res = await handleListAnnouncements(authed('/api/admin-announcements'), env, { ...deps, fetchImpl });
    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain('notes');
    expect(raw).not.toContain('refs');
    expect(raw).not.toContain('internal');
    const body = JSON.parse(raw) as { items: Array<{ state: string; entries: unknown }> };
    expect(body.items.map((i) => i.state)).toEqual(['now', 'done']);
    expect(body.items[1].entries).toEqual({ count: 2, last_date: '2026-09-20T00:00:00.000Z', last_id: 'e3' });
  });

  it('refuses strangers and answers 503 with no worker token configured', async () => {
    const { fetchImpl } = stubWorker({});
    const noToken = await handleListAnnouncements(
      new Request('https://univerlab.org/api/admin-announcements'),
      env,
      { ...deps, fetchImpl }
    );
    expect(noToken.status).toBe(401);
    const stranger = await handleListAnnouncements(authed('/api/admin-announcements'), env, {
      verify: async () => 'intruder@example.com',
      fetchImpl,
    });
    expect(stranger.status).toBe(403);
    const unconfigured = await handleListAnnouncements(authed('/api/admin-announcements'), { ...env, AUTH_TOKEN: '' }, {
      ...deps,
      fetchImpl,
    });
    expect(unconfigured.status).toBe(503);
  });

  it('sends the Bearer from the environment, never from the request', async () => {
    const { calls, fetchImpl } = stubWorker({
      'https://announcements.test/roadmap?private=1': () => workerJson({ items: [] }),
    });
    await handleListAnnouncements(authed('/api/admin-announcements'), env, { ...deps, fetchImpl });
    expect(calls).toHaveLength(1);
    expect(calls[0].headers['authorization']).toBe(`Bearer ${BEARER}`);
  });
});

describe('publish guard', () => {
  const draft = {
    action: 'publish',
    roadmap_id: 'r1',
    title: 'Hello',
    body: 'World',
    title_es: 'Hola',
    body_es: 'Mundo',
    owner_ok: true,
  };

  const linkedAs = (count: number) => ({
    'https://announcements.test/roadmap/r1?private=1': () =>
      workerJson({ item: item({ entries: { count, last_date: count ? '2026-09-20T00:00:00.000Z' : null, last_id: count ? 'e3' : null } }) }),
  });

  it('is blocked without the owner OK, before any worker write', async () => {
    const { calls, fetchImpl } = stubWorker(linkedAs(0));
    const res = await handleAnnounceAction(
      authed('/api/admin-announcements', { method: 'POST', body: JSON.stringify({ ...draft, owner_ok: false }) }),
      env,
      { ...deps, fetchImpl }
    );
    expect(res.status).toBe(403);
    expect(await res.text()).toContain('needs_owner_ok');
    expect(calls).toHaveLength(0);
  });

  it('publishes once, then answers 409 on the second publish', async () => {
    const entry = { id: 'e9', title: 'Hello', roadmap_id: 'r1' };
    const first = stubWorker({
      ...linkedAs(0),
      'https://announcements.test/': () => workerJson(entry, 201),
    });
    const ok = await handleAnnounceAction(
      authed('/api/admin-announcements', { method: 'POST', body: JSON.stringify(draft) }),
      env,
      { ...deps, fetchImpl: first.fetchImpl }
    );
    expect(ok.status).toBe(201);
    const put = first.calls.find((c) => c.method === 'PUT');
    expect(put?.url).toBe('https://announcements.test/');
    expect(put?.headers['authorization']).toBe(`Bearer ${BEARER}`);
    expect(JSON.parse(put?.body ?? '{}')).toMatchObject({ roadmap_id: 'r1', title_es: 'Hola', body_es: 'Mundo' });

    const second = stubWorker(linkedAs(2));
    const again = await handleAnnounceAction(
      authed('/api/admin-announcements', { method: 'POST', body: JSON.stringify(draft) }),
      env,
      { ...deps, fetchImpl: second.fetchImpl }
    );
    expect(again.status).toBe(409);
    expect(await again.text()).toContain('already_published');
    expect(second.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('disables the publish button while an entry links the item', () => {
    expect(isPublishable({ entries: { count: 0, last_date: null, last_id: null } })).toBe(true);
    expect(isPublishable({ entries: { count: 1, last_date: '2026-09-20T00:00:00.000Z', last_id: 'e3' } })).toBe(false);
    expect(publishDisabledFor({ entries: { count: 0, last_date: null, last_id: null } })).toBe(false);
    expect(publishDisabledFor({ entries: { count: 3, last_date: '2026-09-20T00:00:00.000Z', last_id: 'e9' } })).toBe(true);
  });
});

describe('schedule and retract', () => {
  it('schedules by patching state to next', async () => {
    const { calls, fetchImpl } = stubWorker({
      'https://announcements.test/roadmap/r1': () => workerJson(item({ state: 'next' })),
    });
    const res = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'schedule', roadmap_id: 'r1' }),
      }),
      env,
      { ...deps, fetchImpl }
    );
    expect(res.status).toBe(200);
    expect(calls[0].method).toBe('PATCH');
    expect(JSON.parse(calls[0].body ?? '{}')).toEqual({ state: 'next' });
  });

  it('retracts an entry by id, or archives the item when none is named', async () => {
    const entryGone = stubWorker({ 'https://announcements.test/e9': () => workerJson({ ok: true }) });
    const del = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'retract', roadmap_id: 'r1', entry_id: 'e9' }),
      }),
      env,
      { ...deps, fetchImpl: entryGone.fetchImpl }
    );
    expect(del.status).toBe(200);
    expect(entryGone.calls[0].method).toBe('DELETE');

    const archived = stubWorker({
      'https://announcements.test/roadmap/r1': () => workerJson(item({ archived_at: 1758000000000 })),
    });
    const arch = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'retract', roadmap_id: 'r1' }),
      }),
      env,
      { ...deps, fetchImpl: archived.fetchImpl }
    );
    expect(arch.status).toBe(200);
    expect(JSON.parse(archived.calls[0].body ?? '{}')).toEqual({ archived: true });
  });
});

describe('worker failure paths', () => {
  const draft = {
    action: 'publish',
    roadmap_id: 'r1',
    title: 'Hello',
    body: 'World',
    title_es: 'Hola',
    body_es: 'Mundo',
    owner_ok: true,
  };
  const publish = (fetchImpl: typeof fetch) =>
    handleAnnounceAction(
      authed('/api/admin-announcements', { method: 'POST', body: JSON.stringify(draft) }),
      env,
      { ...deps, fetchImpl }
    );
  const linkedAs = (count: number) => ({
    'https://announcements.test/roadmap/r1?private=1': () =>
      workerJson({ item: item({ entries: { count, last_date: null, last_id: null } }) }),
  });

  it('answers 409 when the worker rejects the publish as duplicate', async () => {
    const { fetchImpl } = stubWorker({
      ...linkedAs(0),
      'https://announcements.test/': () => workerJson({ error: 'dup' }, 400),
    });
    const res = await publish(fetchImpl);
    expect(res.status).toBe(409);
    expect(await res.text()).toContain('already_published');
  });

  it('answers 502 when the worker publish fails or is unreachable', async () => {
    const failing = stubWorker({
      ...linkedAs(0),
      'https://announcements.test/': () => workerJson({ error: 'boom' }, 500),
    });
    const failed = await publish(failing.fetchImpl);
    expect(failed.status).toBe(502);
    expect(await failed.text()).toContain('failed');

    const down = stubWorker(linkedAs(0));
    const unreachable = await publish(down.fetchImpl);
    expect(unreachable.status).toBe(502);
    expect(await unreachable.text()).toContain('unavailable');
  });

  it('publishes with a null entry id when the worker answer is not JSON', async () => {
    const odd = stubWorker({
      ...linkedAs(0),
      'https://announcements.test/': () =>
        new Response('not json', { status: 201, headers: { 'Content-Type': 'application/json' } }),
    });
    const res = await publish(odd.fetchImpl);
    expect(res.status).toBe(201);
    expect(JSON.parse(await res.text())).toMatchObject({ entry_id: null });
  });

  it('publishes with a null entry id when the worker answer carries no id', async () => {
    const noid = stubWorker({
      ...linkedAs(0),
      'https://announcements.test/': () => workerJson({ title: 'Hello' }, 201),
    });
    const res = await publish(noid.fetchImpl);
    expect(res.status).toBe(201);
    expect(JSON.parse(await res.text())).toMatchObject({ entry_id: null });
  });

  it('answers 502/404 when the retract delete fails, misses, or is unreachable', async () => {
    const failing = stubWorker({ 'https://announcements.test/e9': () => workerJson({}, 500) });
    const failed = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'retract', roadmap_id: 'r1', entry_id: 'e9' }),
      }),
      env,
      { ...deps, fetchImpl: failing.fetchImpl }
    );
    expect(failed.status).toBe(502);

    const missing = stubWorker({ 'https://announcements.test/e9': () => workerJson({}, 404) });
    const gone = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'retract', roadmap_id: 'r1', entry_id: 'e9' }),
      }),
      env,
      { ...deps, fetchImpl: missing.fetchImpl }
    );
    expect(gone.status).toBe(404);

    const down = stubWorker({});
    const unreachable = await handleAnnounceAction(
      authed('/api/admin-announcements', {
        method: 'POST',
        body: JSON.stringify({ action: 'retract', roadmap_id: 'r1', entry_id: 'e9' }),
      }),
      env,
      { ...deps, fetchImpl: down.fetchImpl }
    );
    expect(unreachable.status).toBe(502);
  });

  it('answers 502/404 when the archive patch fails, misses, or is unreachable', async () => {
    const call = (fetchImpl: typeof fetch) =>
      handleAnnounceAction(
        authed('/api/admin-announcements', {
          method: 'POST',
          body: JSON.stringify({ action: 'retract', roadmap_id: 'r1' }),
        }),
        env,
        { ...deps, fetchImpl }
      );
    const failing = stubWorker({ 'https://announcements.test/roadmap/r1': () => workerJson({}, 500) });
    expect((await call(failing.fetchImpl)).status).toBe(502);
    const missing = stubWorker({ 'https://announcements.test/roadmap/r1': () => workerJson({}, 404) });
    expect((await call(missing.fetchImpl)).status).toBe(404);
    const down = stubWorker({});
    expect((await call(down.fetchImpl)).status).toBe(502);
  });
});

describe('client bundle and entries line', () => {
  it('carries no worker token string', () => {
    const source = readFileSync(resolve(__dirname, '../lib/admin-announcements.ts'), 'utf8');
    expect(source).not.toMatch(/AUTH_TOKEN/i);
    expect(source).not.toMatch(/Bearer /);
    // The token lives in the server handler only: the client imports the
    // token-free shapes module, never the handler that reads the env.
    expect(source).not.toContain('admin/announcements');
    expect(source).toContain('admin/announcement-items');
  });

  it('strips private columns even from a poisoned row', () => {
    const stripped = stripPrivateItem(item());
    expect(stripped).not.toHaveProperty('notes');
    expect(stripped).not.toHaveProperty('refs');
    expect(stripped).toEqual({
      id: 'r1',
      title: 'Ship the roadmap panel',
      state: 'now',
      summary: 'One line.',
      entries: { count: 0, last_date: null, last_id: null },
    });
  });

  it('renders the entries roll-up in both languages', () => {
    const linked = { entries: { count: 2, last_date: '2026-09-20T00:00:00.000Z', last_id: 'e3' } };
    expect(entriesLineFor('{n} entries · last {date}', linked)).toBe('2 entries · last 2026-09-20T00:00:00.000Z');
    expect(entriesLineFor('{n} entradas · última {date}', linked)).toBe('2 entradas · última 2026-09-20T00:00:00.000Z');
  });

  it('uses the page strings interface without inventing its own copy', () => {
    const strings: AdminAnnouncementsStrings = {
      announcementsEmpty: '',
      thTitle: '',
      thState: '',
      thEntries: '',
      thActions: '',
      entriesLine: '',
      schedule: '',
      publishAnn: '',
      retract: '',
      confirmRetract: '',
      ownerOkLabel: '',
      draftTitle: '',
      draftBody: '',
      needsOwnerOk: '',
      alreadyPublished: '',
      publishedOk: '',
      scheduledOk: '',
      retractedOk: '',
      loadError: '',
      actionNetwork: '',
      actionFailed: '',
      actionMissing: '',
    };
    expect(Object.keys(strings)).toHaveLength(22);
  });
});
