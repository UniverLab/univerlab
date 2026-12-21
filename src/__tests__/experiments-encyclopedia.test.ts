/**
 * /experiments is the encyclopedia: one entry per registry experiment, in EXP order,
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
    expect(VIEW).toContain("byTier('research')");
    expect(VIEW).toContain('>¶</span>');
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

  it('renders the figurative sense as the second sense under the research definition', () => {
    // The research feature card carries the numbered definition (tagline as
    // sense 1) plus the figurative sense right below it.
    const feature = VIEW.match(/<article class="feature"[\s\S]*?<\/article>/);
    expect(feature).toBeTruthy();
    const block = feature![0];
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
    expect(VIEW).toContain("byTier('flagship')");
    expect(VIEW).toContain("byTier('system')");
    expect(VIEW).toContain("byTier('research')");
    expect(VIEW).toContain("byTier('instrument')");
  });

  it('gives each tier article its anchor id and experiment id', () => {
    expect(VIEW).toContain('<article class="mono-plate" id={entry.anchor} data-exp={entry.id}');
    expect(VIEW).toContain('<article class="card" id={entry.anchor} data-exp={entry.id}');
    expect(VIEW).toContain('<article class="feature" id={entry.anchor} data-exp={entry.id}');
    expect(VIEW).toContain('<li class="row" id={entry.anchor} data-exp={entry.id}');
  });

  it('separates the four bands with breathing room and fleurons, never tabs', () => {
    expect(VIEW).not.toContain('<hr class="rule" />');
    expect(VIEW.match(/<div class="tier-sep" aria-hidden="true"><span>⁂<\/span><\/div>/g)?.length).toBe(3);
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
  it('gives the flagship an animated plate with a static Machine fallback, research stays calm', () => {
    expect(VIEW).toContain('<Machine');
    expect(VIEW).toContain('ink="theme"');
    // The plates are the large engravings, sized by --plate-h.
    expect(VIEW).toContain('height="var(--plate-h)"');
    // Canopy alone animates: muted looping clip with a poster, Machine kept
    // as the reduced-motion and no-JS fallback.
    expect(VIEW).toContain('<video class="plate-motion"');
    expect(VIEW).toContain('poster="/bench/clips/canopy.webp"');
    expect(VIEW).toContain('<source src="/bench/clips/canopy.mp4" type="video/mp4" />');
    expect(VIEW).toContain('aria-hidden="true"');
    expect(VIEW).toContain('prefers-reduced-motion: reduce');
    expect(VIEW).toContain('<noscript>');
    // The flagship plate is larger; research keeps its calm engraving scale.
    expect(VIEW).toContain('clamp(220px, 24vw, 310px)');
    expect(VIEW).toContain('.feature-link { --plate-h: clamp(150px, 13vw, 190px); }');
    expect(VIEW).not.toContain('IntersectionObserver');
  });

  it('sits the flagship plate inside the entry link with an open-the-entry label', () => {
    const fig = VIEW.match(/<div class="mono-fig">[\s\S]*?<\/div>/);
    expect(fig).toBeTruthy();
    const block = fig![0];
    const anchor = block.indexOf('<a class="plate-link" href={entry.href}');
    const machine = block.indexOf('<Machine');
    const close = block.indexOf('</a>');
    expect(anchor).toBeGreaterThan(-1);
    // The flagship engraving sits inside the anchor.
    expect(machine).toBeGreaterThan(anchor);
    expect(close).toBeGreaterThan(machine);
    expect(block).toContain("aria-label={enc.use.open.replace('{name}', exp.name)}");
    // The accessible name interpolates the entry name in both languages.
    expect(en.encyclopedia.use.open).toBe('Open {name}');
    expect(es.encyclopedia.use.open).toBe('Abrir {name}');
  });

  it('lays the flagship out as a left-engraving monograph plate with no essence accents', () => {
    expect(VIEW).toMatch(
      /\.mono-plate \{[^}]*grid-template-columns: minmax\(16rem, 25rem\) minmax\(0, 1fr\);/,
    );
    expect(VIEW).toMatch(/\.mono-fig \{[^}]*--plate-h: clamp\(220px, 24vw, 310px\);/);
    // The engraving sits left of the text: fig before body in the same article.
    const plate = VIEW.match(/<article class="mono-plate"[\s\S]*?<\/article>/);
    expect(plate).toBeTruthy();
    expect(plate![0].indexOf('class="mono-fig"')).toBeLessThan(plate![0].indexOf('class="mono-body"'));
    // No chromatic tokens anywhere in the view.
    expect(VIEW).not.toContain('--canopy');
    expect(VIEW).not.toContain('--tier-essence');
    expect(VIEW).not.toContain('essenceHex');
    expect(VIEW).not.toMatch(/border-top: 3px solid/);
    expect(byId('canopy').essenceHex).toBe('#00a9a0');
  });

  it('renders the flagship entry voice as a numbered dictionary definition', () => {
    const plate = VIEW.match(/<article class="mono-plate"[\s\S]*?<\/article>/)!;
    expect(plate[0]).toContain('<span class="ety" set:html={ec.etymology} />');
    expect(plate[0]).toContain('{enc.definitionNumber}');
    expect(plate[0]).toContain('{ec.tagline}');
    expect(plate[0]).toContain('{enc.definitionNumber2}');
    expect(plate[0]).toContain('{enc.figLabel}');
    expect(plate[0]).toContain('{ec.figure}');
  });

  it('lays Tomo I out as a spaced three-column card grid with no rules or color bars', () => {
    expect(VIEW).toContain('grid-template-columns: repeat(3, minmax(0, 1fr))');
    expect(VIEW).toMatch(/\.cards \{[^}]*gap: 2\.5rem;/);
    expect(VIEW).not.toContain('border-left');
    expect(VIEW).not.toMatch(/\.card \{[^}]*border-top/);
    expect(VIEW).not.toMatch(/\.card \{[^}]*border-bottom/);
    // Each card renders the numbered definition plus its plate link.
    const card = VIEW.match(/<article class="card"[\s\S]*?<\/article>/);
    expect(card).toBeTruthy();
    expect(card![0]).toContain('<span class="ety" set:html={ec.etymology} />');
    expect(card![0]).toContain('{enc.definitionNumber}');
    expect(card![0]).toContain('{ec.tagline}');
    expect(card![0]).toContain('<a href={entry.href}>{enc.use.plate}</a>');
  });

  it('lays the research band out as an engraved plate with the ¶ mark and no color bar', () => {
    expect(VIEW).toMatch(
      /\.feature \{[^}]*grid-template-columns: minmax\(14rem, 22rem\) minmax\(0, 1fr\);/,
    );
    expect(VIEW).not.toMatch(/\.feature \{[^}]*border-top/);
    expect(VIEW).toContain('>¶</span>');
    const feature = VIEW.match(/<article class="feature"[\s\S]*?<\/article>/)!;
    expect(feature[0]).toContain('<span class="ety" set:html={ec.etymology} />');
    expect(feature[0]).toContain('{enc.definitionNumber}');
    expect(feature[0]).toContain('{enc.definitionNumber2}');
    expect(feature[0]).toContain('{ec.figure}');
    expect(byId('astro-denoise').essenceHex).toBe('#a78bfa');
  });

  it('lays the appendix out as a quiet two-column typographic index with no dots or pills', () => {
    expect(VIEW).toMatch(/\.ledger \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
    expect(VIEW).toContain('class="row-desc"');
    // Each row shows the registry EXP number from the experiment, not the
    // entry model (which carries no number field).
    expect(VIEW).toContain('<span class="row-num">{exp.number}</span>');
    // Headword plus status glyph, no colored dot and no status pill or arrow.
    expect(VIEW).not.toContain('class="dot"');
    expect(VIEW).not.toContain('.dot');
    expect(VIEW).not.toContain('row-status');
    expect(VIEW).not.toContain('row-link');
    // Rows wrap cleanly instead of overflowing on narrow screens.
    expect(VIEW).toMatch(/\.row-desc \{[^}]*overflow-wrap: anywhere;/);
    // The ledger keeps no top or bottom rules: an open two-column index.
    expect(VIEW).not.toMatch(/\.ledger \{[^}]*border-top/);
    expect(VIEW).not.toMatch(/\.ledger \{[^}]*border-bottom/);
    expect(VIEW).not.toMatch(/\.row \{[^}]*border-bottom/);
  });

  it('carries no .entry hooks, so no global board rule can pin these bands', () => {
    // status.astro ships global `.entry` board styles; this view uses its own
    // band/card/feature/row classes, so none of them can leak in.
    expect(VIEW).not.toContain('.entry');
    expect(VIEW).not.toContain('num-frame');
  });

  it('sets the dictionary definition on a 60ch measure with breathing room between tiers', () => {
    expect(VIEW).toContain('font-size: 18px; line-height: 1.55; max-width: 60ch');
    expect(VIEW).toMatch(/\.tier-sep \{[^}]*margin: 34px 0;/);
  });

  it('stacks every two-column band at phone width and keeps the install chip on one scrollable line', () => {
    // The bands must actually collapse the two columns, not merely exist.
    expect(VIEW).toMatch(
      /@media \(max-width: 40rem\) \{\s*\.mono-plate, \.feature \{ grid-template-columns: minmax\(0, 1fr\); gap: 14px; \}/,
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

