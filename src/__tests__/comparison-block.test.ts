/**
 * Tests for the "why this instead of X?" comparison blocks on the Canopy,
 * Letria and DemoStage product pages.
 *
 * Astro components aren't directly renderable in Jest, so the component
 * contract is verified at the source level; page order is verified against
 * the built HTML once dist/ exists (the gate builds before testing), with a
 * source-order fallback so the test stays green on pre-build runs.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const CMP = resolve(process.cwd(), 'src/components/ComparisonBlock.astro');
const LAYOUT = resolve(process.cwd(), 'src/layouts/ExperimentLayout.astro');
const VIEW = (name: string) => resolve(process.cwd(), `src/views/experiments/${name}.astro`);

const cmpSrc = readFileSync(CMP, 'utf8');
const layoutSrc = readFileSync(LAYOUT, 'utf8');
const viewSrc: Record<string, string> = {
  canopy: readFileSync(VIEW('Canopy'), 'utf8'),
  letria: readFileSync(VIEW('Letria'), 'utf8'),
  demostage: readFileSync(VIEW('DemoStage'), 'utf8'),
};

const IDS = ['canopy', 'letria', 'demostage'] as const;

describe('comparison block', () => {
  it('renders a heading and a compact comparison table from props', () => {
    expect(cmpSrc).toContain('<section class="wrap cmp-section" id="comparison">');
    expect(cmpSrc).toContain('<span class="label">{kicker}</span>');
    expect(cmpSrc).toContain('<h2>{title}</h2>');
    expect(cmpSrc).toContain('<table class="cmp-table">');
    expect(cmpSrc).toContain('{colAlternative}');
    expect(cmpSrc).toContain('{colDifference}');
    expect(cmpSrc).toContain('<th scope="row" class="cmp-alt">');
    expect(cmpSrc).toContain('<td class="cmp-diff">');
    // Props carry the whole block — no hardcoded copy in the component.
    for (const prop of ['kicker: string', 'title: string', 'colAlternative: string', 'colDifference: string', 'rows: CmpRow[]']) {
      expect(cmpSrc).toContain(prop);
    }
  });

  it('the layout exposes a before-faq slot directly above the FAQ', () => {
    const slot = layoutSrc.indexOf('<slot name="before-faq" />');
    const faq = layoutSrc.indexOf('{e.faq && e.faq.length');
    expect(slot).toBeGreaterThanOrEqual(0);
    expect(faq).toBeGreaterThan(slot);
    // Nothing renders between the slot and the FAQ section.
    expect(layoutSrc.slice(slot, faq)).not.toContain('<section');
  });

  it('all three product views render the block in the before-faq slot', () => {
    for (const id of IDS) {
      expect(viewSrc[id]).toContain("import ComparisonBlock from '../../components/ComparisonBlock.astro';");
      expect(viewSrc[id]).toContain('<ComparisonBlock slot="before-faq" {...e.comparison} />');
    }
  });

  it('EN/ES comparison copy stays in parity with 3–5 short rows each', () => {
    for (const id of IDS) {
      const a = (en.experiments as Record<string, any>)[id].comparison;
      const b = (es.experiments as Record<string, any>)[id].comparison;
      for (const key of ['kicker', 'title', 'colAlternative', 'colDifference']) {
        expect(typeof a[key]).toBe('string');
        expect(a[key].length).toBeGreaterThan(0);
        expect(typeof b[key]).toBe('string');
        expect(b[key].length).toBeGreaterThan(0);
      }
      expect(a.rows.length).toBeGreaterThanOrEqual(3);
      expect(a.rows.length).toBeLessThanOrEqual(5);
      expect(b.rows.length).toBe(a.rows.length);
      for (const rows of [a.rows, b.rows]) {
        for (const row of rows) {
          expect(typeof row.alternative).toBe('string');
          expect(typeof row.difference).toBe('string');
          expect(row.alternative.length).toBeGreaterThan(0);
          expect(row.difference.length).toBeGreaterThan(0);
        }
      }
    }
    expect((en.experiments as Record<string, any>).canopy.comparison.rows).toHaveLength(4);
    expect((en.experiments as Record<string, any>).letria.comparison.rows).toHaveLength(3);
    expect((en.experiments as Record<string, any>).demostage.comparison.rows).toHaveLength(3);
  });

  it('the comparison names the familiar alternative it replaces', () => {
    for (const lang of [en, es]) {
      const canopyAlts = (lang.experiments as Record<string, any>).canopy.comparison.rows.map((r: { alternative: string }) => r.alternative);
      expect(canopyAlts.join(' ')).toMatch(/Claude Code/);
      expect(canopyAlts.join(' ')).toMatch(/CI/);
      const letriaAlts = (lang.experiments as Record<string, any>).letria.comparison.rows.map((r: { alternative: string }) => r.alternative);
      expect(letriaAlts.join(' ')).toMatch(/TeX Live/);
      expect(letriaAlts.join(' ')).toMatch(/Tectonic/);
      expect(letriaAlts.join(' ')).toMatch(/Typst/);
      const demoAlts = (lang.experiments as Record<string, any>).demostage.comparison.rows.map((r: { alternative: string }) => r.alternative);
      expect(demoAlts.join(' ')).toMatch(/VHS/);
      expect(demoAlts.join(' ')).toMatch(/asciinema/);
    }
  });

  it('the canopy and letria comparisons highlight the key differentiators in EN and ES', () => {
    for (const lang of [en, es]) {
      const canopyDiffs = ((lang.experiments as Record<string, any>).canopy.comparison.rows as { difference: string }[])
        .map((r) => r.difference)
        .join(' ');
      expect(canopyDiffs).toMatch(/gates/);
      expect(canopyDiffs).toMatch(/quota|cuota/);
      expect(canopyDiffs).toMatch(/resum|retoma/i);

      const letriaDiffs = ((lang.experiments as Record<string, any>).letria.comparison.rows as { difference: string }[])
        .map((r) => r.difference)
        .join(' ');
      expect(letriaDiffs).toMatch(/4\+? GB/);
      expect(letriaDiffs).toMatch(/templates|plantillas/);
      expect(letriaDiffs).toMatch(/gates/);
      expect(letriaDiffs).toMatch(/citation|citas/);
      expect(letriaDiffs).toMatch(/LaTeX/);
    }
  });

  it('the paper surface overrides keep cid specificity and dashed row separators', () => {
    expect(cmpSrc).toContain(":global(html[data-surface='paper']) .cmp-section");
    expect(cmpSrc).toContain(":global(html[data-surface='paper']) .cmp-table tbody tr");
    expect(cmpSrc).toMatch(/border-top:\s*1px dashed var\(--rule-t2\)/);
    expect(cmpSrc).toMatch(/border-bottom:\s*1px dashed var\(--rule-t2\)/);
  });

  it('the demostage comparison names the TOML score, PDF pane and lightweight export', () => {
    for (const lang of [en, es]) {
      const diffs = ((lang.experiments as Record<string, any>).demostage.comparison.rows as { difference: string }[])
        .map((r) => r.difference)
        .join(' ');
      expect(diffs).toMatch(/[Dd]emo\.toml|TOML/);
      expect(diffs).toMatch(/PDF/);
    }
    const enDiffs = ((en.experiments as Record<string, any>).demostage.comparison.rows as { difference: string }[]).map((r) => r.difference).join(' ');
    expect(enDiffs).toMatch(/lightweight/);
    const esDiffs = ((es.experiments as Record<string, any>).demostage.comparison.rows as { difference: string }[]).map((r) => r.difference).join(' ');
    expect(esDiffs).toMatch(/ligero/);
  });

  it('built pages order the comparison above the FAQ (after the cite block)', () => {
    const pages = ['canopy', 'letria', 'demostage', 'es/canopy', 'es/letria', 'es/demostage'];
    const built = pages.filter((p) => existsSync(resolve(process.cwd(), 'dist', p, 'index.html')));
    if (built.length === 0) {
      // Pre-build run: fall back to the layout source order.
      expect(layoutSrc.indexOf('<slot name="before-faq" />')).toBeLessThan(layoutSrc.indexOf('{e.faq && e.faq.length'));
      return;
    }
    expect(built.length).toBe(pages.length);
    for (const p of built) {
      const html = readFileSync(resolve(process.cwd(), 'dist', p, 'index.html'), 'utf8');
      const cmp = html.indexOf('id="comparison"');
      const faq = html.indexOf('id="faq"');
      expect(cmp).toBeGreaterThanOrEqual(0);
      expect(faq).toBeGreaterThan(cmp);
      // Row content actually rendered inside #comparison (guards empty cells).
      const cmpSection = html.slice(cmp, faq);
      expect(cmpSection).toMatch(/Claude Code solo|TeX Live|Tectonic|Typst|Charm VHS|asciinema|Captura manual|Manual capture/);
      if (p.endsWith('canopy') || p.endsWith('letria')) {
        const cite = html.indexOf('id="cite"');
        expect(cite).toBeGreaterThanOrEqual(0);
        expect(cmp).toBeGreaterThan(cite);
      }
      if (p.endsWith('letria')) {
        expect(html).toMatch(/html\[data-surface=paper\] \.cmp-table\[data-astro-cid-[^\]]+\] tbody\[data-astro-cid-[^\]]+\] tr\[data-astro-cid-[^\]]+\]\{border-top:1px dashed var\(--rule-t2\)/);
      }
    }
  });
});
