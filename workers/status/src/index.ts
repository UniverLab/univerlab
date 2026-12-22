/**
 * univerlab-status — live health worker for status.univerlab.org.
 *
 *   GET /health      → `ok` (Cron liveness, no auth, no state)
 *   GET /api/status  → JSON snapshot (`Cache-Control: public, max-age=60`)
 *   GET / and /en    → UniverLab retro HTML (`Cache-Control: public, max-age=30`)
 *
 * The Cron handler (`scheduled`) runs the probes and persists exactly 1 KV
 * key per run (`state` holding both the newest run and the 24h history),
 * safely inside Workers Free limits. The pre-update `latest` + `history`
 * keys stay readable for one migration run and are never written again.
 */

import { pushHistory, runProbes, toSnapshot, uptimePct } from './probes';
import type { HistoryEntry, ProbeEnv, StatusSnapshot, StatusState } from './probes';
import { PLATE_SWAP_SCRIPT_CSP_HASH, THEME_SCRIPT_CSP_HASH, renderStatusPage } from './render';

export interface Env extends ProbeEnv {
  STATUS_KV: KVNamespace;
}

const STATE_KEY = 'state';
const LATEST_KEY = 'latest';
const HISTORY_KEY = 'history';

function isSnapshotLike(value: unknown): value is StatusSnapshot {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseState(raw: string): StatusState | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return undefined;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined;
  const { latest, history } = parsed as { latest: unknown; history: unknown };
  if (!Array.isArray(history)) return undefined;
  if (latest !== null && !isSnapshotLike(latest)) return undefined;
  return { latest, history: history as HistoryEntry[] };
}

/** One-shot read of the pre-update `latest` + `history` keys. Read-only. */
async function readLegacyState(env: Env): Promise<StatusState | null> {
  let latestRaw: string | null;
  let historyRaw: string | null;
  try {
    [latestRaw, historyRaw] = await Promise.all([
      env.STATUS_KV.get(LATEST_KEY),
      env.STATUS_KV.get(HISTORY_KEY),
    ]);
  } catch {
    return null;
  }
  let latest: StatusSnapshot | null = null;
  try {
    if (latestRaw) {
      const parsed: unknown = JSON.parse(latestRaw);
      latest = isSnapshotLike(parsed) ? parsed : null;
    }
  } catch {
    latest = null;
  }
  let history: HistoryEntry[] = [];
  try {
    if (historyRaw) {
      const parsed: unknown = JSON.parse(historyRaw);
      history = Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
    }
  } catch {
    history = [];
  }
  return { latest, history };
}

/**
 * Steady state costs 1 KV read (`state`). The legacy keys are only read
 * when `state` is absent (the first run after the update); a present but
 * corrupt `state` self-heals to empty instead of resurrecting stale keys.
 * `null` means the read itself failed and the caller must not write.
 */
async function readState(env: Env): Promise<StatusState | null> {
  let raw: string | null;
  try {
    raw = await env.STATUS_KV.get(STATE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return readLegacyState(env);
  return parseState(raw) ?? { latest: null, history: [] };
}

const HTML_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'public, max-age=30',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    `default-src 'none'; img-src https://univerlab.org; style-src 'unsafe-inline' fonts.googleapis.com; font-src fonts.gstatic.com; script-src 'sha256-${THEME_SCRIPT_CSP_HASH}' 'sha256-${PLATE_SWAP_SCRIPT_CSP_HASH}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
};

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'public, max-age=60',
  'Access-Control-Allow-Origin': '*',
};

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === 'GET' && url.pathname === '/health') {
      return new Response('ok', { status: 200 });
    }

    if (req.method === 'GET' && url.pathname === '/api/status') {
      const state = await readState(env);
      const latest = state?.latest ?? null;
      const history = state?.history ?? [];
      if (!latest) {
        return Response.json(
          { overall: 'degraded', updated_at: null, services: [], history_24h: { uptime_pct: 100, samples: 0 } },
          { status: 200, headers: JSON_HEADERS }
        );
      }
      const snapshot = toSnapshot(latest.overall, latest.updated_at, latest.services, history);
      return Response.json(snapshot, { status: 200, headers: JSON_HEADERS });
    }

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/en')) {
      const lang = url.pathname === '/en' ? 'en' : 'es';
      const state = await readState(env);
      const latest = state?.latest ?? null;
      const history = state?.history ?? [];
      const html = renderStatusPage(
        {
          overall: latest?.overall ?? 'degraded',
          updatedAt: latest?.updated_at ?? null,
          services: latest?.services ?? [],
          history,
          uptimePct: uptimePct(history),
        },
        lang
      );
      return new Response(html, { status: 200, headers: HTML_HEADERS });
    }

    return new Response('not found', { status: 404 });
  },

  async scheduled(event: { scheduledTime: number }, env: Env): Promise<void> {
    try {
      const now = new Date(event.scheduledTime).toISOString();
      const { results, overall } = await runProbes(env, fetch, now);
      const state = await readState(env);
      // A failed read must not clobber the stored history with a fresh write.
      if (!state) return;
      let prev = state.history;
      if (
        prev.length === 0 &&
        state.latest &&
        typeof state.latest.updated_at === 'string' &&
        state.latest.updated_at.length > 0 &&
        Array.isArray(state.latest.services) &&
        state.latest.services.length > 0
      ) {
        prev = [
          {
            checked_at: state.latest.updated_at,
            overall: state.latest.overall,
            services: state.latest.services,
          },
        ];
      }
      const entry: HistoryEntry = { checked_at: now, overall, services: results };
      const history = pushHistory(prev, entry);
      const snapshot = toSnapshot(overall, now, results, history);
      await env.STATUS_KV.put(STATE_KEY, JSON.stringify({ latest: snapshot, history }));
    } catch {
      // The Cron run must never throw: one bad write degrades this tick,
      // it never fails the schedule.
    }
  },
};
