/** @jest-environment node */
import type { Inbound } from '../src/meta';
import { HELP } from '../src/commands';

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
  const sendText = jest.fn(async () => true);
  // sendTextDetailed records through sendText, so toOperator()/toClient()
  // keep seeing every operator-bound send without changes.
  const sendTextDetailed = jest.fn(async (env: unknown, to: unknown, body: unknown) => ({
    ok: await (sendText as jest.Mock)(env, to, body),
  }));
  return {
    ...actual,
    sendText,
    sendTextDetailed,
    sendTemplate: jest.fn(async () => true),
    markRead: jest.fn(async () => true),
  };
});

jest.mock('../src/schedule', () => {
  const actual = jest.requireActual('../src/schedule') as Record<string, unknown>;
  return { ...actual, formatSlot: jest.fn((iso: string) => iso) };
});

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

import { sendText, sendTextDetailed, sendTemplate, markRead } from '../src/meta';
import { Operator } from '../src/operator';
import { bogotaDateKey } from '../src/schedule';

const OPERATOR_NUMBER = '+57 300 999 8888';
const OPERATOR = '573009998888';
const CLIENT = '573001112222';
// Midday Bogota on a business Monday: outside quiet hours, so notes and
// flushes in these tests send at once unless a test pins its own clock.
// (2026-01-01T00:00Z would read 19:00 Bogota, inside quiet hours.)
const T0 = Date.UTC(2026, 0, 5, 17, 0, 0);

interface Row {
  name: string;
  phone: string;
  lang: string;
  kind: string;
  service: string;
  start: string | null;
  event_id: string | null;
  created_at: number;
  updated_at: number | null;
  tag: string | null;
  priority: string | null;
}

function makeCtx() {
  const guard = new Map<string, string>();
  const rows: Row[] = [];
  const promo: Array<{ phone: string; code?: string | null; slot: number; at: number }> = [];
  const usage = new Map<string, { received: number; sent: number; sendFailed: number; providers: string }>();
  const sql = {
    exec: jest.fn((query: string, ...params: unknown[]) => {
      if (query.includes('FROM wa_usage WHERE day = ?')) {
        const row = usage.get(String(params[0]));
        return { toArray: () => (row ? [{ ...row }] : []) };
      }
      if (query.startsWith('INSERT INTO wa_usage')) {
        const [day, received, sent, sendFailed, providers] = params as [string, number, number, number, string];
        usage.set(String(day), { received, sent, sendFailed, providers });
        return { toArray: () => [] };
      }
      if (query.startsWith('SELECT slot, code FROM promo WHERE phone = ? AND COALESCE')) {
        const row = promo.find((r) => r.phone === params[0] && (r.code ?? 'NOVENA24') === params[2]);
        return { toArray: () => (row ? [{ slot: row.slot, code: row.code ?? null }] : []) };
      }
      if (query.startsWith('SELECT slot, code FROM promo WHERE phone = ? LIMIT 1')) {
        const row = promo.find((r) => r.phone === params[0]);
        return { toArray: () => (row ? [{ slot: row.slot, code: row.code ?? null }] : []) };
      }
      if (query.startsWith('SELECT COUNT(*) AS n FROM promo WHERE COALESCE')) {
        const code = String(params[1]);
        return { toArray: () => [{ n: promo.filter((r) => (r.code ?? 'NOVENA24') === code).length }] };
      }
      if (query.startsWith('INSERT INTO promo (phone, code, slot, at)')) {
        if (promo.some((r) => r.phone === String(params[0]))) {
          throw new Error('UNIQUE constraint failed: promo.phone');
        }
        promo.push({ phone: String(params[0]), code: String(params[1]), slot: Number(params[2]), at: Number(params[3]) });
        return { toArray: () => [] };
      }
      if (query.startsWith('SELECT value FROM guard WHERE key = ?')) {
        const value = guard.get(String(params[0]));
        return { toArray: () => (value === undefined ? [] : [{ value }]) };
      }
      if (query.startsWith('INSERT INTO guard')) {
        guard.set(String(params[0]), String(params[1]));
        return { toArray: () => [] };
      }
      if (query.startsWith('DELETE FROM guard WHERE key = ?')) {
        guard.delete(String(params[0]));
        return { toArray: () => [] };
      }
      if (query.startsWith('SELECT name FROM conversations WHERE phone = ?')) {
        return { toArray: () => rows.filter((r) => r.phone === params[0]).map((r) => ({ name: r.name })) };
      }
      if (query.startsWith('SELECT') && query.includes('FROM conversations WHERE name = ?')) {
        return { toArray: () => rows.filter((r) => r.name === params[0]) };
      }
      if (query.startsWith('SELECT') && query.includes('FROM conversations WHERE phone = ?')) {
        return { toArray: () => rows.filter((r) => r.phone === params[0]) };
      }
      if (query === 'SELECT name FROM conversations') {
        return { toArray: () => rows.map((r) => ({ name: r.name })) };
      }
      if (query.startsWith('SELECT') && query.includes('FROM conversations ORDER BY')) {
        return { toArray: () => [...rows].sort((a, b) => a.created_at - b.created_at) };
      }
      if (query.startsWith("SELECT MIN(COALESCE(updated_at, created_at))")) {
        let oldest: number | null = null;
        for (const r of rows) {
          if (r.kind !== 'handoff') continue;
          const v = r.updated_at ?? r.created_at;
          if (oldest === null || v < oldest) oldest = v;
        }
        return { toArray: () => [{ oldest }] };
      }
      if (query.startsWith("DELETE FROM conversations WHERE kind = 'handoff'")) {
        const cutoff = Number(params[0]);
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i].kind === 'handoff' && (rows[i].updated_at ?? rows[i].created_at) <= cutoff) rows.splice(i, 1);
        }
        return { toArray: () => [] };
      }
      if (query.startsWith('INSERT INTO conversations')) {
        const [phone, name, lang, kind, service, start, event_id, created_at, updated_at, tag, priority] = params as Array<
          string | number | null
        >;
        rows.push({
          phone: String(phone),
          name: String(name),
          lang: String(lang),
          kind: String(kind),
          service: String(service),
          start: (start as string | null) ?? null,
          event_id: (event_id as string | null) ?? null,
          created_at: Number(created_at),
          updated_at: updated_at === null ? null : Number(updated_at),
          tag: (tag as string | null) ?? null,
          priority: (priority as string | null) ?? null,
        });
        return { toArray: () => [] };
      }
      if (query.startsWith('UPDATE conversations SET tag = ?')) {
        const row = rows.find((r) => r.name === params[3]);
        if (row) {
          row.tag = String(params[0]);
          row.priority = String(params[1]);
          row.updated_at = Number(params[2]);
        }
        return { toArray: () => [] };
      }
      if (query.startsWith('UPDATE conversations SET lang = ?')) {
        const row = rows.find((r) => r.phone === params[6]);
        if (row) {
          row.lang = String(params[0]);
          row.kind = String(params[1]);
          row.service = String(params[2]);
          row.start = (params[3] as string | null) ?? null;
          row.event_id = (params[4] as string | null) ?? null;
          row.updated_at = Number(params[5]);
        }
        return { toArray: () => [] };
      }
      if (query.startsWith('DELETE FROM conversations WHERE phone = ?')) {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i].phone === params[0]) rows.splice(i, 1);
        }
        return { toArray: () => [] };
      }
      if (query.startsWith('DELETE FROM conversations WHERE name = ?')) {
        for (let i = rows.length - 1; i >= 0; i--) {
          if (rows[i].name === params[0]) rows.splice(i, 1);
        }
        return { toArray: () => [] };
      }
      return { toArray: () => [] };
    }),
  };
  const storage = {
    sql,
    setAlarm: jest.fn(async () => {}),
    deleteAlarm: jest.fn(async () => {}),
  };
  const ctx = {
    storage,
    blockConcurrencyWhile: (fn: () => unknown) => {
      fn();
    },
  };
  // The operator recently wrote, so the 24-hour window starts open: tests
  // for the closed window delete or age this key explicitly.
  guard.set('operatorLastInbound', String(T0));
  return { ctx, rows, guard, storage, promo, usage };
}

interface ConvOpts {
  confirmOk?: boolean;
  confirmResponse?: unknown;
  lastAt?: number | null;
  phase?: string | null;
  turns?: Array<{ role: string; text: string }>;
  last?: string;
}

