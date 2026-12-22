export interface Env {
  AI: Ai;
  SITE_STATE?: KVNamespace;
  CONVERSATION: DurableObjectNamespace<import('./conversation').Conversation>;
  REGISTRY?: DurableObjectNamespace<import('./operator').Operator>;
  /** Service binding to the standalone booking worker (booking.univerlab.org). */
  BOOKING?: Fetcher;
  /** Aggregate-only WhatsApp funnel counting in `univerlab_funnel`. Optional
   *  in dev: the writer degrades silently when the binding is absent. */
  WA_FUNNEL?: {
    writeDataPoint(point: { indexes: string[]; blobs: string[]; doubles: number[] }): void;
  };
  /** Shared secret for the booking worker's POST /internal/call (agent door). */
  INTERNAL_CALL_SECRET?: string;
  /** Shared secret for the site's POST /internal/signed (signing notices). */
  SIGN_NOTIFY_SECRET?: string;
  /** Shared secret for the site's GET /internal/usage-status (use totals). */
  WA_USAGE_SECRET?: string;
  /** Shared secret for the site's contacts API (contact list and trails). */
  WA_CONTACTS_SECRET?: string;
  WA_APP_SECRET: string;
  WA_VERIFY_TOKEN: string;
  WA_ACCESS_TOKEN: string;
  WA_PHONE_NUMBER_ID: string;
  OPERATOR_PHONE: string;
  /** Meta template name waking the operator when the 24-hour window is
   *  closed (error 131047). Optional: unset boots and tests fine. */
  OPERATOR_ALERT_TEMPLATE?: string;
  /** Resend key for the operator email fallback. Optional: without it
   *  (or without OPERATOR_EMAIL) no email is attempted. */
  RESEND_API_KEY?: string;
  /** Operator inbox for the email fallback. Optional: see RESEND_API_KEY. */
  OPERATOR_EMAIL?: string;
  TEXT_MODEL?: string;
  TEXT_MODEL_OPTIONS?: string;
  META_API_KEY?: string;
  META_MODEL?: string;
  META_BASE_URL?: string;
  META_MODEL_OPTIONS?: string;
  META_MAX_TOKENS?: string;
  MODEL_TIMEOUT_MS?: string;
  VOICE_MODEL?: string;
  VOICE_MODEL_OPTIONS?: string;
  VOICE_MAX_SECONDS?: string;
  PROOF_MODEL?: string;
  PROOF_MODEL_OPTIONS?: string;
  BURST_QUIET_MS?: string;
  BURST_MAX_MS?: string;
  GUARD_CONFIG?: string;
  SESSION_WINDOW_MS?: string;
  TERMS_VERSION?: string;
}

/** How long the agent waits for a burst of client messages before answering. */
export interface BurstConfig {
  /** Quiet window after the last message before the burst is answered. */
  quietMs: number;
  /** Longest a burst may stay open after its first message. */
  maxMs: number;
}

export const DEFAULT_BURST_QUIET_MS = 7000;
export const DEFAULT_BURST_MAX_MS = 25000;

/** A session ends after this long without client messages. The window is
 *  deploy configuration with a 6-hour fallback, following the burst pattern. */
export const DEFAULT_SESSION_WINDOW_MS = 6 * 3600 * 1000;

export function sessionWindowMs(env: { SESSION_WINDOW_MS?: string }): number {
  const window = Number(env.SESSION_WINDOW_MS);
  return Number.isFinite(window) && window >= 0 ? window : DEFAULT_SESSION_WINDOW_MS;
}

/** The current terms version is deploy configuration with this fallback. */
export const DEFAULT_TERMS_VERSION = '1';

/** The configured terms version, trimmed, or the fallback when absent. */
export function currentTermsVersion(env: { TERMS_VERSION?: string }): string {
  const v = (env.TERMS_VERSION ?? '').trim();
  return v === '' ? DEFAULT_TERMS_VERSION : v;
}

/** The burst window is deploy configuration with these defaults as fallback,
 *  following the TEXT_MODEL pattern in brain.ts. */
export function burstConfig(env: { BURST_QUIET_MS?: string; BURST_MAX_MS?: string }): BurstConfig {
  const quiet = Number(env.BURST_QUIET_MS);
  const max = Number(env.BURST_MAX_MS);
  return {
    quietMs: Number.isFinite(quiet) && quiet >= 0 ? quiet : DEFAULT_BURST_QUIET_MS,
    maxMs: Number.isFinite(max) && max > 0 ? max : DEFAULT_BURST_MAX_MS,
  };
}
