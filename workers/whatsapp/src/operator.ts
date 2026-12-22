import { DurableObject } from 'cloudflare:workers';
import type { Env } from './env';
import { clientRef } from './address';
import { sendText, sendTextDetailed, sendTemplate, markRead, type DeliveryStatus, type Inbound } from './meta';
import {
  isOperatorWindowOpen,
  noteIdOf,
  recordSentNotice,
  upsertQueuedNote,
  type QueuedNote,
  type SentNotice,
} from './operator-window';
import { sendOperatorEmail } from './operator-mail';
import { bogotaDateKey, formatSlot } from './schedule';
import { guardConfig, bogotaHourKey, OPERATOR_DAILY, operatorQueue, guardFallbackTake, type GuardConfig } from './guard';
import { isQuietHour, nextQuietEnd, formatHeldSummary } from './quiet';
import { es } from '../../../src/i18n/es.ts';
import { HELP, parseCommand, looksLegacy, normName, err, type Parsed } from './commands';
import { nameBase, formatNote } from './registry';
import { PROMO_CATALOGUE, claimGift, claimSlot, promoListText, promoPreviewText } from './promo';
import { FOUNDING_TOTAL, writeFoundingLeft } from '../../../src/lib/founding-spots.ts';
import { modelConfig, runModel } from './brain';
import { chainRunner } from './provider';
import {
  MESSAGING_MODEL,
  MESSAGING_PROVIDER,
  applyPatch,
  cleanDay,
  emptyDay,
  type DayPatch,
  type DayUsage,
  type ModelCall,
} from './usage';
import { recapPrompt, recapData, parseRecap, HANDOFF_TTL_MS, isStaleHandoff } from './recap';
import { calendarCall } from './reservations';
import { contactKey } from './limits';
import {
  ensureContactsSchema,
  eraseContact,
  getContact,
  getContactTrail,
  listContacts,
  nextContactPurgeAt,
  purgeExpiredContacts,
  recordContactEvent,
  setNewsState,
  upsertContact,
  type NewsStatus,
} from './contacts';
import { minutesFor } from './booking';
import type { Lang } from './lang';
import {
  PROPOSAL_TTL_MS,
  operatorBookingPrompt,
  parseOperatorBooking,
  proposalStartMs,
  phoneDigits,
  proposalText,
  unknownClientText,
  missingWhenText,
  proposalCancelledText,
  proposalExpiredText,
  proposalConflictText,
  proposalFailedText,
  proposalBookedText,
  clientBookedText,
  type OperatorProposal,
} from './operator-booking';
import {
  answerOperatorAsk,
  buildAskContext,
  findMentioned,
  isHelpRequest,
  type AskMatched,
} from './operator-ask';

interface RegistryRow {
  name: string;
  phone: string;
  lang: string;
  kind: string;
  service: string;
  start: string | null;
  event_id: string | null;
  created_at: number;
  updated_at: number | null;
  tag: string | null;
  priority: string | null;
}

interface Pass {
  name: string;
  phone: string;
  at: number;
}

type Priority = 'high' | 'normal' | 'low';

const PRIO_WORD: Record<Priority, string> = { high: 'alta', normal: 'normal', low: 'baja' };

function prioRank(p: string | null): number {
  if (p === 'high') return 0;
  if (p === 'low') return 2;
  return 1;
}

function asPriority(p: unknown): Priority {
  return p === 'high' || p === 'low' ? p : 'normal';
}

