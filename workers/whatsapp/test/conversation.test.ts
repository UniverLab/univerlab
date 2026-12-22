/** @jest-environment node */
import type { Inbound } from '../src/meta';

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

jest.mock('../src/meta', () => {
  const actual = jest.requireActual('../src/meta') as Record<string, unknown>;
  return {
    ...actual,
    sendText: jest.fn(async () => true),
    sendMedia: jest.fn(async () => true),
    markRead: jest.fn(async () => true),
  };
});

jest.mock('../src/brain', () => ({
  answer: jest.fn(),
  runModel: jest.fn(),
  FALLBACK: { es: 'fallback', en: 'fallback' },
  modelConfig: () => ({}),
}));

jest.mock('../src/audio', () => ({
  transcribe: jest.fn(),
  voiceConfig: jest.fn(() => ({ model: 'voice-model', options: {}, maxSeconds: 180 })),
  VOICE_HANDOFF: {
    es: 'No pude escuchar tu nota de voz. Una persona del laboratorio la escuchará y te responde pronto.',
    en: 'I could not listen to your voice note. Someone at the lab will listen to it and reply soon.',
  },
  DEFAULT_VOICE_MODEL: '@cf/openai/whisper',
  DEFAULT_VOICE_MAX_SECONDS: 180,
}));

jest.mock('../src/intake', () => ({
  intake: jest.fn(),
  brief: jest.fn(),
  formatBrief: jest.fn(() => ''),
  CONFIRM_SLOT: { es: 'confirm', en: 'confirm' },
  INTAKE_ASK: { es: 'ask', en: 'ask' },
  INTAKE_FOLLOWUP: { es: 'followup', en: 'followup' },
  normalizeService: jest.fn((raw: string) => {
    const s = raw.trim().toLowerCase().replace(/[_\s]+/g, '-');
    if (s === 'first-call') return 'first-call';
    if (s === 'consultation') return 'consultation';
    return 'other';
  }),
  SERVICE_LABEL: {
    es: { 'first-call': 'Primera llamada', consultation: 'Consultoría' },
    en: { 'first-call': 'First call', consultation: 'Consultation' },
  },
}));

jest.mock('../src/proof', () => {
  const actual = jest.requireActual('../src/proof') as Record<string, unknown>;
  return { ...actual, readProof: jest.fn(), forwardUnread: jest.fn() };
});

jest.mock('../src/schedule', () => {
  const actual = jest.requireActual('../src/schedule') as Record<string, unknown>;
  return {
    bookingConfig: jest.fn(() => ({
      windows: [
        [7, 8],
        [15, 19],
      ],
      marginMin: 15,
      maxPerDay: 3,
      noticeHours: 12,
      horizonDays: 14,
    })),
    freeSlots: jest.fn(() => []),
    formatSlot: jest.fn((iso: string) => iso),
    bogotaDateKey: jest.fn(() => '2026-11-09'),
    // The quiet-hours module needs the real pure time functions.
    bogotaParts: actual.bogotaParts,
    bogotaToUtcMs: actual.bogotaToUtcMs,
    colombiaHolidays: actual.colombiaHolidays,
  };
});

jest.mock('../src/reservations', () => {
  const actual = jest.requireActual('../src/reservations') as Record<string, unknown>;
  return { ...actual, calendarCall: jest.fn() };
});

jest.mock('../src/booking', () => {
  const actual = jest.requireActual('../src/booking') as Record<string, unknown>;
  return { ...actual, decide: jest.fn() };
});

jest.mock('../src/reasons', () => {
  const actual = jest.requireActual('../src/reasons') as Record<string, unknown>;
  return { ...actual, classify: jest.fn() };
});

jest.mock('../src/topic', () => ({
  checkTopic: jest.fn(async () => 'answer'),
}));

jest.mock('../src/daybook', () => {
  const actual = jest.requireActual('../src/daybook') as Record<string, unknown>;
  // The digest already went out by default, so booking notes keep their
  // immediate line; one test pins the later-day wait with a single false.
  return { ...actual, sameDayAfterBookingDigest: jest.fn(async () => true) };
});

// The slots benefit is exercised end to end with a catalogue entry that
// lives only in this mock, never in the production catalogue.
jest.mock('../src/promo', () => {
  const actual = jest.requireActual('../src/promo') as Record<string, unknown>;
  const texts = {
    main: (slot: number) => 'test ganado N.º ' + slot + '/2.',
    already: 'test already',
    full: 'test full',
    retry: 'test retry',
    early: 'test early',
    ended: 'test ended',
  };
  const testDef = {
    code: 'TESTSLOTS',
    openMs: Date.UTC(2026, 0, 1, 5),
    endMs: Date.UTC(2027, 0, 1, 5),
    kind: 'slots',
    slotsN: 2,
    texts: { es: texts, en: texts },
  };
  return { ...actual, PROMO_CATALOGUE: [testDef, ...((actual.PROMO_CATALOGUE as unknown[]) ?? [])] };
});

import { answer, runModel } from '../src/brain';
import { transcribe, VOICE_HANDOFF } from '../src/audio';
import { brief, intake } from '../src/intake';
import { markRead, sendText } from '../src/meta';
import { CONFIRM_MS, ERASED, NOT_DELETED, operatorErased, PENDING_ERASE, retentionDeadline } from '../src/erase';
import { calendarCall } from '../src/reservations';
import { decide } from '../src/booking';
import { LIMIT_TEXT } from '../src/limits';
import { OPENING } from '../src/opening';
import { PROOF_RECEIVED, forwardUnread, readProof } from '../src/proof';
import { GUARD_PAUSED } from '../src/guard';
import { classify } from '../src/reasons';
import { checkTopic } from '../src/topic';
import { sameDayAfterBookingDigest } from '../src/daybook';
import { Conversation, NON_TEXT } from '../src/conversation';
import { NEWS_ASK, NEWS_DECLINED, NEWS_GRANTED, NEWS_WITHDRAWN } from '../src/news';
import { PROMO_CATALOGUE, promoMainText } from '../src/promo';
import { es } from '../../../src/i18n/es';

const env = {
  OPERATOR_PHONE: '+57 300 999 8888',
  AI: {},
  WA_ACCESS_TOKEN: 'token',
  WA_PHONE_NUMBER_ID: 'phone-id',
  // The burst window closes at once, so each receive is answered by the
  // alarm that follows it; the waiting itself is covered in burst.test.ts.
  BURST_QUIET_MS: '0',
};

const BOOKING_ENV = {
  ...env,
  GOOGLE_CLIENT_ID: 'cid',
  GOOGLE_CLIENT_SECRET: 'csec',
  GOOGLE_REFRESH_TOKEN: 'rtok',
  WORKBENCH_CALENDAR_ID: 'workbench-id',
};

const SLOT_A = '2026-11-18T20:00:00.000Z';
const SLOT_B = '2026-11-18T20:15:00.000Z';

const CLIENT = '573001112222';
const OPERATOR = '573009998888';
const AT = 1767225600;

function makeCtx(handoff = false) {
  const state = new Map<string, string>();
  if (handoff) state.set('handoff', '1');
  const inserts: unknown[] = [];
  const rows: Array<{
    id: string;
    at: number;
    role: string;
    type: string;
    text: string | null;
    mediaId: string | null;
    mime: string | null;
  }> = [];
  const sql = {
    exec: jest.fn((query: string, ...params: unknown[]) => {
      if (query.startsWith('SELECT 1 FROM messages WHERE id')) {
        const found = rows.some((r) => r.id === params[0]);
        return { toArray: () => (found ? [1] : []) };
      }
      if (query.startsWith("SELECT 1 FROM messages WHERE role = 'user'")) {
        return { toArray: () => (rows.some((r) => r.role === 'user') ? [1] : []) };
      }
      if (query.startsWith('SELECT id, at, type, text, media_id, mime FROM messages WHERE role')) {
        return {
          toArray: () =>
            rows
              .filter((r) => r.role === 'user')
              .map((r) => ({ id: r.id, at: r.at, type: r.type, text: r.text, media_id: r.mediaId, mime: r.mime })),
        };
      }
      if (query.startsWith('SELECT role, text FROM messages WHERE text IS NOT NULL')) {
        const start = typeof params[0] === 'number' ? (params[0] as number) : null;
        return {
          toArray: () =>
            rows
              .filter((r) => r.text !== null && (start === null || r.at >= start))
              .reverse()
              .slice(0, 12)
              .map((r) => ({ role: r.role, text: r.text })),
        };
      }
      if (query.startsWith('SELECT rowid, role, text, at FROM messages WHERE text IS NOT NULL')) {
        return {
          toArray: () =>
            rows
              .map((r, i) => ({ rowid: i + 1, role: r.role, text: r.text, at: r.at }))
              .filter((r) => r.text !== null)
              .reverse()
              .slice(0, 12),
        };
      }
      if (query.startsWith('SELECT rowid FROM messages WHERE id = ?')) {
        const index = rows.findIndex((r) => r.id === params[0]);
        return { toArray: () => (index < 0 ? [] : [{ rowid: index + 1 }]) };
      }
      if (query.startsWith("SELECT id, text, at FROM messages WHERE role = 'user'")) {
        return {
          toArray: () =>
            rows
              .filter((r) => r.role === 'user' && r.text !== null)
              .map((r) => ({ id: r.id, text: r.text, at: r.at })),
        };
      }
      if (query.startsWith("SELECT rowid, id, text, at FROM messages WHERE role = 'user'")) {
        return {
          toArray: () =>
            rows
              .map((r, i) => ({ rowid: i + 1, id: r.id, text: r.text, at: r.at, role: r.role }))
              .filter((r) => r.role === 'user' && r.text !== null),
        };
      }
      if (query.startsWith('SELECT MAX(at) AS lastAt FROM messages WHERE role = ?')) {
        const userRows = rows.filter((r) => r.role === params[0]);
        const lastAt = userRows.length > 0 ? Math.max(...userRows.map((r) => r.at)) : null;
        return { toArray: () => [{ lastAt }] };
      }
      if (query.startsWith("SELECT text FROM messages WHERE role = 'user' AND text IS NOT NULL")) {
        const userRows = rows.filter((r) => r.role === 'user' && r.text !== null);
        const last = userRows.length > 0 ? userRows[userRows.length - 1].text : null;
        return { toArray: () => (last === null ? [] : [{ text: last }]) };
      }
      if (query.startsWith('INSERT INTO messages')) {
        inserts.push(params[0]);
        rows.push({
          id: String(params[0]),
          at: Number(params[1]),
          role: String(params[2]),
          type: String(params[3]),
          text: params[4] as string | null,
          mediaId: (params[5] as string | null) ?? null,
          mime: (params[6] as string | null) ?? null,
        });
        return { toArray: () => [] };
      }
      if (query.startsWith('INSERT INTO state')) state.set(String(params[0]), String(params[1]));
      if (query.startsWith('DELETE FROM state')) state.delete(String(params[0]));
      if (query.startsWith('SELECT value FROM state')) {
        const value = state.get(String(params[0]));
        return { toArray: () => (value === undefined ? [] : [{ value }]) };
      }
      return { toArray: () => [] };
    }),
  };
  const storage = {
    sql,
    setAlarm: jest.fn(async () => {}),
    deleteAlarm: jest.fn(async () => {}),
    deleteAll: jest.fn(async () => {
      state.clear();
      rows.length = 0;
    }),
  };
  const ctx = {
    storage,
    blockConcurrencyWhile: (fn: () => unknown) => {
      fn();
    },
  };
  return { ctx, storage, inserts, rows };
}

function inbound(overrides: Partial<Inbound> = {}): Inbound {
  return {
    id: 'wamid.1',
    from: CLIENT,
    timestamp: AT,
    type: 'text',
    text: 'hola',
    ...overrides,
  };
}

// A client message is stored on receive and answered when the burst window
// closes; with BURST_QUIET_MS '0' the alarm right after answers it.
async function say(c: Conversation, msg: Inbound): Promise<void> {
  await c.receive(msg);
  await c.alarm();
}

beforeEach(() => {
  jest.clearAllMocks();
  // Pin the clock near the fixture timestamp so the stored six-month
  // retention still lies in the future while the burst is handled.
  jest.spyOn(Date, 'now').mockReturnValue(AT * 1000 + 3600 * 1000);
  (runModel as jest.Mock).mockResolvedValue('{"delete": false}');
  // The router is pinned to the question path: these tests cover what
  // happens after routing, while reasons.test.ts covers routing itself.
  (classify as jest.Mock).mockResolvedValue('question');
  // Open capture/intake messages are answers unless a test overrides.
  (checkTopic as jest.Mock).mockResolvedValue('answer');
  (decide as jest.Mock).mockResolvedValue({ action: 'other', slot: -1, date: '' });
  // The owner answers status with a free contact and two slots unless the
  // test overrides it; every other op is calendar-down by default.
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    return { ok: false, reason: 'calendar-down' };
  });
  (brief as jest.Mock).mockResolvedValue({ bullets: ['goal x'] });
  // A voice note hands off unless the test transcribes it.
  (transcribe as jest.Mock).mockResolvedValue({ ok: false });
  // A receipt falls back to today's handoff unless the test reads it.
  (readProof as jest.Mock).mockResolvedValue(null);
});

test('deletion request erases storage before any model call and stores nothing', async () => {
  const { ctx, storage, inserts } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ text: ' Bórrar mis datos!!! ' }));

  expect(storage.deleteAll).toHaveBeenCalledTimes(1);
  expect(storage.deleteAlarm).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
  expect(answer).not.toHaveBeenCalled();
  expect(intake).not.toHaveBeenCalled();
  expect(inserts).toEqual([]);
  expect(storage.setAlarm).not.toHaveBeenCalled();
});

test('deletion reply uses the language of the command', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ text: 'DELETE MY DATA' }));

  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.en);
});

test('deletion after a handoff notifies the operator with the phone number', async () => {
  const { ctx } = makeCtx(true);
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.2', text: 'BORRAR MIS DATOS' }));

  const bodies = (sendText as jest.Mock).mock.calls.map((call) => call[2] as string);
  expect(bodies).toContain(ERASED.es);
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining(operatorErased(CLIENT)));
});

test('deletion without a handoff does not message the operator', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.3', text: 'BORRAR MIS DATOS' }));

  expect(sendText).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
});

test('a handoff is remembered, so a later deletion notices the operator', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({
    reply: 'Te paso con una persona',
    booking: false,
    handoff: true,
  });

  await say(c, inbound({ id: 'wamid.7', text: 'quiero hablar con una persona' }));
  await c.receive(inbound({ id: 'wamid.8', text: 'DELETE MY DATA' }));

  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining(operatorErased(CLIENT)));
});

test('the retention alarm erases everything the object stores', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.alarm();

  expect(storage.deleteAll).toHaveBeenCalledTimes(1);
  expect(storage.deleteAlarm).toHaveBeenCalledTimes(1);
});

test('the retention wipe deregisters the conversation before erasing storage', async () => {
  const { ctx, storage } = makeCtx();
  const order: string[] = [];
  const seenBodies: Array<{ action?: string; phone?: string }> = [];
  const registryFetch = jest.fn(async (req: Request) => {
    const body = (await req.json()) as { action?: string; phone?: string };
    seenBodies.push(body);
    if (body.action === 'release') order.push('release');
    return new Response(JSON.stringify({ name: '' }), { status: 200 });
  });
  const regEnv = {
    ...env,
    REGISTRY: { idFromName: (name: string) => name, get: jest.fn(() => ({ fetch: registryFetch })) },
  };
  const c = new Conversation(ctx as never, regEnv as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

  await c.receive(inbound({ id: 'wamid.90' }));
  const deleteAll = storage.deleteAll as jest.Mock;
  const orig = deleteAll.getMockImplementation();
  deleteAll.mockImplementation(async () => {
    order.push('deleteAll');
    await orig!();
  });
  jest.spyOn(Date, 'now').mockReturnValue(retentionDeadline(AT * 1000));
  await c.alarm();

  expect(order).toEqual(['release', 'deleteAll']);
  expect(seenBodies).toContainEqual({ action: 'release', phone: CLIENT });
});

test('an incoming message schedules deletion six months after it', async () => {
  const { ctx, storage, inserts } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.4' }));

  expect(storage.setAlarm).toHaveBeenCalledWith(retentionDeadline(AT * 1000));
  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(inserts[0]).toBe('wamid.4');
  expect(markRead).toHaveBeenCalledWith(env, 'wamid.4');
});

test('a number that writes again after an erasure starts a fresh conversation', async () => {
  const { ctx, storage } = makeCtx(true);
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.5', text: 'BORRAR MIS DATOS' }));
  expect(storage.deleteAll).toHaveBeenCalledTimes(1);

  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
  await say(c, inbound({ id: 'wamid.6', text: 'hola de nuevo', timestamp: AT + 60 }));

  expect(answer).toHaveBeenCalled();
  expect(storage.setAlarm).toHaveBeenCalledWith(retentionDeadline((AT + 60) * 1000));
  expect((sendText as jest.Mock).mock.calls.map((call) => call[2])).toContain(ERASED.es);
});

function clientTexts(): string[] {
  return (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === CLIENT)
    .map((call) => call[2] as string);
}

// No REGISTRY binds in these tests, so postNote delivers straight to the
// operator phone through sendText, in the same shape as the registry path.
function operatorTexts(): string[] {
  return (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === OPERATOR)
    .map((call) => call[2] as string);
}

function seedPending(ctx: unknown, lang: 'es' | 'en', expiresAt: number): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'pendingErase',
    JSON.stringify({ lang, expiresAt })
  );
}

