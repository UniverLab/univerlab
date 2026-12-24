/**
 * Questions under the Workbench audits and solutions pages. The texts are
 * literal here on purpose: a wording change must update this file too. The
 * figures are composed from PRICES through the same formatters the page uses,
 * so a price change moves the expected text with it and never a copy here.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { workbenchFaq } from '../lib/workbench-faq';
import { faqPageSchema } from '../lib/structured-data';
import { PRICES, formatCop, usd } from '../lib/prices';
import { htmlToMarkdown } from '../../scripts/build-md';

const read = (rel: string) => readFileSync(resolve(__dirname, rel), 'utf8');
const AUDITS = read('../views/WorkbenchAudits.astro');
const SOLUTIONS = read('../views/WorkbenchSolutions.astro');
const FAQ_SECTION = read('../components/FaqSection.astro');
const EXPERIMENT = read('../layouts/ExperimentLayout.astro');

const DIST = resolve(__dirname, '..', '..', 'dist');

const A = PRICES.audit;
const C = PRICES.consultation;
const F = PRICES.agents;

// Each figure is formatted by the same helpers the page uses, so the expected
// text cannot carry a number of its own.
const figures = (lang: 'en' | 'es') => ({
  audUsd: usd(A.usd),
  audCop: formatCop(A.cop, lang),
  conUsd: usd(C.usd),
  conCop: formatCop(C.cop, lang),
  agUsd: usd(F.usd),
  agCop: formatCop(F.cop, lang),
});

const EXPECTED = {
  en: {
    audits: () => {
      const f = figures('en');
      return [
        [
          'How much does an audit of a system with AI agents cost?',
          `From ${f.audUsd}; in Colombia, from ${f.audCop} COP. The final figure depends on the scope, which is agreed in writing before starting. It includes an independent review with evidence another person can reproduce, a page of its own, a PDF report, a private repository with the evidence, and one verification of your corrections within 6 months of delivery.`,
        ],
        [
          'Do I need an audit or just a consultation?',
          `If you have a specific question or are still deciding what to build, one hour of consultation is enough: ${f.conUsd}, or ${f.conCop} COP in Colombia. An audit makes sense when the system already works and you need to know, with evidence, what risks it has and what to fix first.`,
        ],
      ];
    },
    solutions: () => {
      const f = figures('en');
      return [
        [
          'How much does it cost to have a tool made for my business?',
          `From ${f.agUsd}; in Colombia, from ${f.agCop} COP, with a detailed quote for each case. It includes the first application, the software factory installed so you can keep improving it, training for the person who will run it and 30 days of support from the installation. Small jobs can be done by consultation hours.`,
        ],
        [
          'Is it better to buy a program or have my own made?',
          'If a commercial tool already does what you need, use it: it will be cheaper and you will have it today. Your own makes sense when none fits the way you work, when you pay for several and still copy data by hand, or when you want to decide how it changes.',
        ],
      ];
    },
  },
  es: {
    audits: () => {
      const f = figures('es');
      return [
        [
          '¿Cuánto cuesta una auditoría de un sistema con agentes de IA?',
          `Desde ${f.audUsd}; en Colombia, desde ${f.audCop} COP. El valor final depende del alcance, que queda por escrito antes de empezar. Incluye una revisión independiente con evidencia que otra persona puede reproducir, una página propia, un informe en PDF, un repositorio privado con la evidencia y una verificación de tus correcciones dentro de los 6 meses siguientes a la entrega.`,
        ],
        [
          '¿Necesito una auditoría o me basta una consulta?',
          `Si tienes una pregunta concreta o todavía estás decidiendo qué construir, te basta una hora de consulta: ${f.conUsd}, o ${f.conCop} COP en Colombia. La auditoría tiene sentido cuando el sistema ya funciona y necesitas saber, con evidencia, qué riesgos tiene y qué arreglar primero.`,
        ],
      ];
    },
    solutions: () => {
      const f = figures('es');
      return [
        [
          '¿Cuánto cuesta tener una herramienta hecha para mi negocio?',
          `Desde ${f.agUsd}; en Colombia, desde ${f.agCop} COP, con una cotización detallada para cada caso. Incluye la primera aplicación, la fábrica de software instalada para que puedas seguir mejorándola, la capacitación de quien la va a operar y 30 días de soporte contados desde la instalación. Los trabajos pequeños se pueden hacer por horas de consulta.`,
        ],
        [
          '¿Es mejor comprar un programa o hacer el mío?',
          'Si una herramienta comercial ya hace lo que necesitas, úsala: te saldrá más barata y la tienes hoy. La tuya tiene sentido cuando ninguna se acomoda a tu forma de trabajar, cuando pagas varias y aun así copias datos a mano, o cuando quieres decidir tú cómo cambia.',
        ],
      ];
    },
  },
} as const;

type Lang = 'en' | 'es';
type Page = 'audits' | 'solutions';
const expected = (lang: Lang, page: Page): [string, string][] =>
  EXPECTED[lang][page]() as unknown as [string, string][];

describe('workbenchFaq: the texts, word for word, figures from PRICES', () => {
  for (const lang of ['en', 'es'] as const) {
    for (const page of ['audits', 'solutions'] as const) {
      it(`${lang} ${page}: the two questions and answers are the spec's texts`, () => {
        expect(workbenchFaq(lang, page)).toEqual(expected(lang, page));
      });
    }
  }

  it('no text carries a literal price: the figures come from PRICES', () => {
    const all = (['en', 'es'] as const).flatMap((l) =>
      (['audits', 'solutions'] as const).flatMap((p) => workbenchFaq(l, p).flat()),
    );
    // Strip the figures the spec composes from PRICES, then no digit may remain.
    const stripped = all.join('\n').replace(/USD \d+|1[.,]500[.,]000|3[.,]000[.,]000|150[.,]000|\b6 months\b|\b6 meses\b|\b30 días\b|30 days/g, '');
    expect(stripped).not.toMatch(/\d/);
  });

  it('no answer carries a Q: or A: label', () => {
    for (const lang of ['en', 'es'] as const) {
      for (const page of ['audits', 'solutions'] as const) {
        for (const text of workbenchFaq(lang, page).flat()) {
          expect(text).not.toMatch(/^(Q|A):/);
        }
      }
    }
  });
});

describe('faqPageSchema: FAQPage data for the Workbench pages', () => {
  for (const lang of ['en', 'es'] as const) {
    for (const page of ['audits', 'solutions'] as const) {
      it(`${lang} ${page}: FAQPage mainEntity carries the same questions and answers`, () => {
        const schema = faqPageSchema(workbenchFaq(lang, page)) as {
          '@type': string;
          mainEntity: { '@type': string; name: string; acceptedAnswer: { '@type': string; text: string } }[];
        };
        expect(schema['@type']).toBe('FAQPage');
        expect(schema.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(expected(lang, page));
        for (const q of schema.mainEntity) {
          expect(q['@type']).toBe('Question');
          expect(q.acceptedAnswer['@type']).toBe('Answer');
        }
      });
    }
  }
});

describe('the Workbench views render the shared FAQ last and feed FAQPage data', () => {
  for (const [name, src, faqArg] of [
    ['WorkbenchAudits', AUDITS, "workbenchFaq(lang, 'audits')"],
    ['WorkbenchSolutions', SOLUTIONS, "workbenchFaq(lang, 'solutions')"],
  ] as const) {
    it(`${name}: builds the faq from workbenchFaq and adds faqPageSchema to structuredData`, () => {
      expect(src).toContain(`const faq = ${faqArg};`);
      expect(src).toMatch(/\}\), faqPageSchema\(faq\)\];/);
    });

    it(`${name}: renders FaqSection after the workbench section and before the sticky bar`, () => {
      const idx = src.indexOf('<FaqSection entries={faq} lang={lang} />');
      expect(idx).toBeGreaterThan(src.indexOf('<section class="wrap workbench">'));
      const before = src.slice(0, idx);
      expect(before.trimEnd().endsWith('</section>')).toBe(true);
      expect(src.slice(idx)).toMatch(/<FaqSection entries=\{faq\} lang=\{lang\} \/>\n  <div class="wb[as]-sticky">/);
    });
  }
});

describe('FaqSection: one markup for the experiment layout and the Workbench views', () => {
  it('keeps the section markup and the t.common.faq title', () => {
    expect(FAQ_SECTION).toContain('<section class="wrap faq-section" id="faq">');
    expect(FAQ_SECTION).toContain('<span class="label">{t.common.faq}</span>');
    expect(FAQ_SECTION).toContain('<h2>{t.common.faq}</h2>');
    expect(FAQ_SECTION).toContain('<dl class="faq-list">');
    expect(FAQ_SECTION).toMatch(/<dt class="faq-q">\{question\}<\/dt>/);
    expect(FAQ_SECTION).toMatch(/<dd class="faq-a">\{answer\}<\/dd>/);
  });

  it('the experiment layout uses the component and no longer carries the markup', () => {
    expect(EXPERIMENT).toContain("import FaqSection from '../components/FaqSection.astro';");
    expect(EXPERIMENT).toContain('<FaqSection entries={e.faq} lang={lang} />');
    expect(EXPERIMENT).not.toContain('<dl class="faq-list">');
  });

  it('the markdown twin keeps the questions and answers of a Workbench page (synthetic markup)', () => {
    const html = `<html><head><title>audits</title></head><body><main>${[
      '<section class="wrap faq-section" id="faq"><span class="label">FAQ</span><h2>FAQ</h2><dl class="faq-list">',
      ...workbenchFaq('en', 'audits').map(
        ([q, a]) => `<div class="faq-item"><dt class="faq-q">${q}</dt><dd class="faq-a">${a}</dd></div>`,
      ),
      '</dl></section>',
    ].join('')}</main></body></html>`;
    const md = htmlToMarkdown(html);
    for (const [q, a] of workbenchFaq('en', 'audits')) {
      expect(md).toContain(q);
      expect(md).toContain(a);
    }
  });
});

describe('the four built Workbench pages carry the questions', () => {
  // Skipped only when `dist/` was never generated; the gate builds before jest.
  const itBuilt = existsSync(resolve(DIST, 'workbench/audits/index.html')) ? it : it.skip;
  const ROUTES: { html: string; md: string; lang: Lang; page: Page }[] = [
    { html: 'workbench/audits/index.html', md: 'workbench/audits/index.md', lang: 'en', page: 'audits' },
    { html: 'workbench/solutions/index.html', md: 'workbench/solutions/index.md', lang: 'en', page: 'solutions' },
    { html: 'es/workbench/audits/index.html', md: 'es/workbench/audits/index.md', lang: 'es', page: 'audits' },
    { html: 'es/workbench/solutions/index.html', md: 'es/workbench/solutions/index.md', lang: 'es', page: 'solutions' },
  ];

  for (const r of ROUTES) {
    itBuilt(`${r.html}: FAQPage JSON-LD carries the spec's questions and answers`, () => {
      const html = readFileSync(resolve(DIST, r.html), 'utf8');
      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) =>
        JSON.parse(m[1]),
      );
      const faq = blocks.flat().find((b: { '@type'?: string }) => b['@type'] === 'FAQPage') as {
        mainEntity: { name: string; acceptedAnswer: { text: string } }[];
      };
      expect(faq).toBeDefined();
      expect(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text])).toEqual(expected(r.lang, r.page));
    });

    itBuilt(`${r.md}: the markdown twin carries the questions and answers`, () => {
      const md = readFileSync(resolve(DIST, r.md), 'utf8');
      for (const [q, a] of expected(r.lang, r.page)) {
        expect(md).toContain(q);
        expect(md).toContain(a);
      }
    });
  }
});
