/**
 * Canopy's Community section: one entry for "Canopy harness for VS Code",
 * an independent extension by Tomasz Kopacki — queued specs and graph runs
 * inside VS Code or Cursor, made and maintained by its author, not the lab.
 *
 * The section reuses the page's `.label`/`.cols`/`.col` styles, its three
 * links open in a new tab with `rel="noopener"`, and the markdown twin picks
 * the section up from `<main>` automatically (asserted through
 * `htmlToMarkdown`, the same conversion `build-md` runs on the built page).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { htmlToMarkdown } from '../../scripts/build-md';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const REPO = 'https://github.com/lobo1111/canopy-ext';
const MARKETPLACE = 'https://marketplace.visualstudio.com/items?itemName=lobo1111.canopy-ext';
const OPEN_VSX = 'https://open-vsx.org/extension/lobo1111/canopy-ext';

const view = readFileSync(join(__dirname, '..', 'views', 'experiments', 'Canopy.astro'), 'utf-8');

describe('canopy community i18n', () => {
  it('names the section Community/Comunidad with the extension title in both languages', () => {
    expect(en.experiments.canopy.community.kicker).toBe('Community');
    expect(es.experiments.canopy.community.kicker).toBe('Comunidad');
    for (const lang of [en, es]) {
      expect(lang.experiments.canopy.community.title).toBe('Canopy harness for VS Code');
    }
  });

  it('carries the same keys in es as in en', () => {
    expect(Object.keys(es.experiments.canopy.community).sort()).toEqual(
      Object.keys(en.experiments.canopy.community).sort(),
    );
    expect(en.experiments.canopy.community.links).toHaveLength(3);
    expect(es.experiments.canopy.community.links).toHaveLength(3);
  });

  it('says what the extension does and that the lab does not maintain it', () => {
    const bodyEn = en.experiments.canopy.community.body;
    expect(bodyEn).toContain('Tomasz Kopacki');
    expect(bodyEn).toContain('VS Code');
    expect(bodyEn).toContain('Cursor');
    expect(bodyEn).toMatch(/queue/i);
    expect(bodyEn).toMatch(/graph run/i);
    expect(bodyEn).toMatch(/built with Canopy/i);
    expect(bodyEn).toMatch(/lab does not maintain/i);
    const bodyEs = es.experiments.canopy.community.body;
    expect(bodyEs).toContain('Tomasz Kopacki');
    expect(bodyEs).toContain('VS Code');
    expect(bodyEs).toContain('Cursor');
    expect(bodyEs).toMatch(/independiente/i);
    expect(bodyEs).toMatch(/laboratorio no/i);
  });

  it('links the repository and both marketplaces with the spec-fixed hrefs', () => {
    for (const lang of [en, es]) {
      const hrefs = lang.experiments.canopy.community.links.map(([, href]) => href);
      expect(hrefs).toEqual([REPO, MARKETPLACE, OPEN_VSX]);
    }
    const labelsEn = en.experiments.canopy.community.links.map(([label]) => label);
    expect(labelsEn).toEqual(['Repository', 'VS Marketplace', 'Open VSX']);
    const labelsEs = es.experiments.canopy.community.links.map(([label]) => label);
    expect(labelsEs).toEqual(['Repositorio', 'VS Marketplace', 'Open VSX']);
  });
});

describe('canopy community section in the view', () => {
  it('renders after the graphs section and before the comparison block', () => {
    const graphs = view.indexOf('{e.graphs.kicker}');
    const community = view.indexOf('community-section');
    const comparison = view.indexOf('<ComparisonBlock');
    expect(graphs).toBeGreaterThanOrEqual(0);
    expect(community).toBeGreaterThan(graphs);
    expect(comparison).toBeGreaterThan(community);
  });

  it('reuses the page section styles and reads every string from i18n', () => {
    const section = view.slice(view.indexOf('community-section') - 200, view.indexOf('<ComparisonBlock'));
    expect(section).toContain('class="wrap section community-section"');
    expect(section).toContain('<span class="label">{e.community.kicker}</span>');
    expect(section).toContain('<div class="cols">');
    expect(section).toContain('<div class="col">');
    expect(section).toContain('{e.community.title}');
    expect(section).toContain('{e.community.body}');
    expect(section).toContain('e.community.links');
  });

  it('opens the three external links in a new tab with rel="noopener"', () => {
    const section = view.slice(view.indexOf('community-section'), view.indexOf('<ComparisonBlock'));
    expect(section).toContain('target="_blank"');
    expect(section).toContain('rel="noopener noreferrer"');
    expect(section.match(/target="_blank"/g)).toHaveLength(1);
    expect(section).not.toContain('github.com/lobo1111');
    expect(section).not.toContain('marketplace.visualstudio.com');
    expect(section).not.toContain('open-vsx.org');
  });
});

describe('canopy community in the markdown twin', () => {
  // The twin is built from the page's <main>: whatever the section renders
  // there survives the same conversion build-md runs on the built page.
  const sectionHtml = (kicker: string, title: string, body: string, links: [string, string][]) =>
    `<main><section class="wrap section community-section">` +
    `<span class="label">${kicker}</span>` +
    `<div class="cols"><div class="col"><h3>${title}</h3><p>${body}</p>` +
    `<p>${links.map(([label, href]) => `<a href="${href}">${label}</a>`).join(' ')}</p>` +
    `</div></div></section></main>`;

  it.each([
    ['en', en.experiments.canopy.community],
    ['es', es.experiments.canopy.community],
  ] as const)('the %s twin carries the entry with its three links', (_lang, community) => {
    const md = htmlToMarkdown(sectionHtml(community.kicker, community.title, community.body, community.links));
    expect(md).toContain(community.kicker);
    expect(md).toContain('Canopy harness for VS Code');
    expect(md).toContain('Tomasz Kopacki');
    for (const [label, href] of community.links) {
      expect(md).toContain(`[${label}](${href})`);
    }
  });
});
