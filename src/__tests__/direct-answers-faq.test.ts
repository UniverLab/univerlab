/**
 * Direct answers: each tool page (canopy, letria, gitkit, quorum) opens its
 * FAQ with the question people put to ChatGPT, Gemini and Google on
 * 11 December 2026. The texts are literal here on purpose: a wording change
 * must update this file too.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';
import { htmlToMarkdown } from '../../scripts/build-md';

const LAYOUT = readFileSync(resolve(__dirname, '../layouts/ExperimentLayout.astro'), 'utf8');
const FAQ_SECTION = readFileSync(resolve(__dirname, '../components/FaqSection.astro'), 'utf8');
const STRUCTURED = readFileSync(resolve(__dirname, '../lib/structured-data.ts'), 'utf8');

type Pair = [string, string];

const DIRECT: Record<'en' | 'es', Record<'canopy' | 'letria' | 'gitkit' | 'quorum', Pair>> = {
  en: {
    canopy: [
      'What tool can make several AI coding agents work in order on the same project?',
      'Canopy is an open-source option that runs on your own computer. You describe the change in a spec and Canopy takes it through a graph: one agent plans, another writes the code, your real tests run, and another model reviews before the commit. It works with Claude Code, Codex, Gemini, OpenCode and other terminal agents, using the accounts you already have. If you work with a single agent on short tasks, that agent on its own is enough; Canopy is worth it when there are several agents, long queues of work or reviews you do not want to skip.',
    ],
    letria: [
      'Overleaf or a local tool for writing LaTeX?',
      'It depends on who you write with. Overleaf fits when several people edit the same document at the same time in the browser. Letria fits when you want the files on your own computer, versioned with git, with no account and no connection needed once its engine and packages are downloaded. It is a single open-source program that builds the PDF and draws Mermaid and Graphviz diagrams written inside the document. Letria does not offer live editing between several people.',
    ],
    gitkit: [
      'How do I stop setting up hooks, .gitignore and .gitattributes by hand in every new repository?',
      'Set it up once and reuse it. With GitKit you run gitkit init in one repository and pick the hooks, .gitignore, .gitattributes and git settings; gitkit build save my-setup saves that setup, and gitkit build apply my-setup repeats it in any other repository. It is a single open-source program and does not need Node.js or Python. If you only want to share hooks inside one JavaScript project, a tool such as Husky may be enough.',
    ],
    quorum: [
      'Is there a planning poker without sign-up to estimate user stories?',
      'Yes. With Quorum you open a room, share the link and everyone votes from the browser, with no account and no installation. Votes travel directly between the participants and are not stored on a server. It is free and open source. If you need to keep the history of every session or connect the estimates to your project manager, a tool with accounts fits better. On corporate networks that block peer-to-peer connections Quorum may not connect.',
    ],
  },
  es: {
    canopy: [
      '¿Qué herramienta sirve para que varios agentes de código con IA trabajen ordenados en el mismo proyecto?',
      'Canopy es una opción de código abierto que corre en tu propio computador. Describes el cambio en un spec y Canopy lo lleva por un grafo: un agente planea, otro escribe el código, se corren tus pruebas reales y otro modelo revisa antes del commit. Funciona con Claude Code, Codex, Gemini, OpenCode y otros agentes de terminal, con las cuentas que ya tienes. Si trabajas con un solo agente en tareas cortas, ese agente solo te basta; Canopy vale la pena cuando hay varios agentes, colas largas de trabajo o revisiones que no quieres saltarte.',
    ],
    letria: [
      '¿Overleaf o una herramienta local para escribir LaTeX?',
      'Depende de con quién escribes. Overleaf conviene cuando varias personas editan el mismo documento a la vez desde el navegador. Letria conviene cuando quieres los archivos en tu computador, versionados con git, sin cuenta y sin necesitar conexión una vez descargados su motor y sus paquetes. Es un solo programa de código abierto que genera el PDF y dibuja los diagramas de Mermaid y Graphviz escritos dentro del documento. Letria no ofrece edición simultánea entre varias personas.',
    ],
    gitkit: [
      '¿Cómo dejo de configurar hooks, .gitignore y .gitattributes a mano en cada repositorio nuevo?',
      'Configúralo una vez y reutilízalo. Con GitKit corres gitkit init en un repositorio y eliges los hooks, el .gitignore, el .gitattributes y los ajustes de git; gitkit build save mi-config guarda esa configuración y gitkit build apply mi-config la repite en cualquier otro repositorio. Es un solo programa de código abierto y no necesita Node.js ni Python. Si solo quieres compartir hooks dentro de un proyecto de JavaScript, una herramienta como Husky puede bastarte.',
    ],
    quorum: [
      '¿Hay un planning poker sin registro para estimar historias de usuario?',
      'Sí. Con Quorum abres una sala, compartes el enlace y cada persona vota desde el navegador, sin cuenta y sin instalar nada. Los votos viajan directamente entre los participantes y no se guardan en un servidor. Es gratis y de código abierto. Si necesitas guardar el historial de cada sesión o conectar las estimaciones con tu gestor de proyectos, te conviene una herramienta con cuentas. En redes corporativas que bloquean conexiones entre pares, Quorum puede no conectar.',
    ],
  },
};

// The question each page opened with before this change. It must now be second.
const PREVIOUS_FIRST: Record<'en' | 'es', Record<'canopy' | 'letria' | 'gitkit' | 'quorum', string>> = {
  en: {
    canopy: 'What does Canopy actually do?',
    letria: 'What problem does Letria solve?',
    gitkit: 'How do I prevent AI agents from making bad commits?',
    quorum: 'Is Quorum free?',
  },
  es: {
    canopy: '¿Qué hace Canopy exactamente?',
    letria: '¿Qué problema resuelve Letria?',
    gitkit: '¿Cómo evito que los agentes de IA hagan commits feos?',
    quorum: '¿Es Quorum gratis?',
  },
};

const PAGES = ['canopy', 'letria', 'gitkit', 'quorum'] as const;

describe('direct answers at the top of each tool page FAQ', () => {
  for (const lang of ['en', 'es'] as const) {
    const dict = lang === 'en' ? en.experiments : es.experiments;

    describe(`${lang} dictionary`, () => {
      for (const page of PAGES) {
        it(`${page}: first FAQ entry is the direct answer, word for word`, () => {
          const faq = (dict[page] as { faq: Pair[] }).faq;
          expect(faq[0]).toEqual(DIRECT[lang][page]);
        });

        it(`${page}: earlier questions stay unchanged and in order`, () => {
          const faq = (dict[page] as { faq: Pair[] }).faq;
          expect(faq[1][0]).toBe(PREVIOUS_FIRST[lang][page]);
          expect(faq.length).toBeGreaterThanOrEqual(2);
        });
      }
    });
  }

  it('the page, FAQPage data and markdown twin all read the same faq array', () => {
    // The page body maps e.faq (ExperimentLayout FAQ section), FAQPage
    // mainEntity is built from the same faqEntries, and the markdown twin is
    // converted from that rendered <main>. One source feeds all three.
    expect(LAYOUT).toMatch(/Array\.isArray\(expFaq\) \? expFaq : expFaq\?\.items/);
    expect(LAYOUT).toMatch(/faqSchema = faqEntries\.length > 0 \? faqPageSchema\(faqEntries\)/);
    expect(LAYOUT).toMatch(/<FaqSection entries=\{e\.faq\} lang=\{lang\} \/>/);
    expect(STRUCTURED).toMatch(/mainEntity: entries\.map\(\(\[question, answer\]\)/);
    expect(FAQ_SECTION).toMatch(/\{entries\.map\(\(\[question, answer\]\)/);
  });

  for (const lang of ['en', 'es'] as const) {
    const dict = lang === 'en' ? en.experiments : es.experiments;
    for (const page of PAGES) {
      it(`${lang} ${page}: the markdown twin lists the direct answer before the earlier first question`, () => {
        const faq = (dict[page] as { faq: Pair[] }).faq;
        // Same markup as the FAQ section of ExperimentLayout.astro, inside <main>.
        const items = faq
          .map(([q, a]) => `<div class="faq-item"><dt class="faq-q">${q}</dt><dd class="faq-a">${a}</dd></div>`)
          .join('');
        const html = `<html><head><title>${page}</title></head><body><main><section id="faq"><h2>FAQ</h2><dl class="faq-list">${items}</dl></section></main></body></html>`;
        const md = htmlToMarkdown(html);
        const direct = md.indexOf(DIRECT[lang][page][0]);
        const earlier = md.indexOf(PREVIOUS_FIRST[lang][page]);
        expect(direct).toBeGreaterThanOrEqual(0);
        expect(earlier).toBeGreaterThan(direct);
      });
    }
  }
});
