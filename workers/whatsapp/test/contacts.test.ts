/** @jest-environment node */
jest.mock(
  'cloudflare:workers',
  () => ({
    DurableObject: class {
      ctx: unknown;
      env: unknown;
      constructor(ctx: unknown, env: unknown) {
        this.ctx = ctx;
        this.env = env;
      }
    },
  }),
  { virtual: true }
);

import {
  contactsAuthOk,
  ensureContactsSchema,
  eraseContact,
  getContact,
  getContactTrail,
  handleContactsList,
  handleContactTrail,
  isNewsStatus,
  listContacts,
  nextContactPurgeAt,
  purgeExpiredContacts,
  recordContactEvent,
  setNewsState,
  upsertContact,
} from '../src/contacts';
import { retentionDeadline } from '../src/erase';
import { NEWS_ASK } from '../src/news';
import { Operator } from '../src/operator';

const NOW = Date.UTC(2026, 5, 15, 17, 0, 0);
const OLD = Date.UTC(2025, 0, 1, 12, 0, 0);

function makeSql() {
  const contacts = new Map<string, Record<string, unknown>>();
  const events: Array<{ id: number; phone: string; action: string; detail: string | null; at: number }> = [];
  let nextId = 1;
  const sql = {
    contacts,
    events,
    exec: jest.fn((query: string, ...params: unknown[]) => {
      const q = query.trimStart();
      if (q.startsWith('CREATE TABLE') || q.startsWith('CREATE INDEX')) return { toArray: () => [] };
      if (q.startsWith('DROP TABLE') || q.startsWith('ALTER TABLE')) return { toArray: () => [] };
      if (q.startsWith('UPDATE promo') || q.startsWith('INSERT INTO promo')) return { toArray: () => [] };
      if (q.startsWith('DELETE FROM conversations')) return { toArray: () => [] };
      if (q.startsWith('SELECT value FROM guard')) return { toArray: () => [] };
      if (q.startsWith('INSERT INTO guard')) return { toArray: () => [] };
      if (q.startsWith('DELETE FROM guard')) return { toArray: () => [] };
      if (q.startsWith("SELECT MIN(COALESCE(updated_at, created_at))")) return { toArray: () => [] };
      if (q.startsWith('SELECT name FROM conversations')) return { toArray: () => [] };
      if (query === 'SELECT name FROM conversations') return { toArray: () => [] };
      if (q.startsWith('SELECT * FROM contacts WHERE phone = ? LIMIT 1')) {
        const row = contacts.get(String(params[0]));
        return { toArray: () => (row ? [{ ...row }] : []) };
      }
      if (q.startsWith('SELECT * FROM contacts')) {
        return { toArray: () => [...contacts.values()].map((r) => ({ ...r })) };
      }
      if (q.startsWith('SELECT phone, last_at, news_status FROM contacts')) {
        return {
          toArray: () => [...contacts.values()].map((r) => ({ phone: r.phone, last_at: r.last_at, news_status: r.news_status })),
        };
      }
      if (q.startsWith('SELECT last_at, news_status FROM contacts')) {
        return { toArray: () => [...contacts.values()].map((r) => ({ last_at: r.last_at, news_status: r.news_status })) };
      }
      if (q.startsWith('INSERT INTO contacts')) {
        const [phone, name, lang, origin, first_at, last_at, stage, last_action, last_action_at] = params;
        contacts.set(String(phone), {
          phone: String(phone),
          name,
          lang,
          origin,
          first_at,
          last_at,
          stage,
          last_action,
          last_action_at,
          news_status: 'none',
          news_asked_at: null,
          news_decided_at: null,
          news_wording: null,
          news_lang: null,
        });
        return { toArray: () => [] };
      }
      if (q.startsWith('UPDATE contacts SET name = ?')) {
        const [name, lang, origin, last_at, stage, last_action, last_action_at, phone] = params;
        const row = contacts.get(String(phone));
        if (row) Object.assign(row, { name, lang, origin, last_at, stage, last_action, last_action_at });
        return { toArray: () => [] };
      }
      if (q.startsWith('UPDATE contacts SET news_status = ?')) {
        const [news_status, news_asked_at, news_decided_at, news_wording, news_lang, last_at, phone] = params;
        const row = contacts.get(String(phone));
        if (row) Object.assign(row, { news_status, news_asked_at, news_decided_at, news_wording, news_lang, last_at });
        return { toArray: () => [] };
      }
      if (q.startsWith('UPDATE contacts SET last_action = ?')) {
        const [last_action, last_action_at, last_at, phone] = params;
        const row = contacts.get(String(phone));
        if (row) Object.assign(row, { last_action, last_action_at, last_at });
        return { toArray: () => [] };
      }
      if (q.startsWith('INSERT INTO contact_events')) {
        const [phone, action, detail, at] = params;
        events.push({ id: nextId++, phone: String(phone), action: String(action), detail: (detail as string | null) ?? null, at: Number(at) });
        return { toArray: () => [] };
      }
      if (q.startsWith('DELETE FROM contact_events WHERE phone = ?')) {
        const phone = String(params[0]);
        for (let i = events.length - 1; i >= 0; i--) if (events[i].phone === phone) events.splice(i, 1);
        return { toArray: () => [] };
      }
      if (q.startsWith('DELETE FROM contacts WHERE phone = ?')) {
        contacts.delete(String(params[0]));
        return { toArray: () => [] };
      }
      if (q.startsWith('SELECT id, phone, action, detail, at FROM contact_events WHERE phone = ?')) {
        const phone = String(params[0]);
        return {
          toArray: () => events.filter((e) => e.phone === phone).sort((a, b) => a.at - b.at || a.id - b.id),
        };
      }
      throw new Error('unhandled query: ' + query.slice(0, 80));
    }),
  };
  return sql;
}