function makeEnv(convFetch?: jest.Mock, aiRun?: jest.Mock, opts: ConvOpts = {}) {
  const fetchMock =
    convFetch ??
    jest.fn(async (req: Request) => {
      const body = (await req.clone().json()) as { action?: string };
      if (body.action === 'summary') {
        return new Response(JSON.stringify({ lastAt: opts.lastAt ?? null, phase: opts.phase ?? null }), { status: 200 });
      }
      if (body.action === 'recapData') {
        return new Response(
          JSON.stringify({
            turns: opts.turns ?? [
              { role: 'user', text: 'quiero una cita' },
              { role: 'assistant', text: 'claro' },
            ],
            last: opts.last ?? 'quiero una cita ya',
          }),
          { status: 200 }
        );
      }
      if (body.action === 'operatorConfirm' && opts.confirmResponse !== undefined) {
        return new Response(JSON.stringify(opts.confirmResponse), { status: 200 });
      }
      if (body.action === 'operatorConfirm' || body.action === 'operatorCancel' || body.action === 'operatorReject') {
        return new Response(JSON.stringify({ ok: opts.confirmOk ?? true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
  return {
    OPERATOR_PHONE: OPERATOR_NUMBER,
    AI: { run: aiRun ?? jest.fn(async () => ({ response: '{"recap": "El cliente quiere una cita."}' })) },
    WA_ACCESS_TOKEN: 'token',
    WA_PHONE_NUMBER_ID: 'phone-id',
    CONVERSATION: {
      idFromName: (name: string) => name,
      get: jest.fn(() => ({ fetch: fetchMock })),
    },
    fetchMock,
  };
}

function opMsg(overrides: Partial<Inbound> = {}): Inbound {
  return { id: 'wamid.op1', from: OPERATOR, timestamp: 1767225600, type: 'text', text: '/help', ...overrides };
}

async function register(
  op: Operator,
  overrides: Partial<{ phone: string; name: string; service: string; email: string; kind: string }> = {}
): Promise<string> {
  const res = await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({
        action: 'register',
        phone: overrides.phone ?? CLIENT,
        name: overrides.name ?? 'Ana',
        lang: 'es',
        kind: overrides.kind ?? 'handoff',
        service: overrides.service ?? 'Consultoría',
        ...(overrides.email ? { email: overrides.email } : {}),
      }),
    })
  );
  return ((await res.json()) as { name: string }).name;
}

async function postNote(
  op: Operator,
  overrides: Partial<{ name: string; text: string; tag: string; priority: string }> = {}
): Promise<void> {
  await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({
        action: 'note',
        name: overrides.name ?? 'ana',
        text: overrides.text ?? 'hola',
        tag: overrides.tag ?? 'MENSAJE',
        priority: overrides.priority ?? 'normal',
      }),
    })
  );
}

function toOperator(): string[] {
  return (sendText as jest.Mock).mock.calls.filter((call) => call[1] === OPERATOR).map((call) => call[2] as string);
}

function toClient(phone: string): string[] {
  return (sendText as jest.Mock).mock.calls.filter((call) => call[1] === phone).map((call) => call[2] as string);
}

type UsageRows = Map<string, { received: number; sent: number; sendFailed: number; providers: string }>;

/** Today's Bogota day from the Operator's wa_usage rows, providers parsed. */
function bogotaDay(usage: UsageRows): {
  received: number;
  sent: number;
  sendFailed: number;
  providers: Array<Record<string, unknown>>;
} {
  const row = usage.get(bogotaDateKey(Date.now()));
  expect(row).toBeDefined();
  return {
    received: row!.received,
    sent: row!.sent,
    sendFailed: row!.sendFailed,
    providers: JSON.parse(row!.providers) as Array<Record<string, unknown>>,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, 'now').mockReturnValue(T0);
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('short names come from the profile name, with -2 and -3 on collision', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect(await register(op, { phone: '573001112222', name: 'María G' })).toBe('maria-g');
  expect(await register(op, { phone: '573003334444', name: 'María G.' })).toBe('maria-g-2');
  expect(await register(op, { phone: '573005556666', name: '¡MARÍA G!' })).toBe('maria-g-3');
});

test('long names stay within 16 characters even with a suffix', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  const first = await register(op, { phone: '573001112222', name: 'Alexandra Del Carmen Rodríguez' });
  const second = await register(op, { phone: '573003334444', name: 'Alexandra Del Carmen Rosales' });
  expect(first).toHaveLength(16);
  expect(second.length).toBeLessThanOrEqual(16);
  expect(first).not.toBe(second);
  expect(second).toBe('alexandra-del-2');
  // The cut never leaves a double hyphen before the suffix.
  expect(second).not.toContain('--');
});

test('the same phone keeps its name and the name is freed on erase', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect(await register(op, { name: 'María' })).toBe('maria');
  expect(await register(op, { name: 'María Gómez' })).toBe('maria');
  expect(rows).toHaveLength(1);

  await op.fetch(
    new Request('https://registry/call', { method: 'POST', body: JSON.stringify({ action: 'release', phone: CLIENT }) })
  );
  expect(rows).toHaveLength(0);
  expect(await register(op, { phone: '573003334444', name: 'María!' })).toBe('maria');
});

test('an empty name falls back to the email local part, then cliente', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect(await register(op, { phone: '573001112222', name: '', email: 'juan@example.com' })).toBe('juan');
  expect(await register(op, { phone: '573003334444', name: '' })).toBe('cliente');
});

test('messages from any other number never run commands', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ from: CLIENT, text: '/cancel ana' }));

  expect(markRead).not.toHaveBeenCalled();
  expect(sendText).not.toHaveBeenCalled();
});

test('/help gets the help text and malformed commands say what was wrong', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ id: 'wamid.op2', text: '/help' }));
  await op.command(opMsg({ id: 'wamid.op3', text: '/take' }));
  await op.command(opMsg({ id: 'wamid.op4', text: '/response ana' }));
  await op.command(opMsg({ id: 'wamid.op5', text: '/bailar' }));
  await op.command(opMsg({ id: 'wamid.op6', text: '' }));

  const bodies = toOperator();
  expect(bodies[0]).toBe(HELP);
  for (const body of bodies.slice(1, 4)) expect(body).toBe('No reconozco ese comando. · /help');
  // Plain text with no passthrough open gets the help text.
  expect(bodies[4]).toBe(HELP);
});

test('the old Spanish words get the help text, never a relay', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op);

  await op.command(opMsg({ id: 'wamid.op7', text: 'ayuda' }));
  await op.command(opMsg({ id: 'wamid.op8', text: 'tomar ana' }));
  await op.command(opMsg({ id: 'wamid.op9', text: 'responder ana hola' }));

  expect(toOperator()).toEqual([HELP, HELP, HELP]);
  expect(toClient(CLIENT)).toEqual([]);
});

test('a plain greeting is answered conversationally, never sent to the client', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi('{"intent": "ask"}', '¡Hola! Tienes 1 conversación abierta: ana.');
  const op = new Operator(ctx as never, makeEnv(undefined, ai) as never);
  await register(op);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: 'hola, ¿sigues ahí?' }));

  expect(toOperator()).toEqual(['¡Hola! Tienes 1 conversación abierta: ana.']);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('a command naming an unknown conversation errors with /help', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ text: '/take nadie' }));

  expect(toOperator()).toEqual(['No hay conversación abierta con [nadie]. · /help']);
});

test('a malformed command during a passthrough is answered, never relayed', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  await op.command(opMsg({ text: '/take ana' }));
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/bailar' }));
  await op.command(opMsg({ text: '/take' }));

  expect(toOperator()).toEqual([
    'No reconozco ese comando. · /help',
    'No reconozco ese comando. · /help',
  ]);
  // A command-looking message never reaches the client.
  expect(toClient(CLIENT)).toEqual([]);
});

test('/recap is empty without conversations', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ text: '/recap' }));

  expect(toOperator()).toEqual(['Sin conversaciones abiertas.']);
});

test('/recap lists open conversations highest priority first, with minutes', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(T0);
  await register(op, { phone: '573001112222', name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await register(op, { phone: '573005556666', name: 'Luz' });
  await postNote(op, { name: 'ana', text: 'a', tag: 'CITA', priority: 'normal' });
  await postNote(op, { name: 'beto', text: 'b', tag: 'SOPORTE', priority: 'high' });
  await postNote(op, { name: 'luz', text: 'c', tag: 'COLABORACIÓN', priority: 'low' });
  (env.fetchMock as jest.Mock).mockImplementation(async (req: Request) => {
    const body = (await req.json()) as { action?: string };
    if (body.action === 'summary') return new Response(JSON.stringify({ lastAt: T0 - 5 * 60000, phase: null }), { status: 200 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/recap' }));

  const lines = toOperator()[0].split('\n');
  expect(lines).toHaveLength(3);
  expect(lines[0]).toContain('[beto]');
  expect(lines[0]).toContain('SOPORTE · alta');
  expect(lines[1]).toContain('[ana]');
  expect(lines[2]).toContain('[luz]');
  for (const line of lines) expect(line).toContain('hace 5 min');
});

test('/recap <name> asks the model and ends with the last client message verbatim', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv(undefined, undefined, { last: 'quiero la consulta del lunes, ¿sí?' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/recap ana' }));

  const bodies = toOperator();
  expect(bodies).toHaveLength(1);
  expect(bodies[0].length).toBeLessThanOrEqual(800);
  expect(bodies[0].endsWith('Último mensaje del cliente: «quiero la consulta del lunes, ¿sí?»')).toBe(true);
  // Nothing is sent to the client.
  expect(toClient(CLIENT)).toEqual([]);
  expect(env.AI.run).toHaveBeenCalledTimes(1);
});

test('/recap ana counts the model call and the reply in the daily totals', async () => {
  const { ctx, usage } = makeCtx();
  const env = makeEnv(undefined, undefined, { last: 'quiero la consulta del lunes' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });

  await op.command(opMsg({ text: '/recap ana' }));
  // The count lands in the Operator's SQLite store synchronously: no KV
  // write, no wait. Read the Bogota day straight from the wa_usage rows.
  const day = bogotaDay(usage);
  expect(day.sent).toBe(1);
  // The text model reports no token use here, so it reads unknown, never 0.
  expect(day.providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ provider: 'workers-ai', calls: 1, failed: 0, in: null, out: null, unknown: true }),
    ])
  );
  // The messaging API never reports tokens either.
  expect(day.providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        provider: 'meta-messaging',
        model: 'whatsapp',
        calls: 1,
        failed: 0,
        in: null,
        out: null,
        unknown: true,
      }),
    ])
  );
});

