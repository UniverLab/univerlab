/** @jest-environment node */
import { en } from '../../../src/i18n/en';
import { es } from '../../../src/i18n/es';
import { checkReply } from '../src/replycheck';
import { TOOL_KNOWLEDGE } from '../src/tool-knowledge.generated';
import { findTool, isBugReport, namedTool, pageAnswer, toolAnswer, toolFacts } from '../src/tools';

test('namedTool matches whole-word ids, names and commands only', () => {
  expect(namedTool('Estoy probando la herramienta de facet', 'es')?.id).toBe('facetmedia');
  expect(namedTool('FacetMedia', 'en')?.id).toBe('facetmedia');
  expect(namedTool('building a house', 'en')).toBeUndefined();
  expect(namedTool('agents of shield', 'en')).toBeUndefined();
  expect(namedTool('¿quién ganó el partido?', 'es')).toBeUndefined();
});

test('a Mac question about facetmedia answers with its limits and install command', () => {
  const esFact = findTool('facetmedia no me funciona en Mac', 'es');
  expect(esFact?.id).toBe('facetmedia');
  const esText = toolAnswer('es', esFact);
  expect(esText).toContain('no es compatible');
  expect(esText).toContain('uv tool install facetmedia');
  expect(esText).toContain('https://univerlab.org/facetmedia/docs/');

  const enFact = findTool('facetmedia does not work on my Mac', 'en');
  expect(enFact?.id).toBe('facetmedia');
  const enText = toolAnswer('en', enFact);
  expect(enText).toContain('not supported');
  expect(enText).toContain('uv tool install facetmedia');
  expect(enText).toContain('https://univerlab.org/facetmedia/docs/');
});

test('an install question for canopy answers with the curl command and the install page', () => {
  const f = findTool('cómo instalo canopy', 'es');
  expect(f?.id).toBe('canopy');
  const text = toolAnswer('es', f);
  expect(text).toContain('curl -fsSL https://install.univerlab.org/canopy | sh');
  expect(text).toContain('https://univerlab.org/canopy/docs/installation/');
  expect(text).toContain('github.com/UniverLab/harness-canopy/issues');
});

test('a question naming no tool falls back to the docs link and the handoff offer', () => {
  expect(findTool('cómo instalo mi impresora', 'es')).toBeUndefined();
  expect(findTool('how do I install my printer', 'en')).toBeUndefined();
  const cases = [
    { lang: 'es' as const, d: es },
    { lang: 'en' as const, d: en },
  ];
  for (const { lang, d } of cases) {
    expect(toolAnswer(lang, undefined)).toBe(
      (d.wa.fixed as Record<string, string>).openSourceFallback +
        ' ' +
        (d.wa as unknown as { tools: Record<string, string> }).tools.caseOffer
    );
  }
});

test('every tool answer fits the reply check in both languages', () => {
  for (const lang of ['es', 'en'] as const) {
    for (const f of toolFacts(lang)) {
      const text = toolAnswer(lang, f);
      expect(text.length).toBeLessThanOrEqual(600);
      expect(checkReply(text, lang, '', ['github.com'])).toBe(true);
    }
  }
});

test('snapshot URLs are the canonical routes, never a guessed slug', () => {
  for (const known of TOOL_KNOWLEDGE) {
    expect(known.docsIndex.endsWith('/')).toBe(true);
    if (known.installPage !== null) expect(known.installPage.endsWith('/')).toBe(true);
    for (const p of known.pages) {
      // The collection root is the index itself: `docsRoute` maps `index`
      // to the bare `/<id>/docs/`, every other slug to `/<id>/docs/<slug>/`.
      expect(p.url).toBe(p.slug === 'index' ? known.docsIndex : known.docsIndex + p.slug + '/');
    }
  }
  for (const lang of ['es', 'en'] as const) {
    for (const f of toolFacts(lang)) {
      const known = TOOL_KNOWLEDGE.find((k) => k.id === f.id)!;
      expect(f.docs).toBe(known.docsIndex);
      expect(f.installPage).toBe(known.installPage ?? known.docsIndex);
    }
  }
  // Quorum ships no docs collection: its docs link is the site page, not a
  // guessed `/quorum/docs/` route that was never built.
  for (const lang of ['es', 'en'] as const) {
    const q = toolFacts(lang).find((f) => f.id === 'quorum')!;
    expect(q.docs).toBe('https://univerlab.org/quorum/');
    expect(q.install).toEqual([]);
  }
});

test('quorum answers with its site, app and issues links and no install line', () => {
  for (const lang of ['es', 'en'] as const) {
    const f = findTool('quorum planning poker', lang);
    expect(f?.id).toBe('quorum');
    const text = toolAnswer(lang, f);
    expect(text).toContain('https://univerlab.org/quorum/');
    expect(text).toContain((lang === 'es' ? 'App web' : 'Web app') + ': https://quorum.univerlab.org/');
    expect(text).toContain('github.com/UniverLab/quorum/issues');
    expect(text).not.toMatch(/^Install:/m);
    expect(text).not.toMatch(/^Instalación:/m);
    expect(text.length).toBeLessThanOrEqual(600);
    expect(checkReply(text, lang, '', ['github.com'])).toBe(true);
  }
});

test('a where question matches the docs page and answers its exact URL', () => {
  const f = findTool('dónde está la página de graphs de canopy', 'es');
  expect(f?.id).toBe('canopy');
  const url = pageAnswer('dónde está la página de graphs de canopy', 'es');
  expect(url).toBe('https://univerlab.org/canopy/docs/graphs/');
  const text = toolAnswer('es', f, url);
  expect(text).toContain('https://univerlab.org/canopy/docs/graphs/');
  expect(text.length).toBeLessThanOrEqual(600);
  expect(checkReply(text, 'es', '', ['github.com'])).toBe(true);
});

test('bug wording reports breakage, fact wording asks for facts', () => {
  expect(isBugReport('canopy crashes on startup every time')).toBe(true);
  expect(isBugReport('gitkit falla al abrir el repo')).toBe(true);
  expect(isBugReport('una funcionalidad para canopy: exportar el grafo')).toBe(true);
  expect(isBugReport('tengo una sugerencia para canopy')).toBe(true);
  expect(isBugReport('a feature request for canopy: dark mode')).toBe(true);
  expect(isBugReport('cómo instalo canopy')).toBe(false);
  expect(isBugReport('canopy falla al instalar')).toBe(false);
  expect(isBugReport('dónde está la página de graphs de canopy')).toBe(false);
  expect(isBugReport('facetmedia no me funciona en Mac')).toBe(false);
});

test('a feature request stays a bug report even when it names a fact topic', () => {
  expect(isBugReport('una sugerencia para mejorar la instalación de canopy')).toBe(true);
  expect(isBugReport('I have a suggestion for canopy: dark mode')).toBe(true);
  expect(isBugReport('canopy está fallando al arrancar')).toBe(true);
  // A bare capability noun in a where-question is still a fact question.
  expect(isBugReport('where is the feature list of canopy')).toBe(false);
});

test('a message naming no tool and no docs topic matches nothing', () => {
  expect(findTool('what is the price?', 'en')).toBeUndefined();
  expect(findTool('the quick brown fox', 'en')).toBeUndefined();
  expect(findTool('where is the installation page', 'en')).toBeUndefined();
  expect(findTool('gracias por tu ayuda', 'es')).toBeUndefined();
});

test('a docs topic named without its tool matches that tool only', () => {
  expect(findTool('dónde está la página de ensembles', 'es')?.id).toBe('canopy');
  expect(findTool('where is the page about demo.toml', 'en')?.id).toBe('demostage');
});
