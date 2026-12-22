import { normalize } from './erase';
import type { Lang } from './lang';

/**
 * The one-time news permission: each contact is asked once, in their
 * language, with a fixed text, after the agent has answered what they
 * wrote. The question names the short fixed phrase that withdraws
 * permission at any time. Sending campaigns is out of scope.
 */

/** The fixed ask: names SIN NOTICIAS / STOP NEWS as the way out. */
export const NEWS_ASK: Record<Lang, string> = {
  es: '¿Quieres recibir noticias de UniverLab por este chat? Responde SÍ para recibirlas o NO para no recibirlas. Si aceptas y cambias de opinión, escribe SIN NOTICIAS en cualquier momento y las detenemos.',
  en: 'Want news from UniverLab in this chat? Reply YES to get them or NO to skip them. If you accept and change your mind, write STOP NEWS any time and we stop.',
};

/** The confirmation after an opt-in. */
export const NEWS_GRANTED: Record<Lang, string> = {
  es: 'Listo: te avisaremos por aquí cuando haya noticias. Si cambias de opinión, escribe SIN NOTICIAS.',
  en: 'Done: we will message you here when there is news. If you change your mind, write STOP NEWS.',
};

/** The acknowledgement after an opt-out. */
export const NEWS_DECLINED: Record<Lang, string> = {
  es: 'Entendido: no te enviaremos noticias por aquí.',
  en: 'Understood: we will not send you news here.',
};

/** The confirmation after a withdrawal. */
export const NEWS_WITHDRAWN: Record<Lang, string> = {
  es: 'Listo: ya no te enviaremos noticias por aquí.',
  en: 'Done: we will not send you news here any more.',
};

/**
 * A withdrawal in either language: the exact short phrase the ask names.
 * Matches the fixed phrase only, so ordinary chat never revokes by
 * accident. Resolves to the language of the phrase that was written.
 */
export function newsWithdrawalRequest(text: string): Lang | null {
  const n = normalize(text);
  if (n === 'sin noticias') return 'es';
  if (n === 'stop news') return 'en';
  return null;
}

/** A yes/no answer to the pending ask: SÍ/sí/yes or NO/no, else null. */
export function parseNewsReply(text: string): 'yes' | 'no' | null {
  const n = normalize(text);
  if (n === 'si' || n === 'yes') return 'yes';
  if (n === 'no') return 'no';
  return null;
}
