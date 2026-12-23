/**
 * Cold-audit origins: every live value has one origin, and the build fails
 * when a visible value differs from it.
 *
 * - EXP filter: the homepage grid lists only live experiments; archived
 *   EXP-005 lives on /archive alone.
 * - Sol: `startDate` (experiments.ts) → `startSolLabel` (mission-time.ts) →
 *   `plateStatics` (field-notes.ts); no `Sol NNN` literal lives outside
 *   mission-time.ts and the tests.
 * - Versions: shown versions come from `latestRelease` (releases.ts); no
 *   version tag is hardcoded in pages or copy.
 * - Prices: `PRICES` (prices.ts) is the single origin; every visible price
 *   composes from it, in both languages.
 *
 * No network: pure imports plus source reads. Fetch is never touched.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { experiments, liveExperiments, archivedExperiments } from '../lib/experiments';
import { entryModels } from '../lib/experiment-entries';
import { plateStatics } from '../lib/field-notes';
import { startSolLabel } from '../lib/mission-time';
import { PRICES, formatCop } from '../lib/prices';
import { workbenchServiceNode } from '../lib/structured-data';
import { en } from '../i18n/en';
import { es } from '../i18n/es';

const ROOT = resolve(__dirname, '..');
const ENCYCLOPEDIA = readFileSync(join(ROOT, 'components/Encyclopedia.astro'), 'utf8');
const MAILBOX = readFileSync(join(ROOT, 'components/Mailbox.astro'), 'utf8');
const LAB_PLATE = readFileSync(join(ROOT, 'components/LabPlate.astro'), 'utf8');
const EXP_LAYOUT = readFileSync(resolve(__dirname, '../layouts/ExperimentLayout.astro'), 'utf8');
const EN_SRC = readFileSync(join(ROOT, 'i18n/en.ts'), 'utf8');
const ES_SRC = readFileSync(join(ROOT, 'i18n/es.ts'), 'utf8');

/** Every .ts/.astro source file under src, minus the tests and the Sol origin. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (name === '__tests__') continue;
    if (statSync(full).isDirectory()) {
      sourceFiles(full, out);
    } else if (/\.astro$/.test(name) || /\.ts$/.test(name)) {
      if (full.endsWith('lib/mission-time.ts')) continue;
      out.push(full);
    }
  }
  return out;
}

/** Only the digits, so `COP 3,000,000` and `3.000.000 COP` compare equal. */
const digits = (s: string): string => s.replace(/\D/g, '');

describe('cold audit: EXP filter on the homepage grid', () => {
  it('lists only live experiments, with EXP-005 absent', () => {
    const live = entryModels((p) => p, { includeArchived: false });
    expect(live.map((e) => e.id)).toEqual(liveExperiments.map((e) => e.id));
    expect(live.map((e) => e.id)).not.toContain('cadspec');
    expect(live.map((e) => e.anchor)).not.toContain('exp-005');
    expect(live.length).toBe(liveExperiments.length);
  });

  it('renders the homepage encyclopedia from the live listing', () => {
    expect(ENCYCLOPEDIA).toContain('{ includeArchived: false }');
    expect(ENCYCLOPEDIA).not.toContain('data-f="archived"');
  });

  it('keeps the mailbox on the live listing', () => {
    expect(MAILBOX).toContain('liveExperiments');
    expect(MAILBOX).not.toMatch(/import \{ experiments \}/);
  });

  it('keeps archived EXP-005 in the registry and on /archive alone', () => {
    expect(archivedExperiments.map((e) => e.number)).toEqual(['EXP-005']);
    const archived = entryModels((p) => p).filter((e) => e.archived);
    expect(archived.map((e) => e.anchor)).toEqual(['exp-005']);
  });
});

