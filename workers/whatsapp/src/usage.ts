// Daily WhatsApp agent-use totals: messages received and sent plus, per
// provider and model, calls, failed calls and input/output tokens. Counts
// only — no phone number, name or message text ever reaches these keys.
// Days are America/Bogota calendar keys (the lab's wall time), stored one
// JSON document per day in SITE_STATE under `wa_usage:YYYY-MM-DD`.
//
// Recording never delays or breaks an answer: recordDay never throws and
// every call site schedules it through trackUsage (ctx.waitUntil where a
// context exists, floating otherwise), never awaited before a reply.

import { bogotaDateKey } from './schedule';

/** The smallest KV surface recordDay needs; structural so jest stubs it. */
export interface UsageKV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
}

export interface UsageEnv {
  SITE_STATE?: UsageKV;
  WA_USAGE_SECRET?: string;
}

/** One model or messaging-API call to fold into today's totals. `raw` is
 *  the provider's raw response, when the caller has one; without it the
 *  call counts with its tokens marked unknown. */
export interface ModelCall {
  provider: string;
  model: string;
  ok: boolean;
  raw?: unknown;
}

/** What one event adds to a day: message counters plus model calls. */
export interface DayPatch {
  received?: number;
  sent?: number;
  sendFailed?: number;
  models?: ModelCall[];
}

/** One provider+model row inside a day. `in`/`out` are null while no call
 *  has reported tokens — the panel reads that as "not reported", never 0.
 *  `unknown` counts the successful calls that carried no token report. */
export interface ProviderUsage {
  provider: string;
  model: string;
  calls: number;
  failed: number;
  in: number | null;
  out: number | null;
  unknown: boolean;
}

/** One day of totals, as the read API answers it. */
export interface DayUsage {
  day: string;
  received: number;
  sent: number;
  sendFailed: number;
  providers: ProviderUsage[];
}

/** The selectable read windows, in days. Anything else falls back to 30. */
export const USAGE_WINDOWS = [7, 30, 90] as const;

export type UsageWindow = (typeof USAGE_WINDOWS)[number];

export function parseUsageWindow(raw: unknown): UsageWindow {
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : Number.NaN;
  if (n === 7 || n === 30 || n === 90) return n;
  return 30;
}

const DAY_KEY_PREFIX = 'wa_usage:';

/** The provider label for Meta's messaging API (outbound WhatsApp sends).
 *  It never reports tokens, so its rows always read unknown. */
export const MESSAGING_PROVIDER = 'meta-messaging';
/** The model label for Meta's messaging API sends. */
export const MESSAGING_MODEL = 'whatsapp';

export function usageKeyForDay(day: string): string {
  return DAY_KEY_PREFIX + day;
}

/** Keep provider/model labels short, single-line identifiers so a crafted
 *  model name can never smuggle text into the stored totals. */
function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') return 'unknown';
  const trimmed = value.trim().slice(0, 120);
  if (trimmed === '') return 'unknown';
  return /^[A-Za-z0-9._/@:+-]+$/.test(trimmed) ? trimmed : 'unknown';
}

function cleanCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function cleanTokens(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function emptyDay(day: string): DayUsage {
  return { day, received: 0, sent: 0, sendFailed: 0, providers: [] };
}

function cleanDay(day: string, raw: unknown): DayUsage {
  const out = emptyDay(day);
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  const r = raw as Record<string, unknown>;
  out.received = cleanCount(r['received']);
  out.sent = cleanCount(r['sent']);
  out.sendFailed = cleanCount(r['sendFailed']);
  const providers = r['providers'];
  const entries: Array<[string | null, unknown]> =
    typeof providers === 'object' && providers !== null && !Array.isArray(providers)
      ? Object.entries(providers as Record<string, unknown>)
      : Array.isArray(providers)
        ? providers.map((entry) => [null, entry] as [null, unknown])
        : [];
  for (const [key, entry] of entries) {
    if (out.providers.length >= 40) break;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const [keyProvider, keyModel] = (key ?? '').split('|||');
    out.providers.push({
      provider: cleanLabel(typeof e['provider'] === 'string' ? e['provider'] : (keyProvider ?? 'unknown')),
      model: cleanLabel(typeof e['model'] === 'string' ? e['model'] : (keyModel ?? 'unknown')),
      calls: cleanCount(e['calls']),
      failed: cleanCount(e['failed']),
      in: e['in'] === null || e['in'] === undefined ? null : cleanTokens(e['in']),
      out: e['out'] === null || e['out'] === undefined ? null : cleanTokens(e['out']),
      unknown: e['unknown'] === true,
    });
  }
  out.providers.sort((a, b) => (a.provider === b.provider ? (a.model < b.model ? -1 : 1) : a.provider < b.provider ? -1 : 1));
  return out;
}

/** Pull input/output token counts out of a provider's raw response. Reads
 *  `usage.prompt_tokens`/`usage.completion_tokens` (OpenAI-compatible,
 *  including the Meta fallback) and the `input_tokens`/`output_tokens`
 *  variants, either nested under `usage` or top-level. Returns null when
 *  the response reports nothing usable — never a zero estimate. */
export function readUsage(raw: unknown): { in: number; out: number } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const usage = r['usage'];
  const scopes: Record<string, unknown>[] = [r];
  if (typeof usage === 'object' && usage !== null && !Array.isArray(usage)) {
    scopes.unshift(usage as Record<string, unknown>);
  }
  let input: number | null = null;
  let output: number | null = null;
  for (const scope of scopes) {
    if (input === null) {
      const v = scope['prompt_tokens'] ?? scope['input_tokens'] ?? scope['promptTokens'] ?? scope['inputTokens'];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) input = Math.floor(v);
    }
    if (output === null) {
      const v = scope['completion_tokens'] ?? scope['output_tokens'] ?? scope['completionTokens'] ?? scope['outputTokens'];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) output = Math.floor(v);
    }
  }
  if (input === null && output === null) return null;
  return { in: input ?? 0, out: output ?? 0 };
}

