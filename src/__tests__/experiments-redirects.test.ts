/**
 * The projection room's addresses answer a 301 to the encyclopedia on the home,
 * in both languages; the tool-page redirects from /experiments/:id keep working.
 * Read against the checked-in public/_redirects, the file Cloudflare Pages serves.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '../..');
const redirects = readFileSync(resolve(ROOT, 'public/_redirects'), 'utf8');
const rules = redirects
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'));

describe('public/_redirects — the projection room', () => {
  it.each([
    ['/experiments', '/#encyclopedia'],
    ['/experiments/', '/#encyclopedia'],
    ['/es/experiments', '/es/#encyclopedia'],
    ['/es/experiments/', '/es/#encyclopedia'],
  ])('answers %s with a 301 to %s', (from, to) => {
    expect(rules).toContain(`${from} ${to} 301`);
  });

  it('keeps the tool-page redirects from /experiments/:id', () => {
    expect(rules).toContain('/experiments/:id /:id/ 301');
    expect(rules).toContain('/es/experiments/:id /es/:id/ 301');
  });

  it('sends the exact room paths before the :id rules, so the first match wins', () => {
    const exact = rules.indexOf('/experiments/ /#encyclopedia 301');
    const dynamic = rules.indexOf('/experiments/:id /:id/ 301');
    expect(exact).toBeGreaterThan(-1);
    expect(exact).toBeLessThan(dynamic);
  });

  it('is mirrored in the build script so a rebuild keeps the rules', () => {
    const script = readFileSync(resolve(ROOT, 'scripts/build-redirects.ts'), 'utf8');
    expect(script).toContain("'/experiments /#encyclopedia 301'");
    expect(script).toContain("'/es/experiments/ /es/#encyclopedia 301'");
  });
});
