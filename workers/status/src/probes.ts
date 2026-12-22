/**
 * univerlab-status — live health probes.
 *
 * Every 5 minutes the Cron handler probes 8 targets in 2 groups in parallel
 * (5s per-target timeout, never throws) and persists exactly 1 KV key:
 * `state` (the newest run plus the last 288 runs = 24h).
 */

export type Overall = 'operational' | 'degraded' | 'outage';

export type GroupId = 'public' | 'workers';

export interface ProbeResult {
  id: string;
  group: GroupId;
  ok: boolean;
  status_code: number;
  latency_ms: number;
  checked_at: string;
  error?: string;
}

export interface HistoryEntry {
  checked_at: string;
  overall: Overall;
  services: ProbeResult[];
}

export interface StatusSnapshot {
  overall: Overall;
  updated_at: string;
  services: ProbeResult[];
  history_24h: { uptime_pct: number; samples: number };
}

/** Single KV value: the newest run plus the 24h rolling window. */
export interface StatusState {
  latest: StatusSnapshot | null;
  history: HistoryEntry[];
}

/** Rolling window: 288 five-minute samples = 24h. */
export const HISTORY_LIMIT = 288;

/** Per-target timeout: a hung target degrades the run, never the Cron. */
export const PROBE_TIMEOUT_MS = 5000;

export interface ProbeTarget {
  id: string;
  group: GroupId;
  url: string;
  binding?: string;
}

export const TARGETS: ProbeTarget[] = [
  { id: 'site', group: 'public', url: 'https://univerlab.org/' },
  { id: 'remote', group: 'public', url: 'https://remote.univerlab.org/' },
  { id: 'graphs', group: 'public', url: 'https://graphs.univerlab.org/' },
  { id: 'quorum', group: 'public', url: 'https://quorum.univerlab.org/' },
  { id: 'whatsapp-agent', group: 'workers', url: 'https://internal/health', binding: 'WHATSAPP' },
  { id: 'announcements', group: 'workers', url: 'https://internal/health', binding: 'ANNOUNCEMENTS' },
  { id: 'booking', group: 'workers', url: 'https://internal/health', binding: 'BOOKING' },
  { id: 'installer', group: 'workers', url: 'https://internal/health', binding: 'GET_WORKER' },
];

export interface ProbeEnv {
  WHATSAPP?: Fetcher;
  BOOKING?: Fetcher;
  ANNOUNCEMENTS?: Fetcher;
  GET_WORKER?: Fetcher;
  [key: string]: unknown;
}

async function probeOne(
  target: ProbeTarget,
  env: ProbeEnv,
  fetchImpl: typeof fetch,
  now: string
): Promise<ProbeResult> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    let res: Response;
    if (target.binding && env[target.binding]) {
      const svc = env[target.binding] as Fetcher;
      res = await svc.fetch(new Request('https://internal/health', { signal: controller.signal }));
    } else {
      res = await fetchImpl(target.url, { method: 'GET', redirect: 'follow', signal: controller.signal });
    }
    try {
      await res.arrayBuffer();
    } catch {
      // Draining the body must never fail the probe; the status stands.
    }
    return {
      id: target.id,
      group: target.group,
      ok: res.status >= 200 && res.status < 400,
      status_code: res.status,
      latency_ms: Date.now() - started,
      checked_at: now,
    };
  } catch (err) {
    const message = err instanceof Error ? err.name : 'error';
    return {
      id: target.id,
      group: target.group,
      ok: false,
      status_code: 0,
      latency_ms: Date.now() - started,
      checked_at: now,
      error: message === 'AbortError' ? 'timeout' : message,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Overall status. `outage` only when BOTH core surfaces (site + remote) are
 * down; any other single failing target is `degraded`; all healthy is
 * `operational`. Never throws: a bad target list still returns a verdict.
 */
export function computeOverall(results: ProbeResult[]): Overall {
  const byId = new Map(results.map((r) => [r.id, r]));
  const siteDown = byId.get('site') ? !byId.get('site')!.ok : false;
  const remoteDown = byId.get('remote') ? !byId.get('remote')!.ok : false;
  if (siteDown && remoteDown) return 'outage';
  if (results.some((r) => !r.ok)) return 'degraded';
  return 'operational';
}

/** Append one run, truncating the tail so the window stays at 288 entries. */
export function pushHistory(prev: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const next = [...prev, entry];
  return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
}

export function uptimePct(history: HistoryEntry[]): number {
  let ok = 0;
  let total = 0;
  for (const entry of history) {
    for (const svc of entry.services) {
      total += 1;
      if (svc.ok) ok += 1;
    }
  }
  if (total === 0) return 100;
  return Math.round((ok / total) * 1000) / 10;
}

export async function runProbes(
  env: ProbeEnv,
  fetchImpl: typeof fetch = fetch,
  now: string = new Date().toISOString()
): Promise<{ results: ProbeResult[]; overall: Overall }> {
  const results = await Promise.all(TARGETS.map((t) => probeOne(t, env, fetchImpl, now)));
  return { results, overall: computeOverall(results) };
}

export function toSnapshot(
  overall: Overall,
  updatedAt: string,
  services: ProbeResult[],
  history: HistoryEntry[]
): StatusSnapshot {
  return {
    overall,
    updated_at: updatedAt,
    services,
    history_24h: { uptime_pct: uptimePct(history), samples: history.length },
  };
}
