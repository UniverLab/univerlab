/**
 * Tests for the home — the frontispiece, the encyclopedia's anchor (#encyclopedia)
 * and the hero's link into it. The projection room is gone, so nothing here
 * describes the lantern.
 *
 * Astro components are not renderable in Jest, so these read the source files
 * as text (hero-scale.test.ts style).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const SRC = resolve(__dirname, '..');
const HOME = readFileSync(resolve(SRC, 'views', 'Home.astro'), 'utf8');
const HOME_CHROME = readFileSync(resolve(SRC, 'scripts', 'home-chrome.ts'), 'utf8');
const FONDOS_INDEX = readFileSync(resolve(SRC, 'scripts', 'fondos', 'index.ts'), 'utf8');
const LIVE_BG = readFileSync(resolve(SRC, 'components', 'LiveBackground.astro'), 'utf8');
const GLOBAL = readFileSync(resolve(SRC, 'styles', 'global.css'), 'utf8');

describe('Home — the old card grid is gone', () => {
  it('drops the hero LabSystem figure and the background runner', () => {
    expect(HOME).not.toContain('LabSystem');
    expect(HOME).not.toContain('startBackground');
    expect(HOME).not.toContain('motifOf');
    expect(HOME).not.toContain('archivedExperiments');
  });

  it('drops the experiment card grid and its windows', () => {
    expect(HOME).not.toContain('card-bg-canvas');
    expect(HOME).not.toContain('data-flip-surface');
    expect(HOME).not.toMatch(/class="card"/);
    expect(HOME).not.toMatch(/class="grid"/);
  });
});

describe('Home — frontispiece', () => {
  it('opens with the engraved frontispiece and the lab name as the h1', () => {
    expect(HOME).toMatch(/<header class="frontis">[\s\S]*?<h1[^>]*>UniverLab<\/h1>/);
    expect(HOME).toMatch(/class="fr-rule"/);
    expect(HOME).toMatch(/class="fr-rule thin"/);
    expect(HOME).toContain('{t.home.frontis.sub}');
    expect(HOME).toContain('{t.home.hero.subtitle}');
  });

  it('inlines the engraved mark through ?raw so it takes currentColor', () => {
    expect(HOME).toMatch(/import logo from '\.\.\/\.\.\/public\/bench\/identidad\/logo-grabado\.svg\?raw'/);
    expect(HOME).toMatch(/class="fr-mark"[^>]*set:html=\{logo\}/);
  });

  it('engraves the imprint from the mission-time Sol', () => {
    expect(HOME).toContain("import { formatSolLabel } from '../lib/mission-time'");
    expect(HOME).toMatch(/formatSolLabel\(builtAt\.toISOString\(\)\)/);
    expect(HOME).toMatch(/id="imprint"/);
    expect(HOME).toContain('startHomeChrome');
    expect(HOME_CHROME).toMatch(/formatSolLabel\(now\.toISOString\(\)\)/);
  });

  it('labels the encyclopedia on the home', () => {
    expect(HOME).toContain('{t.encyclopedia.tome}');
    expect(HOME).toMatch(/class="plate-label"/);
  });
});

describe('Home — the encyclopedia anchor', () => {
  it('wraps the encyclopedia heading block in the element with id encyclopedia', () => {
    expect(HOME).toMatch(
      /<div id="encyclopedia" class="enc-open">\s*<p class="plate-label">\{t\.encyclopedia\.tome\}<\/p>\s*<p class="enc-intro">\{t\.encyclopedia\.intro\}<\/p>\s*<\/div>\s*<Encyclopedia \/>/,
    );
  });

  it('keeps the anchor block clear of the top edge on arrival', () => {
    expect(GLOBAL + HOME).toMatch(/\.enc-open \{[^}]*scroll-margin-top:\s*[^;]+;/);
  });

  it('drops the line that linked to the projection room under the encyclopedia', () => {
    expect(HOME).not.toContain('lantern-link');
    expect(HOME).not.toContain('lanternLink');
    expect(HOME).not.toContain('/experiments');
  });

  it('leads the hero button «See the tools I build» to #encyclopedia of its language', () => {
    expect(HOME).toContain("href={localizePath('/#encyclopedia', lang)}");
    expect(HOME).toContain('{t.home.hero.ctaExperiments}');
    expect(en.home.hero.ctaExperiments).toBe('See the tools I build →');
    expect(es.home.hero.ctaExperiments).toBe('Ver lo que construyo →');
  });
});

describe('Dictionaries — the projection room is out of both languages', () => {
  it('keeps no lantern or projection-room key in en or es', () => {
    for (const dict of [en, es]) {
      const json = JSON.stringify(dict);
      expect(json).not.toMatch(/projection room|sala de proyecci/i);
      expect(json).not.toContain('lanternRoom');
      expect(json).not.toContain('lanternLink');
      expect(json).not.toContain('"lantern"');
    }
  });

  it('keeps the frontispiece copy in both languages', () => {
    expect(en.home.frontis.sub).toBe('Open computational laboratory');
    expect(es.home.frontis.sub).toBe('Laboratorio computacional abierto');
  });

  it('names the 404 link to the encyclopedia in both languages', () => {
    expect(en.notFound.encyclopedia).toBe('The encyclopedia →');
    expect(es.notFound.encyclopedia).toBe('La enciclopedia →');
  });
});

describe('Home — separators', () => {
  it('draws the horizon once, after the about section', () => {
    expect((HOME.match(/sep horizon/g) ?? []).length).toBe(1);
    expect(HOME.indexOf('class="wrap sep horizon"')).toBeGreaterThan(
      HOME.indexOf('class="wrap section two-col about"'),
    );
    expect(HOME).toContain('SCI · CLI · BIO');
    expect(HOME).toContain('id="horizon-mask"');
    expect(HOME_CHROME).toMatch(/box\.width \+ 52/);
  });

  it('uses the asterism dinkus between the lower sections', () => {
    expect((HOME.match(/sep dinkus/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(HOME).toContain('<span>⁂</span>');
    expect(HOME).toMatch(/\.dinkus::before/);
  });

  it('does not repeat the hour ruler in the page', () => {
    expect(HOME).not.toContain('ruler');
  });
});

describe('Home — about the lab', () => {
  it('keeps the former h1 as the About the lab heading', () => {
    expect(HOME).toMatch(/class="wrap section two-col about"[\s\S]*?<h2>\{t\.home\.hero\.title\}<\/h2>/);
    expect(en.home.hero.title).toContain('Open source for the AI era');
  });
});

describe('Tool pages — live background', () => {
  it('loads each background lazily from one shared map', () => {
    for (const id of ['letria', 'canopy', 'gitkit', 'ghscaff', 'demostage', 'astro-denoise', 'quorum']) {
      expect(FONDOS_INDEX).toMatch(new RegExp(`['"]?${id}['"]?:\\s*\\(\\)\\s*=>\\s*import\\(`));
    }
    expect(LIVE_BG).toContain("from '../scripts/fondos/index'");
    expect(LIVE_BG).not.toMatch(/=>\s*import\(['"]\.\.\/scripts\/fondos\//);
  });

  it('starts the experiment background after first paint, never before', () => {
    // The fondo's script work and its data/images stay off the critical path:
    // the run waits for load and then an idle slot (or 5 s).
    expect(LIVE_BG).toContain('requestIdleCallback(run, { timeout: 5000 })');
    expect(LIVE_BG).toContain('setTimeout(run, 5000)');
    expect(LIVE_BG).toContain("window.addEventListener('load', later, { once: true })");
    expect(LIVE_BG).not.toMatch(/readyState.*run\(\)/);
  });
});
