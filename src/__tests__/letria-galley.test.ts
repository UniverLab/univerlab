/**
 * Tests for the Letria hero galley-proof figure — the original editorial
 * figure that replaced the network-mark SVG.
 *
 * Astro components aren't directly renderable in Jest, so we verify
 * the source-level contract by reading the source files as text.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LETRIA = resolve(__dirname, '..', 'views', 'experiments', 'Letria.astro');
const GALLEY = resolve(__dirname, '..', 'components', 'GalleyProof.astro');
const SURFACES = resolve(__dirname, '..', 'styles', 'surfaces.css');

const letriaSrc = readFileSync(LETRIA, 'utf8');
const galleySrc = readFileSync(GALLEY, 'utf8');
const surfacesSrc = readFileSync(SURFACES, 'utf8');

describe('GalleyProof hero figure', () => {
  it('should render GalleyProof in the press section, clear of the hero plate', () => {
    expect(letriaSrc).toContain('<div class="press-plate"><GalleyProof /></div>');
    expect(letriaSrc).not.toMatch(/slot="hero-visual"/);
    expect(letriaSrc).toContain('.press-plate');
  });

  it('should be an inline SVG with viewBox 420x340 and aria-hidden', () => {
    expect(galleySrc).toMatch(/<svg[^>]*viewBox="0 0 420 340"/);
    expect(galleySrc).toMatch(/aria-hidden="true"/);
  });

  it('should carry the page furniture as real text', () => {
    expect(galleySrc).toContain('∫₀¹ f(x) dx = Σₙ aₙ');
    expect(galleySrc).toContain('(1)');
    expect(galleySrc).toMatch(/Fig\. 1/);
    expect(galleySrc).toContain('UNIVERLAB · EXP-002');
    expect(galleySrc).toContain('Abstract');
    expect(galleySrc).toContain('¶');
    expect(galleySrc).toContain('¹');
  });

  it('should have three margin marks: caret, deletion loop, pilcrow', () => {
    expect(galleySrc).toContain('gp-caret');
    expect(galleySrc).toContain('gp-loop');
    expect(galleySrc).toContain('gp-pil');
  });

  it('should keep the hero-visual footprint so the hero layout does not shift', () => {
    expect(galleySrc).toMatch(/width:\s*min\(100%,\s*24rem\)/);
    expect(surfacesSrc).toMatch(
      /\[data-surface='paper'\]\s*\.galley-proof\s*\{\s*width:\s*min\(100%,\s*18rem\)/,
    );
  });

  it('should run an autonomous CSS loop with no JS', () => {
    expect(galleySrc).toMatch(/@keyframes/);
    expect(galleySrc).toMatch(/15s/);
    expect(galleySrc).toMatch(/infinite/);
    expect(galleySrc).not.toMatch(/<script>/);
    expect(galleySrc).not.toMatch(/addEventListener/);
    expect(galleySrc).not.toMatch(/IntersectionObserver/);
  });

  it('should set body text lines as hairline strokes, never lorem text', () => {
    expect(galleySrc).not.toMatch(/lorem/i);
    expect(galleySrc).toMatch(/\.gp-text[^{]*\{[^}]*stroke-width:\s*0\.8/);
  });

  it('should show a static clean page with faint checks under reduced motion', () => {
    expect(galleySrc).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(galleySrc).toMatch(/prefers-reduced-motion[\s\S]*?animation:\s*none/);
    // The base values ARE the static frame (global.css zeroes animations): the
    // page is clean, so marks/leaders/highlights start invisible and only the
    // three resolved ✓ sit in the margin.
    expect(galleySrc).toMatch(/\.gp-ok-1[^{]*\{[^}]*opacity:\s*0\.35/);
    expect(galleySrc).toMatch(/\.gp-hl-1[^{]*\{[^}]*opacity:\s*0[^.]/);
    expect(galleySrc).toMatch(/\.gp-caret[^{]*\{[^}]*opacity:\s*0/);
    expect(galleySrc).toMatch(/\.gp-loop[^{]*\{[^}]*opacity:\s*0/);
    expect(galleySrc).toMatch(/\.gp-pil\b[^{]*\{[^}]*opacity:\s*0/);
    expect(galleySrc).toMatch(/\.gp-lead-1[^{]*\{[^}]*opacity:\s*0/);
  });

  it('should hide the decorative figure from assistive tech', () => {
    expect(galleySrc).toMatch(/<div class="galley-proof"[^>]*aria-hidden="true"/);
  });
});

describe('Network mark removal', () => {
  it('should contain no element of the old network mark', () => {
    expect(letriaSrc).not.toMatch(/network-mark|network-lines|network-nodes|tf-node-breathe|tf-dash-drift|#e2e67d/);
    expect(surfacesSrc).not.toMatch(/\.network-mark/);
    expect(galleySrc).not.toMatch(/e2e67d/);
  });

  it('should keep the ASCII motif, drop cap, pull quote, plate and colophon', () => {
    expect(letriaSrc).toContain('ascii-motif');
    expect(letriaSrc).toContain('::first-letter');
    expect(letriaSrc).toContain('pull');
    expect(letriaSrc).toContain('plate-fig');
    expect(letriaSrc).toContain('colophon');
  });
});

describe('Paper hero grid areas (seal and demo)', () => {
  it('should place every hero child on the desktop paper grid', () => {
    expect(surfacesSrc).toMatch(
      /grid-template-areas:\s*'eyebrow eyebrow'\s*'mark visual'\s*'title visual'\s*'koan visual'\s*'lede visual'\s*'thread visual'\s*'actions visual'\s*'seal visual'\s*'install install'\s*'banner banner'\s*'demo demo'/,
    );
    expect(surfacesSrc).toMatch(
      /\[data-surface='paper'\]\s*\.hero\s*>\s*\.seal\s*\{\s*grid-area:\s*seal/,
    );
    expect(surfacesSrc).toMatch(/\[data-surface='paper'\]\s*\.hero\s*>\s*\.demo-hero/);
    expect(surfacesSrc).toMatch(/grid-area:\s*demo/);
  });

  it('should keep seal and demo in the narrow stacked reading order', () => {
    expect(surfacesSrc).toMatch(
      /grid-template-areas:\s*'eyebrow'\s*'mark'\s*'title'\s*'koan'\s*'lede'\s*'thread'\s*'visual'\s*'actions'\s*'seal'\s*'install'\s*'banner'\s*'demo'/,
    );
  });

  it('should cap the paper hero plate above the demo row', () => {
    expect(surfacesSrc).toMatch(
      /@media\s*\(min-width:\s*40rem\)\s*\{\s*:root\[data-surface='paper'\]\s*\.hero-plate\s*\{\s*inset-block:\s*1rem auto;\s*height:\s*min\(calc\(100% - 2rem\),\s*560px\);/,
    );
  });

  it('should set the demo caption in readable dim ink, not faint', () => {
    expect(surfacesSrc).toMatch(
      /\[data-surface='paper'\][\s\S]*?\.demo-hero figcaption[\s\S]*?color:\s*var\(--ink-dim\)/,
    );
    expect(surfacesSrc).not.toMatch(
      /\.exp \.demo-cap \.label \{\s*\n?\s*color: var\(--ink-faint\)/,
    );
  });
});