test('a fuzzy deletion request asks for confirmation without erasing', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (runModel as jest.Mock).mockResolvedValue('{"delete": true}');

  await say(c, inbound({ id: 'wamid.f1', text: 'quiero que borren mis datos' }));

  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, PENDING_ERASE.es);
  expect(answer).not.toHaveBeenCalled();
  expect(intake).not.toHaveBeenCalled();
});

test('confirming a pending request erases like the exact phrase', async () => {
  const { ctx, storage } = makeCtx();
  seedMessage(ctx, 'wamid.prior-f2', 'user', 'hola', AT);
  seedPending(ctx, 'es', Date.now() + CONFIRM_MS);
  const c = new Conversation(ctx as never, env as never);

  await say(c, inbound({ id: 'wamid.f2', text: 'SÍ' }));

  // The flush erases; the alarm after finds nothing pending and sleeps wiped.
  expect(storage.deleteAll).toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
});

test('any other answer cancels the request and continues normally', async () => {
  const { ctx, storage } = makeCtx();
  seedPending(ctx, 'es', Date.now() + CONFIRM_MS);
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'hola hola', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.f3', text: 'ya no quiero' }));

  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(clientTexts()).toContain(NOT_DELETED.es);
  expect(answer).toHaveBeenCalled();
  expect(clientTexts()).toContain('hola hola');

  // The request is cleared: a later SÍ is just another message.
  await say(c, inbound({ id: 'wamid.f4', text: 'SÍ' }));
  expect(storage.deleteAll).not.toHaveBeenCalled();
});

test('an expired pending confirmation is ignored', async () => {
  const { ctx, storage } = makeCtx();
  seedPending(ctx, 'es', Date.now() - 1000);
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'hola hola', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.f5', text: 'SÍ' }));

  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(clientTexts()).not.toContain(NOT_DELETED.es);
  expect(answer).toHaveBeenCalled();
});

test('the exact phrase still deletes without calling the model', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.f6', text: 'BORRAR MIS DATOS' }));

  expect(storage.deleteAll).toHaveBeenCalledTimes(1);
  expect(runModel).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
});

test('a question about stored data is answered, not treated as deletion', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'guardamos X', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.f7', text: '¿qué datos guardan?' }));

  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(clientTexts()).not.toContain(PENDING_ERASE.es);
  expect(answer).toHaveBeenCalled();
  expect(clientTexts()).toContain('guardamos X');
});

test('a fuzzy deletion request in english confirms in english', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (runModel as jest.Mock).mockResolvedValue('{"delete": true}');

  await say(c, inbound({ id: 'wamid.f8', text: 'please delete all my data, thanks' }));

  expect(storage.deleteAll).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, PENDING_ERASE.en);

  await say(c, inbound({ id: 'wamid.f9', text: 'YES' }));

  expect(storage.deleteAll).toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.en);
});

test('a fuzzy deletion request wins over an active booking flow', async () => {
  const { c } = await offerSlots('first-call');
  (runModel as jest.Mock).mockResolvedValue('{"delete": true}');

  await say(c, inbound({ id: 'wamid.bf', text: 'mejor borren toda mi información' }));

  expect(clientTexts()).toContain(PENDING_ERASE.es);
  expect(decide).not.toHaveBeenCalled();
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function offerSlots(service: string) {
  // Pin the clock near the fixture timestamp so the stored six-month
  // retention still lies in the future while the booking is handled.
  jest.spyOn(Date, 'now').mockReturnValue(AT * 1000 + 3600 * 1000);
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.b1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.b2', text: 'quiero lograr X, uso Y' }));
  return { ctx, storage, c };
}

test('offers free slots in Colombia time when the intake is ready', async () => {
  await offerSlots('first-call');

  const texts = clientTexts();
  expect(texts.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(texts.some((t) => t.includes('hora Colombia'))).toBe(true);
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
});

test('hands over as today when no slot fits', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'first-call' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockResolvedValue({ ok: true, active: null, slots: [] });
  await say(c, inbound({ id: 'wamid.e1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.e2', text: 'quiero lograr X, uso Y' }));

  // No offer, no event: the brief went to the operator like before.
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
  expect(sendText).toHaveBeenCalledWith(BOOKING_ENV, OPERATOR, expect.any(String));
  expect(clientTexts().some((t) => t === 'confirm')).toBe(true);
});

test('books a consultation as a hold and tells the client how to pay', async () => {
  const { storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  const reserve = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'reserve');
  expect(reserve).toBeDefined();
  // The agent sends the bare label: the booking worker stores the hold
  // with the [Por confirmar] prefix itself.
  expect(reserve[1].summary.startsWith('[Por confirmar] ')).toBe(false);
  expect(reserve[1].summary).toContain('Consultoría');
  expect(reserve[1].startIso).toBe(SLOT_A);
  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain('verificar el pago');
  expect(texts[texts.length - 1]).toContain('Bre-B');
  expect(operatorTexts().some((t) => t.includes('Apartado creado'))).toBe(true);
  const alarms = (storage.setAlarm as jest.Mock).mock.calls.map((call) => call[0] as number);
  expect(alarms[alarms.length - 1]).toBeLessThan(retentionDeadline(AT * 1000));
});

test('a hold uses the booking worker payment sentence over the local fallback', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') {
      return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold', payments: 'paga por Nequi al 300 111 2222' };
    }
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.b4', text: 'el primero' }));

  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain('paga por Nequi al 300 111 2222');
});

test('books a first call without a hold prefix', async () => {
  const { storage, c } = await offerSlots('first-call');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev2', start: SLOT_B, end: SLOT_B, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.b3', text: 'el segundo' }));

  const reserve = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'reserve');
  expect(reserve[1].summary.startsWith('[Por confirmar] ')).toBe(false);
  expect(reserve[1].summary).toContain('Primera llamada');
  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain('agendé');
  expect(operatorTexts().some((t) => t.includes('Primera llamada agendada'))).toBe(true);
  const alarms = (storage.setAlarm as jest.Mock).mock.calls.map((call) => call[0] as number);
  expect(alarms[alarms.length - 1]).toBe(retentionDeadline(AT * 1000));
});

test('a later-day booking waits for its digest instead of an immediate note', async () => {
  const { c } = await offerSlots('first-call');
  (sameDayAfterBookingDigest as jest.Mock).mockResolvedValueOnce(false);
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev2', start: SLOT_B, end: SLOT_B, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.b3l', text: 'el segundo' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
  expect(operatorTexts().some((t) => t.includes('Primera llamada agendada'))).toBe(false);
  expect(clientTexts()[clientTexts().length - 1]).toContain('agendé');
});

test('deletes an expired hold and tells the client', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: true, eventId: 'ev1' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  const t0 = Date.now();
  const spy = jest.spyOn(Date, 'now').mockReturnValue(t0 + 25 * 3600 * 1000 + 60000);
  try {
    await c.alarm();
  } finally {
    spy.mockRestore();
  }

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'expire' }));
  expect(clientTexts().some((t) => t.includes('venció'))).toBe(true);
  expect(operatorTexts().some((t) => t.includes('Apartado vencido'))).toBe(true);
});

test('tells the client when the operator confirmed the hold', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, confirmed: true, start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  await c.alarm();

  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('confirmada'))).toBe(true);
});

test('an unconfirmed hold reminds the operator once, ahead of quiet hours', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  const createdAt = AT * 1000 + 3600 * 1000;
  // The 24h mark (20:00 Bogota) sits inside quiet hours, so the reminder
  // comes forward to 18:59 Bogota: nothing at 18:00, one note at 19:00.
  (Date.now as jest.Mock).mockReturnValue(createdAt + 22 * 3600_000);
  await c.alarm();
  expect(operatorTexts().some((t) => t.includes('Recordatorio'))).toBe(false);
  (Date.now as jest.Mock).mockReturnValue(createdAt + 23 * 3600_000);
  await c.alarm();
  const notes = operatorTexts().filter((t) => t.includes('Recordatorio'));
  expect(notes).toHaveLength(1);
  expect(notes[0]).toContain('sin confirmar');
  expect(notes[0]).toContain('Se libera');
  expect(notes[0]).toContain('/confirm ');
  expect(notes[0]).toContain('/reject ');
  // A later alarm never repeats it.
  await c.alarm();
  expect(operatorTexts().filter((t) => t.includes('Recordatorio'))).toHaveLength(1);
});

test('an operator message re-arms the alarm no later than the reminder due', async () => {
  const { storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  const createdAt = AT * 1000 + 3600 * 1000;
  (Date.now as jest.Mock).mockReturnValue(createdAt + 22 * 3600_000);
  (storage.setAlarm as jest.Mock).mockClear();

  await c.receive(inbound({ id: 'wamid.op1', from: OPERATOR, text: 'hola' }));

  const alarms = (storage.setAlarm as jest.Mock).mock.calls.map((call) => call[0] as number);
  // The reminder due (created+24h = 20:00 Bogota, inside quiet hours) moved
  // forward to 18:59 Bogota: an operator message must not push the alarm
  // past it or the reminder arrives inside the quiet window.
  expect(alarms[alarms.length - 1]).toBe(Date.UTC(2026, 0, 1, 23, 59));
});

test('a moved hold reminds the operator again for its new deadline', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string; forMove?: boolean }) => {
    if (body.action === 'status') {
      if (body.forMove === true) {
        return {
          ok: true,
          active: { eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold', service: 'consultation', createdAt: created },
          slots: [SLOT_A, SLOT_B],
        };
      }
      return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    }
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    if (body.action === 'move') return { ok: true, eventId: 'ev2', start: SLOT_B, end: SLOT_B, kind: 'hold' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  const created = AT * 1000 + 3600 * 1000;
  // First reminder 24h in, shifted ahead of quiet hours.
  (Date.now as jest.Mock).mockReturnValue(created + 23 * 3600_000);
  await c.alarm();
  expect(operatorTexts().filter((t) => t.includes('Recordatorio'))).toHaveLength(1);

  // The client moves the hold: the clock restarts, so a second reminder for
  // the new slot must still be armed and sent.
  (decide as jest.Mock).mockResolvedValue({ action: 'move', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.b4', text: 'mejor otro horario' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });
  await say(c, inbound({ id: 'wamid.b5', text: 'el segundo' }));
  const movedAt = created + 23 * 3600_000;
  (Date.now as jest.Mock).mockReturnValue(movedAt + 24 * 3600_000);
  await c.alarm();

  const notes = operatorTexts().filter((t) => t.includes('Recordatorio'));
  expect(notes).toHaveLength(2);
  // The second reminder names the new slot, not the old one.
  expect(notes[0]).toContain(SLOT_A);
  expect(notes[1]).toContain(SLOT_B);
});

test('an operator reject tells the client the hold stands and keeps it', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  expect(await c.control({ action: 'operatorReject' })).toEqual({ ok: true });

  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'confirm' }));
  expect(clientTexts().some((t) => t.includes('sigue en pie'))).toBe(true);
  // The hold stays open with the same deadline: the alarm still re-checks it.
  await c.alarm();
  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'expire' }));
});

test('an operator reject without an open hold fails', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  expect(await c.control({ action: 'operatorReject' })).toEqual({ ok: false });
  expect(clientTexts()).toEqual([]);
});

test('a calendar failure apologises, notifies the operator and books nothing', async () => {
  const { c } = await offerSlots('first-call');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  expect(clientTexts().some((t) => t.includes('agenda no responde'))).toBe(true);
  expect(sendText).toHaveBeenCalledWith(BOOKING_ENV, OPERATOR, expect.any(String));

  // The booking is cleared: the next message starts over instead of deciding.
  (answer as jest.Mock).mockResolvedValue({ reply: 'hola', booking: false, handoff: false });
  await say(c, inbound({ id: 'wamid.b4', text: 'hola de nuevo' }));
  expect(answer).toHaveBeenCalledTimes(2);
});

test('cancelling a first call deletes the event and tells the client', async () => {
  const { c } = await offerSlots('first-call');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev9', start: SLOT_A, end: SLOT_B, kind: 'booked' };
    if (body.action === 'release') return { ok: true, eventId: 'ev9', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.b4', text: 'mejor cancela' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('cancelé'))).toBe(true);
  const cancelNotes = operatorTexts();
  expect(cancelNotes.some((t) => t.includes('Cita cancelada'))).toBe(true);
  expect(cancelNotes.some((t) => t.includes('estaba pagada'))).toBe(false);
});

test('cancelling a paid consultation tells the operator it was paid, high priority', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'confirm') return { ok: true, eventId: 'ev1' };
    if (body.action === 'release') return { ok: true, eventId: 'ev1', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  expect(await c.control({ action: 'operatorConfirm' })).toEqual({ ok: true });

  // The slot is more than 24 hours out, so the paid booking releases with a
  // paid-cancellation note instead of the move-once reoffer.
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.b4', text: 'mejor cancela' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  const paid = operatorTexts().filter((t) => t.includes('estaba pagada'));
  expect(paid.length).toBeGreaterThan(0);
  expect(paid.some((t) => t.includes('Cita cancelada'))).toBe(true);
  expect(paid.some((t) => t.includes('· alta'))).toBe(true);
});

test('a paid consultation inside 24 hours is moved instead of refunded', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') {
      return {
        ok: true,
        active: { eventId: 'ev7', start: SLOT_A, end: SLOT_B, kind: 'hold', service: 'consultation', createdAt: AT * 1000 },
        slots: [SLOT_A, SLOT_B],
      };
    }
    if (body.action === 'reserve') return { ok: true, eventId: 'ev7', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, confirmed: true, start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  // The owner reports the hold confirmed: the alarm marks the booking as paid.
  await c.alarm();
  (Date.now as jest.Mock).mockReturnValue(Date.parse(SLOT_A) - 2 * 3600 * 1000);
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.b4', text: 'mejor cancela' }));

  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('una vez sin costo'))).toBe(true);
});

test('cancelling an unpaid hold inside 24 hours just releases it', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev8', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'release') return { ok: true, eventId: 'ev8', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  (Date.now as jest.Mock).mockReturnValue(Date.parse(SLOT_A) - 2 * 3600 * 1000);
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.b4', text: 'mejor cancela' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('cancelé'))).toBe(true);
  expect(clientTexts().some((t) => t.includes('una vez sin costo'))).toBe(false);
});

test('a client message during a hold keeps the hold alarm ahead of retention', async () => {
  const { storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'other', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.b4', text: 'ya realicé el pago' }));

  const alarms = (storage.setAlarm as jest.Mock).mock.calls.map((call) => call[0] as number);
  expect(alarms[alarms.length - 1]).toBeLessThan(retentionDeadline(AT * 1000));
});

test('an unconfirmed hold re-arms the alarm before the 24h deadline', async () => {
  const { storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  await c.alarm();

  const alarms = (storage.setAlarm as jest.Mock).mock.calls.map((call) => call[0] as number);
  const last = alarms[alarms.length - 1];
  expect(last).toBeGreaterThan(Date.now());
  expect(last).toBeLessThan(retentionDeadline(AT * 1000));
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
});

test('moving a confirmed consultation keeps it confirmed', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') {
      return {
        ok: true,
        active: { eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold', service: 'consultation', createdAt: AT * 1000 },
        slots: [SLOT_A, SLOT_B],
      };
    }
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, confirmed: true, start: SLOT_A };
    if (body.action === 'move') return { ok: true, eventId: 'ev2', start: SLOT_B, end: SLOT_B, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  await c.alarm();

  (decide as jest.Mock).mockResolvedValue({ action: 'move', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.b4', text: 'mejor otro horario' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });
  await say(c, inbound({ id: 'wamid.b5', text: 'el segundo' }));

  const move = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'move');
  expect(move).toBeDefined();
  expect(move[1].startIso).toBe(SLOT_B);
  expect(operatorTexts().some((t) => t.includes('Cita movida'))).toBe(true);
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('Consultoría'))).toBe(true);
});

