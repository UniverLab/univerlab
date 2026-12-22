/** @jest-environment node */
jest.mock(
  'cloudflare:workers',
  () => ({
    DurableObject: class {
      ctx: unknown;
      env: unknown;
      constructor(ctx: unknown, env: unknown) {
        this.ctx = ctx;
        this.env = env;
      }
    },
  }),
  { virtual: true }
);

import worker from '../src/index';

function registryNs(handler: (body: Record<string, unknown>) => unknown) {
  const seen: Record<string, unknown>[] = [];
  return {
    seen,
    ns: {
      idFromName: (name: string) => name,
      get: (_id: string) => ({
        fetch: async (req: Request) => {
          const body = (await req.json()) as Record<string, unknown>;
          seen.push(body);
          return Response.json(handler(body));
        },
      }),
    },
  };
}

const CTX = {} as ExecutionContext;

async function sign(body: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return 'sha256=' + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function webhook(body: string, signature: string | null, env: unknown) {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => {
      pending.push(p);
    },
  } as unknown as ExecutionContext;
  return worker
    .fetch(
      new Request('https://agent/webhook', {
        method: 'POST',
        headers: signature === null ? {} : { 'x-hub-signature-256': signature },
        body,
      }),
      env as never,
      ctx
    )
    .then(async (res) => {
      await Promise.all(pending);
      return res;
    });
}

function doNs(method: 'command' | 'receive') {
  return {
    idFromName: (name: string) => name,
    get: (_id: string) => ({
      [method]: async () => {},
    }),
  };
}

test('POST /webhook logs a warning before the 401 and the 400', async () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const env = { WA_APP_SECRET: 's3cr3t', REGISTRY: doNs('command'), CONVERSATION: doNs('receive') };
    const badSig = await webhook('{"a":1}', await sign('{"a":2}', 's3cr3t'), env);
    expect(badSig.status).toBe(401);
    expect(warn).toHaveBeenCalledWith('{"event":"wa_webhook_bad_signature"}');

    warn.mockClear();
    const body = '{not json';
    const badJson = await webhook(body, await sign(body, 's3cr3t'), env);
    expect(badJson.status).toBe(400);
    expect(warn).toHaveBeenCalledWith('{"event":"wa_webhook_bad_json"}');
  } finally {
    warn.mockRestore();
  }
});

test('POST /webhook logs the route of each inbound message', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const env = {
      WA_APP_SECRET: 's3cr3t',
      OPERATOR_PHONE: '+57 300 111 2233',
      REGISTRY: doNs('command'),
      CONVERSATION: doNs('receive'),
    };
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  { id: 'w1', from: '573001112233', timestamp: '1', type: 'text', text: { body: 'hi' } },
                  { id: 'w2', from: '15551234567', timestamp: '2', type: 'text', text: { body: 'hola' } },
                ],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);
    const res = await webhook(body, await sign(body, 's3cr3t'), env);
    expect(res.status).toBe(200);
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      '{"event":"wa_inbound","route":"operator","id_kind":"phone"}',
      '{"event":"wa_inbound","route":"client","id_kind":"phone"}',
    ]);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
    warn.mockRestore();
  }
});

test('a BSUID-only message routes to its u: conversation and logs bsuid', async () => {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const names: string[] = [];
    const received: Record<string, unknown>[] = [];
    const conv = {
      idFromName: (name: string) => {
        names.push(name);
        return name;
      },
      get: (_id: string) => ({
        receive: async (m: Record<string, unknown>) => {
          received.push(m);
        },
      }),
    };
    const env = {
      WA_APP_SECRET: 's3cr3t',
      OPERATOR_PHONE: '573001112233',
      REGISTRY: doNs('command'),
      CONVERSATION: conv,
    };
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [{ user_id: 'US.123', profile: { name: 'Ada' } }],
                messages: [
                  { id: 'w1', from: '573001112233', timestamp: '1', type: 'text', text: { body: 'hi' } },
                  {
                    id: 'w2',
                    from_user_id: 'US.123',
                    timestamp: '2',
                    type: 'text',
                    text: { body: 'hola' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);
    const res = await webhook(body, await sign(body, 's3cr3t'), env);
    expect(res.status).toBe(200);
    expect(names).toEqual(['u:US.123']);
    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ id: 'w2', from: 'u:US.123', name: 'Ada' });
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      '{"event":"wa_inbound","route":"operator","id_kind":"phone"}',
      '{"event":"wa_inbound","route":"client","id_kind":"bsuid"}',
    ]);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
    warn.mockRestore();
  }
});

function notify(body: unknown, env: unknown) {
  return worker.fetch(
    new Request('https://agent/internal/booking-notify', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    env as never,
    CTX
  );
}

test('the health check answers without touching the registry', async () => {
  const reg = registryNs(() => ({ ok: true }));
  const res = await worker.fetch(
    new Request('https://agent/health'),
    { REGISTRY: reg.ns } as never,
    CTX
  );
  expect(res.status).toBe(200);
  expect(reg.seen).toHaveLength(0);
});

test('the notify door forwards digest queries to the operator registry', async () => {
  const reg = registryNs((body) => (body.action === 'bookingDigestSent' ? { sent: true } : { ok: false }));
  const res = await notify({ type: 'digestSent', dateKey: '2026-11-09' }, { REGISTRY: reg.ns });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ sent: true });
  expect(reg.seen).toEqual([{ action: 'bookingDigestSent', dateKey: '2026-11-09' }]);
});

