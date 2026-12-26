/**
 * The encyclopedia on the home: one entry per registry experiment, in EXP order,
 * archived entries linking to /archive, every entry with an etymology in both languages.
 * The entry list is checked as data (entryModels); the view is checked to render it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { experiments, byId, isArchived } from '../lib/experiments';
import { entryModels } from '../lib/experiment-entries';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const VIEW = readFileSync(resolve(__dirname, '../components/Encyclopedia.astro'), 'utf8');
const entries = entryModels((path) => path);

/** The pronunciation every entry shows right after its headword, slashes included. */
const IPA: Record<string, string> = {
  canopy: '/ˈkæn.ə.pi/',
  basamento: '/ba.saˈmen.to/',
  letria: '/leˈtɾi.a/',
  gitkit: '/ˈɡɪt.kɪt/',
  ghscaff: '/ˌdʒiː.eɪtʃ ˈskæf/',
  cadspec: '/ˈkæd.spɛk/',
  'astro-denoise': '/ˈæs.troʊ diːˈnɔɪz/',
  demostage: '/ˈdɛm.oʊ.steɪdʒ/',
  quorum: '/ˈkwɔː.rəm/',
  facetmedia: '/ˈfæs.ɪt ˈmiː.di.ə/',
};

/** GitKit's figurative sense, copied from the spec for both languages. */
const GITKIT_FIGURE = {
  en: 'A sugar-cane mill that presses the cane to the last drop: that is how GitKit gets everything out of git, with the hooks nobody sets up and the rules everybody forgets in place the same way in every repository.',
  es: 'Trapiche que exprime la caña hasta la última gota: así le saca GitKit a git todo el jugo, con los ganchos que nadie configura y las reglas que todos olvidan puestos igual en cada repositorio.',
};

type ExperimentCopy = { etymology?: string; figure?: string };
/** Read one experiment's copy from either dictionary without constraining its shape. */
const copyOf = (dict: unknown, id: string): ExperimentCopy | undefined =>
  (dict as { experiments: Record<string, ExperimentCopy> }).experiments[id];