test('erasing releases the held event and clears the owner records', async () => {
  const { storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'release') return { ok: true, eventId: 'ev1', start: SLOT_A };
    if (body.action === 'erase') return { ok: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  await c.receive(inbound({ id: 'wamid.b5', text: 'BORRAR MIS DATOS' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'erase' }));
  expect(storage.deleteAll).toHaveBeenCalled();
  expect(clientTexts().some((t) => t.includes('borré'))).toBe(true);
});

test('a limit refusal hands off with the fixed wording and creates no event', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'consultation' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockResolvedValue({ ok: false, reason: 'hold-cap' });
  await say(c, inbound({ id: 'wamid.l1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.l2', text: 'quiero lograr X, uso Y' }));

  expect(clientTexts()).toContain(LIMIT_TEXT['hold-cap'].es);
  expect(sendText).toHaveBeenCalledWith(BOOKING_ENV, OPERATOR, expect.stringContaining('hold-cap'));
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
});

test('an active booking is pointed at, never doubled', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'consultation' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') {
      return {
        ok: true,
        active: { eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold', service: 'consultation', createdAt: AT * 1000 },
        slots: [],
      };
    }
    if (body.action === 'release') return { ok: true, eventId: 'ev1', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.b3', text: 'quiero otra cita' }));
  await say(c, inbound({ id: 'wamid.b3x', text: 'quiero lograr X, uso Y' }));

  expect(clientTexts().some((t) => t.includes('Ya tienes'))).toBe(true);
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));

  await say(c, inbound({ id: 'wamid.b4', text: 'mejor cancela' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('cancelé'))).toBe(true);
});

test('a lost race re-offers the slots that remain', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_B] };
    if (body.action === 'reserve') return { ok: false, reason: 'slot-taken' };
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  expect(clientTexts().some((t) => t.includes('se acaba de ocupar'))).toBe(true);
  expect(clientTexts().some((t) => t.includes(SLOT_B))).toBe(true);
});

function seedTaken(ctx: unknown, name: string, at: number): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'taken',
    JSON.stringify({ name, at })
  );
}

/** The note posts a REGISTRY-bound conversation made, oldest first. */
async function notePosts(fetchMock: jest.Mock): Promise<Array<Record<string, unknown>>> {
  return Promise.all(
    fetchMock.mock.calls.map(async (call) => (await (call[0] as Request).json()) as Record<string, unknown>)
  );
}

function seedMessage(
  ctx: unknown,
  id: string,
  role: string,
  text: string,
  at: number
): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO messages (id, at, role, type, text, media_id) VALUES (?, ?, ?, ?, ?, ?)',
    id,
    at,
    role,
    'text',
    text,
    null
  );
}

const REGISTRY_ENV = (fetchMock: jest.Mock) => ({
  ...env,
  REGISTRY: {
    idFromName: (name: string) => name,
    get: jest.fn(() => ({ fetch: fetchMock })),
  },
});

test('a taken conversation relays the client message instead of answering', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedTaken(ctx, 'ab12', Date.now());
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

  await c.receive(inbound({ id: 'wamid.t1', text: 'hola?', name: 'Ana' }));

  expect(answer).not.toHaveBeenCalled();
  // The relay carries the conversation name and the text, nothing else.
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, '[ab12] hola?');
  expect(clientTexts()).toEqual([]);
});

test('a client return while taken rolls the session and preserves passthrough', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'r', booking: false, handoff: false });
  await say(c, inbound({ id: 'wamid.t-before', text: 'cuanto cuesta una consulta' }));
  seedTaken(ctx, 'ab12', Date.now());

  const later = AT + 8 * 3600;
  (Date.now as jest.Mock).mockReturnValue(later * 1000);
  await say(c, inbound({ id: 'wamid.t-after', text: 'volvi', timestamp: later }));

  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, '[ab12] volvi');
  expect(answerHistories()).toHaveLength(1);
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => { toArray: () => Array<{ value: string }> } } } }).storage;
  const start = storage.sql.exec('SELECT value FROM state WHERE key = ?', 'sessionStartedAt').toArray();
  const taken = storage.sql.exec('SELECT value FROM state WHERE key = ?', 'taken').toArray();
  expect(start).toEqual([{ value: String(later) }]);
  expect(taken).toHaveLength(1);
});

test('/new still closes the session while the operator has taken the conversation', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedTaken(ctx, 'ab12', Date.now());

  await say(c, inbound({ id: 'wamid.t-new', text: ' /NEW ' }));

  const fresh = (es as unknown as { wa: { fixed: { newSession: string } } }).wa.fixed.newSession;
  expect(clientTexts()).toContain(fresh);
  expect(sendText).not.toHaveBeenCalledWith(env, OPERATOR, '[ab12] /NEW');
  expect(classify).not.toHaveBeenCalled();
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => { toArray: () => unknown[] } } } }).storage;
  const taken = storage.sql.exec('SELECT value FROM state WHERE key = ?', 'taken').toArray();
  expect(taken).toHaveLength(1);
});

test('an operator message reads as assistant history', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedMessage(ctx, 'wamid.h1', 'user', 'cuánto cuesta', AT);
  seedMessage(ctx, 'op-1', 'operator', 'Hola Ana, te confirmo el precio', AT + 1);
  (answer as jest.Mock).mockResolvedValue({ reply: 'listo', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.h2', text: 'gracias' }));

  expect(answer).toHaveBeenCalled();
  const history = (answer as jest.Mock).mock.calls[0][1] as Array<{ role: string; text: string }>;
  expect(history).toContainEqual({ role: 'assistant', text: 'Hola Ana, te confirmo el precio' });
  expect(history.some((h) => h.role === 'operator')).toBe(false);
});

test('an idle passthrough clears the flag and tells the Operator, which notifies', async () => {
  const fetchMock = jest.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  seedTaken(ctx, 'ab12', Date.now() - 16 * 60 * 1000);

  await c.alarm();

  // The conversation clears its flag and the Operator owns the notice.
  expect(await notePosts(fetchMock)).toContainEqual({ action: 'passExpired', name: 'ab12' });
  expect(sendText).not.toHaveBeenCalledWith(expect.anything(), OPERATOR, expect.anything());
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola de nuevo', booking: false, handoff: false });
  await say(c, inbound({ id: 'wamid.t2', text: 'sigues ahí?' }));
  expect(answer).toHaveBeenCalled();
});

test('the recap data reads the last client turn and its time in milliseconds', async () => {
  const { ctx } = makeCtx();
  seedMessage(ctx, 'wamid.r1', 'user', 'quiero una cita', AT);
  seedMessage(ctx, 'wamid.r2', 'assistant', 'claro', AT + 30);
  seedMessage(ctx, 'wamid.r3', 'user', 'el lunes', AT + 60);
  const c = new Conversation(ctx as never, env as never);
  const call = (action: string) =>
    c
      .fetch(
        new Request('https://conversation/control', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action }),
        })
      )
      .then((r) => r.json());

  // messages.at holds WhatsApp epoch seconds; /recap compares it with
  // Date.now(), so the summary hands back milliseconds.
  expect(await call('summary')).toMatchObject({ lastAt: (AT + 60) * 1000, phase: null });

  const data = (await call('recapData')) as { turns: Array<{ role: string; text: string }>; last: string };
  expect(data.last).toBe('el lunes');
  expect(data.turns).toContainEqual({ role: 'user', text: 'quiero una cita' });
  expect(data.turns).toContainEqual({ role: 'assistant', text: 'claro' });
});

test('a handoff registers the client and posts a named note', async () => {
  const fetchMock = jest.fn(async () => new Response(JSON.stringify({ name: 'ana' }), { status: 200 }));
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  (answer as jest.Mock).mockResolvedValue({
    reply: 'Te paso con una persona',
    booking: false,
    handoff: true,
  });

  await say(c, inbound({ id: 'wamid.n1', text: 'quiero hablar con una persona' }));

  // Model admission, register and the handoff throttle all reach the single
  // Operator owner, and the note travels as a post, never as a sendText.
  // The owner's contact list rides along: upsert, trail events and stage.
  // Use totals ride the same stub as fire-and-forget usageRecords.
  expect(fetchMock).toHaveBeenCalledTimes(12);
  const payloads = await notePosts(fetchMock);
  const actions = payloads.map((p) => (p as { action: string }).action);
  expect(actions.filter((a) => a === 'contactUpsert')).toHaveLength(3);
  expect(actions.filter((a) => a === 'contactEvent')).toHaveLength(3);
  expect(actions.filter((a) => a === 'usageRecord')).toHaveLength(2);
  expect(payloads).toContainEqual(
    expect.objectContaining({ action: 'register', phone: CLIENT, kind: 'handoff' })
  );
  const note = payloads.find((p) => p.action === 'note') as { name?: string; text?: string; tag?: string };
  expect(note).toMatchObject({ name: 'ana', tag: 'MENSAJE' });
  expect(note.text).toContain('quiero hablar con una persona');
  expect(
    (sendText as jest.Mock).mock.calls.filter((call) => call[1] === OPERATOR)
  ).toHaveLength(0);
});

test('erasing also releases the client from the registry', async () => {
  const fetchMock = jest.fn(async () => new Response(JSON.stringify({ code: 'zz99' }), { status: 200 }));
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);

  await c.receive(inbound({ id: 'wamid.n2', text: 'BORRAR MIS DATOS' }));

  const payloads = await Promise.all(
    fetchMock.mock.calls.map(async (call) => ((await (call[0] as Request).json()) as { action: string }))
  );
  expect(payloads).toContainEqual({ action: 'release', phone: CLIENT });
});

test('an operator confirm patches the hold and tells the client', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'confirm') return { ok: true, eventId: 'ev1' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  const res = await c.control({ action: 'operatorConfirm' });

  expect(res).toEqual({ ok: true });
  const confirm = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'confirm');
  expect(confirm).toBeDefined();
  expect(confirm[1].summary).not.toContain('[Por confirmar]');
  expect(clientTexts().some((t) => t.includes('confirmada'))).toBe(true);
});

test('an operator cancel straight-cancels without the move-once reoffer', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev9', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'release') return { ok: true, eventId: 'ev9', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));

  const res = await c.control({ action: 'operatorCancel' });

  expect(res).toEqual({ ok: true });
  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(clientTexts().some((t) => t.includes('cancelé'))).toBe(true);
  expect(clientTexts().some((t) => t.includes('una vez sin costo'))).toBe(false);
});

test('a burst queued before tomar is relayed, not answered, while taken', async () => {
  const { ctx } = makeCtx();
  seedMessage(ctx, 'wamid.prior-t3', 'user', 'hola', AT);
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
  await c.receive(inbound({ id: 'wamid.t3', text: 'hola?', name: 'Ana' }));
  seedTaken(ctx, 'ab12', Date.now());

  await c.alarm();

  expect(answer).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, '[ab12] hola?');
  expect(clientTexts()).toEqual([]);
});

test('tomar on an overdue burst flushes it as a relay right away', async () => {
  const burstEnv = { ...env, BURST_QUIET_MS: '60000' };
  const { ctx } = makeCtx();
  seedMessage(ctx, 'wamid.prior-t4', 'user', 'hola', AT);
  const c = new Conversation(ctx as never, burstEnv as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
  await c.receive(inbound({ id: 'wamid.t4', text: 'hola?', name: 'Ana' }));
  // The burst window closes while the conversation is taken.
  jest.spyOn(Date, 'now').mockReturnValue(AT * 1000 + 3600 * 1000 + 120000);
  await c.control({ action: 'take', name: 'ab12' });

  await c.alarm();

  expect(answer).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(burstEnv, OPERATOR, '[ab12] hola?');
  expect(clientTexts()).toEqual([]);
});

test('a transcribed voice note is stored and answered like typed text', async () => {
  const { ctx, rows } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (transcribe as jest.Mock).mockResolvedValue({ ok: true, text: 'qué precio tiene' });
  (answer as jest.Mock).mockResolvedValue({ reply: 'cuesta tanto', booking: false, handoff: false });

  await say(
    c,
    inbound({ id: 'wamid.v1', type: 'audio', text: undefined, mediaId: 'media-1', duration: 5.4 })
  );

  // The history keeps the transcript marked as a voice note; the audio is gone.
  expect(rows.find((r) => r.id === 'wamid.v1')).toMatchObject({
    type: 'audio',
    text: 'qué precio tiene',
    mediaId: null,
  });
  expect(answer).toHaveBeenCalledTimes(1);
  const history = (answer as jest.Mock).mock.calls[0][1] as Array<{ role: string; text: string }>;
  expect(history.filter((t) => t.role === 'user').map((t) => t.text)).toEqual(['qué precio tiene']);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, 'cuesta tanto');
});

test('a voice note that fails transcription goes to the operator', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (transcribe as jest.Mock).mockResolvedValue({ ok: false });

  await c.receive(inbound({ id: 'wamid.v2', type: 'audio', text: undefined, mediaId: 'media-2' }));

  expect(transcribe).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(
    env,
    CLIENT,
    expect.stringContaining('No pude escuchar tu nota de voz')
  );
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining('[audio]'));
  expect(answer).not.toHaveBeenCalled();

  await c.alarm();
  expect(answer).not.toHaveBeenCalled();
});

test('a voice note longer than the limit goes to the operator untranscribed', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(
    inbound({ id: 'wamid.v3', type: 'audio', text: undefined, mediaId: 'media-3', duration: 181 })
  );

  expect(transcribe).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(
    env,
    CLIENT,
    expect.stringContaining('No pude escuchar tu nota de voz')
  );
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining('[audio]'));
  expect(answer).not.toHaveBeenCalled();
});

test('a voice note saying the deletion phrase erases everything', async () => {
  const { ctx, storage, inserts } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (transcribe as jest.Mock).mockResolvedValue({ ok: true, text: 'borrar mis datos' });

  await c.receive(inbound({ id: 'wamid.v4', type: 'audio', text: undefined, mediaId: 'media-4' }));

  expect(storage.deleteAll).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
  expect(answer).not.toHaveBeenCalled();
  expect(inserts).toEqual([]);
});

test('an operator confirm still lands when the client notice fails', async () => {
  const { c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev2', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'confirm') return { ok: true, eventId: 'ev2' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b4', text: 'el primero' }));
  (sendText as jest.Mock).mockImplementationOnce(async () => {
    throw new Error('whatsapp down');
  });

  const res = await c.control({ action: 'operatorConfirm' });

  expect(res).toEqual({ ok: true });
  const confirm = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'confirm');
  expect(confirm).toBeDefined();
  expect(confirm[1].summary).not.toContain('[Por confirmar]');
});

function imageInbound(id: string): Inbound {
  return inbound({ id, type: 'image', text: undefined, mediaId: 'media-9', mime: 'image/jpeg' });
}

async function holdConsultation() {
  const { ctx, storage, c } = await offerSlots('consultation');
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold' };
    if (body.action === 'expire') return { ok: true, expired: false, pending: true };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.b3', text: 'el primero' }));
  return { ctx, storage, c };
}

