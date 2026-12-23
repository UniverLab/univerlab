/**
 * univerlab-status — UniverLab retro status page.
 *
 * Server-rendered: no external bundles, no blocking JS. The parchment
 * (day) and slate (night) grounds, the day/night choice and the status
 * plate all follow univerlab.org's own /status page; the plate and the
 * ground textures load from univerlab.org, and the page stays readable
 * with JavaScript off — and with univerlab.org down. Fonts come from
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
    plateAlt: string;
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
    plateAlt:
      'Un escritorio grabado con un teletipo bajo una campana de cristal, un libro abierto y una lámpara de latón',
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
    plateAlt:
      'An engraved desk with a ticker under a glass dome, an open ledger and a brass lamp',
    strip: (id, ok, taken, empty) =>
      `${id}: ${ok}/${taken} samples ok in the last 24h${empty > 0 ? `, ${empty} with no data` : ''}`,
    stripEmpty: (id) => `${id}: no data yet in the last 24h`,
  },
};

/**
 * Circadian theme switch, mirroring BaseLayout: a stored
 * localStorage['univerlab-theme'] choice holds until its
 * 'univerlab-theme-until' turn (then it drops and the clock rules again);
 * otherwise the page is day between solar sunrise and sunset. Sets
 * data-bench-theme before body paints. The hash of this exact string is
 * THEME_SCRIPT_CSP_HASH, allow-listed in index.ts.
 */
export const THEME_SCRIPT =
  "(function(){try{var m=null,u=0;try{m=localStorage.getItem('univerlab-theme')}catch(e){}try{u=Number(localStorage.getItem('univerlab-theme-until'))||0}catch(e){}if(m&&u<=Date.now()){try{localStorage.removeItem('univerlab-theme');localStorage.removeItem('univerlab-theme-until')}catch(e){}m=null}var day=null;if(m==='day'||m==='papyrus')day=true;else if(m==='night'||m==='slate')day=false;if(day===null){var d=new Date(),h=d.getHours()+d.getMinutes()/60,y=d.getFullYear(),kj=new Date(y,0,1).getTimezoneOffset(),kjl=new Date(y,6,1).getTimezoneOffset(),half=6;if(kj!==kjl){var s=Math.cos(2*Math.PI*(Math.floor((d-new Date(y,0,0))/864e5)-172)/365.25);if(kj<kjl)s=-s;half=6+2.5*s}day=h>=12-half&&h<12+half}document.documentElement.dataset.benchTheme=day?'day':'night'}catch(e){}})();";

/** Base64 sha256 of THEME_SCRIPT (verified by status.test.ts via node:crypto). */
export const THEME_SCRIPT_CSP_HASH = '5HWcddH7P9j5TjqnI2JWY9y3kQ71pjWPoEOHpgwne1Q=';

/**
 * Plate priority swap, mirroring Postcard.astro: runs immediately after the
 * <picture> pair is parsed so only the active phase's plate stays eager.
 * The hash of this exact string is PLATE_SWAP_SCRIPT_CSP_HASH.
 */
export const PLATE_SWAP_SCRIPT =
  "(function(){try{var n=document.documentElement.dataset.benchTheme==='night',a=document.querySelector('picture.pc-day > img'),b=document.querySelector('picture.pc-night > img');if(a&&b){var e=n?b:a,l=n?a:b;l.setAttribute('loading','lazy');l.removeAttribute('fetchpriority');e.setAttribute('fetchpriority','high');e.removeAttribute('loading')}}catch(e){}})();";

/** Base64 sha256 of PLATE_SWAP_SCRIPT (verified by status.test.ts via node:crypto). */
export const PLATE_SWAP_SCRIPT_CSP_HASH = 'TbOoE/YIFUA9dIul7utQvMoF8lhbyDZCqnH/7+e6yEQ=';

