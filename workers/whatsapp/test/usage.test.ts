/** @jest-environment node */
// Daily agent-use totals: Bogota day buckets, token-variant parsing, the
// unknown flag (never a zero estimate), KV merge, and the owner-only read
// door. Recording resolution never rejects, so answers stay unblocked.
import {
  handleUsageStatus,
  parseUsageWindow,
  readUsage,
  readWindow,
  recordDay,
  trackUsage,
  usageKeyForDay,
  type UsageKV,
} from '../src/usage';
import { bogotaDateKey } from '../src/schedule';

function memKv(store: Map<string, string> = new Map()): UsageKV & { store: Map<string, string> } {
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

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

test('recordDay merges message and provider counts into one Bogota day', async () => {
  const kv = memKv();
  const env = { SITE_STATE: kv };
  await recordDay(env, { received: 2 });
  await recordDay(env, {
    sent: 1,
    models: [
      { provider: 'workers-ai', model: '@cf/x', ok: true, raw: { usage: { prompt_tokens: 10, completion_tokens: 4 } } },
      { provider: 'meta', model: 'm', ok: false },
    ],
  });
  await recordDay(env, {
    sendFailed: 1,
    models: [{ provider: 'meta', model: 'm', ok: true, raw: { response: 'hi' } }],
  });
  const stored = JSON.parse(kv.store.get(usageKeyForDay(bogotaDateKey(Date.now()))) as string);
  expect(stored.received).toBe(2);
  expect(stored.sent).toBe(1);
  expect(stored.sendFailed).toBe(1);
  const byModel = new Map(stored.providers.map((p: { provider: string; model: string } & Record<string, unknown>) => [`${p.provider}|||${p.model}`, p]));
  const primary = byModel.get('workers-ai|||@cf/x') as Record<string, unknown>;
  expect(primary).toMatchObject({ calls: 1, failed: 0, in: 10, out: 4, unknown: false });
  const meta = byModel.get('meta|||m') as Record<string, unknown>;
  expect(meta).toMatchObject({ calls: 2, failed: 1 });
});

test('token-less providers flag unknown instead of reporting zero', async () => {
  const kv = memKv();
  await recordDay({ SITE_STATE: kv }, { models: [{ provider: 'workers-ai', model: '@cf/whisper', ok: true }] });
  await recordDay(
    { SITE_STATE: kv },
    { models: [{ provider: 'meta-messaging', model: 'whatsapp', ok: true }] },
    NOON_BOGOTA
  );
  const today = JSON.parse(kv.store.get(usageKeyForDay(bogotaDateKey(Date.now()))) as string);
  const stt = (today.providers as Array<Record<string, unknown>>).find((p) => p['model'] === '@cf/whisper');
  expect(stt).toMatchObject({ calls: 1, failed: 0, in: null, out: null, unknown: true });
  const dated = JSON.parse(kv.store.get(usageKeyForDay('2026-06-15')) as string);
  const msg = (dated.providers as Array<Record<string, unknown>>).find((p) => p['provider'] === 'meta-messaging');
  expect(msg).toMatchObject({ calls: 1, failed: 0, in: null, out: null, unknown: true });
});

test('failed calls count as failed without a token verdict', async () => {
  const kv = memKv();
  await recordDay({ SITE_STATE: kv }, { models: [{ provider: 'workers-ai', model: 'm', ok: false }] });
  const stored = JSON.parse(kv.store.get(usageKeyForDay(bogotaDateKey(Date.now()))) as string);
  expect(stored.providers[0]).toMatchObject({ calls: 1, failed: 1, unknown: false, in: null, out: null });
});

test('recordDay is silent without KV or on KV failure', async () => {
  await expect(recordDay({}, { received: 1 })).resolves.toBeUndefined();
  const failing: UsageKV = {
    get: async () => {
      throw new Error('kv down');
    },
    put: async () => {
      throw new Error('kv down');
    },
  };
  await expect(recordDay({ SITE_STATE: failing }, { received: 1 })).resolves.toBeUndefined();
  const corrupt = memKv(new Map([[usageKeyForDay(bogotaDateKey(Date.now())), 'not-json']]));
  await expect(recordDay({ SITE_STATE: corrupt }, { received: 1 })).resolves.toBeUndefined();
  expect(JSON.parse(corrupt.store.get(usageKeyForDay(bogotaDateKey(Date.now()))) as string).received).toBe(1);
});

test('stored days carry counts only, never message content', async () => {
  const kv = memKv();
  await recordDay(
    { SITE_STATE: kv },
    {
      received: 1,
      sent: 1,
      models: [
        { provider: 'workers-ai', model: '@cf/x', ok: true, raw: { usage: { prompt_tokens: 3, completion_tokens: 1 } } },
      ],
    }
  );
  const body = [...kv.store.values()].join('\n');
  expect(body).not.toMatch(/\d{8,}/);
  expect(body).not.toMatch(/hola|message|phone|name/i);
  expect(Object.keys(JSON.parse(kv.store.values().next().value as string)).sort()).toEqual(
    expect.arrayContaining(['day', 'providers', 'received', 'sendFailed', 'sent'])
  );
});

test('readWindow returns the last N Bogota days, missing days as zeros', async () => {
  const kv = memKv();
  await recordDay({ SITE_STATE: kv }, { received: 3 }, NOON_BOGOTA);
  const days = await readWindow({ SITE_STATE: kv }, 7, NOON_BOGOTA + 2 * 86400000);
  expect(days).toHaveLength(7);
  expect(days[6].day).toBe(bogotaDateKey(NOON_BOGOTA + 2 * 86400000));
  const withCounts = days.find((d) => d.day === '2026-06-15');
  expect(withCounts?.received).toBe(3);
  expect(days.filter((d) => d.day !== '2026-06-15').every((d) => d.received === 0 && d.providers.length === 0)).toBe(true);
});

test('parseUsageWindow allowlists 7/30/90 and falls back to 30', () => {
  expect(parseUsageWindow('7')).toBe(7);
  expect(parseUsageWindow('90')).toBe(90);
  expect(parseUsageWindow('45')).toBe(30);
  expect(parseUsageWindow(null)).toBe(30);
});

test('usage-status door requires the shared bearer secret', async () => {
  const env = { SITE_STATE: memKv(), WA_USAGE_SECRET: 's3cret' };
  const denied = await handleUsageStatus(new Request('https://x/internal/usage-status'), env);
  expect(denied.status).toBe(401);
  const wrong = await handleUsageStatus(
    new Request('https://x/internal/usage-status', { headers: { Authorization: 'Bearer nope' } }),
    env
  );
  expect(wrong.status).toBe(401);
  const missing = await handleUsageStatus(
    new Request('https://x/internal/usage-status', { headers: { Authorization: 'Bearer s3cret' } }),
    { SITE_STATE: memKv() }
  );
  expect(missing.status).toBe(401);
});

test('usage-status door answers the window of days behind the secret', async () => {
  const kv = memKv();
  await recordDay({ SITE_STATE: kv }, { received: 1 });
  const today = bogotaDateKey(Date.now());
  const env = { SITE_STATE: kv, WA_USAGE_SECRET: 's3cret' };
  const res = await handleUsageStatus(
    new Request('https://x/internal/usage-status?window=7', { headers: { Authorization: 'Bearer s3cret' } }),
    env
  );
  expect(res.status).toBe(200);
  const data = (await res.json()) as { ok: boolean; window: number; days: Array<{ day: string; received: number }> };
  expect(data.ok).toBe(true);
  expect(data.window).toBe(7);
  expect(data.days).toHaveLength(7);
  expect(data.days.some((d) => d.day === today && d.received === 1)).toBe(true);
});

test('trackUsage uses waitUntil when offered and never rejects', async () => {
  const seen: Array<Promise<unknown>> = [];
  trackUsage({ waitUntil: (p: Promise<unknown>) => seen.push(p) }, Promise.resolve(1));
  expect(seen).toHaveLength(1);
  await expect(seen[0]).resolves.toBe(1);
  trackUsage(undefined, Promise.reject(new Error('lost')));
  trackUsage(null, Promise.resolve(2));
  await new Promise((r) => setTimeout(r, 10));
});
