import type { Env } from './env';
import type { Lang } from './lang';
import { recordWa } from './funnel';
import { postNote, register } from './registry';

/**
 * Promotion catalogue: every code the chat can claim lives here, with its
 * window, its benefit and the fixed answers in both languages.
 *
 * Two kinds of benefit exist. `gift`: every client who sends the code gets
 * the main text with a link, with no limit, and a repeated claim sends the
 * link again. `slots`: the first N clients win, one slot per phone, with an
 * atomic claim, an operator note and the intake question after winning.
 *
 * Fixed texts, never model output. A claim is answered before any model
 * call, so the code never reaches it. Dates compare in America/Bogota
 * (UTC-5, no DST), the same zone the booking windows already use. No
 * message text is stored beyond what the agent stores today.
 */

export type PromoKind = 'gift' | 'slots';

export interface PromoTexts {
  /** The win: a plain string for gifts, a slot-numbered one for slots. */
  main: string | ((slot: number) => string);
  already: string;
  full: string;
  retry: string;
  early: string;
  ended: string;
}

export interface PromoDef {
  code: string;
  openMs: number;
  endMs: number;
  kind: PromoKind;
  /** Slots for `slots`; ignored for `gift`. */
  slotsN?: number;
  texts: Record<Lang, PromoTexts>;
}

/**
 * The direct PDF on library.univerlab.org. Clients never receive this
 * address: the gift texts link the `/novena/` site page, which counts the
 * arrival and the opening in `univerlab_funnel`. The page itself carries
 * this address as its single anchor.
 */
export const GUIDE_PDF_LINK = 'https://library.univerlab.org/guias/fabrica-de-software.pdf';

const GIFT_UTM = '?utm_source=whatsapp&utm_medium=chat&utm_campaign=novena-guia';

/** The gift: the Novena site page in the reader's language, with its UTM tags. */
const GUIDE_LINK: Record<Lang, string> = {
  es: `https://univerlab.org/es/novena/${GIFT_UTM}`,
  en: `https://univerlab.org/novena/${GIFT_UTM}`,
};

/** Window edges in UTC: 24 Dec 2026 00:00 through 31 Jan 2027 23:59 Bogota. */
export const PROMO_OPEN_MS = Date.UTC(2026, 11, 24, 5, 0, 0);
export const PROMO_END_MS = Date.UTC(2027, 1, 1, 5, 0, 0);

export const PROMO_CATALOGUE: PromoDef[] = [
  {
    code: 'NOVENA24',
    openMs: PROMO_OPEN_MS,
    endMs: PROMO_END_MS,
    kind: 'gift',
    texts: {
      es: {
        main:
          'Gracias por seguir la Novena con UniverLab. Aquí está tu guía para montar tu fábrica de software: ' +
          GUIDE_LINK.es,
        already:
          'Ya la habías pedido: aquí está otra vez tu guía de la Novena para montar tu fábrica de software: ' +
          GUIDE_LINK.es,
        full:
          'La guía de la Novena sigue disponible para ti aquí: ' +
          GUIDE_LINK.es,
        retry: 'No pude guardar tu solicitud en este momento. Envía el código NOVENA24 otra vez en un minuto, por favor.',
        early:
          'El código NOVENA24 se abre el 24 de diciembre. Envíalo desde ese día y recibe la guía de la Novena.',
        ended:
          'La entrega de la guía de la Novena ya terminó. Si quieres, escríbenos y la vemos contigo.',
      },
      en: {
        main:
          'Thanks for following the Novena with UniverLab. Here is your guide to setting up your software factory (the guide is in Spanish): ' +
          GUIDE_LINK.en,
        already:
          'You already asked for it: here is the Novena guide again, for setting up your software factory (the guide is in Spanish): ' +
          GUIDE_LINK.en,
        full:
          'The Novena guide is still available for you here (the guide is in Spanish): ' +
          GUIDE_LINK.en,
        retry: 'I could not save your request right now. Please send the code NOVENA24 again in a minute.',
        early:
          'The code NOVENA24 opens on 24 December. Send it from that day and you will receive the Novena guide.',
        ended:
          'The Novena guide giveaway has ended. If you like, write to us and we will go over it with you.',
      },
    },
  },
];

/** The code, uppercased with whitespace removed. */
export function normPromoCode(raw: string): string {
  return (raw ?? '').toUpperCase().replace(/\s/g, '');
}

/**
 * The first catalogue entry whose code a message contains, ignoring case
 * and spaces, as today. The catalogue validation (promo.test.ts) keeps the
 * codes unambiguous: no code is contained in another.
 */
export function findPromo(text: string, catalogue: PromoDef[] = PROMO_CATALOGUE): PromoDef | null {
  const norm = normPromoCode(text);
  if (!norm) return null;
  for (const def of catalogue) {
    if (norm.includes(def.code)) return def;
  }
  return null;
}

