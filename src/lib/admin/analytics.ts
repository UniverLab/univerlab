// The control-room analytics core: aggregate campaign-funnel and installer
// counts from Cloudflare's Analytics Engine SQL API. Pure orchestration over
// injected dependencies — the Pages Function file under functions/api/ is a
// thin adapter, so this handler runs unchanged in jest with a stub verifier,
// a stub fetch and a stub cache.
//
// Datasets (written elsewhere, read here):
// - `univerlab_funnel` (functions/funnel-landing.ts, functions/api/event.ts):
//   blob1 event, blob2 tool, blob3 path, blob4 utm_source, blob5 utm_medium,
//   blob6 utm_campaign, blob7 utm_content, blob8 country,
//   blob9 copy kind ('' for landings, 'install' or 'prompt' on copy_install).
// - `univerlab_installs` (workers/get/src/index.ts): blob1 tool,
//   blob2 platform, blob3 clientClass, blob4 country, blob5 referrer host,
//   blob6 outcome.
// - `univerlab_canopy_reads` (workers/announcements/src/canopy-reads.ts):
//   blob1 canopy version. One point per canopy read of the feed; nothing else.

import { isOwnerEmail, readToken } from '../sign/handlers';

/** The selectable windows, in days. Anything else falls back to 30. */
export const ANALYTICS_WINDOWS = [7, 30, 90] as const;

export type AnalyticsWindow = (typeof ANALYTICS_WINDOWS)[number];

export function parseAnalyticsWindow(raw: unknown): AnalyticsWindow {
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : Number.NaN;
  if (n === 7 || n === 30 || n === 90) return n;
  return 30;
}

export interface AnalyticsEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  CF_ACCOUNT_ID?: string;
  CF_ANALYTICS_TOKEN?: string;
}

export interface AnalyticsDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
  cache?: {
    match(request: Request): Promise<Response | undefined>;
    put(request: Request, response: Response): Promise<void>;
  };
}

export interface FunnelRow {
  event: string;
  tool: string;
  path: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  count: number;
}

export interface InstallRow {
  tool: string;
  clientClass: string;
  outcome: string;
  count: number;
}

/** One aggregate WhatsApp funnel row: per day and per origin, the stage
 *  each counted conversation reached. Handoffs are separate rows under the
 *  `wa_handoff` event — never one of the six booking stages. */
export interface WaRow {
  day: string;
  event: string;
  stage: string;
  origin: string;
  count: number;
}

/** Coarse client class for the installs table: installer CLIs together,
 *  browsers together, everything else together. */
