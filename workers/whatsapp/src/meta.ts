import { BSUID_PREFIX, recipientField } from './address';

export const GRAPH = 'https://graph.facebook.com/v25.0';

function hexOf(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifySignature(
  body: string,
  header: string | null,
  appSecret: string
): Promise<boolean> {
  if (header === null || !header.startsWith('sha256=')) return false;
  const given = header.slice(7);
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const computed = hexOf(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)));
  if (computed.length !== given.length) return false;
  let diff = 0;
  const n = Math.max(computed.length, given.length);
  for (let i = 0; i < n; i++) {
    diff |= computed.charCodeAt(i % computed.length) ^ given.charCodeAt(i % given.length);
  }
  return diff === 0;
}

/** The profile name as the client typed it cannot imitate a code or span
 *  lines: one line, no control characters, no square brackets, 40 chars. */
export function cleanName(raw: string): string {
  return raw
    .replace(/[\0-\x1F\x7F-\x9F]/g, ' ')
    .replace(/[\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export interface Inbound {
  id: string;
  from: string;
  name?: string;
  timestamp: number;
  type: string;
  text?: string;
  mediaId?: string;
  mime?: string;
  duration?: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Key names only, filtered to safe lowercase identifiers so a phone number
 *  or user id can never reach the log line. */
function keysOf(value: Record<string, unknown>): string[] {
  return Object.keys(value)
    .filter((k) => /^[a-z_]{1,40}$/.test(k))
    .sort();
}

function skip(at: string, keys: string[] = []): void {
  console.warn(JSON.stringify({ event: 'wa_inbound_skip', at, keys }));
}

const MEDIA_KEYS = ['image', 'audio', 'video', 'document', 'sticker'];

export function parseInbound(payload: unknown): Inbound[] {
  try {
    if (!isPlainObject(payload)) {
      skip('payload');
      return [];
    }
    const entries = payload['entry'];
    if (!Array.isArray(entries)) {
      skip('entries');
      return [];
    }
    const out: Inbound[] = [];
    for (const entry of entries) {
      if (!isPlainObject(entry)) {
        skip('entry');
        continue;
      }
      const changes = entry['changes'];
      if (!Array.isArray(changes)) {
        skip('changes');
        continue;
      }
      for (const change of changes) {
        if (!isPlainObject(change)) {
          skip('change');
          continue;
        }
        const value = change['value'];
        if (!isPlainObject(value)) {
          skip('value');
          continue;
        }
        const messages = value['messages'];
        if (!Array.isArray(messages)) {
          // Absent or null messages next to a statuses array is a delivery
          // status callback, not an inbound message: silent as before.
          if (!(messages == null && Array.isArray(value['statuses']))) {
            skip('messages', keysOf(value));
          }
          continue;
        }
        const contacts = Array.isArray(value['contacts']) ? value['contacts'] : [];
        for (const msg of messages) {
          if (!isPlainObject(msg)) {
            skip('message');
            continue;
          }
          const { id, from, type, from_user_id: fromUserId } = msg as Record<string, unknown>;
          if (typeof id !== 'string' || !id) {
            skip('no-id', keysOf(msg));
            continue;
          }
          const userId =
            typeof fromUserId === 'string' && fromUserId.trim() !== '' ? fromUserId : '';
          const address =
            typeof from === 'string' && from !== ''
              ? from
              : userId !== ''
                ? BSUID_PREFIX + userId
                : '';
          if (address === '') {
            skip('no-from', keysOf(msg));
            continue;
          }
          if (typeof type !== 'string' || !type) {
            skip('no-type', keysOf(msg));
            continue;
          }
          const inbound: Inbound = {
            id,
            from: address,
            type,
            timestamp: Number((msg as Record<string, unknown>)['timestamp']) || 0,
          };
          const text = (msg as Record<string, unknown>)['text'];
          if (isPlainObject(text) && typeof text['body'] === 'string') {
            inbound.text = text['body'] as string;
          }
          for (const key of MEDIA_KEYS) {
            const media = (msg as Record<string, unknown>)[key];
            if (isPlainObject(media) && typeof media['id'] === 'string') {
              inbound.mediaId = media['id'] as string;
              if (typeof media['mime_type'] === 'string') inbound.mime = media['mime_type'] as string;
              const duration = media['duration'];
              if (typeof duration === 'number' && Number.isFinite(duration)) {
                inbound.duration = duration;
              } else if (typeof duration === 'string' && duration.trim() !== '') {
                const parsed = Number(duration);
                if (Number.isFinite(parsed)) inbound.duration = parsed;
              }
              break;
            }
          }
          const contact =
            contacts.find(
              (c): c is Record<string, unknown> => isPlainObject(c) && c['wa_id'] === address
            ) ??
            (userId !== ''
              ? contacts.find(
                  (c): c is Record<string, unknown> => isPlainObject(c) && c['user_id'] === userId
                )
              : undefined);
          if (contact) {
            const profile = contact['profile'];
            if (isPlainObject(profile) && typeof profile['name'] === 'string') {
              inbound.name = cleanName(profile['name'] as string);
            }
          }
          out.push(inbound);
        }
      }
    }
    return out;
  } catch {
    skip('exception');
    return [];
  }
}

/** A delivery status callback for one outgoing message: Meta reports the
 *  131047 window failure here when the send call itself was accepted. */
export interface DeliveryStatus {
  id: string;
  status: string;
  recipient: string;
  errorCodes: number[];
}

/** Every delivery status in the payload, oldest first. Inbound `messages`
 *  are never included; malformed entries are skipped without logging. */
export function parseStatuses(payload: unknown): DeliveryStatus[] {
  const out: DeliveryStatus[] = [];
  try {
    if (!isPlainObject(payload)) return out;
    const entries = payload['entry'];
    if (!Array.isArray(entries)) return out;
    for (const entry of entries) {
      if (!isPlainObject(entry)) continue;
      const changes = entry['changes'];
      if (!Array.isArray(changes)) continue;
      for (const change of changes) {
        if (!isPlainObject(change)) continue;
        const value = change['value'];
        if (!isPlainObject(value)) continue;
        const statuses = value['statuses'];
        if (!Array.isArray(statuses)) continue;
        for (const item of statuses) {
          if (!isPlainObject(item)) continue;
          const id = item['id'];
          const status = item['status'];
          if (typeof id !== 'string' || !id) continue;
          if (typeof status !== 'string' || !status) continue;
          const recipientId = item['recipient_id'];
          const recipientUserId = item['recipient_user_id'];
          const recipient =
            typeof recipientId === 'string' && recipientId !== ''
              ? recipientId
              : typeof recipientUserId === 'string' && recipientUserId.trim() !== ''
                ? BSUID_PREFIX + recipientUserId
                : '';
          const errors = item['errors'];
          const errorCodes = Array.isArray(errors)
            ? errors
                .map((e) => (isPlainObject(e) ? e['code'] : undefined))
                .filter((c): c is number => typeof c === 'number' && Number.isFinite(c))
            : [];
          out.push({ id, status, recipient, errorCodes });
        }
      }
    }
    return out;
  } catch {
    return out;
  }
}

interface SendEnv {
  WA_ACCESS_TOKEN: string;
  WA_PHONE_NUMBER_ID: string;
}
export interface SendDetailed {
  ok: boolean;
  status?: number;
  errorCode?: number;
  messageId?: string;
}

interface MetaErrorPayload {
  error?: { code?: unknown; message?: unknown };
}

/** The same text send with the failure reason attached: Meta's error code
 *  (131047 when the 24-hour customer-service window is closed) and the HTTP
 *  status are parsed without throwing, so the caller decides what to keep. */
export async function sendTextDetailed(
  env: SendEnv,
  address: string,
  body: string
): Promise<SendDetailed> {
  const res = await fetch(`${GRAPH}/${env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      ...recipientField(address),
      type: 'text',
      text: { body },
    }),
  });
  if (res.ok) {
    try {
      const data = (await res.json()) as { messages?: Array<{ id?: unknown }> };
      const id = Array.isArray(data?.messages) ? data.messages[0]?.id : undefined;
      if (typeof id === 'string' && id) return { ok: true, status: res.status, messageId: id };
    } catch {
      /* a non-JSON ok body carries no message id */
    }
    return { ok: true, status: res.status };
  }
  let errorCode: number | undefined;
  let message: string | undefined;
  try {
    const data = (await res.json()) as MetaErrorPayload;
    if (typeof data?.error?.code === 'number') errorCode = data.error.code;
    if (typeof data?.error?.message === 'string') message = data.error.message;
  } catch {
    /* a non-JSON error body carries no code */
  }
  console.warn(
    JSON.stringify({
      event: 'wa_send_failed',
      status: res.status,
      errorCode: errorCode ?? null,
      message: message ?? null,
    })
  );
  return { ok: false, status: res.status, errorCode };
}

export async function sendText(env: SendEnv, address: string, body: string): Promise<boolean> {
  return (await sendTextDetailed(env, address, body)).ok;
}

/** Template fallback for a closed 24-hour window: a template carries no
 *  note content, it only wakes the operator so the queued notes flush on
 *  their next message. Resolves to false when the send fails. */
export async function sendTemplate(env: SendEnv, address: string, template: string): Promise<boolean> {
  try {
    const res = await fetch(`${GRAPH}/${env.WA_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        ...recipientField(address),
        type: 'template',
        template: { name: template, language: { code: 'es' } },
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Forward an image or document to a chat: upload the bytes, then send the
 *  returned media id. Resolves to false when the upload fails, carries no
 *  id, or the send fails. */
export async function sendMedia(
  env: SendEnv,
  address: string,
  kind: 'image' | 'document',
  bytes: Uint8Array,
  mime: string,
  filename: string,
  fetchFn: typeof fetch = fetch
): Promise<boolean> {
  try {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mime }), filename);
    form.append('messaging_product', 'whatsapp');
    const up = await fetchFn(`${GRAPH}/${env.WA_PHONE_NUMBER_ID}/media`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}` },
      body: form,
    });
    if (!up.ok) return false;
    const data = (await up.json()) as { id?: unknown };
    if (!data || typeof data.id !== 'string' || !data.id) return false;
    const media = kind === 'image' ? { id: data.id } : { id: data.id, filename };
    const res = await fetchFn(`${GRAPH}/${env.WA_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        ...recipientField(address),
        type: kind,
        [kind]: media,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function postRead(env: SendEnv, messageId: string, withTyping: boolean): Promise<boolean> {
  const body: Record<string, unknown> = {
    messaging_product: 'whatsapp',
    status: 'read',
    message_id: messageId,
  };
  if (withTyping) body.typing_indicator = { type: 'text' };
  const res = await fetch(`${GRAPH}/${env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return res.ok;
}

export async function markRead(env: SendEnv, messageId: string): Promise<boolean> {
  // The typing indicator rides on the read receipt when the Cloud API offers
  // it. When the API rejects the field, the plain receipt is retried so the
  // message is still marked as read and nothing changes for the client.
  try {
    if (await postRead(env, messageId, true)) return true;
  } catch {
    return false;
  }
  try {
    return await postRead(env, messageId, false);
  } catch {
    return false;
  }
}
