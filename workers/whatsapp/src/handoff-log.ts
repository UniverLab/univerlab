import type { Lang } from './lang';
import type { CaptureReason, Reason } from './reasons';

/** Booking-limit reasons, the same closed set limitRefusal accepts. */
export type BookingLimitReason = 'free-limit' | 'expired-holds' | 'hold-cap' | 'day-cap' | 'moves';

/**
 * Why a conversation was handed to a person. Closed so the Cloudflare
 * dashboard stays comparable: classifier:<reason> names the classify
 * result, capture:<reason> the capture that handed off, and
 * booking-limit:<reason> the limit that refused.
 */
export type HandoffCause =
  | `classifier:${Reason}`
  | 'classifier-fallback-human'
  | 'model-handoff'
  | 'reply-check-failed'
  | 'model-error'
  | 'intake-handoff'
  | 'voice-untranscribed'
  | 'non-text-media'
  | 'daily-limit'
  | 'calendar-down'
  | `booking-limit:${BookingLimitReason}`
  | 'booking-confirm'
  | `capture:${CaptureReason}`
  | 'complaint-ack';

/** One-way contact key: FNV-1a over the phone number, 8 hex chars. Sync
 *  because crypto.subtle is async; the raw number never reaches the log. */
export function handoffContactKey(phone: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < phone.length; i++) {
    h ^= phone.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * One JSON line per handoff: {event, cause, lang, route, contactKey}.
 * Takes only lang/route/phone/cause, so message text, names, numbers and
 * model output cannot leak by construction. Never throws: a logging
 * failure must never break the reply.
 */
export function logHandoff(lang: Lang, route: string, phone: string, cause: HandoffCause): void {
  try {
    console.log(
      JSON.stringify({ event: 'handoff', cause, lang, route, contactKey: handoffContactKey(phone) })
    );
  } catch {
    /* logging never breaks the reply */
  }
}
