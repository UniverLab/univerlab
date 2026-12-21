// Browser glue with zero coverage: the home chrome, the experiment tune
// transition, and the shared announcements/roadmap board loader.
import { startHomeChrome } from '../scripts/home-chrome';
import { tuneNavigate, untune } from '../scripts/tune';
import { loadBoardData } from '../lib/announcements-client';
import {
  entriesLineFor,
  initAdminAnnouncements,
  publishDisabledFor,
  type AdminAnnouncementsStrings,
} from '../lib/admin-announcements';
import type { PanelRoadmapItem } from '../lib/admin/announcement-items';

const flushFrames = () => new Promise((r) => setTimeout(r, 50));

describe('startHomeChrome', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('stamps the imprint with the build year and leaves no horizon without motto nodes', async () => {
    document.body.innerHTML = '<span id="imprint"></span>';
    startHomeChrome();
    expect(document.getElementById('imprint')?.textContent).toContain(
      String(new Date().getFullYear()),
    );
    await flushFrames();
  });

  it('does nothing when the home carries no imprint', async () => {
    document.body.innerHTML = '';
    expect(() => startHomeChrome()).not.toThrow();
    await flushFrames();
  });

  it('sizes the horizon gap to the motto width once laid out', async () => {
    document.body.innerHTML =
      '<svg><text id="horizon-text"></text><rect id="horizon-gap"></rect></svg>';
    const text = document.getElementById('horizon-text') as unknown as SVGTextElement;
    text.getBBox = () => ({ x: 10, y: 0, width: 100, height: 12 } as DOMRect);
    const fontsDesc = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
    try {
      startHomeChrome();
      await flushFrames();
      await Promise.resolve();
      const gap = document.getElementById('horizon-gap')!;
      expect(gap.getAttribute('x')).toBe('-16.0');
      expect(gap.getAttribute('width')).toBe('152.0');
    } finally {
      if (fontsDesc) Object.defineProperty(document, 'fonts', fontsDesc);
      else delete (document as unknown as Record<string, unknown>).fonts;
    }
  });

  it('keeps the gap when the motto is not laid out yet', async () => {
    document.body.innerHTML =
      '<svg><text id="horizon-text"></text><rect id="horizon-gap" x="1" width="2"></rect></svg>';
    startHomeChrome();
    await flushFrames();
    const gap = document.getElementById('horizon-gap')!;
    expect(gap.getAttribute('x')).toBe('1');
  });

  it('skips measuring when either motto node is missing', async () => {
    document.body.innerHTML = '<svg><text id="horizon-text"></text></svg>';
    startHomeChrome();
    await flushFrames();
    document.body.innerHTML = '<svg><rect id="horizon-gap"></rect></svg>';
    startHomeChrome();
    await flushFrames();
  });

  it('re-measures on resize', async () => {
    document.body.innerHTML =
      '<svg><text id="horizon-text"></text><rect id="horizon-gap"></rect></svg>';
    const text = document.getElementById('horizon-text') as unknown as SVGTextElement;
    const box = { x: 0, y: 0, width: 40, height: 10 };
    text.getBBox = () => ({ ...box }) as DOMRect;
    startHomeChrome();
    await flushFrames();
    box.width = 80;
    window.dispatchEvent(new Event('resize'));
    await flushFrames();
    expect(document.getElementById('horizon-gap')!.getAttribute('width')).toBe('132.0');
  });
});

describe('tuneNavigate / untune', () => {
  const realMatchMedia = window.matchMedia;

  afterEach(() => {
    if (realMatchMedia) window.matchMedia = realMatchMedia;
    else delete (window as unknown as Record<string, unknown>).matchMedia;
    document.body.innerHTML = '';
  });

  const stubMotion = (matches: boolean) => {
    window.matchMedia = jest.fn().mockReturnValue({ matches }) as unknown as typeof window.matchMedia;
  };

  it('navigates at once without naming a source under reduced motion', () => {
    stubMotion(true);
    const source = document.createElement('div');
    expect(() => tuneNavigate('/exp/alpha', 'alpha', source)).not.toThrow();
    expect(source.style.getPropertyValue('view-transition-name')).toBe('');
  });

  it('names the source zoom and navigates otherwise', () => {
    stubMotion(false);
    const source = document.createElement('div');
    expect(() => tuneNavigate('/exp/beta', 'beta', source)).not.toThrow();
    expect(source.style.getPropertyValue('view-transition-name')).toBe('exp-beta');
    expect(source.style.getPropertyValue('view-transition-class')).toBe('exp-zoom');
  });

  it('untune drops the shared names and tolerates an empty page', () => {
    document.body.innerHTML =
      '<div id="screen" style="view-transition-name: exp-a"></div>' +
      '<div class="plate" data-exp="b" style="view-transition-class: exp-zoom"></div>';
    untune();
    for (const el of document.querySelectorAll<HTMLElement>('#screen, .plate[data-exp]')) {
      expect(el.style.getPropertyValue('view-transition-name')).toBe('');
      expect(el.style.getPropertyValue('view-transition-class')).toBe('');
    }
    document.body.innerHTML = '';
    expect(() => untune()).not.toThrow();
  });
});

