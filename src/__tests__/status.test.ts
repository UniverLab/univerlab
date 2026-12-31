/**
 * Public lab status page (/status + /es/status).
 *
 * The page lists every experiment with its published version and deploy date
 * from the single versioned file `src/data/status.json`, rendered at build
 * time. These tests fail if the feature is removed: the data file must parse
 * with valid rows, `loadStatus()` must return one row per id, the row HTML
 * must carry every version and date, and neither page may carry a hardcoded
 * version or date in its markup.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { loadStatus, statusRowsHtml } from '../lib/status';
import { liveExperiments } from '../lib/experiments';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const ROOT = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const raw = JSON.parse(read('src/data/status.json')) as Array<Record<string, unknown>>;
const entries = loadStatus();

describe('status data file', () => {
  it('parses as a non-empty array', () => {
    expect(Array.isArray(raw)).toBe(true);
    expect(raw.length).toBeGreaterThan(0);
  });

  it('carries one row per id', () => {
    const ids = entries.map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(ids).size).toBe(raw.length);
  });

  it.each(raw.map((r) => [String(r.id), r]))('row %s has the required fields', (_id, row) => {
    expect(typeof row.id).toBe('string');
    expect(typeof row.site).toBe('string');
    expect(typeof row.version).toBe('string');
    expect(typeof row.deployedAt).toBe('string');
  });

  // Experiments with no published version yet have no row: a row would invent
  // a version on the public page. Basamento ships after its 0.1 release.
  const UNPUBLISHED = new Set(['basamento']);

  it('lists every live experiment, no more and no less', () => {
    const published = liveExperiments.filter((e) => !UNPUBLISHED.has(e.id));
    expect(entries.map((e) => e.id).sort()).toEqual(published.map((e) => e.id).sort());
  });

  it.each(raw.map((r) => [String(r.id), r]))('row %s has a semver-ish version', (_id, row) => {
    expect(row.version).toMatch(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+|[ab]\d+)?$/);
  });

  it.each(raw.map((r) => [String(r.id), r]))('row %s has a real YYYY-MM-DD deploy date', (_id, row) => {
    expect(row.deployedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const d = new Date(`${row.deployedAt}T00:00:00Z`);
    expect(Number.isNaN(d.getTime())).toBe(false);
    expect(d.toISOString().slice(0, 10)).toBe(row.deployedAt);
  });

  it('points every site at its experiment page path', () => {
    for (const e of entries) {
      expect(e.site).toBe(`/${e.id}/`);
    }
  });
});

describe('loadStatus', () => {
  it('returns the file rows sorted by id', () => {
    const ids = entries.map((e) => e.id);
    expect(ids).toEqual([...ids].sort());
    expect(entries).toHaveLength(raw.length);
  });

  it('round-trips every version and date', () => {
    for (const row of raw) {
      const found = entries.find((e) => e.id === row.id);
      expect(found?.version).toBe(row.version);
      expect(found?.deployedAt).toBe(row.deployedAt);
    }
  });
});

describe('status rows HTML', () => {
  const html = statusRowsHtml(entries);

  it('carries every published version and deploy date', () => {
    for (const e of entries) {
      expect(html).toContain(e.version);
      expect(html).toContain(`datetime="${e.deployedAt}"`);
    }
  });

  it('links each row to its site path', () => {
    for (const e of entries) {
      expect(html).toContain(`href="${e.site}"`);
    }
  });
});

describe('status pages', () => {
  const pages = ['src/pages/status.astro', 'src/pages/es/status.astro'];

  it.each(pages)('%s exists and renders from the data file, not by hand', (p) => {
    const src = read(p);
    expect(src).toContain('loadLiveStatus');
    expect(src).toContain('statusRowsHtml');
    // No version-like or date-like literal may sit in the markup: values flow
    // from the newest published release, or status.json, at build time.
    expect(src).not.toMatch(/\d+\.\d+\.\d+/);
    expect(src).not.toMatch(/20\d\d-\d\d-\d\d/);
  });

  it.each(pages)('%s reads its copy from the dictionary', (p) => {
    expect(read(p)).toContain('statusPage');
  });

  it('keeps the dictionary keys in parity', () => {
    expect(Object.keys(en.statusPage).sort()).toEqual(Object.keys(es.statusPage).sort());
  });
});
