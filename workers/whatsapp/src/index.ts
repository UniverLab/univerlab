import { parseInbound, parseStatuses, verifySignature } from './meta';
import { parseUsageWindow, type DayPatch } from './usage';
import { handleContactTrail, handleContactsList } from './contacts';
import type { Env } from './env';

/** Fold one patch into the Operator's agent-use totals without ever
 *  delaying or breaking the webhook: a fire-and-forget usageRecord,
 *  errors swallowed. */
function fireUsageRecord(env: Env, ctx: ExecutionContext, patch: DayPatch): void {
  try {
    const ns = env.REGISTRY;
    if (!ns) return;
    const stub = ns.get(ns.idFromName('operator'));
    const work = stub
      .fetch(
        new Request('https://operator/usage', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'usageRecord', patch, nowMs: Date.now() }),
        })
      )
      .then(() => undefined, () => undefined);
    try {
      ctx.waitUntil(work);
    } catch {
      /* floating below: the webhook never waits */
    }
    work.catch(() => {});
  } catch {
    /* counting never breaks the webhook */
  }
}

/** GET /internal/usage-status?window=7|30|90 behind the shared
 *  WA_USAGE_SECRET bearer: the last N Bogota days of agent-use totals,
 *  read from the Operator's SQLite store. Counts only — the stored days
 *  carry no phone, name or message text. */
async function handleUsageStatus(request: Request, env: Env): Promise<Response> {
  const json = (obj: unknown, status = 200): Response =>
    new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
  const secret = (env.WA_USAGE_SECRET ?? '').trim();
  if (secret === '' || request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const window = parseUsageWindow(new URL(request.url).searchParams.get('window'));
  const ns = env.REGISTRY;
  if (!ns) return json({ ok: false, error: 'unavailable' }, 503);
  try {
    const stub = ns.get(ns.idFromName('operator'));
    const res = await stub.fetch(
      new Request('https://operator/usage', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'usageRead', days: window, nowMs: Date.now() }),
      })
    );
    if (!res.ok) return json({ ok: false, error: 'unavailable' }, 502);
    const data = (await res.json()) as { days?: unknown };
    if (!data || !Array.isArray(data.days)) return json({ ok: false, error: 'unavailable' }, 502);
    return json({ ok: true, window, days: data.days });
  } catch {
    return json({ ok: false, error: 'unavailable' }, 502);
  }
}

export { Conversation } from './conversation';
export { Operator } from './operator';

/**
 * Payloads the standalone booking worker posts over the OPERATOR service
 * binding. The endpoint is reachable over plain HTTP too, so every field
 * is strictly validated and the note door only writes one fixed operator
 * tag: forged traffic cannot reach any other surface.
 */
type BookingNotify =
  | { type: 'digestSent'; dateKey: string }
  | { type: 'digest'; dateKey: string; text: string }
  | { type: 'note'; name: string; text: string };

function parseBookingNotify(payload: unknown): BookingNotify | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const body = payload as Record<string, unknown>;
  if (body.type === 'digestSent' || body.type === 'digest') {
    if (typeof body.dateKey !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.dateKey)) return null;
    if (body.type === 'digestSent') return { type: 'digestSent', dateKey: body.dateKey };
    if (typeof body.text !== 'string' || body.text.length > 4000) return null;
    return { type: 'digest', dateKey: body.dateKey, text: body.text };
  }
  if (body.type === 'note') {
    if (typeof body.name !== 'string' || !body.name || body.name.length > 80) return null;
    if (typeof body.text !== 'string' || !body.text || body.text.length > 2000) return null;
    return { type: 'note', name: body.name, text: body.text };
  }
  return null;
}

