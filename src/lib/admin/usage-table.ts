// The control-room agent-use table: per Bogota day, messages received and
// sent plus one row per provider+model with calls, failures and token
// totals. A separate module because panel-client.ts sits near the file-size
// gate; panel-client imports `renderUsageSection` and calls it from
// `renderAnalytics` like the funnel and installs tables.
//
// Providers that never report tokens (speech-to-text, the messaging API, a
// model answer without a usage report) render the `unknown` label in the
// tokens cell — never a zero estimate. Every cell is built with
// textContent, never innerHTML, because provider and model labels ride in
// from the worker.

/** One provider+model row inside a day, as the API answers it. */
export interface UsagePayloadProvider {
  provider?: unknown;
  model?: unknown;
  calls?: unknown;
  failed?: unknown;
  in?: unknown;
  out?: unknown;
  unknown?: unknown;
}

/** One day of totals, as the API answers it. */
export interface UsagePayloadDay {
  day?: unknown;
  received?: unknown;
  sent?: unknown;
  sendFailed?: unknown;
  providers?: unknown;
}

/** The agent-use table strings: every user-visible word rides in the page
 *  dataset. Missing keys fall back to plain words, like the upload strings. */
export interface AdminUsageStrings {
  analyticsUsageUnknown?: string;
  thDay?: string;
  thReceived?: string;
  thSent?: string;
  thProvider?: string;
  thCalls?: string;
  thTokens?: string;
  thCount?: string;
}

interface UsageRenderProvider {
  provider: string;
  model: string;
  calls: number;
  failed: number;
  tokens: string;
}

interface UsageRenderDay {
  day: string;
  received: number;
  sent: string;
  providers: UsageRenderProvider[];
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function tokensOf(p: UsagePayloadProvider, unknownLabel: string): string {
  const input = typeof p.in === 'number' && Number.isFinite(p.in) && p.in >= 0 ? Math.floor(p.in) : null;
  const output = typeof p.out === 'number' && Number.isFinite(p.out) && p.out >= 0 ? Math.floor(p.out) : null;
  if (input === null || output === null) return unknownLabel;
  const base = `${input} in · ${output} out`;
  return p.unknown === true ? `${base} · ${unknownLabel}` : base;
}

/** Normalize one payload day: provider rows keep their order, day rows
 *  sort oldest first. A day with no activity at all reads as a zero row so
 *  the window never shows gaps as missing data. */
export function sortUsageDays(days: UsagePayloadDay[], unknownLabel: string): UsageRenderDay[] {
  const clean = days.map((d) => {
    const providers = Array.isArray(d.providers) ? (d.providers as UsagePayloadProvider[]) : [];
    const sent = num(d.sent);
    const sendFailed = num(d.sendFailed);
    return {
      day: text(d.day),
      received: num(d.received),
      sent: sendFailed > 0 ? `${sent} / ${sendFailed}` : String(sent),
      providers: providers.map((p) => {
        const calls = num(p.calls);
        const failed = num(p.failed);
        return {
          provider: text(p.provider),
          model: text(p.model),
          calls,
          failed,
          tokens: tokensOf(p, unknownLabel),
        };
      }),
    };
  });
  clean.sort((a, b) => (a.day === b.day ? 0 : a.day < b.day ? -1 : 1));
  return clean;
}

/** Fill the agent-use table (or hide it when there is nothing to show).
 *  Absent without throwing when the page carries no usage table. */
export function renderUsageTable(s: AdminUsageStrings, days: UsagePayloadDay[]): void {
  const table = document.getElementById('admin-analytics-usage-table');
  const body = document.getElementById('admin-analytics-usage');
  if (!table || !body) return;
  const unknownLabel = s.analyticsUsageUnknown ?? 'not reported';
  const rows = sortUsageDays(days, unknownLabel);
  const active = rows.filter((r) => r.received > 0 || r.sent !== '0' || r.providers.length > 0);
  body.textContent = '';
  if (active.length === 0) {
    table.hidden = true;
    return;
  }
  const headers = {
    day: s.thDay ?? 'Day',
    received: s.thReceived ?? 'Received',
    sent: s.thSent ?? 'Sent / failed',
    provider: s.thProvider ?? 'Provider · model',
    calls: s.thCalls ?? 'Calls / failed',
    tokens: s.thTokens ?? 'Tokens in · out',
  };
  const cell = (value: string, label: string): HTMLTableCellElement => {
    const td = document.createElement('td');
    td.textContent = value === '' ? '—' : value;
    td.dataset['label'] = label;
    return td;
  };
  for (const row of rows) {
    if (row.providers.length === 0) {
      const tr = document.createElement('tr');
      tr.append(
        cell(row.day, headers.day),
        cell(String(row.received), headers.received),
        cell(row.sent, headers.sent),
        cell('', headers.provider),
        cell('', headers.calls),
        cell('', headers.tokens),
      );
      body.appendChild(tr);
      continue;
    }
    for (const p of row.providers) {
      const tr = document.createElement('tr');
      tr.append(
        cell(row.day, headers.day),
        cell(String(row.received), headers.received),
        cell(row.sent, headers.sent),
        cell(`${p.provider} · ${p.model}`, headers.provider),
        cell(p.failed > 0 ? `${p.calls} / ${p.failed}` : String(p.calls), headers.calls),
        cell(p.tokens, headers.tokens),
      );
      body.appendChild(tr);
    }
  }
  table.hidden = false;
}

/** Clear and hide the agent-use table: a failed or unconfigured usage read
 *  never leaves stale rows behind, and never touches the analytics notice. */
export function hideUsageTable(): void {
  const table = document.getElementById('admin-analytics-usage-table');
  const body = document.getElementById('admin-analytics-usage');
  if (body) body.textContent = '';
  if (table) table.hidden = true;
}

/** One usage window: fetch the day totals from the worker proxy and render
 *  them. Any failure hides the table and leaves the analytics section
 *  untouched — usage is a courtesy beside the funnel tables. */
export async function renderUsageSection(s: AdminUsageStrings, win: number): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`/api/admin-usage?window=${win}`);
  } catch {
    hideUsageTable();
    return;
  }
  let data: Record<string, unknown> | null = null;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = null;
  }
  if (!res.ok || !data || data['ok'] !== true || !Array.isArray(data['days'])) {
    hideUsageTable();
    return;
  }
  renderUsageTable(s, data['days'] as UsagePayloadDay[]);
}