export function coarseClientClass(raw: string): 'installer' | 'browser' | 'other' {
  const s = raw.trim().toLowerCase();
  if (s === 'curl' || s === 'wget' || s === 'powershell') return 'installer';
  if (s === 'browser') return 'browser';
  return 'other';
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** Read-only aggregate over the funnel dataset: totals per event and UTM
 *  triple. `days` is allowlisted by parseAnalyticsWindow, so interpolation
 *  is safe. */
export function buildFunnelQuery(days: AnalyticsWindow): string {
  return (
    `SELECT blob1 AS event, blob2 AS tool, blob3 AS path, blob4 AS utm_source, blob5 AS utm_medium, blob6 AS utm_campaign, ` +
    `SUM(_sample_interval) AS count FROM univerlab_funnel ` +
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY ` +
    `GROUP BY blob1, blob2, blob3, blob4, blob5, blob6 ORDER BY count DESC`
  );
}

/** Read-only aggregate over the installs dataset: totals per tool and raw
 *  client class (the panel maps them to the coarse class). */
export function buildInstallsQuery(days: AnalyticsWindow): string {
  return (
    `SELECT blob1 AS tool, blob3 AS client_class, blob6 AS outcome, SUM(_sample_interval) AS count FROM univerlab_installs ` +
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY ` +
    `GROUP BY blob1, blob3, blob6 ORDER BY count DESC`
  );
}

/** Read-only aggregate over the WhatsApp funnel points in `univerlab_funnel`:
 *  per day and per origin, how many conversations reached each booking stage.
 *  Blob1 carries the event, blob2 the stage, blob3 the origin; the `wa_%`
 *  filter keeps the site funnel rows out. `days` is allowlisted by
 *  parseAnalyticsWindow, so interpolation is safe. */
export function buildWaFunnelQuery(days: AnalyticsWindow): string {
  return (
    `SELECT toDate(timestamp) AS day, blob1 AS event, blob2 AS stage, blob3 AS origin, ` +
    `SUM(_sample_interval) AS count FROM univerlab_funnel ` +
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY AND blob1 LIKE 'wa_%' ` +
    `GROUP BY day, event, stage, origin ORDER BY day, count DESC`
  );
}

/** Hourly reads of canopy by version over the window. `days` is allowlisted
 *  by parseAnalyticsWindow, so interpolation is safe. The window is always at
 *  least 7 days, so this one query also covers the last 24 hours used for the
 *  version shares. */
export function buildCanopyReadsQuery(days: AnalyticsWindow): string {
  return (
    `SELECT toStartOfInterval(timestamp, INTERVAL '1' HOUR) AS hour, blob1 AS version, ` +
    `SUM(_sample_interval) AS count FROM univerlab_canopy_reads ` +
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY ` +
    `GROUP BY hour, version ORDER BY hour`
  );
}

export interface CanopyReadRow {
  /** Start of the hour, epoch milliseconds. */
  hour: number;
  version: string;
  count: number;
}

export interface CanopyReads {
  ok: true;
  /** Largest number of reads in one hour of the window. */
  busiestHour: number;
  /** Reads of the window divided by the hours from its first read until now, one decimal. */
  averagePerHour: number;
  /** Share of the reads of the last 24 hours, in percent, one decimal, largest first. */
  versions: { version: string; share: number }[];
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Pure: the three canopy numbers from the hourly rows. `now` is injected so
 *  tests are exact. Empty rows give zeros and no versions. */
export function summarizeCanopyReads(rows: CanopyReadRow[], now: number): CanopyReads {
  const perHour = new Map<number, number>();
  let total = 0;
  let first = Number.POSITIVE_INFINITY;
  for (const r of rows) {
    perHour.set(r.hour, (perHour.get(r.hour) ?? 0) + r.count);
    total += r.count;
    if (r.count > 0 && r.hour < first) first = r.hour;
  }
  let busiestHour = 0;
  for (const v of perHour.values()) if (v > busiestHour) busiestHour = v;

  const hours = Number.isFinite(first) ? Math.max(1, (now - first) / HOUR_MS) : 1;
  const averagePerHour = Number((total / hours).toFixed(1));

  const byVersion = new Map<string, number>();
  let base = 0;
  const cutoff = now - DAY_MS;
  for (const r of rows) {
    if (r.hour < cutoff) continue;
    byVersion.set(r.version, (byVersion.get(r.version) ?? 0) + r.count);
    base += r.count;
  }
  const versions = [...byVersion.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([version, count]) => ({
      version,
      share: base > 0 ? Number(((count / base) * 100).toFixed(1)) : 0,
    }));

  return { ok: true, busiestHour, averagePerHour, versions };
}

/** Analytics Engine returns the hour as "YYYY-MM-DD HH:MM:SS" in UTC, with
 *  no zone marker; read it as UTC. NaN when it does not parse. */
function hourMs(raw: unknown): number {
  const s = String(raw ?? '').trim();
  if (s === '') return Number.NaN;
  const iso = /[zZ]$|[+-]\d\d:?\d\d$/.test(s) ? s.replace(' ', 'T') : s.replace(' ', 'T') + 'Z';
  return Date.parse(iso);
}

function canopyRows(data: Record<string, unknown>[]): CanopyReadRow[] {
  const out: CanopyReadRow[] = [];
  for (const r of data) {
    const hour = hourMs(r['hour']);
    if (!Number.isFinite(hour)) continue;
    out.push({ hour, version: str(r['version']), count: num(r['count']) });
  }
  return out;
}

function num(v: unknown): number {
  const n = typeof v === 'number' ? v : Number.parseFloat(String(v ?? ''));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

/** One Analytics Engine SQL call: POST the read-only query, return the
 *  `data` rows. Throws on any transport or API failure — the caller
 *  decides whether stale cache or an explicit error answers. */
export async function fetchSql(
  accountId: string,
  token: string,
  sql: string,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>[]> {
  const res = await fetchImpl(
    `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain; charset=utf-8' },
      body: sql,
    },
  );
  if (!res.ok) throw new Error(`analytics sql failed (${res.status})`);
  let payload: unknown;
  try {
    payload = (await res.json()) as unknown;
  } catch {
    throw new Error('analytics sql unreadable');
  }
  const data = (payload as Record<string, unknown>)?.['data'];
  if (!Array.isArray(data)) throw new Error('analytics sql malformed');
  return data as Record<string, unknown>[];
}

function funnelRows(data: Record<string, unknown>[]): FunnelRow[] {
  return data.map((r) => ({
    event: str(r['event']),
    tool: str(r['tool']),
    path: str(r['path']),
    utm_source: str(r['utm_source']),
    utm_medium: str(r['utm_medium']),
    utm_campaign: str(r['utm_campaign']),
    count: num(r['count']),
  }));
}

function installRows(data: Record<string, unknown>[]): InstallRow[] {
  return data.map((r) => ({
    tool: str(r['tool']),
    clientClass: str(r['client_class']),
    outcome: str(r['outcome']),
    count: num(r['count']),
  }));
}

function waRows(data: Record<string, unknown>[]): WaRow[] {
  return data.map((r) => ({
    day: String(r['day'] ?? ''),
    event: str(r['event']),
    stage: str(r['stage']),
    origin: str(r['origin']),
    count: num(r['count']),
  }));
}

/** GET /api/admin-analytics?window=7|30|90: owner-only aggregate counts.
 *  Missing credentials answer an explicit `unconfigured` state (never
 *  zeros); a failed SQL call serves stale cache when there is one, and
 *  `ok: false` otherwise — also never zeros. */
export async function handleAdminAnalytics(
  request: Request,
  env: AnalyticsEnv,
  deps: AnalyticsDeps,
): Promise<Response> {
  const token = readToken(request);
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = await deps.verify(token, env);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);

  const window = parseAnalyticsWindow(new URL(request.url).searchParams.get('window'));
  const accountId = (env.CF_ACCOUNT_ID ?? '').trim();
  const apiToken = (env.CF_ANALYTICS_TOKEN ?? '').trim();
  if (accountId === '' || apiToken === '') {
    return json({ ok: false, state: 'unconfigured', window });
  }

  const cacheKey = new Request(`https://admin-analytics.local/api/admin-analytics?window=${window}`);
  const cache = deps.cache;
  if (cache) {
    try {
      const hit = await cache.match(cacheKey);
      if (hit) return hit;
    } catch {
      // A broken cache never blocks the live query.
    }
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  // The canopy count is its own query: when it fails the rest is still
  // delivered, and the answer is not cached (see below).
  const canopyPromise: Promise<CanopyReads | { ok: false }> = fetchSql(
    accountId,
    apiToken,
    buildCanopyReadsQuery(window),
    fetchImpl,
  ).then(
    (data) => summarizeCanopyReads(canopyRows(data), Date.now()),
    () => ({ ok: false as const }),
  );
  let funnel: FunnelRow[];
  let installs: InstallRow[];
  let wa: WaRow[];
  let canopyReads: CanopyReads | { ok: false };
  try {
    const [funnelData, installsData, waData, canopy] = await Promise.all([
      fetchSql(accountId, apiToken, buildFunnelQuery(window), fetchImpl),
      fetchSql(accountId, apiToken, buildInstallsQuery(window), fetchImpl),
      fetchSql(accountId, apiToken, buildWaFunnelQuery(window), fetchImpl),
      canopyPromise,
    ]);
    canopyReads = canopy;
    funnel = funnelRows(funnelData);
    installs = installRows(installsData);
    wa = waRows(waData);
  } catch (err) {
    const msg =
      err instanceof Error && err.message.startsWith('analytics sql ')
        ? err.message
        : 'analytics sql transport failed';
    console.error(msg);
    return json({ ok: false, error: 'unavailable', window }, 502);
  }

  const res = json({ ok: true, window, funnel, installs, wa, canopyReads });
  if (cache && canopyReads.ok) {
    const cached = new Response(await res.clone().text(), {
      status: 200,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'max-age=3600' },
    });
    try {
      await cache.put(cacheKey, cached);
    } catch {
      // The live answer stands without the cache write.
    }
  }
  return res;
}

/** The panel strings the analytics failure mapping needs: every key is
 *  optional so older pages keep working with the English defaults. */
export interface AnalyticsErrorStrings {
  analyticsUnconfigured?: string;
  analyticsUnavailable?: string;
  analyticsUnauthorized?: string;
  analyticsError?: string;
}

/** Map an analytics API answer to the notice the panel shows, or null when
 *  the answer carries usable rows. Order matters: a refused session wins
 *  over the body, then the explicit unconfigured state, then the
 *  unavailable error; anything else without rows is a generic error that
 *  names the HTTP status. */
export function analyticsFailureMessage(
  status: number,
  data: Record<string, unknown> | null,
  s: AnalyticsErrorStrings,
): string | null {
  if (status === 401 || status === 403) {
    return s.analyticsUnauthorized || 'The session is not allowed. Sign in again.';
  }
  const obj = data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  if (obj && obj['state'] === 'unconfigured') {
    return s.analyticsUnconfigured || 'Analytics is not configured.';
  }
  if (obj && obj['error'] === 'unavailable') {
    return s.analyticsUnavailable || 'The analytics service did not answer. The numbers will return on the next load.';
  }
  if (status >= 200 && status < 300 && obj && obj['ok'] !== false) {
    return null;
  }
  const template = s.analyticsError || 'Could not load the analytics ({status}).';
  return template.split('{status}').join(String(status));
}
