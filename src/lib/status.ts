/** Public lab status — one versioned file read at build time.
 *
 *  `src/data/status.json` is the single source: every row carries the
 *  experiment id, its site path, the published version and the deploy date.
 *  The /status pages render exactly these rows, so nothing version-like is
 *  ever typed into the markup by hand. An invalid row fails the build loudly
 *  instead of shipping a wrong table.
 */
import raw from '../data/status.json';

export interface StatusEntry {
  id: string;
  site: string;
  version: string;
  deployedAt: string;
}

/** Semver releases plus PEP 440 beta spellings like `0.1.0b3`. */
export const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+|[ab]\d+)?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isEntry(value: unknown): value is StatusEntry {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  if (typeof v.id !== 'string' || v.id.trim() === '') return false;
  if (typeof v.site !== 'string' || !v.site.startsWith('/') || !v.site.endsWith('/')) return false;
  if (typeof v.version !== 'string' || !VERSION_RE.test(v.version)) return false;
  if (typeof v.deployedAt !== 'string' || !DATE_RE.test(v.deployedAt)) return false;
  const d = new Date(`${v.deployedAt}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v.deployedAt) return false;
  return true;
}

/** Every status row, validated and sorted by id. Throws on a bad row. */
export function loadStatus(): StatusEntry[] {
  if (!Array.isArray(raw)) throw new Error('status.json: expected a top-level array');
  const entries = (raw as unknown[]).map((value, i) => {
    if (!isEntry(value)) throw new Error(`status.json[${i}]: expected { id, site, version, deployedAt YYYY-MM-DD }`);
    const { id, site, version, deployedAt } = value;
    return { id, site, version, deployedAt };
  });
  const seen = new Set<string>();
  for (const e of entries) {
    if (seen.has(e.id)) throw new Error(`status.json: duplicate id ${JSON.stringify(e.id)}`);
    seen.add(e.id);
  }
  return entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** The table body the /status pages inline: one row per entry, values only. */
export function statusRowsHtml(entries: StatusEntry[]): string {
  return entries
    .map(
      (e) =>
        `<tr><th scope="row"><a href="${esc(e.site)}">${esc(e.id)}</a></th>` +
        `<td class="mono">${esc(e.version)}</td>` +
        `<td><time datetime="${esc(e.deployedAt)}">${esc(e.deployedAt)}</time></td></tr>`,
    )
    .join('');
}
