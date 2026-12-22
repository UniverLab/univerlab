// The WhatsApp contacts view: active contacts first, hostile names as
// plain text, stage and news-permission filters, an ordered trail and a
// download that only ever carries contacts with news permission.
import {
  ACTIVE_WINDOW_MS,
  buildGrantedCsv,
  contactStages,
  countContacts,
  fetchAllContacts,
  fetchTrail,
  filterContacts,
  formatRelativeTime,
  isContactActive,
  normalizeContact,
  renderContactsTable,
  renderTrail,
  sortContactsActiveFirst,
  type ContactRow,
} from '../lib/admin/contacts';
import { admin as enAdmin } from '../i18n/en-admin';
import { admin as esAdmin } from '../i18n/es-admin';

const NOW = 1_800_000_000_000;

function row(extra: Partial<ContactRow> = {}): ContactRow {
  return {
    phone: '573001112222',
    name: 'Ada',
    origin: 'direct',
    stage: 'booking_started',
    lastAction: 'reason',
    lastActionAt: NOW - 60_000,
    lastAt: NOW - 60_000,
    newsStatus: 'none',
    ...extra,
  };
}

function mountTable(): void {
  document.body.innerHTML =
    '<table id="admin-contacts-table" hidden><tbody id="admin-contacts-rows"></tbody></table>' +
    '<div id="admin-contacts-trail" hidden><h3 id="admin-contacts-trail-title"></h3>' +
    '<ul id="admin-contacts-trail-list"></ul></div>';
}

function phones(): string[] {
  return [...document.querySelectorAll('#admin-contacts-rows tr td:nth-child(2)')].map((td) => td.textContent ?? '');
}

beforeEach(() => {
  document.body.innerHTML = '';
  jest.restoreAllMocks();
});

const ROW = {
  phone: '573001112222',
  name: 'Ada',
  last_at: NOW - 1000,
  last_action_at: NOW - 1000,
  stage: 'booking_started',
  news_status: 'granted',
};

describe('active ordering', () => {
  it('lists active contacts first, keeping the worker order inside each group', () => {
    mountTable();
    const fresh = row({ phone: 'fresh', lastAt: NOW - 1000, lastActionAt: NOW - 1000 });
    const older = row({ phone: 'older', lastAt: NOW - ACTIVE_WINDOW_MS - 1000, lastActionAt: NOW - ACTIVE_WINDOW_MS });
    const stale = row({ phone: 'stale', lastAt: 0, lastActionAt: null });
    // The worker answers newest first: stale would sort last by age alone.
    renderContactsTable({}, [stale, older, fresh], () => {}, NOW);
    expect(phones()).toEqual(['fresh', 'stale', 'older']);
  });

  it('treats the seven-day edge as idle and counts the card line', () => {
    expect(isContactActive(NOW - ACTIVE_WINDOW_MS, NOW)).toBe(false);
    expect(isContactActive(NOW - ACTIVE_WINDOW_MS + 1000, NOW)).toBe(true);
    expect(isContactActive(0, NOW)).toBe(false);
    const rows = [row({ lastAt: NOW - 1000 }), row({ lastAt: 0 })];
    expect(countContacts(rows, NOW)).toEqual({ active: 1, total: 2 });
    expect(sortContactsActiveFirst(rows, NOW)[0]?.phone).toBe('573001112222');
  });

  it('drops rows without a phone instead of rendering a blank line', () => {
    expect(normalizeContact({ name: 'Nobody' })).toBeNull();
    expect(normalizeContact(null)).toBeNull();
    expect(normalizeContact({ phone: '  p1  ', last_at: -5 })?.lastAt).toBe(0);
  });
});

