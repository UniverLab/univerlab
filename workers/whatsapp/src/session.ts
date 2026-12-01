/** Session lifecycle: a session ends after the configured window without
 *  client messages, or at once on /new. The next client message then starts
 *  fresh: transient intake/capture/classification state is dropped while
 *  commitments (a held or booked session, a pending payment proof and the
 *  operator's take/passthrough state) survive. A deterministic summary of
 *  each closed session is stored once and reused by later model calls. */

export const SESSION_STARTED_AT = 'sessionStartedAt';
export const SESSION_STARTED_MESSAGE_ID = 'sessionStartedMessageId';
export const LAST_CLIENT_AT = 'lastClientAt';
export const SESSION_SUMMARY = 'sessionSummary';

/** Transient keys a session close clears. Commitments are never named here:
 *  taken, handoff, name, guard*, retention and proof all survive. */
export const TRANSIENT_KEYS = [
  'intake',
  'intakeReason',
  'capture',
  'pendingErase',
  'burst',
  'justOpened',
] as const;

/** The stored per-session summary never grows past this. */
export const SESSION_SUMMARY_MAX = 800;

/** A session ends after the window passes with no client message. */
export function isSessionExpired(
  lastClientAtMs: number | null,
  nowMs: number,
  windowMs: number
): boolean {
  return lastClientAtMs !== null && nowMs - lastClientAtMs >= windowMs;
}

/** /new ends the session at once: exact match, case-insensitive, spaces ignored. */
export function isNewSessionCommand(text: string): boolean {
  return text.trim().toLowerCase() === '/new';
}

/** A stored booking survives a session close only while held or booked. */
export function bookingSurvives(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const st = JSON.parse(raw) as { phase?: unknown };
    return st.phase === 'held' || st.phase === 'booked';
  } catch {
    return false;
  }
}

/** The booking part of a closing summary: phase and start when a booking exists. */
export function describeBooking(raw: string | null): string {
  if (!raw) return '';
  try {
    const st = JSON.parse(raw) as { phase?: unknown; start?: unknown };
    if (st.phase === 'held' || st.phase === 'booked' || st.phase === 'offered') {
      const start = typeof st.start === 'string' && st.start ? ' ' + st.start : '';
      return 'Booking: ' + String(st.phase) + start;
    }
  } catch {
    /* corrupt booking state contributes no booking part */
  }
  return '';
}

function cleanAsked(text: string): string {
  return text
    .replace(/[\0-\x1F\x7F-\x9F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** One deterministic session digest: name, what they asked about, booking. */
export function buildSessionPart(name: string, asked: string[], booking: string): string {
  const clean = asked.map(cleanAsked).filter((a) => a.length > 0).slice(0, 3);
  return [name, clean.join(' / '), booking].filter((p) => p.length > 0).join('; ');
}

/** Append one closed session, keeping the newest sessions up to the cap. */
export function appendSummary(prev: string, part: string, max: number = SESSION_SUMMARY_MAX): string {
  if (!part) return prev;
  const next = prev ? prev + ' | ' + part : part;
  return next.length > max ? next.slice(-max) : next;
}
