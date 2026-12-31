/** Experiment registry — shared metadata only. Narrative copy lives in the
 *  i18n dictionary; each experiment page is handcrafted, not template-driven. */
import type { ExperimentId } from '../i18n/en';
export type { ExperimentId };

export type Status = 'active' | 'beta' | 'research' | 'archived';

/** Homepage editorial tier of a live experiment. Archived experiments carry
 *  no tier: they leave every live listing for /archive. */
export type HomeTier = 'flagship' | 'system' | 'research' | 'instrument';
/** The lab tools that made an experiment — ids of experiments whose tools built this one.
 *  Only the four with verified evidence (see `builtWith` below) exist here. */
type BuiltWith = 'canopy' | 'ghscaff' | 'demostage' | 'gitkit';

/** A citable software record for the experiment.
 *  `doi` is the Zenodo concept DOI (always resolves to the latest version). */
export interface Citation {
  doi: string;
  authors: { family: string; given: string; orcid?: string }[];
  title: string;
  /** Site path of the DOI badge shown under the hero actions; omitted when there is none. */
  badge?: string;
}

/** SPDX license expression of the experiment's own repository. Dual-licensed
 *  repos (Rust crates) carry `MIT OR Apache-2.0`; everything else names its
 *  single license. Relicensing updates this one value and the badge follows. */
export type ExperimentLicense = 'MIT' | 'Apache-2.0' | 'MIT OR Apache-2.0';

export interface Experiment {
  id: ExperimentId;
  name: string;
  /** IPA pronunciation of the headword, slashes included, shared by both
   *  languages. Rendered right after the name on the encyclopedia entry. */
  ipa: string;
  number: string;
  status: Status;
  /** Homepage editorial tier (`flagship` Part I · `system` Part II ·
   *  `research` Part III · `instrument` Part IV). Omitted → the
   *  experiment is excluded from the live homepage tiers. */
  homeTier?: HomeTier;
  /** Essence color hex — paints fills, dots, borders and anything on a
   *  dark background. `essenceTextHex` paints text and thin strokes on the
   *  experiment's own light page, chosen for ≥ 4.5:1 contrast. Drives the
   *  `--essence` CSS var and the canvas/OG, which can't read CSS custom
   *  properties. */
  essenceHex: string;
  /** Text ink for the experiment's own light page — text and 1px strokes
   *  only, chosen for ≥ 4.5:1 contrast against its `--surface-bg`. Fills,
   *  dots and large shapes keep `essenceHex`. Omitted → `essenceHex`. */
  essenceTextHex?: string;
  github: string;
  license: ExperimentLicense;
  /** Hero ASCII motif of the experiment's own page — what the home card window
   *  shows and the hero-mark slot renders. '@i18n' = resolved from the
   *  translations dictionary (language-dependent motifs live there, not here). */
  motif: string;
  /** First commit date (YYYY-MM-DD). Shown in genesis section as "YYYY · Sol NNN". */
  startDate?: string;
  /** Date the experiment was archived (YYYY-MM-DD). Archived experiments leave every
   *  live listing and appear on /archive under "Built and archived". */
  endDate?: string;
  /** Fixed visual surface (data-surface on <html>) for the page + its docs.
   *  Omitted → the default dark lab theme. */
  surface?: string;
  /** Opt into the cursor-driven engraved background runtime (LiveBackground). */
  fondo?: true;
  /** One-line install commands per platform, if the experiment ships a binary.
   *  `windows` is only set when the repo also provides a PowerShell installer. */
  install?: { unix: string; windows?: string };
  /** Supported platforms in both languages, shown by the WhatsApp agent.
   *  Set when the shorthand (unix-only vs cross-platform installer) would
   *  mislead — e.g. a tool that runs on Linux but not macOS, or a hosted
   *  web app. Absent → derived from `install.windows`. */
  platforms?: { en: string; es: string };
  /** Whether a docs/ folder exists to build documentation pages from. */
  hasDocs?: boolean;
  /** Site path of the tool's installation page, relative to univerlab.org
   *  (e.g. '/canopy/docs/installation/'). Omitted when the install notes
   *  live on the docs index itself. */
  docsInstall?: string;
  /** Path to a short screen-recording demo (mp4), shown as "Fig. 1" on the
   *  landing and behind the hero "Watch demo" button. Set to e.g.
   *  '/demos/gitkit.mp4' once recorded; until then both stay hidden. */
  demo?: string;
  /** External app URL for experiments that ship as a hosted web app instead of
   *  (or in addition to) a CLI. Shown as a "Launch app" CTA on the hero. */
  url?: string;
  /** Opt into the circadian palette — the page shifts between day/night
   *  automatically via the /theme command's circadian engine. */
  circadian?: boolean;
  /** Surface-specific circadian palette endpoints. When set, overrides the
   *  default circadian palettes so the surface keeps its own colour identity
   *  across day/night. `day` and `night` each hold the full CSS-var map. */
  circadianPalette?: {
    day: Record<string, string>;
    night: Record<string, string>;
  };
  /** Citable software record, when the experiment has an archived DOI. Omitted
   *  until the experiment's releases are archived (needs a `.zenodo.json`). */
  citation?: Citation;
  /** The thread — problem → method → artifact — one small line of shared lab semantics.
   *  Copy is narrative, so the strings live in the i18n dictionaries (the '@i18n' marker
   *  follows `motif`'s convention): `t.experiments[id].thread` = { problem, method,
   *  artifact }, present in en and es. Rendered on the home card (under the tagline) and
   *  the experiment page (under the hero lede). */
  thread: '@i18n';
  /** Which tools of the lab made this experiment. Relations verified 2026-09-29 against
   *  four evidence sources: Canopy's completed graphs built harness-canopy, texforge,
   *  gitkit, ghscaff, demostage and this site (per repo); DemoStage recorded the published
   *  demos of canopy, texforge, gitkit, ghscaff and demostage (public/demos/*.mp4); GitKit
   *  hooks (conventional-commits, no-body, no-trailers, no-invisibles) guard commits in
   *  all eight repos; ghScaff created or configured every repository — the user (2026-09-29):
   *  all but canopy and texforge were created with it, those two configured with it
   *  afterwards — corroborated by ghScaff's standard label set (breaking-change,
   *  target:develop, target:main) and protected main on all nine repos including univerlab
   *  and canopy-registry. Only add a relation with evidence of that kind. */
  builtWith: BuiltWith[];
}

