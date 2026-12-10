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

jest.mock('../src/calendar-client', () => ({ calendarCall: jest.fn() }));

import {
  bookingDigestConfig,
  bookingDigestItems,
  bookingDigestSent,
  changeLine,
  DEFAULT_BOOKING_DIGEST_CONFIG,
  formatBookingDigest,
  isBookingDigestSlot,
  postOperatorNote,
  runBookingDigest,
  sameDayAfterBookingDigest,
} from '../src/daybook';
import { calendarCall } from '../src/calendar-client';

/** 06:30 America/Bogota on Monday 2026-11-09. */
const SLOT = Date.UTC(2026, 10, 9, 11, 30);
/** 06:00 Bogota the same day: before the digest time. */
const EARLY = Date.UTC(2026, 10, 9, 11, 0);
/** 07:00 Bogota the same day: the next wake after the digest time. */
const LATER = Date.UTC(2026, 10, 9, 12, 0);

test('the booking digest defaults to 06:30 and stays enabled', () => {
  expect(DEFAULT_BOOKING_DIGEST_CONFIG).toEqual({ hour: 6, minute: 30, enabled: true });
  expect(bookingDigestConfig({})).toEqual(DEFAULT_BOOKING_DIGEST_CONFIG);
  expect(bookingDigestConfig({ BOOKING_DIGEST_CONFIG: 'no es json' })).toEqual(DEFAULT_BOOKING_DIGEST_CONFIG);
  expect(bookingDigestConfig({ BOOKING_DIGEST_CONFIG: JSON.stringify({ hour: 7 }) })).toEqual({ hour: 7, minute: 30, enabled: true });
});

test('the slot opens at the configured Bogota time and stays open for a retry', () => {
  const cfg = bookingDigestConfig({});
  expect(isBookingDigestSlot(EARLY, cfg)).toBe(false);
  expect(isBookingDigestSlot(SLOT, cfg)).toBe(true);
  expect(isBookingDigestSlot(LATER, cfg)).toBe(true);
  expect(isBookingDigestSlot(SLOT, { ...cfg, enabled: false })).toBe(false);
});

test('items split the hold prefix, speak the operator language and sort by start', () => {
  const items = bookingDigestItems([
    { id: 'b', summary: 'Consultoría · Bea', start: '2026-11-09T12:00:00.000Z', end: '2026-11-09T13:00:00.000Z' },
    { id: 'c', summary: 'First call · Ceci', start: '2026-11-09T13:00:00.000Z', end: '2026-11-09T13:15:00.000Z' },
    {
      id: 'a',
      summary: '[Por confirmar] Consultoría · Ana',
      start: '2026-11-09T11:30:00.000Z',
      end: '2026-11-09T12:30:00.000Z',
    },
  ]);
  expect(items).toEqual([
    { start: '2026-11-09T11:30:00.000Z', service: 'Consultoría', name: 'Ana', paid: false },
    { start: '2026-11-09T12:00:00.000Z', service: 'Consultoría', name: 'Bea', paid: true },
    { start: '2026-11-09T13:00:00.000Z', service: 'Primera llamada', name: 'Ceci', paid: true },
  ]);
});

test('the digest is empty when the day holds nothing, and a first call is free', () => {
  expect(formatBookingDigest([])).toBe('');
  const text = formatBookingDigest([
    { start: '2026-11-09T11:30:00.000Z', service: 'Consultoría', name: 'Ana', paid: false },
    { start: '2026-11-09T12:00:00.000Z', service: 'Primera llamada', name: 'Bea', paid: true },
  ]);
  expect(text).toContain('06:30 · Consultoría · Ana · sin pagar');
  expect(text).toContain('07:00 · Primera llamada · Bea · gratis');
});

