/** @jest-environment node */
import { en } from '../../../src/i18n/en';
import { es } from '../../../src/i18n/es';
import { checkReply } from '../src/replycheck';
import { findTool, toolAnswer, toolFacts } from '../src/tools';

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