test('/response sends the text once, stores it, and keeps the agent in charge', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op10', text: '/response ana hola Ana, te confirmo' }));

  expect(toClient(CLIENT)).toEqual(['hola Ana, te confirmo']);
  const req = (env.fetchMock.mock.calls[0] as [Request])[0];
  expect(await req.json()).toEqual({ action: 'operatorMessage', text: 'hola Ana, te confirmo' });
  expect(toOperator()).toEqual(['Enviado a [ana].']);
});

test('/response to an unknown conversation says so', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ text: '/response nadie hola' }));

  expect(toOperator()).toEqual(['No hay conversación abierta con [nadie]. · /help']);
  expect(toClient(CLIENT)).toEqual([]);
});

test('/take opens the passthrough and relays both ways', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op11', text: '/take ana' }));
  const takeReq = (env.fetchMock.mock.calls[0] as [Request])[0];
  expect(await takeReq.json()).toEqual({ action: 'take', name: 'ana' });
  expect(toOperator()).toEqual(['Abierto [ana]: lo que escribas (que no sea un comando) va al cliente.']);

  // Plain operator text goes to the client as is, never as a command.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ id: 'wamid.op12', text: 'hola Ana, /take no es un comando aquí' }));
  expect(toClient(CLIENT)).toEqual(['hola Ana, /take no es un comando aquí']);
  expect(toOperator()).toEqual([]);
  const relayReq = (env.fetchMock.mock.calls[1] as [Request])[0];
  expect(await relayReq.json()).toEqual({ action: 'operatorMessage', text: 'hola Ana, /take no es un comando aquí' });
});

test('a second /take names the open passthrough and must be released first', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });

  await op.command(opMsg({ text: '/take ana' }));
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/take beto' }));

  expect(toOperator()).toEqual(['Ya está abierto [ana]. Usa /release.']);
});

test('a /take the conversation refuses opens no passthrough', async () => {
  const convFetch = jest.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 200 }));
  const { ctx } = makeCtx();
  const env = makeEnv(convFetch);
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/take ana' }));

  expect(toOperator()).toEqual(['No pude abrir [ana]. Intenta de nuevo en un momento.']);
  // The pass was never opened, so a note goes out instead of queuing.
  (sendText as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'nota', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual(['[ana] MENSAJE · normal\nnota']);
});

test('a /release the conversation cannot take keeps the passthrough open', async () => {
  let failRelease = false;
  const convFetch = jest.fn(async (req: Request) => {
    const body = (await req.clone().json()) as { action?: string };
    if (body.action === 'releaseTake' && failRelease) {
      return new Response(JSON.stringify({ ok: false }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });
  const { ctx } = makeCtx();
  const env = makeEnv(convFetch);
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await op.command(opMsg({ text: '/take ana' }));
  failRelease = true;
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/release' }));

  expect(toOperator()).toEqual(['No pude liberar [ana]. Intenta de nuevo en un momento.']);
  // Still open: another take is refused and names it.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/take beto' }));
  expect(toOperator()).toEqual(['Ya está abierto [ana]. Usa /release.']);
  // A release that reaches the conversation closes it.
  failRelease = false;
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/release' }));
  expect(toOperator()[0]).toBe('Liberado [ana]: el agente retoma.');
});

test('notes queue while a passthrough is open and flush highest priority first', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await register(op, { phone: '573005556666', name: 'Luz' });
  await op.command(opMsg({ text: '/take ana' }));
  (sendText as jest.Mock).mockClear();

  await postNote(op, { name: 'beto', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
  await postNote(op, { name: 'luz', text: 'urgente', tag: 'SOPORTE', priority: 'high' });
  await postNote(op, { name: 'beto', text: 'segundo', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual([]);

  await op.command(opMsg({ text: '/release' }));
  const bodies = toOperator();
  expect(bodies[0]).toBe('Liberado [ana]: el agente retoma.');
  expect(bodies.slice(1)).toEqual([
    '[luz] SOPORTE · alta\nurgente',
    '[beto] MENSAJE · normal\nprimero',
    '[beto] MENSAJE · normal\nsegundo',
  ]);
});

test('a passthrough with no traffic for 15 minutes releases on its own', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await op.command(opMsg({ text: '/take ana' }));
  await postNote(op, { name: 'beto', text: 'pendiente', tag: 'MENSAJE', priority: 'normal' });
  (sendText as jest.Mock).mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(T0 + 16 * 60 * 1000);

  // Any command trips the idle check first.
  await op.command(opMsg({ text: '/recap' }));

  const bodies = toOperator();
  expect(bodies[0]).toBe('[ana] liberada por inactividad');
  expect(bodies.slice(1).join('\n')).toContain('[beto] MENSAJE · normal\npendiente');
  const actions = await Promise.all(
    env.fetchMock.mock.calls.map(async (call) => ((await (call[0] as Request).json()) as { action: string }).action)
  );
  expect(actions).toContain('releaseTake');
});

test('/release with nothing open says so', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ text: '/release' }));

  expect(toOperator()).toEqual(['No hay ningún directo abierto. · /help']);
});

test('/confirm confirms and releases the name', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { name: 'Ana' });
  expect(rows).toHaveLength(1);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op13', text: '/confirm ana' }));

  expect(rows).toHaveLength(0);
  expect(toOperator()).toEqual(['Confirmado [ana].']);
});

test('a failed /confirm keeps the row and says so', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv(undefined, undefined, { confirmOk: false });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op14', text: '/confirm ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['No pude confirmar [ana]. Intenta de nuevo en un momento.']);
});

test('/confirm reports no-booking when the client has no pending booking', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv(undefined, undefined, { confirmResponse: { ok: false, reason: 'no-booking' } });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op15', text: '/confirm ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['No hay reserva pendiente para [ana].']);
});

test('/confirm reports the phase when the client has not held a slot', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv(undefined, undefined, { confirmResponse: { ok: false, reason: 'not-held', phase: 'offered' } });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op16', text: '/confirm ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['[ana] el cliente aún no aparta su cita (fase offered).']);
});

test('/confirm keeps the generic retry only for calendar-down', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv(undefined, undefined, { confirmResponse: { ok: false, reason: 'calendar-down' } });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op20', text: '/confirm ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['No pude confirmar [ana]. Intenta de nuevo en un momento.']);
});

test('a failed operator send keeps the note queued for the next contact', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendText as jest.Mock).mockResolvedValueOnce(false);

  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });

  // The failed attempt went out but the note was not dropped …
  expect((sendText as jest.Mock).mock.calls).toHaveLength(1);
  (sendText as jest.Mock).mockClear();

  // … so the operator's next command delivers it and clears the queue.
  await op.command(opMsg({ id: 'wamid.op21', text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ id: 'wamid.op22', text: '/recap' }));
  expect(toOperator().every((t) => !t.includes('hola'))).toBe(true);
});

test('a closed 24-hour window sends the alert template and keeps the note', async () => {
  const { ctx } = makeCtx();
  const env = { ...makeEnv(), OPERATOR_ALERT_TEMPLATE: 'operator_alert' };
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 400, errorCode: 131047 });

  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });

  expect(sendTemplate as jest.Mock).toHaveBeenCalledWith(env, OPERATOR, 'operator_alert');
  // The template carries no content: the note itself stays queued …
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ id: 'wamid.op23', text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a closed window without a template keeps the note queued', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 400, errorCode: 131047 });

  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });

  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ id: 'wamid.op24', text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('/reject routes to operatorReject and keeps the row', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op17', text: '/reject ana' }));

  const req = (env.fetchMock.mock.calls[0] as [Request])[0];
  expect(await req.json()).toEqual({ action: 'operatorReject' });
  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['Sin confirmar [ana]: el apartado sigue en pie.']);

  await op.command(opMsg({ id: 'wamid.op18', text: '/reject nadie' }));
  expect(toOperator()[1]).toBe('No hay conversación abierta con [nadie]. · /help');
});