const MARK_PATHS = [
  'M 251.99455,1.0024578 C 233.6105,1.0205149 215.23298,4.77841 201.15461,12.27261 L 62.446773,86.109209 C 34.29001,101.0976 34.314707,125.18721 62.505125,140.12071 l 138.631495,73.43557 c 9.29363,4.92317 20.4529,8.21882 32.24743,9.88749 -0.0475,-0.50849 -0.0716,-1.02097 -0.072,-1.5414 l 4e-5,-100.44132 c 0,-9.63459 8.33359,-17.38979 18.68679,-17.38978 10.35319,0 18.6868,7.75518 18.6868,17.38978 v 100.44133 c 1e-5,0.50806 -0.0232,1.00708 -0.0675,1.50379 11.79086,-1.69165 22.94235,-5.00882 32.22497,-9.95013 l 138.71228,-73.83661 c 28.1568,-14.9884 28.12759,-39.078 -0.0627,-54.011492 L 302.86591,12.172357 C 288.77066,4.7056021 270.37854,0.98455048 251.99455,1.0024578 Z',
  'm 486.78573,382.52546 c 9.07431,-14.87871 14.65054,-31.60228 14.61208,-46.69548 L 501.0191,187.12405 c -0.0769,-30.18638 -22.58948,-42.07793 -50.47699,-26.65974 l -137.13946,75.82292 c -9.19371,5.08296 -17.78983,12.47976 -25.18046,21.19488 0.4985,0.21302 0.98911,0.44681 1.47531,0.70396 l 93.81469,49.66496 c 8.999,4.76402 12.12181,15.33945 7.00249,23.71378 -5.11933,8.37436 -16.48356,11.28048 -25.48246,6.51648 l -93.81476,-49.66496 c -0.47454,-0.25121 -0.92927,-0.51657 -1.37129,-0.79807 -4.25016,10.37372 -6.66586,21.03404 -6.64053,30.98573 l 0.37656,148.70958 c 0.077,30.18636 22.59161,42.07428 50.47907,26.65617 l 137.13722,-75.81929 c 13.94376,-7.7091 26.51366,-20.74594 35.58724,-35.62499 z',
  'M 15.46545,382.52546 C 6.3911449,367.64675 0.81490318,350.92318 0.85336934,335.82998 L 1.2320814,187.12405 C 1.309014,156.93767 23.82154,145.04612 51.70906,160.46431 l 137.13943,75.82292 c 9.19373,5.08296 17.78984,12.47976 25.18046,21.19488 -0.49849,0.21302 -0.98908,0.44681 -1.47528,0.70396 l -93.81469,49.66496 c -8.99901,4.76402 -12.12182,15.33945 -7.0025,23.71378 5.11933,8.37436 16.48354,11.28048 25.48248,6.51648 l 93.81471,-49.66496 c 0.47454,-0.25121 0.9293,-0.51657 1.37133,-0.79807 4.25014,10.37372 6.66582,21.03404 6.64051,30.98573 l -0.37656,148.70958 c -0.077,30.18636 -22.59161,42.07428 -50.47907,26.65617 L 51.05267,418.15045 C 37.10892,410.44135 24.539015,397.40451 15.46545,382.52546 Z',
];

/** UniverLab's mark, inlined (the worker ships zero dependencies). */
function markSvg(): string {
  return (
    '<svg width="18" height="18" viewBox="0 0 500 500" fill="currentColor" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    MARK_PATHS.map((d) => `<path d="${d}"/>`).join('') +
    '</svg>'
  );
}

const PLATE_ORIGIN = 'https://univerlab.org';

function plateHtml(alt: string): string {
  const day = (ext: 'avif' | 'webp', w: string) => `${PLATE_ORIGIN}/bench/postcards/status-day-${w}.${ext}`;
  const night = (ext: 'avif' | 'webp', w: string) => `${PLATE_ORIGIN}/bench/postcards/status-night-${w}.${ext}`;
  const sizes = '(min-width: 64rem) 42vw, min(22rem, 100vw)';
  const escaped = escapeHtml(alt);
  return (
    '<figure class="plate">' +
    '<picture class="pc pc-day" data-pc="day">' +
    `<source media="(max-width: 40rem)" srcset="${day('avif', 'mobile')}" type="image/avif">` +
    `<source media="(max-width: 40rem)" srcset="${day('webp', 'mobile')}" type="image/webp">` +
    `<source srcset="${day('avif', '1600')} 1600w, ${day('avif', '800')} 800w" sizes="${sizes}" type="image/avif">` +
    `<source srcset="${day('webp', '1600')} 1600w, ${day('webp', '800')} 800w" sizes="${sizes}" type="image/webp">` +
    `<img src="${day('webp', '800')}" alt="${escaped}" width="1600" height="900" decoding="async" fetchpriority="high">` +
    '</picture>' +
    '<picture class="pc pc-night" data-pc="night">' +
    `<source media="(max-width: 40rem)" srcset="${night('avif', 'mobile')}" type="image/avif">` +
    `<source media="(max-width: 40rem)" srcset="${night('webp', 'mobile')}" type="image/webp">` +
    `<source srcset="${night('avif', '1600')} 1600w, ${night('avif', '800')} 800w" sizes="${sizes}" type="image/avif">` +
    `<source srcset="${night('webp', '1600')} 1600w, ${night('webp', '800')} 800w" sizes="${sizes}" type="image/webp">` +
    `<img src="${night('webp', '800')}" alt="${escaped}" width="1600" height="900" decoding="async" loading="lazy">` +
    '</picture>' +
    '</figure>' +
    `<script>${PLATE_SWAP_SCRIPT}</script>`
  );
}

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

