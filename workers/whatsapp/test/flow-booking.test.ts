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

import { answer, runModel } from '../src/brain';
import { transcribe } from '../src/audio';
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

function clientTexts(): string[] {
  return (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === CLIENT)
    .map((call) => call[2] as string);
}

function operatorBodies(): string[] {
  return (sendText as jest.Mock).mock.calls
    .filter((call) => call[1] === OPERATOR)
    .map((call) => call[2] as string);
}

test('a flow request ends offering first-call slots with no handoff note', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('flow');

  await say(c, inbound({ id: 'wamid.f1a', text: 'quiero un flujo para mis reportes' }));
  expect(clientTexts()).toEqual([OPENING.es, 'ask']);

  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.f1b', text: 'automatizar reportes' }));

  // Self-booking: the client gets the free first-call slots, nobody is paged.
  const texts = clientTexts();
  expect(texts.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(texts).not.toContain('confirm');
  expect(operatorBodies()).toHaveLength(0);
});

test('an audit request ends offering first-call slots with no handoff note', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('audit');

  await say(c, inbound({ id: 'wamid.f2a', text: 'quiero una auditoría' }));
  expect(clientTexts()).toEqual([OPENING.es, 'ask']);

  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.f2b', text: 'revisar mis números' }));

  const texts = clientTexts();
  expect(texts.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(texts).not.toContain('confirm');
  expect(operatorBodies()).toHaveLength(0);
});

test.each(['audit-flow', 'other'])('a question flagged as %s booking ends offering first-call slots', async (service) => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('question');
  (answer as jest.Mock).mockResolvedValue({ reply: 'x', booking: true, handoff: false, service });

  await say(c, inbound({ id: 'wamid.f3a', text: '¿hacen voces por whatsapp?' }));
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.f3b', text: 'quiero voz a texto en mi bot' }));

  const texts = clientTexts();
  expect(texts.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(texts).not.toContain('confirm');
  expect(operatorBodies()).toHaveLength(0);
});

test('asking for a person mid-intake hands off instead of booking', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('flow');
  const wa = (es as unknown as { wa: { closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.f4a', text: 'quiero un flujo' }));
  (intake as jest.Mock).mockResolvedValue({ status: 'handoff', reply: '' });
  await say(c, inbound({ id: 'wamid.f4b', text: 'quiero hablar con una persona' }));

  expect(clientTexts()).toEqual([OPENING.es, 'ask', wa.closing.human]);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('PERSONA');
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'status' }));
});

async function offerFlowSlots() {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('flow');

  await say(c, inbound({ id: 'wamid.g0a', text: 'quiero un flujo para mis reportes' }));
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.g0b', text: 'automatizar reportes' }));

  const offered = clientTexts();
  expect(offered.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(operatorBodies()).toHaveLength(0);
  return c;
}

test('a bare slot number books directly without calling the model', async () => {
  const c = await offerFlowSlots();
  // Even with the model down, an unambiguous number must still book.
  (decide as jest.Mock).mockRejectedValue(new Error('model down'));
  (calendarCall as jest.Mock).mockImplementation(async (_env: unknown, body: { action: string }) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [SLOT_A, SLOT_B] };
    if (body.action === 'reserve') return { ok: true, eventId: 'ev1', start: SLOT_A, end: SLOT_B, kind: 'booked' };
    return { ok: false, reason: 'calendar-down' };
  });

  await say(c, inbound({ id: 'wamid.g1c', text: '1' }));

  expect(decide).not.toHaveBeenCalled();
  const reserve = (calendarCall as jest.Mock).mock.calls.find((call) => call[1].action === 'reserve');
  expect(reserve).toBeDefined();
  expect(reserve[1].startIso).toBe(SLOT_A);
  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain('agendé');
  expect(texts).not.toContain('fallback');
});

test('a first model error re-offers the slots instead of handing off', async () => {
  const c = await offerFlowSlots();
  (decide as jest.Mock).mockResolvedValue({ action: 'error', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.g2c', text: 'no entiendo las opciones' }));

  const texts = clientTexts();
  expect(texts[texts.length - 1]).toContain(SLOT_A);
  expect(texts[texts.length - 1]).toContain(SLOT_B);
  expect(texts).not.toContain('fallback');
  expect(operatorBodies()).toHaveLength(0);
  expect(calendarCall).not.toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ action: 'reserve' }));
});

test('a second consecutive model error hands off with the fallback', async () => {
  const c = await offerFlowSlots();
  (decide as jest.Mock).mockResolvedValue({ action: 'error', slot: -1, date: '' });

  await say(c, inbound({ id: 'wamid.g3c', text: 'no entiendo las opciones' }));
  expect(clientTexts()).not.toContain('fallback');
  expect(operatorBodies()).toHaveLength(0);

  await say(c, inbound({ id: 'wamid.g3d', text: 'sigo sin entender' }));

  const texts = clientTexts();
  expect(texts[texts.length - 1]).toBe('fallback');
  expect(operatorBodies()).toHaveLength(1);
});

test('asking for a person mid-booking hands off as human instead of the fallback', async () => {
  const { ctx } = makeCtx();
  const c = new Conversation(ctx as never, env as never);
  (classify as jest.Mock).mockResolvedValue('flow');
  const wa = (es as unknown as { wa: { closing: Record<string, string> } }).wa;

  await say(c, inbound({ id: 'wamid.f5a', text: 'quiero un flujo para mis reportes' }));
  (intake as jest.Mock).mockResolvedValue({ status: 'ready', reply: '' });
  await say(c, inbound({ id: 'wamid.f5b', text: 'automatizar reportes' }));

  // Slots are on the table and nobody was paged yet.
  const offered = clientTexts();
  expect(offered.some((t) => t.includes(SLOT_A) && t.includes(SLOT_B))).toBe(true);
  expect(operatorBodies()).toHaveLength(0);

  // The booking router would fall back on anything else; a person asks out.
  await say(c, inbound({ id: 'wamid.f5c', text: 'quiero hablar con una persona' }));

  const texts = clientTexts();
  expect(texts[texts.length - 1]).toBe(wa.closing.human);
  const ops = operatorBodies();
  expect(ops).toHaveLength(1);
  expect(ops[0]).toContain('PERSONA');
});
