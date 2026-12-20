// Shared roadmap-row shapes for the control-room announcements panel: the
// public projection the proxy serves and the publish guard both sides
// enforce. Token-free on purpose, so the browser client can import it
// without ever pulling the server's credential handling into its bundle.

const ROADMAP_STATES = new Set(['idea', 'now', 'next', 'later', 'done']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A roadmap row the panel shows: public fields plus the entries roll-up.
 *  `notes` and `refs` are private and never leave the proxy. */
export interface PanelRoadmapItem {
  id: string;
  title: string;
  state: string;
  summary: string | null;
  entries: { count: number; last_date: string | null; last_id: string | null };
}

/** The publish button is dead while the item already links an entry: the
 *  server re-checks before writing, so a second publish answers 409. */
export function isPublishable(item: Pick<PanelRoadmapItem, 'entries'>): boolean {
  return (item.entries?.count ?? 0) === 0;
}

/** Strip the private columns a poisoned upstream row might carry. The panel
 *  lists public fields only; the draft preview renders from the owner's own
 *  form input, never from stored private text. */
export function stripPrivateItem(item: unknown): PanelRoadmapItem {
  const row = isRecord(item) ? item : {};
  const entries = isRecord(row['entries']) ? row['entries'] : {};
  const count = typeof entries['count'] === 'number' ? entries['count'] : 0;
  return {
    id: typeof row['id'] === 'string' ? row['id'] : '',
    title: typeof row['title'] === 'string' ? row['title'] : '',
    state: typeof row['state'] === 'string' && ROADMAP_STATES.has(row['state']) ? row['state'] : 'idea',
    summary: typeof row['summary'] === 'string' ? row['summary'] : null,
    entries: {
      count,
      last_date: typeof entries['last_date'] === 'string' ? entries['last_date'] : null,
      last_id: typeof entries['last_id'] === 'string' ? entries['last_id'] : null,
    },
  };
}