test('a held booking image goes to the operator with the proof, never NON_TEXT', async () => {
  const { storage, c } = await holdConsultation();
  (readProof as jest.Mock).mockImplementation(
    async (
      _env: unknown,
      _st: unknown,
      _media: unknown,
      _cfg: unknown,
      _payee: unknown,
      name: unknown
    ) => ({
      operatorText: 'comprobante de Ana: 150000 COP. Confirma con: /confirm ' + name,
      clientText: PROOF_RECEIVED.es,
      proof: {
        readable: true,
        amount: 150000,
        currency: 'COP',
        date: '2026-11-10',
        method: 'Bre-B',
        reference: '123',
        payee: '',
        flag: '',
      },
    })
  );

  const answersBefore = (answer as jest.Mock).mock.calls.length;
  await say(c, imageInbound('wamid.p1'));
  expect((answer as jest.Mock).mock.calls.length).toBe(answersBefore);

  expect(readProof).toHaveBeenCalledTimes(1);
  const proofCall = (readProof as jest.Mock).mock.calls[0];
  expect(proofCall[1]).toMatchObject({ phase: 'held' });
  expect(proofCall[2]).toMatchObject({ id: 'media-9', kind: 'image', mime: 'image/jpeg' });
  // The proof summary travels under the registered conversation name.
  expect(proofCall[5]).toBe('cliente');
  const opBodies = (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === OPERATOR)
    .map((call) => call[2] as string);
  expect(opBodies.some((b) => b.includes('[cliente] PAGO · normal') && b.includes('comprobante'))).toBe(true);
  expect(clientTexts()).toContain(PROOF_RECEIVED.es);
  expect(clientTexts()).not.toContain(NON_TEXT.es);
  // The extraction is kept on the booking for the operator's confirmar.
  const bookingWrites = (storage.sql.exec as jest.Mock).mock.calls.filter(
    (call) => String(call[0]).startsWith('INSERT INTO state') && call[1] === 'booking'
  );
  const saved = JSON.parse(bookingWrites[bookingWrites.length - 1][2] as string) as {
    proof?: { amount: number; currency: string; flag: string };
  };
  expect(saved.proof).toMatchObject({ amount: 150000, currency: 'COP', flag: '' });
});

test('an image without a held booking keeps today handoff', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await say(c, imageInbound('wamid.p2'));

  expect(readProof).not.toHaveBeenCalled();
  expect(clientTexts()).toContain(NON_TEXT.es);
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining('[image]'));
  expect(answer).not.toHaveBeenCalled();
});

function seedState(ctx: unknown, key: string, value: string): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    key,
    value
  );
}

const guardFetchMock = (handler: (body: Record<string, unknown>) => unknown) =>
  jest.fn(async (req: Request) => new Response(JSON.stringify(handler((await req.clone().json()) as Record<string, unknown>)), {
    status: 200,
  }));

test('past 12 bursts an hour the client gets one notice and nothing else happens', async () => {
  const { ctx, rows } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
  const now = Date.now();
  seedState(ctx, 'guardBursts', JSON.stringify(Array.from({ length: 12 }, () => now)));

  await say(c, inbound({ id: 'wamid.g1', text: 'hola uno' }));
  await say(c, inbound({ id: 'wamid.g2', text: 'hola dos' }));

  // One fixed notice for the window, and the messages are only stored.
  const paused = (sendText as jest.Mock).mock.calls.filter(
    (call) => call[1] === CLIENT && call[2] === GUARD_PAUSED.es
  );
  expect(paused).toHaveLength(1);
  expect(answer).not.toHaveBeenCalled();
  expect(runModel).not.toHaveBeenCalled();
  expect(
    (sendText as jest.Mock).mock.calls.some((call) => call[1] === OPERATOR)
  ).toBe(false);
  expect(rows.filter((r) => r.role === 'user')).toHaveLength(2);
});

test('past 40 bursts a day the day notice goes once and the window resets', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
  const now = Date.now();
  // All older than the rolling hour, all the same Bogota day (mocked): the
  // hour cap passes and the day cap blocks.
  seedState(
    ctx,
    'guardBursts',
    JSON.stringify(Array.from({ length: 40 }, (_, i) => now - (61 + i) * 60 * 1000))
  );

  await say(c, inbound({ id: 'wamid.g3', text: 'hola tres' }));
  await say(c, inbound({ id: 'wamid.g4', text: 'hola cuatro' }));

  const paused = (sendText as jest.Mock).mock.calls.filter(
    (call) => call[1] === CLIENT && call[2] === GUARD_PAUSED.es
  );
  expect(paused).toHaveLength(1);
  expect(answer).not.toHaveBeenCalled();
});

test('the exact deletion phrase still erases over the hourly limit', async () => {
  const { ctx, storage } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedState(ctx, 'guardBursts', JSON.stringify(Array.from({ length: 12 }, () => Date.now())));

  await c.receive(inbound({ id: 'wamid.g5', text: 'BORRAR MIS DATOS' }));

  expect(storage.deleteAll).toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
  expect(runModel).not.toHaveBeenCalled();
  expect(
    (sendText as jest.Mock).mock.calls.some((call) => call[1] === CLIENT && call[2] === GUARD_PAUSED.es)
  ).toBe(false);
});

test('the 6th voice note in a day goes untranscribed with no model call', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedState(ctx, 'guardVoice', JSON.stringify({ day: '2026-11-09', count: 5 }));

  await c.receive(inbound({ id: 'wamid.g6', type: 'audio', text: undefined, mediaId: 'media-6' }));

  expect(transcribe).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(
    env,
    CLIENT,
    expect.stringContaining('No pude escuchar tu nota de voz')
  );
  // The note keeps today's handoff like any untranscribed voice note.
  expect(sendText).toHaveBeenCalledWith(env, OPERATOR, expect.stringContaining('[audio]'));
});

test('the 4th receipt on one hold is forwarded unread with no vision call', async () => {
  const { ctx: holdCtx, c } = await holdConsultation();
  (forwardUnread as jest.Mock).mockResolvedValue({
    operatorText: 'comprobante sin leer',
    clientText: PROOF_RECEIVED.es,
  });
  seedState(holdCtx, 'guardProof', JSON.stringify({ hold: 'ev1', count: 3 }));

  await say(c, imageInbound('wamid.g7'));

  expect(readProof).not.toHaveBeenCalled();
  expect(forwardUnread).toHaveBeenCalledTimes(1);
  expect(clientTexts()).toContain(PROOF_RECEIVED.es);
  expect(clientTexts()).not.toContain(NON_TEXT.es);
});

test('past the Worker model limit every client gets the fallback and a handoff', async () => {
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'guard' && body.op === 'model') return { ok: false };
    if (body.action === 'guard' && body.op === 'handoff') return { ok: true };
    if (body.action === 'guard' && body.op === 'opmsg') return { send: true, firstOver: false, waiting: 0 };
    return { code: 'zz99' };
  });
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.g8', text: 'hola' }));

  expect(runModel).not.toHaveBeenCalled();
  expect(answer).not.toHaveBeenCalled();
  expect(clientTexts()).toContain('fallback');
  const notes = (await notePosts(fetchMock)).filter((p) => p.action === 'note');
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ name: 'cliente', tag: 'MENSAJE' });
  expect(notes[0].text as string).toContain('hola');
  // No command or operator note ever reaches the client.
  for (const t of clientTexts()) {
    expect(t.startsWith('/')).toBe(false);
  }
});

test('a long burst reaches the model capped while storage keeps the full text', async () => {
  const { ctx, rows } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'ok', booking: false, handoff: false });
  const long = 'x'.repeat(2500);
  seedMessage(ctx, 'wamid.g9a', 'user', long, AT);

  await say(c, inbound({ id: 'wamid.g9b', text: 'corto' }));

  // The fuzzy deletion check sees the joined burst capped at 2,000.
  const fuzzyCall = (runModel as jest.Mock).mock.calls[0];
  const fuzzyInput = fuzzyCall[2] as Array<{ role: string; content: string }>;
  expect(Math.max(...fuzzyInput.map((m) => m.content.length))).toBeLessThanOrEqual(2000);
  // Every history turn reaching the answer model is capped at 1,000.
  const history = (answer as jest.Mock).mock.calls[0][1] as Array<{ role: string; text: string }>;
  expect(history.length).toBeGreaterThan(0);
  expect(Math.max(...history.map((t) => t.text.length))).toBeLessThanOrEqual(1000);
  // Storage keeps the full text.
  const stored = rows.find((r) => r.id === 'wamid.g9a');
  expect(stored?.text).toHaveLength(2500);
});

test('a taken relay is never limited even when the registry denies everything', async () => {
  const fetchMock = guardFetchMock(() => ({ ok: false, send: false, firstOver: false, waiting: 99 }));
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  seedTaken(ctx, 'ab12', Date.now());

  await c.receive(inbound({ id: 'wamid.g10', text: 'hola?' }));
  await c.alarm();

  expect(answer).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(
    expect.objectContaining({ OPERATOR_PHONE: env.OPERATOR_PHONE }),
    OPERATOR,
    expect.stringContaining('[ab12]')
  );
});

test('two calendar failures inside 10 minutes send one handoff notice', async () => {
  let handoffs = 0;
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'register') return { name: 'ana' };
    if (body.action === 'guard' && body.op === 'handoff') {
      handoffs += 1;
      return handoffs === 1 ? { ok: true } : { ok: false };
    }
    if (body.action === 'guard' && body.op === 'opmsg') return { send: true, firstOver: false, waiting: 0 };
    if (body.action === 'guard' && body.op === 'model') return { ok: true };
    return { ok: true };
  });
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'first-call' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockResolvedValue({ ok: false, reason: 'calendar-down' });

  // First booking attempt hits a calendar outage.
  await say(c, inbound({ id: 'wamid.hd1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.hd2', text: 'quiero lograr X, uso Y' }));
  // Second booking attempt hits it again inside the 10-minute window.
  await say(c, inbound({ id: 'wamid.hd3', text: 'quiero agendar otra' }));
  await say(c, inbound({ id: 'wamid.hd4', text: 'quiero lograr Z, uso W' }));

  const notes = (await notePosts(fetchMock)).filter((p) => p.action === 'note');
  // One handoff notice total; every failure still tells its client.
  expect(notes.filter((n) => String(n.text).includes('agenda falló'))).toHaveLength(1);
  expect(clientTexts().filter((t) => t.includes('no responde')).length).toBeGreaterThanOrEqual(2);
});

test('two no-slot handoffs inside 10 minutes send one operator notice', async () => {
  let handoffs = 0;
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'register') return { name: 'ana' };
    if (body.action === 'guard' && body.op === 'handoff') {
      handoffs += 1;
      return handoffs === 1 ? { ok: true } : { ok: false };
    }
    if (body.action === 'guard' && body.op === 'opmsg') return { send: true, firstOver: false, waiting: 0 };
    if (body.action === 'guard' && body.op === 'model') return { ok: true };
    return { ok: true };
  });
  const bookingRegistryEnv = {
    ...BOOKING_ENV,
    REGISTRY: {
      idFromName: (name: string) => name,
      get: jest.fn(() => ({ fetch: fetchMock })),
    },
  };
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, bookingRegistryEnv as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'first-call' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockResolvedValue({ ok: true, active: null, slots: [] });

  // No free slot both times, so both intakes hand off via finishBooking.
  await say(c, inbound({ id: 'wamid.hf1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.hf2', text: 'quiero lograr X, uso Y' }));
  await say(c, inbound({ id: 'wamid.hf3', text: 'quiero agendar otra' }));
  await say(c, inbound({ id: 'wamid.hf4', text: 'quiero lograr Z, uso W' }));

  const notes = (await notePosts(fetchMock)).filter((p) => p.action === 'note');
  // FR5: at most one handoff notice per client every 10 minutes, but every
  // handoff still tells its client.
  expect(notes).toHaveLength(1);
  expect(clientTexts().filter((t) => t === 'confirm')).toHaveLength(2);
});

test('two booking cancels inside 10 minutes each send an operator note', async () => {
  let handoffs = 0;
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'register') return { name: 'ana' };
    if (body.action === 'guard' && body.op === 'handoff') {
      handoffs += 1;
      return handoffs === 1 ? { ok: true } : { ok: false };
    }
    if (body.action === 'guard' && body.op === 'opmsg') return { send: true, firstOver: false, waiting: 0 };
    if (body.action === 'guard' && body.op === 'model') return { ok: true };
    return { ok: true };
  });
  const bookingRegistryEnv = {
    ...BOOKING_ENV,
    REGISTRY: {
      idFromName: (name: string) => name,
      get: jest.fn(() => ({ fetch: fetchMock })),
    },
  };
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, bookingRegistryEnv as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'first-call' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev9', start: SLOT_A, end: SLOT_B, kind: 'booked' };
    if (body.action === 'release') return { ok: true, eventId: 'ev9', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });

  // First book-then-cancel cycle hands off; the rebooked cancel is throttled.
  await say(c, inbound({ id: 'wamid.hc1', text: 'quiero agendar una llamada' }));
  await say(c, inbound({ id: 'wamid.hc2', text: 'quiero lograr X, uso Y' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  await say(c, inbound({ id: 'wamid.hc3', text: 'el primero' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.hc4', text: 'mejor cancela' }));
  await say(c, inbound({ id: 'wamid.hc5', text: 'quiero agendar otra vez' }));
  await say(c, inbound({ id: 'wamid.hc6', text: 'quiero lograr Z, uso W' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  await say(c, inbound({ id: 'wamid.hc7', text: 'el primero' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.hc8', text: 'mejor cancela de nuevo' }));

  const notes = (await notePosts(fetchMock)).filter((p) => p.action === 'note');
  // Every booking event reaches the operator on its own note, even inside
  // the 10-minute handoff window; every cancel still tells its client.
  expect(notes.filter((n) => String(n.text).includes('Cita cancelada'))).toHaveLength(2);
  expect(notes).toHaveLength(4);
  expect(clientTexts().filter((t) => t.includes('cancelé'))).toHaveLength(2);
});

test('past the Worker model limit a held receipt falls back instead of going unread', async () => {
  // The burst-level admission passes, then the limit fills before the
  // vision reading: the inner denial must still fall back, never NON_TEXT.
  let models = 0;
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'register') return { name: 'ana' };
    if (body.action === 'guard' && body.op === 'model') {
      models += 1;
      return models === 1 ? { ok: true } : { ok: false };
    }
    if (body.action === 'guard' && body.op === 'handoff') return { ok: true };
    if (body.action === 'guard' && body.op === 'opmsg') return { send: true, firstOver: false, waiting: 0 };
    return { ok: true };
  });
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  seedState(
    ctx,
    'booking',
    JSON.stringify({
      service: 'consultation',
      lang: 'es',
      offered: [],
      phase: 'held',
      eventId: 'ev1',
      start: SLOT_A,
      createdAt: Date.now(),
      phone: CLIENT,
      name: 'Ana',
      brief: ['goal x'],
    })
  );

  await say(c, imageInbound('wamid.g11'));

  // The denied vision reading never runs and the file is not forwarded
  // unread: FR4 sends every client the fixed fallback sentence and a handoff.
  expect(readProof).not.toHaveBeenCalled();
  expect(forwardUnread).not.toHaveBeenCalled();
  expect(clientTexts()).toContain('fallback');
  expect(clientTexts()).not.toContain(NON_TEXT.es);
});

test('an over-limit voice note uses the conversation language', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedMessage(ctx, 'wamid.prior-g12', 'user', 'hola', AT);
  seedState(
    ctx,
    'intake',
    JSON.stringify({ lang: 'en', service: 'other', opening: 'hi', answers: [], asks: 0 })
  );
  seedState(ctx, 'guardVoice', JSON.stringify({ day: '2026-11-09', count: 5 }));

  await c.receive(inbound({ id: 'wamid.g12', type: 'audio', text: undefined, mediaId: 'media-12' }));

  expect(transcribe).not.toHaveBeenCalled();
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, expect.stringContaining('could not listen'));
});

test('the first message of a conversation hears the fixed opening before the answer', async () => {
  const { ctx, rows } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.o1', text: 'hola, quiero info' }));

  const texts = clientTexts();
  expect(texts[0]).toBe(OPENING.es);
  expect(texts).toContain('respuesta');
  expect(rows).toContainEqual(
    expect.objectContaining({ id: 'a-wamid.o1-opening', role: 'assistant', text: OPENING.es })
  );
});

test('the opening follows the language of the first message', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'answer-text', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.o2', text: 'hello, I want to book a session' }));

  const texts = clientTexts();
  expect(texts[0]).toBe(OPENING.en);
  expect(texts).toContain('answer-text');
});

test('the opening is sent only once per conversation', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.o3a', text: 'hola' }));
  await say(c, inbound({ id: 'wamid.o3b', text: 'sigues ahí?' }));

  expect(clientTexts().filter((t) => t === OPENING.es)).toHaveLength(1);
});

test('a number that writes after an erasure hears the opening again', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.o4a', text: 'hola' }));
  await c.receive(inbound({ id: 'wamid.o4b', text: 'BORRAR MIS DATOS' }));
  await say(c, inbound({ id: 'wamid.o4c', text: 'hola de nuevo', timestamp: AT + 60 }));

  expect(clientTexts().filter((t) => t === OPENING.es)).toHaveLength(2);
  expect(clientTexts()).toContain(ERASED.es);
});

test('the exact deletion phrase as first message sends only the erasure notice', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.o5', text: 'BORRAR MIS DATOS' }));

  expect(sendText).toHaveBeenCalledTimes(1);
  expect(sendText).toHaveBeenCalledWith(env, CLIENT, ERASED.es);
  expect(clientTexts()).not.toContain(OPENING.es);
});

test('the operator number never hears the opening', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await c.receive(inbound({ id: 'wamid.o6', from: OPERATOR, text: 'hola' }));

  expect(sendText).not.toHaveBeenCalledWith(env, OPERATOR, OPENING.es);
  expect(sendText).not.toHaveBeenCalledWith(env, OPERATOR, OPENING.en);
});

