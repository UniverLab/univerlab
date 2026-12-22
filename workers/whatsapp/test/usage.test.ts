/** @jest-environment node */
// Daily agent-use totals in the Operator's SQLite store: Bogota day
// buckets, token-variant parsing, the unknown flag (never a zero
// estimate), clean labels, the record+read round-trip through the
// Operator stub (including concurrent records, which the DO serializes),
// and the owner-only read door. Recording never delays or breaks a reply.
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
  MESSAGING_MODEL,
  MESSAGING_PROVIDER,
  applyCall,
  applyPatch,
  cleanDay,
  emptyDay,
  parseUsageWindow,
  readUsage,
} from '../src/usage';
import { bogotaDateKey } from '../src/schedule';
import { Operator } from '../src/operator';
import worker from '../src/index';

// 2026-06-15 12:00 Bogota (UTC-5) = 17:00Z.
const NOON_BOGOTA = Date.UTC(2026, 5, 15, 17, 0, 0);
// 2026-06-16 04:59:59Z is still 2026-06-15 in Bogota (23:59:59-05:00).
const JUST_BEFORE_MIDNIGHT = Date.UTC(2026, 5, 16, 4, 59, 59);

test('bogota day boundary keeps late-UTC evenings on the Bogota date', () => {
  expect(bogotaDateKey(NOON_BOGOTA)).toBe('2026-06-15');
  expect(bogotaDateKey(JUST_BEFORE_MIDNIGHT)).toBe('2026-06-15');
  expect(bogotaDateKey(JUST_BEFORE_MIDNIGHT + 2000)).toBe('2026-06-16');
});

test('readUsage understands the OpenAI and input/output token variants', () => {
  expect(readUsage({ usage: { prompt_tokens: 10, completion_tokens: 4 } })).toEqual({ in: 10, out: 4 });
  expect(readUsage({ usage: { input_tokens: 7, output_tokens: 3 } })).toEqual({ in: 7, out: 3 });
  expect(readUsage({ prompt_tokens: 5, completion_tokens: 2 })).toEqual({ in: 5, out: 2 });
  expect(readUsage({ input_tokens: 9, output_tokens: 1 })).toEqual({ in: 9, out: 1 });
});

test('readUsage returns null when the provider reports no tokens', () => {
  expect(readUsage({ response: 'hola' })).toBeNull();
  expect(readUsage({ usage: {} })).toBeNull();
  expect(readUsage(null)).toBeNull();
  expect(readUsage('text')).toBeNull();
  expect(readUsage({ usage: { prompt_tokens: -1, completion_tokens: NaN } })).toBeNull();
});

test('applyPatch merges message and provider counts into one Bogota day', () => {
  const day = emptyDay('2026-06-15');
  applyPatch(day, { received: 2 });
  applyPatch(day, {
    sent: 1,
    models: [
      { provider: 'workers-ai', model: '@cf/x', ok: true, raw: { usage: { prompt_tokens: 10, completion_tokens: 4 } } },
      { provider: 'meta', model: 'm', ok: false },
    ],
  });
  applyPatch(day, {
    sendFailed: 1,
    models: [{ provider: 'meta', model: 'm', ok: true, raw: { response: 'hi' } }],
  });
  expect(day.received).toBe(2);
  expect(day.sent).toBe(1);
  expect(day.sendFailed).toBe(1);
  const byModel = new Map(day.providers.map((p) => [`${p.provider}|||${p.model}`, p]));
  const primary = byModel.get('workers-ai|||@cf/x');
  expect(primary).toMatchObject({ calls: 1, failed: 0, in: 10, out: 4, unknown: false });
  const meta = byModel.get('meta|||m');
  expect(meta).toMatchObject({ calls: 2, failed: 1 });
});

test('token-less providers flag unknown instead of reporting zero', () => {
  const day = emptyDay('2026-06-15');
  applyPatch(day, { models: [{ provider: 'workers-ai', model: '@cf/whisper', ok: true }] });
  applyPatch(day, { models: [{ provider: MESSAGING_PROVIDER, model: MESSAGING_MODEL, ok: true }] });
  const stt = day.providers.find((p) => p.model === '@cf/whisper');
  expect(stt).toMatchObject({ calls: 1, failed: 0, in: null, out: null, unknown: true });
  const msg = day.providers.find((p) => p.provider === MESSAGING_PROVIDER);
  expect(msg).toMatchObject({ calls: 1, failed: 0, in: null, out: null, unknown: true });
});