/** Five-minute checks behind one drawn bar: half an hour, 48 bars in 24h. */
const CHECKS_PER_BAR = 6;

/**
 * The strip is about 300px wide, so one bar per check is thinner than a pixel
 * and most of them vanish at 100% zoom. One failed check marks its whole bar.
 */
export function toBars(cells: Array<'up' | 'down' | 'empty'>): Array<'up' | 'down' | 'empty'> {
  const bars: Array<'up' | 'down' | 'empty'> = [];
  for (let end = cells.length; end > 0; end -= CHECKS_PER_BAR) {
    const group = cells.slice(Math.max(0, end - CHECKS_PER_BAR), end);
    bars.unshift(group.includes('down') ? 'down' : group.includes('up') ? 'up' : 'empty');
  }
  return bars;
}

function ticksHtml(cells: Array<'up' | 'down' | 'empty'>): string {
  const bars = toBars(cells);
  return bars
    .map((b, i) => `<i class="${TICK_CLASS[b]}" title="bar ${i + 1}/${bars.length}: ${b}"></i>`)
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
    `<time class="checked" datetime="${escapeHtml(result.checked_at)}">${escapeHtml(checkedLabel(result.checked_at))}</time>` +
    `</div>` +
    `</div>` +
    `<div class="strip" role="img" aria-label="${escapeHtml(stripLabel)}">${ticksHtml(cells)}</div>` +
    `</div>`
  );
}