function applyCall(day: DayUsage, call: ModelCall): void {
  const provider = cleanLabel(call.provider);
  const model = cleanLabel(call.model);
  let row = day.providers.find((p) => p.provider === provider && p.model === model);
  if (!row) {
    if (day.providers.length >= 40) return;
    row = { provider, model, calls: 0, failed: 0, in: null, out: null, unknown: false };
    day.providers.push(row);
  }
  row.calls += 1;
  if (!call.ok) {
    row.failed += 1;
    return;
  }
  const tokens = call.raw === undefined ? null : readUsage(call.raw);
  if (tokens === null) {
    row.unknown = true;
    return;
  }
  row.in = (row.in ?? 0) + tokens.in;
  row.out = (row.out ?? 0) + tokens.out;
}

/** Fold one patch into today's stored totals. Read-modify-write on one
 *  KV key per Bogota day; resolves silently when SITE_STATE is absent or
 *  any step throws, so recording can never break an answer. */
export async function recordDay(env: UsageEnv, patch: DayPatch, nowMs: number = Date.now()): Promise<void> {
  try {
    const kv = env.SITE_STATE;
    if (!kv) return;
    const day = bogotaDateKey(nowMs);
    const key = usageKeyForDay(day);
    let stored: unknown = null;
    try {
      const raw = await kv.get(key);
      stored = raw === null ? null : (JSON.parse(raw) as unknown);
    } catch {
      stored = null;
    }
    const merged = cleanDay(day, stored);
    merged.received += cleanCount(patch.received);
    merged.sent += cleanCount(patch.sent);
    merged.sendFailed += cleanCount(patch.sendFailed);
    for (const call of Array.isArray(patch.models) ? patch.models : []) {
      applyCall(merged, call);
    }
    await kv.put(key, JSON.stringify(merged));
  } catch {
    // Recording is best effort by design.
  }
}

/** The last `days` Bogota days, newest last; missing days answer as zeros. */
export async function readWindow(env: UsageEnv, days: UsageWindow, nowMs: number = Date.now()): Promise<DayUsage[]> {
  const out: DayUsage[] = [];
  for (let back = days - 1; back >= 0; back--) {
    const day = bogotaDateKey(nowMs - back * 86400000);
    let stored: DayUsage = emptyDay(day);
    try {
      const raw = await env.SITE_STATE?.get(usageKeyForDay(day));
      stored = cleanDay(day, raw === null || raw === undefined ? null : (JSON.parse(raw) as unknown));
    } catch {
      stored = emptyDay(day);
    }
    out.push(stored);
  }
  return out;
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** GET /internal/usage-status?window=7|30|90 behind the shared
 *  WA_USAGE_SECRET bearer: the last N Bogota days of agent-use totals.
 *  Counts only — the stored days carry no phone, name or message text. */
export async function handleUsageStatus(request: Request, env: UsageEnv): Promise<Response> {
  const secret = (env.WA_USAGE_SECRET ?? '').trim();
  if (secret === '' || request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const window = parseUsageWindow(new URL(request.url).searchParams.get('window'));
  const days = await readWindow(env, window);
  return json({ ok: true, window, days });
}

/** Schedule a usage write without ever delaying the caller: waitUntil
 *  where the context offers it, floating (recordDay never rejects)
 *  otherwise. */
export function trackUsage(
  ctx: { waitUntil(promise: Promise<unknown>): void } | undefined | null,
  work: Promise<unknown>
): void {
  if (ctx && typeof ctx.waitUntil === 'function') {
    try {
      ctx.waitUntil(work);
      return;
    } catch {
      // Fall through to the floating write below.
    }
  }
  work.catch(() => {});
}