test('a failed /reject keeps the row and says so', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv(undefined, undefined, { confirmOk: false });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op19', text: '/reject ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['No pude rechazar [ana]. Intenta de nuevo en un momento.']);
});

test('/cancel cancels and releases the name', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op15', text: '/cancel ana' }));

  const req = (env.fetchMock.mock.calls[0] as [Request])[0];
  expect(await req.json()).toEqual({ action: 'operatorCancel' });
  expect(rows).toHaveLength(0);
  expect(toOperator()).toEqual(['Cancelado [ana].']);
});

test('/delivery authorises the delivery and keeps the row', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op16', text: '/delivery ana' }));

  const req = (env.fetchMock.mock.calls[0] as [Request])[0];
  expect(await req.json()).toEqual({ action: 'operatorDelivery', phone: CLIENT, name: 'ana', lang: 'es' });
  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['Entrega autorizada para [ana].']);
});

test('a second /delivery reports the booked delivery', async () => {
  const { ctx } = makeCtx();
  const already = jest.fn(
    async () => new Response(JSON.stringify({ ok: true, already: true }), { status: 200 })
  );
  const env = makeEnv(already);
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op17', text: '/delivery ana' }));

  expect(toOperator()).toEqual(['[ana] ya tiene su entrega agendada.']);
});

test('a failed /delivery keeps the row and says so', async () => {
  const { ctx, rows } = makeCtx();
  const failing = jest.fn(async () => new Response(JSON.stringify({ ok: false }), { status: 200 }));
  const env = makeEnv(failing);
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ id: 'wamid.op18', text: '/delivery ana' }));

  expect(rows).toHaveLength(1);
  expect(toOperator()).toEqual(['No pude autorizar la entrega de [ana]. · /help']);
});

test('/delivery without a conversation says so', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ id: 'wamid.op19', text: '/delivery ana' }));

  expect(toOperator()).toEqual(['No hay conversación abierta con [ana]. · /help']);
});

test('the guard denies other phones sends while a passthrough is open', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await op.command(opMsg({ text: '/take ana' }));

  const denied = await op.fetch(
    new Request('https://guard/call', { method: 'POST', body: JSON.stringify({ action: 'guard', op: 'opmsg', phone: '573003334444' }) })
  );
  expect(await denied.json()).toMatchObject({ send: false });

  const own = await op.fetch(
    new Request('https://guard/call', { method: 'POST', body: JSON.stringify({ action: 'guard', op: 'opmsg', phone: CLIENT }) })
  );
  expect(await own.json()).toMatchObject({ send: true });
});

test('the Worker-wide model counter admits, then denies, and tells the operator once', async () => {
  const { ctx, guard } = makeCtx();
  const env = makeEnv();
  (env as Record<string, unknown>).GUARD_CONFIG = JSON.stringify({ modelsPerDay: 2 });
  const op = new Operator(ctx as never, env as never);
  const now = Date.UTC(2026, 10, 9, 17, 0, 0);
  jest.spyOn(Date, 'now').mockReturnValue(now);
  guard.set('operatorLastInbound', String(now));
  const call = (body: Record<string, unknown>) =>
    op.fetch(new Request('https://guard/call', { method: 'POST', body: JSON.stringify(body) })).then((r) => r.json());

  expect(await call({ action: 'guard', op: 'model', now, lang: 'es' })).toEqual({ ok: true });
  expect(await call({ action: 'guard', op: 'model', now, lang: 'es' })).toEqual({ ok: true });
  expect(await call({ action: 'guard', op: 'model', now, lang: 'es' })).toEqual({ ok: false });
  expect(
    (sendText as jest.Mock).mock.calls.filter(
      (c) => c[1] === OPERATOR && String(c[2]).includes('límite diario')
    )
  ).toHaveLength(1);
  expect(await call({ action: 'guard', op: 'model', now, lang: 'es' })).toEqual({ ok: false });
  expect(
    (sendText as jest.Mock).mock.calls.filter(
      (c) => c[1] === OPERATOR && String(c[2]).includes('límite diario')
    )
  ).toHaveLength(1);
});

test('one handoff notice per client every 10 minutes', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  const now = Date.UTC(2026, 10, 9, 17, 0, 0);
  const mock = jest.spyOn(Date, 'now').mockReturnValue(now);
  const call = (body: Record<string, unknown>) =>
    op.fetch(new Request('https://guard/call', { method: 'POST', body: JSON.stringify(body) })).then((r) => r.json());

  expect(await call({ action: 'guard', op: 'handoff', now, client: CLIENT })).toEqual({ ok: true });
  expect(await call({ action: 'guard', op: 'handoff', now, client: CLIENT })).toEqual({ ok: false });
  expect(await call({ action: 'guard', op: 'handoff', now, client: '573009990000' })).toEqual({ ok: true });
  mock.mockReturnValue(now + 11 * 60 * 1000);
  expect(await call({ action: 'guard', op: 'handoff', now: now + 11 * 60 * 1000, client: CLIENT })).toEqual({ ok: true });
});

test('the operator hourly cap sends one queue count, then drops', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  (env as Record<string, unknown>).GUARD_CONFIG = JSON.stringify({ opMsgsPerHour: 2 });
  const op = new Operator(ctx as never, env as never);
  const now = Date.UTC(2026, 10, 9, 17, 0, 0);
  const call = (body: Record<string, unknown>) =>
    op.fetch(new Request('https://guard/call', { method: 'POST', body: JSON.stringify(body) })).then((r) => r.json());

  expect(await call({ action: 'guard', op: 'opmsg', now })).toMatchObject({ send: true });
  expect(await call({ action: 'guard', op: 'opmsg', now })).toMatchObject({ send: true });
  expect(await call({ action: 'guard', op: 'opmsg', now })).toMatchObject({ send: false, firstOver: true, waiting: 1 });
  expect(await call({ action: 'guard', op: 'opmsg', now })).toMatchObject({ send: false, firstOver: false });
});

test('an unknown guard op is refused', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect(
    await op
      .fetch(new Request('https://guard/call', { method: 'POST', body: JSON.stringify({ action: 'guard', op: 'nope' }) }))
      .then((r) => r.json())
  ).toEqual({ ok: false });
});

// Monday 20:00 and Tuesday 07:00 Bogota, around a business night.
const NIGHT = Date.UTC(2026, 0, 6, 1, 0, 0);
const MORNING = Date.UTC(2026, 0, 6, 12, 0, 0);

function quietHold(op: Operator, now: number) {
  return op
    .fetch(new Request('https://guard/call', { method: 'POST', body: JSON.stringify({ action: 'guard', op: 'quietHold', now }) }))
    .then((r) => r.json());
}

test('/afk holds every note and only /active ends it', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/afk' }));
  expect(toOperator()).toEqual(['Anotado: nada me llega hasta que envíes /active.']);
  expect(await quietHold(op, T0)).toEqual({ held: true });

  // Notes queue instead of reaching the phone.
  (sendText as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual([]);

  // Another command still works and never clears the away state.
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator()).toHaveLength(1);
  expect(await quietHold(op, T0)).toEqual({ held: true });
  (sendText as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'otra', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual([]);

  // /active confirms and delivers the held notes as one summary.
  await op.command(opMsg({ text: '/active' }));
  expect(toOperator()).toEqual([
    'De vuelta: esto fue lo que quedó en espera.',
    'UniverLab · mensajes en espera\n[ana] MENSAJE · normal\nhola\n[ana] MENSAJE · normal\notra',
  ]);
  expect(await quietHold(op, T0)).toEqual({ held: false });
});

test('away survives a Worker restart on the same storage', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await op.command(opMsg({ text: '/afk' }));
  (sendText as jest.Mock).mockClear();

  const restarted = new Operator(ctx as never, env as never);
  await postNote(restarted, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual([]);
  expect(await quietHold(restarted, T0)).toEqual({ held: true });
});

test('notes queue during quiet hours and flush as one summary at 07:00', async () => {
  const { ctx, storage } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  expect(await quietHold(op, NIGHT)).toEqual({ held: true });
  (sendText as jest.Mock).mockClear();

  await postNote(op, { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
  await postNote(op, { name: 'beto', text: 'urgente', tag: 'SOPORTE', priority: 'high' });
  expect(toOperator()).toEqual([]);
  expect(storage.setAlarm).toHaveBeenCalledWith(MORNING);

  // The 07:00 alarm delivers one grouped summary, oldest first.
  jest.spyOn(Date, 'now').mockReturnValue(MORNING);
  (sendText as jest.Mock).mockClear();
  (storage.setAlarm as jest.Mock).mockClear();
  await op.alarm();
  expect(toOperator()).toEqual([
    'UniverLab · mensajes en espera\n' +
      '[ana] MENSAJE · normal\nprimero\n' +
      '[beto] SOPORTE · alta\nurgente\n' +
      'Pendientes: beto',
  ]);
  // A second alarm finds nothing held.
  (sendText as jest.Mock).mockClear();
  await op.alarm();
  expect(toOperator()).toEqual([]);
});

test('the 07:00 alarm sends nothing while away; /active delivers it', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await op.command(opMsg({ text: '/afk' }));
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  (sendText as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'noche', tag: 'MENSAJE', priority: 'normal' });
  expect(toOperator()).toEqual([]);

  jest.spyOn(Date, 'now').mockReturnValue(MORNING);
  await op.alarm();
  expect(toOperator()).toEqual([]);

  await op.command(opMsg({ text: '/active' }));
  expect(toOperator()).toEqual([
    'De vuelta: esto fue lo que quedó en espera.',
    'UniverLab · mensajes en espera\n[ana] MENSAJE · normal\nnoche',
  ]);
});

