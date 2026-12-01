import { en } from '../../../src/i18n/en.ts';
import { es } from '../../../src/i18n/es.ts';
import { experiments, isArchived } from '../../../src/lib/experiments.ts';
import type { Lang } from './lang';

/** One open tool, with the facts the site itself renders: what it is,
 *  supported platforms, install commands and exact public URLs. Built at
 *  call time from the experiment registry and the i18n dictionaries, so a
 *  site update changes the agent's answer with no worker edit. */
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

const BASE = 'https://univerlab.org';

/** Every open tool: a live experiment that ships an install command. */
export function toolFacts(lang: Lang): ToolFact[] {
  const d = lang === 'es' ? es : en;
  const t = d.wa.tools;
  const copy = d.experiments as Record<string, { tagline: string; installNote?: string }>;
  return experiments
    .filter((e) => !isArchived(e) && e.install)
    .map((e) => {
      const what = copy[e.id]?.tagline ?? e.id;
      const note = copy[e.id]?.installNote;
      const platforms =
        e.id === 'facetmedia' && note
          ? note.split('\n').slice(0, 2).join(' ')
          : e.install!.windows
            ? t.allThree
            : t.macLinux;
      const install = e.install!.windows ? [e.install!.unix, e.install!.windows] : [e.install!.unix];
      const docs = BASE + '/' + e.id + '/docs/';
      return {
        id: e.id,
        name: e.name,
        what,
        platforms,
        install,
        docs,
        installPage: e.docsInstall ? BASE + e.docsInstall : docs,
        issues: e.github + '/issues',
      };
    });
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** First open tool whose id or display name appears as a whole word in
 *  the text (case-insensitive). Undefined when no tool is named. */
export function findTool(text: string, lang: Lang): ToolFact | undefined {
  const norm = text.toLowerCase();
  for (const f of toolFacts(lang)) {
    for (const key of [f.id.toLowerCase(), f.name.toLowerCase()]) {
      if (new RegExp('(^|[^a-z0-9])' + esc(key) + '([^a-z0-9]|$)').test(norm)) return f;
    }
  }
  return undefined;
}

/** The reply for a tool question: every fact plus the docs links and the
 *  offer to pass the case to a person. With no tool, the fixed fallback
 *  plus the same offer — never a guessed answer. */
export function toolAnswer(lang: Lang, f: ToolFact | undefined): string {
  const d = lang === 'es' ? es : en;
  const t = d.wa.tools;
  if (!f) return d.wa.fixed.openSourceFallback + ' ' + t.caseOffer;
  return [
    f.name + ' — ' + f.what,
    t.platforms + ': ' + f.platforms,
    t.install + ': ' + f.install.join(' · '),
    t.docs + ': ' + f.docs,
    t.installPage + ': ' + f.installPage,
    t.issues + ': ' + f.issues,
    t.caseOffer,
  ].join('\n');
}