test('the first message creates the record and later ones refresh it', () => {
  const sql = makeSql();
  ensureContactsSchema(sql as never);
  upsertContact(sql as never, { phone: '573001112222', name: 'Ada', lang: 'es', origin: 'gift', at: OLD, stage: 'first_contact' });
  const created = getContact(sql as never, '573001112222');
  expect(created).toMatchObject({ phone: '573001112222', name: 'Ada', lang: 'es', origin: 'gift', first_at: OLD, last_at: OLD, stage: 'first_contact', news_status: 'none' });
  // People who wrote before the list existed enter it on their next message.
  upsertContact(sql as never, { phone: '573001112222', name: 'Ada L', lang: 'es', origin: 'direct', at: NOW });
  const refreshed = getContact(sql as never, '573001112222');
  expect(refreshed).toMatchObject({ name: 'Ada L', first_at: OLD, last_at: NOW });
  // The origin keeps the first non-direct code.
  expect(refreshed!.origin).toBe('gift');
});

test('the trail keeps action codes and dates, never message text', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: '573001112222', name: '', lang: 'es', origin: 'direct', at: OLD });
  recordContactEvent(sql as never, '573001112222', 'first_contact', OLD, 'direct');
  recordContactEvent(sql as never, '573001112222', 'reason', OLD + 1, 'question');
  recordContactEvent(sql as never, '573001112222', 'booking_confirmed', NOW);
  const trail = getContactTrail(sql as never, '573001112222');
  expect(trail!.events.map((e) => e.action)).toEqual(['first_contact', 'reason', 'booking_confirmed']);
  expect(JSON.stringify(trail)).not.toContain('hola mundo secreto');
  const contact = getContact(sql as never, '573001112222');
  expect(contact!.last_action).toBe('booking_confirmed');
  expect(contact!.last_action_at).toBe(NOW);
});

test('no answer means no permission: only granted survives the purge', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: 'a', name: '', lang: 'es', origin: 'direct', at: OLD });
  upsertContact(sql as never, { phone: 'b', name: '', lang: 'es', origin: 'direct', at: OLD });
  setNewsState(sql as never, 'b', { status: 'asked', askedAt: OLD, at: OLD });
  upsertContact(sql as never, { phone: 'c', name: '', lang: 'es', origin: 'direct', at: OLD });
  setNewsState(sql as never, 'c', { status: 'declined', decidedAt: OLD, lang: 'es', at: OLD });
  upsertContact(sql as never, { phone: 'd', name: '', lang: 'es', origin: 'direct', at: OLD });
  setNewsState(sql as never, 'd', { status: 'granted', decidedAt: OLD, wording: NEWS_ASK.es, lang: 'es', at: OLD });
  upsertContact(sql as never, { phone: 'e', name: '', lang: 'es', origin: 'direct', at: NOW });
  expect(retentionDeadline(OLD)).toBeLessThan(NOW);
  expect(purgeExpiredContacts(sql as never, NOW)).toBe(3);
  expect(getContact(sql as never, 'a')).toBeNull();
  expect(getContact(sql as never, 'b')).toBeNull();
  expect(getContact(sql as never, 'c')).toBeNull();
  expect(getContact(sql as never, 'd')).not.toBeNull();
  expect(getContact(sql as never, 'e')).not.toBeNull();
  expect(nextContactPurgeAt(sql as never, NOW)).toBe(retentionDeadline(NOW));
});

