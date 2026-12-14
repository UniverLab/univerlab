import { runModel, type ModelConfig } from './brain';
import { normName } from './commands';

/**
 * Conversational operator mode: free-text questions are answered from live
 * conversation and booking state. Strictly read-only: nothing here mutates
 * bookings, sends client messages, or runs commands.
 */

/** A registry row as the ask path reads it: identity and age only. */
export interface AskRow {
  name: string;
  phone: string;
  kind: string;
  created_at: number;
  updated_at: number | null;
}

/** A queued operator note as the ask path counts it. */
export interface AskNote {
  name: string;
  text: string;
  tag: string;
  priority: string;
}

/** Raw `recapData` control payload for the mentioned conversation. */
export interface AskRecapData {
  turns?: unknown;
  last?: unknown;
}

/** Raw `summary` control payload for the mentioned conversation. */
export interface AskSummary {
  phase?: unknown;
}

/** The mentioned conversation plus its read-only control payloads. */
export interface AskMatched {
  name: string;
  recapData: AskRecapData | null;
  summary: AskSummary | null;
}

/** The ask context never passes 500 characters. */
export const ASK_CONTEXT_MAX = 500;

/** The mentioned-conversation recap inside the prompt never passes 800. */
export const ASK_RECAP_MAX = 800;

/** Help requests and empty texts get HELP, never a model answer. */
export function isHelpRequest(text: string): boolean {
  const t = normName((text ?? '').trim());
  if (!t) return true;
  return /(^|[^a-z0-9-])(help|ayuda|ayudar|ayudame|comandos|que puedes hacer|que sabes hacer|como funciona|como se usa|como te uso)([^a-z0-9-]|$)/.test(
    t
  );
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * The open conversation the operator message names, if any. Exact match
 * wins; otherwise the longest name standing alone in the text (word
 * boundaries, so "mañana" never matches a client named "ana").
 */
export function findMentioned<T extends { name: string }>(rows: T[], text: string): T | null {
  const norm = normName(text ?? '');
  let best: T | null = null;
  for (const row of rows) {
    if (!row.name) continue;
    if (norm === row.name) return row;
    const hit = new RegExp('(^|[^a-z0-9-])' + escapeRegExp(row.name) + '([^a-z0-9-]|$)').test(norm);
    if (hit && (!best || row.name.length > best.name.length)) best = row;
  }
  return best;
}

function agoText(at: number, now: number): string {
  const mins = Math.max(0, Math.floor((now - at) / 60000));
  if (mins < 60) return 'hace ' + mins + ' min';
  const hours = Math.floor(mins / 60);
  if (hours < 48) return 'hace ' + hours + ' h';
  return 'hace ' + Math.floor(hours / 24) + ' d';
}

/**
 * Compact read-only state for the model: open count by kind, activity span,
 * and pending note count. Capped so answers stay fast and small.
 */
export function buildAskContext(rows: AskRow[], queue: AskNote[], now: number): string {
  const kinds = new Map<string, number>();
  let oldest = -1;
  let newest = -1;
  for (const row of rows) {
    kinds.set(row.kind, (kinds.get(row.kind) ?? 0) + 1);
    const at = row.updated_at ?? row.created_at;
    if (oldest < 0 || at < oldest) oldest = at;
    if (newest < 0 || at > newest) newest = at;
  }
  const kindText = [...kinds.entries()].map(([kind, n]) => kind + ' ' + n).join(' · ') || 'ninguna';
  let context = 'Abiertas: ' + rows.length + ' (' + kindText + ').';
  if (rows.length > 0) context += ' Actividad: ' + agoText(newest, now) + ' – ' + agoText(oldest, now) + '.';
  context += ' Notas pendientes: ' + queue.length + '.';
  return context.slice(0, ASK_CONTEXT_MAX);
}

/** The last turns of the mentioned conversation, capped for the prompt. */
function matchedRecap(data: AskRecapData | null): string {
  const turns = Array.isArray(data?.turns)
    ? (data.turns as Array<{ role?: unknown; text?: unknown }>)
        .filter((t) => (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string')
        .map((t) => (t.role === 'user' ? 'cliente: ' : 'agente: ') + (t.text as string))
    : [];
  const last = typeof data?.last === 'string' && data.last.trim() ? '\nÚltimo: ' + data.last.trim() : '';
  return (turns.slice(-8).join('\n') + last).slice(0, ASK_RECAP_MAX).trim();
}

function describeMatched(matched: AskMatched): string {
  const phase =
    typeof matched.summary?.phase === 'string' && matched.summary.phase
      ? ' · fase: ' + matched.summary.phase
      : '';
  const recap = matchedRecap(matched.recapData);
  return '[' + matched.name + ']' + phase + (recap ? ': ' + recap : '');
}

/**
 * Spanish operator-assistant prompt: answer from the read-only state, point
 * at the useful slash command only when an action is needed, never mutate.
 */
export function operatorAskPrompt(context: string, matched: AskMatched | null): string {
  return (
    'Eres el asistente del operador de UniverLab en WhatsApp. Respondes en español, corto y apto para móvil: máximo 5 líneas.\n' +
    'Estado actual (solo lectura): ' +
    context +
    '\n' +
    (matched ? 'Conversación mencionada: ' + describeMatched(matched) + '\n' : '') +
    'Comandos disponibles: /help, /recap [nombre], /response <nombre> <texto>, /take <nombre>, /release, /close <nombre>, /confirm <nombre>, /reject <nombre>, /cancel <nombre>, /delivery <nombre>, /afk, /active, /cupos <n>.\n' +
    'Responde la pregunta del operador con estos datos. Si falta información, dilo sin inventar nada. Sugiere el comando útil solo cuando haga falta una acción. Esto es solo lectura: no agendas, no escribes a clientes, no ejecutas comandos.'
  );
}

/**
 * Answer the operator's question in plain text. Throws when the model
 * fails, so the caller falls back to HELP.
 */
export async function answerOperatorAsk(
  ai: { run(model: string, input: unknown): Promise<unknown> },
  cfg: ModelConfig,
  question: string,
  context: string,
  matched: AskMatched | null
): Promise<string> {
  const raw = await runModel(
    ai,
    cfg,
    [
      { role: 'system', content: operatorAskPrompt(context, matched) },
      { role: 'user', content: (question ?? '').slice(0, 500) },
    ],
    800
  );
  const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  if (!text) throw new Error('model-empty-response');
  return text.slice(0, 1000);
}
