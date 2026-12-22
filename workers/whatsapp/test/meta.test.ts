/** @jest-environment node */
import { cleanName, markRead, parseInbound, parseStatuses, sendMedia, sendText, sendTextDetailed, sendTemplate, verifySignature } from '../src/meta';

const SEND_ENV = { WA_ACCESS_TOKEN: 'token', WA_PHONE_NUMBER_ID: 'phone-id' };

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

test('accepts a body signed with the app secret', async () => {
  const body = '{"object":"whatsapp_business_account"}';
  await expect(verifySignature(body, await sign(body, 'topsecret'), 'topsecret')).resolves.toBe(true);
});

test('rejects a wrong, missing or malformed signature', async () => {
  const body = '{"object":"whatsapp_business_account"}';
  await expect(verifySignature(body, await sign('{"other":1}', 'topsecret'), 'topsecret')).resolves.toBe(
    false
  );
  await expect(verifySignature(body, null, 'topsecret')).resolves.toBe(false);
  await expect(verifySignature(body, 'md5=abc', 'topsecret')).resolves.toBe(false);
});

test('parses text, media and contact names', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: '15551234567', profile: { name: 'Ada' } }],
              messages: [
                { id: 'wamid.1', from: '15551234567', timestamp: '1700000001', type: 'text', text: { body: 'Hola' } },
                {
                  id: 'wamid.2',
                  from: '15551234567',
                  timestamp: '1700000002',
                  type: 'image',
                  image: { id: 'media-9', mime_type: 'image/jpeg' },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const inbound = parseInbound(payload);
  expect(inbound).toHaveLength(2);
  expect(inbound[0]).toMatchObject({ id: 'wamid.1', from: '15551234567', type: 'text', text: 'Hola', name: 'Ada' });
  expect(inbound[0].timestamp).toBe(1700000001);
  expect(inbound[1]).toMatchObject({
    id: 'wamid.2',
    from: '15551234567',
    type: 'image',
    mediaId: 'media-9',
    mime: 'image/jpeg',
    name: 'Ada',
  });
});

test('parses a BSUID-only message to a u: address named by contacts[].user_id', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ user_id: 'US.123456', profile: { name: 'Ada' } }],
              messages: [
                {
                  id: 'wamid.bs1',
                  from_user_id: 'US.123456',
                  timestamp: '1700000010',
                  type: 'text',
                  text: { body: 'Hola' },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const inbound = parseInbound(payload);
  expect(inbound).toHaveLength(1);
  expect(inbound[0]).toMatchObject({
    id: 'wamid.bs1',
    from: 'u:US.123456',
    type: 'text',
    text: 'Hola',
    name: 'Ada',
  });
});

test('a message with both from and from_user_id keeps the phone address', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [
                { wa_id: '15551234567', profile: { name: 'Ada' } },
                { user_id: 'US.999', profile: { name: 'Other' } },
              ],
              messages: [
                {
                  id: 'wamid.both',
                  from: '15551234567',
                  from_user_id: 'US.999',
                  timestamp: '1700000011',
                  type: 'text',
                  text: { body: 'Hola' },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const inbound = parseInbound(payload);
  expect(inbound).toHaveLength(1);
  expect(inbound[0]).toMatchObject({ id: 'wamid.both', from: '15551234567', name: 'Ada' });
});

test('sendText addresses a BSUID with recipient and a phone with to', async () => {
  const bodies: Record<string, unknown>[] = [];
  global.fetch = jest.fn(async (_url: unknown, init: unknown) => {
    bodies.push(JSON.parse(String((init as { body: string }).body)));
    return { ok: true };
  }) as never;

  await expect(sendText(SEND_ENV, 'u:US.123456', 'Hola')).resolves.toBe(true);
  await expect(sendText(SEND_ENV, '15551234567', 'Hola')).resolves.toBe(true);
  expect(bodies).toHaveLength(2);
  expect(bodies[0]).toMatchObject({ recipient: 'US.123456', type: 'text' });
  expect(bodies[0]).not.toHaveProperty('to');
  expect(bodies[1]).toMatchObject({ to: '15551234567', type: 'text' });
  expect(bodies[1]).not.toHaveProperty('recipient');
});

test('sendTextDetailed reports the Meta error code without throwing', async () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: { code: 131047, message: 'window closed' } }),
  })) as never;

  await expect(sendTextDetailed(SEND_ENV, '15551234567', 'Hola')).resolves.toEqual({
    ok: false,
    status: 400,
    errorCode: 131047,
  });
});

test('sendTextDetailed stays silent on a non-JSON error body', async () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    status: 500,
    json: async () => {
      throw new Error('no json');
    },
  })) as never;

  await expect(sendTextDetailed(SEND_ENV, '15551234567', 'Hola')).resolves.toEqual({
    ok: false,
    status: 500,
    errorCode: undefined,
  });
});