test('a taken conversation stays silent instead of sending the opening', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedTaken(ctx, 'ab12', Date.now());
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await c.receive(inbound({ id: 'wamid.o7', text: 'hola?', name: 'Ana' }));

  expect(answer).not.toHaveBeenCalled();
  expect(clientTexts()).not.toContain(OPENING.es);
  expect(clientTexts()).not.toContain(OPENING.en);
});

// A new topic classified into a capture reason asks the fixed first question:
// no model reply, no calendar call, no operator note yet.
test.each([
  ['support'],
  ['audit-fixes'],
  ['publish'],
  ['refund'],
  ['invoice'],
  ['data-rights'],
  ['human'],
  ['collab'],
  ['payment'],
] as Array<[string]>)('a new topic classified as %s asks its fixed first question', async (reason) => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue(reason);
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;

  await say(c, inbound({ id: 'wamid.r1-' + reason, text: 'hola, necesito ayuda' }));

  expect(clientTexts()).toEqual([OPENING.es, ask[reason][0]]);
  expect(classify).toHaveBeenCalledTimes(1);
  expect(answer).not.toHaveBeenCalled();
  expect(calendarCall).not.toHaveBeenCalled();
  expect(operatorBodies()).toHaveLength(0);
});

test('a complaint that already says what happened skips the question', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('complaint');
  const wa = (es as unknown as { wa: { fixed: Record<string, string>; closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r2', text: 'me cobraron dos veces y nadie responde' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.fixed.complaintAck, wa.closing.complaint]);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('RECLAMO');
  expect(ops[0]).toContain('prioridad alta');
  expect(ops[0]).toContain('me cobraron dos veces');
});

test('a short complaint is asked once, in the same message as the ack', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('complaint');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]>; fixed: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r3', text: 'todo mal' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.fixed.complaintAck + '\n' + wa.ask.complaint[0]]);
});

test('a support capture asks twice, then hands off with tag, priority and answers', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('support');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]>; closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r4a', text: 'se cayó el flujo' }));
  await say(c, inbound({ id: 'wamid.r4b', text: 'el proyecto atlas no carga' }));
  await say(c, inbound({ id: 'wamid.r4c', text: 'desde ayer y sí me frena' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.ask.support[0], wa.ask.support[1], wa.closing.support]);
  // The capture owns the follow-ups: nothing is classified twice.
  expect(classify).toHaveBeenCalledTimes(1);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('SOPORTE');
  expect(ops[0]).toContain('prioridad alta');
  expect(ops[0]).toContain('se cayó el flujo');
  expect(ops[0]).toContain('el proyecto atlas no carga');
  expect(ops[0]).toContain('desde ayer y sí me frena');
  expect(calendarCall).not.toHaveBeenCalled();
});

test('a human capture asks once, then hands off', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('human');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]>; closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r5a', text: 'necesito hablar con alguien' }));
  await say(c, inbound({ id: 'wamid.r5b', text: 'es sobre una alianza' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.ask.human[0], wa.closing.human]);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('PERSONA');
  expect(ops[0]).toContain('es sobre una alianza');
});

test('a new topic inside a capture closes it and is answered as a question', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValueOnce('human').mockResolvedValue('question');
  (checkTopic as jest.Mock).mockResolvedValueOnce('topic');
  (answer as jest.Mock).mockResolvedValue({ reply: 'Somos un laboratorio abierto', booking: false, handoff: false });
  const wa = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa;

  await say(c, inbound({ id: 'wamid.t1a', text: 'necesito hablar con alguien' }));
  await say(c, inbound({ id: 'wamid.t1b', text: 'dime cómo puedes ayudarme' }));

  // No handoff: nothing was gathered for the capture, so no operator note.
  expect(operatorBodies()).toHaveLength(0);
  expect(clientTexts()).toEqual([OPENING.es, wa.ask.human[0], 'Somos un laboratorio abierto']);
  expect(checkTopic).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    wa.ask.human[0],
    'dime cómo puedes ayudarme',
    'es'
  );
  expect(classify).toHaveBeenCalledTimes(2);
  expect(answer).toHaveBeenCalled();
});

test('an answer inside a capture keeps the ask and hands off as today', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('human');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]>; closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.t2a', text: 'necesito hablar con alguien' }));
  await say(c, inbound({ id: 'wamid.t2b', text: 'es sobre una alianza' }));

  expect(checkTopic).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    wa.ask.human[0],
    'es sobre una alianza',
    'es'
  );
  expect(clientTexts()).toEqual([OPENING.es, wa.ask.human[0], wa.closing.human]);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('PERSONA');
});

test('a new topic inside an intake closes it and is classified fresh', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValueOnce('first-call').mockResolvedValue('question');
  (checkTopic as jest.Mock).mockResolvedValueOnce('topic');
  (answer as jest.Mock).mockResolvedValue({ reply: 'Somos un laboratorio abierto', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.t3a', text: 'quiero agendar' }));
  expect(clientTexts()).toEqual([OPENING.es, 'ask']);

  await say(c, inbound({ id: 'wamid.t3b', text: '¿qué hacen ustedes?' }));

  expect(checkTopic).toHaveBeenCalledWith(
    expect.anything(),
    expect.anything(),
    'ask',
    '¿qué hacen ustedes?',
    'es'
  );
  expect(intake).not.toHaveBeenCalled();
  expect(classify).toHaveBeenCalledTimes(2);
  expect(clientTexts()).toContain('Somos un laboratorio abierto');
  expect(operatorBodies()).toHaveLength(0);
});

test('a topic change after an intake follow-up checks against that follow-up', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValueOnce('first-call').mockResolvedValue('question');
  (checkTopic as jest.Mock).mockResolvedValueOnce('answer').mockResolvedValueOnce('topic');
  (intake as jest.Mock).mockResolvedValueOnce({ status: 'more', reply: '¿A qué te dedicas?' });
  (answer as jest.Mock).mockResolvedValue({ reply: 'Somos un laboratorio abierto', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.t4a', text: 'quiero agendar' }));
  await say(c, inbound({ id: 'wamid.t4b', text: 'quiero automatizar reportes' }));
  expect(clientTexts()).toContain('¿A qué te dedicas?');

  await say(c, inbound({ id: 'wamid.t4c', text: '¿qué hacen ustedes?' }));

  expect(checkTopic).toHaveBeenLastCalledWith(
    expect.anything(),
    expect.anything(),
    '¿A qué te dedicas?',
    '¿qué hacen ustedes?',
    'es'
  );
  expect(intake).toHaveBeenCalledTimes(1);
  expect(classify).toHaveBeenCalledTimes(2);
  expect(clientTexts()).toContain('Somos un laboratorio abierto');
  expect(operatorBodies()).toHaveLength(0);
});

test('while held the handoff sends the away notice instead of the closing', async () => {
  const fetchMock = guardFetchMock((body) => {
    if (body.action === 'guard') {
      return (body as { op?: string }).op === 'quietHold' ? { held: true } : { ok: true };
    }
    return { name: 'ana', ok: true };
  });
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
  (classify as jest.Mock).mockResolvedValue('human');
  const wa = (es as unknown as {
    wa: { ask: Record<string, string[]>; closing: Record<string, string>; quiet: Record<string, string> };
  }).wa;

  await say(c, inbound({ id: 'wamid.r7a', text: 'necesito hablar con alguien' }));
  await say(c, inbound({ id: 'wamid.r7b', text: 'es sobre una alianza' }));

  const texts = clientTexts();
  expect(texts).toHaveLength(3);
  expect(texts[1]).toBe(wa.ask.human[0]);
  expect(texts[2]).not.toBe(wa.closing.human);
  expect(texts[2]).toContain(wa.quiet.awayNotice.split('{date}')[0]);
  // The agent flow continues: the note is still posted toward the operator.
  const payloads = await notePosts(fetchMock);
  expect(payloads).toContainEqual(expect.objectContaining({ action: 'note' }));
});

test('declining to answer still hands off with what was gathered', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('support');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]>; closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r6a', text: 'se cayó el flujo' }));
  await say(c, inbound({ id: 'wamid.r6b', text: 'no gracias' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.ask.support[0], wa.closing.support]);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('SOPORTE');
  expect(ops[0]).toContain('se cayó el flujo');
});

test('a long sentence starting with no stays an answer inside the capture', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('support');
  const wa = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa;

  await say(c, inbound({ id: 'wamid.r7a', text: 'se cayó el flujo' }));
  await say(c, inbound({ id: 'wamid.r7b', text: 'no puedo entrar al panel desde ayer' }));

  // Not a decline: the second fixed question is asked, the content is kept.
  expect(clientTexts()).toEqual([OPENING.es, wa.ask.support[0], wa.ask.support[1]]);
});

test.each([['first-call'], ['consultation']] as Array<[string]>)(
  'a new topic classified as %s starts the booking intake without booking',
  async (reason) => {
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, env as never);
    (classify as jest.Mock).mockResolvedValue(reason);

    await say(c, inbound({ id: 'wamid.r8-' + reason, text: 'quiero agendar' }));

    expect(clientTexts()).toEqual([OPENING.es, 'ask']);
    expect(calendarCall).not.toHaveBeenCalled();
    expect(operatorBodies()).toHaveLength(0);
  }
);

test('a flow intake that completes offers slots and tags the booking FLUJO', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('flow');

  await say(c, inbound({ id: 'wamid.r9a', text: 'quiero un flujo' }));
  expect(clientTexts()).toEqual([OPENING.es, 'ask']);

  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.r9b', text: 'automatizar reportes' }));

  // Self-booking: slots are offered and nobody is paged before a pick.
  const texts = clientTexts();
  expect(texts.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(texts).not.toContain('confirm');
  expect(operatorBodies()).toHaveLength(0);

  // Booking one of the slots carries the FLUJO reason to the operator.
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev9', start: SLOT_A, end: SLOT_B, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.r9c', text: 'el primero' }));

  const reserve = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'reserve');
  expect(reserve).toBeDefined();
  expect(reserve[1].description).toContain('FLUJO');
});

test('a tag from an aborted flow intake does not leak into the next booking note', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValueOnce('flow').mockResolvedValue('first-call');

  await say(c, inbound({ id: 'wamid.r10a', text: 'quiero una auditoría' }));
  (intake as jest.Mock).mockResolvedValueOnce({ status: 'handoff', reply: '' });
  await say(c, inbound({ id: 'wamid.r10b', text: 'mejor hablemos' }));

  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [] };
    return { ok: false, reason: 'calendar-down' };
  });
  await say(c, inbound({ id: 'wamid.r10c', text: 'quiero agendar la primera' }));
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.r10d', text: 'para la próxima semana' }));

  const ops = operatorBodies();
  expect(ops.length).toBeGreaterThan(0);
  expect(ops.some((b) => b.includes('FLUJO'))).toBe(false);
  expect(ops.some((b) => b.includes('AUDITOR'))).toBe(false);
});

test.each([
  ['vendor', 'no recibimos propuestas de venta'],
  ['off-topic', 'Solo puedo ayudarte con UniverLab'],
] as Array<[string, string]>)('a new topic classified as %s gets its fixed sentence with no handoff', async (reason, snippet) => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue(reason);

  await say(c, inbound({ id: 'wamid.r11-' + reason, text: 'qué hacen?' }));

  expect(clientTexts()).toEqual([OPENING.es, expect.stringContaining(snippet)]);
  expect(answer).not.toHaveBeenCalled();
  expect(calendarCall).not.toHaveBeenCalled();
  expect(operatorBodies()).toHaveLength(0);
});

test('a my-booking topic with an active hold shows it and offers move or cancel', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('my-booking');
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') {
      return {
        ok: true,
        active: { eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'hold', service: 'first-call', createdAt: Date.now() },
        slots: [],
      };
    }
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.r12', text: 'cuándo es mi cita' }));

  expect(clientTexts()).toEqual([OPENING.es, expect.stringContaining('Ya tienes un espacio reservado')]);
  expect(clientTexts()[1]).toContain('moverlo o cancelarlo');
  expect(operatorBodies()).toHaveLength(0);
});

test('a my-booking topic with nothing booked says so and offers to book', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('my-booking');

  await say(c, inbound({ id: 'wamid.r13', text: 'cuándo es mi cita' }));

  expect(clientTexts()).toEqual([OPENING.es, expect.stringContaining('No veo ninguna reserva')]);
  expect(operatorBodies()).toHaveLength(0);
});

test('a named open tool bypasses the model answer', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('open-source');

  (answer as jest.Mock).mockResolvedValue({ reply: 'mira https://evil.example/x', booking: false, handoff: true });
  await say(c, inbound({ id: 'wamid.r14', text: 'cómo instalo canopy' }));

  expect(clientTexts()).toEqual([OPENING.es, expect.stringContaining('install.univerlab.org/canopy')]);
  expect(clientTexts()[1]).toContain('/canopy/docs/installation/');
  expect(operatorBodies()).toHaveLength(0);
});

test('a named tool reported broken starts the bug capture, then hands off', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('open-source');
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;

  (answer as jest.Mock).mockResolvedValue({ reply: 'mira https://evil.example/x', booking: false, handoff: true });
  await say(c, inbound({ id: 'wamid.r14c', text: 'canopy crashes on startup every time' }));

  expect(clientTexts()).toEqual([OPENING.es, ask['open-source-bug'][0]]);
  expect(operatorBodies()).toHaveLength(0);

  await say(c, inbound({ id: 'wamid.r14d', text: 'canopy 1.2 en linux, se cae al arrancar el grafo' }));

  expect(clientTexts().some((t) => t.includes('reporte'))).toBe(true);
  expect(operatorBodies()).toHaveLength(1);
});

test('a named-tool feature request starts the bug capture, then hands off', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('open-source');
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;

  (answer as jest.Mock).mockResolvedValue({ reply: 'mira https://evil.example/x', booking: false, handoff: true });
  await say(c, inbound({ id: 'wamid.r14fr1', text: 'una funcionalidad para canopy: exportar el grafo' }));

  expect(clientTexts()).toEqual([OPENING.es, ask['open-source-bug'][0]]);
  expect(operatorBodies()).toHaveLength(0);

  await say(c, inbound({ id: 'wamid.r14fr2', text: 'canopy 1.2 en linux, quiero exportar el grafo a pdf' }));

  expect(clientTexts().some((t) => t.includes('reporte'))).toBe(true);
  expect(operatorBodies()).toHaveLength(1);
});

test('a what-is question about a tool keeps the fact dump', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('open-source');

  (answer as jest.Mock).mockResolvedValue({ reply: 'mira https://evil.example/x', booking: false, handoff: true });
  await say(c, inbound({ id: 'wamid.r14e', text: 'dónde está la página de graphs de canopy' }));

  expect(clientTexts()).toEqual([OPENING.es, expect.stringContaining('https://univerlab.org/canopy/docs/graphs/')]);
  expect(operatorBodies()).toHaveLength(0);
});

test('a tool-less open-source question hands off with the fallback and the handoff offer', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('open-source');
  const wa = (es as unknown as { wa: { fixed: Record<string, string>; tools: Record<string, string> } }).wa;

  (answer as jest.Mock).mockResolvedValue({ reply: 'mira https://evil.example/x', booking: false, handoff: true });
  await say(c, inbound({ id: 'wamid.r14b', text: 'cómo instalo mi impresora' }));

  expect(clientTexts()).toEqual([OPENING.es, wa.fixed.openSourceFallback + ' ' + wa.tools.caseOffer]);
  expect(operatorBodies()).toHaveLength(0);
});