export class Operator extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.ensureSchema();
    });
  }

  /** Fold one patch into today's agent-use totals without ever delaying
   *  or breaking the reply: the write is a local serialized SQLite UPSERT
   *  that never throws. */
  private countUsage(patch: DayPatch, nowMs: number = Date.now()): void {
    try {
      this.recordUsage(patch, nowMs);
    } catch {
      /* counting never breaks a reply */
    }
  }

  /** Merge one patch into the wa_usage row for the Bogota day of nowMs.
   *  Synchronous and throwing only on programmer error: callers swallow.
   *  The DO serializes fetches, so concurrent usageRecords all count. */
  private recordUsage(patch: DayPatch, nowMs: number = Date.now()): void {
    const day = bogotaDateKey(nowMs);
    let stored: unknown = null;
    try {
      const rows = this.ctx.storage.sql
        .exec('SELECT received, sent, sendFailed, providers FROM wa_usage WHERE day = ? LIMIT 1', day)
        .toArray() as Array<{ received: unknown; sent: unknown; sendFailed: unknown; providers: unknown }>;
      if (rows.length > 0) {
        let providers: unknown = [];
        try {
          providers = typeof rows[0].providers === 'string' ? JSON.parse(rows[0].providers) : [];
        } catch {
          providers = [];
        }
        stored = { received: rows[0].received, sent: rows[0].sent, sendFailed: rows[0].sendFailed, providers };
      }
    } catch {
      stored = null;
    }
    const merged = cleanDay(day, stored);
    try {
      applyPatch(merged, typeof patch === 'object' && patch !== null ? patch : {});
    } catch {
      /* a malformed patch counts as nothing */
    }
    this.ctx.storage.sql.exec(
      'INSERT INTO wa_usage (day, received, sent, sendFailed, providers) VALUES (?, ?, ?, ?, ?) ' +
        'ON CONFLICT(day) DO UPDATE SET received = excluded.received, sent = excluded.sent, ' +
        'sendFailed = excluded.sendFailed, providers = excluded.providers',
      merged.day,
      merged.received,
      merged.sent,
      merged.sendFailed,
      JSON.stringify(merged.providers)
    );
  }

  /** The last `days` Bogota days, newest last; missing days read as zeros. */
  private readUsageDays(days: number, nowMs: number = Date.now()): DayUsage[] {
    const out: DayUsage[] = [];
    for (let back = days - 1; back >= 0; back--) {
      const day = bogotaDateKey(nowMs - back * 86400000);
      try {
        const rows = this.ctx.storage.sql
          .exec('SELECT received, sent, sendFailed, providers FROM wa_usage WHERE day = ? LIMIT 1', day)
          .toArray() as Array<{ received: unknown; sent: unknown; sendFailed: unknown; providers: unknown }>;
        if (rows.length === 0) {
          out.push(emptyDay(day));
          continue;
        }
        let providers: unknown = [];
        try {
          providers = typeof rows[0].providers === 'string' ? JSON.parse(rows[0].providers) : [];
        } catch {
          providers = [];
        }
        out.push(cleanDay(day, { received: rows[0].received, sent: rows[0].sent, sendFailed: rows[0].sendFailed, providers }));
      } catch {
        out.push(emptyDay(day));
      }
    }
    return out;
  }

  /** One model call folded into today's totals. */
  private countCall(call: ModelCall): void {
    this.countUsage({ models: [call] });
  }

  /** A Meta messaging-API send folded into today's totals: the API never
   *  reports tokens, so its rows always read unknown, never zero. */
  private countSend(ok: boolean): void {
    this.countUsage(
      ok
        ? { sent: 1, models: [{ provider: MESSAGING_PROVIDER, model: MESSAGING_MODEL, ok: true }] }
        : { sendFailed: 1, models: [{ provider: MESSAGING_PROVIDER, model: MESSAGING_MODEL, ok: false }] }
    );
  }

  /** An operator- or client-bound text send that counts itself in today's
   *  totals. Resolves like sendText; counting never throws. */
  private async sendCounted(address: string, body: string): Promise<boolean> {
    let ok = false;
    try {
      ok = await sendText(this.env, address, body);
    } catch {
      ok = false;
    }
    this.countSend(ok);
    return ok;
  }

  private ensureSchema(): void {
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        phone TEXT PRIMARY KEY,
        name TEXT UNIQUE NOT NULL,
        lang TEXT NOT NULL DEFAULT 'es',
        kind TEXT NOT NULL DEFAULT 'handoff',
        service TEXT NOT NULL DEFAULT '',
        start TEXT,
        event_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER,
        tag TEXT,
        priority TEXT
      )
    `);
    try {
      this.ctx.storage.sql.exec('ALTER TABLE conversations ADD COLUMN updated_at INTEGER');
    } catch {
      /* the column already exists */
    }
    this.ctx.storage.sql.exec(`DROP TABLE IF EXISTS registry`);
    // Promotion claims, one row per phone: the claim and the count run in
    // this single serialized fetch, so two simultaneous claims cannot take
    // one slot. Rows stored before the catalogue carry no code and belong
    // to NOVENA24; every query reads them through COALESCE for that.
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS promo (
        phone TEXT PRIMARY KEY,
        slot INTEGER NOT NULL,
        at INTEGER NOT NULL
      )
    `);
    try {
      this.ctx.storage.sql.exec('ALTER TABLE promo ADD COLUMN code TEXT');
    } catch {
      /* the column already exists */
    }
    this.ctx.storage.sql.exec(`UPDATE promo SET code = 'NOVENA24' WHERE code IS NULL`);
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS guard (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      )
    `);
    // Daily agent-use totals, counts only: no phone number, name or
    // message text. One row per Bogota day; the DO serializes the
    // read-modify-write, so concurrent events are all counted.
    this.ctx.storage.sql.exec(`
      CREATE TABLE IF NOT EXISTS wa_usage (
        day TEXT PRIMARY KEY,
        received INTEGER NOT NULL,
        sent INTEGER NOT NULL,
        sendFailed INTEGER NOT NULL,
        providers TEXT NOT NULL
      )
    `);
    ensureContactsSchema(this.ctx.storage.sql);
  }

  private guardGet(key: string): string | null {
    const rows = this.ctx.storage.sql
      .exec('SELECT value FROM guard WHERE key = ? LIMIT 1', key)
      .toArray() as Array<{ value: string }>;
    return rows.length > 0 ? rows[0].value : null;
  }

  private guardSet(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      'INSERT INTO guard (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value
    );
  }

  private guardNum(key: string): number {
    const n = Number(this.guardGet(key));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }

  private getPass(): Pass | null {
    try {
      const raw = this.guardGet('pass');
      if (!raw) return null;
      const p = JSON.parse(raw) as Partial<Pass>;
      if (typeof p.name !== 'string' || !p.name || typeof p.phone !== 'string' || !p.phone) return null;
      if (typeof p.at !== 'number' || !Number.isFinite(p.at)) return null;
      return { name: p.name, phone: p.phone, at: p.at };
    } catch {
      return null;
    }
  }

  private setPass(pass: Pass | null): void {
    if (!pass) {
      this.ctx.storage.sql.exec('DELETE FROM guard WHERE key = ?', 'pass');
      return;
    }
    this.guardSet('pass', JSON.stringify(pass));
  }

  private isAway(): boolean {
    return this.guardGet('away') === '1';
  }

  private setAway(away: boolean): void {
    if (away) {
      this.guardSet('away', '1');
      return;
    }
    this.ctx.storage.sql.exec('DELETE FROM guard WHERE key = ?', 'away');
  }

  /** The one pending operator proposal, if it is still well formed. */
  private getProposal(): OperatorProposal | null {
    try {
      const raw = this.guardGet('opbooking');
      if (!raw) return null;
      const p = JSON.parse(raw) as Partial<OperatorProposal>;
      if (typeof p.phone !== 'string' || !p.phone) return null;
      if (typeof p.startIso !== 'string' || !p.startIso) return null;
      if (typeof p.service !== 'string' || !p.service) return null;
      if (typeof p.minutes !== 'number' || !Number.isFinite(p.minutes) || p.minutes <= 0) return null;
      if (typeof p.createdAt !== 'number' || typeof p.expiresAt !== 'number') return null;
      return {
        name: typeof p.name === 'string' ? p.name : '',
        phone: p.phone,
        hasConversation: p.hasConversation === true,
        service: p.service,
        minutes: Math.floor(p.minutes),
        startIso: p.startIso,
        notify: p.notify === true,
        createdAt: p.createdAt,
        expiresAt: p.expiresAt,
      };
    } catch {
      return null;
    }
  }

  private setProposal(p: OperatorProposal): void {
    this.guardSet('opbooking', JSON.stringify(p));
  }

  private clearProposal(): void {
    this.ctx.storage.sql.exec('DELETE FROM guard WHERE key = ?', 'opbooking');
  }

  private getQueue(): QueuedNote[] {
    try {
      const raw = this.guardGet('passQueue');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (q): q is QueuedNote =>
          typeof q === 'object' &&
          q !== null &&
          typeof (q as QueuedNote).name === 'string' &&
          typeof (q as QueuedNote).text === 'string' &&
          typeof (q as QueuedNote).tag === 'string'
      );
    } catch {
      return [];
    }
  }

  private setQueue(queue: QueuedNote[]): void {
    this.guardSet('passQueue', JSON.stringify(queue));
  }

  /** Keep an undelivered note for the next operator contact, capped at 50. */
  private enqueueRetained(note: QueuedNote): void {
    this.setQueue(upsertQueuedNote(this.getQueue(), note));
  }

  /** Accepted operator-bound text sends, newest last, capped at 100. Kept
   *  in the guard row (like `passQueue`/`opbooking`) so a late 131047
   *  delivery status can fall back for the notice its message carried. */
  private getSentNotices(): SentNotice[] {
    try {
      const raw = this.guardGet('sentNotices');
      if (!raw) return [];
      const parsed = JSON.parse(raw) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (n): n is SentNotice =>
          typeof n === 'object' &&
          n !== null &&
          typeof (n as SentNotice).messageId === 'string' &&
          typeof (n as SentNotice).body === 'string' &&
          typeof (n as SentNotice).note === 'object' &&
          (n as SentNotice).note !== null &&
          typeof (n as SentNotice).note.name === 'string'
      );
    } catch {
      return [];
    }
  }

  private setSentNotices(notices: SentNotice[]): void {
    this.guardSet('sentNotices', JSON.stringify(notices));
  }

  /** When the operator last wrote, or 0 when unknown. */
  private lastOperatorInbound(): number {
    return this.guardNum('operatorLastInbound');
  }

  /** Closed-window fallback: wake the operator with the configured template.
   *  The note itself stays queued — a template carries no note content. */
  private async templateFallback(operator: string, errorCode?: number): Promise<void> {
    if (errorCode !== 131047) return;
    const template = this.env.OPERATOR_ALERT_TEMPLATE;
    if (!template) return;
    try {
      this.countSend(await sendTemplate(this.env, operator, template));
    } catch {
      this.countSend(false);
      /* the note stays queued regardless */
    }
  }

  /** One path for every operator-bound WhatsApp notice. Past 23h50m without
   *  an operator message (or with none recorded) the window is closed: no
   *  text is attempted, the alert template wakes the operator once per
   *  notice, the same note goes by email once, and the note stays queued.
   *  Inside the window the text send decides: an accepted send records its
   *  message id for a late 131047 status, a 131047 failure wakes with the
   *  template, and every failure emails and queues exactly as today. True
   *  on a delivered WhatsApp send, false on any failure (email or not). */
  private async sendWithFallback(
    operator: string,
    body: string,
    meta: QueuedNote,
    opts: { tryTemplate?: boolean; notes?: QueuedNote[] } = {}
  ): Promise<boolean> {
    const now = Date.now();
    const noteId = noteIdOf(meta);
    const isSummary = Array.isArray(opts.notes) && opts.notes.length > 1;
    if (!isOperatorWindowOpen(this.lastOperatorInbound(), now)) {
      // Closed window: the text would fail, so it is never attempted.
      const queue = this.getQueue();
      const byId = new Map(queue.map((q) => [noteIdOf(q), q]));
      const templateDone = isSummary
        ? opts.notes!.every((n) => byId.get(noteIdOf(n))?.templateSent === true || n.templateSent === true)
        : byId.get(noteId)?.templateSent === true || meta.templateSent === true;
      const emailDone = isSummary
        ? opts.notes!.every((n) => byId.get(noteIdOf(n))?.emailSent === true || n.emailSent === true)
        : byId.get(noteId)?.emailSent === true || meta.emailSent === true;
      const wantTemplate = opts.tryTemplate !== false && !templateDone && !!this.env.OPERATOR_ALERT_TEMPLATE;
      // Claim both channels before the awaits: one notice, one wake, one mail.
      // A multi-note summary flags its carried notes instead of appending a
      // synthetic [resumen] entry that would duplicate them on drain.
      if (isSummary) {
        for (const n of opts.notes!) {
          this.enqueueRetained({ ...n, templateSent: true, emailSent: true });
        }
      } else {
        this.enqueueRetained({ ...meta, id: noteId, body, templateSent: true, emailSent: true });
      }
      if (wantTemplate) await this.templateFallback(operator, 131047);
      if (!emailDone) {
        await sendOperatorEmail(this.env, { name: meta.name, tag: meta.tag, text: body });
      }
      return false;
    }
    let res: Awaited<ReturnType<typeof sendTextDetailed>>;
    try {
      res = await sendTextDetailed(this.env, operator, body);
      this.countSend(res.ok);
    } catch {
      // A thrown send never had a template reason: email and queue only.
      this.countSend(false);
      if (isSummary) {
        for (const n of opts.notes!) {
          this.enqueueRetained({ ...n, emailSent: true });
        }
      } else {
        this.enqueueRetained({ ...meta, id: noteId, body, emailSent: true });
      }
      await sendOperatorEmail(this.env, { name: meta.name, tag: meta.tag, text: body });
      return false;
    }
    if (res.ok) {
      if (res.messageId) {
        this.setSentNotices(
          recordSentNotice(this.getSentNotices(), {
            messageId: res.messageId,
            noteId,
            note: { ...meta, id: noteId, body },
            notes: opts.notes?.map((n) => ({ ...n })),
            body,
            sentAt: now,
            templateSent: false,
            emailSent: false,
          })
        );
      }
      return true;
    }
    const queue = this.getQueue();
    const byId = new Map(queue.map((q) => [noteIdOf(q), q]));
    const templateDone = isSummary
      ? opts.notes!.every((n) => byId.get(noteIdOf(n))?.templateSent === true || n.templateSent === true)
      : byId.get(noteId)?.templateSent === true || meta.templateSent === true;
    const wantTemplate =
      opts.tryTemplate !== false && !templateDone && res.errorCode === 131047 && !!this.env.OPERATOR_ALERT_TEMPLATE;
    if (isSummary) {
      for (const n of opts.notes!) {
        const existing = byId.get(noteIdOf(n));
        this.enqueueRetained({
          ...n,
          templateSent: wantTemplate || existing?.templateSent === true || n.templateSent === true,
          emailSent: true,
        });
      }
    } else {
      this.enqueueRetained({
        ...meta,
        id: noteId,
        body,
        templateSent: wantTemplate || templateDone,
        emailSent: true,
      });
    }
    if (wantTemplate) await this.templateFallback(operator, res.errorCode);
    await sendOperatorEmail(this.env, { name: meta.name, tag: meta.tag, text: body });
    return false;
  }

  /** A late 131047 delivery status for a message sent to the operator: the
   *  text never arrived, so the notice it carried falls back to the alert
   *  template plus email and waits in the queue, once per notice. Statuses
   *  for client-bound messages never reach here (see index.ts). */
  async deliveryStatus(s: DeliveryStatus): Promise<void> {
    this.ensureSchema();
    if (!s || typeof s.id !== 'string' || !s.id) return;
    if (s.status !== 'failed') return;
    if (!Array.isArray(s.errorCodes) || !s.errorCodes.includes(131047)) return;
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    if (!operator || s.recipient !== operator) return;
    const notices = this.getSentNotices();
    const idx = notices.findIndex((n) => n.messageId === s.id);
    if (idx < 0) return;
    const notice = notices[idx];
    if (notice.templateSent && notice.emailSent) return;
    const carried = notice.notes && notice.notes.length > 0 ? notice.notes : [notice.note];
    const priorQueue = new Map(this.getQueue().map((q) => [noteIdOf(q), q]));
    const sameNote = notices.filter((n) => n.noteId === notice.noteId && n.messageId !== notice.messageId);
    const templateDone =
      notice.templateSent ||
      sameNote.some((n) => n.templateSent) ||
      carried.every((n) => priorQueue.get(noteIdOf(n))?.templateSent === true || n.templateSent === true);
    const emailDone =
      notice.emailSent ||
      sameNote.some((n) => n.emailSent) ||
      carried.every((n) => priorQueue.get(noteIdOf(n))?.emailSent === true || n.emailSent === true);
    const wantTemplate = !templateDone && !!this.env.OPERATOR_ALERT_TEMPLATE;
    const wantEmail = !emailDone;
    // Claim both channels and requeue before the awaits: a duplicate status
    // for the same message (or a second message for the same notice) stays silent.
    const lastInbound = this.lastOperatorInbound();
    if (notice.sentAt >= lastInbound) {
      this.ctx.storage.sql.exec('DELETE FROM guard WHERE key = ?', 'operatorLastInbound');
    }
    notice.templateSent = true;
    notice.emailSent = true;
    notices[idx] = notice;
    this.setSentNotices(notices);
    for (const n of carried) {
      this.enqueueRetained({ ...n, templateSent: true, emailSent: true });
    }
    if (wantTemplate) await this.templateFallback(operator, 131047);
    if (wantEmail) {
      await sendOperatorEmail(this.env, { name: notice.note.name, tag: notice.note.tag, text: notice.body });
    }
  }

  /** Registry HTTP entry: register/release/note calls from Conversation objects. */
  async fetch(req: Request): Promise<Response> {
    this.ensureSchema();
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return Response.json({ ok: false }, { status: 400 });
    }
    if (typeof body !== 'object' || body === null) {
      return Response.json({ ok: false }, { status: 400 });
    }
    const { action } = body as { action?: unknown };
    if (action === 'register') {
      const name = this.upsert(body as Record<string, unknown>);
      await this.armWake(Date.now());
      return Response.json({ name });
    }
    if (action === 'release') {
      const phone = (body as { phone?: unknown }).phone;
      if (typeof phone === 'string' && phone) {
        this.ctx.storage.sql.exec('DELETE FROM conversations WHERE phone = ?', phone);
        await this.armWake(Date.now());
      }
      return Response.json({ ok: true });
    }
    if (action === 'guard') {
      return Response.json(await this.guard(body as Record<string, unknown>));
    }
    if (action === 'note') {
      await this.onNote(body as Record<string, unknown>);
      return Response.json({ ok: true });
    }
    if (action === 'promo') {
      const phone = (body as { phone?: unknown }).phone;
      if (typeof phone !== 'string' || !phone) return Response.json({ ok: false }, { status: 400 });
      const rawCode = (body as { code?: unknown }).code;
      const code = typeof rawCode === 'string' && rawCode ? rawCode.toUpperCase() : 'NOVENA24';
      const def = PROMO_CATALOGUE.find((d) => d.code === code);
      if (!def) return Response.json({ ok: false }, { status: 400 });
      if (def.kind === 'gift') {
        return Response.json(claimGift(this.ctx.storage.sql, phone, code, Date.now()));
      }
      return Response.json(claimSlot(this.ctx.storage.sql, phone, code, Date.now(), def.slotsN ?? 3));
    }
    if (action === 'bookingDigest') {
      return Response.json(await this.onBookingDigest(body as Record<string, unknown>));
    }
    if (action === 'bookingDigestSent') {
      const dateKey = (body as { dateKey?: unknown }).dateKey;
      const sent = typeof dateKey === 'string' && dateKey !== '' && this.guardGet('guard:booking-digest:' + dateKey) !== null;
      return Response.json({ sent });
    }
    if (action === 'passAlive') {
      const b = body as { name?: unknown; at?: unknown };
      const pass = this.getPass();
      if (pass && typeof b.name === 'string' && b.name === pass.name && typeof b.at === 'number') {
        this.setPass({ ...pass, at: b.at });
      }
      return Response.json({ ok: true });
    }
    if (action === 'passExpired') {
      const b = body as { name?: unknown };
      const pass = this.getPass();
      if (pass && typeof b.name === 'string' && b.name === pass.name) {
        await this.expirePass(Date.now(), false);
      } else if (!pass) {
        await this.flush();
      }
      return Response.json({ ok: true });
    }
    // One event folded into today's agent-use totals. Fire-and-forget
    // from every recording site; never throws, never delays a reply.
    if (action === 'usageRecord') {
      const b = body as { patch?: unknown; nowMs?: unknown; now?: unknown };
      const nowMs =
        typeof b.nowMs === 'number' && Number.isFinite(b.nowMs)
          ? b.nowMs
          : typeof b.now === 'number' && Number.isFinite(b.now)
            ? b.now
            : Date.now();
      try {
        this.recordUsage((b.patch ?? {}) as DayPatch, nowMs);
      } catch {
        /* counting never breaks the caller */
      }
      return Response.json({ ok: true });
    }
    // The last N Bogota days of agent-use totals, missing days as zeros.
    if (action === 'usageRead') {
      const b = body as { days?: unknown; nowMs?: unknown; now?: unknown };
      const n = typeof b.days === 'number' ? b.days : 30;
      const days = n === 7 || n === 30 || n === 90 ? n : 30;
      const nowMs =
        typeof b.nowMs === 'number' && Number.isFinite(b.nowMs)
          ? b.nowMs
          : typeof b.now === 'number' && Number.isFinite(b.now)
            ? b.now
            : Date.now();
      try {
        return Response.json({ ok: true, days: this.readUsageDays(days, nowMs) });
      } catch {
        return Response.json({ ok: false }, { status: 500 });
      }
    }
    // The contact list: one row per person who wrote, with a dated trail.
    // Written by the per-chat Conversation objects, read by the site's
    // authenticated contacts API. Phone numbers stay in bodies, never logs.
    if (action === 'contactUpsert') {
      const b = body as Record<string, unknown>;
      if (typeof b['phone'] !== 'string' || !b['phone']) {
        return Response.json({ ok: false }, { status: 400 });
      }
      upsertContact(this.ctx.storage.sql, {
        phone: b['phone'],
        name: b['name'],
        lang: b['lang'],
        origin: b['origin'],
        at: typeof b['at'] === 'number' ? (b['at'] as number) : Date.now(),
        stage: b['stage'],
        action: b['lastAction'],
        actionAt: b['lastActionAt'],
      });
      await this.armWake(Date.now());
      return Response.json({ ok: true });
    }
    if (action === 'contactEvent') {
      const b = body as Record<string, unknown>;
      if (typeof b['phone'] !== 'string' || !b['phone'] || typeof b['eventAction'] !== 'string') {
        return Response.json({ ok: false }, { status: 400 });
      }
      recordContactEvent(
        this.ctx.storage.sql,
        b['phone'],
        b['eventAction'],
        typeof b['at'] === 'number' ? (b['at'] as number) : Date.now(),
        b['detail']
      );
      return Response.json({ ok: true });
    }
    if (action === 'contactSetNews') {
      const b = body as Record<string, unknown>;
      const status = b['status'];
      const valid: ReadonlySet<string> = new Set(['none', 'asked', 'granted', 'declined', 'withdrawn']);
      if (typeof b['phone'] !== 'string' || !b['phone'] || typeof status !== 'string' || !valid.has(status)) {
        return Response.json({ ok: false }, { status: 400 });
      }
      setNewsState(this.ctx.storage.sql, b['phone'], {
        status: status as NewsStatus,
        askedAt: b['askedAt'],
        decidedAt: b['decidedAt'],
        wording: b['wording'],
        lang: b['lang'],
        at: typeof b['at'] === 'number' ? (b['at'] as number) : Date.now(),
      });
      await this.armWake(Date.now());
      return Response.json({ ok: true });
    }
    if (action === 'contactErase') {
      const b = body as { phone?: unknown };
      if (typeof b.phone !== 'string' || !b.phone) {
        return Response.json({ ok: false }, { status: 400 });
      }
      eraseContact(this.ctx.storage.sql, b.phone);
      await this.armWake(Date.now());
      return Response.json({ ok: true });
    }
    if (action === 'contactsList') {
      const b = body as Record<string, unknown>;
      const page = listContacts(this.ctx.storage.sql, {
        permission: b['permission'],
        stage: b['stage'],
        limit:
          typeof b['limit'] === 'string'
            ? b['limit'].trim() === ''
              ? undefined
              : Number(b['limit'])
            : b['limit'],
        cursor: b['cursor'],
      });
      return Response.json({ ok: true, ...page });
    }
    if (action === 'contactTrail') {
      const b = body as { phone?: unknown };
      if (typeof b.phone !== 'string' || !b.phone) {
        return Response.json({ ok: false }, { status: 400 });
      }
      const trail = getContactTrail(this.ctx.storage.sql, b.phone);
      if (!trail) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, ...trail });
    }
    // The one news-permission read for the per-chat objects: a phone with
    // no contact row reads as `none` (200), never as an error, so unknown
    // stays distinct from a broken store (500). Lighter than contactTrail:
    // no 500-event history crosses the wire for one status lookup.
    if (action === 'contactNewsStatus') {
      const b = body as { phone?: unknown };
      if (typeof b.phone !== 'string' || b.phone.trim() === '') {
        return Response.json({ ok: false }, { status: 400 });
      }
      try {
        const row = getContact(this.ctx.storage.sql, b.phone);
        return Response.json({ ok: true, newsStatus: row?.news_status ?? 'none' });
      } catch {
        return Response.json({ ok: false }, { status: 500 });
      }
    }
    return Response.json({ ok: false }, { status: 400 });
  }

  /**
   * Worker-wide spending counters, one serialized owner so concurrent
   * messages from different numbers count exactly once. The check and the
   * increment run in the same serialized fetch: admitted calls are counted,
   * denied calls never run.
   */
  private async guard(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const cfg: GuardConfig = guardConfig(this.env);
    const now = typeof body['now'] === 'number' && Number.isFinite(body['now']) ? (body['now'] as number) : Date.now();
    const op = body['op'];
    if (op === 'model') {
      const day = bogotaDateKey(now);
      const key = 'guard:model:' + day;
      if (this.guardNum(key) >= cfg.modelsPerDay) {
        const notified = 'guard:modelNotified:' + day;
        if (!this.guardGet(notified)) {
          this.guardSet(notified, '1');
          const lang = body['lang'] === 'en' ? 'en' : 'es';
          // High-priority notes skip the hourly cap: the once-a-day notice
          // is never dropped, and it waits out quiet hours like the rest.
          await this.deliver({ name: 'sistema', text: OPERATOR_DAILY[lang], tag: 'AVISO', priority: 'high' });
        }
        return { ok: false };
      }
      this.guardSet(key, String(this.guardNum(key) + 1));
      return { ok: true };
    }
    if (op === 'fallback') {
      const key = 'guard:fallback:' + bogotaDateKey(now);
      this.guardSet(key, String(this.guardNum(key) + 1));
      return { ok: true };
    }
    if (op === 'handoff') {
      const client = typeof body['client'] === 'string' ? body['client'] : '';
      if (!client) return { ok: true };
      const key = 'guard:handoff:' + client;
      const last = this.guardNum(key);
      if (last > 0 && now - last < cfg.handoffMs) return { ok: false };
      this.guardSet(key, String(now));
      return { ok: true };
    }
    if (op === 'quietHold') {
      return { held: this.isAway() || isQuietHour(now, guardConfig(this.env)) };
    }
    if (op === 'opmsg') {
      // While a passthrough is open the agent sends nothing about other
      // conversations: their sends are denied here and queued as notes.
      const pass = this.getPass();
      const phone = typeof body['phone'] === 'string' ? body['phone'] : '';
      if (pass && phone && phone !== pass.phone) return { send: false, firstOver: false, waiting: 0 };
      const key = 'guard:opmsg:' + bogotaHourKey(now);
      const n = this.guardNum(key) + 1;
      this.guardSet(key, String(n));
      return { send: n <= cfg.opMsgsPerHour, firstOver: n === cfg.opMsgsPerHour + 1, waiting: Math.max(0, n - cfg.opMsgsPerHour) };
    }
    return { ok: false };
  }

  private emailLocal(email: string): string {
    const at = email.indexOf('@');
    return (at >= 0 ? email.slice(0, at) : email).trim();
  }

  private upsert(body: Record<string, unknown>): string {
    const phone = typeof body['phone'] === 'string' ? body['phone'] : '';
    if (!phone) return '';
    const str = (key: string): string => (typeof body[key] === 'string' ? (body[key] as string) : '');
    // The same phone keeps its name for the life of the stored conversation.
    const existing = this.ctx.storage.sql
      .exec('SELECT name FROM conversations WHERE phone = ? LIMIT 1', phone)
      .toArray() as Array<{ name: string }>;
    if (existing.length > 0) {
      this.ctx.storage.sql.exec(
        'UPDATE conversations SET lang = ?, kind = ?, service = ?, start = ?, event_id = ?, updated_at = ? WHERE phone = ?',
        str('lang') || 'es',
        str('kind') || 'handoff',
        str('service'),
        typeof body['start'] === 'string' ? (body['start'] as string) : null,
        typeof body['eventId'] === 'string' ? (body['eventId'] as string) : null,
        Date.now(),
        phone
      );
      return existing[0].name;
    }
    const taken = new Set(
      (
        this.ctx.storage.sql.exec('SELECT name FROM conversations').toArray() as Array<{ name: string }>
      ).map((r) => r.name)
    );
    const base = nameBase(str('name') || this.emailLocal(str('email')));
    let candidate = base;
    let i = 2;
    while (taken.has(candidate)) {
      const suffix = '-' + i;
      // Drop a hyphen the cut may leave so a suffix never reads `name--2`.
      candidate = base.slice(0, 16 - suffix.length).replace(/-+$/, '') + suffix;
      i += 1;
    }
    const now = Date.now();
    this.ctx.storage.sql.exec(
      'INSERT INTO conversations (phone, name, lang, kind, service, start, event_id, created_at, updated_at, tag, priority) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      phone,
      candidate,
      str('lang') || 'es',
      str('kind') || 'handoff',
      str('service'),
      typeof body['start'] === 'string' ? (body['start'] as string) : null,
      typeof body['eventId'] === 'string' ? (body['eventId'] as string) : null,
      now,
      now,
      null,
      null
    );
    return candidate;
  }

  private lookup(name: string): RegistryRow | null {
    const rows = this.ctx.storage.sql
      .exec('SELECT name, phone, lang, kind, service, start, event_id, created_at, updated_at, tag, priority FROM conversations WHERE name = ? LIMIT 1', name)
      .toArray() as unknown as RegistryRow[];
    return rows.length > 0 ? rows[0] : null;
  }

  private lookupByPhone(phone: string): RegistryRow | null {
    const rows = this.ctx.storage.sql
      .exec('SELECT name, phone, lang, kind, service, start, event_id, created_at, updated_at, tag, priority FROM conversations WHERE phone = ? LIMIT 1', phone)
      .toArray() as unknown as RegistryRow[];
    return rows.length > 0 ? rows[0] : null;
  }

  private async onNote(body: Record<string, unknown>): Promise<void> {
    const name = typeof body['name'] === 'string' ? body['name'] : '';
    const text = typeof body['text'] === 'string' ? body['text'] : '';
    const tag = typeof body['tag'] === 'string' && body['tag'] ? body['tag'] : 'AVISO';
    const priority = asPriority(body['priority']);
    if (!name || !text) return;
    if (this.lookup(name)) {
      this.ctx.storage.sql.exec('UPDATE conversations SET tag = ?, priority = ?, updated_at = ? WHERE name = ?', tag, priority, Date.now(), name);
    }
    await this.deliver({ name, text, tag, priority });
  }

  /**
   * The morning booking digest: one send per Bogota day, through the operator gate
   * with the quiet-hours exemption (06:30 is inside quiet hours) but held
   * like any other note while the operator is away. The day is marked when
   * the gate takes the note — sent, queued or empty — so a retry never sends
   * twice, /active still flushes the held digest, and a booking that lands
   * later on a quiet morning still reaches the operator at once.
   */
  private async onBookingDigest(body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const dateKey = typeof body['dateKey'] === 'string' ? body['dateKey'] : '';
    const text = typeof body['text'] === 'string' ? body['text'] : '';
    if (!dateKey) return { sent: false };
    const key = 'guard:booking-digest:' + dateKey;
    if (this.guardGet(key) !== null) return { sent: false };
    this.guardSet(key, '1');
    if (!text) return { sent: false };
    await this.deliver({ name: 'booking-digest', text, tag: 'AGENDA', priority: 'normal' }, { exemptQuiet: true });
    return { sent: true };
  }

  /**
   * The one gate for every operator-bound send: while a passthrough is
   * open, while away, or inside quiet hours the note waits in the queue.
   * Only exemptQuiet (a scheduled message that must arrive early) skips
   * quiet hours, and nothing skips away. Direct replies to the operator's
   * own messages never go through here.
   */
  private async deliver(note: QueuedNote, opts: { exemptQuiet?: boolean } = {}): Promise<void> {
    if (this.getPass()) {
      this.enqueueRetained(note);
      return;
    }
    const cfg = guardConfig(this.env);
    const now = Date.now();
    if (this.isAway()) {
      this.enqueueRetained(note);
      return;
    }
    if (!opts.exemptQuiet && isQuietHour(now, cfg)) {
      this.enqueueRetained(note);
      await this.armWake(now);
      return;
    }
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    const body = formatNote(note.name, note.text, note.tag, asPriority(note.priority));
    if (note.priority === 'high') {
      // High-priority notes are never dropped by the operator-notice limits.
      // A failed send keeps the note: it goes out on the next contact.
      if (!(await this.sendWithFallback(operator, body, note))) this.enqueueRetained(note);
      return;
    }
    const grant = await this.guard({ op: 'opmsg', now: Date.now() });
    if (grant.send) {
      if (!(await this.sendWithFallback(operator, body, note))) this.enqueueRetained(note);
    } else if (grant.firstOver) {
      if (!(await this.sendWithFallback(operator, operatorQueue('es', Number(grant.waiting) || 0), note)))
        this.enqueueRetained(note);
    }
  }

  /** Next wake-up: the pass idle close, a proposal expiry, the oldest handoff expiry, or 07:00 when quiet alone holds notes. */
  private async armWake(now: number): Promise<void> {
    const cfg = guardConfig(this.env);
    const times: number[] = [];
    const pass = this.getPass();
    if (pass) times.push(pass.at + cfg.passthroughIdleMs);
    const pending = this.getProposal();
    if (pending) times.push(pending.expiresAt);
    try {
      const oldest = this.ctx.storage.sql
        .exec("SELECT MIN(COALESCE(updated_at, created_at)) AS oldest FROM conversations WHERE kind = 'handoff'")
        .toArray() as Array<{ oldest: number | null }>;
      const o = oldest.length > 0 ? oldest[0].oldest : null;
      if (typeof o === 'number' && Number.isFinite(o)) times.push(o + HANDOFF_TTL_MS);
    } catch {
      /* without a handoff row there is nothing to expire */
    }
    if (!this.isAway() && this.getQueue().length > 0 && isQuietHour(now, cfg)) {
      times.push(nextQuietEnd(now, cfg));
    }
    try {
      const purgeAt = nextContactPurgeAt(this.ctx.storage.sql, now);
      if (typeof purgeAt === 'number' && Number.isFinite(purgeAt)) times.push(purgeAt);
    } catch {
      /* without contacts there is nothing to purge */
    }
    try {
      if (times.length > 0) await this.ctx.storage.setAlarm(Math.min(...times));
      else await this.ctx.storage.deleteAlarm();
    } catch {
      /* without an alarm the next command still acts */
    }
  }

  /** Held notes go out as one summary, oldest first, grouped by conversation. */
  private async flushSummary(): Promise<void> {
    const queue = this.getQueue();
    if (queue.length === 0) return;
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    const body = formatHeldSummary(queue.map((q) => ({ ...q, priority: asPriority(q.priority) })));
    // The summary stays held: the queue clears only on a success.
    const meta: QueuedNote =
      queue.length === 1 ? queue[0] : { name: 'resumen', tag: 'RESUMEN', priority: 'normal', text: body };
    if (!(await this.sendWithFallback(operator, body, meta, { notes: queue.map((q) => ({ ...q })) }))) return;
    this.setQueue([]);
  }

  /** Queued notes go out in order, highest priority first. */
  private async flush(): Promise<void> {
    const queue = this.getQueue();
    if (queue.length === 0) return;
    const now = Date.now();
    if (this.isAway() || isQuietHour(now, guardConfig(this.env))) {
      // Only the delivery waits: keep holding and wake at 07:00 when
      // quiet alone holds the queue.
      await this.armWake(now);
      return;
    }
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    const ordered = queue
      .map((q, idx) => ({ q, idx }))
      .sort((a, b) => prioRank(a.q.priority) - prioRank(b.q.priority) || a.idx - b.idx)
      .map(({ q }) => q);
    const orderedIds = new Set(ordered.map((n) => noteIdOf(n)));
    const failed: QueuedNote[] = [];
    for (const note of ordered) {
      const body = formatNote(note.name, note.text, note.tag, asPriority(note.priority));
      // One wake per flush: every failure still keeps its own note.
      if (!(await this.sendWithFallback(operator, body, note, { tryTemplate: failed.length === 0 })))
        failed.push(note);
    }
    // Only delivered notes leave the queue; preserve flags written during
    // sendWithFallback and any notes enqueued while flush awaited sends.
    const latest = this.getQueue();
    const latestById = new Map(latest.map((q) => [noteIdOf(q), q]));
    const nextFailed = failed.map((n) => latestById.get(noteIdOf(n)) ?? n);
    const arrived = latest.filter((q) => !orderedIds.has(noteIdOf(q)));
    const merged = [...nextFailed, ...arrived];
    this.setQueue(merged.length > 50 ? merged.slice(merged.length - 50) : merged);
  }

  /**
   * Close an idle passthrough: the client notice, the queued notes, and the
   * agent takes over again. Runs before every command and on the alarm.
   */
  private async expirePass(now: number, tellConversation = true): Promise<void> {
    const pass = this.getPass();
    if (!pass) return;
    const idle = guardConfig(this.env).passthroughIdleMs;
    if (!(now >= pass.at + idle)) return;
    this.setPass(null);
    await this.armWake(now);
    if (tellConversation) {
      await this.control(pass.phone, { action: 'releaseTake' });
    }
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    if (this.isAway() || isQuietHour(now, guardConfig(this.env))) {
      // Nothing reaches the phone now: the notice joins the held summary.
      await this.deliver({ name: pass.name, text: 'liberada por inactividad', tag: 'DIRECTO', priority: 'normal' });
    } else {
      try {
        await this.sendCounted(operator, '[' + pass.name + '] liberada por inactividad');
      } catch {
        /* the queued notes below still follow */
      }
    }
    await this.flush();
  }

  private async control(
    phone: string,
    action: Record<string, unknown>
  ): Promise<{ ok: boolean }> {
    try {
      const stub = this.env.CONVERSATION.get(this.env.CONVERSATION.idFromName(phone));
      const res = await stub.fetch(
        new Request('https://conversation/control', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(action),
        })
      );
      const data = (await res.json()) as { ok?: unknown };
      return { ok: data.ok === true };
    } catch {
      return { ok: false };
    }
  }

  private async controlData<T>(phone: string, action: Record<string, unknown>): Promise<T | null> {
    try {
      const stub = this.env.CONVERSATION.get(this.env.CONVERSATION.idFromName(phone));
      const res = await stub.fetch(
        new Request('https://conversation/control', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(action),
        })
      );
      return (await res.json()) as T;
    } catch {
      return null;
    }
  }

  async alarm(): Promise<void> {
    this.ensureSchema();
    const now = Date.now();
    await this.expirePass(now);
    await this.expireProposal(now);
    this.ctx.storage.sql.exec(
      "DELETE FROM conversations WHERE kind = 'handoff' AND COALESCE(updated_at, created_at) <= ?",
      now - HANDOFF_TTL_MS
    );
    // Six-month contact retention: contacts without permission expire six
    // months after their last message; granted ones survive until withdraw.
    purgeExpiredContacts(this.ctx.storage.sql, now);
    const pass = this.getPass();
    if (pass) {
      const idle = guardConfig(this.env).passthroughIdleMs;
      const times = [pass.at + idle];
      const pending = this.getProposal();
      if (pending) times.push(pending.expiresAt);
      try {
        await this.ctx.storage.setAlarm(Math.min(...times));
      } catch {
        /* without an alarm the next command still expires the pass */
      }
      return;
    }
    // Away wins over the morning: only /active releases those notes. A
    // pending proposal still keeps its own wake so it expires on time.
    if (this.isAway()) {
      await this.armWake(now);
      return;
    }
    if (!isQuietHour(now, guardConfig(this.env))) {
      await this.flushSummary();
      await this.armWake(now);
      return;
    }
    await this.armWake(now);
  }

  /** An operator message from OPERATOR_PHONE: a command, never a conversation. */
  async command(m: Inbound): Promise<void> {
    this.ensureSchema();
    const operator = this.env.OPERATOR_PHONE.replace(/\D/g, '');
    if (m.from !== operator) return;
    try {
      await markRead(this.env, m.id);
    } catch {
      /* ignored */
    }
    // The operator wrote: the 24-hour window reopens from now. Recorded
    // before the flush so the queued notes go out as text on this contact.
    this.guardSet('operatorLastInbound', String(Date.now()));
    await this.expirePass(Date.now());
    // Retained handoff notes go out on any operator contact. The away,
    // quiet-hour and passthrough gates inside flush() still hold them back.
    if (!this.getPass()) await this.flush();
    const text = m.text ?? '';
    const parsed: Parsed | null = parseCommand(text);
    if (!parsed) {
      if (looksLegacy(text)) {
        await this.sendCounted(m.from, HELP);
        return;
      }
      // Anything that reads as a command is answered here, even while a
      // passthrough is open: a command never reaches the client.
      if (text.trim().startsWith('/')) {
        await this.sendCounted(m.from, err('No reconozco ese comando.'));
        return;
      }
      // A passthrough owns plain operator text; outside one it may be an
      // operator booking request, answered below. Slash commands keep
      // precedence: this branch only runs for non-command text.
      const pass = this.getPass();
      if (pass && text.trim()) {
        await this.relayToPass(m.from, pass, text);
        return;
      }
      await this.handleOperatorText(m.from, text);
      return;
    }
    if (parsed.cmd === 'help') {
      await this.sendCounted(m.from, HELP);
      return;
    }
    if (parsed.cmd === 'recap' && !parsed.name) {
      await this.sendCounted(m.from, await this.recapList(Date.now()));
      return;
    }
    if (parsed.cmd === 'recap' && parsed.name) {
      await this.recapOne(m.from, parsed.name);
      return;
    }
    if (parsed.cmd === 'afk') {
      this.setAway(true);
      await this.sendCounted(m.from, es.wa.quiet.afkOn);
      return;
    }
    if (parsed.cmd === 'active') {
      // Only /active ends the away state; any other command keeps it.
      this.setAway(false);
      await this.sendCounted(m.from, es.wa.quiet.afkOff);
      await this.flushSummary();
      return;
    }
    if (parsed.cmd === 'release') {
      await this.releasePass(m.from);
      return;
    }
    // The founding count needs no open conversation: it is lab state, not a client's.
    if (parsed.cmd === 'cupos') {
      const raw = parsed.name as string;
      const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
      if (!Number.isInteger(n) || n < 0 || n > FOUNDING_TOTAL) {
        await this.sendCounted(m.from, err(`Los cupos van de 0 a ${FOUNDING_TOTAL}: /cupos <n>.`));
        return;
      }
      if (!this.env.SITE_STATE) {
        await this.sendCounted(m.from, 'No pude guardar los cupos. Intenta de nuevo en un momento.');
        return;
      }
      try {
        await writeFoundingLeft(this.env.SITE_STATE, n);
      } catch {
        await this.sendCounted(m.from, 'No pude guardar los cupos. Intenta de nuevo en un momento.');
        return;
      }
      await this.sendCounted(m.from, `Cupos fundadores: quedan ${n} de ${FOUNDING_TOTAL}.`);
      return;
    }
    // The promo catalogue needs no open conversation: `/promo` lists every
    // entry, `/promo <code>` answers exactly what a client would receive
    // inside the window, without recording a claim, whatever the date.
    if (parsed.cmd === 'promo') {
      const raw = parsed.name;
      if (!raw) {
        await this.sendCounted(m.from, promoListText(PROMO_CATALOGUE, this.ctx.storage.sql));
        return;
      }
      const preview = promoPreviewText(PROMO_CATALOGUE, raw, this.ctx.storage.sql);
      await this.sendCounted(m.from, preview ?? err('No hay promoción con ese código.'));
      return;
    }
    const row = this.lookup(parsed.name as string);
    if (!row) {
      await this.sendCounted(m.from, err('No hay conversación abierta con [' + (parsed.name as string) + '].'));
      return;
    }
    if (parsed.cmd === 'response') {
      const body = parsed.text as string;
      let sent = false;
      try {
        sent = await this.sendCounted(row.phone, body);
      } catch {
        sent = false;
      }
      if (!sent) {
        await this.sendCounted(m.from, 'No pude enviar el mensaje a [' + row.name + '].');
        return;
      }
      // The agent stays in charge: it keeps answering and may hand off again.
      await this.control(row.phone, { action: 'operatorMessage', text: body });
      await this.sendCounted(m.from, 'Enviado a [' + row.name + '].');
      return;
    }
    if (parsed.cmd === 'take') {
      const pass = this.getPass();
      if (pass) {
        await this.sendCounted(m.from, 'Ya está abierto [' + pass.name + ']. Usa /release.');
        return;
      }
      const at = Date.now();
      this.setPass({ name: row.name, phone: row.phone, at });
      try {
        await this.ctx.storage.setAlarm(at + guardConfig(this.env).passthroughIdleMs);
      } catch {
        /* without an alarm the next command still expires the pass */
      }
      const opened = await this.control(row.phone, { action: 'take', name: row.name });
      if (!opened.ok) {
        // No silent half-open passthrough: without the conversation side the
        // agent would keep answering while the operator thinks it is taken.
        this.setPass(null);
        await this.armWake(Date.now());
        await this.sendCounted(m.from, 'No pude abrir [' + row.name + ']. Intenta de nuevo en un momento.');
        return;
      }
      await this.sendCounted(m.from, 'Abierto [' + row.name + ']: lo que escribas (que no sea un comando) va al cliente.');
      return;
    }
    if (parsed.cmd === 'close') {
      const pass = this.getPass();
      const wasTaken = pass !== null && pass.phone === row.phone;
      if (wasTaken) {
        this.setPass(null);
        await this.control(row.phone, { action: 'releaseTake' });
      }
      this.ctx.storage.sql.exec('DELETE FROM conversations WHERE name = ?', row.name);
      await this.armWake(Date.now());
      await this.sendCounted(m.from, 'Cerrada [' + row.name + '].');
      if (wasTaken) await this.flush();
      return;
    }
    if (parsed.cmd === 'delivery') {
      const delivered = await this.controlData<{ ok?: unknown; already?: unknown }>(row.phone, {
        action: 'operatorDelivery',
        phone: row.phone,
        name: row.name,
        lang: row.lang,
      });
      if (!delivered || delivered.ok !== true) {
        await this.sendCounted(m.from, err('No pude autorizar la entrega de [' + row.name + '].'));
        return;
      }
      // The authorisation stays open: the row is only released by a cancel.
      if (delivered.already === true) {
        await this.sendCounted(m.from, '[' + row.name + '] ya tiene su entrega agendada.');
        return;
      }
      await this.sendCounted(m.from, 'Entrega autorizada para [' + row.name + '].');
      return;
    }
    if (parsed.cmd === 'confirm') {
      const data = await this.controlData<{ ok?: unknown; reason?: unknown; phase?: unknown }>(row.phone, {
        action: 'operatorConfirm',
      });
      if (!data || data.ok !== true) {
        const reason = typeof data?.reason === 'string' ? data.reason : 'calendar-down';
        if (reason === 'not-held') {
          const phase = typeof data?.phase === 'string' && data.phase ? data.phase : 'desconocida';
          await this.sendCounted(
                        m.from,
            '[' + row.name + '] el cliente aún no aparta su cita (fase ' + phase + ').'
          );
          return;
        }
        if (reason === 'no-booking') {
          await this.sendCounted(m.from, 'No hay reserva pendiente para [' + row.name + '].');
          return;
        }
        await this.sendCounted(m.from, 'No pude confirmar [' + row.name + ']. Intenta de nuevo en un momento.');
        return;
      }
      this.ctx.storage.sql.exec('DELETE FROM conversations WHERE name = ?', row.name);
      await this.sendCounted(m.from, 'Confirmado [' + row.name + '].');
      return;
    }
    const res = await this.control(row.phone, {
      action: parsed.cmd === 'reject' ? 'operatorReject' : 'operatorCancel',
    });
    if (!res.ok) {
      await this.sendCounted(
                m.from,
        'No pude ' +
          (parsed.cmd === 'reject' ? 'rechazar' : 'cancelar') +
          ' [' +
          row.name +
          ']. Intenta de nuevo en un momento.'
      );
      return;
    }
    // A rejection keeps the hold: the name stays open for /confirm or expiry.
    if (parsed.cmd === 'reject') {
      await this.sendCounted(m.from, 'Sin confirmar [' + row.name + ']: el apartado sigue en pie.');
      return;
    }
    this.ctx.storage.sql.exec('DELETE FROM conversations WHERE name = ?', row.name);
    await this.sendCounted(m.from, 'Cancelado [' + row.name + '].');
  }

  /**
   * Plain operator text outside a passthrough: a scheduling request becomes
   * a proposal the owner confirms with yes, a question gets a read-only
   * conversational answer, anything else gets HELP.
   */
  private async handleOperatorText(operator: string, text: string): Promise<void> {
    const now = Date.now();
    let pending = this.getProposal();
    if (pending && now >= pending.expiresAt) {
      this.clearProposal();
      pending = null;
      await this.sendCounted(operator, proposalExpiredText());
    }
    const granted = await this.guard({ op: 'model', now, lang: 'es' });
    if (!granted.ok) {
      await this.sendCounted(operator, 'No pude leer tu mensaje ahora, intenta de nuevo en un momento.');
      return;
    }
    let raw: string;
    try {
      raw = await runModel(
        chainRunner(this.env, () => guardFallbackTake(this.env), undefined, (call) => this.countCall(call)),
        modelConfig(this.env),
        [
          { role: 'system', content: operatorBookingPrompt(bogotaDateKey(now), pending) },
          { role: 'user', content: text },
        ],
        800
      );
    } catch {
      await this.sendCounted(operator, HELP);
      return;
    }
    const parsed = parseOperatorBooking(raw);
    if (parsed.intent === 'none' || parsed.intent === 'ask') {
      await this.answerAsk(operator, text);
      return;
    }
    if (parsed.intent === 'no') {
      if (!pending) {
        await this.sendCounted(operator, HELP);
        return;
      }
      this.clearProposal();
      await this.armWake(Date.now());
      await this.sendCounted(operator, proposalCancelledText());
      return;
    }
    if (parsed.intent === 'yes') {
      if (!pending) {
        await this.sendCounted(operator, HELP);
        return;
      }
      await this.bookProposal(operator, pending);
      return;
    }
    await this.proposeBooking(operator, parsed, pending, now);
  }

  /**
   * A free-text question gets a read-only conversational answer from live
   * state. HELP answers help requests and model failures; nothing here
   * mutates bookings or messages clients.
   */
  private async answerAsk(operator: string, text: string): Promise<void> {
    if (isHelpRequest(text)) {
      await this.sendCounted(operator, HELP);
      return;
    }
    try {
      const now = Date.now();
      const rows = (
        this.ctx.storage.sql
          .exec(
            'SELECT name, phone, lang, kind, service, start, event_id, created_at, updated_at, tag, priority FROM conversations ORDER BY created_at ASC, rowid ASC'
          )
          .toArray() as unknown as RegistryRow[]
      ).filter((r) => !isStaleHandoff(r.kind, r.updated_at ?? r.created_at, now));
      const match = findMentioned(rows, text);
      const matched: AskMatched | null = match
        ? {
            name: match.name,
            recapData: await this.controlData<{ turns?: unknown; last?: unknown }>(match.phone, {
              action: 'recapData',
            }),
            summary: await this.controlData<{ phase?: unknown }>(match.phone, { action: 'summary' }),
          }
        : null;
      const answer = await answerOperatorAsk(
        chainRunner(this.env, () => guardFallbackTake(this.env), undefined, (call) => this.countCall(call)),
        modelConfig(this.env),
        text,
        buildAskContext(rows, this.getQueue(), now),
        matched
      );
      await this.sendCounted(operator, answer);
    } catch {
      await this.sendCounted(operator, HELP);
    }
  }

  /** Turn a booking intent (or a correction) into one stored proposal. */
  private async proposeBooking(
    operator: string,
    intent: Extract<ReturnType<typeof parseOperatorBooking>, { intent: 'book' }>,
    pending: OperatorProposal | null,
    now: number
  ): Promise<void> {
    const clientQuery = intent.client || (pending ? pending.name || pending.phone : '');
    const service = intent.service || pending?.service || 'consultation';
    const minutes = intent.minutes ?? pending?.minutes ?? minutesFor(service);
    let name = '';
    let phone = '';
    let hasConversation = false;
    if (clientQuery) {
      const row = this.lookup(normName(clientQuery));
      if (row) {
        name = row.name;
        phone = row.phone;
        hasConversation = true;
      } else {
        const digits = phoneDigits(clientQuery);
        if (digits) {
          const byPhone = this.lookupByPhone(digits);
          if (byPhone) {
            name = byPhone.name;
            phone = byPhone.phone;
            hasConversation = true;
          } else {
            phone = digits;
          }
        }
      }
    }
    if (!phone) {
      await this.sendCounted(operator, clientQuery ? unknownClientText(clientQuery) : HELP);
      return;
    }
    let startIso: string | null = null;
    if (intent.date && intent.time) startIso = proposalStartMs(intent.date, intent.time, now);
    else if (pending) startIso = pending.startIso;
    if (!startIso) {
      await this.sendCounted(operator, missingWhenText());
      return;
    }
    const proposal: OperatorProposal = {
      name,
      phone,
      hasConversation,
      service,
      minutes,
      startIso,
      notify: intent.notify || (pending?.notify ?? false),
      createdAt: now,
      expiresAt: now + PROPOSAL_TTL_MS,
    };
    this.setProposal(proposal);
    await this.armWake(now);
    await this.sendCounted(operator, proposalText(proposal, formatSlot(startIso, 'es') || startIso));
  }

  /** A yes books through the booking service binding: status then reserve. */
  private async bookProposal(operator: string, pending: OperatorProposal): Promise<void> {
    this.clearProposal();
    await this.armWake(Date.now());
    const key = contactKey('wa', pending.phone);
    const status = await calendarCall(this.env, {
      action: 'status',
      contactKey: key,
      service: pending.service,
      minutes: pending.minutes,
      now: Date.now(),
    });
    if (!status.ok) {
      await this.sendCounted(operator, proposalFailedText(this.reasonOf(status)));
      return;
    }
    const slots = Array.isArray((status as { slots?: unknown }).slots)
      ? ((status as { slots?: unknown }).slots as unknown[]).filter((s): s is string => typeof s === 'string')
      : [];
    if ((status as { active?: unknown }).active || !slots.includes(pending.startIso)) {
      await this.sendCounted(
                operator,
        proposalConflictText(slots.map((s) => formatSlot(s, 'es') || s))
      );
      return;
    }
    const who = pending.name || clientRef(pending.phone);
    const res = await calendarCall(this.env, {
      action: 'reserve',
      contactKey: key,
      service: pending.service,
      lang: 'es',
      startIso: pending.startIso,
      minutes: pending.minutes,
      summary: pending.service + ' · ' + who + ' (operador)',
      description: 'Reserva del operador para ' + who + ': ' + pending.service + '.',
      conference: true,
      sendUpdates: 'none',
      now: Date.now(),
    });
    if (!res.ok) {
      const reason = this.reasonOf(res);
      if (reason === 'slot-taken') {
        const fresh = await calendarCall(this.env, {
          action: 'status',
          contactKey: key,
          service: pending.service,
          minutes: pending.minutes,
          now: Date.now(),
        });
        const freshSlots =
          fresh.ok && Array.isArray((fresh as { slots?: unknown }).slots)
            ? ((fresh as { slots?: unknown }).slots as unknown[]).filter((s): s is string => typeof s === 'string')
            : [];
        await this.sendCounted(
                    operator,
          proposalConflictText(freshSlots.map((s) => formatSlot(s, 'es') || s))
        );
        return;
      }
      await this.sendCounted(operator, proposalFailedText(reason));
      return;
    }
    const slot = formatSlot(pending.startIso, 'es') || pending.startIso;
    await this.sendCounted(operator, proposalBookedText(who, pending.service, slot));
    // Exactly one client message: every known conversation gets it, a bare
    // number only when the operator asked to tell them.
    if (pending.hasConversation || pending.notify) {
      const lang: Lang = (pending.name && this.lookup(pending.name)?.lang === 'en' ? 'en' : 'es') as Lang;
      const meet = typeof (res as { meet?: unknown }).meet === 'string' ? ((res as { meet?: unknown }).meet as string) : '';
      try {
        await this.sendCounted(pending.phone, clientBookedText(lang, pending.service, formatSlot(pending.startIso, lang) || pending.startIso, meet));
      } catch {
        /* the booking stands even when the client notice fails */
      }
    }
  }

  private reasonOf(res: { ok: boolean; reason?: unknown }): string {
    return typeof (res as { reason?: unknown }).reason === 'string'
      ? ((res as { reason?: unknown }).reason as string)
      : 'calendar-down';
  }

  /** A proposal the owner never confirmed is gone after 30 minutes. */
  private async expireProposal(now: number): Promise<void> {
    const pending = this.getProposal();
    if (!pending || now < pending.expiresAt) return;
    this.clearProposal();
    await this.deliver({ name: 'agenda', text: proposalExpiredText(), tag: 'CITA', priority: 'normal' });
  }

  /** Plain operator text while a passthrough is open goes to the client as is. */
  private async relayToPass(operator: string, pass: Pass, text: string): Promise<void> {
    let sent = false;
    try {
      sent = await this.sendCounted(pass.phone, text);
    } catch {
      sent = false;
    }
    if (!sent) {
      await this.sendCounted(operator, 'No pude enviar el mensaje a [' + pass.name + '].');
      return;
    }
    // Storing the message restarts the idle clock on the conversation side.
    await this.control(pass.phone, { action: 'operatorMessage', text });
    this.setPass({ ...pass, at: Date.now() });
  }

  private async releasePass(operator: string): Promise<void> {
    const pass = this.getPass();
    if (!pass) {
      await this.sendCounted(operator, err('No hay ningún directo abierto.'));
      return;
    }
    const released = await this.control(pass.phone, { action: 'releaseTake' });
    if (!released.ok) {
      // The conversation still relays: keeping the pass open matches it.
      await this.sendCounted(operator, 'No pude liberar [' + pass.name + ']. Intenta de nuevo en un momento.');
      return;
    }
    this.setPass(null);
    await this.armWake(Date.now());
    await this.sendCounted(operator, 'Liberado [' + pass.name + ']: el agente retoma.');
    await this.flush();
  }

  private async recapList(now: number): Promise<string> {
    const fallback = this.guardNum('guard:fallback:' + bogotaDateKey(now));
    const prefix = fallback > 0 ? 'Fallback Meta hoy: ' + fallback + '\n' : '';
    const rows = this.ctx.storage.sql
      .exec(
        'SELECT name, phone, lang, kind, service, start, event_id, created_at, updated_at, tag, priority FROM conversations ORDER BY created_at ASC, rowid ASC'
      )
      .toArray() as unknown as RegistryRow[];
    const open = rows.filter((r) => !isStaleHandoff(r.kind, r.updated_at ?? r.created_at, now));
    if (open.length === 0) return prefix + 'Sin conversaciones abiertas.';
    const enriched = await Promise.all(
      open.map(async (r) => {
        const data = await this.controlData<{ lastAt?: unknown; phase?: unknown }>(r.phone, { action: 'summary' });
        const lastAt = typeof data?.lastAt === 'number' && Number.isFinite(data.lastAt) ? data.lastAt : null;
        const phase = typeof data?.phase === 'string' && data.phase ? data.phase : null;
        return { r, lastAt, phase };
      })
    );
    enriched.sort(
      (a, b) => prioRank(a.r.priority) - prioRank(b.r.priority) || a.r.created_at - b.r.created_at
    );
    return (
      prefix +
      enriched
        .map(({ r, lastAt, phase }) => {
          const ago = lastAt === null ? '—' : 'hace ' + Math.max(0, Math.floor((now - lastAt) / 60000)) + ' min';
          const slot = r.start ? ' · ' + (formatSlot(r.start, 'es') || r.start) : '';
          const booking = phase ? ' · ' + phase : '';
          const tag = r.tag ?? '—';
          const prio = r.priority ? PRIO_WORD[asPriority(r.priority)] : '—';
          return '· [' + r.name + '] ' + tag + ' · ' + prio + ' · ' + ago + booking + slot;
        })
        .join('\n')
    );
  }

  private async recapOne(operator: string, name: string): Promise<void> {
    const row = this.lookup(name);
    if (!row) {
      await this.sendCounted(operator, err('No hay conversación abierta con [' + name + '].'));
      return;
    }
    const data = await this.controlData<{ turns?: unknown; last?: unknown }>(row.phone, { action: 'recapData' });
    const turns = Array.isArray(data?.turns)
      ? (data.turns as Array<{ role?: unknown; text?: unknown }>)
          .filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
          .map((t) => ({ role: t.role as 'user' | 'assistant', text: t.text as string }))
      : [];
    const last = typeof data?.last === 'string' && data.last ? data.last : '';
    // The recap is an internal model call: it never runs past the daily
    // limit, and it never goes through the operator-message path.
    const granted = await this.guard({ op: 'model', now: Date.now(), lang: 'es' });
    if (!granted.ok) {
      await this.sendCounted(operator, 'No pude generar el resumen de [' + name + '] ahora, intenta de nuevo en un momento.');
      return;
    }
    try {
      const raw = await runModel(
        chainRunner(this.env, () => guardFallbackTake(this.env), undefined, (call) => this.countCall(call)),
        modelConfig(this.env),
        [
          { role: 'system', content: recapPrompt() },
          { role: 'user', content: recapData(turns) },
        ],
        800
      );
      await this.sendCounted(operator, parseRecap(raw, last));
    } catch {
      await this.sendCounted(operator, 'No pude generar el resumen de [' + name + '] ahora, intenta de nuevo en un momento.');
    }
  }
}
