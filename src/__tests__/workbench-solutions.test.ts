/**
 * The agentic solutions page (/workbench/solutions/): what the lab builds,
 * how the work goes from the first call to installation, what the client
 * receives and what it costs — in both languages, sold from the Workbench
 * card the way the audits page is.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const VIEW = readFileSync(resolve(__dirname, '../views/WorkbenchSolutions.astro'), 'utf8');
const CARD = readFileSync(resolve(__dirname, '../views/Workbench.astro'), 'utf8');
const ROUTE = readFileSync(resolve(__dirname, '../pages/workbench/solutions.astro'), 'utf8');
const ROUTE_ES = readFileSync(resolve(__dirname, '../pages/es/workbench/solutions.astro'), 'utf8');
const LLMS = readFileSync(resolve(__dirname, '../../public/llms.txt'), 'utf8');
const ASTRO = readFileSync(resolve(__dirname, '../../astro.config.mjs'), 'utf8');

describe('workbench-solutions', () => {
  it('both languages carry the same solutions keys with 6 kinds, 6 steps, 5 deliverables', () => {
    expect(Object.keys(en.workbench.solutions).sort()).toEqual(Object.keys(es.workbench.solutions).sort());
    for (const dict of [en.workbench.solutions, es.workbench.solutions]) {
      expect(dict.kinds.items).toHaveLength(6);
      for (const item of dict.kinds.items) expect(item).toHaveLength(2);
      expect(dict.how.steps).toHaveLength(6);
      for (const step of dict.how.steps) expect(step).toHaveLength(2);
      expect(dict.deliver.items).toHaveLength(5);
      for (const item of dict.deliver.items) expect(item).toHaveLength(2);
      expect(typeof dict.price.kicker).toBe('string');
      expect(typeof dict.price.text).toBe('string');
      expect(typeof dict.price.cop).toBe('string');
    }
  });

  it('the kinds name six business problems, never a framework, each with one short example', () => {
    expect(en.workbench.solutions.kinds.items.map(([t]) => t)).toEqual([
      'Orders and requests in one place',
      'Answers and bookings over WhatsApp',
      'Work that repeats every week',
      'Messages that never stop arriving',
      'What you already use, with artificial intelligence',
      'Answers from your documents',
    ]);
    expect(es.workbench.solutions.kinds.items.map(([t]) => t)).toEqual([
      'Pedidos y solicitudes en orden',
      'Respuestas y citas por WhatsApp',
      'Tareas que se repiten cada semana',
      'Mensajes que llegan sin parar',
      'Lo que ya usas, con inteligencia artificial',
      'Respuestas desde tus documentos',
    ]);
    for (const dict of [en.workbench.solutions, es.workbench.solutions]) {
      for (const [, b] of dict.kinds.items) {
        expect(b).toMatch(/ejemplo|For example/i);
      }
      expect(JSON.stringify(dict.kinds.items)).not.toMatch(/Canopy|LangGraph|framework/);
      expect(dict.kinds.note).toMatch(/Canopy[\s\S]*LangGraph/);
    }
    // The WhatsApp kind is the restaurant that takes bookings.
    expect(en.workbench.solutions.kinds.items[1][1]).toMatch(/restaurant.*booking/i);
    expect(es.workbench.solutions.kinds.items[1][1]).toMatch(/restaurante.*reserva/i);
    expect(en.workbench.solutions.lede).toContain('I build it with you');
    expect(es.workbench.solutions.lede).toContain('la construyo contigo');
  });

  it('the page opens with what the client receives', () => {
    expect(VIEW.indexOf('s.deliver.kicker')).toBeLessThan(VIEW.indexOf('s.kinds.kicker'));
    expect(VIEW.indexOf('s.kinds.kicker')).toBeLessThan(VIEW.indexOf('s.how.kicker'));
  });

  it('the build and train copy speaks in the first person singular', () => {
    expect(es.workbench.solutions.description).toContain('capacito a quien la va a operar');
    expect(en.workbench.solutions.description).toContain('train whoever will run it');
    expect(es.workbench.solutions.lede).toContain('Si una herramienta comercial te sirve, úsala');
    expect(en.workbench.solutions.lede).toContain('If a commercial tool works for you, use it');
    const esHow = es.workbench.solutions.how.steps.map(([, b]) => b).join(' ');
    const enHow = en.workbench.solutions.how.steps.map(([, b]) => b).join(' ');
    expect(esHow).toContain('Diseño el flujo');
    expect(esHow).toContain('Construyo la solución');
    expect(esHow).toContain('La instalo donde la vas a usar');
    expect(enHow).toContain('I design the flow');
    expect(enHow).toContain('I build the solution');
    expect(enHow).toContain('I install it where you will use it');
    const words = (JSON.stringify(es.workbench.solutions) + JSON.stringify(en.workbench.solutions)).toLowerCase().split(/[^\p{L}]+/u);
    for (const pronoun of ['we', 'us', 'our', 'ours']) {
      expect(words).not.toContain(pronoun);
    }
    expect(es.workbench.solutions.cardLink).toContain('Qué construyo y qué recibes');
    expect(en.workbench.solutions.cardLink).toContain('What I build and what you receive');
  });

  it('how the work goes: call, written scope, design, build, installation with support, optional follow-up', () => {
    expect(es.workbench.solutions.how.steps.map(([t]) => t)).toEqual([
      'Llamada gratis',
      'Alcance por escrito',
      'Diseño',
      'Construcción',
      'Instalación y soporte',
      'Seguimiento, si lo quieres',
    ]);
    expect(en.workbench.solutions.how.steps.map(([t]) => t)).toEqual([
      'Free call',
      'Scope in writing',
      'Design',
      'Build',
      'Installation and support',
      'Follow-up, if you want it',
    ]);
    expect(es.workbench.solutions.how.steps[4][1]).toMatch(/30 días de soporte/);
    expect(en.workbench.solutions.how.steps[4][1]).toMatch(/30 days of support/);
  });

  it('what you receive ends with 30 days of support counted from installation', () => {
    expect(es.workbench.solutions.deliver.items.map(([t]) => t)).toContain('30 días de soporte');
    expect(en.workbench.solutions.deliver.items.map(([t]) => t)).toContain('30 days of support');
    const esDeliver = es.workbench.solutions.deliver.items.map(([, b]) => b).join(' ');
    const enDeliver = en.workbench.solutions.deliver.items.map(([, b]) => b).join(' ');
    expect(esDeliver).toMatch(/contados desde la instalación/);
    expect(enDeliver).toMatch(/counted from installation/);
  });

  it('no ownership terms on the page: no repository, subscription, harness, token or cost word', () => {
    for (const json of [JSON.stringify(es.workbench.solutions), JSON.stringify(en.workbench.solutions)]) {
      expect(json).not.toMatch(/repositor|scripci|harness|token|cost/i);
    }
    const marketing = JSON.stringify([
      en.workbench.tags.items[1],
      es.workbench.tags.items[1],
      en.workbench.solutions,
      es.workbench.solutions,
    ]);
    expect(marketing).not.toMatch(/repositor|scripci|harness|token|cost/i);
    for (const json of [JSON.stringify(es.workbench.solutions), JSON.stringify(en.workbench.solutions)]) {
      expect(json.toLowerCase()).not.toContain('correo');
      expect(json.toLowerCase()).not.toContain('email');
    }
    expect(es.workbench.solutions.lede).toContain('la construyo contigo');
  });

  it('the price leads with USD 780 and keeps the peso line for Colombia', () => {
    expect(es.workbench.solutions.price.text).toContain('USD 780');
    expect(en.workbench.solutions.price.text).toContain('USD 780');
    expect(es.workbench.solutions.price.text).not.toContain('3.000.000 COP');
    expect(en.workbench.solutions.price.text).not.toContain('3,000,000');
    expect(es.workbench.solutions.price.cop).toContain('3.000.000 COP');
    expect(en.workbench.solutions.price.cop).toContain('3,000,000');
    expect(es.workbench.solutions.price.text).toMatch(/30 días de soporte/);
    expect(en.workbench.solutions.price.text).toMatch(/30 days of support/);
  });

  it('titles and descriptions fit the SEO limits', () => {
    for (const dict of [en.workbench.solutions, es.workbench.solutions]) {
      expect(dict.title.length).toBeGreaterThanOrEqual(30);
      expect(dict.title.length).toBeLessThanOrEqual(90);
      expect(dict.description.length).toBeGreaterThanOrEqual(120);
      expect(dict.description.length).toBeLessThanOrEqual(160);
    }
  });

  it('both routes render the solutions view with the plate and the watermark', () => {
    expect(ROUTE).toContain('WorkbenchSolutions');
    expect(ROUTE_ES).toContain('WorkbenchSolutions');
    expect(VIEW).toContain('<Machine id="agentic"');
    expect(VIEW).toContain('<Watermark kind="blueprint" />');
    expect(VIEW).toContain('bookTarget(lang)');
    expect(VIEW).toContain('{w.altCta}');
    expect(VIEW).toContain('wa.me/573053892323');
    expect(VIEW).toContain('encodeURIComponent(w.ctaMessage)');
    expect(VIEW).toContain('{w.close.head}');
    expect(VIEW).toContain('wbs-sticky');
    expect(VIEW).not.toContain('mailto:');
  });

  it('the page styles sit inside the layout, so the first frame paints styled', () => {
    expect(VIEW.indexOf('<style is:inline')).toBeGreaterThan(-1);
    expect(VIEW.indexOf('<style is:inline')).toBeLessThan(VIEW.indexOf('</BaseLayout>'));
  });

  it('below 48rem the poster comes first, centred, at the collaborators weight', () => {
    expect(VIEW).not.toContain('wbs-thumb');
    expect(VIEW.match(/<Machine id="agentic"/g)).toHaveLength(1);
    const phone = VIEW.slice(VIEW.indexOf('@media (max-width: 47.99rem)'));
    expect(phone).toContain('.wbs-figure { display: block; order: -1; --machine-h-phone: 260px; }');
  });

  it('long call-to-action buttons stay whole on narrow phones', () => {
    expect(VIEW).toContain('.wbs-btn { display: inline-block; max-width: 100%;');
    expect(VIEW).toContain('text-wrap: balance');
    expect(VIEW).toContain('.wbs-close p { margin: 0; max-width: 100%; min-width: 0; }');
    expect(VIEW).toContain('.wbs-sticky { display: flex; flex-wrap: wrap;');
    const altAt = VIEW.indexOf('.wbs-sticky .wbs-alt');
    expect(altAt).toBeGreaterThan(-1);
    expect(VIEW.slice(altAt, VIEW.indexOf('}', altAt))).not.toContain('nowrap');
  });

  it('the page is linked from the card, kept in the sitemap and listed in llms.txt', () => {
    expect(CARD).toContain("localizePath('/workbench/solutions', lang)");
    expect(LLMS).toContain('(https://univerlab.org/workbench/solutions/)');
    // The sitemap integration includes every built page except this explicit
    // list, so the page is listed unless it were added there.
    expect(ASTRO).not.toContain("'/workbench/solutions");
    expect(ASTRO).not.toContain("'/es/workbench/solutions");
  });
});
