/** @jest-environment node */
import { sendOperatorEmail } from '../src/operator-mail';

const ENV = { RESEND_API_KEY: 're_key', OPERATOR_EMAIL: 'jefe@univerlab.org' };
const NOTE = { name: 'ana', tag: 'MENSAJE', text: 'hola' };

function okFetch(status = 200) {
  return jest.fn(async () => new Response('{}', { status }));
}

function failFetch(status = 500) {
  return jest.fn(async () => new Response('{}', { status }));
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

test('a sent email posts the note to Resend from the alerts address', async () => {
  const fetchImpl = okFetch();

  expect(await sendOperatorEmail(ENV, NOTE, fetchImpl as never)).toBe(true);

  expect(fetchImpl).toHaveBeenCalledTimes(1);
  const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
  expect(url).toBe('https://api.resend.com/emails');
  expect(init.method).toBe('POST');
  expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_key');
  const payload = JSON.parse(init.body as string) as Record<string, unknown>;
  expect(payload).toEqual({
    from: 'UniverLab <avisos@univerlab.org>',
    to: ['jefe@univerlab.org'],
    subject: 'UniverLab · [ana] MENSAJE',
    text: 'hola',
  });
});

test('a sent email logs only the event, never the address or the note', async () => {
  await sendOperatorEmail(ENV, NOTE, okFetch() as never);

  expect(console.log).toHaveBeenCalledTimes(1);
  const line = String((console.log as jest.Mock).mock.calls[0][0]);
  expect(JSON.parse(line)).toEqual({ event: 'wa_operator_email_sent' });
  expect(line).not.toContain('jefe@');
  expect(line).not.toContain('hola');
});

test('a refused email logs the status only and resolves false', async () => {
  const fetchImpl = failFetch(500);

  expect(await sendOperatorEmail(ENV, NOTE, fetchImpl as never)).toBe(false);

  expect(console.warn).toHaveBeenCalledTimes(1);
  const line = String((console.warn as jest.Mock).mock.calls[0][0]);
  expect(JSON.parse(line)).toEqual({ event: 'wa_operator_email_failed', status: 500 });
  expect(line).not.toContain('jefe@');
  expect(line).not.toContain('hola');
});

test('a thrown fetch logs a null status and resolves false', async () => {
  const fetchImpl = jest.fn(async () => {
    throw new Error('down');
  });

  expect(await sendOperatorEmail(ENV, NOTE, fetchImpl as never)).toBe(false);

  const line = String((console.warn as jest.Mock).mock.calls[0][0]);
  expect(JSON.parse(line)).toEqual({ event: 'wa_operator_email_failed', status: null });
});

test('without a key or an address no email is attempted and nothing is logged', async () => {
  const fetchImpl = okFetch();

  for (const env of [{}, { RESEND_API_KEY: 're_key' }, { OPERATOR_EMAIL: 'jefe@univerlab.org' }, { RESEND_API_KEY: '  ', OPERATOR_EMAIL: 'jefe@univerlab.org' }]) {
    (fetchImpl as jest.Mock).mockClear();
    (console.warn as jest.Mock).mockClear();
    (console.log as jest.Mock).mockClear();
    expect(await sendOperatorEmail(env, NOTE, fetchImpl as never)).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  }
  expect(console.log).not.toHaveBeenCalled();
  expect(console.warn).not.toHaveBeenCalled();
});