test('exemptQuiet skips quiet hours but never away', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  const deliver = (
    op as unknown as {
      deliver: (note: Record<string, unknown>, opts?: Record<string, unknown>) => Promise<void>;
    }
  ).deliver.bind(op);
  (sendText as jest.Mock).mockClear();

  await deliver({ name: 'ana', text: 'temprano', tag: 'AVISO', priority: 'normal' }, { exemptQuiet: true });
  expect(toOperator()).toEqual(['[ana] AVISO · normal\ntemprano']);

  await op.command(opMsg({ text: '/afk' }));
  (sendText as jest.Mock).mockClear();
  await deliver({ name: 'ana', text: 'nada', tag: 'AVISO', priority: 'normal' }, { exemptQuiet: true });
  expect(toOperator()).toEqual([]);
});

async function bookingDigest(op: Operator, dateKey: string, text = 'Agenda de hoy (1):\n06:30 · Consultoría · Ana · pagada'): Promise<boolean> {
  const res = await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({ action: 'bookingDigest', dateKey, text }),
    })
  );
  return ((await res.json()) as { sent: boolean }).sent;
}

async function bookingDigestSent(op: Operator, dateKey: string): Promise<boolean> {
  const res = await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({ action: 'bookingDigestSent', dateKey }),
    })
  );
  return ((await res.json()) as { sent: boolean }).sent;
}

test('the booking digest sends once in quiet hours, a retry sends nothing twice', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  (sendText as jest.Mock).mockClear();

  await expect(bookingDigest(op, '2026-01-05')).resolves.toBe(true);
  expect(toOperator()).toEqual(['[booking-digest] AGENDA · normal\nAgenda de hoy (1):\n06:30 · Consultoría · Ana · pagada']);
  await expect(bookingDigestSent(op, '2026-01-05')).resolves.toBe(true);

  await expect(bookingDigest(op, '2026-01-05')).resolves.toBe(false);
  expect(toOperator()).toHaveLength(1);
});

test('the booking digest waits while away and goes out on /active', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  await op.command(opMsg({ text: '/afk' }));
  (sendText as jest.Mock).mockClear();

  await expect(bookingDigest(op, '2026-01-05')).resolves.toBe(true);
  expect(toOperator()).toEqual([]);

  await op.command(opMsg({ text: '/active' }));
  expect(toOperator().some((t) => t.includes('Agenda de hoy'))).toBe(true);
});

test('a quiet day marks the digest as handled without sending anything', async () => {
  const { ctx } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  (sendText as jest.Mock).mockClear();

  await expect(bookingDigest(op, '2026-01-05', '')).resolves.toBe(false);
  expect(toOperator()).toEqual([]);
  await expect(bookingDigestSent(op, '2026-01-05')).resolves.toBe(true);
});

function siteState(seed: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(seed));
  return {
    store,
    get: jest.fn(async (key: string) => store.get(key) ?? null),
    put: jest.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
  };
}

test('/cupos 3 stores the live count and confirms the new value', async () => {
  const { ctx } = makeCtx();
  const kv = siteState();
  const op = new Operator(ctx as never, { ...makeEnv(), SITE_STATE: kv } as never);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/cupos 3' }));

  expect(kv.put).toHaveBeenCalledWith('founding-audits-left', '3');
  expect(toOperator()).toEqual(['Cupos fundadores: quedan 3 de 5.']);
});

test('/cupos rejects a number outside 0 to 5 and stores nothing', async () => {
  const { ctx } = makeCtx();
  const kv = siteState();
  const op = new Operator(ctx as never, { ...makeEnv(), SITE_STATE: kv } as never);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/cupos 6' }));

  expect(kv.put).not.toHaveBeenCalledWith('founding-audits-left', expect.anything());
  // Use totals never touch KV: the reply counts into the SQLite store.
  expect(kv.put).not.toHaveBeenCalledWith(expect.stringMatching(/^wa_usage:/), expect.anything());
  expect(toOperator()).toEqual(['Los cupos van de 0 a 5: /cupos <n>. · /help']);
});

// The operator books on a client's behalf in plain language: a request
// becomes one proposal, yes books it through the booking service, and every
// terminal path deletes the proposal.

const START = '2026-01-06T20:00:00.000Z';

function bookAi(...responses: string[]) {
  const mock = jest.fn();
  for (const r of responses) mock.mockResolvedValueOnce({ response: r });
  mock.mockResolvedValue({ response: '{"intent": "none"}' });
  return mock;
}

function bookingBinding(handler: (body: Record<string, unknown>) => unknown) {
  const seen: Record<string, unknown>[] = [];
  const fetch = jest.fn(async (req: Request) => {
    const body = (await req.json()) as Record<string, unknown>;
    seen.push(body);
    return new Response(JSON.stringify(handler(body)), { status: 200 });
  });
  return { seen, BOOKING: { fetch } };
}

function bookIntent(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    intent: 'book',
    client: 'ana',
    service: 'consultation',
    minutes: 60,
    date: '2026-01-06',
    time: '15:00',
    notify: false,
    ...overrides,
  });
}

async function requestProposal(
  op: Operator,
  text = 'agéndame con ana mañana a las 3 la consulta'
): Promise<void> {
  await op.command(opMsg({ text }));
}

test('a scheduling request becomes one proposal and books nothing', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent());
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);

  const bodies = toOperator();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('¿Agendo');
  expect(bodies[0]).toContain('[ana]');
  expect(bodies[0]).toContain('60 min');
  expect(seen).toHaveLength(0);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeDefined();
});

test('yes books through status then reserve and tells the client once', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent(), '{"intent": "yes"}', '{"intent": "yes"}');
  const { seen, BOOKING } = bookingBinding((body) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [START, '2026-01-06T20:15:00.000Z'] };
    return { ok: true, eventId: 'ev1', start: START, kind: 'booked', meet: 'https://meet.example/x' };
  });
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí, dale' }));

  const status = seen.find((b) => b.action === 'status');
  expect(status).toMatchObject({ contactKey: 'wa:' + CLIENT, service: 'consultation', minutes: 60 });
  const reserve = seen.find((b) => b.action === 'reserve');
  expect(reserve).toMatchObject({
    contactKey: 'wa:' + CLIENT,
    service: 'consultation',
    startIso: START,
    minutes: 60,
    conference: true,
    sendUpdates: 'none',
  });
  expect(typeof reserve?.summary).toBe('string');
  expect((reserve?.summary as string)).toContain('ana');
  expect(typeof reserve?.description).toBe('string');
  expect(toOperator()).toHaveLength(1);
  expect(toOperator()[0]).toContain('Agendado');
  expect(toClient(CLIENT)).toHaveLength(1);
  expect(toClient(CLIENT)[0]).toContain('https://meet.example/x');
  // A terminal path: the proposal is gone, so another yes gets HELP.
  expect(guard.get('opbooking')).toBeUndefined();
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí' }));
  expect(toOperator()).toEqual([HELP]);
});

test('no books nothing and clears the proposal', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent(), '{"intent": "no"}');
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'no, mejor no' }));

  expect(toOperator()).toEqual(['Listo, no agendé nada.']);
  expect(seen).toHaveLength(0);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('a slot conflict reports the nearest free slots and reserves nothing', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent(), '{"intent": "yes"}');
  const { seen, BOOKING } = bookingBinding((body) => {
    if (body.action === 'status') return { ok: true, active: null, slots: ['2026-01-06T21:00:00.000Z'] };
    return { ok: false, reason: 'slot-taken' };
  });
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí' }));

  expect(toOperator()).toHaveLength(1);
  expect(toOperator()[0]).toContain('ya no está libre');
  expect(toOperator()[0]).toContain('2026-01-06T21:00:00.000Z');
  expect(seen.some((b) => b.action === 'reserve')).toBe(false);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('a correction keeps the client and moves the proposal', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(
    bookIntent(),
    JSON.stringify({ intent: 'book', client: '', service: '', minutes: null, date: '2026-01-06', time: '16:00', notify: false })
  );
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'mejor a las 4' }));

  const bodies = toOperator();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('[ana]');
  expect(bodies[0]).toContain('2026-01-06T21:00:00.000Z');
  expect(seen).toHaveLength(0);
  expect(guard.get('opbooking')).toBeDefined();
});

