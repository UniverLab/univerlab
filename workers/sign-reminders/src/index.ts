/**
 * univerlab-sign-reminders — the signing contract nudge.
 *
 * Once a day the cron below runs one pass over every signing request: a
 * request still pending 7 days after it was sent gets its first reminder
 * mail, at 14 days its second, and no request ever receives more than these
 * two. Signed, revoked and expired requests are skipped, as is any request
 * the owner re-sent by hand within the last 7 days. A send that fails
 * stamps nothing, so the next run retries it instead of losing it.
 *
 * Mail and storage are the signing flow's own (`src/lib/sign/`): the
 * reminder is the same invitation with its own wording, not a new system.
 * Workers deploy via the deploy-sign-reminders workflow after merge, never
 * by hand.
 */
import { runSignReminders } from '../../../src/lib/sign/handlers.ts';
import type { SignBucket } from '../../../src/lib/sign/store.ts';

interface Env {
  SIGN_DOCS: R2Bucket;
  RESEND_API_KEY?: string;
  SITE_ORIGIN?: string;
}

export default {
  async scheduled(event: { scheduledTime: number }, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        const run = await runSignReminders(
          env.SIGN_DOCS as unknown as SignBucket,
          { SIGN_DOCS: env.SIGN_DOCS as unknown as SignBucket, RESEND_API_KEY: env.RESEND_API_KEY },
          { verify: async () => null },
          env.SITE_ORIGIN ?? 'https://univerlab.org',
        );
        console.log(
          `[sign-reminders] ${new Date(event.scheduledTime).toISOString()}: sent ${run.sent.length}, failed ${run.failed.length}`,
        );
      })(),
    );
  },

  async fetch(): Promise<Response> {
    return new Response('not found', { status: 404 });
  },
};