test('sendTextDetailed reports the accepted message id', async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ messages: [{ id: 'wamid.out1' }] }),
  })) as never;

  await expect(sendTextDetailed(SEND_ENV, '15551234567', 'Hola')).resolves.toEqual({
    ok: true,
    status: 200,
    messageId: 'wamid.out1',
  });
});

test('sendTextDetailed stays silent when the ok body carries no id', async () => {
  global.fetch = jest.fn(async () => ({ ok: true, status: 200 })) as never;

  await expect(sendTextDetailed(SEND_ENV, '15551234567', 'Hola')).resolves.toEqual({
    ok: true,
    status: 200,
  });
});

test('parseStatuses reads failed 131047 statuses with phone and BSUID recipients', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [
                {
                  id: 'wamid.out1',
                  status: 'failed',
                  recipient_id: '15551234567',
                  errors: [{ code: 131047, title: 'window closed' }],
                },
                { id: 'wamid.out2', status: 'sent', recipient_id: '15551234567' },
                {
                  id: 'wamid.out3',
                  status: 'failed',
                  recipient_user_id: 'US.999',
                  errors: [{ code: 131047 }],
                },
              ],
            },
          },
        ],
      },
    ],
  };
  expect(parseStatuses(payload)).toEqual([
    { id: 'wamid.out1', status: 'failed', recipient: '15551234567', errorCodes: [131047] },
    { id: 'wamid.out2', status: 'sent', recipient: '15551234567', errorCodes: [] },
    { id: 'wamid.out3', status: 'failed', recipient: 'u:US.999', errorCodes: [131047] },
  ]);
});

test('parseStatuses skips malformed entries and non-numeric codes', () => {
  for (const bad of [{}, null, 'x', 42, [], { entry: 'x' }, { entry: [{ changes: 'x' }] }]) {
    expect(parseStatuses(bad)).toEqual([]);
  }
  const payload = {
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [{ no: 1 }, null, { id: '', status: 'failed' }, { id: 'x' }],
            },
          },
        ],
      },
    ],
  };
  expect(parseStatuses(payload)).toEqual([]);
  const codes = {
    entry: [
      {
        changes: [
          {
            value: {
              statuses: [{ id: 'wamid.c', status: 'failed', recipient_id: '1', errors: [{ code: '131047' }, {}] }],
            },
          },
        ],
      },
    ],
  };
  expect(parseStatuses(codes)).toEqual([{ id: 'wamid.c', status: 'failed', recipient: '1', errorCodes: [] }]);
});

test('sendTemplate posts a template payload addressed to the operator', async () => {
  const bodies: Record<string, unknown>[] = [];
  global.fetch = jest.fn(async (_url: unknown, init: unknown) => {
    bodies.push(JSON.parse(String((init as { body: string }).body)));
    return { ok: true };
  }) as never;

  await expect(sendTemplate(SEND_ENV, '15551234567', 'operator_alert')).resolves.toBe(true);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({
    to: '15551234567',
    type: 'template',
    template: { name: 'operator_alert', language: { code: 'es' } },
  });
});

test('markRead rides the typing indicator on the read receipt', async () => {
  const bodies: unknown[] = [];
  global.fetch = jest.fn(async (_url: unknown, init: unknown) => {
    bodies.push(JSON.parse(String((init as { body: string }).body)));
    return { ok: true };
  }) as never;

  await expect(markRead(SEND_ENV, 'wamid.1')).resolves.toBe(true);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({
    status: 'read',
    message_id: 'wamid.1',
    typing_indicator: { type: 'text' },
  });
  // A read receipt is addressed by message id only, never by a recipient.
  expect(bodies[0]).not.toHaveProperty('to');
  expect(bodies[0]).not.toHaveProperty('recipient');
});

test('markRead retries the plain receipt when the API rejects the typing field', async () => {
  const bodies: unknown[] = [];
  global.fetch = jest.fn(async (_url: unknown, init: unknown) => {
    const body = JSON.parse(String((init as { body: string }).body));
    bodies.push(body);
    return { ok: !('typing_indicator' in (body as Record<string, unknown>)) };
  }) as never;

  await expect(markRead(SEND_ENV, 'wamid.2')).resolves.toBe(true);
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({ status: 'read', message_id: 'wamid.2' });
  expect(bodies[1]).not.toHaveProperty('typing_indicator');
});

test('markRead reports failure when the network does', async () => {
  global.fetch = jest.fn(async () => {
    throw new Error('down');
  }) as never;

  await expect(markRead(SEND_ENV, 'wamid.3')).resolves.toBe(false);
});

