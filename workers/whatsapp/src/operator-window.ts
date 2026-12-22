// The operator's 24-hour customer-service window, tracked from the
// operator's last inbound message. Meta closes the window at 24 hours; the
// worker treats it as closed 10 minutes early so a notice never races the
// edge: past 23h50m (or with no inbound recorded) notices go by template
// wake-up plus email and stay queued for the next operator contact.

/** Ten minutes before Meta's 24-hour window closes. */
export const OPERATOR_WINDOW_MS = (23 * 60 + 50) * 60 * 1000;

/** True when the operator wrote recently enough for a free-form text. */
export function isOperatorWindowOpen(lastInboundMs: number, nowMs: number): boolean {
  return Number.isFinite(lastInboundMs) && lastInboundMs > 0 && nowMs - lastInboundMs <= OPERATOR_WINDOW_MS;
}

/** One operator-bound notice. `id` is the stable dedup key, `body` the exact
 *  text attempted, and the flags record which fallback channels already
 *  handled this notice so a closed window never repeats them. */
export interface QueuedNote {
  name: string;
  text: string;
  tag: string;
  priority: string;
  id?: string;
  body?: string;
  templateSent?: boolean;
  emailSent?: boolean;
}

/** One accepted text send to the operator, kept so a late 131047 delivery
 *  status can fall back to template plus email for the notice it carried. */
export interface SentNotice {
  messageId: string;
  noteId: string;
  note: QueuedNote;
  notes?: QueuedNote[];
  body: string;
  sentAt: number;
  templateSent: boolean;
  emailSent: boolean;
}

/** Stable dedup key for a notice without an explicit id. */
export function noteKey(note: Pick<QueuedNote, 'name' | 'tag' | 'text'>): string {
  return note.name + '\n' + note.tag + '\n' + note.text;
}

/** The dedup key of a notice: its id, or its content key. */
export function noteIdOf(note: QueuedNote): string {
  return typeof note.id === 'string' && note.id ? note.id : noteKey(note);
}

/** Add a notice to the queue, merging with the entry of the same id when
 *  one exists. Flags merge by OR so a claimed channel is never unclaimed
 *  by a later enqueue of the same notice; other fields take the latest. */
export function upsertQueuedNote(queue: QueuedNote[], note: QueuedNote): QueuedNote[] {
  const id = noteIdOf(note);
  const merged: QueuedNote = { ...note, id };
  const idx = queue.findIndex((q) => noteIdOf(q) === id);
  let next: QueuedNote[];
  if (idx >= 0) {
    const prev = queue[idx];
    merged.templateSent = prev.templateSent === true || merged.templateSent === true;
    merged.emailSent = prev.emailSent === true || merged.emailSent === true;
    if (merged.body === undefined && prev.body !== undefined) merged.body = prev.body;
    next = [...queue];
    next[idx] = merged;
  } else {
    next = [...queue, merged];
  }
  return next.length > 50 ? next.slice(next.length - 50) : next;
}

/** Record an accepted send, replacing the entry of the same message id when
 *  one exists. Capped so the guard row never grows without bound. */
export function recordSentNotice(list: SentNotice[], notice: SentNotice): SentNotice[] {
  const idx = list.findIndex((n) => n.messageId === notice.messageId);
  let next: SentNotice[];
  if (idx >= 0) {
    next = [...list];
    next[idx] = notice;
  } else {
    next = [...list, notice];
  }
  return next.length > 100 ? next.slice(next.length - 100) : next;
}
