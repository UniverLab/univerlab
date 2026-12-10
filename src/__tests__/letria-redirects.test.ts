/**
 * TeXForge was renamed Letria: every /texforge URL answers with a 301 to its
 * /letria equivalent — the page, the Spanish page and their .md twins, plus
 * every docs page and docs .md form. The page rules are static (they outlive
 * the docs checkout); the per-page docs .md rules regenerate from DOCS_BASES.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATIC_RULES } from '../../scripts/build-redirects';

const ROOT = resolve(__dirname, '../..');
const read = (p: string) => readFileSync(resolve(ROOT, p), 'utf8');

const RULES = [
  '/texforge /letria/ 301',
  '/texforge/ /letria/ 301',
  '/texforge/index.md /letria/index.md 301',
  '/es/texforge /es/letria/ 301',
  '/es/texforge/ /es/letria/ 301',
  '/es/texforge/index.md /es/letria/index.md 301',
  '/texforge/docs /letria/docs/ 301',
  '/texforge/docs/* /letria/docs/:splat 301',
];

/** Cloudflare applies the first match, so every rule must sit above it. */
const CATCH_ALL = '/es/:id/docs/* /:id/docs/:splat 301';

describe('texforge renames redirect to letria', () => {
  it.each(RULES)('%s is a static rule', (rule) => {
    expect(STATIC_RULES).toContain(rule);
  });

  it('ships every rule above the docs catch-all in public/_redirects', () => {
    const lines = read('public/_redirects').split('\n').map((l) => l.trim());
    const catchAll = lines.indexOf(CATCH_ALL);
    expect(catchAll).toBeGreaterThan(-1);
    for (const rule of RULES) {
      const at = lines.indexOf(rule);
      expect(at).toBeGreaterThan(-1);
      expect(at).toBeLessThan(catchAll);
    }
  });

  it('points every rule at a page that exists', () => {
    expect(existsSync(resolve(ROOT, 'src/pages/letria.astro'))).toBe(true);
    expect(existsSync(resolve(ROOT, 'src/pages/es/letria.astro'))).toBe(true);
    expect(existsSync(resolve(ROOT, 'src/pages/texforge.astro'))).toBe(false);
    expect(existsSync(resolve(ROOT, 'src/pages/es/texforge.astro'))).toBe(false);
  });
});
