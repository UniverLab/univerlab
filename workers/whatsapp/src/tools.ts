import { en } from '../../../src/i18n/en.ts';
import { es } from '../../../src/i18n/es.ts';
import { experiments } from '../../../src/lib/experiments.ts';
import { TOOL_KNOWLEDGE } from './tool-knowledge.generated.ts';
import type { Lang } from './lang';

/** One open tool, with the facts the site itself renders: what it is,
 *  supported platforms, install commands and exact public URLs. URLs come
 *  from the build-time snapshot (`tool-knowledge.generated.ts`), never
 *  guessed from the id, so a site update changes the agent's answer with
 *  no worker edit. */
export interface ToolFact {
  id: string;
  name: string;
  what: string;
  platforms: string;
  install: string[];
  docs: string;
  installPage: string;
  issues: string;
}

const SITE = 'https://univerlab.org';

/** Every open tool: a live experiment with install commands or a hosted
 *  app. Quorum ships no install command, so its install list is empty and
 *  the answer omits the install line. */
export function toolFacts(lang: Lang): ToolFact[] {
  const d = lang === 'es' ? es : en;
  const t = d.wa.tools;
  const copy = d.experiments as Record<string, { tagline: string }>;
  return experiments
    .filter((e) => TOOL_KNOWLEDGE.some((k) => k.id === e.id))
    .map((e) => {
      const known = TOOL_KNOWLEDGE.find((k) => k.id === e.id)!;
      const what = copy[e.id]?.tagline ?? e.id;
      const platforms =
        e.platforms?.[lang] ??
        (e.install?.windows ? t.allThree : t.macLinux);
      const install = e.install ? (e.install.windows ? [e.install.unix, e.install.windows] : [e.install.unix]) : [];
      const docs = known.docsIndex;
      // The install docs page; a hosted app with no install docs links the
      // app, which is where Quorum's installPage comes from.
      const installPage = known.installPage ?? docs;
      return {
        id: e.id,
        name: e.name,
        what,
        platforms,
        install,
        docs,
        installPage,
        issues: e.github + '/issues',
      };
    });
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Commands whose name differs from the tool id; every other tool's
 *  command is its id. */
export const TOOL_COMMAND: Record<string, string> = { facetmedia: 'facet' };

export function commandName(id: string): string {
  return TOOL_COMMAND[id] ?? id;
}

/** First open tool whose id, display name or command appears in the text
 *  as a whole word, ignoring case and accents; never docs-page words. */
export function namedTool(text: string, lang: Lang): ToolFact | undefined {
  const norm = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const hits = (key: string) =>
    key !== '' &&
    new RegExp('(^|[^a-z0-9])' + esc(key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()) + '([^a-z0-9]|$)').test(
      norm
    );
  return toolFacts(lang).find((f) => [f.id, f.name, commandName(f.id)].some(hits));
}

/** Whole-word stopwords in both languages: never distinctive docs keys, so a
 *  sentence containing only them (e.g. "what is the price?") stays tool-less
 *  instead of matching whichever tool uses one in a page title. */
const PAGE_KEY_STOP = new Set(
  (
    'the and for are was were has have had will would could should your you our its into over under about ' +
    'what when where which there their then than also does use using used with from that this these those ' +
    'como cómo para porque esta este estas estos donde dónde está están tiene tienen todo todos toda todas ' +
    'entre hasta desde puede pueden algo pues pero con del las los sus son hay una uno unas unos eso esto esos esa'
  ).split(' ')
);

/** Distinctive docs-topic words for a tool: full slugs plus slug and title
 *  fragments of at least 4 letters outside the stopword list. */
function pageKeys(f: ToolFact): string[] {
  const known = TOOL_KNOWLEDGE.find((k) => k.id === f.id);
  const keys: string[] = [];
  for (const p of known?.pages ?? []) {
    keys.push(p.slug);
    for (const part of p.slug.split('/')) {
      for (const sub of part.split(/[-_]/)) {
        const w = sub.toLowerCase();
        if (w.length >= 4 && !PAGE_KEY_STOP.has(w)) keys.push(sub);
      }
    }
    for (const word of p.title.split(/[^a-z0-9]+/)) {
      if (word.length >= 4 && !PAGE_KEY_STOP.has(word.toLowerCase())) keys.push(word);
    }
  }
  return keys;
}

/** First open tool named in the text (case-insensitive whole words): the
 *  id or display name wins; otherwise the tool whose docs pages share the
 *  most words with the text wins, but only when it wins outright — a topic
 *  several tools document (installation, quickstart) stays tool-less so the
 *  reply asks which tool instead of guessing one. */
export function findTool(text: string, lang: Lang): ToolFact | undefined {
  const norm = text.toLowerCase();
  const facts = toolFacts(lang);
  const hits = (key: string) =>
    key !== '' && new RegExp('(^|[^a-z0-9])' + esc(key.toLowerCase()) + '([^a-z0-9]|$)').test(norm);
  const direct = facts.find((f) => hits(f.id) || hits(f.name));
  if (direct) return direct;
  let best: ToolFact | undefined;
  let bestScore = 0;
  let tied = false;
  for (const f of facts) {
    let score = 0;
    for (const key of new Set(pageKeys(f))) if (hits(key)) score++;
    if (score > bestScore) {
      bestScore = score;
      best = f;
      tied = false;
    } else if (score === bestScore && score > 0) {
      tied = true;
    }
  }
  return tied ? undefined : best;
}

/** Words that ask for facts the snapshot answers: install, platform,
 *  or where a docs page is. These keep the fact dump even when the text
 *  also reads like a bug report. */
const FACT_RE =
  /\b(instala|instalar|instalaci[oó]n|installation|install|how|c[oó]mo|d[oó]nde|where|p[aá]gina|page|link|enlace|docs|documentaci[oó]n|mac|linux|windows|wsl|funciona|works?|runs?|ejecut|corre|version|versi[oó]n|requisito|requirements?|soporte|support)\b/i;

/** Words that unambiguously ask for something new — a suggestion, proposal
 *  or request. These go past first-level support even when the text also
 *  names a fact topic ("a suggestion to improve the installation"). */
const REQUEST_RE =
  /\b(sugerencia(?:s)?|sugier(?:o|e|en)|sugerir|sugerimos|suggestions?|suggest(?:s|ed|ing)?|propuesta(?:s)?|propon(?:go|er|emos|gan)?|requests?|funcionalidad(?:es)?)\b/i;

/** Words that report breakage: a bug, a crash or an error. With a named
 *  tool these start the capture that gathers tool, version, system and
 *  what happened, then hands the case to a person — unless the text asks
 *  for facts the snapshot answers (install, platform, where a page is). */
const BUG_RE =
  /\b(bugs?|crash(?:es|ed|ing)?|crashea[n]?|errors?|fail(?:s|ed|ing)?|failure|broken|exception|traceback|se cae|se cuelga|se cierra|no abre|no arranca|fall(?:a|o|an|[oó]|ando|ar)|rot[oa]|rompe[n]?|features?)\b/i;

/** True when the text goes past first-level support — a bug, crash, error
 *  or feature request — rather than asking for the tool's facts. A bare
 *  "no me funciona" is a fact question (often the platform limits); an
 *  explicit bug, crash, error or feature request is not. */
export function isBugReport(text: string): boolean {
  return REQUEST_RE.test(text) || (BUG_RE.test(text) && !FACT_RE.test(text));
}

/** The single best docs page URL for a where-is-the-page question, or
 *  undefined when no page shares a word with the text. At most one page
 *  link ever joins an answer, keeping it under 600 characters. */
export function pageAnswer(text: string, lang: Lang): string | undefined {
  const f = findTool(text, lang);
  const pages = TOOL_KNOWLEDGE.find((k) => k.id === f?.id)?.pages ?? [];
  if (pages.length === 0) return undefined;
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  let best: string | undefined;
  let bestScore = 0;
  for (const p of pages) {
    const slugTokens = p.slug.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const titleTokens = p.title.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    let score = 0;
    for (const w of words) {
      if (slugTokens.includes(w)) score += 2;
      else if (titleTokens.includes(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      best = p.url;
    }
  }
  return best;
}

/** The reply for a tool question: every fact plus the docs links and the
 *  offer to pass the case to a person. With no tool, the fixed fallback
 *  plus the same offer — never a guessed answer. */
export function toolAnswer(lang: Lang, f: ToolFact | undefined, page?: string): string {
  const d = lang === 'es' ? es : en;
  const t = d.wa.tools;
  if (!f) return d.wa.fixed.openSourceFallback + ' ' + t.caseOffer;
  const lines = [
    f.name + ' — ' + f.what,
    t.platforms + ': ' + f.platforms,
    ...(f.install.length > 0 ? [t.install + ': ' + f.install.join(' · ')] : []),
    t.docs + ': ' + f.docs,
    (f.install.length > 0 ? t.installPage : t.app) + ': ' + f.installPage,
    ...(page ? [t.related + ': ' + page] : []),
    t.issues + ': ' + f.issues,
    t.caseOffer,
  ];
  return lines.join('\n');
}

/** True when the text asks where a docs page is rather than reporting a
 *  bug: the answer is the fact dump plus the single best page link. */
export function isWhereQuestion(text: string): boolean {
  return /\b(d[oó]nde|where|p[aá]gina|page|link|enlace|docs|documentaci[oó]n)\b/i.test(text);
}
