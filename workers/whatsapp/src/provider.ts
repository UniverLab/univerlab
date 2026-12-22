import type { Env } from './env';
import type { ModelCall } from './usage';

/** Where one text-model call reports its use: provider, model, outcome
 *  and the raw provider response for token extraction when there is one.
 *  Recording is the caller's job (never awaited before the answer); the
 *  chain only reports. */
export type UsageReport = (call: ModelCall) => void;

/** The provider label for the primary Workers AI call. */
export const WORKERS_AI_PROVIDER = 'workers-ai';
/** The provider label for the Meta API fallback call. */
export const META_PROVIDER = 'meta';

/** Fallback Meta model when META_MODEL is unset. */
export const DEFAULT_META_MODEL = 'muse-spark-1.3-contributor';
/** OpenAI-compatible chat completions endpoint when META_BASE_URL is unset. */
export const DEFAULT_META_BASE_URL = 'https://api.meta.ai/v1/chat/completions';
/**
 * Completion budget when META_MAX_TOKENS is unset or below 512. The Meta
 * model is a heavy reasoner (a trivial prompt spent ~315 reasoning
 * tokens), so budgets under ~350 come back with empty content.
 */
export const DEFAULT_META_MAX_TOKENS = 2048;
/** Per-call ceiling for the primary Workers AI call when MODEL_TIMEOUT_MS is unset. */
export const DEFAULT_MODEL_TIMEOUT_MS = 25000;

export interface MetaConfig {
  model: string;
  baseUrl: string;
  maxTokens: number;
  /** Extra request fields, e.g. {}. Never carries response_format. */
  options: Record<string, unknown>;
}

/** Plain text out of a Workers AI or OpenAI-compatible chat response. */
export function completionText(res: unknown): string {
  const r = res as {
    choices?: Array<{ message?: { content?: unknown } }>;
    response?: unknown;
  } | null;
  if (!r || typeof r !== 'object') return '';
  const content = r.choices?.[0]?.message?.content;
  if (typeof content === 'string' && content.trim()) return content;
  if (typeof r.response === 'string' && r.response.trim()) return r.response;
  return '';
}

/** The Meta fallback configuration: deploy variables with coded fallbacks. */
export function metaConfig(env: {
  META_MODEL?: string;
  META_BASE_URL?: string;
  META_MAX_TOKENS?: string;
  META_MODEL_OPTIONS?: string;
}): MetaConfig {
  const model = env.META_MODEL?.trim() || DEFAULT_META_MODEL;
  const baseUrl = env.META_BASE_URL?.trim() || DEFAULT_META_BASE_URL;
  const n = Number(env.META_MAX_TOKENS);
  const maxTokens = Number.isFinite(n) && n >= 512 ? Math.floor(n) : DEFAULT_META_MAX_TOKENS;
  let options: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(env.META_MODEL_OPTIONS?.trim() || '{}') as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      options = parsed as Record<string, unknown>;
    }
  } catch {
    // A malformed value falls back to no options rather than breaking replies.
  }
  return { model, baseUrl, maxTokens, options };
}

/** Per-call ceiling for the primary model call, in milliseconds. */
export function modelTimeoutMs(env: { MODEL_TIMEOUT_MS?: string }): number {
  const n = Number(env.MODEL_TIMEOUT_MS);
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MODEL_TIMEOUT_MS;
}

export interface ChatInput {
  messages?: unknown;
}

/**
 * The Meta request body: model, completion budget and messages, plus any
 * configured options. Workers AI fields (response_format, max_tokens) never
 * reach the fallback.
 */
export function metaBody(cfg: MetaConfig, input: ChatInput): Record<string, unknown> {
  const { response_format: _rf, max_tokens: _mt, ...options } = cfg.options as Record<string, unknown>;
  return { ...options, model: cfg.model, max_tokens: cfg.maxTokens, messages: input.messages };
}

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

