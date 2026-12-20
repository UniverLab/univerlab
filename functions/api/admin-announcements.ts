// The control-room announcements proxy (site control room): list roadmap
// items with their entries roll-up, and schedule / publish / retract them.
// Owner-only behind Cloudflare Access; the worker Bearer stays in the
// environment and never reaches the browser.
import { verifyAccessToken } from '../_middleware';
import {
  handleAnnounceAction,
  handleListAnnouncements,
  type AdminAnnouncementsEnv,
} from '../../src/lib/admin/announcements';

type Context = { request: Request; env: AdminAnnouncementsEnv };

export async function onRequestGet(context: Context): Promise<Response> {
  return handleListAnnouncements(context.request, context.env, { verify: verifyAccessToken });
}

export async function onRequestPost(context: Context): Promise<Response> {
  return handleAnnounceAction(context.request, context.env, { verify: verifyAccessToken });
}
