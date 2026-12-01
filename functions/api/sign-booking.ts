// The booking capability door for one signing request (FR-BOOK): the
// booking worker validates the capability before showing slots and
// confirms the exact start after reserving it. No Access JWT here: the
// unguessable capability mailed to the signer is the credential.
import { handleConfirmSignBooking, handleValidateSignBooking, type SignEnv } from '../../src/lib/sign/handlers';
import type { SignBucket } from '../../src/lib/sign/store';

interface Env extends SignEnv {
  SIGN_DOCS?: SignBucket;
}

const deps = { verify: async (): Promise<string | null> => null };

export async function onRequestGet(context: { request: Request; env: Env }): Promise<Response> {
  return handleValidateSignBooking(context.request, context.env, deps);
}

export async function onRequestPost(context: { request: Request; env: Env }): Promise<Response> {
  return handleConfirmSignBooking(context.request, context.env, deps);
}
