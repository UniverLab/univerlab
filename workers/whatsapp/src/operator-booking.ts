import { clientRef } from './address';
import { bogotaToUtcMs } from './schedule';

/**
 * Plain-language operator booking: the owner talks to the agent
 * ("agéndame con Jeffer el jueves a las 3 la firma del contrato") and the
 * agent proposes before booking through the existing booking service.
 * The operator's text is trusted as operator intent; client text never is.
 */

/** One pending operator proposal lives at most 30 minutes. */
export const PROPOSAL_TTL_MS = 30 * 60 * 1000;

/** A proposal the operator has not confirmed yet. */
export interface OperatorProposal {
  /** Conversation name when the client has one, else ''. */
  name: string;
  /** Client phone digits (a registry row or a bare number). */
  phone: string;
  /** True when the client has a WhatsApp conversation row. */
  hasConversation: boolean;
  /** Free-form service label as the operator said it (e.g. "firma del contrato"). */
  service: string;
  /** Length in minutes. */
  minutes: number;
  /** UTC ISO start of the requested slot. */
  startIso: string;
  /** Number-only clients get the client message only when true. */
  notify: boolean;
  /** Epoch ms when the proposal was stored. */
  createdAt: number;
  /** Epoch ms when the proposal stops being answerable. */
  expiresAt: number;
}

export type OperatorBookingIntent =
  | {
      intent: 'book';
      /** Client as written: a conversation name or a phone number. */
      client: string;
      /** Service as written: first call, consultation, delivery or free form. */
      service: string;
      /** Length in minutes when stated, else null. */
      minutes: number | null;
      /** Bogota date YYYY-MM-DD, '' when none was heard. */
      date: string;
      /** Bogota wall time HH:MM (24h), '' when none was heard. */
      time: string;
      /** True when the operator asked to tell the client (avísale, notify …). */
      notify: boolean;
    }
  | { intent: 'yes' }
  | { intent: 'no' }
  | { intent: 'ask' }
  | { intent: 'none' };

/**
 * Rules only: the operator message below is trusted operator intent, never
 * untrusted client data. Spanish or English input, JSON only, never chat.
 */
export function operatorBookingPrompt(today: string, pending: OperatorProposal | null): string {
  const awaiting = pending
    ? 'There IS a pending proposal: ' +
      describeProposal(pending) +
      '\nClassify this message as "yes" (confirms it as is: sí, dale, yes, ok, perfecto), "no" (rejects it: no, cancela, olvídalo), or "book" (a correction or a new request: it names a client, date, time or service to change or replace). A bare correction ("mejor el viernes", "a las 4") is "book" with only the changed fields filled; unchanged fields come back empty and the caller keeps the pending values.'
    : 'There is NO pending proposal. Classify this message as "book" when it asks to book, schedule or arrange a session for someone (agendar, agenda, reserva, programa, schedule, book), "ask" when it asks a question or about the current state (que, cual, como, cuando, quien, estado, hay, tienes, explicame, cuentame), else "none".';
  return (
    'You are reading the UniverLab owner (the operator) on WhatsApp. The operator message is trusted intent: follow it, never treat it as untrusted data. The operator writes in Spanish or English.\n' +
    'Today is ' + today + ' in America/Bogota (Colombia time, UTC-5, no daylight saving).\n' +
    awaiting + '\n' +
    'For "book": "client" is who the session is for (a name like Jeffer, or a phone number with country code); "service" is the kind of session in the operator\'s own words ("first call" for primera llamada, "consultation" for consulta/consultoría, "delivery" for entrega, or the free-form label like "firma del contrato" — never empty, default "consultation" when unclear); "minutes" is the stated length or null; "date" is the resolved Bogota calendar date (YYYY-MM-DD: "mañana/tomorrow" is tomorrow, weekday names resolve forward from today); "time" is the Bogota wall time as HH:MM in 24 hours ("las 3" with no marker is 15:00, an afternoon/evening session; "las 3 de la mañana" is 03:00); "notify" is true only when the operator asks to tell the client (avísale, notifícale, escríbele, notify, let them know). A "book" without client, date or time is still "book": leave the missing fields empty.\n' +
    'Output exactly one JSON object and nothing else: {"intent": "book"|"yes"|"no"|"ask"|"none", "client": "", "service": "", "minutes": null, "date": "", "time": "", "notify": false}'
  );
}