test('failed calls count as failed without a token verdict', () => {
  const day = emptyDay('2026-06-15');
  applyCall(day, { provider: 'workers-ai', model: 'm', ok: false });
  expect(day.providers[0]).toMatchObject({ calls: 1, failed: 1, unknown: false, in: null, out: null });
});

test('crafted provider and model labels clean to unknown', () => {
  const day = emptyDay('2026-06-15');
  applyCall(day, { provider: 'evil\nline', model: 'x', ok: true });
  applyCall(day, { provider: 'workers-ai', model: '', ok: true });
  applyCall(day, { provider: 'workers-ai', model: '@cf/x', ok: true });
  expect(day.providers.find((p) => p.provider === 'unknown' && p.model === 'x')).toBeDefined();
  expect(day.providers.find((p) => p.model === 'unknown')).toBeDefined();
  expect(day.providers.find((p) => p.model === '@cf/x')).toBeDefined();
});

test('stored days carry counts only, never message content', () => {
  const day = emptyDay('2026-06-15');
  applyPatch(day, {
    received: 1,
    sent: 1,
    models: [
      { provider: 'workers-ai', model: '@cf/x', ok: true, raw: { usage: { prompt_tokens: 3, completion_tokens: 1 } } },
    ],
  });
  const body = JSON.stringify(day);
  expect(body).not.toMatch(/\d{8,}/);
  expect(body).not.toMatch(/hola|message|phone|name/i);
  expect(Object.keys(day).sort()).toEqual(
    expect.arrayContaining(['day', 'providers', 'received', 'sendFailed', 'sent'])
  );
});

test('cleanDay drops corrupt values back to zeros', () => {
  expect(cleanDay('2026-06-15', null)).toEqual(emptyDay('2026-06-15'));
  expect(cleanDay('2026-06-15', 'not-json')).toEqual(emptyDay('2026-06-15'));
  const cleaned = cleanDay('2026-06-15', { received: -4, sent: 'x', providers: 'nope' });
  expect(cleaned).toMatchObject({ day: '2026-06-15', received: 0, sent: 0, sendFailed: 0, providers: [] });
});

test('parseUsageWindow allowlists 7/30/90 and falls back to 30', () => {
  expect(parseUsageWindow('7')).toBe(7);
  expect(parseUsageWindow('90')).toBe(90);
  expect(parseUsageWindow('45')).toBe(30);
  expect(parseUsageWindow(null)).toBe(30);
});

// --- Operator SQLite round-trip -------------------------------------------

interface UsageRow {
  received: number;
  sent: number;
  sendFailed: number;
  providers: string;
}

function makeOpCtx() {
  const usage = new Map<string, UsageRow>();
  const sql = {
    exec: jest.fn((query: string, ...params: unknown[]) => {
      if (query.includes('FROM wa_usage')) {
        const row = usage.get(String(params[0]));
        return { toArray: () => (row ? [{ ...row }] : []) };
      }
      if (query.startsWith('INSERT INTO wa_usage')) {
        const [day, received, sent, sendFailed, providers] = params as [string, number, number, number, string];
        usage.set(day, { received, sent, sendFailed, providers });
        return { toArray: () => [] };
      }
      return { toArray: () => [] };
    }),
  };
  const storage = { sql, setAlarm: jest.fn(async () => {}), deleteAlarm: jest.fn(async () => {}) };
  const ctx = { storage, blockConcurrencyWhile: (fn: () => unknown) => fn() };
  return { ctx, sql, usage };
}

function makeOp() {
  const { ctx, usage } = makeOpCtx();
  const op = new Operator(ctx as never, { OPERATOR_PHONE: '+57 300 999 8888' } as never);
  return { op, usage };
}

function usageRecord(patch: unknown, nowMs: number): Request {
  return new Request('https://operator/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'usageRecord', patch, nowMs }),
  });
}

function usageRead(days: number, nowMs: number): Request {
  return new Request('https://operator/usage', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'usageRead', days, nowMs }),
  });
}

test('usageRecord then usageRead round-trips one Bogota day', async () => {
  const { op } = makeOp();
  await op.fetch(usageRecord({ received: 3 }, NOON_BOGOTA));
  const res = await op.fetch(usageRead(7, NOON_BOGOTA + 2 * 86400000));
  expect(res.status).toBe(200);
  const data = (await res.json()) as { ok: boolean; days: Array<{ day: string; received: number }> };
  expect(data.ok).toBe(true);
  expect(data.days).toHaveLength(7);
  expect(data.days[6].day).toBe(bogotaDateKey(NOON_BOGOTA + 2 * 86400000));
  const withCounts = data.days.find((d) => d.day === '2026-06-15');
  expect(withCounts?.received).toBe(3);
  expect(data.days.filter((d) => d.day !== '2026-06-15').every((d) => d.received === 0)).toBe(true);
});