test('after withdrawing, the six months from the last message apply again', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: 'w', name: '', lang: 'es', origin: 'direct', at: OLD });
  setNewsState(sql as never, 'w', { status: 'asked', askedAt: OLD, lang: 'es', at: OLD });
  setNewsState(sql as never, 'w', { status: 'granted', decidedAt: OLD + 1000, wording: NEWS_ASK.es, lang: 'es', at: OLD + 1000 });
  const granted = getContact(sql as never, 'w')!;
  // Full accepted wording (including SIN NOTICIAS) and asked timestamp must survive.
  expect(granted.news_wording).toBe(NEWS_ASK.es);
  expect(granted.news_wording).toContain('SIN NOTICIAS');
  expect(granted.news_asked_at).toBe(OLD);
  expect(purgeExpiredContacts(sql as never, NOW)).toBe(0);
  setNewsState(sql as never, 'w', { status: 'withdrawn', decidedAt: NOW, lang: 'es', at: NOW });
  const withdrawn = getContact(sql as never, 'w')!;
  expect(withdrawn).toMatchObject({ news_status: 'withdrawn', news_asked_at: OLD, news_wording: NEWS_ASK.es });
  // Out-of-order timestamp never pulls last_at backwards.
  setNewsState(sql as never, 'w', { status: 'withdrawn', decidedAt: OLD, lang: 'es', at: OLD });
  expect(getContact(sql as never, 'w')!.last_at).toBe(NOW);
  expect(purgeExpiredContacts(sql as never, retentionDeadline(withdrawn.last_at))).toBe(1);
  expect(getContact(sql as never, 'w')).toBeNull();
});

test('asking never replaces a decision already stored', () => {
  const sql = makeSql();
  expect(isNewsStatus('granted')).toBe(true);
  expect(isNewsStatus('maybe')).toBe(false);
  expect(isNewsStatus(null)).toBe(false);
  for (const status of ['asked', 'granted', 'declined', 'withdrawn'] as const) {
    const phone = 's-' + status;
    upsertContact(sql as never, { phone, name: '', lang: 'es', origin: 'direct', at: OLD });
    setNewsState(sql as never, phone, { status, decidedAt: OLD, wording: NEWS_ASK.es, lang: 'es', at: OLD });
    const before = getContact(sql as never, phone)!;
    setNewsState(sql as never, phone, { status: 'asked', askedAt: NOW, lang: 'en', at: NOW });
    const after = getContact(sql as never, phone)!;
    expect(after).toMatchObject({
      news_status: status,
      news_asked_at: before.news_asked_at,
      news_decided_at: before.news_decided_at,
      news_wording: before.news_wording,
      news_lang: before.news_lang,
      last_at: before.last_at,
    });
  }
  // A first ask on a new contact still records.
  upsertContact(sql as never, { phone: 'fresh', name: '', lang: 'es', origin: 'direct', at: OLD });
  setNewsState(sql as never, 'fresh', { status: 'asked', askedAt: OLD, lang: 'es', at: OLD });
  expect(getContact(sql as never, 'fresh')!.news_status).toBe('asked');
});

test('english consent wording is stored in full without truncating STOP NEWS', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: 'en1', name: 'Grace', lang: 'en', origin: 'direct', at: NOW });
  setNewsState(sql as never, 'en1', { status: 'granted', decidedAt: NOW, wording: NEWS_ASK.en, lang: 'en', at: NOW });
  const row = getContact(sql as never, 'en1')!;
  expect(row.news_wording).toBe(NEWS_ASK.en);
  expect(row.news_wording).toContain('STOP NEWS');
});

test('"borrar mis datos" deletes the contact and its trail together', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: 'x', name: 'Ada', lang: 'es', origin: 'direct', at: NOW });
  recordContactEvent(sql as never, 'x', 'reason', NOW, 'question');
  expect(getContactTrail(sql as never, 'x')!.events).toHaveLength(1);
  eraseContact(sql as never, 'x');
  expect(getContact(sql as never, 'x')).toBeNull();
  expect(getContactTrail(sql as never, 'x')).toBeNull();
  expect(sql.events).toHaveLength(0);
});

