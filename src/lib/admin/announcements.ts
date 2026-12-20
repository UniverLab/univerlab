// The control-room announcements core: operate the roadmap and its linked
// announcements from the panel instead of editing files or running scripts.
// Owner-only behind Cloudflare Access; the panel's request carries only the
// Access JWT, and this proxy injects the worker Bearer from the environment
// (AUTH_TOKEN / ANNOUNCEMENTS_AUTH_TOKEN) — the token never reaches the
// browser. Pure orchestration over injected dependencies, so it runs
// unchanged in jest with a stub verifier and a stub fetch.

import { isOwnerEmail, readToken } from '../sign/handlers';
import { stripPrivateItem } from './announcement-items';

export interface AdminAnnouncementsEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  /** The announcements worker's origin; defaults to production. */
  ANNOUNCEMENTS_API_URL?: string;
  /** Bearer for the worker. Read from the environment only, never pasted. */
  AUTH_TOKEN?: string;
  /** Alias some deploys use for the same Bearer. */
  ANNOUNCEMENTS_AUTH_TOKEN?: string;
}

export interface AdminAnnouncementsDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export const DEFAULT_ANNOUNCEMENTS_API = 'https://announcements.univerlab.org';
export const ANNOUNCEMENTS_SSE_PATH = '/events';

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function bearer(env: AdminAnnouncementsEnv): string {
  return (env.AUTH_TOKEN ?? env.ANNOUNCEMENTS_AUTH_TOKEN ?? '').trim();
}

function base(env: AdminAnnouncementsEnv): string {
  return (env.ANNOUNCEMENTS_API_URL ?? '').trim().replace(/\/+$/, '') || DEFAULT_ANNOUNCEMENTS_API;
}

async function authedOwner(
  request: Request,
  env: AdminAnnouncementsEnv,
  deps: AdminAnnouncementsDeps
): Promise<{ email: string; token: string } | Response> {
  const token = readToken(request);
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = await deps.verify(token, env);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  if (bearer(env) === '') return json({ ok: false, error: 'unconfigured' }, 503);
  return { email, token };
}

function authHeaders(env: AdminAnnouncementsEnv): Record<string, string> {
  return { Authorization: `Bearer ${bearer(env)}` };
}

/** GET /api/admin-announcements: roadmap items with their entries roll-up.
 *  The upstream private read may carry `notes`/`refs`; they are stripped
 *  here so they never reach the browser. */
