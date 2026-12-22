import type { Env } from './env';
import { retentionDeadline } from './erase';
import { cleanOrigin } from './funnel';

/**
 * The contact list: one row per person who wrote to the agent, plus a
 * dated trail of what each one did — never the text of the messages.
 * Lives in the Operator (REGISTRY) SQLite store, next to the handoff and
 * booking rows. Phone numbers never reach logs, analytics or URLs: the
 * trail read is a POST whose body carries the phone.
 */

export type NewsStatus = 'none' | 'asked' | 'granted' | 'declined' | 'withdrawn';

const NEWS_STATUSES: ReadonlySet<string> = new Set(['none', 'asked', 'granted', 'declined', 'withdrawn']);

/** The smallest SQL surface this module needs; structural so jest stubs it. */
export interface ContactSql {
  exec(query: string, ...params: unknown[]): { toArray(): unknown[] };
}

export interface ContactRow {
  phone: string;
  name: string;
  lang: string;
  origin: string;
  first_at: number;
  last_at: number;
  stage: string;
  last_action: string | null;
  last_action_at: number | null;
  news_status: NewsStatus;
  news_asked_at: number | null;
  news_decided_at: number | null;
  news_wording: string | null;
  news_lang: string | null;
}

export interface ContactEvent {
  id: number;
  phone: string;
  action: string;
  detail: string | null;
  at: number;
}

function cleanPhone(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return s.length > 0 && s.length <= 64 ? s : '';
}

function cleanLang(raw: unknown): string {
  return raw === 'en' ? 'en' : 'es';
}

function cleanName(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 80) : '';
}

function cleanStage(raw: unknown): string {
  return typeof raw === 'string' && raw.trim() !== '' ? raw.trim().slice(0, 64) : 'first_contact';
}

function cleanAction(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().slice(0, 64) : '';
}

function cleanDetail(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  return raw.trim().slice(0, 120);
}

/** Consent wording must stay intact so the withdrawal phrase is never truncated. */
function cleanWording(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  return raw.trim().slice(0, 1000);
}

function cleanMs(raw: unknown, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : fallback;
}

function cleanStatus(raw: unknown): NewsStatus | null {
  return typeof raw === 'string' && NEWS_STATUSES.has(raw) ? (raw as NewsStatus) : null;
}

/** Type guard for a stored news status read back over the registry. */
export function isNewsStatus(raw: unknown): raw is NewsStatus {
  return typeof raw === 'string' && NEWS_STATUSES.has(raw);
}

function rowOf(raw: unknown): ContactRow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r['phone'] !== 'string') return null;
  return {
    phone: r['phone'],
    name: typeof r['name'] === 'string' ? r['name'] : '',
    lang: typeof r['lang'] === 'string' ? r['lang'] : 'es',
    origin: typeof r['origin'] === 'string' ? r['origin'] : 'direct',
    first_at: Number(r['first_at']) || 0,
    last_at: Number(r['last_at']) || 0,
    stage: typeof r['stage'] === 'string' ? r['stage'] : 'first_contact',
    last_action: typeof r['last_action'] === 'string' ? r['last_action'] : null,
    last_action_at: typeof r['last_action_at'] === 'number' ? r['last_action_at'] : null,
    news_status: cleanStatus(r['news_status']) ?? 'none',
    news_asked_at: typeof r['news_asked_at'] === 'number' ? r['news_asked_at'] : null,
    news_decided_at: typeof r['news_decided_at'] === 'number' ? r['news_decided_at'] : null,
    news_wording: typeof r['news_wording'] === 'string' ? r['news_wording'] : null,
    news_lang: typeof r['news_lang'] === 'string' ? r['news_lang'] : null,
  };
}

