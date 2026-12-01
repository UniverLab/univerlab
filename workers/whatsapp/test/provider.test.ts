/** @jest-environment node */
import { answer, FALLBACK } from '../src/brain';
import {
  chainRunner,
  DEFAULT_META_BASE_URL,
  DEFAULT_META_MAX_TOKENS,
  DEFAULT_META_MODEL,
  DEFAULT_MODEL_TIMEOUT_MS,
  metaBody,
  metaConfig,
  modelTimeoutMs,
  type FetchFn,
} from '../src/provider';

const INPUT = {
  response_format: { type: 'json_object' },
  max_tokens: 1200,
  messages: [{ role: 'system', content: 'hi' }],
};

function okFetch(text: string): jest.Mock {
  return jest.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: text } }] }), { status: 200 }));
}

function envWith(
  primary: (model: string, input: unknown) => Promise<unknown>,
  extra: Record<string, string> = {}
): { env: never; aiRun: jest.Mock; onFallback: jest.Mock } {
  const aiRun = jest.fn(primary);
  const onFallback = jest.fn();
  return { env: { AI: { run: aiRun }, META_API_KEY: 'test-key', ...extra } as never, aiRun, onFallback };
}

test('primary success resolves with no fallback call', async () => {
  const { env, aiRun, onFallback } = envWith(async () => ({
    choices: [{ message: { content: '{"reply":"ok"}' } }],
  }));
  const fetchFn = jest.fn(async () => new Response('{}', { status: 200 }));
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).resolves.toEqual({
    choices: [{ message: { content: '{"reply":"ok"}' } }],
  });
  expect(aiRun).toHaveBeenCalledTimes(1);
  expect(fetchFn).not.toHaveBeenCalled();
  expect(onFallback).not.toHaveBeenCalled();
});

test('primary throw runs the Meta fallback once', async () => {
  const { env, onFallback } = envWith(async () => {
    throw new Error('neurons exhausted');
  });
  const fetchFn = okFetch('{"reply":"ok"}');
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).resolves.toEqual({
    choices: [{ message: { content: '{"reply":"ok"}' } }],
  });
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onFallback).toHaveBeenCalledTimes(1);
  const [url, init] = fetchFn.mock.calls[0] as [string, RequestInit];
  expect(url).toBe(DEFAULT_META_BASE_URL);
  expect((init.headers as Record<string, string>).authorization).toBe('Bearer test-key');
  const body = JSON.parse(init.body as string) as Record<string, unknown>;
  expect(body).toEqual({
    model: DEFAULT_META_MODEL,
    max_tokens: DEFAULT_META_MAX_TOKENS,
    messages: INPUT.messages,
  });
  expect(body).not.toHaveProperty('response_format');
});

test('empty fallback content rejects and the answer is the fixed sentence', async () => {
  const { env, onFallback } = envWith(async () => {
    throw new Error('down');
  });
  const fetchFn = okFetch('');
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).rejects.toThrow();
  await expect(answer(chainRunner(env, onFallback, fetchFn as FetchFn), [], 'es')).resolves.toEqual({
    reply: FALLBACK.es,
    handoff: true,
    booking: false,
    service: '',
  });
});

test('both providers failing answers the fixed sentence', async () => {
  const { env, onFallback } = envWith(async () => {
    throw new Error('down');
  });
  const fetchFn = jest.fn(async () => new Response('nope', { status: 500 }));
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).rejects.toThrow();
  await expect(answer(chainRunner(env, onFallback, fetchFn as FetchFn), [], 'es')).resolves.toEqual({
    reply: FALLBACK.es,
    handoff: true,
    booking: false,
    service: '',
  });
  expect(onFallback).toHaveBeenCalled();
});

test('no key means no fetch and the primary error is rethrown', async () => {
  const aiRun = jest.fn(async () => {
    throw new Error('down');
  });
  const env = { AI: { run: aiRun } } as never;
  const onFallback = jest.fn();
  const fetchFn = jest.fn(async () => new Response('{}', { status: 200 }));
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).rejects.toThrow('down');
  expect(fetchFn).not.toHaveBeenCalled();
  expect(onFallback).not.toHaveBeenCalled();
});

test('a hanging primary times out into the fallback', async () => {
  const { env, onFallback } = envWith(() => new Promise<unknown>(() => {}), { MODEL_TIMEOUT_MS: '5' });
  const fetchFn = okFetch('{"reply":"ok"}');
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).resolves.toEqual({
    choices: [{ message: { content: '{"reply":"ok"}' } }],
  });
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('empty primary response (quota shape) runs the fallback', async () => {
  const { env, onFallback } = envWith(async () => ({ choices: [{ message: { content: '' } }] }));
  const fetchFn = okFetch('{"reply":"ok"}');
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).resolves.toEqual({
    choices: [{ message: { content: '{"reply":"ok"}' } }],
  });
  expect(fetchFn).toHaveBeenCalledTimes(1);
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('whitespace-only fallback content is treated as failure', async () => {
  const { env, onFallback } = envWith(async () => {
    throw new Error('down');
  });
  const fetchFn = okFetch('   \n  ');
  await expect(chainRunner(env, onFallback, fetchFn as FetchFn).run('@cf/x', INPUT)).rejects.toThrow();
  expect(onFallback).toHaveBeenCalledTimes(1);
});

test('metaConfig and timeout fall back per field', () => {
  expect(metaConfig({})).toEqual({
    model: DEFAULT_META_MODEL,
    baseUrl: DEFAULT_META_BASE_URL,
    maxTokens: DEFAULT_META_MAX_TOKENS,
    options: {},
  });
  expect(metaConfig({ META_MODEL_OPTIONS: 'nope' }).options).toEqual({});
  expect(metaConfig({ META_MAX_TOKENS: '100' }).maxTokens).toBe(DEFAULT_META_MAX_TOKENS);
  const custom = metaConfig({
    META_MODEL: 'other-model',
    META_BASE_URL: 'https://example.invalid/v1/chat/completions',
    META_MAX_TOKENS: '1024',
    META_MODEL_OPTIONS: '{"a":1}',
  });
  expect(custom).toEqual({
    model: 'other-model',
    baseUrl: 'https://example.invalid/v1/chat/completions',
    maxTokens: 1024,
    options: { a: 1 },
  });
  expect(modelTimeoutMs({})).toBe(DEFAULT_MODEL_TIMEOUT_MS);
  expect(modelTimeoutMs({ MODEL_TIMEOUT_MS: 'nope' })).toBe(DEFAULT_MODEL_TIMEOUT_MS);
  expect(modelTimeoutMs({ MODEL_TIMEOUT_MS: '5000' })).toBe(5000);
  const body = metaBody(metaConfig({}), { messages: INPUT.messages });
  expect(body.max_tokens).toBe(DEFAULT_META_MAX_TOKENS);
  expect(body).not.toHaveProperty('response_format');
  const stripped = metaBody(metaConfig({ META_MODEL_OPTIONS: '{"response_format":{"type":"json_object"},"temperature":0}' }), { messages: INPUT.messages });
  expect(stripped).not.toHaveProperty('response_format');
  expect(stripped.temperature).toBe(0);
});