async function handleBookingNotify(req: Request, env: Env): Promise<Response> {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return new Response('bad request', { status: 400 });
  }
  const notify = parseBookingNotify(payload);
  if (!notify || !env.REGISTRY) return new Response('bad request', { status: 400 });
  const stub = env.REGISTRY.get(env.REGISTRY.idFromName('operator'));
  const call = async (body: Record<string, unknown>): Promise<Response> =>
    stub.fetch(
      new Request('https://operator/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    );
  if (notify.type === 'digestSent') {
    return call({ action: 'bookingDigestSent', dateKey: notify.dateKey });
  }
  if (notify.type === 'digest') {
    return call({ action: 'bookingDigest', dateKey: notify.dateKey, text: notify.text });
  }
  return call({ action: 'note', name: notify.name, text: notify.text, tag: 'CITA', priority: 'normal' });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname === '/webhook') {
      if (
        url.searchParams.get('hub.mode') === 'subscribe' &&
        url.searchParams.get('hub.verify_token') === env.WA_VERIFY_TOKEN
      ) {
        return new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 });
      }
      return new Response('forbidden', { status: 403 });
    }
    if (req.method === 'POST' && url.pathname === '/webhook') {
      const body = await req.text();
      if (!(await verifySignature(body, req.headers.get('x-hub-signature-256'), env.WA_APP_SECRET))) {
        console.warn(JSON.stringify({ event: 'wa_webhook_bad_signature' }));
        return new Response('unauthorized', { status: 401 });
      }
      let payload: unknown;
      try {
        payload = JSON.parse(body);
      } catch {
        console.warn(JSON.stringify({ event: 'wa_webhook_bad_json' }));
        return new Response('bad request', { status: 400 });
      }
      // A late 131047 failure for a message sent to the operator wakes the
      // same template plus email fallback for the notice it carried, once
      // per notice. Statuses for client-bound messages keep quiet handling.
      for (const s of parseStatuses(payload)) {
        if (s.status !== 'failed' || !s.errorCodes.includes(131047)) continue;
        const operator = (env.OPERATOR_PHONE ?? '').replace(/\D/g, '');
        if (!operator || s.recipient !== operator || !env.REGISTRY) continue;
        try {
          const stub = env.REGISTRY.get(env.REGISTRY.idFromName('operator')) as unknown as {
            deliveryStatus?: (status: typeof s) => Promise<unknown>;
          };
          if (typeof stub.deliveryStatus === 'function') ctx.waitUntil(stub.deliveryStatus(s));
        } catch {
          /* a failed fallback never breaks the webhook */
        }
      }
      for (const m of parseInbound(payload)) {
        // Every inbound message counts toward today's use totals, operator
        // commands included; recording rides waitUntil, never the reply.
        fireUsageRecord(env, ctx, { received: 1 });
        // Messages from the operator's own number are commands, never
        // client conversations; every other number never runs commands.
        const operator = (env.OPERATOR_PHONE ?? '').replace(/\D/g, '');
        if (m.from !== '' && m.from === operator && env.REGISTRY) {
          console.log(
            JSON.stringify({
              event: 'wa_inbound',
              route: 'operator',
              id_kind: m.from.startsWith('u:') ? 'bsuid' : 'phone',
            })
          );
          ctx.waitUntil(env.REGISTRY.get(env.REGISTRY.idFromName('operator')).command(m));
        } else {
          console.log(
            JSON.stringify({
              event: 'wa_inbound',
              route: 'client',
              id_kind: m.from.startsWith('u:') ? 'bsuid' : 'phone',
            })
          );
          ctx.waitUntil(env.CONVERSATION.get(env.CONVERSATION.idFromName(m.from)).receive(m));
        }
      }
      return new Response('ok', { status: 200 });
    }
    if (req.method === 'GET' && url.pathname === '/health') {
      return new Response('ok', { status: 200 });
    }
    if (req.method === 'POST' && url.pathname === '/internal/booking-notify') {
      return handleBookingNotify(req, env);
    }
    // Owner-only read of the daily agent-use totals, behind the shared
    // WA_USAGE_SECRET bearer. The site proxies it after its own owner gate.
    if (req.method === 'GET' && url.pathname === '/internal/usage-status') {
      return handleUsageStatus(req, env);
    }
    // Owner-only contact list and trail reads behind the shared
    // WA_CONTACTS_SECRET bearer. The site proxies it after its own owner
    // gate; without valid credentials the worker answers 401 and nothing
    // about the contacts.
    if (req.method === 'GET' && url.pathname === '/internal/contacts') {
      return handleContactsList(req, env);
    }
    if (req.method === 'POST' && url.pathname === '/internal/contacts/trail') {
      return handleContactTrail(req, env);
    }
    // The site's signing flow reports here when a document is signed: one
    // line through the operator gate, so quiet hours and away still hold it.
    // Shared secret with the site's SIGN_NOTIFY_* env, never committed.
    if (req.method === 'POST' && url.pathname === '/internal/signed') {
      const secret = env.SIGN_NOTIFY_SECRET;
      if (!secret || req.headers.get('Authorization') !== `Bearer ${secret}`) {
        return new Response('unauthorized', { status: 401 });
      }
      let payload: unknown;
      try {
        payload = await req.json();
      } catch {
        return new Response('bad request', { status: 400 });
      }
      const text =
        typeof payload === 'object' && payload !== null && typeof (payload as { text?: unknown }).text === 'string'
          ? ((payload as { text: string }).text ?? '')
          : '';
      if (text === '' || !env.REGISTRY) return new Response('bad request', { status: 400 });
      const stub = env.REGISTRY.get(env.REGISTRY.idFromName('operator'));
      await stub.fetch(
        new Request('https://operator/note', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'note', name: 'firma', text, tag: 'FIRMA', priority: 'normal' }),
        }),
      );
      return new Response('ok', { status: 200 });
    }
    return new Response('not found', { status: 404 });
  },
};
