/**
 * Subdomain routing with root lockdown: the owner hub lives only on
 * `admin.univerlab.org` (plus loopback names for local dev). The admin host
 * gates every non-asset route on the owner's Access JWT, serves `/` as the
 * hub and `/robots.txt` as disallow-all, and 404s marketing routes; the
 * public root domain 404s every owner page and API without redirecting.
 *
 * @jest-environment node
 *
 * Node rather than jsdom: the middleware is exercised end to end and needs
 * `Request` / `Response`, which jsdom does not ship.
 */

import { isAdminHost, onRequest, resetAccessKeyCacheForTests } from '../../functions/_middleware';

const TEAM = 'univerlab.cloudflareaccess.com';
const AUD = 'test-site-app-aud';
const OWNER_AUD = 'test-owner-app-aud';
const KID = 'test-key-1';
const OWNER = 'owner@univerlab.org';
const REQ_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

const ADMIN_HUB =
  '<html lang="en"><head><title>Admin — UniverLab</title></head>' +
  '<body><div id="admin-audits"></div></div></body></html>';
const NOT_FOUND_PAGE = '<html lang="en"><head><title>Not found</title></head><body><h1>Page not found</h1></body></html>';
const SIGN_SHELL =
  '<html lang="en"><head><title>Sign — UniverLab</title>' +
  '<meta name="description" content="Sign a document.">' +
  '<link rel="canonical" href="https://univerlab.org/sign-shell/"></head>' +
  '<body><div id="sign"></div></body></html>';

function requestDoc() {
  return {
    id: REQ_ID,
    title: 'Service order 7',
    signerName: 'Maria Perez',
    signerEmail: 'maria@example.com',
    auditSlug: null,
    origHash: 'ab'.repeat(32),
    createdAt: new Date().toISOString(),
    labAcceptedAt: new Date().toISOString(),
    status: 'pending',
    signedAt: null,
    signedHash: null,
  };
}

/** In-memory SIGN_DOCS bucket holding the one pending request. */
function makeSignDocs() {
  const doc = JSON.stringify(requestDoc());
  return {
    async get(key: string) {
      if (key !== `requests/${REQ_ID}.json`) return null;
      return {
        body: doc,
        text: async () => doc,
        arrayBuffer: async () => new TextEncoder().encode(doc).buffer as ArrayBuffer,
      };
    },
    async list() {
      return { objects: [{ key: `requests/${REQ_ID}.json` }] };
    },
  };
}

function assetsFetch(url: string | URL | Request): Promise<Response> {
  const href = String(url);
  if (href.endsWith('/404.html')) {
    return Promise.resolve(new Response(NOT_FOUND_PAGE, { status: 200 }));
  }
  if (href.endsWith('/admin/') || href.endsWith('/es/admin/')) {
    return Promise.resolve(new Response(ADMIN_HUB, { status: 200 }));
  }
  if (href.endsWith('/sign-shell/') || href.endsWith('/es/sign-shell/')) {
    return Promise.resolve(new Response(SIGN_SHELL, { status: 200 }));
  }
  throw new Error(`unexpected asset fetch ${href}`);
}

function accessEnv(extra?: Record<string, unknown>) {
  return {
    ACCESS_TEAM_DOMAIN: TEAM,
    ACCESS_AUD: `${AUD}, ${OWNER_AUD}`,
    SIGN_OWNER_EMAILS: OWNER,
    ...extra,
  };
}

function context(pathname: string, opts?: { token?: string; host?: string }) {
  const headers: Record<string, string> = { Accept: 'text/html' };
  if (opts?.token) headers['Cf-Access-Jwt-Assertion'] = opts.token;
  return {
    request: new Request(`https://${opts?.host ?? 'univerlab.org'}${pathname}`, { headers }),
    env: {
      ASSETS: { fetch: jest.fn(assetsFetch) },
      SIGN_DOCS: makeSignDocs(),
      ...accessEnv(),
    },
    next: jest.fn(async () => new Response('origin page', { status: 200 })),
  };
}