test('change lines keep the event naming with the payment state', () => {
  expect(changeLine('Cita cancelada', 'consultation', '2026-11-09T11:30:00.000Z', 'Ana', false)).toContain(
    'Cita cancelada · 06:30 · Consultoría · Ana · sin pagar'
  );
  expect(
    changeLine('Cita cancelada · estaba pagada', 'consultation', '2026-11-09T11:30:00.000Z', 'Ana', true)
  ).toContain('estaba pagada');
  expect(changeLine('Cita agendada', 'first-call', '2026-11-09T11:30:00.000Z', 'Ana', true)).toContain(
    'Primera llamada · Ana · gratis'
  );
});

/** An OPERATOR service-binding stub answering the digest-sent query. */
function operatorSent(sent: boolean): Fetcher {
  return {
    fetch: async () => Response.json({ sent }),
  } as unknown as Fetcher;
}

test('a same-day change counts only after the digest went out', async () => {
  const sent = { OPERATOR: operatorSent(true) };
  const unsent = { OPERATOR: operatorSent(false) };
  const noon = Date.UTC(2026, 10, 9, 17, 0);
  const morning = Date.UTC(2026, 10, 9, 11, 0);
  expect(await sameDayAfterBookingDigest(sent as never, '2026-11-09T12:00:00.000Z', noon)).toBe(true);
  expect(await sameDayAfterBookingDigest(unsent as never, '2026-11-09T12:00:00.000Z', noon)).toBe(false);
  // A later-day start waits for its own digest even when today went out.
  expect(await sameDayAfterBookingDigest(sent as never, '2026-11-10T12:00:00.000Z', morning)).toBe(false);
  expect(await bookingDigestSent(unsent as never, '2026-11-09')).toBe(false);
});

/** A stateful OPERATOR binding stub: it remembers the days its digest took. */
function operatorNs() {
  const marked = new Set<string>();
  const calls: Array<{ dateKey: string; text: string }> = [];
  return {
    marked,
    calls,
    binding: {
      fetch: async (req: Request) => {
        const body = (await req.json()) as { type: string; dateKey?: string; text?: string };
        const dateKey = body.dateKey ?? '';
        if (body.type === 'digestSent') return Response.json({ sent: marked.has(dateKey) });
        if (body.type === 'digest') {
          calls.push({ dateKey, text: body.text ?? '' });
          marked.add(dateKey);
          return Response.json({ sent: true });
        }
        return Response.json({ ok: false });
      },
    } as unknown as Fetcher,
  };
}

afterEach(() => {
  (calendarCall as jest.Mock).mockReset();
  jest.restoreAllMocks();
});

test('the morning run sends the day in time order once and never twice', async () => {
  const op = operatorNs();
  (calendarCall as jest.Mock).mockResolvedValue({
    ok: true,
    events: [
      { id: 'b', summary: 'Consultoría · Bea', start: '2026-11-09T20:00:00.000Z', end: '2026-11-09T21:00:00.000Z' },
      { id: 'a', summary: '[Por confirmar] Consultoría · Ana', start: '2026-11-09T12:00:00.000Z', end: '2026-11-09T13:00:00.000Z' },
    ],
  });
  const env = { OPERATOR: op.binding };

  await runBookingDigest(env as never, SLOT);
  expect(calendarCall).toHaveBeenCalledWith(env, { action: 'day', now: SLOT });
  expect(op.calls).toHaveLength(1);
  expect(op.calls[0].dateKey).toBe('2026-11-09');
  expect(op.calls[0].text).toContain('07:00 · Consultoría · Ana · sin pagar');
  expect(op.calls[0].text.indexOf('Ana')).toBeLessThan(op.calls[0].text.indexOf('Bea'));

  await runBookingDigest(env as never, LATER);
  expect(op.calls).toHaveLength(1);
});

test('the run stays silent before its time and on a quiet day binds nothing', async () => {
  const op = operatorNs();
  (calendarCall as jest.Mock).mockResolvedValue({ ok: true, events: [] });
  const env = { OPERATOR: op.binding };

  await runBookingDigest(env as never, EARLY);
  expect(calendarCall).not.toHaveBeenCalled();

  await runBookingDigest(env as never, SLOT);
  expect(op.calls).toEqual([{ dateKey: '2026-11-09', text: '' }]);
});