test('usageRecord merges calls and never writes KV', async () => {
  const { op, usage } = makeOp();
  await op.fetch(usageRecord({ received: 2 }, NOON_BOGOTA));
  await op.fetch(
    usageRecord(
      {
        sent: 1,
        models: [
          { provider: 'workers-ai', model: '@cf/x', ok: true, raw: { usage: { prompt_tokens: 10, completion_tokens: 4 } } },
          { provider: 'meta-messaging', model: 'whatsapp', ok: true },
        ],
      },
      NOON_BOGOTA
    )
  );
  const row = usage.get('2026-06-15');
  expect(row).toMatchObject({ received: 2, sent: 1 });
  const providers = JSON.parse(row!.providers) as Array<Record<string, unknown>>;
  expect(providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ provider: 'workers-ai', calls: 1, in: 10, out: 4, unknown: false }),
      expect.objectContaining({ provider: 'meta-messaging', model: 'whatsapp', unknown: true }),
    ])
  );
});

test('twenty concurrent usageRecords are all counted', async () => {
  const { op } = makeOp();
  await Promise.all(
    Array.from({ length: 20 }, (_, i) =>
      op.fetch(usageRecord({ received: 1, sent: i === 0 ? 1 : 0 }, NOON_BOGOTA))
    )
  );
  const res = await op.fetch(usageRead(7, NOON_BOGOTA));
  const data = (await res.json()) as { ok: boolean; days: Array<{ day: string; received: number; sent: number }> };
  const today = data.days.find((d) => d.day === '2026-06-15');
  expect(today?.received).toBe(20);
  expect(today?.sent).toBe(1);
});

test('usageRecord with a malformed patch still answers ok', async () => {
  const { op } = makeOp();
  const res = await op.fetch(usageRecord(null, NOON_BOGOTA));
  expect(res.status).toBe(200);
  expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
});

// --- GET /internal/usage-status door ----------------------------------------

function registryNs(op: Operator) {
  return {
    idFromName: (name: string) => name,
    get: (_id: string) => ({ fetch: (req: Request) => op.fetch(req) }),
  };
}

const CTX = {} as ExecutionContext;

test('usage-status door requires the shared bearer secret', async () => {
  const { op } = makeOp();
  const env = { WA_APP_SECRET: 'x', WA_USAGE_SECRET: 's3cret', REGISTRY: registryNs(op) };
  const denied = await worker.fetch(new Request('https://x/internal/usage-status'), env as never, CTX);
  expect(denied.status).toBe(401);
  const wrong = await worker.fetch(
    new Request('https://x/internal/usage-status', { headers: { Authorization: 'Bearer wrong-secret' } }),
    env as never,
    CTX
  );
  expect(wrong.status).toBe(401);
  const missing = await worker.fetch(
    new Request('https://x/internal/usage-status', { headers: { Authorization: 'Bearer usage-secret-9' } }),
    { WA_APP_SECRET: 'x', REGISTRY: registryNs(op) } as never,
    CTX
  );
  expect(missing.status).toBe(401);
});

test('usage-status without a registry binding answers 503', async () => {
  const env = { WA_APP_SECRET: 'x', WA_USAGE_SECRET: 'usage-secret-9' };
  const res = await worker.fetch(
    new Request('https://x/internal/usage-status', { headers: { Authorization: 'Bearer usage-secret-9' } }),
    env as never,
    CTX
  );
  expect(res.status).toBe(503);
});

test('usage-status door answers the window of days behind the secret', async () => {
  const { op } = makeOp();
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) } as unknown as ExecutionContext;
  await op.fetch(usageRecord({ received: 1 }, Date.now()));
  const today = bogotaDateKey(Date.now());
  const env = { WA_APP_SECRET: 'x', WA_USAGE_SECRET: 'usage-secret-9', REGISTRY: registryNs(op) };
  const res = await worker.fetch(
    new Request('https://x/internal/usage-status?window=7', { headers: { Authorization: 'Bearer usage-secret-9' } }),
    env as never,
    ctx
  );
  expect(res.status).toBe(200);
  const data = (await res.json()) as { ok: boolean; window: number; days: Array<{ day: string; received: number }> };
  expect(data.ok).toBe(true);
  expect(data.window).toBe(7);
  expect(data.days).toHaveLength(7);
  expect(data.days.some((d) => d.day === today && d.received === 1)).toBe(true);
});
