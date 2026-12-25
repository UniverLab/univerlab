/**
 * `/.well-known/search` — the site search for agents (Search for Agents
 * convention). GET and HEAD take `q` (and optional `lang`) in the query string;
 * QUERY takes the same as a `text/plain` body or a `{"q": "..."}` JSON body.
 * The answer is Markdown, best first, and the ranking lives in
 * `src/lib/search-index.ts` — the same code the `search_site` tool runs.
 *
 * Reads the static index under `/search-index/` through `env.ASSETS`; it never
 * parses the whole index (see that module). No queries are logged.
 */
import { answerSearch, createReader } from '../../src/lib/search-index';

export interface SearchEnv {
  ASSETS: { fetch: (input: string | Request) => Promise<Response> };
}

const ALLOW = 'GET, HEAD, QUERY, OPTIONS';

const HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': ALLOW,
  'Access-Control-Allow-Headers': 'content-type, accept',
  'Accept-Query': '"text/plain", "application/json"',
};

/** A query is at most 200 characters: a larger body is not read. */
const MAX_BODY = 4096;

/** The query and language of a QUERY request body; anything unreadable is an empty query. */
async function queryBody(request: Request): Promise<{ q: unknown; lang: unknown }> {
  const length = Number(request.headers.get('Content-Length') ?? '0');
  if (!(length <= MAX_BODY)) return { q: '', lang: undefined };
  const text = (await request.text()).slice(0, MAX_BODY);
  if (/application\/json/i.test(request.headers.get('Content-Type') ?? '')) {
    try {
      const body = JSON.parse(text) as { q?: unknown; lang?: unknown } | null;
      return { q: body?.q, lang: body?.lang };
    } catch {
      return { q: '', lang: undefined };
    }
  }
  return { q: text, lang: undefined };
}

export async function onRequest(context: { request: Request; env: SearchEnv }): Promise<Response> {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...HEADERS, Allow: ALLOW } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'QUERY') {
    return new Response(null, { status: 405, headers: { ...HEADERS, Allow: ALLOW } });
  }

  const url = new URL(request.url);
  let input: { q: unknown; lang: unknown } = {
    q: url.searchParams.get('q') ?? '',
    lang: url.searchParams.get('lang') ?? undefined,
  };
  if (request.method === 'QUERY') {
    const body = await queryBody(request);
    input = { q: body.q, lang: body.lang ?? input.lang };
  }

  const reader = createReader((path) => env.ASSETS.fetch(new URL(path, request.url).href));
  const answer = await answerSearch(input, reader);

  const headers: Record<string, string> = {
    ...HEADERS,
    'Content-Type': 'text/markdown; charset=utf-8',
    'Cache-Control': answer.status === 200 ? 'public, max-age=300' : 'no-store',
  };
  if (answer.status === 503) headers['Retry-After'] = '60';
  return new Response(request.method === 'HEAD' ? null : answer.body, { status: answer.status, headers });
}
