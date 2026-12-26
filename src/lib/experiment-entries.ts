/** The entry list of the encyclopedia on the home — one row per registry experiment, in registry (EXP) order.
 *  Pure data: the view renders it, the jest test checks it.
 *
 *  `includeArchived: false` lists only live experiments — the homepage grid,
 *  where archived experiments never appear (they live on /archive). The
 *  default keeps every registry row for the full encyclopedia data shape. */
import { experiments, isArchived, liveExperiments, type ExperimentId, type HomeTier, type Status } from './experiments';

export interface EntryModel {
  id: ExperimentId;
  /** `exp-001` — the article id, and the anchor on /archive for archived entries. */
  anchor: string;
  status: Status;
  archived: boolean;
  /** Homepage editorial tier; absent for archived entries, which never render on the homepage. */
  homeTier?: HomeTier;
  /** Live → the experiment's own page; archived → its line on /archive. */
  href: string;
  /** Unix install command, if the experiment ships a binary. */
  install?: string;
}

/** The tab selected when the encyclopedia opens: active experiments plus betas. */
export const DEFAULT_TAB = 'active' as const;

/** Whether an entry with `status` shows under tab `tab` (active includes beta). */
export function visibleInTab(status: Status, tab: string): boolean {
  return tab === status || (tab === 'active' && status === 'beta');
}

/** `localize` maps a root path to the page's language (localizePath in the view).
 *  Pass `{ includeArchived: false }` for a live listing (the homepage grid):
 *  archived experiments leave every live listing for /archive. */
export function entryModels(
  localize: (path: string) => string,
  opts?: { includeArchived?: boolean },
): EntryModel[] {
  const source = opts?.includeArchived === false ? liveExperiments : experiments;
  return source.map((exp) => {
    const archived = isArchived(exp);
    const anchor = exp.number.toLowerCase();
    return {
      id: exp.id,
      anchor,
      status: exp.status,
      archived,
      homeTier: exp.homeTier,
      // The spec's literal form is /archive/#exp-00n: keep localize's trailing slash.
      href: archived ? `${localize('/archive')}#${anchor}` : localize(`/${exp.id}`),
      install: exp.install?.unix,
    };
  });
}