test('an unknown client is rejected and stores no proposal', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent({ client: 'nadie' }));
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: 'agéndame con nadie mañana a las 3' }));

  expect(toOperator()).toHaveLength(1);
  expect(toOperator()[0]).toContain('nadie');
  expect(seen).toHaveLength(0);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('a bare number resolves by digits and is told only when asked', async () => {
  const NUMBER = '573005556677';
  const { ctx, guard } = makeCtx();
  const ai = bookAi(
    bookIntent({ client: '+57 300 555 6677', notify: true }),
    '{"intent": "yes"}',
    bookIntent({ client: '+57 300 555 6677', notify: false }),
    '{"intent": "yes"}'
  );
  const { seen, BOOKING } = bookingBinding((body) => {
    if (body.action === 'status') return { ok: true, active: null, slots: [START] };
    return { ok: true, eventId: 'ev1', start: START, kind: 'booked', meet: '' };
  });
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'agéndale al +57 300 555 6677 mañana a las 3 y avísale' }));
  expect(toOperator()[0]).toContain('+' + NUMBER);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí' }));
  expect(toOperator()[0]).toContain('Agendado');
  expect((sendText as jest.Mock).mock.calls.filter((c) => c[1] === NUMBER)).toHaveLength(1);
  expect(guard.get('opbooking')).toBeUndefined();

  // Without notify the bare number gets no client message.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'agéndale al +57 300 555 6677 mañana a las 3' }));
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí' }));
  expect(toOperator()[0]).toContain('Agendado');
  expect((sendText as jest.Mock).mock.calls.filter((c) => c[1] === NUMBER)).toHaveLength(0);
  expect(seen.filter((b) => b.action === 'reserve')).toHaveLength(2);
});

test('an unanswered proposal expires after 30 minutes and books nothing', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi(bookIntent(), '{"intent": "yes"}');
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  expect(guard.get('opbooking')).toBeDefined();

  jest.spyOn(Date, 'now').mockReturnValue(T0 + 31 * 60 * 1000);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: 'sí' }));

  const bodies = toOperator();
  expect(bodies[0]).toContain('venció');
  expect(bodies[1]).toBe(HELP);
  expect(seen).toHaveLength(0);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('the alarm expires a stale proposal with one notice', async () => {
  const { ctx } = makeCtx();
  const ai = bookAi(bookIntent());
  const { BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...makeEnv(undefined, ai), BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await requestProposal(op);
  (sendText as jest.Mock).mockClear();
  jest.spyOn(Date, 'now').mockReturnValue(T0 + 31 * 60 * 1000);
  await op.alarm();

  const bodies = toOperator();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toContain('venció');
});

test('a question naming a client answers from its recap and phase', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi('{"intent": "ask"}', 'Ana quiere la consulta del lunes; fase booking-pending. /recap ana para el detalle.');
  const env = makeEnv(undefined, ai, {
    phase: 'booking-pending',
    turns: [
      { role: 'user', text: 'quiero la consulta del lunes' },
      { role: 'assistant', text: 'claro, te la agendo' },
    ],
    last: 'quiero la consulta del lunes',
  });
  const { seen, BOOKING } = bookingBinding(() => ({ ok: true }));
  const op = new Operator(ctx as never, { ...env, BOOKING, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '¿qué quiere ana?' }));

  expect(toOperator()).toEqual([
    'Ana quiere la consulta del lunes; fase booking-pending. /recap ana para el detalle.',
  ]);
  // Read-only: no booking write, no client message, no proposal.
  expect(seen).toHaveLength(0);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
  const actions = await Promise.all(
    env.fetchMock.mock.calls.map(async (call) => ((await (call[0] as Request).json()) as { action: string }).action)
  );
  expect(actions).toContain('recapData');
  expect(actions).toContain('summary');
});

test('a general status question without a name answers from the registry', async () => {
  const { ctx, guard } = makeCtx();
  const ai = bookAi('{"intent": "ask"}', 'Tienes 2 abiertas: ana y beto, sin notas pendientes.');
  const env = makeEnv(undefined, ai);
  const op = new Operator(ctx as never, { ...env, INTERNAL_CALL_SECRET: 's' } as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '¿qué hay abierto?' }));

  expect(toOperator()).toEqual(['Tienes 2 abiertas: ana y beto, sin notas pendientes.']);
  expect(toClient(CLIENT)).toEqual([]);
  expect(toClient('573003334444')).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
});

test('a failed answer falls back to HELP', async () => {
  const { ctx, guard } = makeCtx();
  const ai = jest
    .fn()
    .mockResolvedValueOnce({ response: '{"intent": "ask"}' })
    .mockRejectedValueOnce(new Error('model-down'));
  const op = new Operator(ctx as never, makeEnv(undefined, ai) as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '¿qué quiere ana?' }));

  expect(toOperator()).toEqual([HELP]);
  expect(toClient(CLIENT)).toEqual([]);
  expect(guard.get('opbooking')).toBeUndefined();
  // The conversational path was attempted: classifier plus one answer call.
  expect(ai).toHaveBeenCalledTimes(2);
});

test('/close deletes the conversation and confirms in Spanish', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { name: 'Ana' });
  expect(rows).toHaveLength(1);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/close ana' }));

  expect(rows).toHaveLength(0);
  expect(toOperator()).toEqual(['Cerrada [ana].']);
});

test('/close to an unknown conversation says so', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await op.command(opMsg({ text: '/close nadie' }));

  expect(toOperator()).toEqual(['No hay conversación abierta con [nadie]. · /help']);
});

test('/close on the taken conversation releases the passthrough and flushes', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await op.command(opMsg({ text: '/take ana' }));
  await postNote(op, { name: 'beto', text: 'pendiente', tag: 'MENSAJE', priority: 'normal' });
  (sendText as jest.Mock).mockClear();
  (env.fetchMock as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/close ana' }));

  expect(rows.map((r) => r.name)).toEqual(['beto']);
  const actions = await Promise.all(
    env.fetchMock.mock.calls.map(async (call) => ((await (call[0] as Request).json()) as { action: string }).action)
  );
  expect(actions).toContain('releaseTake');
  const bodies = toOperator();
  expect(bodies[0]).toBe('Cerrada [ana].');
  expect(bodies.slice(1).join('\n')).toContain('[beto] MENSAJE · normal\npendiente');
});

test('/close on another conversation keeps the open passthrough', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  await op.command(opMsg({ text: '/take ana' }));
  (sendText as jest.Mock).mockClear();
  (env.fetchMock as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/close beto' }));

  expect(rows.map((r) => r.name)).toEqual(['ana']);
  expect(toOperator()).toEqual(['Cerrada [beto].']);
  const actions = await Promise.all(
    env.fetchMock.mock.calls.map(async (call) => ((await (call[0] as Request).json()) as { action: string }).action)
  );
  expect(actions).not.toContain('releaseTake');
  // The passthrough is still open: another take names it.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/take ana' }));
  expect(toOperator()).toEqual(['Ya está abierto [ana]. Usa /release.']);
});

test('the alarm deletes handoff rows older than seven days but keeps holds', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto', kind: 'hold' });
  rows.find((r) => r.name === 'ana')!.updated_at = T0 - 8 * 24 * 60 * 60 * 1000;
  rows.find((r) => r.name === 'beto')!.updated_at = T0 - 8 * 24 * 60 * 60 * 1000;
  (sendText as jest.Mock).mockClear();

  await op.alarm();

  expect(rows.map((r) => r.name)).toEqual(['beto']);
});

test('/recap hides stale handoffs but lists active holds', async () => {
  const { ctx, rows } = makeCtx();
  const env = makeEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto', kind: 'hold' });
  rows.find((r) => r.name === 'ana')!.updated_at = T0 - 8 * 24 * 60 * 60 * 1000;
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/recap' }));

  const body = toOperator()[0];
  expect(body).toContain('[beto]');
  expect(body).not.toContain('[ana]');
});

test('a note refreshes updated_at so an active handoff survives the alarm', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { name: 'Ana' });
  rows[0].updated_at = T0 - 8 * 24 * 60 * 60 * 1000;
  jest.spyOn(Date, 'now').mockReturnValue(T0);
  await postNote(op, { name: 'ana', text: 'sigue activa', tag: 'MENSAJE', priority: 'normal' });
  expect(rows[0].updated_at).toBe(T0);

  await op.alarm();

  expect(rows).toHaveLength(1);
});

test('/recap reports no open conversations when every row is a stale handoff', async () => {
  const { ctx, rows } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { name: 'Ana' });
  rows[0].updated_at = T0 - 8 * 24 * 60 * 60 * 1000;
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/recap' }));

  expect(toOperator()).toEqual(['Sin conversaciones abiertas.']);
});

