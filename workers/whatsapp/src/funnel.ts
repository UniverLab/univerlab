/**
 * Cookieless WhatsApp funnel counting for univerlab.org.
 *
 * Each booking milestone writes one aggregate data point to the Cloudflare
 * Analytics Engine binding (`WA_FUNNEL`, dataset `univerlab_funnel`) — the
 * same dataset the control room already reads for page views and UTM
 * campaigns. Direct binding, never POST /api/event: no secret on the wire.
 *
 * Aggregate-only: the point carries the event name, the funnel stage and
 * the origin code. Never message text, never a phone number, never anything
 * that identifies a person.
 */

/** A chat with no parseable prefill code counts as direct. */
export const WA_DIRECT = 'direct';

/** The seven funnel events, in booking order; the handoff is not a stage. */
export const WA_FUNNEL_EVENTS = [
  'wa_first_contact',
  'wa_reason_classified',
  'wa_booking_started',
  'wa_slot_held',
  'wa_payment_verified',
  'wa_booking_confirmed',
  'wa_handoff',
] as const;

export type WaFunnelEvent = (typeof WA_FUNNEL_EVENTS)[number];

/** The four Novena promo events, counted like the funnel events above. */
export const WA_PROMO_EVENTS = [
  'wa_promo_claimed',
  'wa_promo_full',
  'wa_promo_early',
  'wa_promo_ended',
] as const;

export type WaPromoEvent = (typeof WA_PROMO_EVENTS)[number];

/** The six booking stages, in order. */
export const WA_BOOKING_STAGES = [
  'first_contact',
  'reason_classified',
  'booking_started',
  'slot_held',
  'payment_verified',
  'booking_confirmed',
] as const;

/** The chat-bubble prefill prefixes both languages use
 *  (src/i18n/en.ts `whatsappBubble.prefix`,
 *  src/i18n/es.ts `whatsappBubble.prefix`). Compared case-insensitively. */
const WA_PREFIXES = ['hi, i come from the page', 'hola, vengo de la página'];

/** An origin code: lowercase letters, digits, slash, space and dash. */
const ORIGIN_RE = /^[a-z0-9/ \-]{1,64}$/;

/** Minimal Analytics Engine surface: the binding is optional in dev. */
export interface WaFunnelDataset {
  writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void;
}

export interface WaFunnelEnv {
  WA_FUNNEL?: WaFunnelDataset;
}

/**
 * The origin of a chat from its first message: only a message that opens
 * with the bubble prefill prefix in either language carries a code — strip
 * the prefix, lowercase the rest, and keep it only when it is 1–64 chars
 * of `a-z0-9-/ ` with at least one letter or digit (a campaign code, a
 * contract reminder, a page code). Anything else counts as direct, above
 * all a typed or pasted message without the prefix: its words are message
 * text and must never land in the aggregate dataset.
 */
export function parseOrigin(text: string | null | undefined): string {
  let rest = (text ?? '').trim();
  const lowered = rest.toLowerCase();
  let prefixed = false;
  for (const prefix of WA_PREFIXES) {
    if (lowered.startsWith(prefix)) {
      rest = rest.slice(prefix.length).trim();
      prefixed = true;
      break;
    }
  }
  if (!prefixed) return WA_DIRECT;
  rest = rest.replace(/^[:\-–—/\s]+/, '').trim().toLowerCase();
  if (rest !== '' && ORIGIN_RE.test(rest) && /[a-z0-9]/.test(rest)) return rest;
  return WA_DIRECT;
}

/** The stage a booking or promo event counts under: its own name without `wa_`. */
export function stageFor(event: WaFunnelEvent | WaPromoEvent): string {
  return event.startsWith('wa_') ? event.slice('wa_'.length) : event;
}

/** Keep a stored origin honest: anything outside the code shape is direct. */
export function cleanOrigin(raw: string | null | undefined): string {
  const s = (raw ?? '').trim().toLowerCase();
  if (s !== '' && ORIGIN_RE.test(s) && /[a-z0-9]/.test(s)) return s;
  return WA_DIRECT;
}

/**
 * One aggregate funnel point. `origin` is the code `parseOrigin` kept (or
 * `direct`); `stage` defaults to the event's own stage — handoffs pass the
 * current phase or route instead. Same 8-blob shape as the site funnel
 * points (`functions/funnel-landing.ts`): blob1 is the event, blob2 the
 * stage, blob3 the origin, the rest unused for WhatsApp. Never throws.
 */
export function recordWa(
  env: WaFunnelEnv,
  event: WaFunnelEvent | WaPromoEvent,
  origin: string | null | undefined,
  stage?: string,
): void {
  try {
    const dataset = env.WA_FUNNEL;
    if (!dataset) return;
    const blob2 = (stage ?? stageFor(event)).slice(0, 64);
    dataset.writeDataPoint({
      // Grouping key. Analytics Engine allows exactly one index.
      indexes: [event],
      blobs: [event, blob2, cleanOrigin(origin), '', '', '', '', ''],
      doubles: [1],
    });
  } catch {
    // Telemetry never breaks the chat.
  }
}