export async function handleListAnnouncements(
  request: Request,
  env: AdminAnnouncementsEnv,
  deps: AdminAnnouncementsDeps
): Promise<Response> {
  const owner = await authedOwner(request, env, deps);
  if (owner instanceof Response) return owner;
  const fetchImpl = deps.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${base(env)}/roadmap?private=1`, { headers: authHeaders(env) });
  } catch {
    return json({ ok: false, error: 'unavailable' }, 502);
  }
  if (!res.ok) return json({ ok: false, error: 'unavailable' }, 502);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return json({ ok: false, error: 'unavailable' }, 502);
  }
  const items = isRecord(data) && Array.isArray(data['items']) ? data['items'] : null;
  if (!items) return json({ ok: false, error: 'unavailable' }, 502);
  return json({ ok: true, items: items.map(stripPrivateItem) });
}

export type AnnounceAction = 'schedule' | 'publish' | 'retract';

interface ActionBody {
  action: AnnounceAction;
  roadmapId: string;
  entryId: string | null;
  title: string;
  body: string;
  titleEs: string;
  bodyEs: string;
  ownerOk: boolean;
}

function readActionBody(body: unknown): ActionBody | null {
  if (!isRecord(body)) return null;
  const action = body['action'];
  if (action !== 'schedule' && action !== 'publish' && action !== 'retract') return null;
  const roadmapId = typeof body['roadmap_id'] === 'string' ? body['roadmap_id'].trim() : '';
  if (!roadmapId) return null;
  const entryId = body['entry_id'];
  return {
    action,
    roadmapId,
    entryId: typeof entryId === 'string' && entryId.trim() !== '' ? entryId.trim() : null,
    title: typeof body['title'] === 'string' ? body['title'].trim() : '',
    body: typeof body['body'] === 'string' ? body['body'].trim() : '',
    titleEs: typeof body['title_es'] === 'string' ? body['title_es'].trim() : '',
    bodyEs: typeof body['body_es'] === 'string' ? body['body_es'].trim() : '',
    ownerOk: body['owner_ok'] === true,
  };
}

/** The item as the worker sees it now — the publish guard reads `entries`
 *  here, never from the panel's stale table. */
async function readItem(
  fetchImpl: typeof fetch,
  env: AdminAnnouncementsEnv,
  id: string
): Promise<{ status: number; entries: { count: number } } | null> {
  let res: Response;
  try {
    res = await fetchImpl(`${base(env)}/roadmap/${encodeURIComponent(id)}?private=1`, {
      headers: authHeaders(env),
    });
  } catch {
    return null;
  }
  if (!res.ok) return { status: res.status, entries: { count: 0 } };
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return null;
  }
  const item = isRecord(data) ? data['item'] : null;
  const entries = isRecord(item) && isRecord(item['entries']) ? item['entries'] : {};
  const count = typeof entries['count'] === 'number' ? entries['count'] : 0;
  return { status: 200, entries: { count } };
}

/** POST /api/admin-announcements: schedule (PATCH state to next), publish
 *  (PUT entry linked by roadmap_id, only with the owner's explicit OK and
 *  only when nothing links the item yet), or retract (DELETE the entry, or
 *  archive the item when no entry id is named). */
export async function handleAnnounceAction(
  request: Request,
  env: AdminAnnouncementsEnv,
  deps: AdminAnnouncementsDeps
): Promise<Response> {
  const owner = await authedOwner(request, env, deps);
  if (owner instanceof Response) return owner;
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  const body = readActionBody(raw);
  if (!body) return json({ ok: false, error: 'invalid' }, 400);
  const fetchImpl = deps.fetchImpl ?? fetch;
  const api = base(env);
  const headers = { ...authHeaders(env), 'Content-Type': 'application/json' };

  if (body.action === 'schedule') {
    let res: Response;
    try {
      res = await fetchImpl(`${api}/roadmap/${encodeURIComponent(body.roadmapId)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ state: 'next' }),
      });
    } catch {
      return json({ ok: false, error: 'unavailable' }, 502);
    }
    if (!res.ok) return json({ ok: false, error: 'failed', status: res.status }, 502);
    return json({ ok: true, action: 'schedule', roadmap_id: body.roadmapId, state: 'next' });
  }

  if (body.action === 'publish') {
    // The owner's explicit OK rides with the draft the preview showed; the
    // draft text is required in both languages, like the worker demands.
    if (!body.ownerOk) return json({ ok: false, error: 'needs_owner_ok' }, 403);
    if (!body.title || !body.body || !body.titleEs || !body.bodyEs) {
      return json({ ok: false, error: 'invalid' }, 400);
    }
    // Never publish twice: re-read the item and refuse when it already
    // links an entry, even if the panel rendered before the first publish.
    const current = await readItem(fetchImpl, env, body.roadmapId);
    if (!current) return json({ ok: false, error: 'unavailable' }, 502);
    if (current.status === 404) return json({ ok: false, error: 'missing' }, 404);
    if (current.status !== 200) return json({ ok: false, error: 'unavailable' }, 502);
    if (current.entries.count > 0) return json({ ok: false, error: 'already_published' }, 409);
    let res: Response;
    try {
      res = await fetchImpl(`${api}/`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          title: body.title,
          body: body.body,
          title_es: body.titleEs,
          body_es: body.bodyEs,
          type: 'update',
          topic: 'general',
          roadmap_id: body.roadmapId,
        }),
      });
    } catch {
      return json({ ok: false, error: 'unavailable' }, 502);
    }
    if (res.status === 409 || res.status === 400) {
      return json({ ok: false, error: 'already_published' }, 409);
    }
    if (!res.ok) return json({ ok: false, error: 'failed', status: res.status }, 502);
    let entry: unknown = null;
    try {
      entry = await res.json();
    } catch {
      entry = null;
    }
    const id = isRecord(entry) && typeof entry['id'] === 'string' ? entry['id'] : null;
    return json({ ok: true, action: 'publish', roadmap_id: body.roadmapId, entry_id: id }, 201);
  }

  // Retract: remove the linked entry, or archive the item when the row
  // names no entry (an idea withdrawn before ever shipping).
  if (body.entryId) {
    let res: Response;
    try {
      res = await fetchImpl(`${api}/${encodeURIComponent(body.entryId)}`, {
        method: 'DELETE',
        headers: authHeaders(env),
      });
    } catch {
      return json({ ok: false, error: 'unavailable' }, 502);
    }
    if (res.status === 404) return json({ ok: false, error: 'missing' }, 404);
    if (!res.ok) return json({ ok: false, error: 'failed', status: res.status }, 502);
    return json({ ok: true, action: 'retract', roadmap_id: body.roadmapId, entry_id: body.entryId });
  }
  let res: Response;
  try {
    res = await fetchImpl(`${api}/roadmap/${encodeURIComponent(body.roadmapId)}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ archived: true }),
    });
  } catch {
    return json({ ok: false, error: 'unavailable' }, 502);
  }
  if (res.status === 404) return json({ ok: false, error: 'missing' }, 404);
  if (!res.ok) return json({ ok: false, error: 'failed', status: res.status }, 502);
  return json({ ok: true, action: 'retract', roadmap_id: body.roadmapId, archived: true });
}
