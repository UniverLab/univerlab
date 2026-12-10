// The control-room WhatsApp funnel table: per day and per origin, how many
// conversations reached each booking stage, with handoffs as separate rows
// under the `wa_handoff` event. A separate module because panel-client.ts
// sits near the file-size gate; panel-client imports `renderWaTable` and
// calls it from `renderAnalytics` like the funnel and installs tables.
//
// Every string rides in the page dataset so both languages share this
// module; every row is built with textContent, never innerHTML, because
// origin codes ride in from visitors.

/** One aggregate WhatsApp funnel row as the API answers it. */
export interface WaPayloadRow {
  day?: unknown;
  event?: unknown;
  stage?: unknown;
  origin?: unknown;
  count?: unknown;
}

/** The WhatsApp table strings: every user-visible word rides in the page
 *  dataset. Missing keys fall back to plain words, like the upload strings. */
export interface AdminWaStrings {
  analyticsWaTitle?: string;
  analyticsWaHandoff?: string;
  thDay?: string;
  thStage?: string;
  thOrigin?: string;
  thCount?: string;
}

/** The six booking stages in funnel order; handoffs render after them. */
export const WA_STAGE_ORDER = [
  'first_contact',
  'reason_classified',
  'booking_started',
  'slot_held',
  'payment_verified',
  'booking_confirmed',
] as const;

function stageRank(event: string, stage: string): number {
  if (event === 'wa_handoff') return WA_STAGE_ORDER.length;
  const at = (WA_STAGE_ORDER as readonly string[]).indexOf(stage);
  return at === -1 ? WA_STAGE_ORDER.length : at;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
}

export interface WaRenderRow {
  day: string;
  event: string;
  stage: string;
  origin: string;
  count: number;
}

/** Normalize one payload row, then sort by day, funnel order and origin. */
export function sortWaRows(rows: WaPayloadRow[]): WaRenderRow[] {
  const clean = rows.map((r) => ({
    day: text(r.day),
    event: text(r.event),
    stage: text(r.stage),
    origin: text(r.origin),
    count: num(r.count),
  }));
  clean.sort((a, b) => {
    if (a.day !== b.day) return a.day < b.day ? -1 : 1;
    const rank = stageRank(a.event, a.stage) - stageRank(b.event, b.stage);
    if (rank !== 0) return rank;
    if (a.stage !== b.stage) return a.stage < b.stage ? -1 : 1;
    if (a.origin !== b.origin) return a.origin < b.origin ? -1 : 1;
    return b.count - a.count;
  });
  return clean;
}

/** Fill the WhatsApp funnel table (or hide it when there is nothing to
 *  show). Handoff rows are not stages: they read `handoff · <phase/route>`.
 *  Absent without throwing when the page carries no WhatsApp table. */
export function renderWaTable(s: AdminWaStrings, rows: WaPayloadRow[]): void {
  const table = document.getElementById('admin-analytics-wa-table');
  const body = document.getElementById('admin-analytics-wa');
  if (!table || !body) return;
  const sorted = sortWaRows(rows);
  body.textContent = '';
  if (sorted.length === 0) {
    table.hidden = true;
    return;
  }
  const handoff = s.analyticsWaHandoff ?? 'handoff';
  const headers = {
    day: s.thDay ?? 'Day',
    stage: s.thStage ?? 'Stage',
    origin: s.thOrigin ?? 'Origin',
    count: s.thCount ?? 'Count',
  };
  const cell = (value: string, label: string): HTMLTableCellElement => {
    const td = document.createElement('td');
    td.textContent = value;
    td.dataset['label'] = label;
    return td;
  };
  for (const row of sorted) {
    const stage = row.event === 'wa_handoff' ? `${handoff} · ${row.stage}` : row.stage;
    const tr = document.createElement('tr');
    tr.append(
      cell(row.day === '' ? '—' : row.day, headers.day),
      cell(stage === '' ? '—' : stage, headers.stage),
      cell(row.origin === '' ? '—' : row.origin, headers.origin),
      cell(String(row.count), headers.count),
    );
    body.appendChild(tr);
  }
  table.hidden = false;
}
