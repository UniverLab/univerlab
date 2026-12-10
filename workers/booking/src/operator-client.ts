import type { Env } from './env';

/**
 * The one door to the WhatsApp worker's operator registry. A booking-window
 * note or the morning digest travels as POST /internal/booking-notify over
 * the OPERATOR service binding; every failure is named instead of silently
 * reading as "no notification", so the control room can show it.
 */
export type OperatorFailure = 'operator-binding-missing' | 'unreachable' | 'refused' | 'invalid';

/** Every cause the digest run can report: the operator failures plus a
 *  calendar read that failed before any message could be built. */
export type OperatorReportReason = OperatorFailure | 'calendar-down';

export interface OperatorCallResult {
  ok: boolean;
  reason?: OperatorFailure;
  /** HTTP status of a refusal; absent on transport failures. */
  status?: number;
  data?: Record<string, unknown>;
}

const NOTIFY_URL = 'https://operator/internal/booking-notify';
const STATUS_KEY = 'operator-notify';
const MAX_STATUS_CHARS = 4000;

/** Today's digest result as the worker last knew it. */
export interface DigestStatus {
  state: 'sent' | 'failed';
  dateKey?: string;
  reason?: string;
  at: number;
  attempts: number;
}

/** The last same-day booking line result. */
export interface NoteStatus {
  state: 'sent' | 'failed';
  reason?: string;
  at: number;
  attempts: number;
}

export interface OperatorStatus {
  digest?: DigestStatus;
  note?: NoteStatus;
}

/** One call to the operator registry. Never throws: a missing binding, a
 *  transport failure, a non-2xx answer and an unreadable body each get their
 *  own reason so the caller can report the cause. */
export async function operatorCall(env: Env, payload: Record<string, unknown>): Promise<OperatorCallResult> {
  const operator = env.OPERATOR;
  if (!operator) return { ok: false, reason: 'operator-binding-missing' };
  let res: Response;
  try {
    res = await operator.fetch(
      new Request(NOTIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
    );
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
  if (!res.ok) return { ok: false, reason: 'refused', status: res.status };
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, reason: 'invalid', status: res.status };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { ok: false, reason: 'invalid', status: res.status };
  }
  return { ok: true, data: data as Record<string, unknown> };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEntry(value: unknown): DigestStatus | undefined {
  if (!isRecord(value)) return undefined;
  const state = value['state'];
  if (state !== 'sent' && state !== 'failed') return undefined;
  return {
    state,
    ...(typeof value['dateKey'] === 'string' ? { dateKey: value['dateKey'] } : {}),
    ...(typeof value['reason'] === 'string' ? { reason: value['reason'] } : {}),
    at: typeof value['at'] === 'number' ? value['at'] : 0,
    attempts: typeof value['attempts'] === 'number' ? value['attempts'] : 0,
  };
}

/** One small request to the Gate Durable Object's key/value store. Null when
 *  the binding is absent or the call fails: the caller then reads "unknown",
 *  never "nothing failed". */
async function notifyStore(
  env: Env,
  action: 'notifyGet' | 'notifySet',
  args: Record<string, unknown>
): Promise<Record<string, unknown> | null> {
  try {
    const ns = env.GATE;
    if (!ns) return null;
    const stub = ns.get(ns.idFromName('gate'));
    const res = await stub.fetch(
      new Request('https://gate/notify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...args }),
      })
    );
    const data: unknown = await res.json();
    return isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

/** The stored status, or null when the store is unreachable. An empty object
 *  means the store answered and holds nothing yet. */
export async function readOperatorStatus(env: Env): Promise<OperatorStatus | null> {
  const answer = await notifyStore(env, 'notifyGet', { key: STATUS_KEY });
  if (!answer || answer['ok'] !== true) return null;
  const raw = typeof answer['value'] === 'string' ? answer['value'] : '';
  if (raw === '') return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return {};
    const digest = readEntry(parsed['digest']) as DigestStatus | undefined;
    const note = readEntry(parsed['note']) as NoteStatus | undefined;
    return {
      ...(digest ? { digest } : {}),
      ...(note ? { note } : {}),
    };
  } catch {
    return {};
  }
}

/** Merge one field into the stored status. False when the store refused or
 *  is unreachable; the caller keeps going either way. */
export async function writeOperatorStatus(env: Env, patch: OperatorStatus): Promise<boolean> {
  const current = (await readOperatorStatus(env)) ?? {};
  const value = JSON.stringify({ ...current, ...patch });
  if (value.length > MAX_STATUS_CHARS) return false;
  const answer = await notifyStore(env, 'notifySet', { key: STATUS_KEY, value });
  return answer !== null && answer['ok'] === true;
}

/** Whether the stored status says today's digest already went out. */
export function digestSentLocally(status: OperatorStatus | null, dateKey: string): boolean {
  return status?.digest?.state === 'sent' && status.digest.dateKey === dateKey;
}

/** Record one operator outcome and, on failure, log the cause. A successful
 *  send is stored as `sent`; a failed one as `failed` with its reason, so the
 *  control room shows the last known state instead of a silent gap. */
export async function reportOperatorResult(
  env: Env,
  kind: 'digest' | 'note',
  outcome: OperatorCallResult | OperatorReportReason,
  dateKey?: string
): Promise<void> {
  const result: { ok: boolean; reason?: string; status?: number } =
    typeof outcome === 'string' ? { ok: false, reason: outcome } : outcome;
  const at = Date.now();
  const current = (await readOperatorStatus(env)) ?? {};
  const prev = kind === 'digest' ? current.digest : current.note;
  const attempts = (prev?.attempts ?? 0) + 1;
  const reason = result.reason ?? 'invalid';
  if (!result.ok) {
    const detail = result.status === undefined ? reason : `${reason} (${result.status})`;
    console.error(`booking operator ${kind} failed: ${detail}`);
  }
  if (kind === 'digest') {
    await writeOperatorStatus(env, {
      digest: result.ok
        ? { state: 'sent', dateKey, at, attempts }
        : { state: 'failed', dateKey, reason, at, attempts },
    });
    return;
  }
  await writeOperatorStatus(env, {
    note: result.ok ? { state: 'sent', at, attempts } : { state: 'failed', reason, at, attempts },
  });
}
