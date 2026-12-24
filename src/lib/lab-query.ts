// The classifieds' address parameters: `topic`, `type`, `roadmap` filter the
// lab's announcements, `entry` puts one announcement first. The edge
// (functions/_middleware.ts), the server renderer (lab-page.ts) and the
// browser fallback (lab-page-client.ts) all read this one rule, so the same
// address always composes the same classifieds.

import { normalizeTopic } from './field-notes';
import { paperOrder } from './lab-classifieds';
import type { Entry } from './lab-feed';

export interface LabQuery {
  /** A topic id, or null for no topic filter. `all` is no filter either. */
  topic: string | null;
  /** An entry type in lower case, or null. */
  type: string | null;
  /** A roadmap id, or null. */
  roadmap: string | null;
  /** The id of the announcement to put first, or null. */
  entry: string | null;
}

export const NO_LAB_QUERY: LabQuery = { topic: null, type: null, roadmap: null, entry: null };

const value = (params: URLSearchParams, key: string): string | null => {
  const v = (params.get(key) || '').trim();
  return v ? v : null;
};

/** Read the four parameters from a location's search string. */
export function parseLabQuery(search: string): LabQuery {
  const params = new URLSearchParams(search || '');
  const type = value(params, 'type');
  return {
    topic: value(params, 'topic'),
    type: type ? type.toLowerCase() : null,
    roadmap: value(params, 'roadmap'),
    entry: value(params, 'entry'),
  };
}

/** True when any of the four parameters is present. */
export function hasLabQuery(q: LabQuery): boolean {
  return !!(q.topic || q.type || q.roadmap || q.entry);
}

/** True when the entry passes the filters: all of them together, each only
 *  when it is set. `entry` is not a filter. */
export function matchesQuery(e: Entry, q: LabQuery): boolean {
  if (q.roadmap !== null && (e.roadmap_id || '') !== q.roadmap) return false;
  if (q.topic && q.topic !== 'all' && normalizeTopic(e.topic) !== q.topic) return false;
  if (q.type && q.type !== 'all') {
    const type = typeof e.type === 'string' ? e.type.trim().toLowerCase() : '';
    if (type !== q.type) return false;
  }
  return true;
}

/** The classifieds' order for an address: every announcement newest first
 *  (paperOrder), the filters applied, then the `entry` one moved to the front
 *  when the filters let it through. `fromLetter` is true when that entry
 *  leads and is not the newest announcement of all: its kicker then says so. */
export function letterOrder(entries: Entry[], q: LabQuery): { entries: Entry[]; fromLetter: boolean } {
  const all = paperOrder(entries || []);
  const filtered = all.filter((e) => matchesQuery(e, q));
  if (q.entry) {
    const at = filtered.findIndex((e) => e.id === q.entry);
    if (at > 0) filtered.unshift(...filtered.splice(at, 1));
  }
  const lead = filtered[0];
  const fromLetter = !!q.entry && !!lead && lead.id === q.entry && all[0]?.id !== q.entry;
  return { entries: filtered, fromLetter };
}
