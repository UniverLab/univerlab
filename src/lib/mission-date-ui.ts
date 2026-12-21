/**
 * Mission-date UI helpers: the hover/focus tooltip for every <time[data-mission]>
 * and the /date command-palette translator. Loaded once from BaseLayout.
 */
import { formatSolLabel, translateMissionDate } from './mission-time';
import { iconSvg } from './icon-svg';
import { copy } from './icons';

/** One shared tooltip element for every time[data-mission] on the page. */
export function initMissionDateTooltip(): void {
  var lang = document.documentElement.lang === 'es' ? 'es' : 'en';
  var tooltip: HTMLDivElement | null = null;
  var activeEl: HTMLElement | null = null;

  var tipId = 'mission-date-tip';
  function ensureTooltip(): HTMLDivElement {
    // Reconnect if something removed the shared node from the DOM, so the
    // cache never writes text into a detached element.
    if (tooltip && tooltip.isConnected) return tooltip;
    tooltip = document.createElement('div');
    tooltip.id = tipId;
    tooltip.className = 'mission-date-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.style.display = 'none';
    document.body.appendChild(tooltip);
    return tooltip;
  }

  function calendarDate(el: HTMLElement): string | null {
    var dt = el.getAttribute('datetime') || '';
    if (!dt) return null;
    var d = new Date(dt + (dt.length > 10 ? '' : 'T00:00:00'));
    if (isNaN(d.getTime())) return null;
    var withTime = dt.length > 10;
    var opts: Intl.DateTimeFormatOptions = { dateStyle: 'full' };
    if (withTime) opts.timeStyle = 'short';
    var fmt = new Intl.DateTimeFormat(lang === 'es' ? 'es' : 'en', opts);
    var cal = fmt.format(d);
    return withTime ? cal + (lang === 'es' ? ' (tu hora)' : ' (your time)') : cal;
  }

  function show(el: HTMLElement): void {
    var text = calendarDate(el);
    if (!text) return;
    var tip = ensureTooltip();
    tip.textContent = text;
    tip.style.display = 'block';
    var rect = el.getBoundingClientRect();
    var tipRect = tip.getBoundingClientRect();
    var left = rect.left + (rect.width - tipRect.width) / 2;
    tip.style.left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8)) + 'px';
    // Above the date by default; flip below only when it would leave the
    // viewport — either way the date itself is never covered.
    var top = rect.top - tipRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    tip.style.top = (top + window.scrollY) + 'px';
    el.setAttribute('aria-describedby', tipId);
    activeEl = el;
  }

  function hide(): void {
    if (activeEl) activeEl.removeAttribute('aria-describedby');
    if (tooltip) tooltip.style.display = 'none';
    activeEl = null;
  }

  function enhance(el: HTMLElement): void {
    if (el.getAttribute('tabindex') === null) el.setAttribute('tabindex', '0');
    el.addEventListener('mouseenter', function () { show(el); });
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', function () { show(el); });
    el.addEventListener('blur', hide);
  }

  function scan(): void {
    // The observer can fire after the document is gone (unload / test
    // teardown); touching `document` then would throw inside the callback.
    if (typeof document === 'undefined' || !document.body) return;
    document.querySelectorAll<HTMLElement>('time[data-mission]').forEach(function (el) {
      if (!el.dataset.mdtEnhanced) {
        el.dataset.mdtEnhanced = '1';
        enhance(el);
      }
    });
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && activeEl) hide();
  });

  scan();
  var observer = new MutationObserver(scan);
  observer.observe(document.body, { childList: true, subtree: true });
}