test('listing filters by permission and stage and pages forward', () => {
  const sql = makeSql();
  upsertContact(sql as never, { phone: 'p1', name: '', lang: 'es', origin: 'direct', at: OLD, stage: 'first_contact' });
  upsertContact(sql as never, { phone: 'p2', name: '', lang: 'en', origin: 'direct', at: OLD + 1, stage: 'booking_started' });
  setNewsState(sql as never, 'p2', { status: 'granted', decidedAt: OLD + 1, wording: NEWS_ASK.en, lang: 'en', at: OLD + 1 });
  upsertContact(sql as never, { phone: 'p3', name: '', lang: 'es', origin: 'direct', at: OLD + 2, stage: 'booking_started' });
  const granted = listContacts(sql as never, { permission: 'granted' });
  expect(granted.contacts.map((c) => c.phone)).toEqual(['p2']);
  expect(granted.nextCursor).toBeNull();
  const booking = listContacts(sql as never, { stage: 'booking_started' });
  expect(booking.contacts.map((c) => c.phone)).toEqual(['p3', 'p2']);
  const first = listContacts(sql as never, { limit: 2 });
  expect(first.contacts).toHaveLength(2);
  expect(first.nextCursor).toBe('2');
  const second = listContacts(sql as never, { limit: 2, cursor: first.nextCursor });
  expect(second.contacts.map((c) => c.phone)).toEqual(['p1']);
  expect(second.nextCursor).toBeNull();
});

test('the list and the trail answer 401 without valid credentials', async () => {
  const deniedList = await handleContactsList(new Request('https://agent/internal/contacts'), { WA_CONTACTS_SECRET: 's3cret' } as never);
  expect(deniedList.status).toBe(401);
  const deniedTrail = await handleContactTrail(
    new Request('https://agent/internal/contacts/trail', { method: 'POST', body: JSON.stringify({ phone: 'p1' }) }),
    { WA_CONTACTS_SECRET: 's3cret' } as never
  );
  expect(deniedTrail.status).toBe(401);
  const unset = await handleContactsList(new Request('https://agent/internal/contacts', { headers: { Authorization: 'Bearer s3cret' } }), {} as never);
  expect(unset.status).toBe(401);
});

test('the list forwards filters and the trail keeps the phone in the body', async () => {
  const seen: Array<{ url: string; body: Record<string, unknown> }> = [];
  const ns = {
    idFromName: (name: string) => name,
    get: (_id: string) => ({
      fetch: async (req: Request) => {
        seen.push({ url: req.url, body: (await req.json()) as Record<string, unknown> });
        return Response.json({ ok: true, contacts: [], nextCursor: null });
      },
    }),
  };
  const env = { WA_CONTACTS_SECRET: 's3cret', REGISTRY: ns } as never;
  const auth = { Authorization: 'Bearer s3cret' };
  const list = await handleContactsList(new Request('https://agent/internal/contacts?permission=granted&limit=10', { headers: auth }), env);
  expect(list.status).toBe(200);
  expect(seen[0].body).toMatchObject({ action: 'contactsList', permission: 'granted', limit: '10' });
  expect(seen[0].url).not.toContain('573001112222');
  const trail = await handleContactTrail(
    new Request('https://agent/internal/contacts/trail', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '573001112222' }) }),
    env
  );
  expect(trail.status).toBe(200);
  expect(seen[1].body).toEqual({ action: 'contactTrail', phone: '573001112222' });
  expect(seen[1].url).not.toContain('573001112222');
  const bad = await handleContactTrail(
    new Request('https://agent/internal/contacts/trail', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: '' }) }),
    env
  );
  expect(bad.status).toBe(400);
});

function operatorCtx(sql: ReturnType<typeof makeSql>) {
  return {
    storage: {
      sql,
      setAlarm: jest.fn(async () => {}),
      deleteAlarm: jest.fn(async () => {}),
    },
    blockConcurrencyWhile: (fn: () => unknown) => {
      fn();
    },
  } as never;
}

