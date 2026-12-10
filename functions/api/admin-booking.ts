// The control-room booking-status endpoint: today's morning digest and the
// last operator-note result, proxied from the booking worker. Owner-only
// behind Cloudflare Access; the JWT arrives as the Cf-Access-Jwt-Assertion
// header or the CF_Authorization cookie. Like the analytics route it gates
// on the owner allowlist only, never on the R2 bucket.
import { verifyAccessToken } from '../_middleware';
import { handleAdminBookingStatus, type BookingStatusEnv } from '../../src/lib/admin/booking-status';

export async function onRequestGet(context: {
  request: Request;
  env: BookingStatusEnv;
}): Promise<Response> {
  return handleAdminBookingStatus(context.request, context.env, {
    verify: verifyAccessToken,
    fetchImpl: fetch,
  });
}