test('/release restores the seven-day handoff expiry alarm', async () => {
  const { ctx, storage } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  await register(op, { name: 'Ana' });
  const ttl = 7 * 24 * 60 * 60 * 1000;
  expect(storage.setAlarm).toHaveBeenLastCalledWith(T0 + ttl);

  await op.command(opMsg({ text: '/take ana' }));
  (storage.setAlarm as jest.Mock).mockClear();
  (storage.deleteAlarm as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/release' }));

  expect(storage.deleteAlarm).not.toHaveBeenCalled();
  expect(storage.setAlarm).toHaveBeenLastCalledWith(T0 + ttl);
});

// Operator email fallback: every failed WhatsApp notice also goes out by
// mail through Resend, and the note stays queued exactly as today. Quiet
// holds are not failed sends and mail nothing.

function mailEnv(extra: Record<string, unknown> = {}) {
  return {
    ...makeEnv(),
    RESEND_API_KEY: 're_key',
    OPERATOR_EMAIL: 'jefe@univerlab.org',
    ...extra,
  };
}

function stubResend(status: number) {
  const realFetch = global.fetch;
  const mock = jest.fn(async () => new Response('{}', { status }));
  global.fetch = mock as never;
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  return { realFetch, mock };
}

function resendPayload(mock: jest.Mock) {
  const [, init] = mock.mock.calls[0] as [string, RequestInit];
  expect(mock.mock.calls[0][0]).toBe('https://api.resend.com/emails');
  return JSON.parse(init.body as string) as Record<string, unknown>;
}

test('a 131047 failure sends the template and the email while the note stays queued', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 400, errorCode: 131047 });
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTemplate as jest.Mock).toHaveBeenCalledWith(env, OPERATOR, 'operator_alert');
  expect(mock).toHaveBeenCalledTimes(1);
  const payload = resendPayload(mock);
  expect(payload).toMatchObject({
    from: 'UniverLab <avisos@univerlab.org>',
    to: ['jefe@univerlab.org'],
    subject: 'UniverLab · [ana] MENSAJE',
  });
  expect(payload.text as string).toContain('hola');

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a non-131047 failure skips the template but still emails and queues', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();
  expect(mock).toHaveBeenCalledTimes(1);

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a thrown send still emails and queues the note', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockRejectedValueOnce(new Error('down'));
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();
  expect(mock).toHaveBeenCalledTimes(1);

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('without a key or an address a failed send mails nothing', async () => {
  for (const extra of [{}, { RESEND_API_KEY: 're_key' }, { OPERATOR_EMAIL: 'jefe@univerlab.org' }]) {
    const { ctx } = makeCtx();
    const env = { ...makeEnv(), ...extra };
    const op = new Operator(ctx as never, env as never);
    await register(op, { name: 'Ana' });
    (sendText as jest.Mock).mockClear();
    (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
    const { realFetch, mock } = stubResend(200);
    try {
      await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
    } finally {
      global.fetch = realFetch;
    }

    expect(mock).not.toHaveBeenCalled();
    (sendText as jest.Mock).mockClear();
    await op.command(opMsg({ text: '/recap' }));
    expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
  }
});

test('a failed email still keeps the note queued', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(500);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(mock).toHaveBeenCalledTimes(1);
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a failed high-priority note emails and queues', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'urgente', tag: 'SOPORTE', priority: 'high' });
  } finally {
    global.fetch = realFetch;
  }

  expect(mock).toHaveBeenCalledTimes(1);
  expect(resendPayload(mock).subject).toBe('UniverLab · [ana] SOPORTE');

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('urgente'))).toBe(true);
});

test('a failed over-limit queue notice emails the note and queues it', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv();
  (env as Record<string, unknown>).GUARD_CONFIG = JSON.stringify({ opMsgsPerHour: 1 });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();

  await postNote(op, { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'segundo', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(mock).toHaveBeenCalledTimes(1);
  expect(resendPayload(mock).subject).toBe('UniverLab · [ana] MENSAJE');

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('segundo'))).toBe(true);
});

test('a failed held summary emails once and stays held', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv();
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock)
    .mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 })
    .mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const seed = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
    await postNote(op, { name: 'beto', text: 'segundo', tag: 'SOPORTE', priority: 'normal' });
  } finally {
    global.fetch = seed.realFetch;
  }
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(200);
  const flushSummary = (
    op as unknown as { flushSummary: () => Promise<void> }
  ).flushSummary.bind(op);
  try {
    await flushSummary();
  } finally {
    global.fetch = realFetch;
  }

  expect(mock).toHaveBeenCalledTimes(1);
  expect(resendPayload(mock).subject).toBe('UniverLab · [resumen] RESUMEN');

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  const bodies = toOperator().join('\n');
  expect(bodies).toContain('primero');
  expect(bodies).toContain('segundo');
});

test('a flush failure emails every note with a single template wake', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock)
    .mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 })
    .mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const seed = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
    await postNote(op, { name: 'beto', text: 'segundo', tag: 'SOPORTE', priority: 'normal' });
  } finally {
    global.fetch = seed.realFetch;
  }
  (sendText as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock)
    .mockResolvedValueOnce({ ok: false, status: 400, errorCode: 131047 })
    .mockResolvedValueOnce({ ok: false, status: 500, errorCode: 1 });
  const { realFetch, mock } = stubResend(200);
  const flush = (op as unknown as { flush: () => Promise<void> }).flush.bind(op);
  try {
    await flush();
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(mock).toHaveBeenCalledTimes(2);

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  const bodies = toOperator().join('\n');
  expect(bodies).toContain('primero');
  expect(bodies).toContain('segundo');
});

test('a note held for quiet hours mails nothing', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  jest.spyOn(Date, 'now').mockReturnValue(NIGHT);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'noche', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();
  expect(mock).not.toHaveBeenCalled();
  expect(toOperator()).toEqual([]);
});

async function promo(op: Operator, phone: string, code = 'NOVENA24'): Promise<{ res: Response; data: unknown }> {
  const res = await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({ action: 'promo', phone, code }),
    })
  );
  return { res, data: await res.json() };
}

test('gift claims record the phone, and a repeat claim resends without a new row', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect((await promo(op, '573001112222')).data).toEqual({ gift: true, already: false });
  expect((await promo(op, '573001112222')).data).toEqual({ gift: true, already: true });
  expect((await promo(op, '573003334444')).data).toEqual({ gift: true, already: false });
});

test('rows stored before the catalogue count as NOVENA24 claims', async () => {
  const { ctx, promo: rows } = makeCtx();
  rows.push({ phone: '573001112222', slot: 1, at: 1 });
  const op = new Operator(ctx as never, makeEnv() as never);

  expect((await promo(op, '573001112222')).data).toEqual({ gift: true, already: true });
});

test('slots claims take slots 1 and 2 in one serialized counter, then go full', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  expect((await promo(op, '573001112222', 'TESTSLOTS')).data).toEqual({ slot: 1, already: false });
  expect((await promo(op, '573003334444', 'TESTSLOTS')).data).toEqual({ slot: 2, already: false });
  expect((await promo(op, '573007778888', 'TESTSLOTS')).data).toEqual({ full: true });
});

test('a repeat slots claim keeps its slot', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  await promo(op, '573001112222', 'TESTSLOTS');
  expect((await promo(op, '573001112222', 'TESTSLOTS')).data).toEqual({ slot: 1, already: true });
  // The repeat claim took no new slot: a new phone still gets slot 2, not 3.
  expect((await promo(op, '573003334444', 'TESTSLOTS')).data).toEqual({ slot: 2, already: false });
});

test('a promo claim without a phone is refused', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  const res = await op.fetch(
    new Request('https://registry/call', {
      method: 'POST',
      body: JSON.stringify({ action: 'promo' }),
    })
  );
  expect(res.status).toBe(400);
});

test('a promo claim with an unknown code is refused', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);

  const { res } = await promo(op, '573001112222', 'NOEXISTE');
  expect(res.status).toBe(400);
});

test('/promo lists the catalogue with dates, kind and claim counts', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  (sendText as jest.Mock).mockClear();

  await promo(op, '573001112222');
  await promo(op, '573003334444');

  await op.command(opMsg({ text: '/promo' }));

  expect(toOperator()).toEqual([
    'TESTSLOTS · 2026-01-01 → 2026-12-31 · slots · 0 reclamos\n' +
      'NOVENA24 · 2026-12-24 → 2027-01-31 · gift · 2 reclamos',
  ]);
});

test('/promo <code> answers the in-window gift text without recording a claim', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  (sendText as jest.Mock).mockClear();

  await promo(op, '573001112222');
  await op.command(opMsg({ text: '/promo NOVENA24' }));

  const { PROMO_CATALOGUE, promoMainText } = jest.requireActual('../src/promo') as typeof import('../src/promo');
  const def = PROMO_CATALOGUE.find((d) => d.code === 'NOVENA24')!;
  expect(toOperator()).toEqual([promoMainText(def, 'es')]);

  // The preview recorded nothing: the list still counts one claim.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/promo' }));
  expect(toOperator()[0]).toContain('NOVENA24 · 2026-12-24 → 2027-01-31 · gift · 1 reclamo');
});

