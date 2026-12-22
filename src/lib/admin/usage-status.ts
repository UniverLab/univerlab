// The control-room agent-use totals: the owner asks how much the WhatsApp
// agent consumed each day, and the worker answers /internal/usage-status
// behind the shared WA_USAGE_SECRET. This handler is the Pages door to it,
// owner-only like the booking-status route. Pure orchestration over injected
// dependencies, so it runs unchanged in jest with a stub verifier and stub
// fetch: message counts and per-provider calls, never phone numbers, names
// or message text — the worker stores counts only.

import { isOwnerEmail, readToken } from '../sign/handlers';
import type { DayUsage } from '../../../workers/whatsapp/src/usage';

/** The selectable windows, in days. Anything else falls back to 30. */
export const USAGE_WINDOWS = [7, 30, 90] as const;

export type UsageWindow = (typeof USAGE_WINDOWS)[number];

export function parseUsageWindow(raw: unknown): UsageWindow {
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : Number.NaN;
  if (n === 7 || n === 30 || n === 90) return n;
  return 30;
}

export interface UsageStatusEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  /** Shared secret with the WhatsApp worker (the same one the worker checks). */
  WA_USAGE_SECRET?: string;
  /** The WhatsApp worker's origin; no safe default, so it is required. */
  WA_API_URL?: string;
}

export interface UsageStatusDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function isDay(value: unknown): value is DayUsage {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const day = value as Record<string, unknown>;
  return typeof day['day'] === 'string' && Array.isArray(day['providers']);
}

/** GET /api/admin-usage?window=7|30|90: daily agent-use totals proxied from
 *  the WhatsApp worker. A missing secret or worker origin answers
 *  `unconfigured`; an unreachable or refusing worker answers `unavailable`.
 *  Neither is ever reported as zero use. */
export async function handleAdminUsageStatus(
  request: Request,
  env: UsageStatusEnv,
  deps: UsageStatusDeps
): Promise<Response> {
  const token = readToken(request);
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = await deps.verify(token, env);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);

  const secret = (env.WA_USAGE_SECRET ?? '').trim();
  const base = (env.WA_API_URL ?? '').trim().replace(/\/+$/, '');
  const window = parseUsageWindow(new URL(request.url).searchParams.get('window'));
  if (secret === '' || base === '') return json({ ok: false, state: 'unconfigured', window });

  const fetchImpl = deps.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${base}/internal/usage-status?window=${window}`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
  } catch {
    return json({ ok: false, state: 'unavailable', window }, 502);
  }
  if (!res.ok) return json({ ok: false, state: 'unavailable', window }, 502);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return json({ ok: false, state: 'unavailable', window }, 502);
  }
  if (
    typeof data !== 'object' ||
    data === null ||
    Array.isArray(data) ||
    (data as Record<string, unknown>)['ok'] !== true ||
    !Array.isArray((data as Record<string, unknown>)['days']) ||
    !((data as Record<string, unknown>)['days'] as unknown[]).every(isDay)
  ) {
    return json({ ok: false, state: 'unavailable', window }, 502);
  }
  return json({ ok: true, window, days: (data as { days: DayUsage[] })['days'] });
}