/** The time of a check as `16:20 UTC`; a value that is not a date stays as it is. */
export function checkedLabel(iso: string): string {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : `${at.toISOString().slice(11, 16)} UTC`;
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
<script>${THEME_SCRIPT}</script>
<style>
:root{
--bg:#f4f0ea;--bg-raise:#eee7dc;--ink:#1d1510;--ink-dim:#6b5a43;--ink-faint:#5d5852;
--line:#d9cfbf;--accent:#87222c;--accent-secondary:#9a5530;
--ok:#2c5e3b;--warn:#8a5a10;--down:#87222c;
--display:'Old Standard TT',Georgia,serif;
--text:'EB Garamond',Georgia,serif;
--mono:'Sometype Mono',ui-monospace,Menlo,monospace;
color-scheme:light;
}
html[data-bench-theme='night']{
--bg:#222928;--bg-raise:#1a201f;--ink:#ecebe4;--ink-dim:#b9bdb5;--ink-faint:#9aa198;
--line:#3a4240;--accent:#c9a227;--accent-secondary:#d9b878;
--ok:#78b88a;--warn:#d9b04e;--down:#e0a2a6;
color-scheme:dark;
}
@media (prefers-color-scheme:dark){
:root:not([data-bench-theme='day']){
--bg:#222928;--bg-raise:#1a201f;--ink:#ecebe4;--ink-dim:#b9bdb5;--ink-faint:#9aa198;
--line:#3a4240;--accent:#c9a227;--accent-secondary:#d9b878;
--ok:#78b88a;--warn:#d9b04e;--down:#e0a2a6;
color-scheme:dark;
}
}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;min-width:0;overflow-x:clip;background-color:var(--bg);
background-image:url('${PLATE_ORIGIN}/bench/textures/pergamino.webp');background-size:1024px;
color:var(--ink);font-family:var(--text);font-size:1.05rem;line-height:1.55}
html[data-bench-theme='night'] body{
background-image:url('${PLATE_ORIGIN}/bench/textures/pizarra.webp');background-size:341px}
@media (prefers-color-scheme:dark){
html:not([data-bench-theme='day']) body{
background-image:url('${PLATE_ORIGIN}/bench/textures/pizarra.webp');background-size:341px}
}
::selection{background:var(--accent);color:var(--bg)}
.page{max-width:62rem;margin:0 auto;padding:2rem 1.5rem 4rem;min-width:0}
.topbar{display:flex;justify-content:space-between;align-items:center;gap:.75rem;flex-wrap:wrap;
border-bottom:1px solid var(--line);padding-bottom:1rem;margin-bottom:2rem}
.brand{display:inline-flex;align-items:center;gap:.5rem;min-width:0;
font-family:var(--display);font-size:1.15rem;letter-spacing:.02em;color:var(--ink)}
.brand svg{color:var(--ink);flex:none}
.top-right{font-family:var(--mono);font-size:.75rem}
.top-right a{color:var(--ink-dim);text-decoration:none}
.page-open{display:grid;gap:1.5rem;align-items:start;margin-bottom:1rem;min-width:0}
.page-open-text{min-width:0}
.plate{margin:0;min-width:0;justify-self:center;width:min(22rem,100%);border:1px solid var(--line);
border-radius:2px;padding:4px;background:var(--bg-raise);transform:rotate(-1.2deg)}
.plate .pc{display:block;margin:0}
.plate img{width:100%;height:auto;aspect-ratio:16/9;display:block;border-radius:2px;
color:var(--ink-dim);font-style:italic;font-size:.9rem;line-height:1.4}
html[data-bench-theme='night'] .plate .pc-day{display:none}
html:not([data-bench-theme='night']) .plate .pc-night{display:none}
@media (prefers-color-scheme:dark){
html:not([data-bench-theme='day']) .plate .pc-day{display:none}
html:not([data-bench-theme='day']) .plate .pc-night{display:block}
}
@media (max-width:40rem){
.plate img{aspect-ratio:720/900}
}
.hero{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0 .9rem;align-items:start;margin-bottom:.75rem;min-width:0}
.dot{width:.9rem;height:.9rem;border-radius:50%;flex:none;border:1px solid var(--line)}
.d-up{background:var(--ok)}
.d-warn{background:var(--warn)}
.d-down{background:var(--down)}
.hero .dot{margin-top:.85rem}
.hero h1{text-wrap:balance;line-height:1.3;font-family:var(--display);font-size:2rem;font-weight:400;margin:0;color:var(--ink)}
.hero p{font-family:var(--mono);font-size:.8rem;color:var(--ink-dim);grid-column:1/-1;margin:.7rem 0 0}
.group{border-top:1px solid var(--line);padding:1.5rem 0 2rem;min-width:0}
.group-head{display:flex;justify-content:space-between;align-items:baseline;gap:.75rem;flex-wrap:wrap;margin-bottom:1rem}
.group-head h2{font-family:var(--mono);font-size:.875rem;letter-spacing:.18em;
text-transform:uppercase;color:var(--ink-faint);margin:0;font-weight:400}
.group-sum{font-family:var(--mono);font-size:.875rem;color:var(--ink-dim);
font-variant-numeric:tabular-nums}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(17rem,1fr));gap:1rem;min-width:0}
.service{min-width:0}
.card{background:var(--bg-raise);border:1px solid var(--line);
border-radius:2px;padding:1rem 1.1rem;min-width:0}
.card-top{display:flex;justify-content:space-between;align-items:center;gap:.75rem;margin-bottom:.5rem;flex-wrap:wrap}
.name{font-family:var(--mono);font-size:.85rem;color:var(--ink);
overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.pill{display:inline-flex;align-items:center;gap:.45rem;border:1px solid currentColor;
border-radius:2px;padding:.2rem .65rem;font-family:var(--mono);
font-size:.7rem;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap}
.p-operational{color:var(--ok)}
.p-degraded{color:var(--warn)}
.p-outage{color:var(--down)}
.sdot{width:.55rem;height:.55rem;border-radius:50%;flex:none}
.s-up{background:var(--ok)}
.s-warn{background:var(--warn)}
.s-down{background:var(--down)}
.meta{display:flex;justify-content:space-between;gap:.75rem;flex-wrap:wrap;
font-family:var(--mono);font-size:.78rem;color:var(--ink-dim);margin-bottom:0;
font-variant-numeric:tabular-nums}
.lat{flex:none}
.checked{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.strip{display:flex;gap:1px;overflow:hidden;margin-top:.55rem}
.strip i{flex:1 1 0;min-width:0;height:6px;background:var(--line);border-radius:1px}
.strip .t-up{background:var(--ok)}
.strip .t-down{background:var(--down)}
.footer{border-top:1px solid var(--line);margin-top:2rem;padding-top:1rem;
display:flex;justify-content:space-between;gap:1rem;flex-wrap:wrap;
font-family:var(--mono);font-size:.75rem;min-width:0}
.footer a{color:var(--ink-dim)}
a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@media (max-width:63.99rem){
.page-open .plate{order:-1}
}
@media (min-width:64rem){
.page-open{grid-template-columns:1fr 42%;gap:3rem}
.page-open .plate{width:100%;justify-self:stretch}
}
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
<span class="brand">${markSvg()} UniverLab · Status</span>
<span class="top-right">
<a href="https://${c.site}/">univerlab.org ↗</a>
</span>
</header>
<main>
<div class="page-open">
<div class="page-open-text">
<div class="hero">
<span class="dot ${dot}" aria-hidden="true"></span>
<h1>${escapeHtml(c.hero[input.overall])}</h1>
<p>${escapeHtml(summary)}</p>
</div>
</div>
${plateHtml(c.plateAlt)}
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