test('an off-topic classification still answers a message naming a lab tool', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('off-topic');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta del modelo', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.r14f1', text: 'Estoy probando la herramienta de facet' }));
  await say(c, inbound({ id: 'wamid.r14f2', text: 'FacetMedia', timestamp: AT + 60 }));

  expect(clientTexts()).toEqual([
    OPENING.es,
    expect.stringContaining('uv tool install facetmedia'),
    expect.stringContaining('uv tool install facetmedia'),
  ]);
  expect(answer).toHaveBeenCalledTimes(2);
  expect(operatorBodies()).toHaveLength(0);
});

test('an off-topic classification still starts the bug capture for a named tool', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('off-topic');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta del modelo', booking: false, handoff: false });
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;

  await say(c, inbound({ id: 'wamid.r14f3', text: 'facetmedia se crashea al abrir' }));

  expect(clientTexts()).toEqual([OPENING.es, ask['open-source-bug'][0]]);
  expect(operatorBodies()).toHaveLength(0);
});

test('an off-topic message without a tool name stays off-topic after a tool question', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('off-topic');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta del modelo', booking: false, handoff: false });
  const wa = (es as unknown as { wa: { fixed: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.r14f4', text: '¿quién ganó el partido?' }));
  await say(c, inbound({ id: 'wamid.r14f5', text: 'Estoy probando la herramienta de facet', timestamp: AT + 60 }));
  await say(c, inbound({ id: 'wamid.r14f6', text: '¿quién ganó el partido?', timestamp: AT + 120 }));

  expect(clientTexts()).toEqual([
    OPENING.es,
    wa.fixed.offTopic,
    expect.stringContaining('uv tool install facetmedia'),
    wa.fixed.offTopic,
  ]);
  expect(answer).toHaveBeenCalledTimes(1);
  expect(operatorBodies()).toHaveLength(0);
});

test('the exact deletion phrase wins over an open capture', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('support');

  await say(c, inbound({ id: 'wamid.r15a', text: 'se cayó el flujo' }));
  await c.receive(inbound({ id: 'wamid.r15b', text: 'BORRAR MIS DATOS' }));

  expect(clientTexts()).toContain(ERASED.es);
  expect(operatorBodies().some((b) => b.includes('SOPORTE'))).toBe(false);

  (classify as jest.Mock).mockResolvedValue('human');
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;
  await say(c, inbound({ id: 'wamid.r15c', text: 'hola de nuevo' }));
  expect(clientTexts()).toContain(ask.human[0]);
});

function operatorBodies(): string[] {
  return (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === OPERATOR)
    .map((call) => call[2] as string);
}

function seedDeliveryBooking(ctx: unknown): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'booking',
    JSON.stringify({
      service: 'delivery',
      lang: 'es',
      offered: [SLOT_A, SLOT_B],
      phase: 'offered',
      createdAt: AT * 1000,
      phone: CLIENT,
      name: 'ana',
      brief: ['auditoría atlas'],
    })
  );
}

function deliveryCalendar(): void {
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string; startIso?: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'evd', start: SLOT_A, kind: 'booked' };
    if (body.action === 'move') return { ok: true, eventId: 'evd', start: body.startIso, kind: 'booked' };
    if (body.action === 'release') return { ok: true, eventId: 'evd', start: SLOT_A };
    return { ok: false, reason: 'calendar-down' };
  });
}

test('an audit-delivery request asks which audit and hands off tagged ENTREGA', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (classify as jest.Mock).mockResolvedValue('audit-delivery');
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;

  await say(c, inbound({ id: 'wamid.d0a', text: 'quiero agendar la entrega de mi auditoría' }));
  expect(clientTexts()).toEqual([OPENING.es, ask['audit-delivery'][0]]);

  await say(c, inbound({ id: 'wamid.d0b', text: 'la del atlas' }));
  expect(clientTexts()).toContain(ask['audit-delivery'][1]);

  await say(c, inbound({ id: 'wamid.d0c', text: 'nada más' }));
  expect(operatorBodies().some((b) => b.includes('ENTREGA'))).toBe(true);
  expect(clientTexts().some((t) => t.includes('solicitud de entrega'))).toBe(true);
});

test('a delivery pick without authorisation hands off and books nothing', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  seedDeliveryBooking(ctx);
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });

  await say(c, inbound({ id: 'wamid.d1', text: 'el primero' }));

  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
  expect(clientTexts().some((t) => t.includes('cupos nuevos'))).toBe(true);
  expect(operatorBodies().some((b) => b.includes('Límite de agenda'))).toBe(true);
});

test('operatorDelivery authorises and offers 60-minute slots', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);

  const res = await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });

  expect(res).toEqual({ ok: true });
  expect(calendarCall).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ action: 'status', service: 'delivery', minutes: 60 })
  );
  const offers = clientTexts().filter((t) => t.includes('1) '));
  expect(offers).toHaveLength(1);
  expect(offers[0]).toContain('2) ');
});

test('an authorised delivery books direct, consumes the authorisation and reports already', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  deliveryCalendar();
  await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });

  await say(c, inbound({ id: 'wamid.d2', text: 'el primero' }));

  expect(calendarCall).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({
      action: 'reserve',
      service: 'delivery',
      minutes: 60,
      summary: 'Entrega de auditoría · ana',
    })
  );
  expect(clientTexts().some((t) => t.includes('entrega de tu auditoría'))).toBe(true);
  expect(clientTexts().some((t) => t.includes('Por confirmar') || t.includes('comprobante'))).toBe(false);
  expect(operatorBodies().some((b) => b.includes('Entrega agendada'))).toBe(true);

  // One authorisation books once: a second /delivery reports the booking.
  const offersBefore = clientTexts().filter((t) => t.includes('1) ')).length;
  const again = await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });
  expect(again).toEqual({ ok: true, already: true });
  expect(clientTexts().filter((t) => t.includes('1) '))).toHaveLength(offersBefore);
});

test('a booked delivery moves and cancels like any other booking', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  deliveryCalendar();
  await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  await say(c, inbound({ id: 'wamid.d3a', text: 'el primero' }));

  (decide as jest.Mock).mockResolvedValue({ action: 'move', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.d3b', text: 'mejor muévela' }));
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });
  await say(c, inbound({ id: 'wamid.d3c', text: 'la segunda' }));

  expect(calendarCall).toHaveBeenCalledWith(
    expect.anything(),
    expect.objectContaining({ action: 'move', summary: 'Entrega de auditoría · ana' })
  );
  expect(operatorBodies().some((b) => b.includes('Entrega movida'))).toBe(true);

  (decide as jest.Mock).mockResolvedValue({ action: 'cancel', slot: -1, date: '' });
  await say(c, inbound({ id: 'wamid.d3d', text: 'mejor cancela' }));

  expect(calendarCall).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'release' }));
  expect(operatorBodies().some((b) => b.includes('Cita cancelada'))).toBe(true);
  expect(operatorBodies().some((b) => b.includes('estaba pagada'))).toBe(false);
  expect(clientTexts().some((t) => t.includes('cancelé'))).toBe(true);
});

test('a failed /delivery leaves no authorisation behind', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string; startIso?: string }) => {
    if (body.action === 'status') return { ok: false, reason: 'calendar-down' };
    if (body.action === 'reserve') return { ok: true, eventId: 'evd', start: body.startIso, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });

  const res = await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });
  expect(res).toEqual({ ok: false });

  // The failed authorisation must not book: a later pick hands off instead.
  seedDeliveryBooking(ctx);
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 1, date: '' });
  await say(c, inbound({ id: 'wamid.d4', text: 'el primero' }));

  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
  expect(clientTexts().some((t) => t.includes('cupos nuevos'))).toBe(true);
  expect(operatorBodies().some((b) => b.includes('Límite de agenda'))).toBe(true);
});

test('a /delivery while the delivery is already booked reports it', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') {
      return {
        ok: true,
        active: {
          eventId: 'evd',
          start: SLOT_A,
          end: SLOT_A,
          kind: 'booked',
          service: 'delivery',
          createdAt: AT * 1000,
        },
        slots: [],
      };
    }
    return { ok: false, reason: 'calendar-down' };
  });

  const res = await c.control({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });

  expect(res).toEqual({ ok: true, already: true });
  expect(clientTexts().some((t) => t.includes('Ya tienes un espacio reservado'))).toBe(true);
});

test('a lost delivery race without authorisation hands off instead of re-offering', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'move') return { ok: false, reason: 'no-booking' };
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    return { ok: false, reason: 'calendar-down' };
  });
  // A booked delivery whose authorisation was already consumed; the event
  // vanished (hand-deleted), so the move finds no booking.
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'booking',
    JSON.stringify({
      service: 'delivery',
      lang: 'es',
      offered: [SLOT_A, SLOT_B],
      phase: 'booked',
      eventId: 'evd',
      start: SLOT_A,
      createdAt: AT * 1000,
      phone: CLIENT,
      name: 'ana',
      brief: ['auditoría atlas'],
    })
  );
  (decide as jest.Mock).mockResolvedValue({ action: 'pick', slot: 2, date: '' });

  await say(c, inbound({ id: 'wamid.d5', text: 'la segunda' }));

  expect(clientTexts().some((t) => t.includes('1) '))).toBe(false);
  expect(clientTexts().some((t) => t.includes('cupos nuevos'))).toBe(true);
  expect(operatorBodies().some((b) => b.includes('Límite de agenda'))).toBe(true);
});


test('a bare greeting after the opening gets no second message and no model call', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);

  await say(c, inbound({ id: 'wamid.g1', text: 'hola' }));

  expect(clientTexts()).toEqual([OPENING.es]);
  expect(classify).not.toHaveBeenCalled();
  expect(operatorBodies()).toHaveLength(0);
});

test('a later bare greeting gets the fixed greeting, never a handoff', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('off-topic');

  await say(c, inbound({ id: 'wamid.g2a', text: 'qué hacen?' }));
  (classify as jest.Mock).mockClear();
  await say(c, inbound({ id: 'wamid.g2b', text: 'buenas tardes' }));

  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain('Cuéntame en qué te puedo ayudar');
  expect(classify).not.toHaveBeenCalled();
  expect(operatorBodies()).toHaveLength(0);
});

function seedBooking(ctx: unknown, over: Record<string, unknown> = {}): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'booking',
    JSON.stringify({
      service: 'consultation',
      lang: 'es',
      offered: [],
      phase: 'held',
      createdAt: AT * 1000,
      reminded: true,
      eventId: 'ev-h1',
      start: SLOT_A,
      phone: CLIENT,
      name: 'ana',
      brief: ['consulta de flujos'],
      ...over,
    })
  );
}

function seedName(ctx: unknown, name: string): void {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => unknown } } }).storage;
  storage.sql.exec(
    'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    'name',
    name
  );
}

function answerSummaries(): string[] {
  return (answer as jest.Mock).mock.calls.map((call) => call[7] as string);
}

function answerHistories(): Array<Array<{ text: string }>> {
  return (answer as jest.Mock).mock.calls.map((call) => call[1] as Array<{ text: string }>);
}

function fetchSummary(c: Conversation): Promise<{ lastAt: number | null; phase: string | null }> {
  return c
    .fetch(
      new Request('https://conversation/control', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'summary' }),
      })
    )
    .then((r) => r.json());
}

test('a message after the window opens a fresh session the model cannot see back into', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'r', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.s1', text: 'quiero una consultoria de flujos' }));
  // Past the 6h window, with a matching client clock.
  const later = AT + 7 * 3600 + 60;
  (Date.now as jest.Mock).mockReturnValue(later * 1000);
  await say(c, inbound({ id: 'wamid.s2', text: 'cuanto cuesta la primera llamada', timestamp: later }));

  const histories = answerHistories();
  expect(histories).toHaveLength(2);
  expect(histories[0].some((t) => t.text.includes('consultoria'))).toBe(true);
  expect(histories[1].some((t) => t.text.includes('consultoria'))).toBe(false);
  expect(histories[1].some((t) => t.text.includes('primera llamada'))).toBe(true);

  // The closing summary is stored once and reused, not recomputed per message.
  const summaries = answerSummaries();
  expect(summaries[0]).toBe('');
  expect(summaries[1]).toContain('consultoria');
  await say(c, inbound({ id: 'wamid.s3', text: 'y cuanto dura', timestamp: later + 60 }));
  expect(answerSummaries()[2]).toBe(summaries[1]);
});

test('a held booking survives the window roll and /new', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedBooking(ctx);
  seedName(ctx, 'ana');
  (answer as jest.Mock).mockResolvedValue({ reply: 'r', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.h1', text: 'hola, sigo por aqui' }));
  const later = AT + 7 * 3600 + 60;
  (Date.now as jest.Mock).mockReturnValue(later * 1000);
  await say(c, inbound({ id: 'wamid.h2', text: 'cuanto falta para mi cita', timestamp: later }));

  // The hold is a commitment: it survives the session change.
  expect(await fetchSummary(c)).toMatchObject({ phase: 'apartado' });

  // /new keeps the commitment while answering with the fixed sentence.
  const classifyCalls = (classify as jest.Mock).mock.calls.length;
  await say(c, inbound({ id: 'wamid.h3', text: ' /NEW ', timestamp: later + 120 }));
  const fresh = (es as unknown as { wa: { fixed: { newSession: string } } }).wa.fixed.newSession;
  expect(clientTexts()).toContain(fresh);
  expect((classify as jest.Mock).mock.calls.length).toBe(classifyCalls);
  expect(await fetchSummary(c)).toMatchObject({ phase: 'apartado' });
});

test('an offered booking is dropped at the session boundary and the topic starts fresh', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  seedBooking(ctx, { phase: 'offered', eventId: undefined, start: undefined });
  (answer as jest.Mock).mockResolvedValue({ reply: 'r', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.o1', text: 'quiero mover mi horario' }));
  const later = AT + 7 * 3600 + 60;
  (Date.now as jest.Mock).mockReturnValue(later * 1000);
  await say(c, inbound({ id: 'wamid.o2', text: 'cuanto cuesta la consulta', timestamp: later }));

  // The offer did not survive, so the message took the question path with a
  // fresh history that carries the old booking only in the reused summary.
  expect(await fetchSummary(c)).toMatchObject({ phase: null });
  const histories = answerHistories();
  expect(histories).toHaveLength(1);
  expect(histories[0].some((t) => t.text.includes('mover mi horario'))).toBe(false);
  expect(answerSummaries()[0]).toContain('offered');
});

test('/new closes an open capture with the fixed sentence and never classifies', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('support');
  (answer as jest.Mock).mockResolvedValue({ reply: 'r', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.n1', text: 'necesito ayuda con mi proyecto' }));
  const ask = (es as unknown as { wa: { ask: Record<string, string[]> } }).wa.ask;
  expect(clientTexts()).toContain(ask.support[0]);
  const classifyCalls = (classify as jest.Mock).mock.calls.length;

  await say(c, inbound({ id: 'wamid.n2', text: ' /NEW ' }));
  const fresh = (es as unknown as { wa: { fixed: { newSession: string } } }).wa.fixed.newSession;
  expect(clientTexts()).toContain(fresh);
  expect((classify as jest.Mock).mock.calls.length).toBe(classifyCalls);

  // The capture is closed: the next message classifies fresh instead of
  // answering the abandoned capture.
  (classify as jest.Mock).mockResolvedValue('question');
  await say(c, inbound({ id: 'wamid.n3', text: 'cuanto cuesta' }));
  expect((classify as jest.Mock).mock.calls.length).toBe(classifyCalls + 1);
  const texts = clientTexts();
  expect(texts[texts.length - 1]).toBe('r');
  const freshHistory = answerHistories()[0];
  expect(freshHistory.some((turn) => turn.text.includes('necesito ayuda con mi proyecto'))).toBe(false);
  expect(freshHistory.some((turn) => turn.text.includes('cuanto cuesta'))).toBe(true);
});

function termsState(ctx: unknown, key: string): unknown[] {
  const storage = (ctx as { storage: { sql: { exec: (...args: unknown[]) => { toArray: () => unknown[] } } } }).storage;
  return storage.sql.exec('SELECT value FROM state WHERE key = ?', key).toArray();
}

test('no terms notice when the stored version is unchanged', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, { ...env, TERMS_VERSION: '1' } as never);
  seedMessage(ctx, 'wamid.tc0', 'user', 'hola', AT);
  seedState(ctx, 'termsVersion', '1');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.tc1', text: 'cuanto cuesta' }));

  expect(clientTexts()).toEqual(['respuesta']);
});

test('one terms notice after a version change and none on the next message', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, { ...env, TERMS_VERSION: '2' } as never);
  seedMessage(ctx, 'wamid.tc0', 'user', 'hola', AT);
  seedState(ctx, 'termsVersion', '1');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.tc1', text: 'cuanto cuesta' }));

  const changed = (es as unknown as { wa: { fixed: { termsChanged: string } } }).wa.fixed.termsChanged;
  expect(clientTexts()).toEqual([changed + '\n\n' + 'respuesta']);
  expect(termsState(ctx, 'termsVersion')).toEqual([{ value: '2' }]);

  await say(c, inbound({ id: 'wamid.tc2', text: 'y otra cosa', timestamp: AT + 60 }));

  expect(clientTexts()).toEqual([changed + '\n\n' + 'respuesta', 'respuesta']);
  expect(termsState(ctx, 'termsVersion')).toEqual([{ value: '2' }]);
});

