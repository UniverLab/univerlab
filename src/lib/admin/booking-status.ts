// The control-room booking-status core: the owner asks whether today's
// morning digest reached the operator, and when it did not, why. The booking
// worker answers /internal/operator-status behind the shared
// SIGN_BOOKING_SECRET; this handler is the Pages door to it, owner-only like
// the analytics route. Pure orchestration over injected dependencies, so it
// runs unchanged in jest with a stub verifier and a stub fetch.

import { isOwnerEmail, readToken } from '../sign/handlers';

export interface BookingStatusEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  /** Shared secret with the booking worker (the same one sign-booking uses). */
  SIGN_BOOKING_SECRET?: string;
  /** The booking worker's origin; defaults to production. */
  BOOKING_API_URL?: string;
}

export interface BookingStatusDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

const DEFAULT_BOOKING_API = 'https://booking.univerlab.org';

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEntry(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const state = value['state'];
  if (state !== 'sent' && state !== 'failed') return null;
  return value;
}

/** GET /api/admin-booking: today's digest status and the last operator-note
 *  status, proxied from the booking worker. A missing secret answers
 *  `unconfigured`; an unreachable or refusing worker answers `unavailable`.
 *  Neither is ever reported as a healthy digest. */
export async function handleAdminBookingStatus(
  request: Request,
  env: BookingStatusEnv,
  deps: BookingStatusDeps
): Promise<Response> {
  const token = readToken(request);
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = await deps.verify(token, env);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);

  const secret = (env.SIGN_BOOKING_SECRET ?? '').trim();
  if (secret === '') return json({ ok: false, state: 'unconfigured' });

  const base = (env.BOOKING_API_URL ?? '').trim().replace(/\/+$/, '') || DEFAULT_BOOKING_API;
  const fetchImpl = deps.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${base}/internal/operator-status`, {
      headers: { Authorization: `Bearer ${secret}` },
    });
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (!res.ok) return json({ ok: false, state: 'unavailable' }, 502);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (!isRecord(data) || data['ok'] !== true) {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  return json({
    ok: true,
    digest: readEntry(data['digest']),
    note: readEntry(data['note']),
  });
}
