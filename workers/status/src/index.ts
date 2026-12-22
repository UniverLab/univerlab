/**
 * univerlab-status — live health worker for status.univerlab.org.
 *
 *   GET /health      → `ok` (Cron liveness, no auth, no state)
 *   GET /api/status  → JSON snapshot (`Cache-Control: public, max-age=60`)
 *   GET / and /en    → UniverLab retro HTML (`Cache-Control: public, max-age=30`)
 *
 * The Cron handler (`scheduled`) runs the probes and persists exactly 2 KV
 * keys per run (`latest` + `history`), safely inside Workers Free limits.
 */

import { HISTORY_LIMIT, pushHistory, runProbes, toSnapshot, uptimePct } from './probes';
import type { HistoryEntry, ProbeEnv, StatusSnapshot } from './probes';
import { PLATE_SWAP_SCRIPT_CSP_HASH, THEME_SCRIPT_CSP_HASH, renderStatusPage } from './render';

export interface Env extends ProbeEnv {
  STATUS_KV: KVNamespace;
}

const LATEST_KEY = 'latest';
const HISTORY_KEY = 'history';

async function readHistory(env: Env): Promise<HistoryEntry[]> {
  try {
    const raw = await env.STATUS_KV.get(HISTORY_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

async function readLatest(env: Env): Promise<StatusSnapshot | null> {
  try {
    const raw = await env.STATUS_KV.get(LATEST_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as StatusSnapshot;
  } catch {
    return null;
  }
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
      const latest = await readLatest(env);
      const history = await readHistory(env);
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
      const latest = await readLatest(env);
      const history = await readHistory(env);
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
      const prev = await readHistory(env);
      const entry: HistoryEntry = { checked_at: now, overall, services: results };
      const history = pushHistory(prev, entry);
      const snapshot = toSnapshot(overall, now, results, history);
      await env.STATUS_KV.put(LATEST_KEY, JSON.stringify(snapshot));
      await env.STATUS_KV.put(HISTORY_KEY, JSON.stringify(history.slice(-HISTORY_LIMIT)));
    } catch {
      // The Cron run must never throw: one bad write degrades this tick,
      // it never fails the schedule.
    }
  },
};