describe('untrusted text', () => {
  it('renders a hostile name as text, never as markup', () => {
    mountTable();
    const hostile = '<img src=x onerror=alert(1)>';
    renderContactsTable({}, [row({ name: hostile })], () => {}, NOW);
    expect(document.querySelector('#admin-contacts-rows img')).toBeNull();
    const nameCell = document.querySelector('#admin-contacts-rows tr td');
    expect(nameCell?.textContent).toBe(hostile);
    // The stage rides in from visitors too.
    const chip = document.querySelector('#admin-contacts-rows .wa-stage');
    expect(chip?.textContent).toBe('booking_started');
  });

  it('shows each contact permission to receive news as text', () => {
    mountTable();
    renderContactsTable(
      { contactsThNews: 'News' },
      [row({ newsStatus: 'granted' }), row({ phone: 'p2', newsStatus: '<b>asked</b>' })],
      () => {},
      NOW,
    );
    const news = [...document.querySelectorAll('#admin-contacts-rows tr td:nth-child(4)')].map(
      (td) => td.textContent ?? '',
    );
    expect(news).toEqual(['granted', '<b>asked</b>']);
    expect(document.querySelector('#admin-contacts-rows b')).toBeNull();
  });

  it('renders a hostile trail detail as text in worker order', () => {
    mountTable();
    renderTrail(
      {},
      row({ name: 'Ada' }),
      [
        { action: 'reason', detail: '<b>morning</b>', at: 1000 },
        { action: '<script>alert(1)</script>', detail: null, at: 2000 },
      ],
      NOW,
    );
    expect(document.querySelector('#admin-contacts-trail script')).toBeNull();
    const items = [...document.querySelectorAll('#admin-contacts-trail-list li')];
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('reason');
    expect(items[0]?.textContent).toContain('<b>morning</b>');
    expect(items[1]?.textContent).toContain('<script>alert(1)</script>');
    expect(document.getElementById('admin-contacts-trail-title')?.textContent).toBe('Trail for Ada');
  });
});

describe('filters', () => {
  const rows = [
    row({ phone: 'p1', name: 'Ada Mar', stage: 'booking_started', newsStatus: 'granted' }),
    row({ phone: 'p2', name: 'Luis', stage: 'handoff', newsStatus: 'asked' }),
    row({ phone: 'p3', name: 'Ada Luz', stage: 'booking_started', newsStatus: 'declined' }),
  ];

  it('searches name and phone, and filters by stage and news permission', () => {
    expect(filterContacts(rows, { query: 'ada', stage: 'all', news: 'all' }).map((r) => r.phone)).toEqual(['p1', 'p3']);
    expect(filterContacts(rows, { query: 'P2', stage: 'all', news: 'all' }).map((r) => r.phone)).toEqual(['p2']);
    expect(filterContacts(rows, { query: '', stage: 'booking_started', news: 'all' }).map((r) => r.phone)).toEqual([
      'p1',
      'p3',
    ]);
    expect(filterContacts(rows, { query: '', stage: 'all', news: 'granted' }).map((r) => r.phone)).toEqual(['p1']);
    expect(filterContacts(rows, { query: 'ada', stage: 'booking_started', news: 'declined' }).map((r) => r.phone)).toEqual([
      'p3',
    ]);
  });

  it('lists the distinct stages present', () => {
    expect(contactStages(rows)).toEqual(['booking_started', 'handoff']);
    expect(contactStages([])).toEqual([]);
  });
});

