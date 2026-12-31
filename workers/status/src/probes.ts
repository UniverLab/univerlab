/**
 * univerlab-status — live health probes.
 *
 * Every 5 minutes the Cron handler probes 9 targets in 2 groups in parallel
 * (5s per-target timeout for HTTP/binding targets, 40s for the WebSocket
 * target, never throws) and persists exactly 1 KV key: `state` (the newest
 * run plus the last 288 runs = 24h).
 *
 * The probes run from Cloudflare's network, so the `remote-websocket` probe
 * detects a fault of the relay Worker or of Cloudflare's WebSocket path,
 * not of one client's route.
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

/**
 * WebSocket probe timeout: the relay emits 6 ticks over 30s, so this probe
 * holds the socket longer than PROBE_TIMEOUT_MS and has its own 40s limit.
 */
export const WS_PROBE_TIMEOUT_MS = 40000;

export interface ProbeTarget {
  id: string;
  group: GroupId;
  url: string;
  binding?: string;
}

export const TARGETS: ProbeTarget[] = [
  { id: 'site', group: 'public', url: 'https://univerlab.org/' },
  { id: 'remote', group: 'public', url: 'https://remote.univerlab.org/' },
  { id: 'remote-websocket', group: 'public', url: 'wss://remote.univerlab.org/ws/probe' },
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

/**
 * Hold the relay's `/ws/probe` socket through its six ticks and clean close.
 * `latency_ms` is the handshake time, not the thirty seconds the probe holds
 * the socket. Runs from Cloudflare's network, so a failure points at the
 * relay Worker or Cloudflare's WebSocket path, not at one client's route.
 */
export async function probeWebSocket(
  target: ProbeTarget,
  fetchImpl: typeof fetch,
  now: string
): Promise<ProbeResult> {
  const started = Date.now();
  let res: Response;
  try {
    res = await fetchImpl(target.url.replace(/^wss:\/\//, 'https://'), {
      headers: { Upgrade: 'websocket' },
    });
  } catch {
    return {
      id: target.id,
      group: target.group,
      ok: false,
      status_code: 0,
      latency_ms: Date.now() - started,
      checked_at: now,
      error: 'error',
    };
  }
  const handshakeAt = Date.now();
  const ms = handshakeAt - started;
  // Structural socket shape: only the members this probe uses, so the file
  // never depends on DOM event globals the worker types may not declare.
  interface WsSocket {
    accept(): void;
    close(code?: number, reason?: string): void;
    addEventListener(type: 'message' | 'close' | 'error', listener: (event: unknown) => void): void;
  }
  const ws = (res as unknown as { webSocket?: WsSocket }).webSocket;
  if (!ws) {
    return {
      id: target.id,
      group: target.group,
      ok: false,
      status_code: 0,
      latency_ms: ms,
      checked_at: now,
      error: 'no websocket',
    };
  }
  return new Promise<ProbeResult>((resolve) => {
    let settled = false;
    let next = 1;
    let bad = false;
    const fail = (error: string): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        id: target.id,
        group: target.group,
        ok: false,
        status_code: 101,
        latency_ms: ms,
        checked_at: now,
        error,
      });
    };
    const secsSinceHandshake = (): number =>
      Math.max(0, Math.floor((Date.now() - handshakeAt) / 1000));
    const timer = setTimeout(() => {
      // Silence for 40s: report the timeout, then close our side. The
      // settled guard drops the close event the close triggers.
      fail('timeout');
      try {
        ws.close();
      } catch {
        // Closing a dead socket must never fail the probe a second time.
      }
    }, WS_PROBE_TIMEOUT_MS);
    ws.addEventListener('message', (event) => {
      if (settled) return;
      const data = (event as { data?: unknown }).data;
      if (typeof data !== 'string') {
        bad = true;
        return;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        bad = true;
        return;
      }
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        (parsed as { t?: unknown }).t === 'tick' &&
        (parsed as { n?: unknown }).n === next
      ) {
        next += 1;
      } else {
        bad = true;
      }
    });
    ws.addEventListener('close', (event) => {
      if (settled) return;
      const { code, reason } = event as { code: number; reason: string };
      if (code === 1000 && reason === 'done') {
        if (!bad && next === 7) {
          settled = true;
          clearTimeout(timer);
          resolve({
            id: target.id,
            group: target.group,
            ok: true,
            status_code: 101,
            latency_ms: ms,
            checked_at: now,
          });
        } else if (bad) {
          fail('error');
        } else {
          fail(`cut after ${secsSinceHandshake()}s`);
        }
        return;
      }
      if (code === 1000 || code === 1006) {
        fail(`cut after ${secsSinceHandshake()}s`);
        return;
      }
      fail(`unexpected close ${code}`);
    });
    ws.addEventListener('error', () => {
      fail(`cut after ${secsSinceHandshake()}s`);
    });
    try {
      ws.accept();
    } catch {
      fail('error');
    }
  });
}

async function probeOne(
  target: ProbeTarget,
  env: ProbeEnv,
  fetchImpl: typeof fetch,
  now: string
): Promise<ProbeResult> {
  if (target.url.startsWith('wss://')) {
    return probeWebSocket(target, fetchImpl, now);
  }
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
