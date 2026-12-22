// Daily WhatsApp agent-use totals: messages received and sent plus, per
// provider and model, calls, failed calls and input/output tokens. Counts
// only — no phone number, name or message text ever reaches these rows.
// Days are America/Bogota calendar keys (the lab's wall time), stored one
// row per day in the Operator Durable Object's SQLite `wa_usage` table.
// The DO serializes its fetches, so events recorded at the same time are
// all counted, and recording makes no KV write.
//
// This module is pure: types, token parsing and day-merge helpers only.
// Recording and reading run inside Operator (usageRecord/usageRead) and
// over its fetch; nothing here touches KV, SQLite or the network.

// (Bogota day keys come from schedule.ts at the call sites.)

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

/** The provider label for Meta's messaging API (outbound WhatsApp sends).
 *  It never reports tokens, so its rows always read unknown. */
export const MESSAGING_PROVIDER = 'meta-messaging';
/** The model label for Meta's messaging API sends. */
export const MESSAGING_MODEL = 'whatsapp';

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

export function emptyDay(day: string): DayUsage {
  return { day, received: 0, sent: 0, sendFailed: 0, providers: [] };
}

export function cleanDay(day: string, raw: unknown): DayUsage {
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

export function applyCall(day: DayUsage, call: ModelCall): void {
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

/** Fold one patch into a day: message counters plus every model call.
 *  Pure — the Operator persists the merged day with an UPSERT. */
export function applyPatch(day: DayUsage, patch: DayPatch): void {
  day.received += cleanCount(patch.received);
  day.sent += cleanCount(patch.sent);
  day.sendFailed += cleanCount(patch.sendFailed);
  for (const call of Array.isArray(patch.models) ? patch.models : []) {
    if (typeof call === 'object' && call !== null) applyCall(day, call as ModelCall);
  }
}