describe('granted-only download', () => {
  it('serializes granted contacts with a BOM and never the others', () => {
    const csv = buildGrantedCsv([
      row({ phone: 'granted-1', name: 'Ada "La Voz", Jr', newsStatus: 'granted' }),
      row({ phone: 'asked-1', name: 'Luis', newsStatus: 'asked' }),
      row({ phone: 'none-1', name: 'Noa', newsStatus: 'none' }),
      row({ phone: 'declined-1', name: 'Eli', newsStatus: 'declined' }),
      row({ phone: 'withdrawn-1', name: 'Uma', newsStatus: 'withdrawn' }),
      row({ phone: 'granted-2', name: 'Mia', newsStatus: 'granted' }),
    ]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('granted-1');
    expect(csv).toContain('granted-2');
    expect(csv).toContain('"Ada ""La Voz"", Jr"');
    for (const phone of ['asked-1', 'none-1', 'declined-1', 'withdrawn-1']) {
      expect(csv).not.toContain(phone);
    }
    expect(csv).not.toContain('Luis');
  });
});

describe('relative time', () => {
  const s = {
    relNow: 'just now',
    relMinuteOne: '{n} min ago',
    relMinuteOther: '{n} min ago',
    relHourOne: '{n} h ago',
    relHourOther: '{n} h ago',
    relDayOne: '{n} day ago',
    relDayOther: '{n} days ago',
  };
  it('reads minutes, hours and days in the view language', () => {
    expect(formatRelativeTime(null, NOW, s)).toBe('just now');
    expect(formatRelativeTime(NOW + 1000, NOW, s)).toBe('just now');
    expect(formatRelativeTime(NOW - 60_000, NOW, s)).toBe('1 min ago');
    expect(formatRelativeTime(NOW - 5 * 60_000, NOW, s)).toBe('5 min ago');
    expect(formatRelativeTime(NOW - 60 * 60_000, NOW, s)).toBe('1 h ago');
    expect(formatRelativeTime(NOW - 3 * 60 * 60_000, NOW, s)).toBe('3 h ago');
    expect(formatRelativeTime(NOW - 24 * 60 * 60_000, NOW, s)).toBe('1 day ago');
    expect(formatRelativeTime(NOW - 9 * 24 * 60 * 60_000, NOW, s)).toBe('9 days ago');
  });
});

describe('worker reads', () => {
  function bodyOf(value: unknown): Response {
    return { ok: true, status: 200, json: async () => value } as unknown as Response;
  }

  it('follows the cursor until the worker closes the pages', async () => {
    const fetchMock = jest.fn(async (url: string) => {
      if (url === '/api/admin-contacts?limit=100') return bodyOf({ ok: true, contacts: [ROW], nextCursor: '1' });
      if (url === '/api/admin-contacts?limit=100&cursor=1') return bodyOf({ ok: true, contacts: [], nextCursor: null });
      throw new Error(`unexpected fetch ${url}`);
    });
    const rows = await fetchAllContacts(fetchMock as unknown as typeof fetch);
    expect(rows).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws instead of rendering an empty list when the worker is down', async () => {
    await expect(fetchAllContacts(jest.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch)).rejects.toThrow(
      'unavailable'
    );
    await expect(fetchAllContacts(jest.fn(async () => bodyOf({ ok: false })) as unknown as typeof fetch)).rejects.toThrow(
      'unavailable'
    );
  });

  it('fetches the trail with the phone in the POST body', async () => {
    const fetchMock = jest.fn(async () => bodyOf({ ok: true, contact: ROW, events: [] }));
    await fetchTrail('573001112222', fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/admin-contacts');
    expect(String(init.body)).toBe(JSON.stringify({ phone: '573001112222' }));
    expect(url).not.toContain('573001112222');
  });

  it('returns null when the trail read fails', async () => {
    expect(await fetchTrail('p1', jest.fn(async () => { throw new Error('down'); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe('i18n parity', () => {
  function keys(value: unknown, path: string, out: string[]): void {
    if (typeof value === 'string') {
      out.push(path);
      return;
    }
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        keys(child, path === '' ? key : `${path}.${key}`, out);
      }
    }
  }

  it('keeps every admin key, including the contacts view, in both languages', () => {
    const enKeys: string[] = [];
    const esKeys: string[] = [];
    keys(enAdmin, '', enKeys);
    keys(esAdmin, '', esKeys);
    expect(enKeys.sort()).toEqual(esKeys.sort());
    for (const key of [
      'whatsappTitle',
      'whatsappCardLine',
      'openWhatsapp',
      'contactsSearchLabel',
      'contactsStageLabel',
      'contactsNewsLabel',
      'contactsThName',
      'contactsThPhone',
      'contactsThLast',
      'contactsThSeen',
      'contactsTrailTitle',
      'contactsCsv',
      'contactsCsvFilename',
      'contactsUnavailable',
      'relDayOther',
    ]) {
      expect(enKeys).toContain(key);
    }
  });
});
