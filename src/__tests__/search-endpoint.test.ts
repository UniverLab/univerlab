/**
 * `/.well-known/search` (functions/.well-known/search.ts): methods, headers and
 * the answers, against an index served the way the build writes it.
 *
 * @jest-environment node
 */
import { onRequest } from '../../functions/.well-known/search';
import { buildIndex, serializeIndex, type BuildPage } from '../../src/lib/search-index';

const PAGES: BuildPage[] = [
  {
    u: 'https://univerlab.org/letria/',
    t: 'Letria',
    l: 'en',
    sections: [{ h: 'Letria', a: '', x: 'A LaTeX workspace that compiles documents.' }],
  },
  {
    u: 'https://univerlab.org/es/letria/',
    t: 'Letria',
    l: 'es',
    sections: [{ h: 'Letria', a: '', x: 'Un espacio de trabajo para LaTeX.' }],
  },
];

const FILES = serializeIndex(buildIndex(PAGES));

/** An `env.ASSETS` that serves the index files, or nothing at all when `index` is false. */
function env(index = true) {
  return {
    ASSETS: {
      fetch: async (input: string | Request) => {
        const path = new URL(String(input)).pathname.replace(/^\/search-index\//, '');
        if (!index) return new Response('missing', { status: 404 });
        const body = FILES.get(path);
        return body === undefined ? new Response('missing', { status: 404 }) : new Response(body, { status: 200 });
      },
    },
  };
}

const call = (req: Request, e = env()) => onRequest({ request: req, env: e });
const get = (path: string, init?: RequestInit) => new Request(`https://univerlab.org${path}`, init);

describe('GET and HEAD', () => {
  it('answers 200 with Markdown, the Accept-Query header and the cache policy', async () => {
    const res = await call(get('/.well-known/search?q=latex'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(res.headers.get('Accept-Query')).toBe('"text/plain", "application/json"');
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = await res.text();
    expect(body.startsWith('# Search results')).toBe(true);
    // One language per page: the better of the two matches is listed.
    expect(body).toMatch(/\(https:\/\/univerlab\.org\/(es\/)?letria\/\) \((en|es)\)/);
  });

  it('keeps one language with lang', async () => {
    const body = await (await call(get('/.well-known/search?q=latex&lang=es'))).text();
    expect(body).toContain('(https://univerlab.org/es/letria/) (es)');
    expect(body).not.toContain('(en)');
  });

  it('ignores an unknown lang', async () => {
    const res = await call(get('/.well-known/search?q=latex&lang=fr'));
    expect(res.status).toBe(200);
  });

  it('answers HEAD with the same headers and no body', async () => {
    const res = await call(get('/.well-known/search?q=latex', { method: 'HEAD' }));
    expect(res.status).toBe(200);
    expect(res.headers.get('Accept-Query')).toBe('"text/plain", "application/json"');
    expect(await res.text()).toBe('');
  });

  it('answers 400 with a Markdown body that says how to ask, for an empty query', async () => {
    const res = await call(get('/.well-known/search'));
    expect(res.status).toBe(400);
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(await res.text()).toContain('?q=');
  });

  it('answers 503 with Retry-After when the index cannot be read', async () => {
    const res = await call(get('/.well-known/search?q=latex'), env(false));
    expect(res.status).toBe(503);
    expect(res.headers.get('Retry-After')).toBe('60');
    expect(res.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
  });

  it('cuts the query to 200 characters and leaves markup inert', async () => {
    const res = await call(get(`/.well-known/search?q=${encodeURIComponent('<img src=x onerror=1> ' + 'a'.repeat(300))}`));
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('<img');
  });
});

describe('QUERY', () => {
  it('takes a text/plain body', async () => {
    const res = await call(
      get('/.well-known/search', {
        method: 'QUERY',
        headers: { 'Content-Type': 'text/plain' },
        body: 'latex',
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Letria');
  });

  it('takes a JSON body with q and lang', async () => {
    const res = await call(
      get('/.well-known/search', {
        method: 'QUERY',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: 'latex', lang: 'es' }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('(es)');
  });

  it('answers 400 for a JSON body that is not JSON or has no q', async () => {
    for (const body of ['{nope', '{"x":1}']) {
      const res = await call(
        get('/.well-known/search', { method: 'QUERY', headers: { 'Content-Type': 'application/json' }, body }),
      );
      expect(res.status).toBe(400);
    }
  });

  it('does not read a body far larger than any query', async () => {
    const res = await call(
      get('/.well-known/search', {
        method: 'QUERY',
        headers: { 'Content-Type': 'text/plain', 'Content-Length': '5000' },
        body: 'latex '.repeat(1000),
      }),
    );
    expect(res.status).toBe(400);
  });

  it('answers 400 when the JSON q is not a string', async () => {
    const res = await call(
      get('/.well-known/search', {
        method: 'QUERY',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: { toString: 'latex' } }),
      }),
    );
    expect(res.status).toBe(400);
  });
});

describe('methods', () => {
  it('answers any other method 405 with Allow', async () => {
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      const res = await call(get('/.well-known/search?q=latex', { method }));
      expect(res.status).toBe(405);
      expect(res.headers.get('Allow')).toBe('GET, HEAD, QUERY, OPTIONS');
    }
  });

  it('answers OPTIONS 204 with the CORS headers, QUERY included', async () => {
    const res = await call(get('/.well-known/search', { method: 'OPTIONS' }));
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('QUERY');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
});