/** True when the message claims any catalogue promotion. */
export function isPromoClaim(text: string, catalogue: PromoDef[] = PROMO_CATALOGUE): boolean {
  return findPromo(text, catalogue) !== null;
}

export type PromoWindow = 'early' | 'open' | 'ended';

/** Where one timestamp falls against a promotion's window. */
export function promoWindow(def: PromoDef, nowMs: number): PromoWindow {
  if (nowMs < def.openMs) return 'early';
  if (nowMs >= def.endMs) return 'ended';
  return 'open';
}

/** The in-window text for a language: the gift link, or the slot win. */
export function promoMainText(def: PromoDef, lang: Lang, slot = 1): string {
  const main = def.texts[lang].main;
  return typeof main === 'function' ? main(slot) : main;
}

/**
 * The operator's `/promo` catalogue listing: one line per entry with its
 * code, its Bogota dates, its kind and how many people claimed it.
 */
export function promoListText(catalogue: PromoDef[], sql: PromoSql): string {
  return catalogue
    .map((def) => {
      const { from, to } = promoDates(def);
      const n = countClaims(sql, def.code);
      return def.code + ' · ' + from + ' → ' + to + ' · ' + def.kind + ' · ' + n + (n === 1 ? ' reclamo' : ' reclamos');
    })
    .join('\n');
}

/**
 * Exactly what a client would receive inside the window for one code,
 * without recording a claim. Null when the code is not in the catalogue.
 * The operator reads Spanish; a slots preview shows the next free slot.
 */
export function promoPreviewText(catalogue: PromoDef[], rawCode: string, sql: PromoSql): string | null {
  const def = catalogue.find((d) => d.code.toLowerCase() === rawCode.toLowerCase());
  if (!def) return null;
  const slot = def.kind === 'slots' ? countClaims(sql, def.code) + 1 : 1;
  return promoMainText(def, 'es', slot);
}

/** Bogota calendar days of a window, for the operator's `/promo` list. */
export function promoDates(def: PromoDef): { from: string; to: string } {
  // America/Bogota is UTC-5 with no DST: shift the UTC edges back so the
  // ISO date is the Bogota wall day the window opens and closes on.
  const BOGOTA_MS = 5 * 60 * 60 * 1000;
  const from = new Date(def.openMs - BOGOTA_MS).toISOString().slice(0, 10);
  const to = new Date(def.endMs - 1 - BOGOTA_MS).toISOString().slice(0, 10);
  return { from, to };
}

/** Minimal SQL surface the claim helpers need; the Operator passes its storage. */
export interface PromoSql {
  exec(query: string, ...params: unknown[]): { toArray(): unknown[] };
}

export type ClaimResult = { slot: number; already: boolean } | { full: true };

/** Rows stored before the catalogue carry no code and belong to NOVENA24. */
const LEGACY_CODE = 'NOVENA24';

/**
 * Claim one of N slots for one code, synchronously in a single Durable
 * Object call so two simultaneous claims cannot take the last slot. A
 * phone that already holds a slot for the code keeps it and takes no new
 * one. Rows are counted per code; legacy rows without a code count as
 * NOVENA24.
 */
export function claimSlot(sql: PromoSql, phone: string, code: string, now: number, n: number): ClaimResult {
  const existing = sql
    .exec('SELECT slot, code FROM promo WHERE phone = ? AND COALESCE(code, ?) = ? LIMIT 1', phone, LEGACY_CODE, code)
    .toArray() as Array<{ slot: number; code?: unknown }>;
  if (existing.length > 0) return { slot: Number(existing[0].slot), already: true };
  const counted = sql.exec('SELECT COUNT(*) AS n FROM promo WHERE COALESCE(code, ?) = ?', LEGACY_CODE, code)
    .toArray() as Array<{ n: number }>;
  const taken = counted.length > 0 ? Number(counted[0].n) : 0;
  if (taken >= n) return { full: true };
  const slot = taken + 1;
  try {
    sql.exec('INSERT INTO promo (phone, code, slot, at) VALUES (?, ?, ?, ?)', phone, code, slot, now);
  } catch {
    // A row for another code already holds this phone (legacy single-claim
    // shape): the phone keeps its stored slot and takes no new one.
    const fallback = sql.exec('SELECT slot, code FROM promo WHERE phone = ? LIMIT 1', phone).toArray() as Array<{
      slot: number;
      code?: unknown;
    }>;
    if (fallback.length > 0) return { slot: Number(fallback[0].slot), already: true };
    throw new Error('promo claim failed for ' + code);
  }
  return { slot, already: false };
}

export type GiftClaimResult = { gift: true; already: boolean };

/**
 * Record one gift claim per phone and code: no limit, no slot. A phone
 * that already claimed the gift keeps its row; the caller resends the
 * link. Gift rows carry slot 0: the slot column stays NOT NULL while no
 * slot was ever granted.
 */
