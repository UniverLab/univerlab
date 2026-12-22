// The WhatsApp contacts view: who is active now, where each person is,
// what they did last, the whole contact list and the agent's use. The
// owner's door is `functions/api/admin-contacts.ts`; this module holds the
// Pages handler (owner-only, like the usage-status route) and the client
// renderer (like the usage and funnel tables). Contact rows ride in from
// the worker's /internal/contacts; the trail rides a POST whose body
// carries the phone, never a URL. Nothing is cached or stored in the
// browser: every load re-reads the worker, and every cell is built with
// textContent because names and stages ride in from visitors.

import { isOwnerEmail, readToken } from '../sign/handlers';

/** Active means heard from inside the analytics window: seven days. */
export const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** One contact row as the worker answers it. Unknown fields stay unknown. */
export interface ContactPayload {
  phone?: unknown;
  name?: unknown;
  lang?: unknown;
  origin?: unknown;
  first_at?: unknown;
  last_at?: unknown;
  stage?: unknown;
  last_action?: unknown;
  last_action_at?: unknown;
  news_status?: unknown;
  news_asked_at?: unknown;
  news_decided_at?: unknown;
}

/** One dated trail entry: the action code and an optional short detail —
 *  never message text. The worker returns the trail oldest first. */
export interface ContactEventPayload {
  id?: unknown;
  action?: unknown;
  detail?: unknown;
  at?: unknown;
}