describe('experiments encyclopedia entry list', () => {
  it('has one entry per registry experiment, in registry order', () => {
    expect(entries.map((e) => e.id)).toEqual(experiments.map((e) => e.id));
    expect(entries.length).toBe(experiments.length);
  });

  it('numbers the entries in EXP order and anchors them by lowercased number', () => {
    const anchors = entries.map((e) => e.anchor);
    expect(anchors).toEqual(experiments.map((e) => e.number.toLowerCase()));
    expect(anchors).toEqual([...anchors].sort());
  });

  it('links archived entries to the archive anchor and live ones to their page', () => {
    for (const entry of entries) {
      if (isArchived(experiments.find((e) => e.id === entry.id)!)) {
        expect(entry.archived).toBe(true);
        expect(entry.href).toBe(`/archive#${entry.anchor}`);
      } else {
        expect(entry.archived).toBe(false);
        expect(entry.href).toBe(`/${entry.id}`);
      }
    }
    // Production localizes with localizePath, which ends routes in `/`.
    expect(entryModels((path) => `${path}/`).find((e) => e.archived)?.href).toBe('/archive/#exp-005');
  });

  it('keeps the archive anchor literal when the page localizer adds a trailing slash', () => {
    const withSlash = entryModels((path) => `${path}/`);
    const archived = withSlash.find((e) => e.archived);
    expect(archived?.href).toBe('/archive/#exp-005');
    const esEntries = entryModels((path) => `/es${path}/`);
    expect(esEntries.find((e) => e.archived)?.href).toBe('/es/archive/#exp-005');
  });

  it('gives every entry an etymology in both languages', () => {
    for (const exp of experiments) {
      const enCopy = (en.experiments as Record<string, { etymology?: string }>)[exp.id];
      const esCopy = (es.experiments as Record<string, { etymology?: string }>)[exp.id];
      expect(enCopy?.etymology).toBeTruthy();
      expect(esCopy?.etymology).toBeTruthy();
    }
  });

  it('carries the four tier labels and a key without the archived mark in both languages', () => {
    for (const dict of [en, es]) {
      expect((dict.encyclopedia as { tabs?: unknown }).tabs).toBeUndefined();
      expect(dict.encyclopedia.tiers.flagship).toBeTruthy();
      expect(dict.encyclopedia.tiers.system).toBeTruthy();
      expect(dict.encyclopedia.tiers.research).toBeTruthy();
      expect(dict.encyclopedia.tiers.instrument).toBeTruthy();
      expect(dict.encyclopedia.key).toMatch(/§.*¶/);
      expect(dict.encyclopedia.key).not.toMatch(/†/);
      expect(dict.encyclopedia.archiveNote).toMatch(/EXP-005/);
      expect(dict.encyclopedia.use.version).toContain('{v}');
      expect(dict.encyclopedia.use.verify).toBeTruthy();
    }
  });

  it('names the four parts with one vocabulary under the volume title', () => {
    expect(en.encyclopedia.tome).toBe('Volume I · The lab’s experiments');
    expect(es.encyclopedia.tome).toBe('Volumen I · Los experimentos del laboratorio');
    expect(en.encyclopedia.tiers.flagship).toBe('Part I · Principal work');
    expect(en.encyclopedia.tiers.system).toBe('Part II · Systems');
    expect(en.encyclopedia.tiers.research).toBe('Part III · Research');
    expect(en.encyclopedia.tiers.instrument).toBe('Part IV · Workshop instruments');
    expect(es.encyclopedia.tiers.flagship).toBe('Parte I · Obra principal');
    expect(es.encyclopedia.tiers.system).toBe('Parte II · Sistemas');
    expect(es.encyclopedia.tiers.research).toBe('Parte III · Investigación');
    expect(es.encyclopedia.tiers.instrument).toBe('Parte IV · Instrumentos del taller');
  });

  it('never calls a section Appendix or Plate, and only the volume title carries Volume I', () => {
    for (const dict of [en, es]) {
      for (const tier of Object.values(dict.encyclopedia.tiers)) {
        expect(tier).not.toMatch(/Appendix|Apéndice|Plate|Lámina/);
      }
      const sections = Object.values(dict.encyclopedia.tiers);
      expect(sections.filter((s) => /Volume I|Volumen I|Tomo I/.test(s))).toHaveLength(0);
    }
  });

  it('describes live systems, research and instruments without claiming archived entries are listed', () => {
    for (const dict of [en, es]) {
      expect(dict.encyclopedia.intro).toBeTruthy();
      expect(dict.encyclopedia.intro).not.toMatch(/archiv/i);
    }
  });

  it('groups the live entries into the four homepage tiers', () => {
    const live = entryModels((path) => path, { includeArchived: false });
    const tierOf = (id: string) => live.find((e) => e.id === id)?.homeTier;
    expect(tierOf('canopy')).toBe('flagship');
    expect(tierOf('letria')).toBe('system');
    expect(tierOf('facetmedia')).toBe('system');
    expect(tierOf('demostage')).toBe('system');
    expect(tierOf('astro-denoise')).toBe('research');
    expect(tierOf('gitkit')).toBe('instrument');
    expect(tierOf('ghscaff')).toBe('instrument');
    expect(tierOf('quorum')).toBe('instrument');
    // cadSpec stays archived: excluded from the live listing and untiered.
    expect(live.find((e) => e.id === 'cadspec')).toBeUndefined();
    expect(entryModels((path) => path).find((e) => e.id === 'cadspec')?.homeTier).toBeUndefined();
  });

  it('renders every band with no tab filters and no hidden entries', () => {
    expect(VIEW).not.toContain('data-f=');
    expect(VIEW).not.toContain('DEFAULT_TAB');
    expect(VIEW).not.toContain('visibleInTab');
    expect(VIEW).not.toContain('hidden={!show}');
    expect(VIEW).not.toContain('aria-pressed');
    expect(VIEW).not.toMatch(/setAttribute\('hidden'/);
  });

  it('shows astro-denoise in the default homepage HTML with no click', () => {
    // The research band renders its entries unconditionally: no tab to press,
    // no hidden attribute to clear, just the tier filter on the entry models.
    expect(VIEW).toContain("const tiers = ['flagship', 'system', 'research', 'instrument']");
    expect(VIEW).toContain('byTier(tier)');
    expect(VIEW).toContain("research: '¶'");
    expect(VIEW).not.toContain('location.hash');
  });

  it('keeps cadspec off every live tier and links it to the archive instead', () => {
    expect(VIEW).not.toContain('cadspec');
    expect(VIEW).toContain("{enc.archiveNote}");
    expect(VIEW).toContain("localizePath('/archive', lang)");
  });
});

describe('experiments encyclopedia pronunciation and second sense', () => {
  it('gives every experiment the IPA value the entry renders', () => {
    expect(Object.keys(IPA).sort()).toEqual(experiments.map((e) => e.id).sort());
    for (const exp of experiments) expect(exp.ipa).toBe(IPA[exp.id]);
  });

  it('writes a figurative sense for every entry in both languages', () => {
    for (const exp of experiments) {
      expect(copyOf(en, exp.id)?.figure?.trim()).toBeTruthy();
      expect(copyOf(es, exp.id)?.figure?.trim()).toBeTruthy();
    }
    expect(copyOf(en, 'gitkit')?.figure).toBe(GITKIT_FIGURE.en);
    expect(copyOf(es, 'gitkit')?.figure).toBe(GITKIT_FIGURE.es);
  });

  it('renders the pronunciation right after the headword, as IPA, in every entry', () => {
    expect(VIEW).toContain('class="ipa"');
    expect(VIEW).toContain('lang="und-fonipa"');
    expect(VIEW).toContain('{exp.ipa}');
    // It sits between the headword and the status mark, inside the same heading.
    const hw = VIEW.match(/<h3 class="hw">.*?<\/h3>/);
    expect(hw).toBeTruthy();
    expect(hw![0]).toContain('<span class="ipa" lang="und-fonipa">{exp.ipa}</span>');
    expect(hw![0].indexOf('</b>')).toBeLessThan(hw![0].indexOf('class="ipa"'));
    expect(hw![0].indexOf('class="ipa"')).toBeLessThan(hw![0].indexOf('class="mark"'));
  });

  it('renders the figurative sense as the second sense under every definition', () => {
    // Every tier renders one inline entry article carrying the numbered
    // definition (tagline as sense 1) plus the figurative sense right below it.
    const articles = VIEW.match(/<article class=\{`enc-entry tier-\$\{tier\}`\}[\s\S]*?<\/article>/);
    expect(articles).toBeTruthy();
    const block = articles![0];
    expect(block).toContain('{enc.definitionNumber}');
    expect(block).toContain('{ec.tagline}');
    expect(block).toContain('<p class="def fig">');
    expect(block).toContain('{enc.definitionNumber2}');
    expect(block).toContain('{enc.figLabel}');
    expect(block).toContain('{ec.figure}');
    expect(block.indexOf('{ec.tagline}')).toBeLessThan(block.indexOf('<p class="def fig">'));
    // The second sense stays set smaller and dimmer as a secondary line.
    expect(VIEW).toContain('.def.fig { font-size: 0.92em; color: var(--bench-line-soft); margin-top: 0.15rem; }');
  });

  it('labels the second sense the same way in both languages', () => {
    for (const dict of [en, es]) {
      expect(dict.encyclopedia.definitionNumber2).toBe('2.');
      expect(dict.encyclopedia.figLabel).toBe('fig.');
    }
  });
});

describe('experiments encyclopedia view', () => {
  it('renders the bands by mapping over entryModels, not a hand-written list', () => {
    expect(VIEW).toContain('entryModels(');
    expect(VIEW).toContain("const tiers = ['flagship', 'system', 'research', 'instrument']");
    expect(VIEW).toContain('{tiers.map((tier, ti)');
    expect(VIEW).toContain('{list.map((entry)');
    expect(VIEW).toContain('byTier(tier)');
  });

  it('gives every tier the same entry article with anchor, experiment and tier ids', () => {
    // One inline article shape across Parts I–IV, so no tier can drop a field.
    expect(VIEW).toContain('<article class={`enc-entry tier-${tier}`} id={entry.anchor} data-exp={entry.id} data-tier={tier}');
    expect(VIEW).not.toContain('<article class="mono-plate"');
    expect(VIEW).not.toContain('<article class="card"');
    expect(VIEW).not.toContain('<article class="feature"');
    expect(VIEW).not.toContain('<li class="row"');
  });

  it('separates the four bands with breathing room and fleurons, never tabs', () => {
    expect(VIEW).not.toContain('<hr class="rule" />');
    // One separator template rendered after every band but the last: four
    // tiers in the array, three fleurons on the page.
    expect(VIEW).toContain("const tiers = ['flagship', 'system', 'research', 'instrument']");
    expect(VIEW).toContain('{ti < 3 && (');
    expect(VIEW).toContain('<div class="tier-sep" aria-hidden="true"><span>⁂</span></div>');
    expect(VIEW).toMatch(/\.tier-sep \{[^}]*margin: 34px 0;/);
    expect(VIEW).not.toContain('<nav class="thumbs"');
  });
});

describe('experiments encyclopedia rules', () => {
  it('frames the bands with the double rule and leaves the body top bare', () => {
    expect(VIEW).not.toMatch(/\.enc \{[^}]*border-top/);
    expect(VIEW).toMatch(/\.bands \{[^}]*border-top: 3px double var\(--bench-line\);/);
  });
});

describe('experiments encyclopedia plate', () => {
  it('gives every entry a static theme-aware Machine engraving, research stays calm', () => {
    expect(VIEW).toContain('<Machine');
    expect(VIEW).toContain('ink="theme"');
    // The plates are the large engravings, sized by --plate-h.
    expect(VIEW).toContain('height="var(--plate-h)"');
    // The Canopy plate is the transparent theme-aware engraving: no raster
    // clip with a baked background, so it follows the circadian day/night ink.
    expect(VIEW).not.toContain('<video class="plate-motion"');
    expect(VIEW).not.toContain('canopy.mp4');
    expect(VIEW).not.toContain('canopy.webp');
    expect(VIEW).not.toContain('prefers-reduced-motion: reduce');
    expect(VIEW).not.toContain('<noscript>');
    expect(VIEW).not.toContain('IntersectionObserver');
  });

  it('sits every plate inside the entry link with an open-the-entry label', () => {
    const fig = VIEW.match(/<div class="enc-fig">[\s\S]*?<\/div>/);
    expect(fig).toBeTruthy();
    const block = fig![0];
    const anchor = block.indexOf('<a class="plate-link" href={entry.href}');
    const machine = block.indexOf('<Machine');
    const close = block.indexOf('</a>');
    expect(anchor).toBeGreaterThan(-1);
    // The engraving sits inside the anchor.
    expect(machine).toBeGreaterThan(anchor);
    expect(close).toBeGreaterThan(machine);
    expect(block).toContain("aria-label={enc.use.open.replace('{name}', exp.name)}");
    // The accessible name interpolates the entry name in both languages.
    expect(en.encyclopedia.use.open).toBe('Open {name}');
    expect(es.encyclopedia.use.open).toBe('Abrir {name}');
  });

  it('lays the entry out as a left-engraving plate with no essence accents', () => {
    expect(VIEW).toMatch(
      /\.tier-flagship \{[^}]*grid-template-columns: minmax\(16rem, 22rem\) minmax\(0, 38rem\);/,
    );
    // The engraving sits left of the text: fig before body in the same article.
    const plate = VIEW.match(/<article class=\{`enc-entry tier-\$\{tier\}`\}[\s\S]*?<\/article>/)!;
    expect(plate[0].indexOf('class="enc-fig"')).toBeLessThan(plate[0].indexOf('class="enc-body"'));
    // No chromatic tokens anywhere in the view.
    expect(VIEW).not.toContain('--canopy');
    expect(VIEW).not.toContain('--tier-essence');
    expect(VIEW).not.toContain('essenceHex');
    expect(VIEW).not.toMatch(/border-top: 3px solid/);
    expect(byId('canopy').essenceHex).toBe('#00a9a0');
  });

  it('renders every tier entry as a full numbered dictionary definition', () => {
    const plate = VIEW.match(/<article class=\{`enc-entry tier-\$\{tier\}`\}[\s\S]*?<\/article>/)!;
    // Headword with small caps, pronunciation, status mark, EXP code + status.
    expect(plate[0]).toContain('<b>{exp.name}</b>');
    expect(plate[0]).toContain('{exp.ipa}');
    expect(plate[0]).toContain('class="mark"');
    expect(plate[0]).toContain('{metaOf(entry)}');
    // Sense 1 with etymology, sense 2 introduced by fig.
    expect(plate[0]).toContain('<span class="ety" set:html={ec.etymology} />');
    expect(plate[0]).toContain('{enc.definitionNumber}');
    expect(plate[0]).toContain('{ec.tagline}');
    expect(plate[0]).toContain('{enc.definitionNumber2}');
    expect(plate[0]).toContain('{enc.figLabel}');
    expect(plate[0]).toContain('{ec.figure}');
    // Machine illustration, install row and both links.
    expect(plate[0]).toContain('<Machine');
    expect(plate[0]).toContain('{installCmd}');
    expect(plate[0]).toContain('<a href={entry.href}>{enc.use.plate}</a>');
    expect(plate[0]).toContain('{enc.use.repo}');
  });

  it('carries hierarchy by scale: Part I largest, Parts II–III medium, Part IV marginal', () => {
    expect(VIEW).toMatch(/\.tier-flagship \{[^}]*--plate-h: clamp\(220px, 24vw, 310px\);/);
    expect(VIEW).toMatch(
      /\.tier-system, \.tier-research \{[^}]*--plate-h: clamp\(150px, 13vw, 190px\);/,
    );
    expect(VIEW).toMatch(/\.tier-instrument \{[^}]*--plate-h: clamp\(88px, 8vw, 112px\);/);
    // Plate heights shrink down the parts: 220 > 150 > 88, 310 > 190 > 112.
    const clamps = [...VIEW.matchAll(/--plate-h: clamp\((\d+)px,[^,]+,\s*(\d+)px\)/g)].map(
      ([, min, max]) => [Number(min), Number(max)],
    );
    expect(clamps).toEqual([[220, 310], [150, 190], [88, 112]]);
    // Text columns narrow with rank: Part I widest at 68ch, the rest at 60ch.
    expect(VIEW).toContain('.tier-flagship .def { max-width: 68ch; }');
    expect(VIEW).toContain('font-size: 18px; line-height: 1.55; max-width: 60ch');
  });

  it('keeps Parts II–IV as full entries with no cards, features or ledger rows', () => {
    expect(VIEW).not.toContain('.cards');
    expect(VIEW).not.toContain('.card');
    expect(VIEW).not.toContain('.feature');
    expect(VIEW).not.toContain('.ledger');
    expect(VIEW).not.toContain('class="row');
    expect(VIEW).not.toContain('row-desc');
    expect(VIEW).not.toContain('row-num');
    expect(VIEW).not.toContain('essence');
  });

  it('marks the research entry with ¶ and keeps its full fields', () => {
    expect(VIEW).toContain("research: '¶'");
    expect(byId('astro-denoise').essenceHex).toBe('#a78bfa');
  });

  it('keeps the archive line and the legend of status marks below Part IV', () => {
    expect(VIEW).toContain('<p class="enc-archive">');
    expect(VIEW).toContain("{enc.archiveNote}");
    expect(VIEW).toContain("localizePath('/archive', lang)");
    expect(VIEW).toContain('<p class="enc-key"');
    expect(VIEW).toContain('{enc.key');
  });

  it('carries no .entry hooks, so no global board rule can pin these bands', () => {
    // status.astro ships global `.entry` board styles; this view uses its own
    // enc-entry/enc-fig/enc-body classes, so none of them can leak in.
    expect(VIEW).not.toContain('.entry');
    expect(VIEW).not.toContain('num-frame');
  });

  it('stacks every entry at phone width with the illustration above its text', () => {
    // The entries must actually collapse to one column, not merely exist.
    expect(VIEW).toMatch(
      /@media \(max-width: 40rem\) \{\s*\.enc-entry \{ grid-template-columns: minmax\(0, 1fr\); gap: 14px; \}/,
    );
    expect(VIEW).toContain('.chip { white-space: nowrap; overflow-x: auto; overflow-wrap: normal; }');
  });
});

describe('experiments encyclopedia links under each entry', () => {
  it('renders a flagship links block holding the plate link then the repo link', () => {
    const blocks = VIEW.match(/<p class="links">[\s\S]*?<\/p>/);
    expect(blocks).toBeTruthy();
    const block = blocks![0];
    expect(block).toContain('href={entry.href}');
    expect(block).toContain('{enc.use.plate}');
    // Plate first, repo second.
    expect(block.indexOf('entry.href')).toBeLessThan(block.indexOf('href={exp.github}'));
    expect(block).toMatch(/href=\{exp\.github\}.*target="_blank".*rel="noopener noreferrer"/s);
    expect(block).toContain('enc.use.repo');
    expect(block).toContain('aria-hidden="true"');
  });

  it('keeps the install chip in its own install row, out of the links row', () => {
    const installBlock = VIEW.match(/<p class="install">[\s\S]*?<\/p>/);
    expect(installBlock).toBeTruthy();
    expect(installBlock![0]).toContain('{installCmd}');
    const linksBlock = VIEW.match(/<p class="links">[\s\S]*?<\/p>/)!;
    expect(linksBlock[0]).not.toContain('entry.install');
    // The verify link points at the tool's installation notes.
    expect(installBlock![0]).toContain('{enc.use.verify}');
    expect(installBlock![0]).toContain('href={exp.docsInstall}');
  });

  it('labels the entry link Learn more in both languages', () => {
    expect(en.encyclopedia.use.plate).toBe('Learn more →');
    expect(es.encyclopedia.use.plate).toBe('Saber más →');
    // The flagship links row renders that value as its first link.
    expect(VIEW).toContain('<a href={entry.href}>{enc.use.plate}</a>');
  });

  it('makes the entry name a link to the same entry', () => {
    const hw = VIEW.match(/<h3 class="hw">.*?<\/h3>/);
    expect(hw).toBeTruthy();
    const link = hw![0].match(
      /<h3 class="hw"><a class="hw-link" href=\{entry\.href\}>([\s\S]*?)<\/a><\/h3>/,
    );
    expect(link).toBeTruthy();
    expect(link![1]).toContain('<b>{exp.name}</b>');
    // The headword keeps its inner order: name, IPA, status mark.
    expect(link![1].indexOf('</b>')).toBeLessThan(link![1].indexOf('class="ipa"'));
    expect(link![1].indexOf('class="ipa"')).toBeLessThan(link![1].indexOf('class="mark"'));
  });

  it('gives every entry a github URL, archived entries included', () => {
    for (const e of entries) {
      expect(byId(e.id).github).toMatch(/^https:\/\/github\.com\/UniverLab\//);
    }
    expect(byId('cadspec').github).toMatch(/^https:\/\/github\.com\/UniverLab\//);
  });

  it('labels the repository link in both languages', () => {
    expect(en.encyclopedia.use.repo).toBe('Repository ↗');
    expect(es.encyclopedia.use.repo).toBe('Repositorio ↗');
  });
});

