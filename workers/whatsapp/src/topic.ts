import { runModel, type ModelConfig } from './brain';
import { isDecline } from './reasons';
import { DATA_LABEL, DATA_RULES } from './prompt';
import type { Lang } from './lang';

/** Whether an open capture/intake message answers the open question or not. */
export type TopicVerdict = 'answer' | 'topic';

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .trim();
}

const YES_NO = new Set([
  'si',
  'no',
  'claro',
  'ok',
  'vale',
  'bueno',
  'de acuerdo',
  'yes',
  'nope',
  'sure',
  'right',
]);

const DATE_TIME_RE = /\d{1,2}[:.h]?\d{0,2}\s*(am|pm|a\.m\.|p\.m\.)?/;
const DAY_RE = /\b(lun|mar|mie|jue|vie|sab|dom|manana|hoy)/;

/** A code-only read of an obvious short answer: at most 40 chars and a
 *  decline, a yes/no, or a date or time. Anything else needs the model. */
export function isShortAnswer(text: string, lang: Lang): boolean {
  const n = normalize(text);
  if (n.length === 0 || n.length > 40) return false;
  if (isDecline(text, lang)) return true;
  if (YES_NO.has(n)) return true;
  if (DATE_TIME_RE.test(n)) return true;
  if (DAY_RE.test(n)) return true;
  return false;
}

/** Rules only: every client-written word travels in the user message. */
export function topicPrompt(lang: Lang): string {
  const langName = lang === 'es' ? 'Spanish' : 'English';
  return (
    'You are deciding whether the latest WhatsApp client message answers the open question or starts a different topic for UniverLab.\n' +
    DATA_RULES +
    '\n' +
    'The client writes in ' +
    langName +
    '; your output is JSON only, never chat text.\n' +
    'Verdict "answer" when the latest message answers the open question (a confirmation, a refusal, a date, a time, or the asked-for detail); verdict "topic" when it asks something else or talks about something else.\n' +
    'Output exactly one JSON object and nothing else: {"verdict": "answer"|"topic"}\n' +
    'The DATA message carries the open question plus the latest client message.'
  );
}

/** The open question plus the latest client message as one DATA user message. */
export function topicData(question: string, text: string): string {
  return 'Open question: ' + question + '\n' + DATA_LABEL + text;
}

export function parseTopic(raw: string): TopicVerdict {
  try {
    const text = raw.replace(/<think>[\s\S]*?<\/think>/g, '');
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end < 0 || end <= start) throw new Error('no-json');
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    if (typeof parsed !== 'object' || parsed === null) throw new Error('bad-shape');
    return (parsed as { verdict?: unknown }).verdict === 'topic' ? 'topic' : 'answer';
  } catch {
    return 'answer';
  }
}

/** One model call deciding answer vs new topic. Short answers skip the
 *  call; any failure (including the Worker-wide model limit) is an answer,
 *  so the message keeps today's behaviour and is never dropped. */
export async function checkTopic(
  ai: { run(model: string, input: unknown): Promise<unknown> },
  cfg: ModelConfig,
  question: string,
  text: string,
  lang: Lang
): Promise<TopicVerdict> {
  try {
    if (isShortAnswer(text, lang)) return 'answer';
    const raw = await runModel(
      ai,
      cfg,
      [
        { role: 'system', content: topicPrompt(lang) },
        { role: 'user', content: topicData(question, text) },
      ],
      200
    );
    return parseTopic(raw);
  } catch {
    return 'answer';
  }
}