test('the operator answers the contact actions, arms the purge alarm and purges on its alarm', async () => {
  const sql = makeSql();
  const ctx = operatorCtx(sql) as { storage: { setAlarm: jest.Mock; deleteAlarm: jest.Mock } };
  const op = new Operator(ctx as never, { OPERATOR_PHONE: '+57 300 999 8888' } as never);
  const call = (body: unknown) =>
    op.fetch(new Request('https://operator/call', { method: 'POST', body: JSON.stringify(body) }));
  const upsert = await call({ action: 'contactUpsert', phone: '573001112222', name: 'Ada', lang: 'es', origin: 'gift', at: OLD });
  expect(upsert.status).toBe(200);
  expect(ctx.storage.setAlarm).toHaveBeenCalledWith(retentionDeadline(OLD));
  const listed = await call({ action: 'contactsList' });
  expect(await listed.json()).toMatchObject({ ok: true, contacts: [{ phone: '573001112222', origin: 'gift' }] });
  const emptyLimit = await call({ action: 'contactsList', limit: '' });
  expect(emptyLimit.status).toBe(200);
  const trail = await call({ action: 'contactTrail', phone: '573001112222' });
  expect(await trail.json()).toMatchObject({ ok: true, contact: { phone: '573001112222' }, events: [] });
  const missing = await call({ action: 'contactTrail', phone: 'unknown' });
  expect(missing.status).toBe(404);
  const bad = await call({ action: 'contactSetNews', phone: '573001112222', status: 'maybe' });
  expect(bad.status).toBe(400);
  await call({ action: 'contactEvent', phone: '573001112222', eventAction: 'reason', at: OLD, detail: 'question' });
  await call({ action: 'contactSetNews', phone: '573001112222', status: 'asked', askedAt: OLD, at: OLD });
  await op.alarm();
  expect(getContact(sql as never, '573001112222')).toBeNull();
});

test('the operator reads one contact news status without the trail', async () => {
  const sql = makeSql();
  const ctx = operatorCtx(sql);
  const op = new Operator(ctx as never, { OPERATOR_PHONE: '+57 300 999 8888' } as never);
  const call = (body: unknown) =>
    op.fetch(new Request('https://operator/call', { method: 'POST', body: JSON.stringify(body) }));
  // Unknown phones read as none, never as an error.
  const unknown = await call({ action: 'contactNewsStatus', phone: '573009999999' });
  expect(unknown.status).toBe(200);
  expect(await unknown.json()).toEqual({ ok: true, newsStatus: 'none' });
  await call({ action: 'contactUpsert', phone: '573001112222', name: 'Ada', lang: 'es', origin: 'direct', at: OLD });
  await call({ action: 'contactSetNews', phone: '573001112222', status: 'granted', decidedAt: OLD, wording: NEWS_ASK.es, lang: 'es', at: OLD });
  const stored = await call({ action: 'contactNewsStatus', phone: '573001112222' });
  expect(await stored.json()).toEqual({ ok: true, newsStatus: 'granted' });
  // Phones travel trimmed: blank is a bad request.
  const blank = await call({ action: 'contactNewsStatus', phone: '   ' });
  expect(blank.status).toBe(400);
  const missing = await call({ action: 'contactNewsStatus' });
  expect(missing.status).toBe(400);
});

test('a broken contact store answers the news status read with a 500', async () => {
  const broken = {
    exec: jest.fn((query: string, ..._params: unknown[]) => {
      if (query.trimStart().startsWith('SELECT * FROM contacts WHERE phone')) throw new Error('disk gone');
      return { toArray: () => [] };
    }),
  };
  const ctx = {
    storage: { sql: broken, setAlarm: jest.fn(async () => {}), deleteAlarm: jest.fn(async () => {}) },
    blockConcurrencyWhile: (fn: () => unknown) => {
      fn();
    },
  } as never;
  const op = new Operator(ctx as never, { OPERATOR_PHONE: '+57 300 999 8888' } as never);
  const res = await op.fetch(
    new Request('https://operator/call', { method: 'POST', body: JSON.stringify({ action: 'contactNewsStatus', phone: '573001112222' }) })
  );
  expect(res.status).toBe(500);
  expect(await res.json()).toEqual({ ok: false });
});

test('contactsAuthOk refuses everything but the exact bearer', () => {
  const env = { WA_CONTACTS_SECRET: 's3cret' };
  const req = (authorization?: string) =>
    new Request('https://agent/internal/contacts', authorization ? { headers: { Authorization: authorization } } : undefined);
  expect(contactsAuthOk(req('Bearer s3cret'), env)).toBe(true);
  expect(contactsAuthOk(req('Bearer wrong'), env)).toBe(false);
  expect(contactsAuthOk(req(), env)).toBe(false);
  expect(contactsAuthOk(req('Bearer s3cret'), {})).toBe(false);
});