function b64url(bytes: Uint8Array): string {
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function b64urlJson(value: unknown): string {
  return b64url(new TextEncoder().encode(JSON.stringify(value)));
}

/** A JWT minted with the given RSA private key for the test team. */
async function mint(opts: { key: CryptoKey; aud?: unknown; email?: unknown }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', kid: KID };
  const payload = {
    aud: opts.aud ?? OWNER_AUD,
    iss: `https://${TEAM}`,
    exp: now + 3600,
    email: opts.email ?? OWNER,
  };
  const input = `${b64urlJson(header)}.${b64urlJson(payload)}`;
  const sig = await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, opts.key, new TextEncoder().encode(input));
  return `${input}.${b64url(new Uint8Array(sig))}`;
}

let signKey!: CryptoKey;
let jwksKeys: Record<string, unknown>[] = [];

beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSASSA-PKCS1-v1_5',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['sign', 'verify'],
  );
  signKey = pair.privateKey;
  const pubJwk = (await crypto.subtle.exportKey('jwk', pair.publicKey)) as Record<string, unknown>;
  jwksKeys = [{ ...pubJwk, kid: KID, alg: 'RS256', use: 'sig' }];
});

beforeEach(() => {
  resetAccessKeyCacheForTests();
  delete (globalThis as { HTMLRewriter?: unknown }).HTMLRewriter;
  (globalThis as unknown as { fetch?: unknown }).fetch = jest.fn(async (url: string | URL | Request) => {
    if (String(url) === `https://${TEAM}/cdn-cgi/access/certs`) {
      return { ok: true, json: async () => ({ keys: jwksKeys }) };
    }
    throw new Error(`unexpected fetch ${String(url)}`);
  });
});

afterEach(() => {
  delete (globalThis as unknown as { fetch?: unknown }).fetch;
  jest.restoreAllMocks();
});

describe('isAdminHost', () => {
  it.each([
    ['https://admin.univerlab.org/', true],
    ['https://admin.univerlab.org/admin/', true],
    ['http://localhost:8788/', true],
    ['http://127.0.0.1:8788/admin/', true],
    ['https://univerlab.org/', false],
    ['https://univerlab.org/admin/', false],
    ['https://www.univerlab.org/', false],
    ['https://eviladmin.univerlab.org/', false],
    ['https://admin.univerlab.org.evil.com/', false],
  ])('classifies %s as %s', (href, expected) => {
    expect(isAdminHost(new URL(href))).toBe(expected);
  });
});

