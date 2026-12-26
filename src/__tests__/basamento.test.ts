/**
 * Basamento is EXP-010: registry entry, bilingual copy, page, plates and the
 * lists it appears in. Opposite of the facetmedia test: no install, no repo
 * link, and no figure published as a result.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { byId, experiments, liveExperiments } from '../lib/experiments';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { fractures, FRACTURES } from '../scripts/fondos/basamento';

const VIEW = readFileSync(resolve(__dirname, '../views/experiments/Basamento.astro'), 'utf8');
const BASE = readFileSync(resolve(__dirname, '../layouts/BaseLayout.astro'), 'utf8');
const CSS = readFileSync(resolve(__dirname, '../styles/surfaces-basamento.css'), 'utf8');
const MANIFEST = JSON.parse(readFileSync(resolve(__dirname, '../../public/bench/manifest.json'), 'utf8')) as {
  assets: { file: string; kind: string; experiment: string | null; width: number; height: number }[];
};

const enB = en.experiments.basamento;
const esB = es.experiments.basamento;

function luminance(color: string): number {
  const hex = color.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) =>
    x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('basamento EXP-010', () => {
  it('is registered as EXP-010, beta, system tier, with no install block', () => {
    const exp = byId('basamento');
    expect(exp.number).toBe('EXP-010');
    expect(exp.status).toBe('beta');
    expect(exp.homeTier).toBe('system');
    expect(exp.essenceHex).toBe('#b8825a');
    expect(exp.surface).toBe('basamento');
    expect(exp.fondo).toBe(true);
    expect(exp.github).toBe('https://github.com/UniverLab/basamento');
    expect(exp.license).toBe('MIT OR Apache-2.0');
    expect(exp.startDate).toBe('2026-12-24');
    expect(exp.hasDocs).toBe(false);
    expect(exp.install).toBeUndefined();
    expect(exp.docsInstall).toBeUndefined();
    expect(exp.demo).toBeUndefined();
    expect(exp.citation).toBeUndefined();
    expect(exp.builtWith).toEqual([]);
  });

  it('sits after facetMedia so the previous and next links reach it', () => {
    const ids = experiments.map((e) => e.id);
    expect(ids[ids.length - 1]).toBe('basamento');
    const live = liveExperiments.map((e) => e.id);
    const at = live.indexOf('basamento');
    expect(live[(at - 1 + live.length) % live.length]).toBe('facetmedia');
    expect(live[(at + 1) % live.length]).toBe('canopy');
  });

  it('both dictionaries carry the same basamento keys and counts', () => {
    expect(Object.keys(enB).sort()).toEqual(Object.keys(esB).sort());
    for (const dict of [enB, esB]) {
      expect(dict.pipeline.items).toHaveLength(7);
      expect(dict.pipeline.items.map(([name]) => name)).toEqual(['source', 'parse', 'chunk', 'embed', 'store', 'retrieve', 'eval']);
      expect(dict.faq.items).toHaveLength(5);
      expect(dict.statements).toHaveLength(2);
      expect(dict.encyclopedia).toHaveLength(2);
    }
  });

  it('keeps the title and description inside the SEO limits', () => {
    for (const dict of [enB, esB]) {
      expect(dict.title.length).toBeGreaterThanOrEqual(30);
      expect(dict.title.length).toBeLessThanOrEqual(90);
      expect(dict.description.length).toBeGreaterThanOrEqual(120);
      expect(dict.description.length).toBeLessThanOrEqual(160);
    }
  });

  it('speaks in the first person singular or about Basamento, never "we"', () => {
    const copy = JSON.stringify([enB, esB]);
    expect(copy).not.toMatch(/\bwe\b|\bour\b|\bus\b/i);
    expect(copy).not.toMatch(/\bnosotros\b|\bnuestr[oa]s?\b/i);
  });

  it('states the lede, the two explicit statements and the dbt line in both languages', () => {
    expect(enB.lede).toContain('declarative RAG engine written in Rust');
    expect(enB.lede).toContain('<strong>dbt for RAG</strong>');
    expect(enB.lede).toContain('basamento.toml');
    expect(enB.lede).toContain('without Python or Docker');
    expect(enB.statements[0]).toContain('Local models cost nothing');
    expect(enB.statements[1]).toContain('<code>eval --compare</code>');
    expect(esB.statements[0]).toContain('Los modelos locales no cuestan nada');
    expect(esB.statements[1]).toContain('<code>eval --compare</code>');
    expect(esB.lede).toContain('<strong>dbt para RAG</strong>');
  });

  it('says in development in both languages, with no install command', () => {
    expect(enB.notice).toContain('In development, not published yet');
    expect(esB.notice).toContain('En desarrollo, todavía no publicado');
    expect(VIEW).toContain('{e.notice}');
    expect(VIEW).toContain('hideGithub');
    expect(VIEW).not.toContain('install.univerlab.org');
    expect(VIEW).not.toContain('curl ');
    expect(VIEW).not.toContain('https://github.com/UniverLab/basamento');
    // The licence seal shows the licence as text: the repository is private.
    expect(VIEW).toContain('licenseText');
    const LAYOUT = readFileSync(resolve(__dirname, '../layouts/ExperimentLayout.astro'), 'utf8');
    expect(LAYOUT).toContain('licenseText ? (');
  });

  it('publishes no measured figure: the only numbers are configuration values', () => {
    const copy = JSON.stringify([enB, esB]);
    expect(copy).not.toMatch(/\b0\.\d{2,}\b/);
    expect(copy).not.toMatch(/\b\d+(\.\d+)?\s?(%|ms|s|GB|MB)\b/);
    expect(VIEW).not.toMatch(/recall\s*[=:]\s*0\./i);
  });

  it('the configuration marks only the production source and store sections', () => {
    expect(VIEW).toContain("'[env.prod.source]'");
    expect(VIEW).toContain("'[env.prod.store]'");
    expect(VIEW).toContain('class="bs-mark"');
    // Only the prod array is marked, and it is the only changing array.
    expect(VIEW).toContain('const prod = [');
    expect(VIEW).toContain('<span class="bs-mark">${esc(l)}</span>');
    // Both states are static HTML, and the code is focusable for keyboard users.
    expect(VIEW).toContain('tabindex="0"');
    // The only script block starts the console and the matrix sorter; the configuration stays static.
    expect(VIEW.split('<script')).toHaveLength(2);
  });

  it('styles the elements the script and set:html create, which Astro does not scope', () => {
    for (const rule of ['.bs-toml :global(.bs-mark)', '.bs-pieces :global(.bs-chip)', '.bs-bars :global(.bs-bar)', '.bs-hits :global(.bs-score)']) {
      expect(VIEW).toContain(rule);
    }
    expect(VIEW).not.toMatch(/^\s+\.bs-(mark|chip|bar|score)\b/m);
  });

  it('the console sits before the pipeline and ranks the page sections it links to', () => {
    expect(VIEW.indexOf('id="bs-console"')).toBeGreaterThan(VIEW.indexOf('id="bs-encyclopedia"'));
    expect(VIEW.indexOf('id="bs-console"')).toBeLessThan(VIEW.indexOf('class="wrap section bs-pipeline"'));
    expect(VIEW).toContain('data-corpus={JSON.stringify(corpus)}');
    expect(VIEW).toContain('maxlength="280"');
    expect(VIEW).toContain('data-example');
    for (const anchor of ['id={`bs-stage-${i + 1}`}', 'id={`bs-faq-${i + 1}`}', 'id="bs-config"']) {
      expect(VIEW).toContain(anchor);
    }
  });

  it('the matrix is rendered only from the validated file, in file order, and only when it has rows', () => {
    expect(VIEW).toContain("validateMatrix(matrixRaw)");
    expect(VIEW).toContain('matrix.combinations.length > 0 &&');
    expect(VIEW.indexOf('id="bs-matrix"')).toBeGreaterThan(VIEW.indexOf('class="wrap section bs-pipeline"'));
    expect(VIEW.indexOf('id="bs-matrix"')).toBeLessThan(VIEW.indexOf('id="bs-config"'));
    expect(VIEW).toContain('aria-sort="none"');
    expect(VIEW).toContain('bs-badge-winner');
  });

  it('the console and the matrix make no network request and log nothing', () => {
    const console_ = readFileSync(resolve(__dirname, '../scripts/basamento/console.ts'), 'utf8');
    const matrixScript = readFileSync(resolve(__dirname, '../scripts/basamento/matrix.ts'), 'utf8');
    const lib = readFileSync(resolve(__dirname, '../lib/basamento-embed.ts'), 'utf8');
    for (const src of [console_, matrixScript, lib]) {
      expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
      expect(src).not.toMatch(/console\.(log|debug)/);
    }
  });

  it('the console and the matrix copy carry the same keys in both languages', () => {
    for (const key of ['embed', 'matrix'] as const) {
      expect(Object.keys(enB[key]).sort()).toEqual(Object.keys(esB[key]).sort());
    }
    expect(enB.embed.note).toMatch(/not the model Basamento uses/);
    expect(esB.embed.note).toMatch(/No es el modelo que usa Basamento/);
    expect(enB.embed.examplesItems).toHaveLength(3);
    expect(esB.embed.examplesItems).toHaveLength(3);
  });

  it('the pipeline lists the seven stages with what each accepts, and the later additions', () => {
    expect(enB.pipeline.items[0][1]).toBe('local folder, S3, R2, Azure Blob, Google Drive');
    expect(enB.pipeline.items[6][1]).toBe('Recall@k, MRR, nDCG@k');
    const added = enB.pipeline.added.items.join(' ');
    expect(added).not.toContain('<code>ast</code>');
    expect(added).toContain('<code>basamento watch</code>');
    expect(enB.pipeline.closing).toBe('Each project uses the search it needs, not a black box.');
    expect(esB.pipeline.items[0][1]).toBe('carpeta local, S3, R2, Azure Blob, Google Drive');
  });

  it('asks the five agreed questions in order, in both languages', () => {
    expect(enB.faq.items.map(([q]) => q)).toEqual([
      'What is Basamento?',
      'How is it different from a vector database?',
      'How is it different from a RAG framework?',
      'Do my documents leave my machine?',
      'How does an agent use it over MCP?',
    ]);
    expect(esB.faq.items).toHaveLength(5);
  });

  it('the page reuses the shared layout and renders its own FAQ from the copy', () => {
    expect(VIEW).toContain('<ExperimentLayout id="basamento"');
    expect(VIEW).toContain('faqItems={faq}');
    expect(VIEW).toContain('{e.faq.title}');
    expect(VIEW).toContain('e.pipeline.items.map(');
    expect(VIEW).toContain('e.encyclopedia.map(');
  });

  it('colours come from the section 2 tokens of the design spec', () => {
    expect(CSS).toContain("html[data-surface='basamento']");
    expect(CSS).toContain('--surface-bg: #22201d;');
    expect(CSS).toContain('--surface-bg-raise: #2b2824;');
    expect(CSS).toContain('--surface-ink: #f1ede4;');
    expect(BASE).toContain("import '../styles/surfaces-basamento.css';");
    // Contrast of the text inks on the page ground and the raised cards.
    const ink = '#f1ede4';
    for (const bg of ['#22201d', '#2b2824']) {
      expect(contrast(ink, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#b6aea0', bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast('#a39b8f', bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('is listed wherever the other experiments are: the nav lists and the sitemap', () => {
    expect(BASE.match(/'facetmedia', 'basamento'\]/g)).toHaveLength(2);
    expect(BASE).not.toContain("basamento: 'https://github.com/UniverLab/basamento'");
    expect(readFileSync(resolve(__dirname, '../lib/sitemap-lastmod.ts'), 'utf8')).toContain("'basamento'");
    expect(readFileSync(resolve(__dirname, '../pages/roadmap.astro'), 'utf8')).toContain("{ id: 'basamento', label: 'Basamento' }");
    expect(readFileSync(resolve(__dirname, '../scripts/fondos/index.ts'), 'utf8')).toContain("basamento: () => import('./basamento')");
  });

  it('has the two routes, English and Spanish, that render the view', () => {
    const en = readFileSync(resolve(__dirname, '../pages/basamento.astro'), 'utf8');
    const es = readFileSync(resolve(__dirname, '../pages/es/basamento.astro'), 'utf8');
    expect(en).toContain('Basamento');
    expect(es).toContain('../../views/experiments/Basamento.astro');
  });

  it('plates exist at both heights for day and night, with masks and avif twins', () => {
    for (const ink of ['day', 'night']) {
      for (const px of [450, 900]) {
        for (const ext of ['webp', 'avif']) {
          const file = `plates-v3/basamento-${ink}-${px}.${ext}`;
          const asset = MANIFEST.assets.find((a) => a.file === file);
          expect(asset).toBeDefined();
          expect(asset?.kind).toBe('machine');
          expect(asset?.experiment).toBe('basamento');
          expect(asset?.height).toBe(px);
        }
      }
      expect(MANIFEST.assets.find((a) => a.file === `plates-v3/basamento-${ink}-mask-450.webp`)?.kind).toBe('machine-mask');
    }
  });

  it('the fondo fractures are deterministic and cover the stone', () => {
    const a = fractures();
    const b = fractures();
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThanOrEqual(FRACTURES);
    for (const path of a) for (const [x, y] of path) {
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
    }
  });
});