/** /date command: live mission-date ↔ calendar translator overlay. */
export function openDateTranslator(closePalette: () => void, lang: string): void {
  closePalette();
  var existing = document.querySelector('.date-translator');
  if (existing) { existing.remove(); return; }
  var es = lang === 'es';
  // The example mission date is computed from the origin (mission-time),
  // never a hardcoded `Sol NNN`: the placeholder always shows a valid
  // example for the current year.
  var now = new Date();
  var example = now.getFullYear() + ' · ' + formatSolLabel(now.toISOString());
  var overlay = document.createElement('div');
  overlay.className = 'date-translator';
  overlay.innerHTML =
    '<div class="date-translator-inner">' +
      '<div class="date-input-row">' +
        '<span class="cmd-prefix">/</span>' +
        '<input class="cmd-input date-t-input" type="text" spellcheck="false" autocomplete="off" placeholder="' +
          example + (es ? ' \u2026 o 2026-10-09' : ' \u2026 or 2026-10-09') + '" />' +
        '<button class="date-t-close" type="button" aria-label="Close">&times;</button>' +
      '</div>' +
      '<div class="date-t-results"></div>' +
    '</div>';
  document.body.appendChild(overlay);
  const inpFound = overlay.querySelector<HTMLInputElement>('.date-t-input');
  const resultsFound = overlay.querySelector<HTMLDivElement>('.date-t-results');
  if (!inpFound || !resultsFound) return;
  // Closures below capture these — TypeScript does not carry a null-narrowing
  // into a closure, so bind the narrowed types to fresh constants here.
  const inp: HTMLInputElement = inpFound;
  const results: HTMLDivElement = resultsFound;

  function copyBtn(text: string): HTMLButtonElement {
    var b = document.createElement('button');
    b.className = 'date-t-copy';
    b.type = 'button';
    b.setAttribute('aria-label', es ? 'Copiar' : 'Copy');
    // The static Lucide copy icon ships in a fixed slot (readable with
    // scripting off); on success it morphs into a check and back, like
    // every other copy button on the site.
    b.innerHTML =
      '<span class="copy-icon">' + iconSvg(copy, { size: 16 }) + '</span>' +
      '<span class="copy-text">' + (es ? 'Copiar' : 'Copy') + '</span>';
    b.addEventListener('click', function () {
      var label = b.querySelector('.copy-text');
      navigator.clipboard.writeText(text).then(function () {
        if (label) label.textContent = es ? 'Copiado' : 'Copied';
        b.setAttribute('aria-label', es ? 'Copiado' : 'Copied');
        // copy-morph touches morphicons (ESM the CJS jest runtime cannot
        // require), so it loads on the click path only, never at module boot.
        import('./copy-morph').then(function (m) {
          m.setCopyState(b, true);
          setTimeout(function () {
            if (label) label.textContent = es ? 'Copiar' : 'Copy';
            b.setAttribute('aria-label', es ? 'Copiar' : 'Copy');
            m.setCopyState(b, false);
          }, m.COPY_DONE_MS);
        });
      });
    });
    return b;
  }
  const render = (value: string): void => {
    results.innerHTML = '';
    if (!value.trim()) return;
    var t = translateMissionDate(value, es ? 'es' : 'en');
    if ('error' in t) {
      results.innerHTML = '<div class="date-t-error">' + t.error + '</div>';
      return;
    }
    results.innerHTML =
      '<div class="date-t-row"><span class="date-t-label">' + (es ? 'Misión' : 'Mission') + '</span><span class="date-t-val">' + t.mission + '</span></div>' +
      '<div class="date-t-row"><span class="date-t-label">ISO</span><span class="date-t-val">' + t.iso + '</span></div>' +
      '<div class="date-t-row"><span class="date-t-label">' + (es ? 'Calendario' : 'Calendar') + '</span><span class="date-t-val">' + t.calendar + '</span></div>';
    results.querySelectorAll('.date-t-val').forEach(function (el) { el.appendChild(copyBtn(el.textContent)); });
  };
  inp.addEventListener('input', function () { render(inp.value); });
  overlay.querySelector('.date-t-close')?.addEventListener('click', function () { overlay.remove(); });
  overlay.addEventListener('click', function (e) { if (e.target === overlay) overlay.remove(); });
  document.addEventListener('keydown', function onKey(e) {
    if (e.key === 'Escape') { overlay.remove(); document.removeEventListener('keydown', onKey); }
  });
  setTimeout(function () { inp.focus(); }, 50);
}

// Auto-boot the tooltip on every page.
if (typeof document !== 'undefined') initMissionDateTooltip();