describe('admin host hub', () => {
  it('serves the admin hub at / to an owner token with no-index, no-store headers', async () => {
    const token = await mint({ key: signKey });
    const ctx = context('/', { token, host: 'admin.univerlab.org' });
    const res = await onRequest(ctx);
    expect(res.status).toBe(200);
    expect(ctx.next).not.toHaveBeenCalled();
    expect(await res.text()).toContain('id="admin-audits"');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('serves the Spanish hub at /es to an owner token', async () => {
    const token = await mint({ key: signKey });
    for (const pathname of ['/es', '/es/']) {
      const ctx = context(pathname, { token, host: 'admin.univerlab.org' });
      const res = await onRequest(ctx);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('id="admin-audits"');
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    }
  });

  it('answers 404 with no-index headers at / without a token or with a non-owner email', async () => {
    const stranger = await mint({ key: signKey, email: 'stranger@example.com' });
    for (const token of [undefined, stranger]) {
      const ctx = context('/', token ? { token, host: 'admin.univerlab.org' } : { host: 'admin.univerlab.org' });
      const res = await onRequest(ctx);
      expect(res.status).toBe(404);
      expect(ctx.next).not.toHaveBeenCalled();
      expect(await res.text()).toContain('Page not found');
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('serves the owner console and APIs to an owner token, 404s them otherwise', async () => {
    const token = await mint({ key: signKey });
    const stranger = await mint({ key: signKey, email: 'stranger@example.com' });
    for (const pathname of ['/admin/', '/es/admin/', '/admin/whatsapp/', '/es/admin/whatsapp/', '/sign/owner/', '/es/sign/owner/', '/api/admin-audits', '/api/sign-request']) {
      const ok = context(pathname, { token, host: 'admin.univerlab.org' });
      expect((await onRequest(ok)).status).toBe(200);
      expect(ok.next).toHaveBeenCalled();
      const denied = context(pathname, { token: stranger, host: 'admin.univerlab.org' });
      expect((await onRequest(denied)).status).toBe(404);
      expect(denied.next).not.toHaveBeenCalled();
    }
  });

  it('passes asset requests through without an Access JWT', async () => {
    const ctx = context('/_astro/client-abc123.js', { host: 'admin.univerlab.org' });
    const res = await onRequest(ctx);
    expect(res.status).toBe(200);
    expect(ctx.next).toHaveBeenCalled();
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('serves public image files on the admin host without an Access JWT', async () => {
    for (const pathname of ['/images/hub/logo.webp', '/images/hub/logo.png', '/images/hub/LOGO.PNG']) {
      const ctx = context(pathname, { host: 'admin.univerlab.org' });
      const res = await onRequest(ctx);
      expect(res.status).toBe(200);
      expect(ctx.next).toHaveBeenCalled();
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
      expect(res.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('still refuses HTML paths on the admin host without an Access JWT', async () => {
    for (const pathname of ['/newspaper/', '/es/lab/']) {
      const ctx = context(pathname, { host: 'admin.univerlab.org' });
      const res = await onRequest(ctx);
      expect(res.status).toBe(404);
      expect(ctx.next).not.toHaveBeenCalled();
      expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    }
  });

  it('404s marketing routes on the admin host even for an owner token', async () => {
    const token = await mint({ key: signKey });
    const ctx = context('/newspaper/', { token, host: 'admin.univerlab.org' });
    const res = await onRequest(ctx);
    expect(res.status).toBe(404);
    expect(ctx.next).not.toHaveBeenCalled();
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });

  it('serves robots.txt as disallow-all without an Access JWT', async () => {
    const ctx = context('/robots.txt', { host: 'admin.univerlab.org' });
    const res = await onRequest(ctx);
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('User-agent: *\nDisallow: /\n');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
  });
});

describe('root domain lockdown', () => {
  it.each([
    ['/admin'],
    ['/admin/'],
    ['/es/admin'],
    ['/es/admin/'],
    ['/admin/whatsapp'],
    ['/admin/whatsapp/'],
    ['/es/admin/whatsapp'],
    ['/es/admin/whatsapp/'],
    ['/sign/owner'],
    ['/sign/owner/'],
    ['/es/sign/owner'],
    ['/es/sign/owner/'],
    ['/api/admin-audits'],
    ['/api/admin-visibility'],
    ['/api/sign-request'],
  ])('answers 404, never a redirect, for %s even with an owner token', async (pathname) => {
    const token = await mint({ key: signKey });
    const ctx = context(pathname, { token });
    const res = await onRequest(ctx);
    expect(res.status).toBe(404);
    expect(ctx.next).not.toHaveBeenCalled();
  });

  it('leaves external client routes untouched', async () => {
    const audits = context('/audits/');
    expect((await onRequest(audits)).status).toBe(200);
    expect(audits.next).toHaveBeenCalled();
    const token = await mint({ key: signKey, aud: AUD, email: 'maria@example.com' });
    const sign = context(`/sign/${REQ_ID}/`, { token });
    const res = await onRequest(sign);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="sign-form"');
  });

  it('keeps the owner hub reachable from a loopback host for local testing', async () => {
    const token = await mint({ key: signKey });
    const ctx = context('/', { token, host: 'localhost:8788' });
    const res = await onRequest(ctx);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('id="admin-audits"');
  });
});
