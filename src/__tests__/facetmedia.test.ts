/**
 * facetMedia is EXP-009: registry entry, bilingual copy, page, encyclopedia
 * mark, palette command and Open Graph card.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { byId } from '../lib/experiments';
import { banners, narrowBanners } from '../lib/banners';
import { facetFaqItems, type FacetCapability } from '../lib/catalogs';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const VIEW = readFileSync(resolve(__dirname, '../views/experiments/FacetMedia.astro'), 'utf8');
// The full capability list lives on its own page; the product keeps a summary.
const CAP_VIEW = readFileSync(resolve(__dirname, '../views/experiments/FacetMediaCapabilities.astro'), 'utf8');
const CAP_ROUTE = readFileSync(resolve(__dirname, '../pages/facetmedia/capabilities.astro'), 'utf8');
const CAP_ROUTE_ES = readFileSync(resolve(__dirname, '../pages/es/facetmedia/capabilities.astro'), 'utf8');
const BANNER = readFileSync(resolve(__dirname, '../components/Banner.astro'), 'utf8');
const BANNERS = readFileSync(resolve(__dirname, '../lib/banners.ts'), 'utf8');
const ENC = readFileSync(resolve(__dirname, '../components/Encyclopedia.astro'), 'utf8');
const BASE = readFileSync(resolve(__dirname, '../layouts/BaseLayout.astro'), 'utf8');
const ROUTE = readFileSync(resolve(__dirname, '../pages/facetmedia.astro'), 'utf8');
const ROUTE_ES = readFileSync(resolve(__dirname, '../pages/es/facetmedia.astro'), 'utf8');
const CI = readFileSync(resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf8');
// The release and preview deploys build through the shared build-site action.
const DEPLOY = readFileSync(resolve(__dirname, '../../.github/actions/build-site/action.yml'), 'utf8');
const REGISTRY_PIN = JSON.parse(
  readFileSync(resolve(__dirname, '../../scripts/facet-registry.json'), 'utf8'),
) as { repository: string; ref: string };

const enFm = en.experiments.facetmedia;
const esFm = es.experiments.facetmedia;

describe('facetmedia EXP-009', () => {
  it('facetMedia is EXP-009 in beta with the single uv install line', () => {
    const exp = byId('facetmedia');
    expect(exp.number).toBe('EXP-009');
    expect(exp.status).toBe('beta');
    expect(exp.surface).toBe('facet');
    expect(exp.install).toEqual({ unix: 'uv tool install facetmedia' });
  });

  it('both dictionaries carry the same facetmedia keys', () => {
    expect(Object.keys(enFm).sort()).toEqual(Object.keys(esFm).sort());
    expect(Object.keys(enFm.capsPage).sort()).toEqual(Object.keys(esFm.capsPage).sort());
    expect(Object.keys(enFm.capsPage.detail).sort()).toEqual(Object.keys(esFm.capsPage.detail).sort());
    for (const dict of [enFm, esFm]) {
      expect(dict.verbs.items).toHaveLength(6);
      expect(dict.faq.items).toHaveLength(8);
    }
    // Summaries and facet labels live in the registry now, not in the site.
    for (const dict of [enFm, esFm]) {
      expect('summaries' in dict.capabilities).toBe(false);
      expect('facetLabels' in dict.capabilities).toBe(false);
    }
    expect(enFm.capabilities.copy).toBe('Copy command');
    expect(esFm.capabilities.copy).toBe('Copiar comando');
    expect(enFm.capabilities.copied).toBe('Copied');
    expect(esFm.capabilities.copied).toBe('Copiado');
  });

  it('takes each summary from the registry with its English fallback', () => {
    // Until the registry carries i18n keys, both languages show the English
    // summary — expected, not a defect.
    expect(CAP_VIEW).toContain('capabilitySummary(cap, lang)');
    expect(CAP_VIEW).not.toContain('e.capabilities.summaries');
  });
  it('takes the hero facet list from the registry, not a hardcoded list', () => {
    // The registry has seven facets today; a hand-kept list in the
    // dictionaries had five and drifted. FR3: labels come from the registry.
    for (const dict of [enFm, esFm]) expect('facets' in dict).toBe(false);
    expect(VIEW).not.toContain('e.facets');
    expect(VIEW).toContain("facets.map((f) => f.label).join(' / ')");
  });

  it('styles the copy buttons in this page palette, not the parchment bench roles', () => {
    // --bench-line is the parchment ground's ink (#1d1510): on the facet
    // surface (#161616) it is a 1.01:1 icon, i.e. invisible. The chip takes
    // the page's own surface tokens instead, on both pages that carry it.
    for (const view of [VIEW, CAP_VIEW]) {
      expect(view).not.toContain('var(--bench-');
      expect(view).toContain(".copy-btn .copy-icon[data-icon='check'] { color: var(--surface-ink); }");
    }
  });
  it('titles and descriptions fit the SEO limits', () => {
    for (const dict of [enFm, esFm]) {
      expect(dict.title.length).toBeGreaterThanOrEqual(30);
      expect(dict.title.length).toBeLessThanOrEqual(90);
      expect(dict.description.length).toBeGreaterThanOrEqual(120);
      expect(dict.description.length).toBeLessThanOrEqual(160);
    }
    // The capability index carries its own title and description, same limits.
    for (const dict of [enFm, esFm]) {
      expect(dict.capsPage.title.length).toBeGreaterThanOrEqual(30);
      expect(dict.capsPage.title.length).toBeLessThanOrEqual(90);
      expect(dict.capsPage.description.length).toBeGreaterThanOrEqual(120);
      expect(dict.capsPage.description.length).toBeLessThanOrEqual(160);
    }
  });
  it('the page shows the shared hero plate with no dial', () => {
    expect(VIEW).not.toContain('hideMachine');
    expect(VIEW).not.toContain('<Machine');
    expect(VIEW).not.toContain("from '../../components/Machine.astro'");
    expect(VIEW).not.toContain('class="fm-dial"');
    expect(VIEW).not.toContain('data-fm-dial');
    expect(VIEW).not.toContain('class="fm-arch"');
    expect(VIEW).not.toContain('0/{caps.length}');
    expect(VIEW).toContain('id="capacidades"');
    expect(ROUTE).toContain('FacetMedia');
    expect(ROUTE_ES).toContain('FacetMedia');
  });

  it('reads the capability list from the registry and never ships it empty', () => {
    // The product summary and the index both read the registry.
    for (const view of [VIEW, CAP_VIEW]) {
      expect(view).toContain('readFacetCatalog');
      expect(view).toContain('groupFacetCapabilities');
      expect(view).toContain('facetLabelsFor');
      expect(view).not.toContain('dialArcs');
      expect(view).not.toContain('demoCap');
      expect(view).not.toContain('demoText');
      expect(view).toContain('set:html');
      expect(view).toContain('{e.subproject.kicker}');
      expect(view).toContain('{e.subproject.body}');
    }
    expect(CAP_VIEW).toContain('f.caps.map((cap, i)');
    expect(CAP_VIEW).toContain('caps.length');
  });
  it('asks the eight agreed questions in order, in both languages', () => {
    expect(enFm.faq.items.map(([q]) => q)).toEqual([
      'What does facet actually do?',
      'Can I use it yet?',
      'What is a facet?',
      'How does an agent use it?',
      'How do I know the output is right?',
      'Who decides how it looks or sounds?',
      'Do I need a GPU? And who accepts the licences?',
      'How does publishing work? Is it safe?',
    ]);
    expect(esFm.faq.items.map(([q]) => q)).toEqual([
      '¿Qué hace facet, en concreto?',
      '¿Ya se puede usar?',
      '¿Qué es una faceta?',
      '¿Cómo lo usa un agente?',
      '¿Cómo sé que lo que salió está bien?',
      '¿Quién decide cómo se ve o cómo suena?',
      '¿Necesita GPU? ¿Y quién acepta las licencias?',
      '¿Cómo funciona publicar? ¿Es seguro?',
    ]);
  });

  it('renders the command names in the answers as inline code', () => {
    const answers = (items: [string, string][]) => items.map(([, a]) => a);
    const en = answers(enFm.faq.items);
    const es = answers(esFm.faq.items);
    expect(en[1]).toContain('<code>uv tool install facetmedia</code>');
    expect(en[3]).toContain('<code>--json</code>');
    expect(en[3]).toContain('<code>facet skill</code>');
    expect(en[4]).toContain('<code>.facet.json</code>');
    expect(en[4]).toContain('<code>facet check</code>');
    expect(en[6]).toContain('<code>facet license accept</code>');
    expect(en[7]).toContain('<code>facet auth login</code>');
    expect(en[7]).toContain('<code>facet secret set</code>');
    expect(en[7]).toContain('<code>--dry-run</code>');
    expect(en[7]).toContain('<code>--yes</code>');
    expect(en[7]).toContain('<code>.post.json</code>');
    expect(es[1]).toContain('<code>uv tool install facetmedia</code>');
    expect(es[3]).toContain('<code>--json</code>');
    expect(es[3]).toContain('<code>facet skill</code>');
    expect(es[4]).toContain('<code>.facet.json</code>');
    expect(es[4]).toContain('<code>facet check</code>');
    expect(es[6]).toContain('<code>facet license accept</code>');
    expect(es[7]).toContain('<code>facet auth login</code>');
    expect(es[7]).toContain('<code>facet secret set</code>');
    expect(es[7]).toContain('<code>--dry-run</code>');
    expect(es[7]).toContain('<code>--yes</code>');
    expect(es[7]).toContain('<code>.post.json</code>');
  });

  it('no longer carries tabs: the product summary and the index replace them', () => {
    for (const marker of ['role="tablist"', 'role="tab"', 'role="tabpanel"', 'data-fm-tabs', 'fm-panel', 'fm-tab-', 'aria-selected']) {
      expect(VIEW).not.toContain(marker);
      expect(CAP_VIEW).not.toContain(marker);
    }
    expect(VIEW).not.toContain("facet: 'all'");
    expect(VIEW).not.toContain('e.capabilities.all');
    expect(CAP_VIEW).not.toContain("facet: 'all'");
  });

  it('lists every capability once on the index, grouped by facet, with one heading per facet', () => {
    // One group per facet; no "All" copy of the list.
    expect(CAP_VIEW).toContain('{facets.map((f) => (');
    expect(CAP_VIEW).not.toContain('...facets]');
    expect(CAP_VIEW).toContain('class="fm-group" id={`facet-${f.facet}`}');
    expect(CAP_VIEW).toContain('aria-labelledby={`facet-${f.facet}-head`}');
    // Compact rows: a plain-words name, the id and a GPU mark; the full
    // summary, tool, kind, memory and both commands open in place.
    expect(CAP_VIEW).toContain('plainName(capabilitySummary(cap, lang))');
    expect(CAP_VIEW).toContain('data-id={cap.id}');
    expect(CAP_VIEW).toContain('aria-controls={`fm-body-${f.facet}-${i}`}');
    expect(CAP_VIEW).toContain("facetPackagePullCommand(cap.id.split('.')[0])");
    expect(CAP_VIEW).not.toContain('facetPackagePullCommand(cap.tool)');
    // No numbering, no table header: the finder replaces the six-column grid.
    expect(CAP_VIEW).not.toContain("String(i + 1).padStart(2, '0')");
    expect(CAP_VIEW).not.toContain('e.capabilities.columns');
  });

  it('filters the index without leaving the page', () => {
    // Search box labelled in plain words, facet and runtime chips with
    // counts, a live match count, and an empty state that clears or asks
    // the registry for the missing tool.
    for (const marker of ['id="fm-q"', 'data-fm-facets', 'data-fm-gpu', 'aria-pressed', 'aria-live="polite"', 'id="fm-empty"', 'id="fm-clear"', '/issues', 'id="fm-index"']) {
      expect(CAP_VIEW).toContain(marker);
    }
    expect(CAP_VIEW).toContain('searchIndex(caps, labels)');
    expect(CAP_VIEW).toContain('bindFacetFinder');
    // State lives in the address so a filtered view can be shared.
    const FINDER = readFileSync(resolve(__dirname, '../lib/facet-finder.ts'), 'utf8');
    expect(FINDER).toContain('readStateFromUrl');
    expect(FINDER).toContain('writeStateToUrl');
    expect(FINDER).toContain('history.replaceState');
  });

  it('links the product summary to each facet already filtered', () => {
    expect(VIEW).toContain("const indexHref = localizePath('/facetmedia/capabilities/', lang);");
    expect(VIEW).toContain('href={`${indexHref}?facet=${f.facet}`}');
    expect(VIEW).toContain('href={indexHref}');
    expect(VIEW).toContain('{e.capabilities.indexLink}');
    // Groups keep their anchors: #facet-<name> links still open that group.
    expect(CAP_VIEW).toContain('id={`facet-${f.facet}`}');
    expect(CAP_VIEW).not.toContain('fm-jump');
  });
  it('shows how to try each capability and install each facet, with copy buttons', () => {
    expect(CAP_VIEW).toContain('copy-btn');
    expect(CAP_VIEW).toContain('fm-cmd');
    // The try command carries the capability id and the --run flag.
    expect(CAP_VIEW).toContain('facetTryCommand(cap.id)');
    expect(CAP_VIEW).toContain('data-cmd={facetTryCommand(cap.id)}');
    // Each facet names its install command, once, under its heading.
    expect(CAP_VIEW).toContain('facetPullCommand(f.facet)');
    expect(CAP_VIEW).toContain('data-cmd={facetPullCommand(f.facet)}');
    // The product summary copies the same pull commands.
    expect(VIEW).toContain('data-cmd={facetPullCommand(f.facet)}');
    expect(VIEW).toContain("import { bindFacetCopy } from '../../lib/facet-copy';");
    expect(VIEW).toContain("bindFacetCopy(document.querySelector('#capacidades'));");
    expect(CAP_VIEW).toContain('bindFacetCopy(root)');
    expect(CAP_VIEW).toContain("document.querySelector('.fm-cap-index')");
  });
  it('labels the summary and the index link in both languages', () => {
    expect(enFm.capabilities.title).toBe('Capabilities');
    expect(esFm.capabilities.title).toBe('Capacidades');
    expect(enFm.capabilities.indexLink).toBe('All capabilities, by facet');
    expect(esFm.capabilities.indexLink).toBe('Todas las capacidades, por faceta');
    for (const dict of [enFm, esFm]) {
      expect('tabsAria' in dict.capabilities).toBe(false);
      expect('all' in dict.capabilities).toBe(false);
    }
  });
  it('checks out the registry at one pinned ref in CI and on deploy', () => {
    expect(REGISTRY_PIN.repository).toBe('UniverLab/facetmedia-registry');
    expect(REGISTRY_PIN.ref).toBe('main');
    for (const workflow of [CI, DEPLOY]) {
      expect(workflow).toContain('scripts/facet-registry.json');
      expect(workflow).toContain('steps.facet-registry.outputs.repository');
      expect(workflow).toContain('steps.facet-registry.outputs.ref');
      expect(workflow).toContain('path: facetmedia-registry');
      // "At a ref set in one place": the workflows read it from the pin file,
      // they never carry a literal ref of their own.
      expect(workflow).not.toContain('ref: feature/v0.1');
      expect(workflow).not.toContain('ref: main');
    }
  });

  it('only verified values are yellow', () => {
    // Capability rows carry no .ok: the summary is not a verified value.
    // The three .ok spans left are exactly the record JSON values.
    expect(VIEW).not.toContain('<span class="ok">{');
    expect(VIEW.match(/class="ok"/g)).toHaveLength(3);
    // var(--essence) is used only by .ok now that the dial is gone.
    expect(VIEW.match(/var\(--essence\)/g)).toHaveLength(1);
  });

  it('beta entries show in the Part II band with no tab to press', () => {
    expect(ENC).toContain("beta: '‡'");
    expect(ENC).toContain("const tiers = ['flagship', 'system', 'research', 'instrument']");
    expect(ENC).toContain('byTier(tier)');
    expect(ENC).not.toContain('visibleInTab');
  });

  it('fits a 320px phone: chips scroll sideways, controls stay tappable', () => {
    // No desktop table left: every row is a compact disclosure at all widths.
    expect(CAP_VIEW).not.toContain('grid-template-columns: 3rem 1.3fr 1fr 0.6fr 2.2fr 1.8fr');
    expect(CAP_VIEW).not.toContain('fm-row fm-head');
    // The chip rows scroll within themselves instead of widening the page.
    const chips = CAP_VIEW.match(/\.fm-chips \{[^}]*\}/g) ?? [];
    expect(chips.length).toBeGreaterThan(0);
    expect(chips.some((r) => r.includes('overflow-x: auto;'))).toBe(true);
    // Search, chips and both toggles clear 44px.
    for (const rule of [/\.fm-q \{[^}]*min-height: 44px;/, /\.fm-chip \{[^}]*min-height: 44px;/, /\.fm-cap-toggle \{[^}]*min-height: 44px;/, /\.fm-group-toggle \{[^}]*min-height: 44px;/]) {
      expect(CAP_VIEW).toMatch(rule);
    }
    // Long ids and commands wrap instead of forcing scroll.
    expect(CAP_VIEW).toContain('overflow-wrap: anywhere;');
  });
  it('scales the install banner down so the facetmedia art fits a 360px phone', () => {
    // The narrow rule must live inside the <=40rem query with a
    // viewport-relative glyph size, parsed from the CSS, not hardcoded.
    const query = BANNER.slice(BANNER.indexOf('@media (max-width: 40rem)'));
    const vw = Number(query.match(/\.banner \{ font-size: clamp\([\d.]+px, ([\d.]+)vw, [\d.]+px\); \}/)?.[1]);
    expect(vw).toBeGreaterThan(0);
    // Widest facetmedia art line, measured from the real banner source.
    const art = BANNERS.match(/facetmedia: `([\s\S]*?)`/)?.[1].replace(/^\r?\n/, '') ?? '';
    const cols = Math.max(...art.split('\n').map((l) => [...l].length));
    expect(cols).toBeGreaterThan(90);
    // Columns x 0.6023em DejaVu advance must fit the content column (viewport
    // minus the page gutter) minus the install plate padding (1rem a side).
    for (const px of [360, 412]) {
      expect(cols * 0.6023 * (px * (vw / 100))).toBeLessThan(px - 64);
    }
    // The structural guards stay: the banner can never force page scroll.
    expect(BANNER).toContain('max-width: 100%;');
    expect(BANNER).toContain('overflow: hidden;');
  });

  it('wraps the record figure instead of cutting its JSON lines', () => {
    // Scope to .fm-pre rules: overflow-wrap/overflow-x also appear on other
    // selectors, so a global contains() would pass without the fix.
    const pre = VIEW.match(/\.fm-pre \{[^}]*\}/g) ?? [];
    expect(pre.length).toBeGreaterThan(0);
    expect(pre.some((r) => r.includes('white-space: pre-wrap;'))).toBe(true);
    expect(pre.some((r) => r.includes('overflow-wrap: anywhere;') && r.includes('overflow-x: auto;') && r.includes('max-width: 100%;'))).toBe(true);
    // The figure itself flexes instead of holding its content rigid.
    expect(VIEW).toMatch(/\.fm-figure \{[^}]*min-width: 0;/);
  });

  it('keeps the headline and hero copy clear of the language corner on phones', () => {
    const narrow = VIEW.slice(VIEW.indexOf('@media (max-width: 47.99rem)'));
    expect(narrow).toMatch(/\.fm-hero-text \{[^}]*min-width: 0;[^}]*max-width: 100%;/);
    expect(narrow).toContain('font-size: clamp(34px, 11vw, 52px);');
  });

  it('the palette knows facetmedia', () => {
    expect(BASE.match(/'quorum', 'facetmedia'\]/g)).toHaveLength(2);
    expect(BASE).toContain('facetmedia: \'https://github.com/UniverLab/facetmedia\'');
  });

  it('states the supported machines beside the install command, three lines', () => {
    const LAYOUT = readFileSync(resolve(__dirname, '../layouts/ExperimentLayout.astro'), 'utf8');
    expect(LAYOUT).toContain('white-space: pre-line');
    for (const note of [enFm.installNote, esFm.installNote]) {
      expect(note.split('\n')).toHaveLength(3);
    }
    for (const line of ['Linux x86_64', 'WSL2', 'wsl --install', 'macOS', 'NVIDIA']) {
      expect(enFm.installNote).toContain(line);
    }
    expect(esFm.installNote).toContain('Linux x86_64');
    expect(esFm.installNote).toContain('WSL2');
    expect(esFm.installNote).toContain('wsl --install');
    expect(esFm.installNote).toContain('NVIDIA');
  });

  it('marks GPU capabilities with a registry-driven badge', () => {
    expect(CAP_VIEW).toContain('cap.gpu');
    expect(CAP_VIEW).toContain('cap.vramGb');
    expect(CAP_VIEW).toContain('fm-gpu');
  });
  it('the availability answer agrees with the install block', () => {
    for (const items of [enFm.faq.items, esFm.faq.items]) {
      expect(items[1][1]).toContain('WSL2');
      expect(items[1][1]).toContain('<code>wsl --install</code>');
    }
  });

  it('carries no stale beta or hardcoded-count copy', () => {
    const copy = [
      enFm.release,
      esFm.release,
      ...enFm.faq.items.flat(),
      ...esFm.faq.items.flat(),
    ].join('\n');
    for (const stale of [
      '0.1.0b1',
      'not on PyPI',
      'todavía no está en PyPI',
      'internal beta',
      'beta interna',
      '7 facets, 23 packages',
      '7 facetas, con 23 paquetes',
      '43 capabilities',
      '43 capacidades',
      '6 of the 23',
      '6 de los 23',
    ]) {
      expect(copy).not.toContain(stale);
    }
    expect(enFm.release).toBe('Beta · available via uv');
    expect(esFm.release).toBe('Beta · disponible vía uv');
  });

  it('names the publish facet and leaves the counts to the catalog', () => {
    expect(enFm.faq.items[2][1]).toContain('publish and CAD');
    expect(enFm.faq.items[2][1]).toContain('{catalogCounts}');
    expect(enFm.faq.items[6][1]).toContain('{gpuCounts}');
    expect(esFm.faq.items[2][1]).toContain('publicación y CAD');
    expect(esFm.faq.items[2][1]).toContain('{catalogCounts}');
    expect(esFm.faq.items[6][1]).toContain('{gpuCounts}');
  });

  it('interpolates live catalog counts and falls back cleanly without the registry', () => {
    const caps = [
      { id: 'a.one', tool: 'A', kind: 'k', summary: 's', facet: 'image' },
      { id: 'a.two', tool: 'A', kind: 'k', summary: 's', facet: 'video', gpu: true },
      { id: 'b.one', tool: 'B', kind: 'k', summary: 's', facet: 'image' },
    ] as FacetCapability[];
    const en = facetFaqItems(
      [['q', 'Today there are {catalogCounts}. {gpuCounts} use a GPU.']],
      caps,
      'en',
    );
    expect(en[0][1]).toBe(
      'Today there are 2 facets, with 2 packages and 3 capabilities. Only 1 of the 2 packages use a GPU.',
    );
    const es = facetFaqItems(
      [['q', 'Hoy son {catalogCounts}. {gpuCounts} usan GPU.']],
      caps,
      'es',
    );
    expect(es[0][1]).toBe(
      'Hoy son 2 facetas, con 2 paquetes y 3 capacidades. Solo 1 de los 2 paquetes usan GPU.',
    );
    for (const lang of ['en', 'es']) {
      const fallback = facetFaqItems([['q', 'Today {catalogCounts} / {gpuCounts}. Hoy {catalogCounts} / {gpuCounts}.']], [], lang);
      expect(fallback[0][1]).not.toContain('{catalogCounts}');
      expect(fallback[0][1]).not.toContain('{gpuCounts}');
    }
  });

  it('derives the narrow banner from the wide drawing: facet over Media', () => {
    // The narrow art is the wide drawing cut between `facet` and `Media`:
    // two 8-row halves with one blank line between them, both flush left.
    const wide = banners.facetmedia.replace(/^\r?\n/, '').replace(/\n$/, '').split('\n');
    const narrow = narrowBanners.facetmedia.replace(/^\r?\n/, '').replace(/\n$/, '').split('\n');
    expect(wide).toHaveLength(8);
    expect(narrow).toHaveLength(17);
    expect(narrow[8]).toBe('');
    const SPLIT = 49;
    const top = narrow.slice(0, 8);
    const bottom = narrow.slice(9);
    // Every glyph survives the cut: the halves side by side give the wide row.
    wide.forEach((line, i) => {
      expect(top[i].padEnd(SPLIT, ' ') + bottom[i]).toBe(line);
    });
    // No stale half-block drawing: the narrow art uses only the wide glyphs.
    for (const ch of narrowBanners.facetmedia) {
      expect('█░ \n').toContain(ch);
    }
    // Derived in code, not redrawn: the source cuts the wide art in half.
    expect(BANNERS).not.toMatch(/[▄▀]/);
    expect(BANNERS).toContain('splitBanner(banners.facetmedia');
    // The wide art is untouched and still the widest surface on the site.
    expect(banners.facetmedia).not.toBe(narrowBanners.facetmedia);
    expect(Math.max(...banners.facetmedia.split('\n').map((l) => [...l].length))).toBeGreaterThan(90);
    // No other experiment gains a narrow banner.
    expect(Object.keys(narrowBanners)).toEqual(['facetmedia']);
    // Banner.astro renders both pres for ids with narrow art.
    expect(BANNER).toContain('banner-wide');
    expect(BANNER).toContain('banner-narrow');
    expect(BANNER).toContain('narrowBanners');
    expect(BANNER).toContain('narrowArt');
  });

  it('fills 70-100% of the content column with the narrow banner at phone widths', () => {
    // The narrow rule lives in the <=47.99rem query with a viewport-relative
    // glyph size, parsed from the CSS, not hardcoded.
    const query = BANNER.slice(BANNER.indexOf('@media (max-width: 47.99rem)'));
    expect(query).toContain('.banner-wide { display: none; }');
    expect(query).toMatch(/\.banner-narrow \{ display: block; font-size: clamp\([\d.]+px, [\d.]+vw, [\d.]+px\); \}/);
    const [, minPx, vw, maxPx] = query.match(
      /\.banner-narrow \{ display: block; font-size: clamp\(([\d.]+)px, ([\d.]+)vw, ([\d.]+)px\); \}/,
    )!.map(Number);
    expect(vw).toBeGreaterThan(0);
    // Widest narrow row, measured from the real derived banner source.
    const cols = Math.max(...narrowBanners.facetmedia.split('\n').map((l) => [...l].length));
    expect(cols).toBe(51);
    // Columns x 0.6023em DejaVu advance must fill 70-100% of the content
    // column (viewport minus the page gutter) at every phone width.
    for (const px of [320, 360, 412, 767]) {
      const size = Math.min(maxPx, Math.max(minPx, px * (vw / 100)));
      const ratio = (cols * 0.6023 * size) / (px - 64);
      expect(ratio).toBeGreaterThan(0.7);
      expect(ratio).toBeLessThan(1.0);
    }
    // The structural guards stay: the banner can never force page scroll.
    expect(BANNER).toContain('max-width: 100%;');
    expect(BANNER).toContain('overflow: hidden;');
    // The desktop <=40rem base rule is untouched.
    expect(BANNER).toContain('@media (max-width: 40rem)');
  });

  it('emits FAQPage JSON-LD for facetmedia without breaking array-shaped faqs', () => {
    const LAYOUT = readFileSync(resolve(__dirname, '../layouts/ExperimentLayout.astro'), 'utf8');
    expect(LAYOUT).toContain('faqItems?: [string, string][]');
    expect(readFileSync(resolve(__dirname, '../lib/structured-data.ts'), 'utf8')).toContain("'@type': 'FAQPage'");
    expect(LAYOUT).toContain('faqItems ?? (Array.isArray(expFaq) ? expFaq : expFaq?.items');
    expect(VIEW).toContain('facetFaqItems(e.faq.items, caps, lang)');
    expect(VIEW).toContain('faqItems={resolvedFaq}');
    expect(VIEW).toContain('resolvedFaq.map(');
  });

  it('the index has its own route in both languages, with the same view', () => {
    expect(CAP_ROUTE).toContain('FacetMediaCapabilities');
    expect(CAP_ROUTE).toContain("'../../views/experiments/FacetMediaCapabilities.astro'");
    expect(CAP_ROUTE_ES).toContain('FacetMediaCapabilities');
    expect(CAP_ROUTE_ES).toContain("'../../../views/experiments/FacetMediaCapabilities.astro'");
  });

  it('emits an ItemList of the capabilities and a breadcrumb under the product', () => {
    expect(CAP_VIEW).toContain("'@type': 'ItemList'");
    expect(CAP_VIEW).toContain('numberOfItems: caps.length');
    expect(CAP_VIEW).toContain("'@type': 'ListItem'");
    expect(CAP_VIEW).toContain("'@type': 'BreadcrumbList'");
    // UniverLab › facetMedia › Capabilities
    expect(CAP_VIEW).toContain('name: exp.name');
    expect(CAP_VIEW).toContain('name: e.capsPage.crumb');
    expect(CAP_VIEW).toContain("structuredData = empty ? [breadcrumb] : [itemList, breadcrumb]");
    for (const dict of [enFm, esFm]) {
      expect(dict.capsPage.crumb.length).toBeGreaterThan(0);
    }
  });

  it('is noindex and shows the same fallback block with an empty catalog', () => {
    expect(CAP_VIEW).toContain('noindex={empty}');
    expect(CAP_VIEW).toContain('{e.subproject.kicker}');
    expect(CAP_VIEW).toContain('{e.subproject.body}');
    // The fallback sits in the empty branch, never beside the list.
    expect(CAP_VIEW.indexOf('{e.subproject.kicker}')).toBeGreaterThan(CAP_VIEW.indexOf('{empty ? ('));
  });

  it('shows no link to the index on the product page when the catalog is empty', () => {
    const branch = VIEW.slice(VIEW.indexOf('caps.length > 0 ? ('), VIEW.indexOf(') : ('));
    expect(branch).toContain('indexHref');
    const fallback = VIEW.slice(VIEW.indexOf(') : ('), VIEW.indexOf('</section>', VIEW.indexOf(') : (')));
    expect(fallback).toContain('{e.subproject.kicker}');
    expect(fallback).not.toContain('indexHref');
  });

  it('maps the index URLs to their page files for the sitemap', async () => {
    const { pageFileForUrl } = await import('../lib/sitemap-lastmod');
    expect(pageFileForUrl('https://univerlab.org/facetmedia/capabilities/')).toBe('src/pages/facetmedia/capabilities.astro');
    expect(pageFileForUrl('https://univerlab.org/facetmedia/capabilities')).toBe('src/pages/facetmedia/capabilities.astro');
    expect(pageFileForUrl('https://univerlab.org/es/facetmedia/capabilities/')).toBe('src/pages/es/facetmedia/capabilities.astro');
    expect(pageFileForUrl('https://univerlab.org/facetmedia/capabilities/extra/')).toBeNull();
  });

  it('gives the index route its own size budget, in both languages', async () => {
    const { budgetedPages } = await import('../../scripts/check-budget');
    const byRoute = new Map(budgetedPages().map((p) => [p.route, p]));
    const landing = byRoute.get('/facetmedia/')!;
    expect(byRoute.get('/facetmedia/capabilities/')).toEqual({
      route: '/facetmedia/capabilities/',
      file: 'facetmedia/capabilities/index.html',
      budgetBytes: landing.budgetBytes,
    });
    expect(byRoute.get('/es/facetmedia/capabilities/')?.budgetBytes).toBe(landing.budgetBytes);
  });
});
