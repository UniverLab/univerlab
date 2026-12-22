// The control-room agent-use endpoint: daily WhatsApp agent-use totals
// proxied from the worker. Owner-only behind Cloudflare Access; the JWT
// arrives as the Cf-Access-Jwt-Assertion header or the CF_Authorization
// cookie. Like the booking route it gates on the owner allowlist only.
import { verifyAccessToken } from '../_middleware';
import { handleAdminUsageStatus, type UsageStatusEnv } from '../../src/lib/admin/usage-status';

export async function onRequestGet(context: {
  request: Request;
  env: UsageStatusEnv;
}): Promise<Response> {
  return handleAdminUsageStatus(context.request, context.env, {
    verify: verifyAccessToken,
    fetchImpl: fetch,
  });
}
