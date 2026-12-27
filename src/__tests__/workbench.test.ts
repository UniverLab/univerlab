/**
 * The Workbench (/workbench/): the visitor's problem first, one free-call
 * button to WhatsApp, price tags, three steps, proof, policy and closing.
 * Bilingual copy, the blueprint watermark and the workbench plate.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { byId } from '../lib/experiments';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const VIEW = readFileSync(resolve(__dirname, '../views/Workbench.astro'), 'utf8');
const ROUTE = readFileSync(resolve(__dirname, '../pages/workbench.astro'), 'utf8');
const ROUTE_ES = readFileSync(resolve(__dirname, '../pages/es/workbench.astro'), 'utf8');
const FOOTER = readFileSync(resolve(__dirname, '../components/Footer.astro'), 'utf8');
const HOME = readFileSync(resolve(__dirname, '../views/Home.astro'), 'utf8');

describe('workbench', () => {
  it('both languages carry the same workbench keys', () => {
    expect(Object.keys(en.workbench).sort()).toEqual(Object.keys(es.workbench).sort());
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.tags.items).toHaveLength(3);
      for (const tag of dict.tags.items) expect(tag).toHaveLength(5);
      expect(dict.how.steps).toHaveLength(4);
      expect(dict.proof.items).toHaveLength(4);
      expect(dict.policy.items).toHaveLength(9);
      expect(dict.who.items).toHaveLength(3);
      expect(dict.principles.items).toHaveLength(3);
    }
  });

  it('the headline says a business can have its own tools', () => {
    expect(es.workbench.head).toContain('sus propias herramientas');
    expect(en.workbench.head).toContain('its own tools');
    expect(es.workbench.headEm).toBe('sus propias herramientas');
    expect(en.workbench.headEm).toBe('its own tools');
    expect(es.workbench.head).toContain(es.workbench.headEm);
    expect(en.workbench.head).toContain(en.workbench.headEm);
    expect(VIEW).toContain('<em>{w.headEm}</em>');
  });

  it('the headline no longer assumes the visitor already runs agents', () => {
    for (const dict of [es.workbench, en.workbench]) {
      const hero = `${dict.head} ${dict.intro}`;
      expect(hero).not.toContain('failing in silence');
      expect(hero).not.toContain('fallan en silencio');
      expect(hero).not.toContain('fallar en silencio');
    }
  });

  it('the lede names the solo lab, the software factory and the procedure the client keeps', () => {
    expect(en.workbench.intro).toContain('This lab is me');
    expect(es.workbench.intro).toContain('Este laboratorio soy yo');
    expect(en.workbench.intro).toContain('I leave you a software factory');
    expect(es.workbench.intro).toContain('te dejo montada y afinada una fábrica de software');
    expect(en.workbench.intro).toContain('the procedure to improve it, change it and add to it');
    expect(es.workbench.intro).toContain('el procedimiento para mejorarla, cambiarla y agregarle cosas');
    expect(VIEW).toContain('{w.intro}');
  });

  it('the headline needs no development team and the lede builds in the first person', () => {
    expect(es.workbench.head).toContain('sin contratar un equipo de desarrollo');
    expect(es.workbench.intro).toContain('la construyo contigo');
    expect(en.workbench.head).toContain('without hiring a development team');
    expect(en.workbench.intro).toContain('I build the first application with you');
  });

  it('the primary button books the free call, with a shorter phone label', () => {
    expect(es.workbench.cta).toContain('Agenda la conversación gratis');
    expect(en.workbench.cta).toContain('Book the free 15-minute call');
    expect(es.workbench.ctaShort).toBe('Conversación gratis · 15 min →');
    expect(en.workbench.ctaShort).toBe('Free call · 15 min →');
    expect(en.workbench.ctaShort.length).toBeLessThan(en.workbench.cta.length);
    expect(VIEW).toContain('{w.ctaShort}');
    expect(VIEW).toContain('{w.ctaNote}');
    expect(VIEW).toContain('bookTarget(lang)');
    expect(VIEW).toContain('{w.altCta}');
    expect(VIEW).toContain('https://wa.me/573053892323');
    expect(VIEW).toContain('encodeURIComponent(w.ctaMessage)');
  });

  it('the needs section names concrete situations before the service cards', () => {
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.needs.title.length).toBeGreaterThan(0);
      expect(dict.needs.intro.length).toBeGreaterThan(0);
      expect(dict.needs.items).toHaveLength(4);
      for (const item of dict.needs.items) expect(item).toHaveLength(2);
    }
    expect(es.workbench.needs.title).toContain('Qué te gustaría mejorar');
    expect(en.workbench.needs.title).toContain('What would you like to improve');
    expect(VIEW.indexOf('{w.needs.title}')).toBeLessThan(VIEW.indexOf('<section class="wb-tags"'));
    expect(VIEW).toContain('{w.needs.intro}');
  });

  it('no booking path by email survives on the page or in the copy', () => {
    // The moved booking section keeps its own no-JS email fallback, so the
    // guard scopes to the rest of the view.
    const bookStart = VIEW.indexOf('<section class="book"');
    expect(bookStart).toBeGreaterThan(-1);
    const rest = VIEW.slice(0, bookStart) + VIEW.slice(VIEW.indexOf('</section>', bookStart));
    expect(rest).not.toContain('mailto:');
    expect(VIEW).not.toContain('hola@univerlab.org');
    // The audits copy names the reader emails of the private delivery page,
    // which is not a booking path: scope the correo/email guard to the rest.
    const { audits: _esAudits, ...esRest } = es.workbench;
    const { audits: _enAudits, ...enRest } = en.workbench;
    const esJson = JSON.stringify(esRest);
    const enJson = JSON.stringify(enRest);
    expect(JSON.stringify(es.workbench)).not.toContain('mailto:');
    expect(JSON.stringify(en.workbench)).not.toContain('mailto:');
    expect(esJson.toLowerCase()).not.toContain('correo');
    expect(enJson.toLowerCase()).not.toContain('email');
    expect(VIEW).not.toContain('O por correo');
    expect(VIEW).not.toContain('Or by email');
  });

  it('the three price tags lead with US dollars and keep pesos for Colombia', () => {
    expect(en.workbench.tags.items[0][1]).toContain('USD 45');
    expect(en.workbench.tags.items[0][1]).not.toContain('Free');
    expect(es.workbench.tags.items[0][1]).toContain('USD 45');
    expect(es.workbench.tags.items[0][2]).toContain('En Colombia');
    expect(es.workbench.tags.items[0][2]).toContain('150.000 COP');
    expect(en.workbench.tags.items[0][2]).toContain('COP 150,000');
    expect(en.workbench.tags.items[1][1]).toContain('USD 780');
    expect(es.workbench.tags.items[1][1]).toContain('USD 780');
    expect(es.workbench.tags.items[1][2]).toContain('En Colombia');
    expect(es.workbench.tags.items[1][2]).toContain('3.000.000 COP');
    expect(en.workbench.tags.items[1][2]).toContain('COP 3,000,000');
    expect(en.workbench.tags.items[2][1]).toContain('USD 400');
    expect(es.workbench.tags.items[2][1]).toContain('USD 400');
    expect(es.workbench.tags.items[2][2]).toContain('En Colombia');
    expect(es.workbench.tags.items[2][2]).toContain('1.500.000 COP');
    expect(en.workbench.tags.items[2][2]).toContain('COP 1,500,000');
    expect(en.workbench.tags.items[0][3]).toContain('technically viable');
    expect(es.workbench.tags.items[0][3]).toContain('técnicamente viable');
    expect(en.workbench.tags.items[0][3]).toContain('I already built, used and broke');
    expect(es.workbench.tags.items[0][3]).toContain('construí, usé y rompí');
    expect(en.workbench.tags.items[1][3]).toContain('I build the first application with you');
    expect(es.workbench.tags.items[1][3]).toContain('Construyo contigo la primera aplicación');
    expect(en.workbench.tags.items[1][3]).toContain('WhatsApp');
    expect(es.workbench.tags.items[1][3]).toContain('WhatsApp');
    expect(en.workbench.tags.items[1][3]).toContain('30 days of support counted from installation');
    expect(es.workbench.tags.items[1][3]).toContain('30 días de soporte contados desde la instalación');
    expect(en.workbench.tags.items[2][3]).toContain('opportunities for improvement');
    expect(es.workbench.tags.items[2][3]).toContain('oportunidades de mejora');
    expect(en.workbench.tags.items[2][3]).toContain('reproducible evidence');
    expect(es.workbench.tags.items[2][3]).toContain('evidencia reproducible');
    expect(en.workbench.tags.items[2][3]).toContain('The scope is agreed in writing');
    expect(es.workbench.tags.items[2][3]).toContain('El alcance queda por escrito');
    expect(en.workbench.tags.items.map(([t]) => t)).toEqual(['Consultation', 'Your software factory', 'Audit']);
    expect(es.workbench.tags.items.map(([t]) => t)).toEqual(['Consulta', 'Tu fábrica de software', 'Auditoría']);
    expect(en.workbench.tags.items.map(([, , , , s]) => s)).toEqual(['I work through your case with you', 'I build what you need', 'I review what you have']);
    expect(es.workbench.tags.items.map(([, , , , s]) => s)).toEqual(['Analizo tu caso contigo', 'Construyo lo que necesitas', 'Reviso lo que ya tienes']);
    expect(en.workbench.tags.items[1][3]).toContain('I build the first application with you');
    expect(es.workbench.tags.items[1][3]).toContain('Construyo contigo la primera aplicación');
    // The ownership terms left the card: no repository, subscription,
    // harness, token or cost word survives on the agentic card.
    expect(en.workbench.tags.items[1][3]).not.toMatch(/repositor|scripci|harness|token|cost/i);
    expect(es.workbench.tags.items[1][3]).not.toMatch(/repositor|scripci|harness|token|cost/i);
    // The kinds moved to the solutions page, not the card body.
    expect(en.workbench.solutions.kinds.items.map(([t]) => t)).toContain('Work that repeats every week');
    expect(en.workbench.solutions.kinds.items.map(([t]) => t)).toContain('Answers and bookings over WhatsApp');
    expect(es.workbench.solutions.kinds.items.map(([t]) => t)).toContain('Tareas que se repiten cada semana');
    expect(es.workbench.solutions.kinds.items.map(([t]) => t)).toContain('Respuestas y citas por WhatsApp');
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.tags.items.map((t) => t.join(' ')).join(' ').toLowerCase()).not.toContain('abroad');
    }
    expect(en.workbench.tags.items.map((t) => t.join(' ')).join(' ')).not.toContain('exterior');
    expect(es.workbench.tags.items.map((t) => t.join(' ')).join(' ')).not.toContain('exterior');
  });

  it('the redundant first-call card is gone; its copy lives on as the free call', () => {
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.tags.items.map(([t]) => t)).not.toContain('First call');
      expect(dict.tags.items.map(([t]) => t)).not.toContain('Primera llamada');
      expect(Object.keys(dict.freeCall).sort()).toEqual(['cond', 'figure']);
    }
    expect(en.workbench.freeCall.figure).toBe('Free');
    expect(es.workbench.freeCall.figure).toBe('Gratis');
    expect(en.workbench.freeCall.cond).toContain('whether the Workbench is the right place for it');
    expect(es.workbench.freeCall.cond).toContain('si el Banco de trabajo es el lugar indicado');
  });

  it('the service cards name the visitor move and keep the support terms on their own page', () => {
    const bodies: Array<[string, string]> = [
      [en.workbench.tags.items[0][3], 'technically viable'],
      [es.workbench.tags.items[0][3], 'técnicamente viable'],
      [en.workbench.tags.items[1][3], 'the software factory to keep improving it'],
      [es.workbench.tags.items[1][3], 'la fábrica de software para seguir mejorándola'],
    ];
    for (const [body, support] of bodies) {
      expect(body).toContain(support);
    }
  });

  it('the three audiences come in order: businesses, agent teams, open research', () => {
    expect(en.workbench.who.items.map(([t]) => t)).toEqual([
      'Businesses and entrepreneurs',
      'Teams that already run agents',
      'Research and open projects',
    ]);
    expect(es.workbench.who.items.map(([t]) => t)).toEqual([
      'Negocios y emprendedores',
      'Equipos que ya usan agentes',
      'Investigación y proyectos abiertos',
    ]);
    expect(es.workbench.who.items[0][1]).toContain('WhatsApp');
    expect(en.workbench.who.items[1][1]).toContain('stop failing in silence');
    expect(es.workbench.who.items[1][1]).toContain('dejen de fallar en silencio');
  });

  it('the closing band names the Banco de trabajo in Spanish', () => {
    expect(es.workbench.close.head).toContain('Banco de trabajo');
    expect(es.workbench.close.head).not.toContain('en Workbench');
  });

  it('the agentic card lists the five kinds of solution and links its page', () => {
    expect(VIEW).toContain('wb-kinds');
    expect(VIEW).toContain('w.solutions.kinds');
    expect(VIEW).toContain('wb-card-link');
    expect(VIEW).toContain('{w.solutions.cardLink}');
    expect(VIEW).toContain("localizePath('/workbench/solutions', lang)");
    expect(VIEW).toContain('i === 1');
  });

  it('the peso line renders as a smaller Spanish-only note', () => {
    expect(VIEW).toContain('wb-price-cop');
    expect(VIEW).toContain("lang === 'es' && note");
    expect(VIEW).toContain('{note}');
    expect(VIEW).toContain('.wb-price-cop');
  });

  it('each card shows its friendly subtitle under the title', () => {
    expect(VIEW).toContain('<p class="wb-sub">{sub}</p>');
    expect(VIEW).toContain('.wb-tag .wb-sub');
  });

  it('the process reads as understand first, then decide, in four steps', () => {
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.how.steps).toHaveLength(4);
    }
    expect(en.workbench.how.kicker).toContain('First I understand. Then you decide.');
    expect(es.workbench.how.kicker).toContain('Primero entiendo. Después decides.');
    expect(en.workbench.how.intro).toContain('technical specification');
    expect(es.workbench.how.intro).toContain('especificación técnica');
    expect(en.workbench.how.steps.map(([t]) => t)).toEqual(['Tell me', 'Explore', 'Propose', 'Build']);
    expect(es.workbench.how.steps.map(([t]) => t)).toEqual(['Cuéntame', 'Exploro', 'Propongo', 'Construyo']);
    expect(VIEW).toContain('{w.how.intro}');
  });

  it('the proof section links the four experiments with their taglines', () => {
    expect(en.workbench.proof.items).toEqual(['canopy', 'facetmedia', 'gitkit', 'letria']);
    expect(es.workbench.proof.items).toEqual(['canopy', 'facetmedia', 'gitkit', 'letria']);
    for (const id of en.workbench.proof.items) {
      expect(byId(id).name.length).toBeGreaterThan(0);
      for (const dict of [en, es]) {
        const tagline = (dict.experiments as Record<string, { tagline: string }>)[id].tagline;
        expect(tagline.length).toBeGreaterThan(0);
      }
    }
    expect(VIEW).toContain('w.proof.items');
    expect(VIEW).toContain('tagline');
  });

  it('the closing band funds the lab and names WhatsApp', () => {
    expect(es.workbench.close.head).toContain('financiar el laboratorio');
    expect(en.workbench.close.head).toContain('fund the lab');
    expect(es.workbench.close.cta).toContain('WhatsApp');
    expect(en.workbench.close.cta).toContain('WhatsApp');
    expect(en.workbench.close.phone).toContain('+57 305 389 2323');
    expect(VIEW).toContain('{w.close.head}');
    expect(VIEW).toContain('{w.close.cta}');
    expect(VIEW).toContain('{w.close.phone}');
    expect(VIEW).toContain('wb-sticky');
    expect(VIEW).toContain('{w.ctaShort}');
  });

  it('the page says the money pays for the lab', () => {
    expect(en.workbench.money.text).toContain('pays for the lab');
    expect(en.workbench.money.text).toContain('stay open');
  });

  it('titles and descriptions fit the SEO limits', () => {
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.title.length).toBeGreaterThanOrEqual(30);
      expect(dict.title.length).toBeLessThanOrEqual(90);
      expect(dict.description.length).toBeGreaterThanOrEqual(120);
      expect(dict.description.length).toBeLessThanOrEqual(160);
    }
  });

  it('both routes render the view with the plate and the watermark', () => {
    expect(ROUTE).toContain('Workbench');
    expect(ROUTE_ES).toContain('Workbench');
    expect(VIEW).toContain('<Machine id="workbench"');
    expect(VIEW).toContain('<Watermark kind="blueprint" />');
  });

  it('the footer links the workbench', () => {
    expect(FOOTER).toContain("localizePath('/workbench', lang)");
    expect(FOOTER).toContain('t.nav.workbench');
  });

  it('both languages carry the same cancellation policy', () => {
    expect(en.workbench.policy.items).toHaveLength(9);
    expect(es.workbench.policy.items).toHaveLength(9);
  });

  it('the policy states the 24-hour line, the no-show rule and the right of retraction', () => {
    expect(en.workbench.policy.items[0]).toContain('24 hours');
    expect(en.workbench.policy.items[0]).toContain('in full');
    expect(en.workbench.policy.items[2]).toContain('15 minutes');
    expect(en.workbench.policy.items[8]).toContain('Right of retraction');
    expect(en.workbench.policy.items[8]).toContain('5 business days');
    expect(en.workbench.policy.items[8]).not.toContain('Ley 1480');
    expect(en.workbench.policy.items[8]).toContain('unless the service has already started at your request');
    expect(es.workbench.policy.items[0]).toContain('24 horas');
    expect(es.workbench.policy.items[8]).toContain('Derecho de retracto');
    expect(es.workbench.policy.items[8]).toContain('5 días hábiles');
    expect(es.workbench.policy.items[8]).not.toContain('Ley 1480');
    expect(es.workbench.policy.items[8]).toContain('salvo que el servicio ya haya empezado a pedido tuyo');
  });

  it('below 48rem the poster comes first, centred, at the collaborators weight', () => {
    expect(VIEW).not.toContain('wb-thumb');
    expect(VIEW.match(/<Machine id="workbench"/g)).toHaveLength(1);
    const phone = VIEW.slice(VIEW.indexOf('@media (max-width: 47.99rem)'));
    expect(phone).toContain('.wb-figure { display: block; order: -1; --machine-h-phone: 260px; }');
  });

  it('three tags go three across on wide screens, one column below, never four plus none', () => {
    expect(VIEW).toContain('grid-template-columns: 1fr;');
    expect(VIEW).toContain('@media (min-width: 48rem) { .wb-tags { grid-template-columns: repeat(3, minmax(0, 1fr)); } }');
    expect(VIEW).not.toMatch(/repeat\(4,/);
  });

  it('phones stack the tags, never scroll', () => {
    expect(VIEW).not.toContain('overflow-x: auto');
    expect(VIEW).not.toMatch(/scroll-snap|grid-auto-columns|grid-auto-flow/);
  });

  it('no founding counter survives on the page and the narrow three-column cards keep their fit', () => {
    expect(VIEW).not.toContain('founding-left');
    expect(VIEW).not.toContain('wb-founding');
    expect(VIEW).not.toMatch(/\.wb-left/);
    expect(VIEW).toContain('@media (min-width: 48rem) { .wb-tag { padding-inline: 0.9rem; } .wb-tag .wb-price { font-size: 1.5rem; white-space: nowrap; } .wb-price-cop { font-size: 0.65rem; } }');
  });

  it('the fit rules come after the base rules they tighten, or the cascade drops them', () => {
    const fit = VIEW.indexOf('@media (min-width: 48rem) { .wb-tag { padding-inline: 0.9rem; }');
    expect(fit).toBeGreaterThan(-1);
    for (const base of ['.wb-tag { background: var(--bg-raise)', '.wb-tag .wb-price { font-family', '.wb-price-cop { font-family', '.wb-more { font-family']) {
      expect(VIEW.indexOf(base)).toBeGreaterThan(-1);
      expect(fit).toBeGreaterThan(VIEW.indexOf(base));
    }
  });

  it('the page opens with the two-door split and the consultation below the doors', () => {
    expect(VIEW).toContain('wb-doors');
    expect(VIEW).toContain('{w.doors.kicker}');
    expect(VIEW).toContain('{w.doors.business[0]}');
    expect(VIEW).toContain('{w.doors.technical[0]}');
    expect(VIEW).toContain("localizePath('/workbench/solutions', lang)");
    expect(VIEW).toContain("localizePath('/workbench/audits', lang)");
    expect(VIEW).toContain('{w.solutions.cardLink}');
    expect(VIEW).toContain('{w.audits.cardLink}');
    expect(es.workbench.doors.business[0]).toBe('Negocios y operaciones');
    expect(en.workbench.doors.business[0]).toBe('Business and operations');
    expect(es.workbench.doors.technical[0]).toBe('Equipos técnicos e ingeniería');
    expect(en.workbench.doors.technical[0]).toBe('Technical teams and engineering');
    // The business door speaks operations with no harness, graph or cosmic terms.
    expect(JSON.stringify(es.workbench.doors.business)).not.toMatch(/harness|grafo|canopy|cósmico/i);
    expect(JSON.stringify(en.workbench.doors.business)).not.toMatch(/harness|graph|canopy|cosmic/i);
    // The two doors render above the fold: hero, then doors, then the cards.
    expect(VIEW.indexOf('<section class="wb-doors"')).toBeLessThan(VIEW.indexOf('<section class="wb-tags"'));
    expect(VIEW.indexOf('</header>')).toBeLessThan(VIEW.indexOf('<section class="wb-doors"'));
    // The 1-on-1 consultation card sits below the two doors.
    expect(es.workbench.tags.items[0][1]).toContain('USD 45');
    expect(en.workbench.tags.items[0][1]).toContain('USD 45');
  });

  it('the machine-readable offers compose from the single price origin without drift', () => {
    expect(VIEW).toContain("key: 'audit'");
    expect(VIEW).toContain('workbenchServiceNode');
  });

  it('the workbench and booking copy speaks in the first person singular', () => {
    for (const dict of [en.workbench, es.workbench, en.book, es.book]) {
      const words = JSON.stringify(dict).toLowerCase().split(/[^\p{L}]+/u);
      for (const pronoun of ['we', 'us', 'our', 'ours']) {
        expect(words).not.toContain(pronoun);
      }
    }
    const esJson = JSON.stringify(es.workbench) + JSON.stringify(es.book);
    for (const plural of ['construimos', 'usamos', 'rompimos', 'exploramos', 'diseñamos', 'instalamos', 'identificamos', 'verificamos', 'documentamos', 'proponemos', 'implementamos', 'trabajamos', 'aprendemos', 'hacemos', 'ofrecemos', 'decidimos', 'entendemos', 'nuestr', 'quienes construy', 'te ayudamos', 'podemos ayudar', 'damos acceso']) {
      expect(esJson.toLowerCase()).not.toContain(plural);
    }
    expect(es.workbench.intro).toContain('la construyo contigo');
    expect(en.workbench.intro).toContain('I build the first application with you');
  });

  it('no bare Spanish "banco" survives in the workbench copy', () => {
    const copy = JSON.stringify(es.workbench);
    expect(copy).not.toMatch(/\bbanco\b(?!\s+de\s+trabajo)/i);
  });

  it('the phone bar reuses the dictionary note instead of a hardcoded brand word', () => {
    expect(VIEW).not.toContain('>WhatsApp<');
    expect(VIEW).toContain('{w.ctaNote}');
  });

  it('the view renders tags, steps, proof, policy and closing in order', () => {
    expect(VIEW.indexOf('wb-tags')).toBeLessThan(VIEW.indexOf('w.how.kicker'));
    expect(VIEW.indexOf('w.how.kicker')).toBeLessThan(VIEW.indexOf('w.proof.kicker'));
    expect(VIEW.indexOf('w.proof.kicker')).toBeLessThan(VIEW.indexOf('w.policy.summary'));
    expect(VIEW.indexOf('w.policy.summary')).toBeLessThan(VIEW.indexOf('w.close.head'));
  });

  it('both dictionaries carry the policy summary, link and terms title', () => {
    for (const dict of [en.workbench, es.workbench]) {
      expect(dict.policy.summary.length).toBeGreaterThan(0);
      expect(dict.policy.link.length).toBeGreaterThan(0);
      expect(dict.policy.terms.length).toBeGreaterThan(0);
    }
  });

  it('the summaries name the 24-hour rule and the 50/50 payment without fee surcharge', () => {
    expect(en.workbench.policy.summary).toContain('24');
    expect(en.workbench.policy.summary).toContain('50 %');
    expect(en.workbench.policy.summary).not.toMatch(/fees|commissions|comisiones|PayPal|transferencias/i);
    expect(en.workbench.policy.summary).not.toMatch(/Ley \d/);
    expect(es.workbench.policy.summary).toContain('24');
    expect(es.workbench.policy.summary).toContain('50 %');
    expect(es.workbench.policy.summary).not.toMatch(/fees|commissions|comisiones|PayPal|transferencias/i);
    expect(es.workbench.policy.summary).not.toMatch(/Ley \d/);
  });

  it('the home page carries a workbench strip linking the workbench', () => {
    for (const d of [en, es]) {
      expect(Object.keys((d as typeof en).home.workbench).sort()).toEqual(['kicker', 'link', 'text']);
      expect(d.home.workbench.kicker.length).toBeGreaterThan(0);
      expect(d.home.workbench.text.length).toBeGreaterThan(0);
      expect(d.home.workbench.link.length).toBeGreaterThan(0);
    }
    expect(HOME).toContain("localizePath('/workbench', lang)");
  });

  it('the view links the terms anchor instead of printing the full list', () => {
    expect(VIEW).toContain('#workbench-bookings');
    expect(VIEW).not.toContain('class="policy"');
  });

  it('the page styles sit inside the layout, so the first frame paints styled', () => {
    expect(VIEW.indexOf('<style is:inline')).toBeGreaterThan(-1);
    expect(VIEW.indexOf('<style is:inline')).toBeLessThan(VIEW.indexOf('</BaseLayout>'));
  });

  it('long call-to-action buttons stay whole on narrow phones', () => {
    expect(VIEW).toContain('.wb-btn { display: inline-block; max-width: 100%;');
    expect(VIEW).toContain('.book-btn { display: inline-block; max-width: 100%;');
    expect(VIEW).toContain('text-wrap: balance');
    expect(VIEW).toContain('.wb-close p { margin: 0; max-width: 100%; min-width: 0; }');
    expect(VIEW).toContain('.wb-sticky { display: flex; flex-wrap: wrap;');
    const altAt = VIEW.indexOf('.wb-sticky .wb-alt');
    expect(altAt).toBeGreaterThan(-1);
    expect(VIEW.slice(altAt, VIEW.indexOf('}', altAt))).not.toContain('nowrap');
  });
});