/** One fallback call. Throws without a key, on HTTP error, or on empty content. */
export async function metaRun(
  env: {
    META_API_KEY?: string;
    META_MODEL?: string;
    META_BASE_URL?: string;
    META_MAX_TOKENS?: string;
    META_MODEL_OPTIONS?: string;
    MODEL_TIMEOUT_MS?: string;
  },
  input: ChatInput,
  fetchFn: FetchFn = fetch,
  onUsage?: UsageReport
): Promise<string> {
  const cfg = metaConfig(env);
  const report = (ok: boolean, raw?: unknown): void => {
    try {
      onUsage?.({ provider: META_PROVIDER, model: cfg.model, ok, ...(raw === undefined ? {} : { raw }) });
    } catch {
      /* usage reporting never breaks the call */
    }
  };
  const key = env.META_API_KEY;
  if (!key) {
    report(false);
    throw new Error('meta-missing-key');
  }
  const ms = modelTimeoutMs(env);
  const signal = typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(ms) : undefined;
  let res: Response;
  try {
    res = await fetchFn(cfg.baseUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify(metaBody(cfg, input)),
      ...(signal ? { signal } : {}),
    });
  } catch (e) {
    report(false);
    throw e;
  }
  if (!res.ok) {
    report(false);
    throw new Error('meta-fallback-failed');
  }
  const data = (await res.json()) as unknown;
  const text = completionText(data);
  if (!text) {
    report(false, data);
    throw new Error('meta-empty-response');
  }
  report(true, data);
  return text;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('model-timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

export interface PrimaryRunner {
  run(model: string, input: unknown): Promise<unknown>;
}

/**
 * Every text model call goes through here: the primary Workers AI call
 * with a timeout, then the Meta fallback. A Workers AI throw, an empty
 * answer (the quota/capacity shape) or a timeout moves to the fallback;
 * without a META_API_KEY the primary outcome stands. An empty fallback
 * answer throws like any other fallback failure.
 */
export async function chainRun(
  env: Env,
  primary: PrimaryRunner,
  model: string,
  input: ChatInput & Record<string, unknown>,
  onFallback?: () => void | Promise<unknown>,
  fetchFn: FetchFn = fetch,
  onUsage?: UsageReport
): Promise<string> {
  const reportPrimary = (ok: boolean, raw?: unknown): void => {
    try {
      onUsage?.({ provider: WORKERS_AI_PROVIDER, model, ok, ...(raw === undefined ? {} : { raw }) });
    } catch {
      /* usage reporting never breaks the call */
    }
  };
  try {
    const raw = await withTimeout(primary.run(model, input), modelTimeoutMs(env));
    const text = completionText(raw);
    if (text) {
      reportPrimary(true, raw);
      return text;
    }
    reportPrimary(false, raw);
  } catch (e) {
    reportPrimary(false);
    if (!env.META_API_KEY) throw e;
    try { await onFallback?.(); } catch { /* count is best effort */ }
    return metaRun(env, input, fetchFn, onUsage);
  }
  if (!env.META_API_KEY) throw new Error('model-empty-response');
  try { await onFallback?.(); } catch { /* count is best effort */ }
  return metaRun(env, input, fetchFn, onUsage);
}

/**
 * An ai-shaped runner over env.AI for every text model call: runModel
 * callers keep their signature while the chain handles the fallback.
 */
export function chainRunner(
  env: Env,
  onFallback?: () => void | Promise<unknown>,
  fetchFn: FetchFn = fetch,
  onUsage?: UsageReport
): { run(model: string, input: unknown): Promise<unknown> } {
  return {
    run: async (model: string, input: unknown): Promise<unknown> => {
      const primary = env.AI.run.bind(env.AI) as (model: string, input: unknown) => Promise<unknown>;
      const text = await chainRun(env, { run: primary }, model, (input ?? {}) as ChatInput & Record<string, unknown>, onFallback, fetchFn, onUsage);
      return { choices: [{ message: { content: text } }] };
    },
  };
}
