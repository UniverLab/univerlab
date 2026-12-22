/**
 * univerlab-status — Canopy-style HTML page.
 *
 * Server-rendered: no external bundles, no blocking JS. Fonts come from
 * Google Fonts; every string is escaped before interpolation.
 */

import type { HistoryEntry, Overall, ProbeResult } from './probes';

export type StatusLang = 'es' | 'en';

const COPY: Record<
  StatusLang,
  {
    site: string;
    hero: Record<Overall, string>;
    summary: (ok: number, total: number, uptime: number, minutes: number) => string;
    groups: { public: string; workers: string };
    pill: Record<Overall, string>;
    live: string;
    history: string;
    updated: string;
    never: string;
    strip: (id: string, ok: number, taken: number, empty: number) => string;
    stripEmpty: (id: string) => string;
  }
> = {
  es: {
    site: 'univerlab.org',
    hero: {
      operational: 'Todos los sistemas operativos',
      degraded: 'Degradación parcial',
      outage: 'Interrupción activa',
    },
    summary: (ok, total, uptime, minutes) =>
      `${ok}/${total} servicios · ${uptime}% en 24h · hace ${minutes} min`,
    groups: { public: 'Superficies públicas', workers: 'Workers y agentes' },
    pill: { operational: 'Operativo', degraded: 'Degradado', outage: 'Caído' },
    live: 'GET /api/status (JSON)',
    history: 'Historial de versiones en univerlab.org/status',
    updated: 'actualizado',
    never: 'sin datos aún',
    strip: (id, ok, taken, empty) =>
      `${id}: ${ok}/${taken} muestras correctas en las últimas 24h${empty > 0 ? `, ${empty} sin datos` : ''}`,
    stripEmpty: (id) => `${id}: sin datos aún en las últimas 24h`,
  },
  en: {
    site: 'univerlab.org',
    hero: {
      operational: 'All systems operational',
      degraded: 'Partial degradation',
      outage: 'Active outage',
    },
    summary: (ok, total, uptime, minutes) =>
      `${ok}/${total} services · ${uptime}% over 24h · ${minutes} min ago`,
    groups: { public: 'Public surfaces', workers: 'Workers & agents' },
    pill: { operational: 'Operational', degraded: 'Degraded', outage: 'Down' },
    live: 'GET /api/status (JSON)',
    history: 'Release history at univerlab.org/status',
    updated: 'updated',
    never: 'no data yet',
    strip: (id, ok, taken, empty) =>
      `${id}: ${ok}/${taken} samples ok in the last 24h${empty > 0 ? `, ${empty} with no data` : ''}`,
    stripEmpty: (id) => `${id}: no data yet in the last 24h`,
  },
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Last 288 five-minute samples per service: one cell per check. */
export function bucketize(history: HistoryEntry[], serviceId: string): Array<'up' | 'down' | 'empty'> {
  return history.slice(-288).map((entry) => {
    const sample = entry.services.find((s) => s.id === serviceId);
    if (sample === undefined) return 'empty';
    return sample.ok ? 'up' : 'down';
  });
}

const TICK_CLASS: Record<'up' | 'down' | 'empty', string> = {
  up: 't-up',
  down: 't-down',
  empty: 't-empty',
};

function ticksHtml(cells: Array<'up' | 'down' | 'empty'>): string {
  return cells
    .map((b, i) => `<i class="${TICK_CLASS[b]}" title="sample ${i + 1}/288: ${b}"></i>`)
    .join('');
}

function pillFor(result: ProbeResult, lang: StatusLang): { cls: Overall; label: string } {
  if (!result.ok) return { cls: 'outage', label: COPY[lang].pill.outage };
  if (result.latency_ms > 2000) return { cls: 'degraded', label: COPY[lang].pill.degraded };
  return { cls: 'operational', label: COPY[lang].pill.operational };
}

const PILL_DOT: Record<Overall, string> = {
  operational: 's-up',
  degraded: 's-warn',
  outage: 's-down',
};

function cardHtml(result: ProbeResult, history: HistoryEntry[], lang: StatusLang): string {
  const pill = pillFor(result, lang);
  const latency = result.ok ? `${result.latency_ms} ms` : '—';
  const cells = bucketize(history, result.id);
  const up = cells.filter((b) => b === 'up').length;
  const down = cells.filter((b) => b === 'down').length;
  const empty = cells.filter((b) => b === 'empty').length;
  const taken = up + down;
  const stripLabel =
    taken > 0 ? COPY[lang].strip(result.id, up, taken, empty) : COPY[lang].stripEmpty(result.id);
  return (
    `<div class="service">` +
    `<div class="card">` +
    `<div class="card-top">` +
    `<span class="name">${escapeHtml(result.id)}</span>` +
    `<span class="pill p-${pill.cls}"><i class="sdot ${PILL_DOT[pill.cls]}" aria-hidden="true"></i>${escapeHtml(pill.label)}</span>` +
    `</div>` +
    `<div class="meta">` +
    `<span class="lat">${escapeHtml(latency)}</span>` +
    `<span class="checked">${escapeHtml(result.checked_at)}</span>` +
    `</div>` +
    `</div>` +
    `<div class="strip" role="img" aria-label="${escapeHtml(stripLabel)}">${ticksHtml(cells)}</div>` +
    `</div>`
  );
}

export interface RenderInput {
  overall: Overall;
  updatedAt: string | null;
  services: ProbeResult[];
  history: HistoryEntry[];
  uptimePct: number;
}

export function renderStatusPage(input: RenderInput, lang: StatusLang): string {
  const c = COPY[lang];
  const ok = input.services.filter((s) => s.ok).length;
  const total = input.services.length;
  const minutes =
    input.updatedAt === null ? null : Math.max(0, Math.round((Date.now() - Date.parse(input.updatedAt)) / 60000));
  const summary =
    minutes === null ? c.never : c.summary(ok, total, input.uptimePct, minutes);
  const dot = input.overall === 'operational' ? 'd-up' : input.overall === 'degraded' ? 'd-warn' : 'd-down';
  const pub = input.services.filter((s) => s.group === 'public');
  const wrk = input.services.filter((s) => s.group === 'workers');
  const groupBlock = (title: string, rows: ProbeResult[]): string =>
    `<section class="group"><div class="group-head"><h2>${escapeHtml(title)}</h2>` +
    `<span class="group-sum">${rows.filter((r) => r.ok).length}/${rows.length}</span></div>` +
    `<div class="cards">` +
    rows.map((r) => cardHtml(r, input.history, lang)).join('') +
    `</div></section>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UniverLab · Status</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:ital,wght@0,400;0,500;1,400&family=Old+Standard+TT:ital,wght@0,400;0,700;1,400&family=Sometype+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
:root{
--page:#011d1c;--surface:#012624;--raised:#003734;
--ink:#edfffe;--ink-dim:#bbc7c6;--ink-faint:#9aa8a7;
--hair:rgba(255,255,255,.10);--teal:#3fb8b0;--on-teal:#011d1c;
--ok:#3fd07a;--warn:#e09a2b;--down:#e08086;
--card-r:16px;--ctl-r:6px;
--display:'Old Standard TT',Georgia,serif;
--text:'EB Garamond',Georgia,serif;
--mono:'Sometype Mono',ui-monospace,Menlo,monospace;
color-scheme:dark;
}
*{box-sizing:border-box}
::selection{background:var(--teal);color:var(--on-teal)}
body{margin:0;background:var(--page);color:var(--ink);font-family:var(--text);
font-size:1.05rem;line-height:1.55}
.page{max-width:62rem;margin:0 auto;padding:2rem 1.5rem 4rem;min-width:0}
.topbar{display:flex;justify-content:space-between;align-items:center;
border-bottom:1px solid var(--hair);padding-bottom:1rem;margin-bottom:2rem}
.brand{font-family:var(--display);font-size:1.15rem;letter-spacing:.02em}
.brand .mark{color:var(--teal)}
.top-right{font-family:var(--mono);font-size:.75rem}
.top-right a{color:var(--ink-dim);text-decoration:none}
.hero{display:flex;gap:.9rem;align-items:center;margin-bottom:.75rem;flex-wrap:wrap}
.dot{width:.9rem;height:.9rem;border-radius:50%;flex:none}
.d-up{background:var(--ok);box-shadow:0 0 12px var(--ok)}
.d-warn{background:var(--warn);box-shadow:0 0 12px var(--warn)}
.d-down{background:var(--down);box-shadow:0 0 12px var(--down)}
.hero h1{font-family:var(--display);font-size:2rem;font-weight:400;margin:0;color:var(--ink)}
.hero p{font-family:var(--mono);font-size:.8rem;color:var(--ink-dim);width:100%;margin:.5rem 0 0}
.group{border-top:1px solid var(--hair);padding:1.5rem 0 2rem}
.group-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:1rem}
.group-head h2{font-family:var(--mono);font-size:.875rem;letter-spacing:.18em;
text-transform:uppercase;color:var(--ink-faint);margin:0;font-weight:400}
.group-sum{font-family:var(--mono);font-size:.875rem;color:var(--ink-dim)}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(17rem,1fr));gap:1rem}
.service{min-width:0}
.card{background:var(--surface);border:1px solid var(--hair);
border-radius:var(--card-r);padding:1rem 1.1rem}
.card-top{display:flex;justify-content:space-between;align-items:center;gap:.75rem;margin-bottom:.5rem}
.name{font-family:var(--mono);font-size:.85rem;color:var(--ink);
overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.pill{display:inline-flex;align-items:center;gap:.45rem;border:1px solid var(--hair);
border-radius:var(--ctl-r);padding:.2rem .65rem;font-family:var(--mono);
font-size:.7rem;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;color:var(--ink)}
.sdot{width:.55rem;height:.55rem;border-radius:50%;flex:none}
.s-up{background:var(--ok)}
.s-warn{background:var(--warn)}
.s-down{background:var(--down)}
.meta{display:flex;justify-content:space-between;gap:.75rem;
font-family:var(--mono);font-size:.78rem;color:var(--ink-dim);margin-bottom:0}
.lat{flex:none}
.checked{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.strip{display:flex;gap:1px;overflow:hidden;margin-top:.55rem}
.strip i{flex:1 1 0;min-width:0;height:6px;background:var(--raised);border-radius:1px}
.strip .t-up{background:var(--ok)}
.strip .t-down{background:var(--down)}
.footer{border-top:1px solid var(--hair);margin-top:2rem;padding-top:1rem;
display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;
font-family:var(--mono);font-size:.75rem}
.footer a{color:var(--ink-dim)}
a:focus-visible{outline:2px solid var(--teal);outline-offset:2px}
@media (max-width:600px){
.page{padding:1.5rem 1rem 3rem}
.cards{grid-template-columns:1fr}
.card{width:100%}
}
</style>
</head>
<body>
<div class="page">
<header class="topbar">
<span class="brand"><span class="mark">◆</span> UniverLab · Status</span>
<span class="top-right">
<a href="https://${c.site}/">univerlab.org ↗</a>
</span>
</header>
<main>
<div class="hero">
<span class="dot ${dot}" aria-hidden="true"></span>
<h1>${escapeHtml(c.hero[input.overall])}</h1>
<p>${escapeHtml(summary)}</p>
</div>
${groupBlock(c.groups.public, pub)}
${groupBlock(c.groups.workers, wrk)}
</main>
<footer class="footer">
<a href="/api/status">${escapeHtml(c.live)}</a>
<a href="https://univerlab.org/status">${escapeHtml(c.history)} ↗</a>
</footer>
</div>
</body>
</html>`;
}