test('no terms notice for a pre-existing client right after deploy', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, { ...env, TERMS_VERSION: '2' } as never);
  seedMessage(ctx, 'wamid.tc0', 'user', 'hola', AT);
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

  await say(c, inbound({ id: 'wamid.tc1', text: 'cuanto cuesta' }));

  expect(clientTexts()).toEqual(['respuesta']);
  expect(termsState(ctx, 'termsVersion')).toEqual([{ value: '2' }]);
});

test('keeps the terms notice pending when WhatsApp rejects the reply', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, { ...env, TERMS_VERSION: '2' } as never);
  seedMessage(ctx, 'wamid.tc0', 'user', 'hola', AT);
  seedState(ctx, 'termsVersion', '1');
  (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });
  (sendText as jest.Mock).mockResolvedValueOnce(false);
  const changed = (es as unknown as { wa: { fixed: { termsChanged: string } } }).wa.fixed.termsChanged;

  await say(c, inbound({ id: 'wamid.tc1', text: 'cuanto cuesta' }));

  // The rejected send marks nothing sent, and without a registry the
  // one-time news ask is skipped: the notice stays pending and joins
  // the next reply instead.
  expect(clientTexts()).toEqual([changed + '\n\n' + 'respuesta']);
  expect(termsState(ctx, 'termsVersion')).toEqual([{ value: '1' }]);
  expect(termsState(ctx, 'termsNoticePending')).toEqual([{ value: '1' }]);

  await say(c, inbound({ id: 'wamid.tc2', text: 'y otra cosa', timestamp: AT + 60 }));

  expect(clientTexts()).toEqual([changed + '\n\n' + 'respuesta', changed + '\n\n' + 'respuesta']);
  expect(termsState(ctx, 'termsVersion')).toEqual([{ value: '2' }]);
  expect(termsState(ctx, 'termsNoticePending')).toEqual([]);
});

// Every handoff leaves exactly one JSON log line shaped
// {event: 'handoff', cause, lang, route, contactKey}. The tests below pin
// the cause per path and prove no phone number or message text reaches
// the log: the contact key is a one-way hash, nothing else is logged.
function handoffLines(spy: jest.SpyInstance): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  for (const call of spy.mock.calls) {
    for (const arg of call) {
      if (typeof arg !== 'string') continue;
      try {
        const parsed = JSON.parse(arg) as Record<string, unknown>;
        if (parsed.event === 'handoff') out.push(parsed as Record<string, string>);
      } catch {
        /* not a JSON log line */
      }
    }
  }
  return out;
}

function expectSingleHandoff(
  spy: jest.SpyInstance,
  cause: string,
  secrets: string[]
): Record<string, string> {
  const lines = handoffLines(spy);
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ event: 'handoff', cause });
  expect(lines[0].contactKey).toMatch(/^[0-9a-f]{8}$/);
  expect(typeof lines[0].lang).toBe('string');
  expect(typeof lines[0].route).toBe('string');
  const body = JSON.stringify(lines[0]);
  expect(body).not.toContain(CLIENT);
  for (const secret of secrets) expect(body).not.toContain(secret);
  return lines[0];
}

test('a classified human capture hands off with capture:human and no PII in the log', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('human');
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await say(c, inbound({ id: 'wamid.h1', text: 'necesito ayuda con un pago' }));
    await say(c, inbound({ id: 'wamid.h2', text: 'no, mejor no' }));
    const line = expectSingleHandoff(spy, 'capture:human', ['necesito ayuda', 'mejor no']);
    expect(line).toMatchObject({ lang: 'es', route: 'capture' });
  } finally {
    spy.mockRestore();
  }
});

test('a model handoff flag logs model-handoff without client content', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (answer as jest.Mock).mockResolvedValue({
    reply: 'Te paso con una persona',
    booking: false,
    handoff: true,
  });
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await say(c, inbound({ id: 'wamid.m1', text: 'quiero hablar con una persona' }));
    const line = expectSingleHandoff(spy, 'model-handoff', [
      'quiero hablar con una persona',
      'Te paso con una persona',
    ]);
    expect(line).toMatchObject({ lang: 'es', route: 'question' });
  } finally {
    spy.mockRestore();
  }
});

test('an empty model follow-up logs reply-check-failed', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('first-call');
  (intake as jest.Mock).mockResolvedValue({ status: 'more', reply: '' });
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await say(c, inbound({ id: 'wamid.r1', text: 'quiero agendar una llamada' }));
    await say(c, inbound({ id: 'wamid.r2', text: 'quiero lograr equis' }));
    const line = expectSingleHandoff(spy, 'reply-check-failed', ['quiero lograr equis']);
    expect(line).toMatchObject({ lang: 'es', route: 'intake' });
  } finally {
    spy.mockRestore();
  }
});

test('an intake brief with no slots logs booking-confirm', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, BOOKING_ENV as never);
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: true, service: 'first-call' });
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  (calendarCall as jest.Mock).mockResolvedValue({ ok: true, active: null, slots: [] });
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await say(c, inbound({ id: 'wamid.k1', text: 'quiero agendar una llamada' }));
    await say(c, inbound({ id: 'wamid.k2', text: 'quiero lograr equis, uso ye' }));
    const line = expectSingleHandoff(spy, 'booking-confirm', ['quiero lograr equis']);
    expect(line).toMatchObject({ lang: 'es', route: 'booking' });
  } finally {
    spy.mockRestore();
  }
});

test('an untranscribable voice note logs voice-untranscribed', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await c.receive(inbound({ id: 'wamid.v1', type: 'audio', text: undefined }));
    const line = expectSingleHandoff(spy, 'voice-untranscribed', [VOICE_HANDOFF.es, VOICE_HANDOFF.en]);
    expect(line).toMatchObject({ lang: 'es', route: 'voice' });
  } finally {
    spy.mockRestore();
  }
});

test('a classifier model failure logs classifier-fallback-human after the capture', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockImplementation(async (...args: unknown[]) => {
    (args[5] as () => void)();
    return 'human';
  });
  const spy = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await say(c, inbound({ id: 'wamid.cf1', text: 'necesito ayuda' }));
    await say(c, inbound({ id: 'wamid.cf2', text: 'sí' }));
    const line = expectSingleHandoff(spy, 'classifier-fallback-human', ['necesito ayuda', 'sí']);
    expect(line).toMatchObject({ lang: 'es', route: 'capture' });
  } finally {
    spy.mockRestore();
  }
});

// The cookieless funnel: every milestone and every handoff to a person
// counts exactly one aggregate point, with the bubble page code (or direct)
// as origin. If the conversation wiring is removed these tests go red.
describe('whatsapp funnel wiring', () => {
  interface FunnelPoint {
    indexes: string[];
    blobs: string[];
    doubles: number[];
  }
  function funnelEnv(base: Record<string, unknown>): { env: Record<string, unknown>; points: FunnelPoint[] } {
    const points: FunnelPoint[] = [];
    return {
      env: {
        ...base,
        WA_FUNNEL: {
          writeDataPoint: (p: FunnelPoint): void => {
            points.push(p);
          },
        },
      },
      points,
    };
  }
  function funnelEvents(points: FunnelPoint[]): string[] {
    return points.map((p) => p.indexes[0]);
  }
  function handoffBlobs(points: FunnelPoint[]): string[][] {
    return points.filter((p) => p.indexes[0] === 'wa_handoff').map((p) => p.blobs);
  }

  test('first contact counts once with the bubble page code as origin', async () => {
    const { ctx } = makeCtx();
    const { env: fenv, points } = funnelEnv(env);
    const c = new Conversation(ctx as never, fenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.w1', text: 'Hola, vengo de la página canopy' }));

    expect(points.filter((p) => p.indexes[0] === 'wa_first_contact')).toEqual([
      {
        indexes: ['wa_first_contact'],
        blobs: ['wa_first_contact', 'first_contact', 'canopy', '', '', '', '', ''],
        doubles: [1],
      },
    ]);
    // A second message from the same chat is not a new first contact.
    await say(c, inbound({ id: 'wamid.w2', text: 'otra cosa', timestamp: AT + 60 }));
    expect(points.filter((p) => p.indexes[0] === 'wa_first_contact')).toHaveLength(1);
  });

  test('a model handoff counts separately with the route as stage', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ name: 'ana' }), { status: 200 }));
    const { ctx } = makeCtx();
    const { env: fenv, points } = funnelEnv(REGISTRY_ENV(fetchMock));
    const c = new Conversation(ctx as never, fenv as never);
    (answer as jest.Mock).mockResolvedValue({
      reply: 'Te paso con una persona',
      booking: false,
      handoff: true,
    });

    await say(c, inbound({ id: 'wamid.w3', text: 'quiero hablar con una persona' }));

    expect(funnelEvents(points)).toContain('wa_first_contact');
    expect(handoffBlobs(points)).toEqual([['wa_handoff', 'question', 'direct', '', '', '', '', '']]);
  });

  test('a capture handoff counts with the capture route as stage', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ name: 'ana' }), { status: 200 }));
    const { ctx } = makeCtx();
    const { env: fenv, points } = funnelEnv(REGISTRY_ENV(fetchMock));
    const c = new Conversation(ctx as never, fenv as never);
    (classify as jest.Mock).mockImplementation(async (...args: unknown[]) => {
      (args[5] as () => void)();
      return 'human';
    });

    await say(c, inbound({ id: 'wamid.w4', text: 'necesito ayuda' }));
    await say(c, inbound({ id: 'wamid.w5', text: 'sí', timestamp: AT + 60 }));

    expect(handoffBlobs(points)).toEqual([['wa_handoff', 'capture', 'direct', '', '', '', '', '']]);
  });

  test('a no-slot booking handoff counts with the booking stage', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ name: 'ana' }), { status: 200 }));
    const bookingRegistryEnv = {
      ...BOOKING_ENV,
      REGISTRY: {
        idFromName: (name: string) => name,
        get: jest.fn(() => ({ fetch: fetchMock })),
      },
    };
    const { ctx } = makeCtx();
    const { env: fenv, points } = funnelEnv(bookingRegistryEnv);
    const c = new Conversation(ctx as never, fenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: false, service: 'first-call' });
    (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
    (calendarCall as jest.Mock).mockResolvedValue({ ok: true, active: null, slots: [] });

    await say(c, inbound({ id: 'wamid.w6', text: 'quiero agendar una llamada' }));
    await say(c, inbound({ id: 'wamid.w7', text: 'quiero lograr X, uso Y', timestamp: AT + 60 }));

    expect(handoffBlobs(points)).toEqual([['wa_handoff', 'booking', 'direct', '', '', '', '', '']]);
  });

  test('an auto-confirmed hold counts payment verified before booking confirmed', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ name: 'ana' }), { status: 200 }));
    const { ctx, storage } = makeCtx();
    const { env: fenv, points } = funnelEnv({
      ...BOOKING_ENV,
      REGISTRY: {
        idFromName: (name: string) => name,
        get: jest.fn(() => ({ fetch: fetchMock })),
      },
    });
    const c = new Conversation(ctx as never, fenv as never);
    storage.sql.exec(
      'INSERT INTO state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      'booking',
      JSON.stringify({
        lang: 'es',
        service: 'first-call',
        phase: 'held',
        eventId: 'ev1',
        start: SLOT_A,
        createdAt: Date.now() - 2 * 3600 * 1000,
        reminded: true,
        phone: CLIENT,
        name: '',
        brief: [],
        offered: [SLOT_A],
      })
    );
    (calendarCall as jest.Mock).mockResolvedValue({ ok: true, confirmed: true });

    await c.alarm();

    expect(funnelEvents(points)).toEqual(['wa_payment_verified', 'wa_booking_confirmed']);
    expect(points[0].blobs).toEqual(['wa_payment_verified', 'payment_verified', 'direct', '', '', '', '', '']);
    expect(points[1].blobs).toEqual(['wa_booking_confirmed', 'booking_confirmed', 'direct', '', '', '', '', '']);
  });
});