describe('cold audit: Sol has one origin', () => {
  it('derives every plate static line from startDate via startSolLabel', () => {
    for (const exp of experiments) {
      const statics = plateStatics(exp, 'active');
      if (exp.startDate) {
        expect(statics).toBe(`${exp.number} · active · ${startSolLabel(exp.startDate)}`);
      } else {
        expect(statics).toBe(`${exp.number} · active`);
      }
    }
  });

  it('keeps `Sol NNN` literals out of every source file but mission-time', () => {
    const offenders: string[] = [];
    for (const file of sourceFiles(ROOT)) {
      const text = readFileSync(file, 'utf8');
      if (/\bSol \d+/.test(text)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });
});

describe('cold audit: prices have one origin', () => {
  it('pins the vigente prices in prices.ts', () => {
    expect(PRICES).toEqual({
      consultation: { usd: 45, cop: 150_000 },
      agents: { usd: 780, cop: 3_000_000 },
      auditDiagnostic: { usd: 400, cop: 1_500_000 },
      audit: { usd: 1_500, cop: 5_800_000 },
    });
  });

  it('groups thousands per language', () => {
    expect(formatCop(3_000_000, 'en')).toBe('3,000,000');
    expect(formatCop(3_000_000, 'es')).toBe('3.000.000');
    expect(formatCop(1_500_000, 'en')).toBe('1,500,000');
    expect(formatCop(1_500_000, 'es')).toBe('1.500.000');
    expect(formatCop(5_800_000, 'en')).toBe('5,800,000');
    expect(formatCop(5_800_000, 'es')).toBe('5.800.000');
  });

  it('shows the origin numbers in every visible English price', () => {
    expect(en.today.ads.audits.tail).toContain(`USD ${PRICES.audit.usd}`);
    const [consultation, agents, auditCard] = en.workbench.tags.items;
    expect(consultation[1]).toContain(`USD ${PRICES.consultation.usd}`);
    expect(consultation[2]).toContain(formatCop(PRICES.consultation.cop, 'en'));
    expect(agents[1]).toContain(`USD ${PRICES.agents.usd}`);
    expect(agents[2]).toContain(formatCop(PRICES.agents.cop, 'en'));
    expect(auditCard[1]).toContain(`USD ${PRICES.auditDiagnostic.usd}`);
    expect(auditCard[2]).toContain(formatCop(PRICES.auditDiagnostic.cop, 'en'));
    expect(en.workbench.solutions.price.text).toContain(`USD ${PRICES.agents.usd}`);
    expect(en.workbench.solutions.price.cop).toContain(formatCop(PRICES.agents.cop, 'en'));
    expect(en.workbench.audits.impl.paras[0]).toContain(`USD ${PRICES.agents.usd}`);
    const [diagnostic, full] = en.workbench.audits.tiers.items;
    expect(diagnostic[1]).toContain(`USD ${PRICES.auditDiagnostic.usd}`);
    expect(diagnostic[2]).toContain(formatCop(PRICES.auditDiagnostic.cop, 'en'));
    expect(full[1]).toContain(`USD ${PRICES.audit.usd}`);
    expect(full[2]).toContain(formatCop(PRICES.audit.cop, 'en'));
  });

  it('shows the origin numbers in every visible Spanish price', () => {
    expect(es.today.ads.audits.tail).toContain(`USD ${PRICES.audit.usd}`);
    const [consultation, agents, auditCard] = es.workbench.tags.items;
    expect(consultation[1]).toContain(`USD ${PRICES.consultation.usd}`);
    expect(consultation[2]).toContain(formatCop(PRICES.consultation.cop, 'es'));
    expect(agents[1]).toContain(`USD ${PRICES.agents.usd}`);
    expect(agents[2]).toContain(formatCop(PRICES.agents.cop, 'es'));
    expect(auditCard[1]).toContain(`USD ${PRICES.auditDiagnostic.usd}`);
    expect(auditCard[2]).toContain(formatCop(PRICES.auditDiagnostic.cop, 'es'));
    expect(es.workbench.solutions.price.text).toContain(`USD ${PRICES.agents.usd}`);
    expect(es.workbench.solutions.price.cop).toContain(formatCop(PRICES.agents.cop, 'es'));
    expect(es.workbench.audits.impl.paras[0]).toContain(`USD ${PRICES.agents.usd}`);
    const [diagnostic, full] = es.workbench.audits.tiers.items;
    expect(diagnostic[1]).toContain(`USD ${PRICES.auditDiagnostic.usd}`);
    expect(diagnostic[2]).toContain(formatCop(PRICES.auditDiagnostic.cop, 'es'));
    expect(full[1]).toContain(`USD ${PRICES.audit.usd}`);
    expect(full[2]).toContain(formatCop(PRICES.audit.cop, 'es'));
  });

  it('keeps en/es price parity on all four services', () => {
    const pairs: [string, string][] = [
      [en.workbench.tags.items[0][1], es.workbench.tags.items[0][1]],
      [en.workbench.tags.items[0][2], es.workbench.tags.items[0][2]],
      [en.workbench.tags.items[1][1], es.workbench.tags.items[1][1]],
      [en.workbench.tags.items[1][2], es.workbench.tags.items[1][2]],
      [en.workbench.tags.items[2][1], es.workbench.tags.items[2][1]],
      [en.workbench.tags.items[2][2], es.workbench.tags.items[2][2]],
      [en.workbench.solutions.price.text, es.workbench.solutions.price.text],
      [en.workbench.solutions.price.cop, es.workbench.solutions.price.cop],
      [en.workbench.audits.tiers.items[0][1], es.workbench.audits.tiers.items[0][1]],
      [en.workbench.audits.tiers.items[0][2], es.workbench.audits.tiers.items[0][2]],
      [en.workbench.audits.tiers.items[1][1], es.workbench.audits.tiers.items[1][1]],
      [en.workbench.audits.tiers.items[1][2], es.workbench.audits.tiers.items[1][2]],
      [en.today.ads.audits.tail, es.today.ads.audits.tail],
    ];
    for (const [a, b] of pairs) expect(digits(a)).toBe(digits(b));
  });

  it('keeps `USD <n>` literals out of the dictionaries — numbers come from prices.ts', () => {
    expect(EN_SRC).not.toMatch(/USD \d/);
    expect(ES_SRC).not.toMatch(/USD \d/);
  });

  it('derives the machine-readable offers from the same origin', () => {
    const site = new URL('https://univerlab.org');
    const node = workbenchServiceNode(site, {
      lang: 'en',
      name: en.workbench.title,
      description: en.workbench.description,
      pagePath: '/workbench/',
      items: [
        { key: 'consultation', path: '/workbench/' },
        { key: 'agents', path: '/workbench/solutions/' },
        { key: 'auditDiagnostic', path: '/workbench/audits/' },
        { key: 'audit', path: '/workbench/audits/' },
      ],
      prices: PRICES,
    }) as { offers: { price: string; priceCurrency: string }[] };
    expect(node.offers.map((o) => o.price)).toEqual(['45', '780', '400', '1500']);
    for (const offer of node.offers) expect(offer.priceCurrency).toBe('USD');
  });
});

describe('cold audit: versions have one origin', () => {
  it('renders plate and page releases from latestRelease (releases.ts)', () => {
    expect(LAB_PLATE).toContain('latestRelease(exp.github)');
    expect(EXP_LAYOUT).toContain('latestRelease(exp.github)');
    for (const view of [LAB_PLATE, EXP_LAYOUT]) {
      expect(view).toContain("from '../lib/releases'");
    }
  });

  it('hardcodes no version tag in the workbench copy', () => {
    expect(JSON.stringify(en.workbench)).not.toMatch(/v\d+\.\d+/);
    expect(JSON.stringify(es.workbench)).not.toMatch(/v\d+\.\d+/);
  });
});