test('an empty morning still marks the day, so a later same-day booking reaches the operator', async () => {
  const op = operatorNs();
  (calendarCall as jest.Mock).mockResolvedValue({ ok: true, events: [] });
  const env = { OPERATOR: op.binding };
  const noon = Date.UTC(2026, 10, 9, 17, 0);

  expect(await sameDayAfterBookingDigest(env as never, '2026-11-09T20:00:00.000Z', noon)).toBe(false);
  await runBookingDigest(env as never, SLOT);
  expect(await sameDayAfterBookingDigest(env as never, '2026-11-09T20:00:00.000Z', noon)).toBe(true);
  // A later-day booking still waits for its own digest.
  expect(await sameDayAfterBookingDigest(env as never, '2026-11-10T15:00:00.000Z', noon)).toBe(false);
});

test('a failed calendar read retries on the next wake instead of losing the day', async () => {
  const op = operatorNs();
  const env = { OPERATOR: op.binding };
  (calendarCall as jest.Mock).mockResolvedValueOnce({ ok: false, reason: 'calendar-down' });

  await runBookingDigest(env as never, SLOT);
  expect(op.calls).toHaveLength(0);

  (calendarCall as jest.Mock).mockResolvedValueOnce({
    ok: true,
    events: [{ id: 'a', summary: 'Consultoría · Ana', start: '2026-11-09T20:00:00.000Z', end: '2026-11-09T21:00:00.000Z' }],
  });
  await runBookingDigest(env as never, LATER);
  expect(op.calls).toHaveLength(1);
  expect(op.calls[0].text).toContain('Ana');
});

test('the switch off means the run does nothing at all', async () => {
  const op = operatorNs();
  const env = { OPERATOR: op.binding, BOOKING_DIGEST_CONFIG: JSON.stringify({ enabled: false }) };
  await runBookingDigest(env as never, SLOT);
  expect(calendarCall).not.toHaveBeenCalled();
  expect(op.calls).toHaveLength(0);
});

/** A GATE stub with its own key/value store, as the Durable Object keeps it. */
function gateNs() {
  const kv = new Map<string, string>();
  const ns = {
    idFromName: (name: string) => name,
    get: (_id: string) => ({
      fetch: async (req: Request) => {
        const body = (await req.json()) as { action: string; key?: string; value?: string };
        if (body.action === 'notifyGet') return Response.json({ ok: true, value: kv.get(body.key ?? '') ?? null });
        if (body.action === 'notifySet') {
          kv.set(body.key ?? '', body.value ?? '');
          return Response.json({ ok: true });
        }
        return Response.json({ ok: false });
      },
    }),
  };
  return { kv, ns };
}

/** The stored status document as the control room would read it back. */
function statusOf(kv: Map<string, string>): Record<string, unknown> {
  const raw = kv.get('operator-notify');
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
}

test('a run without the operator binding reports it and never reads the calendar', async () => {
  const gate = gateNs();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});

  await runBookingDigest({ GATE: gate.ns } as never, SLOT);

  expect(calendarCall).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith('booking operator digest failed: operator-binding-missing');
  expect(statusOf(gate.kv)['digest']).toMatchObject({
    state: 'failed',
    dateKey: '2026-11-09',
    reason: 'operator-binding-missing',
    attempts: 1,
  });
  error.mockRestore();
});

const FAILURE_REASON = { throw: 'unreachable', refused: 'refused', invalid: 'invalid' } as const;
const FAILURE_LOG = {
  throw: 'booking operator digest failed: unreachable',
  refused: 'booking operator digest failed: refused (500)',
  invalid: 'booking operator digest failed: invalid (200)',
} as const;