test('the notify door forwards the digest and operator notes', async () => {
  const reg = registryNs(() => ({ sent: true, ok: true }));
  const digest = await notify({ type: 'digest', dateKey: '2026-11-09', text: 'Agenda de hoy (1):\n07:00 · X' }, { REGISTRY: reg.ns });
  expect(digest.status).toBe(200);
  const note = await notify({ type: 'note', name: 'ana', text: 'Cita agendada · 07:00' }, { REGISTRY: reg.ns });
  expect(note.status).toBe(200);
  expect(reg.seen).toEqual([
    { action: 'bookingDigest', dateKey: '2026-11-09', text: 'Agenda de hoy (1):\n07:00 · X' },
    { action: 'note', name: 'ana', text: 'Cita agendada · 07:00', tag: 'CITA', priority: 'normal' },
  ]);
});

test('an operator 131047 status reaches deliveryStatus, a client one does not', async () => {
  const delivered: unknown[] = [];
  const registry = {
    idFromName: (name: string) => name,
    get: (_id: string) => ({
      deliveryStatus: async (s: unknown) => {
        delivered.push(s);
      },
    }),
  };
  const env = {
    WA_APP_SECRET: 's3cr3t',
    OPERATOR_PHONE: '+1 555-123-4567',
    REGISTRY: registry,
    CONVERSATION: doNs('receive'),
  };
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [
                {
                  id: 'wamid.op1',
                  status: 'failed',
                  recipient_id: '15551234567',
                  errors: [{ code: 131047 }],
                },
                {
                  id: 'wamid.cl1',
                  status: 'failed',
                  recipient_id: '19998887777',
                  errors: [{ code: 131047 }],
                },
                { id: 'wamid.ok', status: 'sent', recipient_id: '15551234567' },
                {
                  id: 'wamid.other',
                  status: 'failed',
                  recipient_id: '15551234567',
                  errors: [{ code: 1 }],
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const body = JSON.stringify(payload);
  const res = await webhook(body, await sign(body, 's3cr3t'), env);
  expect(res.status).toBe(200);
  expect(delivered).toEqual([
    { id: 'wamid.op1', status: 'failed', recipient: '15551234567', errorCodes: [131047] },
  ]);
});

test('the notify door refuses forged shapes and needs its registry', async () => {
  const reg = registryNs(() => ({ ok: true }));
  const env = { REGISTRY: reg.ns };
  for (const bad of [
    '{nope',
    { type: 'note', name: '', text: 'x' },
    { type: 'note', name: 'ana', text: '' },
    { type: 'note', name: 'ana', text: 'x'.repeat(2001) },
    { type: 'digestSent', dateKey: 'tomorrow' },
    { type: 'digest', dateKey: '2026-11-09', text: 5 },
    { type: 'other', dateKey: '2026-11-09' },
  ]) {
    const res = await notify(bad, env);
    expect(res.status).toBe(400);
  }
  expect(reg.seen).toHaveLength(0);
  const missing = await notify({ type: 'note', name: 'ana', text: 'x' }, {});
  expect(missing.status).toBe(400);
});

test('GET /internal/contacts answers 401 without the contacts secret', async () => {
  const reg = registryNs(() => ({ ok: true }));
  const env = { WA_CONTACTS_SECRET: 's3cret', REGISTRY: reg.ns };
  const missing = await worker.fetch(new Request('https://agent/internal/contacts'), env as never, CTX);
  expect(missing.status).toBe(401);
  const wrong = await worker.fetch(
    new Request('https://agent/internal/contacts', { headers: { Authorization: 'Bearer wrong' } }),
    env as never,
    CTX
  );
  expect(wrong.status).toBe(401);
  expect(reg.seen).toHaveLength(0);
});

test('GET /internal/contacts forwards filters to the operator registry', async () => {
  const reg = registryNs(() => ({ ok: true, contacts: [], nextCursor: null }));
  const env = { WA_CONTACTS_SECRET: 's3cret', REGISTRY: reg.ns };
  const res = await worker.fetch(
    new Request('https://agent/internal/contacts?permission=granted&stage=handoff&limit=10', {
      headers: { Authorization: 'Bearer s3cret' },
    }),
    env as never,
    CTX
  );
  expect(res.status).toBe(200);
  expect(reg.seen).toEqual([{ action: 'contactsList', permission: 'granted', stage: 'handoff', limit: '10' }]);
  expect(await res.json()).toEqual({ ok: true, contacts: [], nextCursor: null });
});

test('POST /internal/contacts/trail carries the phone in the body, never the URL', async () => {
  const reg = registryNs(() => ({ ok: true, contact: {}, events: [] }));
  const env = { WA_CONTACTS_SECRET: 's3cret', REGISTRY: reg.ns };
  const auth = { Authorization: 'Bearer s3cret', 'Content-Type': 'application/json' };
  const res = await worker.fetch(
    new Request('https://agent/internal/contacts/trail', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ phone: '573001112222' }),
    }),
    env as never,
    CTX
  );
  expect(res.status).toBe(200);
  expect(reg.seen).toEqual([{ action: 'contactTrail', phone: '573001112222' }]);
  const bad = await worker.fetch(
    new Request('https://agent/internal/contacts/trail', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ phone: '' }),
    }),
    env as never,
    CTX
  );
  expect(bad.status).toBe(400);
});