test('/promo <code> previews the next slots win without taking it', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/promo TESTSLOTS' }));
  expect(toOperator()).toEqual(['test ganado N.º 1/2.']);

  await promo(op, '573001112222', 'TESTSLOTS');
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/promo TESTSLOTS' }));
  expect(toOperator()).toEqual(['test ganado N.º 2/2.']);
});

test('/promo with an unknown code points at /help', async () => {
  const { ctx } = makeCtx();
  const op = new Operator(ctx as never, makeEnv() as never);
  (sendText as jest.Mock).mockClear();

  await op.command(opMsg({ text: '/promo XXX' }));

  expect(toOperator()).toEqual(['No hay promoción con ese código. · /help']);
});

// The 24-hour operator window: past 23h50m without an operator message (or
// with none recorded) the text is never attempted. The alert template wakes
// the operator once per notice, the email carries the content once, and the
// note stays queued until the operator's next message drains it as text.

test('a closed window with no inbound recorded sends template and email and queues without text', async () => {
  const { ctx, guard } = makeCtx();
  guard.delete('operatorLastInbound');
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(sendTemplate as jest.Mock).toHaveBeenCalledWith(env, OPERATOR, 'operator_alert');
  expect(mock).toHaveBeenCalledTimes(1);

  // The operator's next write drains the queued note as text.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a window older than 23h50m sends template and email and queues without text', async () => {
  const { ctx, guard } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  guard.set('operatorLastInbound', String(T0 - (23 * 60 + 51) * 60 * 1000));
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(mock).toHaveBeenCalledTimes(1);

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('an open window sends text only: no template and no email', async () => {
  const { ctx, guard } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  guard.set('operatorLastInbound', String(T0));
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTextDetailed as jest.Mock).toHaveBeenCalledTimes(1);
  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();
  expect(mock).not.toHaveBeenCalled();

  // Delivered at once, so the next contact finds nothing held.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().every((t) => !t.includes('hola'))).toBe(true);
});

test('a late 131047 status falls back to template and email once and requeues', async () => {
  const { ctx, guard } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200, messageId: 'wamid.out1' });
  (sendText as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });
  expect(sendTemplate as jest.Mock).not.toHaveBeenCalled();

  // The operator writes after the send: the newer inbound survives the fallback.
  jest.spyOn(Date, 'now').mockReturnValue(T0 + 60 * 1000);
  await op.command(opMsg({ text: '/recap' }));
  expect(guard.get('operatorLastInbound')).toBe(String(T0 + 60 * 1000));

  const { realFetch, mock } = stubResend(200);
  const delivery = (
    op as unknown as { deliveryStatus: (s: unknown) => Promise<void> }
  ).deliveryStatus.bind(op);
  try {
    await delivery({ id: 'wamid.out1', status: 'failed', recipient: OPERATOR, errorCodes: [131047] });
    await delivery({ id: 'wamid.out1', status: 'failed', recipient: OPERATOR, errorCodes: [131047] });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(mock).toHaveBeenCalledTimes(1);
  expect(guard.get('operatorLastInbound')).toBe(String(T0 + 60 * 1000));

  // The requeued note drains on the next contact.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('hola'))).toBe(true);
});

test('a second closed-window notice sends at most one template per notice and re-flush sends none', async () => {
  const { ctx, guard } = makeCtx();
  guard.delete('operatorLastInbound');
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const { realFetch, mock } = stubResend(200);
  try {
    await postNote(op, { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' });
    await postNote(op, { name: 'ana', text: 'segundo', tag: 'MENSAJE', priority: 'normal' });
  } finally {
    global.fetch = realFetch;
  }

  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect((sendTemplate as jest.Mock).mock.calls.length).toBeLessThanOrEqual(2);
  expect(mock).toHaveBeenCalledTimes(2);

  // A re-flush while the window stays closed repeats no channel.
  const flush = (op as unknown as { flush: () => Promise<void> }).flush.bind(op);
  const seed = stubResend(200);
  try {
    await flush();
  } finally {
    global.fetch = seed.realFetch;
  }
  expect((sendTemplate as jest.Mock).mock.calls.length).toBeLessThanOrEqual(2);
  expect(seed.mock).not.toHaveBeenCalled();

  // The operator's next write drains both queued notes in order.
  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  const bodies = toOperator().join('\n');
  expect(bodies).toContain('primero');
  expect(bodies).toContain('segundo');
  expect(bodies.indexOf('primero')).toBeLessThan(bodies.indexOf('segundo'));
});

test('a closed-window flush keeps fallback flags so a second flush repeats no channel', async () => {
  const { ctx, guard } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  guard.set(
    'passQueue',
    JSON.stringify([{ name: 'ana', text: 'retenido', tag: 'MENSAJE', priority: 'normal' }])
  );
  guard.delete('operatorLastInbound');
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const flush = (op as unknown as { flush: () => Promise<void> }).flush.bind(op);
  const first = stubResend(200);
  try {
    await flush();
  } finally {
    global.fetch = first.realFetch;
  }
  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(first.mock).toHaveBeenCalledTimes(1);

  const second = stubResend(200);
  try {
    await flush();
  } finally {
    global.fetch = second.realFetch;
  }
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(second.mock).not.toHaveBeenCalled();

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  expect(toOperator().some((t) => t.includes('retenido'))).toBe(true);
});

test('a closed-window flushSummary wakes once, adds no synthetic summary note, and drains original notes in order', async () => {
  const { ctx, guard } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { phone: CLIENT, name: 'Ana' });
  await register(op, { phone: '573003334444', name: 'Beto' });
  guard.set(
    'passQueue',
    JSON.stringify([
      { name: 'ana', text: 'primero', tag: 'MENSAJE', priority: 'normal' },
      { name: 'beto', text: 'segundo', tag: 'SOPORTE', priority: 'normal' },
    ])
  );
  guard.delete('operatorLastInbound');
  (sendText as jest.Mock).mockClear();
  (sendTextDetailed as jest.Mock).mockClear();
  (sendTemplate as jest.Mock).mockClear();
  const flushSummary = (
    op as unknown as { flushSummary: () => Promise<void> }
  ).flushSummary.bind(op);
  const first = stubResend(200);
  try {
    await flushSummary();
  } finally {
    global.fetch = first.realFetch;
  }
  expect(sendTextDetailed as jest.Mock).not.toHaveBeenCalled();
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(first.mock).toHaveBeenCalledTimes(1);
  const stored = JSON.parse(guard.get('passQueue') ?? '[]') as Array<{ name: string; tag: string }>;
  expect(stored.map((n) => n.name)).toEqual(['ana', 'beto']);

  const second = stubResend(200);
  try {
    await flushSummary();
  } finally {
    global.fetch = second.realFetch;
  }
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(second.mock).not.toHaveBeenCalled();

  (sendText as jest.Mock).mockClear();
  await op.command(opMsg({ text: '/recap' }));
  const sent = toOperator();
  expect(sent.every((t) => !t.includes('[resumen]'))).toBe(true);
  const bodies = sent.join('\n');
  expect(bodies).toContain('primero');
  expect(bodies).toContain('segundo');
  expect(bodies.indexOf('primero')).toBeLessThan(bodies.indexOf('segundo'));
});

test('a second message id for the same notice does not repeat fallback on late 131047', async () => {
  const { ctx } = makeCtx();
  const env = mailEnv({ OPERATOR_ALERT_TEMPLATE: 'operator_alert' });
  const op = new Operator(ctx as never, env as never);
  await register(op, { name: 'Ana' });
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200, messageId: 'wamid.m1' });
  (sendTemplate as jest.Mock).mockClear();
  await postNote(op, { name: 'ana', text: 'hola', tag: 'MENSAJE', priority: 'normal' });

  const delivery = (
    op as unknown as { deliveryStatus: (s: unknown) => Promise<void> }
  ).deliveryStatus.bind(op);
  const first = stubResend(200);
  try {
    await delivery({ id: 'wamid.m1', status: 'failed', recipient: OPERATOR, errorCodes: [131047] });
  } finally {
    global.fetch = first.realFetch;
  }
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(first.mock).toHaveBeenCalledTimes(1);

  // Operator writes, flush re-sends the same notice with a new message id,
  // and that second message also fails late with 131047.
  (sendTextDetailed as jest.Mock).mockResolvedValueOnce({ ok: true, status: 200, messageId: 'wamid.m2' });
  await op.command(opMsg({ text: '/recap' }));

  const second = stubResend(200);
  try {
    await delivery({ id: 'wamid.m2', status: 'failed', recipient: OPERATOR, errorCodes: [131047] });
  } finally {
    global.fetch = second.realFetch;
  }
  expect(sendTemplate as jest.Mock).toHaveBeenCalledTimes(1);
  expect(second.mock).not.toHaveBeenCalled();
});
