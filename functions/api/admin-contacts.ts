// The control-room WhatsApp contacts door: the paged contact list and one
// contact's dated trail, proxied from the worker. Owner-only behind
// Cloudflare Access, like the usage route; the worker Bearer stays in the
// environment and never reaches the browser. Nothing is cached (`no-store`)
// because phone numbers are personal data. The list is a GET with the
// worker's own filter params; the trail is a POST whose body carries the
// phone, never a URL.
import { verifyAccessToken } from '../_middleware';
import {
  handleAdminContactTrail,
  handleAdminContactsList,
  type ContactsEnv,
} from '../../src/lib/admin/contacts';

type Context = { request: Request; env: ContactsEnv };

export async function onRequestGet(context: Context): Promise<Response> {
  return handleAdminContactsList(context.request, context.env, {
    verify: verifyAccessToken,
    fetchImpl: fetch,
  });
}

export async function onRequestPost(context: Context): Promise<Response> {
  return handleAdminContactTrail(context.request, context.env, {
    verify: verifyAccessToken,
    fetchImpl: fetch,
  });
}