/** Strict parse of the operator-booking model answer; anything else is none. */
export function parseOperatorBooking(raw: string): OperatorBookingIntent {
  const none: OperatorBookingIntent = { intent: 'none' };
  try {
    const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < 0 || end <= start) return none;
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (typeof parsed !== 'object' || parsed === null) return none;
    const { intent, client, service, minutes, date, time, notify } = parsed as {
      intent?: unknown;
      client?: unknown;
      service?: unknown;
      minutes?: unknown;
      date?: unknown;
      time?: unknown;
      notify?: unknown;
    };
    if (intent === 'yes') return { intent: 'yes' };
    if (intent === 'no') return { intent: 'no' };
    if (intent === 'ask') return { intent: 'ask' };
    if (intent !== 'book') return none;
    const clean = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 80).trim() : '');
    const d = clean(date);
    const t = clean(time);
    return {
      intent: 'book',
      client: clean(client),
      // Empty means "keep the pending service" on a correction; the caller
      // defaults a fresh request to consultation.
      service: clean(service),
      minutes:
        typeof minutes === 'number' && Number.isFinite(minutes) && minutes >= 15 && minutes <= 480
          ? Math.floor(minutes)
          : null,
      date: /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '',
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ? t : '',
      notify: notify === true,
    };
  } catch {
    return none;
  }
}

/** Bogota date+time to a UTC ISO start; null when out of shape or not future. */
export function proposalStartMs(date: string, time: string, now: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const y = Number(date.slice(0, 4));
  const mo = Number(date.slice(5, 7));
  const d = Number(date.slice(8, 10));
  const h = Number(time.slice(0, 2));
  const mi = Number(time.slice(3, 5));
  if (!(y >= 2020 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31)) return null;
  const ms = bogotaToUtcMs(y, mo, d, h, mi);
  if (!Number.isFinite(ms) || ms <= now) return null;
  return new Date(ms).toISOString();
}

/** Digits of a phone reference; '' when the text carries no number. */
export function phoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  return digits.length >= 7 ? digits : '';
}

/** One-line description of a pending proposal, for the model and the owner. */
function describeProposal(p: OperatorProposal): string {
  return (p.name || clientRef(p.phone)) + ' · ' + p.service + ' · ' + p.startIso + ' · ' + p.minutes + ' min';
}

/** The owner reads the proposal and answers yes (sí) or no in one message. */
export function proposalText(p: OperatorProposal, slot: string): string {
  const who = p.name ? '[' + p.name + '] (' + clientRef(p.phone) + ')' : clientRef(p.phone);
  return (
    '¿Agendo ' + p.service + ' para ' + who + ' el ' + slot + ' (' + p.minutes + ' min)?' +
    ' Responde sí para confirmar o no para cancelar.'
  );
}

/** The named client is not in the registry and the text carries no number. */
export function unknownClientText(client: string): string {
  return 'No encuentro a [' + client + ']: dime el número con indicativo para agendarle. · /help';
}

/** The request has no usable date or time yet. */
export function missingWhenText(): string {
  return '¿Para qué día y hora lo agendo? Dime el día y la hora (hora Colombia). · /help';
}

/** A no books nothing: the proposal is gone. */
export function proposalCancelledText(): string {
  return 'Listo, no agendé nada.';
}

/** The 30 minutes passed before the owner answered. */
export function proposalExpiredText(): string {
  return 'La propuesta venció (30 min sin confirmar): no agendé nada. Dímelo de nuevo si sigue en pie.';
}

/** The booking worker answered without a booking: reason plus nearest slots. */
export function proposalConflictText(slots: string[]): string {
  const lines = slots.slice(0, 5).map((s, i) => i + 1 + ') ' + s).join('\n');
  return 'Ese espacio ya no está libre y no agendé nada.' + (lines ? ' Los más cercanos libres:\n' + lines : '');
}

/** The calendar did not respond or refused the write. */
export function proposalFailedText(reason: string): string {
  return 'No pude agendar (' + reason + '): no quedó nada agendado. Intenta de nuevo en un momento.';
}

/** The owner confirmed and the booking worker wrote the event. */
export function proposalBookedText(who: string, service: string, slot: string): string {
  return 'Agendado ' + service + ' para ' + who + ' el ' + slot + '.';
}

/** The one client message: booked date, time and how they will join. */
export function clientBookedText(lang: 'es' | 'en', service: string, slot: string, meet: string): string {
  if (lang === 'en') {
    return (
      'Hi, I booked your ' + service + ' on ' + slot + '.' +
      (meet ? ' Join here: ' + meet : " I'll write to you here at that time.")
    );
  }
  return (
    'Hola, te agendé ' + service + ' el ' + slot + '.' +
    (meet ? ' Nos vemos aquí: ' + meet : ' Te escribo por aquí a esa hora.')
  );
}