export function claimGift(sql: PromoSql, phone: string, code: string, now: number): GiftClaimResult {
  const existing = sql
    .exec('SELECT slot, code FROM promo WHERE phone = ? AND COALESCE(code, ?) = ? LIMIT 1', phone, LEGACY_CODE, code)
    .toArray() as Array<{ slot: number; code?: unknown }>;
  if (existing.length > 0) return { gift: true, already: true };
  try {
    sql.exec('INSERT INTO promo (phone, code, slot, at) VALUES (?, ?, ?, ?)', phone, code, 0, now);
  } catch {
    return { gift: true, already: true };
  }
  return { gift: true, already: false };
}

/** How many phones claimed one code, legacy rows counting as NOVENA24. */
export function countClaims(sql: PromoSql, code: string): number {
  const rows = sql.exec('SELECT COUNT(*) AS n FROM promo WHERE COALESCE(code, ?) = ?', LEGACY_CODE, code)
    .toArray() as Array<{ n: number }>;
  return rows.length > 0 ? Number(rows[0].n) : 0;
}

export type PromoOutcome = 'won' | 'already' | 'full' | 'retry' | 'early' | 'ended';

export interface PromoResolution {
  outcome: PromoOutcome;
  text: string;
  slot?: number;
  name?: string;
}

/**
 * One serialized REGISTRY call claiming a code. Null when no registry
 * binds or the call throws, so the conversation can answer degraded.
 */
async function claimViaRegistry(
  env: Env,
  phone: string,
  code: string
): Promise<{ slot: number; already: boolean } | { full: true } | GiftClaimResult | null> {
  try {
    const ns = env.REGISTRY;
    if (!ns) return null;
    const stub = ns.get(ns.idFromName('operator'));
    const res = await stub.fetch(
      new Request('https://registry/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'promo', phone, code }),
      })
    );
    const data = (await res.json()) as Partial<{
      slot: number;
      already: boolean;
      full: boolean;
      gift: boolean;
    }>;
    if (data.gift === true) return { gift: true, already: data.already === true };
    if (data.full === true) return { full: true };
    if (typeof data.slot === 'number' && Number.isFinite(data.slot)) {
      return { slot: data.slot, already: data.already === true };
    }
    return null;
  } catch {
    return null;
  }
}

export interface PromoArgs {
  phone: string;
  name: string;
  lang: Lang;
  now: number;
  origin: string | null;
  promo: PromoDef;
}

/**
 * Resolve one promo claim to its fixed answer. Early and ended claims never
 * touch the registry, and every event is counted per code. A gift claim
 * records the phone and answers the link, with no operator note, no
 * registration and no handoff. A granted slot registers the client (a
 * stable short name for the handoff list) and posts one operator note with
 * the slot number, like every other operator notice. A claim the registry
 * cannot serve asks the client to send the code again in a minute (never
 * "full": a winner must not be told the slots are gone), and no aggregate
 * point is written for a degraded answer.
 */
export async function resolvePromo(env: Env, args: PromoArgs): Promise<PromoResolution> {
  const def = args.promo;
  const texts = def.texts[args.lang];
  const window = promoWindow(def, args.now);
  if (window === 'early') {
    recordWa(env, 'wa_promo_early', args.origin, def.code);
    return { outcome: 'early', text: texts.early };
  }
  if (window === 'ended') {
    recordWa(env, 'wa_promo_ended', args.origin, def.code);
    return { outcome: 'ended', text: texts.ended };
  }
  if (def.kind === 'gift') {
    const claimed = await claimViaRegistry(env, args.phone, def.code);
    if (claimed === null || !('gift' in claimed)) return { outcome: 'retry', text: texts.retry };
    if (claimed.already) return { outcome: 'already', text: texts.already };
    recordWa(env, 'wa_promo_claimed', args.origin, def.code);
    return { outcome: 'won', text: promoMainText(def, args.lang) };
  }
  const claimed = await claimViaRegistry(env, args.phone, def.code);
  if (claimed === null || 'gift' in claimed) return { outcome: 'retry', text: texts.retry };
  if ('full' in claimed) {
    recordWa(env, 'wa_promo_full', args.origin, def.code);
    return { outcome: 'full', text: texts.full };
  }
  if (claimed.already) return { outcome: 'already', text: texts.already, slot: claimed.slot };
  recordWa(env, 'wa_promo_claimed', args.origin, def.code);
  const short = await register(env, {
    phone: args.phone,
    name: args.name,
    lang: args.lang,
    kind: 'handoff',
    service: '',
  });
  const total = def.slotsN ?? 3;
  await postNote(env, {
    name: short,
    text: def.code + ' · cupo ' + claimed.slot + '/' + total,
    tag: def.code,
    priority: 'normal',
  });
  return { outcome: 'won', text: promoMainText(def, args.lang, claimed.slot), slot: claimed.slot, name: short };
}