/** Create the contact tables when missing; safe to run on every entry. */
export function ensureContactsSchema(sql: ContactSql): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS contacts (
      phone TEXT PRIMARY KEY,
      name TEXT NOT NULL DEFAULT '',
      lang TEXT NOT NULL DEFAULT 'es',
      origin TEXT NOT NULL DEFAULT 'direct',
      first_at INTEGER NOT NULL,
      last_at INTEGER NOT NULL,
      stage TEXT NOT NULL DEFAULT 'first_contact',
      last_action TEXT,
      last_action_at INTEGER,
      news_status TEXT NOT NULL DEFAULT 'none',
      news_asked_at INTEGER,
      news_decided_at INTEGER,
      news_wording TEXT,
      news_lang TEXT
    )
  `);
  sql.exec(`
    CREATE TABLE IF NOT EXISTS contact_events (
      id INTEGER PRIMARY KEY,
      phone TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT,
      at INTEGER NOT NULL
    )
  `);
  sql.exec('CREATE INDEX IF NOT EXISTS contact_events_phone_at ON contact_events (phone, at)');
}

/** One contact row by phone, null when the person never wrote. */
export function getContact(sql: ContactSql, phone: string): ContactRow | null {
  const clean = cleanPhone(phone);
  if (!clean) return null;
  const rows = sql.exec('SELECT * FROM contacts WHERE phone = ? LIMIT 1', clean).toArray();
  return rows.length > 0 ? rowOf(rows[0]) : null;
}

export interface UpsertContactInput {
  phone: string;
  name?: unknown;
  lang?: unknown;
  origin?: unknown;
  at: number;
  stage?: unknown;
  action?: unknown;
  actionAt?: unknown;
}

/**
 * One record per person: insert on first message (backfilling people who
 * wrote before contacts existed), refresh name, language and last activity
 * on every later one. The origin keeps the first non-direct code. Never
 * throws: the contact list must not break an answer.
 */
export function upsertContact(sql: ContactSql, input: UpsertContactInput): void {
  try {
    const phone = cleanPhone(input.phone);
    if (!phone) return;
    const at = cleanMs(input.at, Date.now());
    const existing = getContact(sql, phone);
    if (!existing) {
      sql.exec(
        'INSERT INTO contacts (phone, name, lang, origin, first_at, last_at, stage, last_action, last_action_at) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        phone,
        cleanName(input.name),
        cleanLang(input.lang),
        cleanOrigin(typeof input.origin === 'string' ? input.origin : 'direct'),
        at,
        at,
        cleanStage(input.stage),
        input.action !== undefined ? cleanAction(input.action) : null,
        input.actionAt !== undefined ? cleanMs(input.actionAt, at) : null
      );
      return;
    }
    const name = cleanName(input.name);
    const lang = input.lang !== undefined ? cleanLang(input.lang) : existing.lang;
    const origin =
      existing.origin !== 'direct'
        ? existing.origin
        : cleanOrigin(typeof input.origin === 'string' ? input.origin : 'direct');
    const stage = input.stage !== undefined ? cleanStage(input.stage) : existing.stage;
    const action = input.action !== undefined ? cleanAction(input.action) : (existing.last_action ?? '');
    const actionAt =
      input.actionAt !== undefined ? cleanMs(input.actionAt, at) : (existing.last_action_at ?? at);
    sql.exec(
      'UPDATE contacts SET name = ?, lang = ?, origin = ?, last_at = ?, stage = ?, last_action = ?, last_action_at = ? WHERE phone = ?',
      name !== '' ? name : existing.name,
      lang,
      origin,
      Math.max(existing.last_at, at),
      stage,
      action === '' ? null : action,
      action === '' ? null : actionAt,
      phone
    );
  } catch {
    /* the contact list is best effort */
  }
}

/**
 * One dated trail entry: the action code and an optional short detail
 * (a reason code, an origin code, a stage) — never message text. Also
 * refreshes the contact's last action and its time. Never throws.
 */
export function recordContactEvent(
  sql: ContactSql,
  phone: string,
  action: string,
  at: number,
  detail?: unknown
): void {
  try {
    const clean = cleanPhone(phone);
    const act = cleanAction(action);
    if (!clean || !act) return;
    const stamp = cleanMs(at, Date.now());
    sql.exec('INSERT INTO contact_events (phone, action, detail, at) VALUES (?, ?, ?, ?)', clean, act, cleanDetail(detail), stamp);
    const existing = getContact(sql, clean);
    if (existing) {
      sql.exec('UPDATE contacts SET last_action = ?, last_action_at = ?, last_at = ? WHERE phone = ?', act, stamp, Math.max(existing.last_at, stamp), clean);
    }
  } catch {
    /* the contact list is best effort */
  }
}

export interface NewsStatePatch {
  status: NewsStatus;
  askedAt?: unknown;
  decidedAt?: unknown;
  wording?: unknown;
  lang?: unknown;
  at?: unknown;
}

/**
 * Store the permission answer, its date and the wording accepted. No
 * answer means no permission: only `granted` counts. Never throws.
 */
export function setNewsState(sql: ContactSql, phone: string, patch: NewsStatePatch): void {
  try {
    const clean = cleanPhone(phone);
    if (!clean) return;
    const at = cleanMs(patch.at, Date.now());
    let existing = getContact(sql, clean);
    // Asking never replaces a decision already stored: a contact who was
    // asked, accepted, declined or withdrew keeps that status (with its
    // dates, wording, language and last activity) when asked again.
    if (patch.status === 'asked' && existing && existing.news_status !== 'none') return;
    if (!existing) {
      upsertContact(sql, { phone: clean, at });
      existing = getContact(sql, clean);
    }
    const askedAt = patch.askedAt !== undefined ? cleanMs(patch.askedAt, at) : (existing?.news_asked_at ?? null);
    const decidedAt = patch.decidedAt !== undefined ? cleanMs(patch.decidedAt, at) : (existing?.news_decided_at ?? null);
    const wording = patch.wording !== undefined ? cleanWording(patch.wording) : (existing?.news_wording ?? null);
    const lang = patch.lang !== undefined ? cleanLang(patch.lang) : (existing?.news_lang ?? null);
    const lastAt = existing ? Math.max(existing.last_at, at) : at;
    sql.exec(
      'UPDATE contacts SET news_status = ?, news_asked_at = ?, news_decided_at = ?, news_wording = ?, news_lang = ?, last_at = ? WHERE phone = ?',
      patch.status,
      askedAt,
      decidedAt,
      wording,
      lang,
      lastAt,
      clean
    );
  } catch {
    /* the contact list is best effort */
  }
}

/** "Borrar mis datos" / "delete my data": the contact and its trail go. */
export function eraseContact(sql: ContactSql, phone: string): void {
  try {
    const clean = cleanPhone(phone);
    if (!clean) return;
    sql.exec('DELETE FROM contact_events WHERE phone = ?', clean);
    sql.exec('DELETE FROM contacts WHERE phone = ?', clean);
  } catch {
    /* the local wipe below still runs */
  }
}

/**
 * Six-month retention: a contact without permission is deleted six months
 * after that person's last message. A granted contact is kept until the
 * person withdraws or asks for deletion; after withdrawing, the six months
 * from their last message apply again. Returns the erased count.
 */
export function purgeExpiredContacts(sql: ContactSql, now: number = Date.now()): number {
  let erased = 0;
  try {
    const rows = sql
      .exec('SELECT phone, last_at, news_status FROM contacts')
      .toArray() as Array<{ phone: unknown; last_at: unknown; news_status: unknown }>;
    for (const r of rows) {
      if (typeof r.phone !== 'string' || typeof r.last_at !== 'number') continue;
      if (r.news_status === 'granted') continue;
      try {
        if (retentionDeadline(r.last_at) <= now) {
          eraseContact(sql, r.phone);
          erased += 1;
        }
      } catch {
        /* one bad row never stops the purge */
      }
    }
  } catch {
    /* the purge is best effort */
  }
  return erased;
}

/** The next instant a contact expires, for the wake-up alarm. */
export function nextContactPurgeAt(sql: ContactSql, now: number = Date.now()): number | null {
  try {
    const rows = sql
      .exec('SELECT last_at, news_status FROM contacts')
      .toArray() as Array<{ last_at: unknown; news_status: unknown }>;
    let next: number | null = null;
    for (const r of rows) {
      if (typeof r.last_at !== 'number' || r.news_status === 'granted') continue;
      try {
        const due = retentionDeadline(r.last_at);
        if (next === null || due < next) next = due;
      } catch {
        /* one bad row never stops the alarm */
      }
    }
    void now;
    return next;
  } catch {
    return null;
  }
}

export interface ListContactsOptions {
  permission?: unknown;
  stage?: unknown;
  limit?: unknown;
  cursor?: unknown;
}

export interface ContactsPage {
  contacts: ContactRow[];
  nextCursor: string | null;
}

/** The owner's paged list: newest activity first. */
export function listContacts(sql: ContactSql, opts: ListContactsOptions = {}): ContactsPage {
  const permission = cleanStatus(opts.permission);
  const stage = typeof opts.stage === 'string' && opts.stage.trim() !== '' ? opts.stage.trim().slice(0, 64) : null;
  const limit =
    typeof opts.limit === 'number' && Number.isFinite(opts.limit)
      ? Math.min(100, Math.max(1, Math.floor(opts.limit)))
      : 50;
  const cursor = typeof opts.cursor === 'string' && /^\d+$/.test(opts.cursor) ? Number.parseInt(opts.cursor, 10) : 0;
  let rows: ContactRow[] = [];
  try {
    rows = (sql.exec('SELECT * FROM contacts').toArray() as unknown[]).flatMap((r) => {
      const row = rowOf(r);
      return row === null ? [] : [row];
    });
  } catch {
    return { contacts: [], nextCursor: null };
  }
  const kept = rows
    .filter((r) => (permission === null ? true : r.news_status === permission))
    .filter((r) => (stage === null ? true : r.stage === stage))
    .sort((a, b) => (b.last_at !== a.last_at ? b.last_at - a.last_at : a.phone < b.phone ? -1 : 1));
  const page = kept.slice(cursor, cursor + limit);
  return { contacts: page, nextCursor: cursor + page.length < kept.length ? String(cursor + page.length) : null };
}

export interface ContactTrail {
  contact: ContactRow;
  events: ContactEvent[];
}

/** One contact with its dated trail, oldest first. Null when unknown. */
export function getContactTrail(sql: ContactSql, phone: string): ContactTrail | null {
  const contact = getContact(sql, phone);
  if (!contact) return null;
  let events: ContactEvent[] = [];
  try {
    events = (
      sql.exec('SELECT id, phone, action, detail, at FROM contact_events WHERE phone = ? ORDER BY at ASC, id ASC', contact.phone).toArray() as Array<{
        id: unknown;
        phone: unknown;
        action: unknown;
        detail: unknown;
        at: unknown;
      }>
    ).flatMap((r, i) =>
      typeof r.action === 'string' && typeof r.at === 'number'
        ? [{ id: typeof r.id === 'number' ? r.id : i, phone: contact.phone, action: r.action, detail: typeof r.detail === 'string' ? r.detail : null, at: r.at }]
        : []
    );
  } catch {
    events = [];
  }
  return { contact, events: events.slice(0, 500) };
}

/** Constant-time bearer check against the shared contacts secret. */
export function contactsAuthOk(req: Request, env: Pick<Env, 'WA_CONTACTS_SECRET'>): boolean {
  const secret = (env.WA_CONTACTS_SECRET ?? '').trim();
  if (secret === '') return false;
  const header = req.headers.get('Authorization') ?? '';
  const prefix = 'Bearer ';
  if (!header.startsWith(prefix)) return false;
  const given = header.slice(prefix.length);
  let diff = secret.length ^ given.length;
  const n = Math.max(secret.length, given.length);
  for (let i = 0; i < n; i++) {
    diff |= (secret.charCodeAt(i) || 0) ^ (given.charCodeAt(i) || 0);
  }
  return diff === 0;
}

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/**
 * GET /internal/contacts?permission&stage&limit&cursor behind the shared
 * WA_CONTACTS_SECRET bearer. Without valid credentials it answers 401 and
 * nothing about the contacts. Phones travel in the JSON body, never URLs.
 */
export async function handleContactsList(req: Request, env: Env): Promise<Response> {
  if (!contactsAuthOk(req, env)) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const ns = env.REGISTRY;
  if (!ns) return json({ ok: false, error: 'unavailable' }, 503);
  const url = new URL(req.url);
  const body: Record<string, unknown> = { action: 'contactsList' };
  for (const key of ['permission', 'stage', 'limit', 'cursor'] as const) {
    const value = url.searchParams.get(key);
    if (value !== null) body[key] = value;
  }
  const stub = ns.get(ns.idFromName('operator'));
  return stub.fetch(
    new Request('https://operator/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  );
}

/**
 * POST /internal/contacts/trail with JSON {phone} behind the same bearer:
 * one contact with its dated trail. The phone rides the POST body so it
 * never lands in a URL.
 */
export async function handleContactTrail(req: Request, env: Env): Promise<Response> {
  if (!contactsAuthOk(req, env)) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  const ns = env.REGISTRY;
  if (!ns) return json({ ok: false, error: 'unavailable' }, 503);
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return json({ ok: false, error: 'bad request' }, 400);
  }
  const phone = typeof payload === 'object' && payload !== null ? (payload as { phone?: unknown }).phone : null;
  if (typeof phone !== 'string' || cleanPhone(phone) === '') {
    return json({ ok: false, error: 'bad request' }, 400);
  }
  const stub = ns.get(ns.idFromName('operator'));
  return stub.fetch(
    new Request('https://operator/call', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'contactTrail', phone }),
    })
  );
}
