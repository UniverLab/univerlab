import type { Env } from './env';
import type { Lang } from './lang';
import { recordWa } from './funnel';
import { postNote, register } from './registry';

/**
 * Novena NOVENA24 promotion (Dec 2026): the first three clients who send
 * the code get a free Workbench audit, published as a public case.
 *
 * Fixed texts, never model output. The claim is answered before any model
 * call, so the code never reaches it. Dates compare in America/Bogota
 * (UTC-5, no DST), the same zone the booking windows already use.
 */

/** The code, uppercased with whitespace removed. */
export function isPromoClaim(text: string): boolean {
  return text.toUpperCase().replace(/\s/g, '').includes('NOVENA24');
}

/** Window edges in UTC: 24 Dec 2026 00:00 through 31 Jan 2027 23:59 Bogota. */
export const PROMO_OPEN_MS = Date.UTC(2026, 11, 24, 5, 0, 0);
export const PROMO_END_MS = Date.UTC(2027, 1, 1, 5, 0, 0);

export type PromoWindow = 'early' | 'open' | 'ended';

/** Where one timestamp falls against the promotion window. */
export function promoWindow(nowMs: number): PromoWindow {
  if (nowMs < PROMO_OPEN_MS) return 'early';
  if (nowMs >= PROMO_END_MS) return 'ended';
  return 'open';
}

export interface PromoTexts {
  won: (slot: number) => string;
  already: string;
  full: string;
  retry: string;
  early: string;
  ended: string;
}

/** Fixed claim answers, Spanish and English side by side. */
export const PROMO_TEXT: Record<Lang, PromoTexts> = {
  es: {
    won: (slot) =>
      '¡Ganaste una de las 3 auditorías gratuitas de la Novena! Te aparté la N.º ' +
      slot +
      '. La condición: la auditoría y sus resultados se publican como caso público en univerlab.org, sin datos sensibles, y revisas el texto antes de publicarlo.',
    already:
      'Ya tienes apartada tu auditoría gratuita de la Novena, no necesitas enviar el código otra vez. Seguimos con tu proceso.',
    full: 'Las 3 auditorías gratuitas de la Novena ya se asignaron. Si quieres, puedes agendar una auditoría regular y la vemos con el mismo cuidado.',
    retry: 'No pude apartar tu cupo en este momento. Envía el código NOVENA24 otra vez en un minuto, por favor.',
    early:
      'El código NOVENA24 se abre el 24 de diciembre. Envíalo desde ese día: las 3 auditorías gratuitas son para las primeras 3 personas.',
    ended:
      'La promoción NOVENA24 ya terminó. Si quieres, puedes agendar una auditoría regular y la vemos con el mismo cuidado.',
  },
  en: {
    won: (slot) =>
      'You won one of the 3 free Novena audits! I saved N.º ' +
      slot +
      ' for you. The condition: the audit and its results are published as a public case on univerlab.org, with no sensitive data, and you review the text before it is published.',
    already:
      'You already have your free Novena audit set aside, no need to send the code again. Let us carry on with your process.',
    full: 'The 3 free Novena audits are already taken. If you like, you can still book a regular audit and we will give it the same care.',
    retry: 'I could not save your slot right now. Please send the code NOVENA24 again in a minute.',
    early:
      'The code NOVENA24 opens on 24 December. Send it from that day: the 3 free audits go to the first 3 people.',
    ended:
      'The NOVENA24 promotion has ended. If you like, you can still book a regular audit and we will give it the same care.',
  },
};

/** Minimal SQL surface `claimSlot` needs; the Operator passes its storage. */
export interface PromoSql {
  exec(query: string, ...params: unknown[]): { toArray(): unknown[] };
}

export type ClaimResult = { slot: number; already: boolean } | { full: true };

/**
 * Claim one of the three slots, synchronously in a single Durable Object
 * call so two simultaneous claims cannot take the last slot. A phone that
 * already holds a slot keeps it and takes no new one.
 */
export function claimSlot(sql: PromoSql, phone: string, now: number): ClaimResult {
  const existing = sql
    .exec('SELECT slot FROM promo WHERE phone = ? LIMIT 1', phone)
    .toArray() as Array<{ slot: number }>;
  if (existing.length > 0) return { slot: Number(existing[0].slot), already: true };
  const counted = sql.exec('SELECT COUNT(*) AS n FROM promo').toArray() as Array<{ n: number }>;
  const taken = counted.length > 0 ? Number(counted[0].n) : 0;
  if (taken >= 3) return { full: true };
  const slot = taken + 1;
  sql.exec('INSERT INTO promo (phone, slot, at) VALUES (?, ?, ?)', phone, slot, now);
  return { slot, already: false };
}

export type PromoOutcome = 'won' | 'already' | 'full' | 'retry' | 'early' | 'ended';

export interface PromoResolution {
  outcome: PromoOutcome;
  text: string;
  slot?: number;
  name?: string;
}

/**
 * One serialized REGISTRY call claiming a slot. Null when no registry
 * binds or the call throws, so the conversation can answer degraded.
 */
async function claimViaRegistry(env: Env, phone: string): Promise<ClaimResult | null> {
  try {
    const ns = env.REGISTRY;
    if (!ns) return null;
    const stub = ns.get(ns.idFromName('operator'));
    const res = await stub.fetch(
      new Request('https://registry/call', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'promo', phone }),
      })
    );
    const data = (await res.json()) as Partial<{ slot: number; already: boolean; full: boolean }>;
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
}

/**
 * Resolve one promo claim to its fixed answer. Early and ended claims never
 * touch the registry. A granted slot registers the client (a stable short
 * name for the handoff list) and posts one operator note with the slot
 * number, like every other operator notice. A claim the registry cannot
 * serve asks the client to send the code again in a minute (never "full":
 * a winner must not be told the slots are gone), and no aggregate point is
 * written for a degraded answer.
 */
export async function resolvePromo(env: Env, args: PromoArgs): Promise<PromoResolution> {
  const texts = PROMO_TEXT[args.lang];
  const window = promoWindow(args.now);
  if (window === 'early') {
    recordWa(env, 'wa_promo_early', args.origin);
    return { outcome: 'early', text: texts.early };
  }
  if (window === 'ended') {
    recordWa(env, 'wa_promo_ended', args.origin);
    return { outcome: 'ended', text: texts.ended };
  }
  const claimed = await claimViaRegistry(env, args.phone);
  if (claimed === null) return { outcome: 'retry', text: texts.retry };
  if ('full' in claimed) {
    recordWa(env, 'wa_promo_full', args.origin);
    return { outcome: 'full', text: texts.full };
  }
  if (claimed.already) return { outcome: 'already', text: texts.already, slot: claimed.slot };
  recordWa(env, 'wa_promo_claimed', args.origin, String(claimed.slot));
  const short = await register(env, {
    phone: args.phone,
    name: args.name,
    lang: args.lang,
    kind: 'handoff',
    service: '',
  });
  await postNote(env, {
    name: short,
    text: 'NOVENA24 · auditoría gratuita ' + claimed.slot + '/3',
    tag: 'NOVENA',
    priority: 'normal',
  });
  return { outcome: 'won', text: texts.won(claimed.slot), slot: claimed.slot, name: short };
}