// Install commands go through the redirector worker (see workers/get) — a
// clean, memorable URL that 302s to each repo's real script. `slug` is the
// experiment id (the worker maps it to the repo).
//
// The worker answers on two hostnames. `install` is the one shown here
// because a command that pipes a script into a shell should say out loud
// what it is about to do. `get.univerlab.org` is the same Worker, not a
// redirect to this one, and it keeps working — it is in published skills,
// READMEs and people's shell history, so it never goes away.
const sh = (slug: string) => `curl -fsSL https://install.univerlab.org/${slug} | sh`;
const ps = (slug: string) => `irm https://install.univerlab.org/${slug}.ps1 | iex`;
/** Unix-only installer (no PowerShell script published). */
const unix = (slug: string) => ({ unix: sh(slug) });
/** Cross-platform installer (both shell and PowerShell scripts published). */
const both = (slug: string) => ({ unix: sh(slug), windows: ps(slug) });

export const experiments: Experiment[] = [
  { id: 'canopy', name: 'Canopy', ipa: '/ˈkæn.ə.pi/', number: 'EXP-001', status: 'active', homeTier: 'flagship', essenceHex: '#00a9a0', github: 'https://github.com/UniverLab/harness-canopy', license: 'MIT OR Apache-2.0', motif: '⠿⠶⠦⠤ · ⠤⠦⠶⠿', surface: 'tui', startDate: '2026-03-20', install: unix('canopy'), hasDocs: true, docsInstall: '/canopy/docs/installation/', fondo: true, demo: '/demos/canopy.mp4', thread: '@i18n', builtWith: ['canopy', 'ghscaff', 'demostage', 'gitkit'], citation: { doi: '10.5281/zenodo.23607434', title: 'canopy (harness-canopy)', badge: '/badges/doi-zenodo.23607434.svg', authors: [{ family: 'Martinez Bolivar', given: 'Jheison', orcid: '0009-0007-3668-102X' }, { family: 'Solorzano', given: 'Lina' }] } },
  { id: 'letria', name: 'Letria', ipa: '/leˈtɾi.a/', number: 'EXP-002', status: 'active', homeTier: 'system', essenceHex: '#d34e5b', essenceTextHex: '#87222c', github: 'https://github.com/UniverLab/letria', license: 'MIT', motif: '.tex ──→ lint ──→ typeset ──→ PDF', surface: 'paper', startDate: '2026-03-28', install: both('letria'), hasDocs: true, docsInstall: '/letria/docs/installation/', fondo: true, demo: '/demos/letria.mp4', thread: '@i18n', builtWith: ['canopy', 'ghscaff', 'demostage', 'gitkit'], citation: { doi: '10.5281/zenodo.24957964', title: 'Letria (formerly TeXForge)', badge: '/badges/doi-zenodo.24957964.svg', authors: [{ family: 'Martinez Bolivar', given: 'Jheison', orcid: '0009-0007-3668-102X' }] } },
  { id: 'gitkit', name: 'GitKit', ipa: '/ˈɡɪt.kɪt/', number: 'EXP-003', status: 'active', homeTier: 'instrument', essenceHex: '#e06fc0', essenceTextHex: '#d12da2', github: 'https://github.com/UniverLab/gitkit', license: 'MIT', motif: 'o──o──◆ origin/main · 3 hooks · idempotent', surface: 'pastel', startDate: '2026-04-01', install: both('gitkit'), hasDocs: true, docsInstall: '/gitkit/docs/installation/', demo: '/demos/gitkit.mp4', thread: '@i18n', builtWith: ['canopy', 'ghscaff', 'demostage', 'gitkit'], citation: { doi: '10.5281/zenodo.25365316', title: 'GitKit', badge: '/badges/doi-zenodo.25365316.svg', authors: [{ family: 'Martinez Bolivar', given: 'Jheison', orcid: '0009-0007-3668-102X' }] }, fondo: true },
  { id: 'ghscaff', name: 'ghScaff', ipa: '/ˌdʒiː.eɪtʃ ˈskæf/', number: 'EXP-004', status: 'active', homeTier: 'instrument', essenceHex: '#62c4ec', github: 'https://github.com/UniverLab/ghscaff', license: 'MIT', motif: '+--+ 07 lifts · idempotent +--+', surface: 'industrial', startDate: '2026-04-03', install: both('ghscaff'), hasDocs: true, docsInstall: '/ghscaff/docs/installation/', fondo: true, demo: '/demos/ghscaff.mp4', thread: '@i18n', builtWith: ['canopy', 'ghscaff', 'demostage', 'gitkit'], citation: { doi: '10.5281/zenodo.24182661', title: 'ghScaff', badge: '/badges/doi-zenodo.24182661.svg', authors: [{ family: 'Martinez Bolivar', given: 'Jheison', orcid: '0009-0007-3668-102X' }] } },
  { id: 'cadspec', name: 'cadSpec', ipa: '/ˈkæd.spɛk/', number: 'EXP-005', status: 'archived', essenceHex: '#4874ea', essenceTextHex: '#3f6de9', github: 'https://github.com/UniverLab/cadspec', license: 'MIT', motif: '├─ 8.50 ─┤ · plan 1:1 · declared, not drawn', surface: 'blueprint', startDate: '2026-04-10', endDate: '2026-10-13', thread: '@i18n', builtWith: ['ghscaff', 'gitkit'] },
  { id: 'astro-denoise', name: 'Astro Denoise', ipa: '/ˈæs.troʊ diːˈnɔɪz/', number: 'EXP-006', status: 'research', homeTier: 'research', essenceHex: '#a78bfa', github: 'https://github.com/UniverLab/astro-denoise', license: 'Apache-2.0', motif: '⁘∴⁙∵ ──∿──→ · ✦ ·', surface: 'observatory', startDate: '2026-04-10', thread: '@i18n', builtWith: [], citation: { doi: '10.5281/zenodo.23989629', title: 'astro-denoise', badge: '/badges/doi-zenodo.23989629.svg', authors: [{ family: 'Martinez Bolivar', given: 'Jheison', orcid: '0009-0007-3668-102X' }] }, fondo: true },
  { id: 'demostage', name: 'DemoStage', ipa: '/ˈdɛm.oʊ.steɪdʒ/', number: 'EXP-007', status: 'active', homeTier: 'system', essenceHex: '#fa5838', github: 'https://github.com/UniverLab/demostage', license: 'MIT OR Apache-2.0', motif: '▶──●────●───□', surface: 'studio', startDate: '2026-06-18', install: both('demostage'), hasDocs: true, docsInstall: '/demostage/docs/installation/', demo: '/demos/demostage.mp4', thread: '@i18n', builtWith: ['canopy', 'ghscaff', 'demostage', 'gitkit'], fondo: true },
  { id: 'quorum', name: 'Quorum', ipa: '/ˈkwɔː.rəm/', number: 'EXP-008', status: 'active', homeTier: 'instrument', essenceHex: '#c9a227', github: 'https://github.com/UniverLab/quorum', license: 'Apache-2.0', motif: '○──◇──○', surface: 'quorum', startDate: '2026-06-30', url: 'https://quorum.univerlab.org', circadian: true, fondo: true, thread: '@i18n', builtWith: ['ghscaff', 'gitkit'], platforms: { en: 'any modern browser', es: 'cualquier navegador moderno' },
    circadianPalette: {
      day:   { '--bg': '#f0e8da', '--bg-raise': '#f7f2e8', '--ink': '#3a2a1a', '--ink-dim': '#7a6a52', '--ink-faint': '#a89878', '--line': '#ddd2c0', '--accent': '#87222c', '--canvas-color': '#9a5530', '--canvas-mute': '#c4b8a0' },
      night: { '--bg': '#241a12', '--bg-raise': '#2f2318', '--ink': '#f2e7d3', '--ink-dim': '#b8a583', '--ink-faint': '#8a7a5e', '--line': '#40331f', '--accent': '#c9a227', '--canvas-color': '#d9b878', '--canvas-mute': '#5a4a32' },
    },
  },
  { id: 'facetmedia', name: 'facetMedia', ipa: '/ˈfæs.ɪt ˈmiː.di.ə/', number: 'EXP-009', status: 'beta', homeTier: 'system', essenceHex: '#e8c547', github: 'https://github.com/UniverLab/facetmedia', license: 'Apache-2.0', motif: '◇ ── ◆ ── ◇ · 24/24 ✓', surface: 'facet', startDate: '2026-10-22', install: { unix: 'uv tool install facetmedia' }, hasDocs: true, fondo: true, thread: '@i18n', builtWith: ['canopy'], platforms: { en: 'Linux x86_64 and WSL2 (Windows 10/11); macOS is not supported yet', es: 'Linux x86_64 y WSL2 (Windows 10/11); macOS todavía no es compatible' } },
  { id: 'basamento', name: 'Basamento', ipa: '/ba.saˈmen.to/', number: 'EXP-010', status: 'beta', homeTier: 'system', essenceHex: '#b8825a', github: 'https://github.com/UniverLab/basamento', license: 'Apache-2.0', motif: '║▓▒░ ──▶ basamento.toml · one binary', surface: 'basamento', startDate: '2026-12-24', install: both('basamento'), platforms: { en: 'Linux x86_64 and arm64, macOS on Apple silicon, Windows x86_64', es: 'Linux x86_64 y arm64, macOS con Apple Silicon, Windows x86_64' }, hasDocs: false, fondo: true, thread: '@i18n', builtWith: [] },
];

