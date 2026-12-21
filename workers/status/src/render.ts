/**
 * univerlab-status — circadian editorial HTML page.
 *
 * Server-rendered: no external bundles, no blocking JS. The day/night switch
 * is a pure-CSS checkbox (`:has`), so the page works with JS disabled.
 * Every string is escaped before interpolation.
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

/** 288 five-minute samples collapse into 48 thirty-minute buckets per service. */
export function bucketize(history: HistoryEntry[], serviceId: string): Array<'up' | 'warn' | 'down' | 'empty'> {
  const samples = history.map((entry) => entry.services.find((s) => s.id === serviceId));
  const buckets: Array<'up' | 'warn' | 'down' | 'empty'> = [];
  for (let i = 0; i < 48; i += 1) {
    const slice = samples.slice(i * 6, i * 6 + 6).filter((s) => s !== undefined);
    if (slice.length === 0) {
      buckets.push('empty');
      continue;
    }
    const ok = slice.filter((s) => s!.ok).length;
    if (ok === slice.length) buckets.push('up');
    else if (ok === 0) buckets.push('down');
    else buckets.push('warn');
  }
  return buckets;
}

const TICK_CLASS: Record<'up' | 'warn' | 'down' | 'empty', string> = {
  up: 't-up',
  warn: 't-warn',
  down: 't-down',
  empty: 't-empty',
};

function ticksHtml(buckets: Array<'up' | 'warn' | 'down' | 'empty'>): string {
  return buckets
    .map((b, i) => `<i class="${TICK_CLASS[b]}" title="bucket ${i + 1}/48: ${b}"></i>`)
    .join('');
}

function pillFor(result: ProbeResult, lang: StatusLang): { cls: Overall; label: string } {
  if (!result.ok) return { cls: 'outage', label: COPY[lang].pill.outage };
  if (result.latency_ms > 2000) return { cls: 'degraded', label: COPY[lang].pill.degraded };
  return { cls: 'operational', label: COPY[lang].pill.operational };
}

function rowHtml(result: ProbeResult, history: HistoryEntry[], lang: StatusLang): string {
  const pill = pillFor(result, lang);
  const latency = result.ok ? `${result.latency_ms} ms` : '—';
  const buckets = bucketize(history, result.id);
  const up = buckets.filter((b) => b === 'up').length;
  const stripLabel = `${result.id}: ${up}/48 half-hour buckets ok in the last 24h`;
  return (
    `<div class="row">` +
    `<span class="name">${escapeHtml(result.id)}</span>` +
    `<span class="ticks" role="img" aria-label="${escapeHtml(stripLabel)}">${ticksHtml(buckets)}</span>` +
    `<span class="lat">${escapeHtml(latency)}</span>` +
    `<span class="pill p-${pill.cls}">• ${escapeHtml(pill.label)}</span>` +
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
    rows.map((r) => rowHtml(r, input.history, lang)).join('') +
    `</section>`;

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>UniverLab · Status</title>
<style>
:root{
--bg:#0a0b0e;--bg-raise:#101218;--ink:#e8e6e1;--ink-dim:#9a9890;--line:#23252c;
--accent:#c9a227;--ok:#22c55e;--warn:#f59e0b;--down:#ef4444;
--serif:Georgia,'Times New Roman',serif;--mono:ui-monospace,Menlo,Consolas,monospace;
color-scheme:dark;
}
@media (prefers-color-scheme:light){
:root{--bg:#f6f1e7;--bg-raise:#efe8d8;--ink:#1a1917;--ink-dim:#5c5850;--line:#d6cec0;
--accent:#87222c;color-scheme:light;}
}
body:has(#circadian:checked){
--bg:#f6f1e7;--bg-raise:#efe8d8;--ink:#1a1917;--ink-dim:#5c5850;--line:#d6cec0;
--accent:#87222c;color-scheme:light;
}
@media (prefers-color-scheme:light){
body:has(#circadian:checked){
--bg:#0a0b0e;--bg-raise:#101218;--ink:#e8e6e1;--ink-dim:#9a9890;--line:#23252c;
--accent:#c9a227;color-scheme:dark;}
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--serif)}
.page{max-width:62rem;margin:0 auto;padding:2rem 1.5rem 4rem}
.topbar{display:flex;justify-content:space-between;align-items:center;
border-bottom:1px solid var(--line);padding-bottom:1rem;margin-bottom:2.5rem}
.brand{font-family:var(--mono);font-size:.75rem;letter-spacing:.18em;text-transform:uppercase}
.top-right{display:flex;gap:1rem;align-items:center;font-family:var(--mono);font-size:.75rem}
.top-right a{color:var(--ink-dim);text-decoration:none}
.toggle{display:flex;gap:.4rem;align-items:center;color:var(--ink-dim);cursor:pointer}
#circadian{accent-color:var(--accent)}
.hero{display:flex;gap:1rem;align-items:baseline;margin-bottom:3rem;flex-wrap:wrap}
.dot{width:.9rem;height:.9rem;border-radius:50%;flex:none;align-self:center}
.d-up{background:var(--ok);box-shadow:0 0 12px var(--ok)}
.d-warn{background:var(--warn);box-shadow:0 0 12px var(--warn)}
.d-down{background:var(--down);box-shadow:0 0 12px var(--down)}
.hero h1{font-size:clamp(1.8rem,4vw,2.8rem);font-weight:400;margin:0}
.hero p{font-family:var(--mono);font-size:.8rem;color:var(--ink-dim);width:100%;margin:.5rem 0 0}
.group{border-top:1px solid var(--line);padding:1.5rem 0 2rem}
.group-head{display:flex;justify-content:space-between;align-items:baseline;margin-bottom:1rem}
.group-head h2{font-family:var(--mono);font-size:.72rem;letter-spacing:.18em;
text-transform:uppercase;color:var(--accent);margin:0;font-weight:400}
.group-sum{font-family:var(--mono);font-size:.72rem;color:var(--ink-dim)}
.row{display:grid;grid-template-columns:10rem 1fr 5rem auto;gap:1rem;align-items:center;
padding:.55rem 0;border-top:1px solid var(--line);font-family:var(--mono);font-size:.8rem}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ticks{display:flex;gap:2px}
.ticks i{width:3px;height:1.1rem;background:var(--line)}
.ticks .t-up{background:var(--ok)}
.ticks .t-warn{background:var(--warn)}
.ticks .t-down{background:var(--down)}
.lat{text-align:right;color:var(--ink-dim)}
.pill{border:1px solid var(--line);border-radius:999px;padding:.15rem .7rem;
font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap}
.p-operational{color:var(--ok);border-color:var(--ok)}
.p-degraded{color:var(--warn);border-color:var(--warn)}
.p-outage{color:var(--down);border-color:var(--down)}
.footer{border-top:1px solid var(--line);margin-top:2rem;padding-top:1rem;
display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;
font-family:var(--mono);font-size:.75rem}
.footer a{color:var(--ink-dim)}
@media (max-width:640px){
.row{grid-template-columns:1fr auto;grid-template-areas:"name pill" "ticks ticks" "lat lat"}
.name{grid-area:name}.pill{grid-area:pill}.ticks{grid-area:ticks}.lat{grid-area:lat;text-align:left}
}
</style>
</head>
<body>
<div class="page">
<header class="topbar">
<span class="brand">◆ UniverLab · Status</span>
<span class="top-right">
<label class="toggle" for="circadian"><input type="checkbox" id="circadian"> ☾/☀</label>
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
