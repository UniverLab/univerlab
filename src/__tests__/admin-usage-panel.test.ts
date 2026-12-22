// The control-room agent-use table: one row per provider and model beside
// the day's message counts, an explicit label when a provider reports no
// tokens, and a hidden table — never zero rows — when the read fails or the
// door is unconfigured.
import { hideUsageTable, renderUsageSection, renderUsageTable, sortUsageDays } from '../lib/admin/usage-table';

function mount(): void {
  document.body.innerHTML =
    '<table id="admin-analytics-usage-table" hidden><tbody id="admin-analytics-usage"></tbody></table>';
}

const STRINGS = {
  analyticsUsageUnknown: 'not reported',
  thDay: 'Day',
  thReceived: 'Received',
  thSent: 'Sent / failed',
  thProvider: 'Provider · model',
  thCalls: 'Calls / failed',
  thTokens: 'Tokens in · out',
};

function bodyOf(value: unknown): Response {
  return { ok: true, status: 200, json: async () => value } as unknown as Response;
}

beforeEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

describe('usage table rows', () => {
  it('renders one row per provider with message counts and token totals', () => {
    mount();
    renderUsageTable(STRINGS, [
      {
        day: '2026-12-20',
        received: 3,
        sent: 2,
        sendFailed: 0,
        providers: [
          { provider: 'workers-ai', model: '@cf/x', calls: 2, failed: 0, in: 10, out: 4, unknown: false },
          { provider: 'meta', model: 'm', calls: 1, failed: 1, in: 5, out: 2, unknown: false },
        ],
      },
    ]);
    const table = document.getElementById('admin-analytics-usage-table') as HTMLTableElement;
    expect(table.hidden).toBe(false);
    const rows = [...document.querySelectorAll('#admin-analytics-usage tr')];
    expect(rows).toHaveLength(2);
    expect(rows[0]?.textContent).toBe('2026-12-2032workers-ai · @cf/x210 in · 4 out');
    expect(rows[1]?.textContent).toBe('2026-12-2032meta · m1 / 15 in · 2 out');
  });

  it('reads the unknown label instead of zero when a provider reports no tokens', () => {
    mount();
    renderUsageTable(STRINGS, [
      {
        day: '2026-12-20',
        received: 1,
        sent: 1,
        sendFailed: 0,
        providers: [
          { provider: 'workers-ai', model: '@cf/whisper', calls: 1, failed: 0, in: null, out: null, unknown: true },
          { provider: 'meta-messaging', model: 'whatsapp', calls: 1, failed: 0, in: null, out: null, unknown: true },
        ],
      },
    ]);
    const cells = [...document.querySelectorAll('#admin-analytics-usage tr td')];
    expect(cells.filter((c) => c.textContent === 'not reported')).toHaveLength(2);
  });

  it('marks partially reported tokens while keeping the measured numbers', () => {
    const [day] = sortUsageDays(
      [{ day: '2026-12-20', received: 1, sent: 0, sendFailed: 0, providers: [{ provider: 'p', model: 'm', calls: 2, failed: 0, in: 3, out: 1, unknown: true }] }],
      'not reported'
    );
    expect(day?.providers[0]?.tokens).toBe('3 in · 1 out · not reported');
  });

  it('keeps a day row with blanks when the day has messages but no providers', () => {
    mount();
    renderUsageTable(STRINGS, [{ day: '2026-12-20', received: 2, sent: 1, sendFailed: 0, providers: [] }]);
    const table = document.getElementById('admin-analytics-usage-table') as HTMLTableElement;
    expect(table.hidden).toBe(false);
    expect(document.querySelector('#admin-analytics-usage tr')?.textContent).toBe('2026-12-2021———');
  });

  it('hides the table when every day is empty', () => {
    document.body.innerHTML =
      '<table id="admin-analytics-usage-table"><tbody id="admin-analytics-usage"><tr><td>stale</td></tr></tbody></table>';
    renderUsageTable(STRINGS, [{ day: '2026-12-20', received: 0, sent: 0, sendFailed: 0, providers: [] }]);
    expect((document.getElementById('admin-analytics-usage-table') as HTMLTableElement).hidden).toBe(true);
    expect(document.getElementById('admin-analytics-usage')?.textContent).toBe('');
  });

  it('is absent without throwing when the page carries no usage table', () => {
    expect(() => renderUsageTable(STRINGS, [])).not.toThrow();
    expect(() => hideUsageTable()).not.toThrow();
  });
});

describe('usage section fetch', () => {
  function stubUsage(usage: () => Promise<unknown>): jest.Mock {
    const fetchMock = jest.fn().mockImplementation((url: string) => {
      if (url.startsWith('/api/admin-usage')) return usage();
      return Promise.reject(new Error(`unexpected fetch ${url}`));
    });
    (globalThis as Record<string, unknown>)['fetch'] = fetchMock;
    return fetchMock;
  }

  it('asks the worker proxy for the window and renders its days', async () => {
    mount();
    const fetchMock = stubUsage(() =>
      Promise.resolve(
        bodyOf({
          ok: true,
          window: 7,
          days: [{ day: '2026-12-20', received: 1, sent: 0, sendFailed: 0, providers: [] }],
        })
      )
    );
    await renderUsageSection(STRINGS, 7);
    expect(fetchMock).toHaveBeenCalledWith('/api/admin-usage?window=7');
    expect((document.getElementById('admin-analytics-usage-table') as HTMLTableElement).hidden).toBe(false);
  });

  it('hides the table when the door is unreachable, without touching analytics', async () => {
    document.body.innerHTML =
      '<table id="admin-analytics-usage-table"><tbody id="admin-analytics-usage"><tr><td>stale</td></tr></tbody></table>' +
      '<p id="admin-analytics-notice" hidden></p>';
    stubUsage(() => Promise.reject(new Error('down')));
    await renderUsageSection(STRINGS, 30);
    expect((document.getElementById('admin-analytics-usage-table') as HTMLTableElement).hidden).toBe(true);
    expect((document.getElementById('admin-analytics-notice') as HTMLElement).hidden).toBe(true);
  });

  it('hides the table when the door answers unconfigured', async () => {
    mount();
    stubUsage(() => Promise.resolve(bodyOf({ ok: false, state: 'unconfigured', window: 30 })));
    await renderUsageSection(STRINGS, 30);
    expect((document.getElementById('admin-analytics-usage-table') as HTMLTableElement).hidden).toBe(true);
  });
});