/** License file URL for an experiment's own repository. Dual-licensed repos
 *  keep two files (LICENSE-MIT + LICENSE-APACHE); the badge links the MIT
 *  one, which names both licenses. Single-license repos link LICENSE. */
export function licenseUrl(e: Pick<Experiment, 'github' | 'license'>): string {
  return `${e.github}/blob/main/${e.license === 'MIT OR Apache-2.0' ? 'LICENSE-MIT' : 'LICENSE'}`;
}

/** True for experiments that were built, shipped and then discontinued. */
export function isArchived(e: Pick<Experiment, 'status'>): boolean {
  return e.status === 'archived';
}

/** Experiments that are still live — every listing (home grid, nav, status,
 *  banners, backgrounds rotation, lab feed, sitemap, llms.txt, webmcp) uses this. */
export const liveExperiments: Experiment[] = experiments.filter((e) => !isArchived(e));

/** Discontinued experiments, shown on /archive under "Built and archived". */
export const archivedExperiments: Experiment[] = experiments.filter(isArchived);

/** Look up an experiment by id, failing fast if the id is unknown. */
export function byId(id: string): Experiment {
  const exp = experiments.find((e) => e.id === id);
  if (!exp) throw new Error(`Unknown experiment id: ${id}`);
  return exp;
}