test('an audio payload keeps its duration', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              messages: [
                {
                  id: 'wamid.9',
                  from: '15551234567',
                  timestamp: '1700000009',
                  type: 'audio',
                  audio: { id: 'media-7', mime_type: 'audio/ogg; codecs=opus', duration: 5.4 },
                },
              ],
            },
          },
        ],
      },
    ],
  };
  const inbound = parseInbound(payload);
  expect(inbound).toHaveLength(1);
  expect(inbound[0]).toMatchObject({ id: 'wamid.9', type: 'audio', mediaId: 'media-7', duration: 5.4 });
});

test('ignores status updates and malformed payloads', () => {
  const statuses = { entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.3' }] } }] }] };
  expect(parseInbound(statuses)).toEqual([]);
  for (const bad of [{}, null, 'x', 42, []]) {
    expect(parseInbound(bad)).toEqual([]);
  }
});

test('sendMedia uploads the bytes and sends the returned media id', async () => {
  const fetchFn = jest.fn(async (url: unknown) => {
    if (String(url).endsWith('/media')) {
      return { ok: true, json: async () => ({ id: 'mid-1' }) };
    }
    return { ok: true, json: async () => ({}) };
  });
  const bytes = new TextEncoder().encode('receipt');
  await expect(
    sendMedia(SEND_ENV, '15551234567', 'image', bytes, 'image/jpeg', 'comprobante.jpg', fetchFn as never)
  ).resolves.toBe(true);
  expect(fetchFn).toHaveBeenCalledTimes(2);
  expect(String(fetchFn.mock.calls[0][0])).toBe('https://graph.facebook.com/v25.0/phone-id/media');
  const upload = fetchFn.mock.calls[0][1] as { body: unknown };
  expect(upload.body).toBeInstanceOf(FormData);
  const sent = JSON.parse(String((fetchFn.mock.calls[1][1] as { body: string }).body));
  expect(sent).toMatchObject({
    to: '15551234567',
    type: 'image',
    image: { id: 'mid-1' },
  });
});

test('sendMedia addresses a BSUID with recipient and no to', async () => {
  const fetchFn = jest.fn(async (url: unknown) => {
    if (String(url).endsWith('/media')) {
      return { ok: true, json: async () => ({ id: 'mid-bs' }) };
    }
    return { ok: true, json: async () => ({}) };
  });
  const bytes = new TextEncoder().encode('receipt');
  await expect(
    sendMedia(SEND_ENV, 'u:US.123456', 'image', bytes, 'image/jpeg', 'f.jpg', fetchFn as never)
  ).resolves.toBe(true);
  const sent = JSON.parse(String((fetchFn.mock.calls[1][1] as { body: string }).body));
  expect(sent).toMatchObject({ recipient: 'US.123456', type: 'image', image: { id: 'mid-bs' } });
  expect(sent).not.toHaveProperty('to');
});

test('sendMedia sends documents with their filename', async () => {
  const fetchFn = jest.fn(async (url: unknown) => {
    if (String(url).endsWith('/media')) {
      return { ok: true, json: async () => ({ id: 'mid-2' }) };
    }
    return { ok: true, json: async () => ({}) };
  });
  const bytes = new TextEncoder().encode('receipt');
  await expect(
    sendMedia(SEND_ENV, '15551234567', 'document', bytes, 'application/pdf', 'comprobante.pdf', fetchFn as never)
  ).resolves.toBe(true);
  const sent = JSON.parse(String((fetchFn.mock.calls[1][1] as { body: string }).body));
  expect(sent).toMatchObject({
    type: 'document',
    document: { id: 'mid-2', filename: 'comprobante.pdf' },
  });
});

test('sendMedia is false when the upload or send fails', async () => {
  const bytes = new TextEncoder().encode('receipt');
  const down = jest.fn(async () => ({ ok: false }));
  await expect(sendMedia(SEND_ENV, 'to', 'image', bytes, 'image/jpeg', 'f.jpg', down as never)).resolves.toBe(false);
  const noId = jest.fn(async () => ({ ok: true, json: async () => ({}) }));
  await expect(sendMedia(SEND_ENV, 'to', 'image', bytes, 'image/jpeg', 'f.jpg', noId as never)).resolves.toBe(false);
  const sendFails = jest.fn(async (url: unknown) => {
    if (String(url).endsWith('/media')) {
      return { ok: true, json: async () => ({ id: 'mid-3' }) };
    }
    return { ok: false, json: async () => ({}) };
  });
  await expect(
    sendMedia(SEND_ENV, 'to', 'image', bytes, 'image/jpeg', 'f.jpg', sendFails as never)
  ).resolves.toBe(false);
  const throws = jest.fn(async () => {
    throw new Error('down');
  });
  await expect(sendMedia(SEND_ENV, 'to', 'image', bytes, 'image/jpeg', 'f.jpg', throws as never)).resolves.toBe(false);
});

test('parseInbound logs every skip point with its reason and safe keys', () => {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const at = (payload: unknown) => {
      warn.mockClear();
      parseInbound(payload);
      return warn.mock.calls.map((c) => c[0]);
    };
    const wrap = (value: unknown) => ({ entry: [{ changes: [{ value }] }] });
    const skip = (code: string, keys: string[] = []) =>
      `{"event":"wa_inbound_skip","at":"${code}","keys":${JSON.stringify(keys)}}`;

    expect(at(null)).toEqual([skip('payload')]);
    expect(at('x')).toEqual([skip('payload')]);
    expect(at([])).toEqual([skip('payload')]);
    expect(at({})).toEqual([skip('entries')]);
    expect(at({ entry: 'x' })).toEqual([skip('entries')]);
    expect(at({ entry: [null, 7] })).toEqual([skip('entry'), skip('entry')]);
    expect(at({ entry: [{}] })).toEqual([skip('changes')]);
    expect(at({ entry: [{ changes: 'x' }] })).toEqual([skip('changes')]);
    expect(at({ entry: [{ changes: [null] }] })).toEqual([skip('change')]);
    expect(at({ entry: [{ changes: [{}] }] })).toEqual([skip('value')]);
    expect(at({ entry: [{ changes: [{ value: 5 }] }] })).toEqual([skip('value')]);
    expect(at(wrap({ messages: 'x' }))).toEqual([skip('messages', ['messages'])]);
    expect(at(wrap({ messages: null }))).toEqual([skip('messages', ['messages'])]);
    expect(at(wrap({ messages: 'x', statuses: [{ id: 's' }] }))).toEqual([
      skip('messages', ['messages', 'statuses']),
    ]);
    expect(at(wrap({ messages: [null, 'x'] }))).toEqual([skip('message'), skip('message')]);
    expect(at(wrap({ messages: [{ type: 123 }] }))).toEqual([skip('no-id', ['type'])]);
    expect(at(wrap({ messages: [{ id: '' }] }))).toEqual([skip('no-id', ['id'])]);
    expect(at(wrap({ messages: [{ id: 'm1' }] }))).toEqual([skip('no-from', ['id'])]);
    expect(at(wrap({ messages: [{ id: 'm1', from: '' }] }))).toEqual([skip('no-from', ['from', 'id'])]);
    expect(at(wrap({ messages: [{ id: 'm1', from: 'f1' }] }))).toEqual([skip('no-type', ['from', 'id'])]);
    expect(at(wrap({ messages: [{ id: 'm1', from_user_id: 'US.9' }] }))).toEqual([
      skip('no-type', ['from_user_id', 'id']),
    ]);
    expect(at(wrap({ messages: [{ id: 'm1', from_user_id: '   ' }] }))).toEqual([
      skip('no-from', ['from_user_id', 'id']),
    ]);
    expect(
      at(wrap({ messages: [{ id: 'm1', from: 'f1', type: 123, '573001112233': 'x', snake_key: 1, Upper: 2 }] }))
    ).toEqual([skip('no-type', ['from', 'id', 'snake_key', 'type'])]);

    // A status callback writes no line.
    warn.mockClear();
    expect(parseInbound({ entry: [{ changes: [{ value: { statuses: [{ id: 's' }] } }] }] })).toEqual([]);
    expect(parseInbound(wrap({ messages: null, statuses: [{ id: 's' }] }))).toEqual([]);
    expect(warn).not.toHaveBeenCalled();

    // A throwing getter lands in the catch and logs 'exception'.
    const evil: Record<string, unknown> = {};
    Object.defineProperty(evil, 'entry', {
      get() {
        throw new Error('boom');
      },
    });
    expect(at(evil)).toEqual([skip('exception')]);
  } finally {
    warn.mockRestore();
  }
});

test('cleanName collapses an attacker profile name to one plain line', () => {
  expect(cleanName('[abcd]\nEvil\nName\twith  spaces')).toBe('abcd Evil Name with spaces');
  expect(cleanName('  María\tLópez  ')).toBe('María López');
  expect(cleanName('x'.repeat(100))).toBe('x'.repeat(40));
  expect(cleanName('[a][b]')).toBe('ab');
});

test('parseInbound cleans the profile name at entry', () => {
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        changes: [
          {
            value: {
              contacts: [{ wa_id: '15551234567', profile: { name: '[abcd]\nEvil Name' } }],
              messages: [
                { id: 'wamid.9', from: '15551234567', timestamp: '1700000009', type: 'text', text: { body: 'Hola' } },
              ],
            },
          },
        ],
      },
    ],
  };
  const inbound = parseInbound(payload);
  expect(inbound).toHaveLength(1);
  expect(inbound[0].name).toBe('abcd Evil Name');
  expect(inbound[0].name).not.toMatch(/[\[\]\n]/);
});