for (const mode of ['throw', 'refused', 'invalid'] as const) {
  test(`a digest call that fails (${mode}) stays unmarked and the next wake sends`, async () => {
    const gate = gateNs();
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    let digestCalls = 0;
    const operator = {
      fetch: async (req: Request) => {
        const body = (await req.json()) as { type: string };
        if (body.type === 'digestSent') return Response.json({ sent: false });
        digestCalls += 1;
        if (digestCalls === 1) {
          if (mode === 'throw') throw new Error('down');
          if (mode === 'refused') return new Response('no', { status: 500 });
          return new Response('not json', { status: 200 });
        }
        return Response.json({ sent: true });
      },
    } as unknown as Fetcher;
    (calendarCall as jest.Mock).mockResolvedValue({
      ok: true,
      events: [{ id: 'a', summary: 'Consultoría · Ana', start: '2026-11-09T20:00:00.000Z', end: '2026-11-09T21:00:00.000Z' }],
    });
    const env = { OPERATOR: operator, GATE: gate.ns };

    await runBookingDigest(env as never, SLOT);

    expect(statusOf(gate.kv)['digest']).toMatchObject({
      state: 'failed',
      dateKey: '2026-11-09',
      reason: FAILURE_REASON[mode],
    });
    expect(error).toHaveBeenCalledWith(FAILURE_LOG[mode]);

    // The day stays unmarked, so the next wake tries again and sends.
    await runBookingDigest(env as never, LATER);
    expect(digestCalls).toBe(2);
    expect(statusOf(gate.kv)['digest']).toMatchObject({ state: 'sent', dateKey: '2026-11-09' });
    error.mockRestore();
  });
}

test('a sent day stays marked after the operator binding disappears', async () => {
  const gate = gateNs();
  const op = operatorNs();
  (calendarCall as jest.Mock).mockResolvedValue({
    ok: true,
    events: [{ id: 'a', summary: 'Consultoría · Ana', start: '2026-11-09T20:00:00.000Z', end: '2026-11-09T21:00:00.000Z' }],
  });
  await runBookingDigest({ OPERATOR: op.binding, GATE: gate.ns } as never, SLOT);
  expect(op.calls).toHaveLength(1);
  expect(statusOf(gate.kv)['digest']).toMatchObject({ state: 'sent', dateKey: '2026-11-09' });

  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  await runBookingDigest({ GATE: gate.ns } as never, LATER);
  expect(calendarCall).toHaveBeenCalledTimes(1);
  expect(error).not.toHaveBeenCalled();
  error.mockRestore();
});

test('a note without the operator binding is reported instead of vanishing', async () => {
  const gate = gateNs();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});

  await postOperatorNote({ GATE: gate.ns } as never, {
    name: 'ana',
    text: 'Cita agendada · 07:00 · Consultoría · Ana · pagada',
    tag: 'CITA',
    priority: 'normal',
  });

  expect(error).toHaveBeenCalledWith('booking operator note failed: operator-binding-missing');
  expect(statusOf(gate.kv)['note']).toMatchObject({
    state: 'failed',
    reason: 'operator-binding-missing',
    attempts: 1,
  });
  error.mockRestore();
});

test('a same-day booking line the operator refuses is reported and stored', async () => {
  const gate = gateNs();
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const operator = { fetch: async () => new Response('no', { status: 503 }) } as unknown as Fetcher;

  await postOperatorNote({ OPERATOR: operator, GATE: gate.ns } as never, {
    name: 'ana',
    text: 'Cita cancelada · 07:00 · Consultoría · Ana · sin pagar',
    tag: 'CITA',
    priority: 'normal',
  });

  expect(error).toHaveBeenCalledWith('booking operator note failed: refused (503)');
  expect(statusOf(gate.kv)['note']).toMatchObject({
    state: 'failed',
    reason: 'refused',
    attempts: 1,
  });
  error.mockRestore();
});