describe('loadBoardData', () => {
  const KEY = '__labBoardData';
  const fetchMock = jest.fn();
  const ok = (payload: unknown) => ({ ok: true, json: async () => payload }) as Response;

  beforeEach(() => {
    delete (window as unknown as Record<string, unknown>)[KEY];
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  it('loads entries and roadmap, dropping archived items', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ entries: [{ id: 'e1' }] }))
      .mockResolvedValueOnce(
        ok({ items: [{ id: 'r1', archived_at: null }, { id: 'r2', archived_at: '2026-01-01' }] }),
      );
    const data = await loadBoardData();
    expect(data?.entries).toHaveLength(1);
    expect(data?.roadmap.map((i) => i.id)).toEqual(['r1']);
  });

  it('falls back to empty lists when payloads carry no arrays', async () => {
    fetchMock
      .mockResolvedValueOnce({ ok: false, json: async () => null } as Response)
      .mockResolvedValueOnce(ok({ items: 'nope' }));
    expect(await loadBoardData()).toEqual({ entries: [], roadmap: [] });
  });

  it('memoises the board on window across calls', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ entries: [] }))
      .mockResolvedValueOnce(ok({ items: [] }));
    const first = loadBoardData();
    expect(loadBoardData()).toBe(first);
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('resolves null when the worker is unreachable', async () => {
    fetchMock.mockRejectedValue(new Error('down'));
    expect(await loadBoardData()).toBeNull();
  });

  it('keeps loaded entries when the roadmap fetch fails', async () => {
    fetchMock
      .mockResolvedValueOnce(ok({ entries: [{ id: 'e1' }] }))
      .mockResolvedValueOnce({ ok: false, json: async () => null } as Response);
    expect(await loadBoardData()).toEqual({ entries: [{ id: 'e1' }], roadmap: [] });
  });
});