describe('NOVENA24 promotion', () => {
  const MID_WINDOW = Date.UTC(2026, 11, 26, 15, 0, 0);
  // Message timestamps near the pinned clock, so the six-month retention
  // wipe stays in the future while the burst is handled.
  const MID_TS = Math.floor(MID_WINDOW / 1000);
  const GIFT = PROMO_CATALOGUE.find((d) => d.code === 'NOVENA24')!;
  const GIFT_ES = promoMainText(GIFT, 'es');
  const GIFT_EN = promoMainText(GIFT, 'en');

  /** A REGISTRY stub with a gift set and a two-slot counter per code. */
  function promoFetch() {
    const gifts = new Set<string>();
    const slots = new Map<string, number>();
    const bodies: Array<Record<string, unknown>> = [];
    const notes: Array<Record<string, unknown>> = [];
    const mock = jest.fn(async (req: Request) => {
      const body = (await req.json()) as { action?: string; phone?: string; code?: string };
      bodies.push(body);
      if (body.action === 'promo') {
        if (body.code === 'TESTSLOTS') {
          const key = 'TESTSLOTS:' + String(body.phone);
          if (slots.has(key)) {
            return new Response(JSON.stringify({ slot: slots.get(key), already: true }), { status: 200 });
          }
          if (slots.size >= 2) return new Response(JSON.stringify({ full: true }), { status: 200 });
          const slot = slots.size + 1;
          slots.set(key, slot);
          return new Response(JSON.stringify({ slot, already: false }), { status: 200 });
        }
        const phone = String(body.phone);
        if (gifts.has(phone)) {
          return new Response(JSON.stringify({ gift: true, already: true }), { status: 200 });
        }
        gifts.add(phone);
        return new Response(JSON.stringify({ gift: true, already: false }), { status: 200 });
      }
      if (body.action === 'register') return new Response(JSON.stringify({ name: 'ana' }), { status: 200 });
      if (body.action === 'note') {
        notes.push(body);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    return { mock, gifts, slots, notes, bodies };
  }

  function inWindow(): void {
    jest.spyOn(Date, 'now').mockReturnValue(MID_WINDOW);
  }

  test('a gift claim inside the window sends the guide with no intake and no handoff', async () => {
    inWindow();
    const { mock, notes, bodies, gifts } = promoFetch();
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);

    await say(c, inbound({ id: 'wamid.p1', text: 'Hola, traigo el código NOVENA24', timestamp: MID_TS }));

    expect(answer).not.toHaveBeenCalled();
    expect(classify).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
    expect(clientTexts()).toContain(GIFT_ES);
    // A gift never starts the audit intake and never hands off.
    expect(clientTexts()).not.toContain('ask');
    expect(bodies.filter((p) => p['action'] === 'promo')).toHaveLength(1);
    expect(bodies.find((p) => p['action'] === 'promo')).toMatchObject({ action: 'promo', code: 'NOVENA24' });
    expect(bodies.some((p) => p['action'] === 'register' || p['action'] === 'note')).toBe(false);
    expect(notes).toEqual([]);
    expect(gifts.size).toBe(1);

    // The next message is a normal one, not an intake answer.
    (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });
    await say(c, inbound({ id: 'wamid.p2', text: 'gracias, ¿qué más hacen?', timestamp: MID_TS + 60 }));
    expect(intake).not.toHaveBeenCalled();
    expect(answer).toHaveBeenCalled();
  });

  test('a slots claim inside the window wins and starts the audit intake', async () => {
    inWindow();
    const { mock, notes, bodies } = promoFetch();
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);

    await say(c, inbound({ id: 'wamid.s1', text: 'Hola, traigo el código TESTSLOTS', timestamp: MID_TS }));

    expect(answer).not.toHaveBeenCalled();
    expect(classify).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
    expect(clientTexts()).toContain('test ganado N.º 1/2.');
    expect(clientTexts()).toContain('ask');
    expect(bodies).toContainEqual(expect.objectContaining({ action: 'promo', code: 'TESTSLOTS' }));
    expect(bodies).toContainEqual(expect.objectContaining({ action: 'register', phone: CLIENT, kind: 'handoff' }));
    expect(notes.find((n) => n['tag'] === 'TESTSLOTS')).toMatchObject({ name: 'ana', priority: 'normal' });

    // The win continues into the normal audit intake: the next answer is
    // handled as an intake answer, never as a fresh claim.
    (intake as jest.Mock).mockResolvedValue({ status: 'more', reply: 'cuéntame más' });
    await say(c, inbound({ id: 'wamid.s2', text: 'soy diseñadora, uso excel', timestamp: MID_TS + 60 }));
    expect(intake).toHaveBeenCalled();
    expect(clientTexts()).toContain('cuéntame más');
  });

  test('slots go to the first two clients, the third is full', async () => {
    inWindow();
    const { mock, slots } = promoFetch();
    const phones = [CLIENT, '573009998877', '573007776655'];
    for (let i = 0; i < 2; i += 1) {
      const { ctx } = makeCtx();
      const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);
      await say(
        c,
        inbound({ id: 'wamid.s' + i, from: phones[i], text: 'TESTSLOTS', timestamp: MID_TS + i })
      );
      const texts = (sendText as jest.Mock).mock.calls
        .filter((call) => call[1] === phones[i])
        .map((call) => call[2] as string);
      expect(texts).toContain('test ganado N.º ' + (i + 1) + '/2.');
    }
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);
    await say(c, inbound({ id: 'wamid.s4', from: phones[2], text: 'TESTSLOTS', timestamp: MID_TS + 10 }));
    const third = (sendText as jest.Mock).mock.calls
      .filter((call) => call[1] === phones[2])
      .map((call) => call[2] as string);
    expect(third).toContain('test full');
    expect(slots.size).toBe(2);
    expect(answer).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
  });

  test('the same client claiming the gift twice gets the link again', async () => {
    inWindow();
    const { mock, gifts } = promoFetch();
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);

    await say(c, inbound({ id: 'wamid.d1', text: 'NOVENA24', timestamp: MID_TS }));
    await say(c, inbound({ id: 'wamid.d2', text: 'novena 24 otra vez', timestamp: MID_TS + 60 }));

    expect(clientTexts()).toContain(GIFT_ES);
    expect(clientTexts()).toContain(GIFT.texts.es.already);
    expect(clientTexts().filter((t) => t.includes('univerlab.org/es/novena/'))).toHaveLength(2);
    expect(clientTexts().some((t) => t.includes('fabrica-de-software.pdf'))).toBe(false);
    expect(gifts.size).toBe(1);
    expect(answer).not.toHaveBeenCalled();
  });

  test('before the window the claim answers early with no registry call', async () => {
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);

    await say(c, inbound({ id: 'wamid.e1', text: 'NOVENA24' }));

    expect(clientTexts()).toContain(GIFT.texts.es.early);
    expect((await notePosts(fetchMock)).some((p) => p['action'] === 'promo' || p['action'] === 'register' || p['action'] === 'note')).toBe(false);
    expect(answer).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
  });

  test('after the window the claim answers ended with no registry call', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.UTC(2027, 1, 10, 15, 0, 0));
    const fetchMock = jest.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);

    await say(c, inbound({ id: 'wamid.z1', text: 'NOVENA24' }));

    expect(clientTexts()).toContain(GIFT.texts.es.ended);
    expect((await notePosts(fetchMock)).some((p) => p['action'] === 'promo' || p['action'] === 'register' || p['action'] === 'note')).toBe(false);
    expect(answer).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
  });

  test('lowercase with inner spaces claims, other words do not', async () => {
    inWindow();
    const { mock } = promoFetch();
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'Hola', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.l1', text: '¿me das el novena 24 porfa?', timestamp: MID_TS }));

    expect(clientTexts()).toContain(GIFT_ES);
    expect(runModel).not.toHaveBeenCalled();

    const { ctx: ctx2 } = makeCtx();
    const c2 = new Conversation(ctx2 as never, REGISTRY_ENV(mock) as never);
    await say(c2, inbound({ id: 'wamid.l2', text: 'hablame de la novena', timestamp: MID_TS + 60 }));

    expect(answer).toHaveBeenCalled();
  });

  test('an English claim inside the window answers in English without reaching the model', async () => {
    inWindow();
    const { mock } = promoFetch();
    const { ctx } = makeCtx();
    const c = new Conversation(ctx as never, REGISTRY_ENV(mock) as never);

    await say(c, inbound({ id: 'wamid.en1', text: 'Hi, I want NOVENA24', timestamp: MID_TS }));

    expect(clientTexts()).toContain(GIFT_EN);
    expect(classify).not.toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    expect(runModel).not.toHaveBeenCalled();
  });
});

describe('the owner contact list', () => {
  /** A registry stub that answers the one news-status read like the
   *  Operator does: the stored status per phone, `none` after an erase
   *  or for an unknown phone. Writes stay fire-and-forget. */
  function contactEnv(initial: Record<string, string> = {}) {
    const bodies: Array<Record<string, unknown>> = [];
    const statuses = new Map<string, string>(Object.entries(initial));
    const fetchMock = jest.fn(async (req: Request) => {
      const body = (await req.json()) as Record<string, unknown>;
      bodies.push(body);
      const phone = String(body.phone ?? '');
      if (body.action === 'contactNewsStatus') {
        return Response.json({ ok: true, newsStatus: statuses.get(phone) ?? 'none' });
      }
      if (body.action === 'contactSetNews') {
        const next = String(body.status ?? '');
        const cur = statuses.get(phone) ?? 'none';
        if (!(next === 'asked' && cur !== 'none')) statuses.set(phone, next);
        return Response.json({ ok: true });
      }
      if (body.action === 'contactErase') {
        statuses.delete(phone);
        return Response.json({ ok: true });
      }
      return Response.json({ ok: true });
    });
    return { env: REGISTRY_ENV(fetchMock), bodies, statuses };
  }

  async function flush(): Promise<void> {
    // Contact writes float behind waitUntil so the reply never waits for
    // them; drain the microtasks before asserting what the registry saw.
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  }

  test('every message upserts the contact, backfilling people who wrote before', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.c1', text: 'hola, ¿cuánto cuesta?', name: 'Ada' }));
    await flush();
    const upserts = bodies.filter((b) => b.action === 'contactUpsert');
    expect(upserts).toHaveLength(2);
    expect(upserts[0]).toMatchObject({ phone: CLIENT, name: 'Ada', stage: 'first_contact' });
    expect(upserts[1]).toMatchObject({ phone: CLIENT, stage: 'question' });
    expect(bodies.filter((b) => b.action === 'contactEvent' && b.eventAction === 'first_contact')).toHaveLength(1);

    await say(c, inbound({ id: 'wamid.c2', text: 'otra pregunta', timestamp: AT + 60 }));
    await flush();
    expect(bodies.filter((b) => b.action === 'contactUpsert')).toHaveLength(4);
    expect(bodies.filter((b) => b.action === 'contactEvent' && b.eventAction === 'first_contact')).toHaveLength(1);
  });

  test('the agent asks once for news permission and records a yes with wording and date', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.n1', text: 'cuánto cuesta la consulta' }));
    await flush();
    expect(clientTexts()).toContain(NEWS_ASK.es);
    expect(bodies.filter((b) => b.action === 'contactSetNews')).toEqual([
      expect.objectContaining({ phone: CLIENT, status: 'asked', lang: 'es' }),
    ]);

    await say(c, inbound({ id: 'wamid.n2', text: 'SÍ', timestamp: AT + 60 }));
    await flush();
    expect(clientTexts()).toContain(NEWS_GRANTED.es);
    const granted = bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'granted');
    expect(granted).toHaveLength(1);
    expect(granted[0]).toMatchObject({ phone: CLIENT, wording: NEWS_ASK.es, lang: 'es' });
    expect(typeof granted[0].decidedAt).toBe('number');

    await say(c, inbound({ id: 'wamid.n3', text: 'otra cosa', timestamp: AT + 120 }));
    await flush();
    expect(clientTexts().filter((t) => t === NEWS_ASK.es)).toHaveLength(1);
  });

  test('a no declines without granting permission', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.d1', text: 'hello, prices please' }));
    await flush();
    expect(clientTexts()).toContain(NEWS_ASK.en);
    await say(c, inbound({ id: 'wamid.d2', text: 'no', timestamp: AT + 60 }));
    await flush();
    expect(clientTexts()).toContain(NEWS_DECLINED.en);
    expect(bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'granted')).toHaveLength(0);
  });

  test('a reply that asks a question defers the ask, and a bare sí for it grants nothing', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock)
      .mockResolvedValueOnce({ reply: '¿Quieres agendar una llamada?', booking: false, handoff: false })
      .mockResolvedValue({ reply: 'Listo, te aviso por aquí', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.q1', text: 'cuánto cuesta la consulta' }));
    await flush();
    // The reply asks something, so the news question waits: no ask, no writes.
    expect(clientTexts()).toContain('¿Quieres agendar una llamada?');
    expect(clientTexts()).not.toContain(NEWS_ASK.es);
    expect(bodies.filter((b) => b.action === 'contactSetNews')).toHaveLength(0);

    // A bare "sí" meant for that reply resolves no pending ask and grants nothing.
    await say(c, inbound({ id: 'wamid.q2', text: 'sí', timestamp: AT + 60 }));
    await flush();
    expect(clientTexts()).not.toContain(NEWS_GRANTED.es);
    expect(bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'granted')).toHaveLength(0);
    // The second reply asks nothing, so the news question finally goes out.
    expect(clientTexts()).toContain(NEWS_ASK.es);
    expect(bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'asked')).toHaveLength(1);
  });

  test.each(['asked', 'granted', 'declined', 'withdrawn'] as const)(
    'a wiped conversation with a stored %s decision is never asked again',
    async (status) => {
      const { ctx } = makeCtx();
      const { env: cenv, bodies } = contactEnv({ [CLIENT]: status });
      const c = new Conversation(ctx as never, cenv as never);
      (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

      await say(c, inbound({ id: 'wamid.r-' + status, text: 'cuánto cuesta' }));
      await flush();
      expect(clientTexts()).toContain('respuesta');
      expect(clientTexts()).not.toContain(NEWS_ASK.es);
      // The stored decision stands: the ask writes nothing, not even a re-ask.
      expect(bodies.filter((b) => b.action === 'contactSetNews')).toHaveLength(0);
      expect(bodies.filter((b) => b.action === 'contactNewsStatus')).toHaveLength(1);

      // The local mark stops the next message from reading again, too.
      await say(c, inbound({ id: 'wamid.r2-' + status, text: 'otra cosa', timestamp: AT + 60 }));
      await flush();
      expect(clientTexts()).not.toContain(NEWS_ASK.es);
      expect(bodies.filter((b) => b.action === 'contactNewsStatus')).toHaveLength(1);
      expect(bodies.filter((b) => b.action === 'contactSetNews')).toHaveLength(0);
    }
  );

  test('an unreadable contact record skips the ask without marking anything', async () => {
    const { ctx } = makeCtx();
    const bodies: Array<Record<string, unknown>> = [];
    const fetchMock = jest.fn(async (req: Request) => {
      const body = (await req.json()) as Record<string, unknown>;
      bodies.push(body);
      if (body.action === 'contactNewsStatus') return new Response('boom', { status: 500 });
      return Response.json({ ok: true });
    });
    const c = new Conversation(ctx as never, REGISTRY_ENV(fetchMock) as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.u1', text: 'cuánto cuesta' }));
    await flush();
    expect(clientTexts()).toContain('respuesta');
    expect(clientTexts()).not.toContain(NEWS_ASK.es);
    expect(bodies.filter((b) => b.action === 'contactSetNews')).toHaveLength(0);

    // Nothing was marked, so a later turn with a readable record asks.
    fetchMock.mockImplementation(async (req: Request) => {
      const body = (await req.json()) as Record<string, unknown>;
      bodies.push(body);
      if (body.action === 'contactNewsStatus') return Response.json({ ok: true, newsStatus: 'none' });
      return Response.json({ ok: true });
    });
    await say(c, inbound({ id: 'wamid.u2', text: 'otra cosa', timestamp: AT + 60 }));
    await flush();
    expect(clientTexts()).toContain(NEWS_ASK.es);
  });

  test('exact deletion erases the contact, so the next answer asks again', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.x1', text: 'cuánto cuesta' }));
    await flush();
    expect(clientTexts()).toContain(NEWS_ASK.es);
    const upsertsBefore = bodies.filter((b) => b.action === 'contactUpsert').length;

    // The exact phrase deletes the contact record before any touch-up.
    await c.receive(inbound({ id: 'wamid.x2', text: 'BORRAR MIS DATOS', timestamp: AT + 60 }));
    await flush();
    expect(bodies.some((b) => b.action === 'contactErase' && b.phone === CLIENT)).toBe(true);
    expect(bodies.filter((b) => b.action === 'contactUpsert')).toHaveLength(upsertsBefore);

    // The person counts as new: the next answer asks once more.
    await say(c, inbound({ id: 'wamid.x3', text: 'hola de nuevo', timestamp: AT + 120 }));
    await flush();
    expect(clientTexts().filter((t) => t === NEWS_ASK.es)).toHaveLength(2);
  });

  test('the agent never asks during a handoff', async () => {
    const { ctx } = makeCtx(true);
    const { env: cenv } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.h1', text: 'cuánto cuesta' }));
    await flush();
    expect(clientTexts()).toContain('respuesta');
    expect(clientTexts()).not.toContain(NEWS_ASK.es);
  });

  test('SIN NOTICIAS withdraws permission without asking again', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.w1', text: 'cuánto cuesta' }));
    await flush();
    await say(c, inbound({ id: 'wamid.w2', text: 'SIN NOTICIAS', timestamp: AT + 60 }));
    await flush();
    expect(clientTexts()).toContain(NEWS_WITHDRAWN.es);
    expect(clientTexts().filter((t) => t === NEWS_ASK.es)).toHaveLength(1);
    const withdrawn = bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'withdrawn');
    expect(withdrawn).toHaveLength(1);
    expect(withdrawn[0]).toMatchObject({ phone: CLIENT, lang: 'es' });
  });

  test("the operator's own number is never a contact", async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);

    await c.receive(inbound({ id: 'wamid.op1', from: OPERATOR, text: 'hola', timestamp: AT }));
    await c.receive(inbound({ id: 'wamid.op2', from: OPERATOR, text: 'SIN NOTICIAS', timestamp: AT + 10 }));
    await c.receive(inbound({ id: 'wamid.op3', from: OPERATOR, text: 'STOP NEWS', timestamp: AT + 20 }));
    await flush();
    expect(bodies).toHaveLength(0);
    expect(clientTexts()).toHaveLength(0);
  });

  test('duplicate withdrawal message is ignored after the first one', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);

    await c.receive(inbound({ id: 'wamid.dup1', text: 'SIN NOTICIAS', timestamp: AT }));
    await c.receive(inbound({ id: 'wamid.dup1', text: 'SIN NOTICIAS', timestamp: AT }));
    await flush();
    expect(clientTexts().filter((t) => t === NEWS_WITHDRAWN.es)).toHaveLength(1);
    expect(bodies.filter((b) => b.action === 'contactSetNews' && b.status === 'withdrawn')).toHaveLength(1);
  });

  test('"borrar mis datos" deletes the contact record and its trail', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.e1', text: 'hola, una pregunta' }));
    await flush();
    await c.receive(inbound({ id: 'wamid.e2', text: 'BORRAR MIS DATOS', timestamp: AT + 60 }));
    await flush();
    expect(bodies.some((b) => b.action === 'contactErase' && b.phone === CLIENT)).toBe(true);
  });

  test('contact writes carry codes, never message text', async () => {
    const { ctx } = makeCtx();
    const { env: cenv, bodies } = contactEnv();
    const c = new Conversation(ctx as never, cenv as never);
    (answer as jest.Mock).mockResolvedValue({ reply: 'respuesta', booking: false, handoff: false });

    await say(c, inbound({ id: 'wamid.s1', text: 'mi secreto es el eclipse total' }));
    await flush();
    expect(bodies.length).toBeGreaterThan(0);
    expect(JSON.stringify(bodies)).not.toContain('secreto');
    expect(JSON.stringify(bodies)).not.toContain('eclipse');
  });
});