/** A contact row with only the fields the view renders, normalized. */
export interface ContactRow {
  phone: string;
  name: string;
  origin: string;
  stage: string;
  lastAction: string;
  lastActionAt: number | null;
  lastAt: number;
  newsStatus: string;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function ms(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

/** Normalize one worker row; null when it carries no phone. */
export function normalizeContact(raw: unknown): ContactRow | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const phone = text(row['phone']).trim();
  if (phone === '') return null;
  const lastAt = ms(row['last_at']) ?? 0;
  const lastActionAt = ms(row['last_action_at']);
  return {
    phone,
    name: text(row['name']).trim(),
    origin: text(row['origin']).trim(),
    stage: text(row['stage']).trim() || 'first_contact',
    lastAction: text(row['last_action']).trim(),
    lastActionAt,
    lastAt,
    newsStatus: text(row['news_status']).trim() || 'none',
  };
}

/** Active means heard from inside the seven-day window. */
export function isContactActive(lastAt: number, now: number = Date.now()): boolean {
  return lastAt > 0 && now - lastAt < ACTIVE_WINDOW_MS;
}

/** Active contacts first, each group keeping the worker's newest-first
 *  order. Stable: the worker already sorts by activity. */
export function sortContactsActiveFirst(rows: ContactRow[], now: number = Date.now()): ContactRow[] {
  const active = rows.filter((r) => isContactActive(r.lastAt, now));
  const idle = rows.filter((r) => !isContactActive(r.lastAt, now));
  return [...active, ...idle];
}

/** Count active and total contacts for the control-room card. */
export function countContacts(rows: ContactRow[], now: number = Date.now()): { active: number; total: number } {
  return { active: rows.filter((r) => isContactActive(r.lastAt, now)).length, total: rows.length };
}

// ---------------------------------------------------------------- handler

export interface ContactsEnv {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  /** Shared secret with the WhatsApp worker (the same one the worker checks). */
  WA_CONTACTS_SECRET?: string;
  /** The WhatsApp worker's origin; no safe default, so it is required. */
  WA_API_URL?: string;
}

export interface ContactsDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

async function ownerOr(
  request: Request,
  env: ContactsEnv,
  deps: ContactsDeps,
): Promise<{ email: string; secret: string; base: string } | Response> {
  const token = readToken(request);
  if (!token) return json({ ok: false, error: 'unauthorized' }, 401);
  const email = await deps.verify(token, env);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  const secret = (env.WA_CONTACTS_SECRET ?? '').trim();
  const base = (env.WA_API_URL ?? '').trim().replace(/\/+$/, '');
  return { email, secret, base };
}

function isContactsPage(data: unknown): data is { contacts: unknown[]; nextCursor: unknown } {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const page = data as Record<string, unknown>;
  return (
    page['ok'] === true &&
    Array.isArray(page['contacts']) &&
    (typeof page['nextCursor'] === 'string' || page['nextCursor'] === null)
  );
}

/** GET /api/admin-contacts?permission&stage&limit&cursor: the paged contact
 *  list proxied from the worker. A missing secret or worker origin answers
 *  `unconfigured`; an unreachable or refusing worker answers `unavailable`
 *  — never an empty list. Nothing is cached: `no-store` on every answer. */
export async function handleAdminContactsList(
  request: Request,
  env: ContactsEnv,
  deps: ContactsDeps,
): Promise<Response> {
  const gate = await ownerOr(request, env, deps);
  if (gate instanceof Response) return gate;
  if (gate.secret === '' || gate.base === '') return json({ ok: false, state: 'unconfigured' });
  const params = new URLSearchParams();
  const incoming = new URL(request.url).searchParams;
  for (const key of ['permission', 'stage', 'limit', 'cursor'] as const) {
    const value = incoming.get(key);
    if (value !== null && value !== '') params.set(key, value);
  }
  const query = params.size > 0 ? `?${params.toString()}` : '';
  const fetchImpl = deps.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${gate.base}/internal/contacts${query}`, {
      headers: { Authorization: `Bearer ${gate.secret}` },
    });
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (!res.ok) return json({ ok: false, state: 'unavailable' }, 502);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (!isContactsPage(data)) return json({ ok: false, state: 'unavailable' }, 502);
  return json({ ok: true, contacts: data.contacts, nextCursor: data.nextCursor ?? null });
}

function isTrail(data: unknown): data is { contact: { phone: string }; events: unknown[] } {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return false;
  const trail = data as Record<string, unknown>;
  if (trail['ok'] !== true || !Array.isArray(trail['events'])) return false;
  const contact = trail['contact'];
  return typeof contact === 'object' && contact !== null && typeof (contact as Record<string, unknown>)['phone'] === 'string';
}

/** POST /api/admin-contacts with JSON {phone}: one contact with its
 *  dated trail, oldest first. The phone rides the body, never the URL; a
 *  missing phone is a bad request, an unknown one a 404, and a refusing
 *  worker is `unavailable` — never an empty trail. */
export async function handleAdminContactTrail(
  request: Request,
  env: ContactsEnv,
  deps: ContactsDeps,
): Promise<Response> {
  const gate = await ownerOr(request, env, deps);
  if (gate instanceof Response) return gate;
  if (gate.secret === '' || gate.base === '') return json({ ok: false, state: 'unconfigured' });
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: 'bad request' }, 400);
  }
  const phone =
    typeof payload === 'object' && payload !== null ? text((payload as Record<string, unknown>)['phone']).trim() : '';
  if (phone === '') return json({ ok: false, error: 'bad request' }, 400);
  const fetchImpl = deps.fetchImpl ?? fetch;
  let res: Response;
  try {
    res = await fetchImpl(`${gate.base}/internal/contacts/trail`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${gate.secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (res.status === 404) return json({ ok: false, error: 'not found' }, 404);
  if (!res.ok) return json({ ok: false, state: 'unavailable' }, 502);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return json({ ok: false, state: 'unavailable' }, 502);
  }
  if (!isTrail(data)) return json({ ok: false, state: 'unavailable' }, 502);
  return json({ ok: true, contact: data.contact, events: data.events });
}

// ------------------------------------------------------------------ client

/** Every user-visible word on the WhatsApp view rides in the page dataset.
 *  Missing keys fall back to plain words, like the upload strings. */
export interface AdminContactsStrings {
  whatsappCardLine?: string;
  contactsUnavailable?: string;
  contactsEmpty?: string;
  contactsThName?: string;
  contactsThPhone?: string;
  contactsThNews?: string;
  contactsThStage?: string;
  contactsThLast?: string;
  contactsThSeen?: string;
  contactsTrailTitle?: string;
  contactsTrailEmpty?: string;
  relNow?: string;
  relMinuteOne?: string;
  relMinuteOther?: string;
  relHourOne?: string;
  relHourOther?: string;
  relDayOne?: string;
  relDayOther?: string;
}

function fill(template: string, vars: Record<string, string>): string {
  let out = template;
  for (const [key, value] of Object.entries(vars)) out = out.split(`{${key}}`).join(value);
  return out;
}

/** How long ago, in the view's language: minutes, hours or days. */
export function formatRelativeTime(at: number | null, now: number, s: AdminContactsStrings): string {
  if (at === null || at <= 0 || at > now) return s.relNow ?? 'just now';
  const minutes = Math.floor((now - at) / 60000);
  if (minutes < 1) return s.relNow ?? 'just now';
  if (minutes < 60) {
    const template = minutes === 1 ? (s.relMinuteOne ?? '{n} min ago') : (s.relMinuteOther ?? '{n} min ago');
    return fill(template, { n: String(minutes) });
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const template = hours === 1 ? (s.relHourOne ?? '{n} h ago') : (s.relHourOther ?? '{n} h ago');
    return fill(template, { n: String(hours) });
  }
  const days = Math.floor(hours / 24);
  const template = days === 1 ? (s.relDayOne ?? '{n} day ago') : (s.relDayOther ?? '{n} days ago');
  return fill(template, { n: String(days) });
}

/** The granted-only CSV: name and phone of contacts whose news status is
 *  `granted`, with a BOM so spreadsheets read the accents. Contacts with
 *  any other status are never serialized — the filter runs here, on the
 *  rows about to be written, not only on the fetch. */
export function buildGrantedCsv(rows: ContactRow[]): string {
  const field = (value: string): string =>
    /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
  const lines = ['name,phone'];
  for (const row of rows) {
    if (row.newsStatus !== 'granted') continue;
    lines.push(`${field(row.name)},${field(row.phone)}`);
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

/** Read every page of the contact list, newest first as the worker
 *  returns it. Throws when the worker does not answer — the caller says
 *  so instead of rendering an empty list. */
export async function fetchAllContacts(fetchImpl: typeof fetch = fetch): Promise<ContactRow[]> {
  const rows: ContactRow[] = [];
  let cursor: string | null = null;
  for (;;) {
    const query = cursor === null ? '?limit=100' : `?limit=100&cursor=${encodeURIComponent(cursor)}`;
    let res: Response;
    try {
      res = await fetchImpl(`/api/admin-contacts${query}`);
    } catch {
      throw new Error('unavailable');
    }
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (
      !res.ok ||
      typeof data !== 'object' ||
      data === null ||
      (data as Record<string, unknown>)['ok'] !== true ||
      !Array.isArray((data as Record<string, unknown>)['contacts'])
    ) {
      throw new Error('unavailable');
    }
    for (const raw of (data as { contacts: unknown[] }).contacts) {
      const row = normalizeContact(raw);
      if (row) rows.push(row);
    }
    const next = (data as Record<string, unknown>)['nextCursor'];
    if (typeof next !== 'string' || next === '') break;
    cursor = next;
  }
  return rows;
}

export interface ContactsFilter {
  query: string;
  stage: string;
  news: string;
}

/** Search matches name or phone; stage and news permission match exactly.
 *  `all` (or empty) disables that facet. */
export function filterContacts(rows: ContactRow[], filter: ContactsFilter): ContactRow[] {
  const query = filter.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filter.stage !== '' && filter.stage !== 'all' && row.stage !== filter.stage) return false;
    if (filter.news !== '' && filter.news !== 'all' && row.newsStatus !== filter.news) return false;
    if (query === '') return true;
    return row.name.toLowerCase().includes(query) || row.phone.toLowerCase().includes(query);
  });
}

/** The distinct stages present, in first-seen order, for the stage filter. */
export function contactStages(rows: ContactRow[]): string[] {
  const seen: string[] = [];
  for (const row of rows) {
    if (!seen.includes(row.stage)) seen.push(row.stage);
  }
  return seen;
}

function cell(value: string, label: string): HTMLTableCellElement {
  const td = document.createElement('td');
  td.textContent = value === '' ? '—' : value;
  td.dataset['label'] = label;
  return td;
}

/** Render the contact rows, active first. Row clicks report the phone to
 *  the caller, which loads the trail — this module never navigates. */
export function renderContactsTable(
  s: AdminContactsStrings,
  rows: ContactRow[],
  onOpen: (phone: string) => void,
  now: number = Date.now(),
): void {
  const table = document.getElementById('admin-contacts-table');
  const body = document.getElementById('admin-contacts-rows');
  if (!table || !body) return;
  const headers = {
    name: s.contactsThName ?? 'Name',
    phone: s.contactsThPhone ?? 'Phone',
    news: s.contactsThNews ?? 'News',
    stage: s.contactsThStage ?? 'Stage',
    last: s.contactsThLast ?? 'Last action',
    seen: s.contactsThSeen ?? 'Seen',
  };
  body.textContent = '';
  const ordered = sortContactsActiveFirst(rows, now);
  for (const row of ordered) {
    const tr = document.createElement('tr');
    tr.tabIndex = 0;
    const seenAt = row.lastActionAt ?? (row.lastAt > 0 ? row.lastAt : null);
    const last = row.lastAction === '' ? '—' : row.lastAction;
    const stage = document.createElement('td');
    const chip = document.createElement('span');
    chip.className = 'wa-stage';
    chip.textContent = row.stage;
    stage.appendChild(chip);
    stage.dataset['label'] = headers.stage;
    tr.append(
      cell(row.name, headers.name),
      cell(row.phone, headers.phone),
      stage,
      cell(row.newsStatus, headers.news),
      cell(last, headers.last),
      cell(formatRelativeTime(seenAt, now, s), headers.seen),
    );
    tr.addEventListener('click', () => onOpen(row.phone));
    tr.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onOpen(row.phone);
      }
    });
    body.appendChild(tr);
  }
  table.hidden = ordered.length === 0;
}

/** Show one contact's trail in order, oldest first as the worker returns
 *  it: action, detail and date per entry. Absent without throwing when the
 *  page carries no trail block. */
export function renderTrail(
  s: AdminContactsStrings,
  contact: ContactRow,
  events: ContactEventPayload[],
  now: number = Date.now(),
): void {
  const block = document.getElementById('admin-contacts-trail');
  const title = document.getElementById('admin-contacts-trail-title');
  const list = document.getElementById('admin-contacts-trail-list');
  if (!block || !title || !list) return;
  const heading = s.contactsTrailTitle ?? 'Trail for {name}';
  title.textContent = fill(heading, { name: contact.name === '' ? contact.phone : contact.name });
  list.textContent = '';
  if (events.length === 0) {
    const empty = document.createElement('p');
    empty.textContent = s.contactsTrailEmpty ?? 'No actions recorded yet.';
    list.appendChild(empty);
  }
  for (const raw of events) {
    if (typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const action = text(entry['action']).trim();
    if (action === '') continue;
    const li = document.createElement('li');
    const what = document.createElement('span');
    what.textContent = action;
    li.appendChild(what);
    const detail = text(entry['detail']).trim();
    if (detail !== '') {
      const extra = document.createElement('span');
      extra.textContent = ` · ${detail}`;
      li.appendChild(extra);
    }
    const at = ms(entry['at']);
    const when = document.createElement('span');
    when.className = 'wa-when';
    const day = at === null ? '' : new Date(at).toISOString().slice(0, 10);
    when.textContent = day === '' ? formatRelativeTime(at, now, s) : `${day} · ${formatRelativeTime(at, now, s)}`;
    li.appendChild(document.createTextNode(' '));
    li.appendChild(when);
    list.appendChild(li);
  }
  block.hidden = false;
}

/** Load one contact's trail: POST carries the phone in the body, never
 *  the URL. Null when the worker does not answer. */
export async function fetchTrail(phone: string, fetchImpl: typeof fetch = fetch): Promise<ContactEventPayload[] | null> {
  let res: Response;
  try {
    res = await fetchImpl('/api/admin-contacts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    });
  } catch {
    return null;
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok || typeof data !== 'object' || data === null) return null;
  const events = (data as Record<string, unknown>)['events'];
  return Array.isArray(events) ? (events as ContactEventPayload[]) : null;
}

function readStrings(section: HTMLElement, keys: string[]): AdminContactsStrings {
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = section.dataset[key];
    if (typeof value === 'string') out[key] = value;
  }
  return out as AdminContactsStrings;
}

const CONTACT_STRING_KEYS = [
  'contactsUnavailable',
  'contactsEmpty',
  'contactsThName',
  'contactsThPhone',
  'contactsThNews',
  'contactsThStage',
  'contactsThLast',
  'contactsThSeen',
  'contactsTrailTitle',
  'contactsTrailEmpty',
  'relNow',
  'relMinuteOne',
  'relMinuteOther',
  'relHourOne',
  'relHourOther',
  'relDayOne',
  'relDayOther',
];

/** The WhatsApp view: search, stage and news-permission filters over the
 *  full list, row click for the trail, granted-only CSV download, and the
 *  agent-use windows. A worker that does not answer leaves the notice —
 *  never an empty list. Absent without throwing off the view. */
export function initContactsPage(): void {
  const section = document.getElementById('admin-whatsapp');
  if (!section || !(section instanceof HTMLElement)) return;
  const s = readStrings(section, CONTACT_STRING_KEYS);
  const notice = document.getElementById('admin-contacts-notice');
  const search = document.getElementById('admin-contacts-search');
  const stageSelect = document.getElementById('admin-contacts-stage');
  const newsSelect = document.getElementById('admin-contacts-news');
  const csvButton = document.getElementById('admin-contacts-csv');
  const total = document.getElementById('admin-contacts-total');
  const say = (message: string): void => {
    if (!notice) return;
    notice.textContent = message;
    notice.hidden = message === '';
  };
  const unavailable = (): string =>
    s.contactsUnavailable ?? 'The WhatsApp worker did not answer. The contacts will return on the next load.';
  let all: ContactRow[] = [];
  const currentFilter = (): ContactsFilter => ({
    query: search instanceof HTMLInputElement ? search.value : '',
    stage: stageSelect instanceof HTMLSelectElement ? stageSelect.value : 'all',
    news: newsSelect instanceof HTMLSelectElement ? newsSelect.value : 'all',
  });
  const repaint = (): void => {
    renderContactsTable(s, filterContacts(all, currentFilter()), (phone) => void openTrail(phone));
    if (total) {
      const shown = filterContacts(all, currentFilter()).length;
      total.textContent = `${String(shown)} / ${String(all.length)}`;
    }
    if (stageSelect instanceof HTMLSelectElement && stageSelect.options.length <= 1) {
      for (const stage of contactStages(all)) {
        const option = document.createElement('option');
        option.value = stage;
        option.textContent = stage;
        stageSelect.appendChild(option);
      }
    }
  };
  const openTrail = async (phone: string): Promise<void> => {
    const contact = all.find((row) => row.phone === phone);
    if (!contact) return;
    const events = await fetchTrail(phone);
    if (events === null) {
      say(unavailable());
      return;
    }
    say('');
    renderTrail(s, contact, events);
  };
  const reload = async (): Promise<void> => {
    let rows: ContactRow[];
    try {
      rows = await fetchAllContacts();
    } catch {
      say(unavailable());
      return;
    }
    all = rows;
    if (rows.length === 0) {
      say(s.contactsEmpty ?? 'No contacts yet.');
      return;
    }
    say('');
    repaint();
    if (csvButton instanceof HTMLButtonElement) csvButton.disabled = false;
  };
  for (const el of [search, stageSelect, newsSelect]) {
    el?.addEventListener('input', () => repaint());
    el?.addEventListener('change', () => repaint());
  }
  if (csvButton instanceof HTMLButtonElement) {
    csvButton.disabled = true;
    csvButton.addEventListener('click', () => {
      const csv = buildGrantedCsv(filterContacts(all, { ...currentFilter(), news: 'granted' }));
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv; charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = section.dataset['contactsCsvFilename'] ?? 'whatsapp-granted.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
  void reload();
}

/** The control-room card line: how many contacts are active and how many
 *  there are in total. Absent without throwing off the control room. */
export async function renderWhatsappGlance(s: Pick<AdminContactsStrings, 'whatsappCardLine' | 'contactsUnavailable'>): Promise<void> {
  const glance = document.getElementById('admin-whatsapp-counts');
  if (!glance) return;
  let rows: ContactRow[];
  try {
    rows = await fetchAllContacts();
  } catch {
    glance.textContent = s.contactsUnavailable ?? 'The WhatsApp worker did not answer.';
    return;
  }
  const { active, total } = countContacts(rows);
  glance.textContent = fill(s.whatsappCardLine ?? '{active} active · {total} total', {
    active: String(active),
    total: String(total),
  });
}