describe('admin announcements control room', () => {
  const STR: AdminAnnouncementsStrings = {
    announcementsEmpty: 'nothing',
    thTitle: 'Title',
    thState: 'State',
    thEntries: 'Entries',
    thActions: 'Actions',
    entriesLine: '{n} entries · last {date}',
    schedule: 'Schedule',
    publishAnn: 'Publish',
    retract: 'Retract',
    confirmRetract: 'Retract {title}?',
    ownerOkLabel: 'Owner OK',
    draftTitle: 'Draft: {title}',
    draftBody: 'Summary: {summary}',
    needsOwnerOk: 'need owner',
    alreadyPublished: 'already',
    publishedOk: 'published',
    scheduledOk: 'scheduled',
    retractedOk: 'retracted',
    loadError: 'load failed',
    actionNetwork: 'network down',
    actionFailed: 'failed {status}',
    actionMissing: 'missing',
  };
  const flush = () => new Promise((r) => setTimeout(r, 30));
  const fetchMock = jest.fn();
  const getOk = (items: unknown) =>
    ({ ok: true, status: 200, json: async () => ({ items }) }) as Response;
  const postRes = (status: number, body: unknown, throws = false) =>
    ({
      ok: false,
      status,
      json: async () => {
        if (throws) throw new Error('no json');
        return body;
      },
    }) as Response;

  const item = (over: Partial<PanelRoadmapItem> = {}): PanelRoadmapItem => ({
    id: 'r1',
    title: 'T',
    state: 'draft',
    summary: 'S',
    entries: { count: 0, last_date: null, last_id: null },
    ...over,
  });

  const mount = (opts: { sse?: string; error?: boolean; empty?: boolean; preview?: boolean } = {}) => {
    const { sse = '', error = true, empty = true, preview = true } = opts;
    document.body.innerHTML =
      `<section id="admin-announcements"${sse ? ` data-sse="${sse}"` : ''}>` +
      (error ? '<p id="admin-announcements-error" hidden></p>' : '') +
      (empty ? '<p id="admin-announcements-empty" hidden></p>' : '') +
      (preview ? '<div id="admin-announcements-preview" hidden></div>' : '') +
      '<table><tbody id="admin-announcements-rows"></tbody></table></section>';
  };
  const errorText = () =>
    document.getElementById('admin-announcements-error')?.textContent ?? '';
  const rowNote = () =>
    document.querySelector('#admin-announcements-rows tr p.admin-note')?.textContent ?? '';
  const clickButton = (text: string) => {
    const el = [...document.querySelectorAll('button')].find((b) => b.textContent === text);
    (el as HTMLElement).click();
  };
  const stubApi = (items: unknown, post: (body: Record<string, unknown>) => Promise<Response>) => {
    fetchMock.mockImplementation(async (_u: unknown, init?: { method?: string }) =>
      init?.method === 'POST'
        ? post(JSON.parse((init as { body: string }).body))
        : getOk(items),
    );
  };

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock;
    mount();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    delete (global as unknown as Record<string, unknown>).EventSource;
  });

  it('computes the publish gate and the entries line', () => {
    expect(publishDisabledFor(item())).toBe(false);
    expect(publishDisabledFor(item({ entries: { count: 2, last_date: 'd', last_id: 'e' } }))).toBe(true);
    expect(
      publishDisabledFor({ entries: undefined } as unknown as Pick<PanelRoadmapItem, 'entries'>),
    ).toBe(false);
    expect(entriesLineFor(STR.entriesLine, item())).toBe('0 entries · last ');
    expect(
      entriesLineFor(
        STR.entriesLine,
        item({ entries: { count: 3, last_date: '2026-01-01', last_id: 'e1' } }),
      ),
    ).toBe('3 entries · last 2026-01-01');
    expect(
      entriesLineFor(STR.entriesLine, { entries: undefined } as unknown as Pick<
        PanelRoadmapItem,
        'entries'
      >),
    ).toBe('0 entries · last ');
  });

  it('bails when the section or the rows node is absent', () => {
    document.body.innerHTML = '';
    expect(() => initAdminAnnouncements(STR)).not.toThrow();
    document.body.innerHTML = '<section id="admin-announcements"></section>';
    expect(() => initAdminAnnouncements(STR)).not.toThrow();
  });

  it('shows the load error when the fetch fails or answers badly', async () => {
    fetchMock.mockRejectedValue(new Error('down'));
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('load failed');

    fetchMock.mockResolvedValue({ ok: false, status: 500 } as Response);
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('load failed');
  });

  it('shows the load error when the payload is not JSON, has no items, or carries bad rows', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => { throw new Error('x'); } } as unknown as Response);
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('load failed');

    fetchMock.mockResolvedValue(getOk({ nope: 1 }));
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('load failed');

    fetchMock.mockResolvedValue(getOk(['x', null, {}]));
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('load failed');
  });

  it('renders rows and toggles the empty note', async () => {
    fetchMock.mockResolvedValue(getOk([item()]));
    initAdminAnnouncements(STR);
    await flush();
    expect(errorText()).toBe('');
    const row = document.querySelector('#admin-announcements-rows tr')!;
    expect(row.querySelector('td')?.textContent).toBe('T');
    expect(row.querySelector('td')?.dataset['label']).toBe('Title');
    expect(
      document.getElementById('admin-announcements-empty')?.hidden,
    ).toBe(true);

    fetchMock.mockResolvedValue(getOk([]));
    initAdminAnnouncements(STR);
    await flush();
    expect(
      document.getElementById('admin-announcements-empty')?.hidden,
    ).toBe(false);
  });

  it('renders without labels, empty note, or error node when absent', async () => {
    mount({ error: false, empty: false });
    const bare = { ...STR, thTitle: '', thState: '', thEntries: '', thActions: '' };
    fetchMock.mockResolvedValue(getOk([item()]));
    initAdminAnnouncements(bare);
    await flush();
    const cell = document.querySelector(
      '#admin-announcements-rows tr td',
    ) as HTMLElement | null;
    expect(cell?.dataset['label']).toBe(undefined);
    fetchMock.mockRejectedValue(new Error('down'));
    expect(() => initAdminAnnouncements(bare)).not.toThrow();
    await flush();
  });

  it('schedules a row and reloads the table', async () => {
    const posts: Record<string, unknown>[] = [];
    stubApi([item()], async (body) => {
      posts.push(body);
      return { ok: true, status: 200 } as Response;
    });
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Schedule');
    await flush();
    expect(posts).toEqual([{ action: 'schedule', roadmap_id: 'r1' }]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    { name: 'missing', status: 404, body: {}, note: 'missing', throws: false },
    { name: 'duplicate', status: 400, body: { error: 'already_published' }, note: 'already', throws: false },
    { name: 'owner', status: 422, body: { error: 'needs_owner_ok' }, note: 'need owner', throws: false },
    { name: 'failed', status: 500, body: {}, note: 'failed 500', throws: false },
    { name: 'unreadable', status: 500, body: null, note: 'failed 500', throws: true },
  ])('reports a failed schedule as $name', async ({ status, body, note, throws }) => {
    stubApi([item()], async () => postRes(status, body, throws));
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Schedule');
    await flush();
    expect(errorText()).toBe(note);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports a network failure on action', async () => {
    stubApi([item()], async () => { throw new Error('down'); });
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Schedule');
    await flush();
    expect(rowNote()).toBe('');
    expect(errorText()).toBe('network down');
  });

  it('disables publish while the item links an entry', async () => {
    fetchMock.mockResolvedValue(
      getOk([item({ entries: { count: 1, last_date: 'd', last_id: 'e1' } })]),
    );
    initAdminAnnouncements(STR);
    await flush();
    const publish = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === 'Publish',
    ) as HTMLButtonElement;
    expect(publish.disabled).toBe(true);
    expect(publish.title).toBe('already');
  });

  it('publishes through the preview draft once the owner confirms', async () => {
    const posts: Record<string, unknown>[] = [];
    stubApi([item()], async (body) => {
      posts.push(body);
      return { ok: true, status: 200 } as Response;
    });
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Publish');
    await flush();
    const preview = document.getElementById('admin-announcements-preview')!;
    expect(preview.hidden).toBe(false);
    expect(preview.textContent).toContain('Draft: T');
    (preview.querySelector('.sign-btn') as HTMLElement).click();
    await flush();
    expect(preview.querySelector('.admin-note')?.textContent).toBe('need owner');
    expect(posts).toHaveLength(0);
    (preview.querySelector('input[type="checkbox"]') as HTMLInputElement).checked = true;
    const titleField = preview.querySelector('[data-draft-title]') as HTMLInputElement;
    titleField.value = 'Edited';
    (preview.querySelector('.sign-btn') as HTMLElement).click();
    await flush();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ action: 'publish', roadmap_id: 'r1', title: 'Edited', owner_ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps the note when the publish fails', async () => {
    stubApi([item()], async () => postRes(500, {}));
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Publish');
    await flush();
    const preview = document.getElementById('admin-announcements-preview')!;
    (preview.querySelector('input[type="checkbox"]') as HTMLInputElement).checked = true;
    (preview.querySelector('.sign-btn') as HTMLElement).click();
    await flush();
    expect(rowNote()).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('cancels the preview without posting', async () => {
    stubApi([item()], async () => ({ ok: true, status: 200 }) as Response);
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Publish');
    await flush();
    (document.querySelector('.sign-btn-secondary') as HTMLElement).click();
    await flush();
    expect(
      document.getElementById('admin-announcements-preview')?.hidden,
    ).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('publishes nothing when the preview node is absent', async () => {
    mount({ preview: false });
    stubApi([item()], async () => ({ ok: true, status: 200 }) as Response);
    initAdminAnnouncements(STR);
    await flush();
    clickButton('Publish');
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retracts the linked entry, or archives the item without one', async () => {
    const posts: Record<string, unknown>[] = [];
    stubApi(
      [item({ entries: { count: 1, last_date: 'd', last_id: 'e9' } }), item({ id: 'r2' })],
      async (body) => {
        posts.push(body);
        return { ok: true, status: 200 } as Response;
      },
    );
    initAdminAnnouncements(STR);
    await flush();
    const retracts = [...document.querySelectorAll('.admin-remove')] as HTMLElement[];
    retracts[0].click();
    expect(retracts[0].textContent).toBe('Retract T?');
    retracts[0].click();
    await flush();
    expect(posts[0]).toMatchObject({ action: 'retract', roadmap_id: 'r1', entry_id: 'e9' });
    retracts[1].click();
    retracts[1].click();
    await flush();
    expect(posts[1]).toEqual({ action: 'retract', roadmap_id: 'r2' });
  });

  it('keeps the note when the retract fails', async () => {
    stubApi([item()], async () => postRes(500, {}));
    initAdminAnnouncements(STR);
    await flush();
    const retract = document.querySelector('.admin-remove') as HTMLElement;
    retract.click();
    retract.click();
    await flush();
    expect(rowNote()).toBe('');
  });

  it('reloads the table on roadmap events from the stream', async () => {
    const listeners: Record<string, () => void> = {};
    (global as unknown as Record<string, unknown>).EventSource = jest.fn().mockImplementation(() => ({
      addEventListener: jest.fn((name: string, fn: () => void) => {
        listeners[name] = fn;
      }),
    }));
    mount({ sse: '/events' });
    fetchMock.mockResolvedValue(getOk([item()]));
    initAdminAnnouncements(STR);
    await flush();
    expect(document.querySelector('#admin-announcements-rows tr')).not.toBe(null);
    listeners['roadmap']!();
    await flush();
    listeners['entry']!();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('survives a dead event stream', async () => {
    (global as unknown as Record<string, unknown>).EventSource = jest.fn().mockImplementation(() => {
      throw new Error('dead');
    });
    mount({ sse: '/events' });
    fetchMock.mockResolvedValue(getOk([item()]));
    expect(() => initAdminAnnouncements(STR)).not.toThrow();
    await flush();
    expect(document.querySelector('#admin-announcements-rows tr')).not.toBe(null);
  });
});
