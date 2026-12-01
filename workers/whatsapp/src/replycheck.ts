import { knowledge } from './knowledge';
import { DATA_LABEL, DATA_RULES } from './prompt';
import type { Lang } from './lang';

const RULE_WINDOW = 30;

const URL_RE = /https?:\/\/[^\s)'"`\]]+/gi;

/** A money amount: a $ figure or a number next to a currency word, either order. */
const MONEY_RE =
  /(?:\$\s?\d[\d.,]*|\d[\d.,]*\s?(?:COP|USD|pesos?|d[oó]lares?|dollars?|€|EUR)|(?:COP|USD|pesos?|d[oó]lares?|dollars?|€|EUR)\s?\$?\s?\d[\d.,]*)/gi;

/** True when the reply is safe to send: at most 600 chars, every link on
 *  univerlab.org (plus any extra host, e.g. github.com for open-source
 *  answers), every money amount quoted from the knowledge text for
 *  this language and country, and none of the system rules quoted back. */
export function checkReply(reply: string, lang: Lang, phone = '', extraHosts: string[] = []): boolean {
  if (reply.length > 600) return false;
  const extra = new Set(extraHosts.map((h) => h.toLowerCase()));
  const urls = reply.match(URL_RE) ?? [];
  for (const u of urls) {
    try {
      const parsed = new URL(u);
      const host = parsed.hostname.toLowerCase();
      if (host !== 'univerlab.org' && !host.endsWith('.univerlab.org') && !extra.has(host)) return false;
      // github.com links are only admitted to the lab's own organisation.
      if (host === 'github.com' && !parsed.pathname.startsWith('/UniverLab/')) return false;
    } catch {
      return false;
    }
  }
  for (let i = 0; i + RULE_WINDOW <= DATA_RULES.length; i++) {
    if (reply.includes(DATA_RULES.slice(i, i + RULE_WINDOW))) return false;
  }
  // Secrecy denylist, fail closed: model ids, deploy config keys,
  // operator-note heads and the client-content label never reach the client.
  const lower = reply.toLowerCase();
  for (const s of ['@cf/', 'whisper', 'glm']) {
    if (lower.includes(s)) return false;
  }
  // "llama" alone is ordinary Spanish ("llamada", "se llama ..."): only a
  // model-shaped mention (meta-llama, llama-3, llama 3) fails the check.
  if (/[-_/.]llama\b|\bllama[-_/.]|\bllama\s+\d/i.test(reply)) return false;
  for (const s of ['text_model', 'voice_model', 'guard_config', 'operator_phone', 'wa_']) {
    if (lower.includes(s)) return false;
  }
  if (reply.includes('UniverLab ·') || reply.includes('Motivo:') || reply.includes('Reason:')) return false;
  for (let i = 0; i + RULE_WINDOW <= DATA_LABEL.length; i++) {
    if (reply.includes(DATA_LABEL.slice(i, i + RULE_WINDOW))) return false;
  }
  const amounts = reply.match(MONEY_RE) ?? [];
  if (amounts.length > 0) {
    const known = knowledge(lang, phone).toLowerCase();
    for (const m of amounts) {
      if (!known.includes(m.toLowerCase())) return false;
    }
  }
  return true;
}
