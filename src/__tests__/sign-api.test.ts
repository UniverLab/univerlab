/**
 * The signing API: create, list, complete and serve files, with the lab's
 * acceptance record, the email-match rule and the one-signature rule. A fake
 * R2 bucket, a stub verifier and a stub fetch stand in for the edge; pdf-lib
 * runs for real, so the signed PDF assertions mean something.
 *
 * @jest-environment node
 */
import { PDFDocument, PDFPage } from 'pdf-lib';
import {
  handleConfirmSignBooking,
  handleCreateRequest,
  handleListRequests,
  handleResendRequest,
  handleRevokeRequest,
  handleSignComplete,
  handleSignFile,
  handleValidateSignBooking,
  type SignDeps,
  type SignEnv,
} from '../lib/sign/handlers';
import { linkState, sha256Hex } from '../lib/sign/evidence';
import type { SignBucket } from '../lib/sign/store';
import { verifyHtml } from '../lib/sign/verify';
import { en } from '../i18n/en';

const NOW = Date.parse('2026-11-13T19:00:00.000Z');
const OWNER = 'owner@univerlab.org';
const SIGNER = 'maria@example.com';
const TITLE = 'Service order 7';

function makeBucket(): SignBucket & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  const freeze = (v: Uint8Array | ArrayBuffer | string): Uint8Array => {
    if (typeof v === 'string') return new TextEncoder().encode(v);
    const u = v instanceof Uint8Array ? v : new Uint8Array(v);
    const copy = new Uint8Array(u.length);
    copy.set(u);
    return copy;
  };
  return {
    files,
    async get(key: string) {
      const b = files.get(key);
      if (!b) return null;
      return {
        body: b,
        text: async () => Buffer.from(b).toString('utf8'),
        arrayBuffer: async () => {
          const copy = new Uint8Array(b.length);
          copy.set(b);
          return copy.buffer as ArrayBuffer;
        },
      };
    },
    async put(key: string, value: Uint8Array | ArrayBuffer | string) {
      files.set(key, freeze(value));
    },
    async list(options?: { prefix?: string }) {
      const prefix = options?.prefix ?? '';
      return { objects: [...files.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
    },
  };
}

interface SeenCall {
  url: string;
  init?: RequestInit;
}

function makeFetch(): { calls: SeenCall[]; fetch: typeof globalThis.fetch } {
  const calls: SeenCall[] = [];
  const fetch = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response('{}', { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const verify = async (token: string): Promise<string | null> => {
  if (token === 'owner-jwt') return OWNER;
  if (token === 'signer-jwt') return SIGNER;
  if (token === 'stranger-jwt') return 'stranger@example.com';
  return null;
};

type FetchImpl = typeof globalThis.fetch;

function envOf(bucket: SignBucket, fetchImpl: FetchImpl, extra: Partial<SignEnv> = {}): SignEnv {
  return {
    SIGN_DOCS: bucket,
    SIGN_OWNER_EMAILS: OWNER,
    RESEND_API_KEY: 'test-key',
    SIGN_NOTIFY_URL: 'https://hooks.test/internal/signed',
    SIGN_NOTIFY_SECRET: 's3cret',
    SIGN_BOOKING_SECRET: 'booking-secret',
    ...extra,
  };
}

const depsOf = (fetchImpl: FetchImpl, now: () => number = () => NOW): SignDeps => ({ verify, fetchImpl, now });

async function mintPdf(pages = 1, w = 595.28, h = 841.89): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) doc.addPage([w, h]);
  return new Uint8Array(await doc.save());
}

function createForm(pdf: Uint8Array, over: Record<string, string> = {}): FormData {
  const form = new FormData();
  // A fresh ArrayBuffer: File wants BlobPart, never a shared-buffer view.
  const copy = new Uint8Array(pdf.length);
  copy.set(pdf);
  form.set('pdf', new File([copy.buffer as ArrayBuffer], 'service-order.pdf', { type: 'application/pdf' }));
  form.set('title', TITLE);
  form.set('name', 'María López');
  form.set('email', SIGNER);
  form.set('issuerName', 'UniverLab');
  form.set('issuerId', '901234567-8');
  form.set('lang', 'en');
  for (const [k, v] of Object.entries(over)) form.set(k, v);
  return form;
}

const post = (
  path: string,
  body: FormData | string,
  token?: string,
  jsonBody = false,
  headers: Record<string, string> = {},
): Request =>
  new Request(`https://univerlab.org${path}`, {
    method: 'POST',
    headers: {
      ...(token ? { 'Cf-Access-Jwt-Assertion': token } : {}),
      ...(jsonBody ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body,
  });

async function createOk(
  bucket: SignBucket,
  fetchImpl: FetchImpl,
  over: Record<string, string> = {},
  pdf?: Uint8Array,
): Promise<{ id: string; link: string; hash: string; bookingLink?: string }> {
  const bytes = pdf ?? (await mintPdf());
  const res = await handleCreateRequest(
    post('/api/sign-request', createForm(bytes, over), 'owner-jwt'),
    envOf(bucket, fetchImpl),
    depsOf(fetchImpl),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { ok: boolean; id: string; link: string; bookingLink?: string };
  expect(body.ok).toBe(true);
  return { id: body.id, link: body.link, hash: await sha256Hex(bytes), bookingLink: body.bookingLink };
}

const sidecarOf = (bucket: SignBucket & { files: Map<string, Uint8Array> }, id: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<string, unknown>;

/** Every invitation mail text sent so far, in send order. */
const inviteTexts = (calls: SeenCall[]): string[] =>
  calls
    .filter((c) => c.url === 'https://api.resend.com/emails')
    .map((c) => (JSON.parse(String(c.init!.body)) as { text: string }).text)
    .filter((t) => t.includes('asks you to sign') || t.includes('te pide firmar'));

describe('handleCreateRequest', () => {
  it('refuses anonymous callers', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const res = await handleCreateRequest(
      post('/api/sign-request', createForm(await mintPdf())),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(401);
  });

  it('refuses non-owner addresses', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const res = await handleCreateRequest(
      post('/api/sign-request', createForm(await mintPdf()), 'stranger-jwt'),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(403);
  });

  it('refuses a non-PDF upload', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const form = createForm(new TextEncoder().encode('hello, not a pdf'));
    const res = await handleCreateRequest(post('/api/sign-request', form, 'owner-jwt'), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('pdf');
  });

  it('refuses an oversized PDF', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const big = new Uint8Array(10 * 1024 * 1024 + 1);
    big.set(new TextEncoder().encode('%PDF-'));
    const form = createForm(big);
    const res = await handleCreateRequest(post('/api/sign-request', form, 'owner-jwt'), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(400);
  });

  it('refuses a request without the issuer signature block', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const pdf = await mintPdf();
    const bad: Record<string, string>[] = [{ issuerName: '' }, { issuerId: '' }, { issuerName: 'x'.repeat(121) }];
    for (const over of bad) {
      const res = await handleCreateRequest(
        post('/api/sign-request', createForm(pdf, over), 'owner-jwt'),
        envOf(bucket, fetch),
        depsOf(fetch),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toBe('issuer');
    }
  });

  it('records the lab acceptance and returns the signer link', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, link, hash } = await createOk(bucket, fetch, { auditSlug: 'audit-7' });
    expect(link).toBe(`https://univerlab.org/sign/${id}`);
    const sidecar = JSON.parse(
      Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8'),
    ) as Record<string, unknown>;
    expect(sidecar['title']).toBe(TITLE);
    expect(sidecar['signerEmail']).toBe(SIGNER);
    expect(sidecar['auditSlug']).toBe('audit-7');
    expect(sidecar['origHash']).toBe(hash);
    expect(sidecar['status']).toBe('pending');
    // The lab's acceptance of that exact PDF is recorded at creation.
    expect(sidecar['labAcceptedAt']).toBe(sidecar['createdAt']);
    // The issuer signs at creation: name, ID, verified owner email, language.
    expect(sidecar['issuerName']).toBe('UniverLab');
    expect(sidecar['issuerId']).toBe('901234567-8');
    expect(sidecar['issuerEmail']).toBe(OWNER);
    expect(sidecar['issuerSignedAt']).toBe(sidecar['createdAt']);
    expect(sidecar['lang']).toBe('en');
    // Nothing signed yet: no network evidence recorded.
    expect(sidecar['signerIp']).toBe('');
    expect(sidecar['signerUserAgent']).toBe('');
    expect(bucket.files.get(`originals/${id}.pdf`)!.length).toBeGreaterThan(0);
    const invite = calls.find((c) => c.url === 'https://api.resend.com/emails');
    expect(invite).toBeDefined();
    const payload = JSON.parse(String(invite!.init!.body)) as { from: string; to: string[] };
    expect(payload.from).toContain('@univerlab.org');
    expect(payload.to).toEqual([SIGNER]);
  });

  it('works with no mail key: nothing is emailed, nothing fails', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const bytes = await mintPdf();
    const res = await handleCreateRequest(
      post('/api/sign-request', createForm(bytes), 'owner-jwt'),
      envOf(bucket, fetch, { RESEND_API_KEY: undefined }),
      depsOf(fetch),
    );
    expect(res.status).toBe(200);
    expect(calls.filter((c) => c.url === 'https://api.resend.com/emails')).toHaveLength(0);
  });
});

describe('handleListRequests', () => {
  it('lists every request with its live state to the owner only', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const denied = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'signer-jwt' } }),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(denied.status).toBe(403);
    const res = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' } }),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; requests: { id: string; state: string }[] };
    expect(body.requests).toHaveLength(1);
    expect(body.requests[0].id).toBe(id);
    expect(body.requests[0].state).toBe('ready');
  });
});

describe('handleSignComplete', () => {
  const complete = (
    id: string,
    over: Record<string, unknown> = {},
    token = 'signer-jwt',
    hash?: string,
    headers: Record<string, string> = {},
  ) =>
    post(
      '/api/sign-complete',
      JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash, ...over }),
      token,
      true,
      headers,
    );

  it('signs once: original pages plus one evidence page, hash shown', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const orig = await mintPdf(2);
    const { id, hash } = await createOk(bucket, fetch, {}, orig);
    const from = { 'CF-Connecting-IP': '200.1.2.3', 'User-Agent': 'TestAgent/1.0' };
    const res = await handleSignComplete(complete(id, {}, 'signer-jwt', hash, from), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; signedHash: string };
    expect(body.ok).toBe(true);
    expect(body.signedHash).toMatch(/^[0-9a-f]{64}$/);

    const stored = bucket.files.get(`signed/${id}.pdf`)!;
    expect(await sha256Hex(stored)).toBe(body.signedHash);
    const signed = await PDFDocument.load(stored);
    const before = await PDFDocument.load(orig);
    expect(signed.getPageCount()).toBe(3);
    const kept = signed.getPage(0).getSize();
    expect([kept.width, kept.height]).toEqual([before.getPage(0).getSize().width, before.getPage(0).getSize().height]);

    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(sidecar['status']).toBe('signed');
    expect(sidecar['signedHash']).toBe(body.signedHash);
    // Where the signer signed from stays in storage with the signature.
    expect(sidecar['signerIp']).toBe('200.1.2.3');
    expect(sidecar['signerUserAgent']).toBe('TestAgent/1.0');

    const notice = calls.find((c) => c.url === 'https://hooks.test/internal/signed');
    expect(notice).toBeDefined();
    expect(JSON.parse(String(notice!.init!.body)) as { text: string }).toEqual({ text: `Firmado: ${TITLE} (${id})` });
    const copy = calls.filter((c) => c.url === 'https://api.resend.com/emails');
    expect(copy).toHaveLength(3);
    const signedCopies = copy.filter((c) => 'attachments' in JSON.parse(String(c.init!.body)));
    expect(signedCopies).toHaveLength(1);
    const payload = JSON.parse(String(signedCopies[0].init!.body)) as {
      to: string[];
      attachments: { filename: string; content: string }[];
    };
    expect(payload.to).toEqual([SIGNER]);
    expect(payload.attachments).toHaveLength(1);
    expect(payload.attachments[0].content.length).toBeGreaterThan(0);
  });

  it('seals A4 and Letter with both signatures and a verification QR', async () => {
    for (const [w, h] of [
      [595.28, 841.89],
      [612, 792],
    ]) {
      const bucket = makeBucket();
      const { fetch } = makeFetch();
      const orig = await mintPdf(2, w, h);
      const { id, hash } = await createOk(bucket, fetch, {}, orig);
      const verifyUrl = `https://univerlab.org/sign/verify/${id}`;

      // Read what the signer's run actually drew on the seal page, not a
      // copy the test assembles: the signed file must carry both parties.
      const textSpy = jest.spyOn(PDFPage.prototype, 'drawText');
      const rectSpy = jest.spyOn(PDFPage.prototype, 'drawRectangle');
      let drawn = '';
      let rects = 0;
      try {
        const res = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), envOf(bucket, fetch), depsOf(fetch));
        expect(res.status).toBe(200);
        drawn = textSpy.mock.calls.map((c) => String(c[0])).join('\n');
        rects = rectSpy.mock.calls.length;
      } finally {
        textSpy.mockRestore();
        rectSpy.mockRestore();
      }

      // The seal page follows the document: same size as its last page.
      const stored = bucket.files.get(`signed/${id}.pdf`)!;
      const signed = await PDFDocument.load(stored);
      expect(signed.getPageCount()).toBe(3);
      const sealSize = signed.getPage(2).getSize();
      expect([sealSize.width, sealSize.height]).toEqual([w, h]);

      // The issuer's signature (captured at creation) and the signer's.
      expect(drawn).toContain('Name: UniverLab');
      expect(drawn).toContain('ID: 901234567-8');
      expect(drawn).toContain(`Email: ${OWNER}`);
      expect(drawn).toContain('Name: María López');
      expect(drawn).toContain('ID: 12345678');
      expect(drawn).toContain(`Email: ${SIGNER}`);
      // The verification URL, wrapped but complete, and the QR grid.
      expect(drawn.replace(/\n/g, '')).toContain(verifyUrl);
      expect(rects).toBeGreaterThan(100);
    }
  });

  it('mails the signed copy in the signer page language, Spanish by default', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const esRes = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), env, deps);
    expect(esRes.status).toBe(200);
    const esMails = calls.filter((c) => c.url === 'https://api.resend.com/emails');
    const esCopy = esMails.filter((c) => 'attachments' in JSON.parse(String(c.init!.body))).pop()!;
    expect(JSON.parse(String(esCopy.init!.body)).subject).toContain('Documento firmado');

    const bucket2 = makeBucket();
    const seen2 = makeFetch();
    const created = await createOk(bucket2, seen2.fetch);
    const enRes = await handleSignComplete(
      complete(created.id, { lang: 'en' }, 'signer-jwt', created.hash),
      envOf(bucket2, seen2.fetch),
      depsOf(seen2.fetch),
    );
    expect(enRes.status).toBe(200);
    const enMails = seen2.calls.filter((c) => c.url === 'https://api.resend.com/emails');
    const enCopy = enMails.filter((c) => 'attachments' in JSON.parse(String(c.init!.body))).pop()!;
    expect(JSON.parse(String(enCopy.init!.body)).subject).toContain('Signed document');
  });

  it('emails every owner on success, with signer, title, time and links', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const before = calls.filter((c) => c.url === 'https://api.resend.com/emails').length;
    const env = envOf(bucket, fetch, { SIGN_OWNER_EMAILS: 'a@x.test,b@y.test' });
    const res = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), env, depsOf(fetch));
    expect(res.status).toBe(200);
    const after = calls.filter((c) => c.url === 'https://api.resend.com/emails');
    // One signer copy plus one mail per owner, on top of the create invite.
    expect(after.length).toBe(before + 3);
    const signerMails = after.slice(before).filter((c) => 'attachments' in JSON.parse(String(c.init!.body)));
    const ownerMails = after.slice(before).filter((c) => !('attachments' in JSON.parse(String(c.init!.body))));
    expect(signerMails).toHaveLength(1);
    expect(ownerMails).toHaveLength(2);
    const toAddrs = ownerMails.map((c) => (JSON.parse(String(c.init!.body)) as { to: string[] }).to).sort();
    expect(toAddrs).toEqual([['a@x.test'], ['b@y.test']]);
    for (const m of ownerMails) {
      const payload = JSON.parse(String(m.init!.body)) as { subject: string; text: string };
      expect(payload.subject).toContain(TITLE);
      expect(payload.text).toContain('María López');
      expect(payload.text).toContain(TITLE);
      expect(payload.text).toContain(`/api/sign-file?id=${id}&signed=1`);
      expect(payload.text).toContain('/sign/owner');
    }
    const expectedWhen = new Intl.DateTimeFormat('en', {
      timeZone: 'America/Bogota',
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(NOW));
    expect(ownerMails.some((m) => (JSON.parse(String(m.init!.body)) as { text: string }).text.includes(expectedWhen))).toBe(
      true,
    );
  });

  it('sends no mail when the signature fails', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch, { SIGN_OWNER_EMAILS: 'a@x.test,b@y.test' });
    const deps = depsOf(fetch);
    const before = calls.filter((c) => c.url === 'https://api.resend.com/emails').length;
    const badHash = await handleSignComplete(complete(id, {}, 'signer-jwt', 'f'.repeat(64)), env, deps);
    expect(badHash.status).toBe(422);
    const noAccept = await handleSignComplete(complete(id, { accept: false }, 'signer-jwt', 'f'.repeat(64)), env, deps);
    expect(noAccept.status).toBe(400);
    expect(calls.filter((c) => c.url === 'https://api.resend.com/emails')).toHaveLength(before);
  });

  it('a Resend failure leaves the signature intact', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const failing = (async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      if (String(url) === 'https://api.resend.com/emails') throw new Error('resend down');
      return new Response('{}', { status: 200 });
    }) as unknown as typeof globalThis.fetch;
    const env = envOf(bucket, failing, { SIGN_OWNER_EMAILS: 'a@x.test,b@y.test' });
    const res = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), env, depsOf(failing));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { ok: boolean }).ok).toBe(true);
    expect(bucket.files.get(`signed/${id}.pdf`)!.length).toBeGreaterThan(0);
    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(sidecar['status']).toBe('signed');
  });

  it('refuses a second signature on the same link', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const first = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), env, deps);
    expect(first.status).toBe(200);
    const second = await handleSignComplete(complete(id, {}, 'signer-jwt', hash), env, deps);
    expect(second.status).toBe(409);
    expect(((await second.json()) as { error: string }).error).toBe('signed');
  });

  it('rejects a changed document: the hash must match the accepted one', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const res = await handleSignComplete(
      complete(id, {}, 'signer-jwt', 'f'.repeat(64)),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(422);
    expect(((await res.json()) as { error: string }).error).toBe('hash');
    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(sidecar['status']).toBe('pending');
  });

  it('rejects a stranger wearing a valid token for another address', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const res = await handleSignComplete(
      complete(id, {}, 'stranger-jwt', hash),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(403);
  });

  it('marks an old link expired instead of signing it', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    sidecar['createdAt'] = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
    bucket.files.set(`requests/${id}.json`, new TextEncoder().encode(JSON.stringify(sidecar)));
    const res = await handleSignComplete(
      complete(id, {}, 'signer-jwt', hash),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(410);
  });

  it('requires the acceptance tick', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const res = await handleSignComplete(
      complete(id, { accept: false }, 'signer-jwt', hash),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(400);
  });
});

describe('handleSignFile', () => {
  const get = (id: string, signed: boolean, token?: string): Request =>
    new Request(`https://univerlab.org/api/sign-file?id=${id}${signed ? '&signed=1' : ''}`, {
      headers: token ? { 'Cf-Access-Jwt-Assertion': token } : {},
    });

  it('serves the original to the verified email, the signed copy after signing', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const before = await handleSignFile(get(id, true, 'signer-jwt'), env, deps);
    expect(before.status).toBe(404);
    const orig = await handleSignFile(get(id, false, 'signer-jwt'), env, deps);
    expect(orig.status).toBe(200);
    expect(orig.headers.get('Content-Type')).toBe('application/pdf');
    const denied = await handleSignFile(get(id, false, 'stranger-jwt'), env, deps);
    expect(denied.status).toBe(403);
    const signed = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(signed.status).toBe(200);
    const copy = await handleSignFile(get(id, true, 'signer-jwt'), env, deps);
    expect(copy.status).toBe(200);
    expect(copy.headers.get('Content-Disposition')).toContain('attachment');
    const ownerCopy = await handleSignFile(get(id, true, 'owner-jwt'), env, deps);
    expect(ownerCopy.status).toBe(200);
  });

  it('answers 401 with no token', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const res = await handleSignFile(get(id, false), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(401);
  });
});

describe('handleRevokeRequest', () => {
  const revoke = (id: string, token?: string) =>
    post('/api/sign-revoke', JSON.stringify({ id }), token, true);

  it('revokes a pending request and the link reads as revoked', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const res = await handleRevokeRequest(revoke(id, 'owner-jwt'), env, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, id, status: 'revoked' });
    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    expect(sidecar['status']).toBe('revoked');
    // The stored field drives the link state, and signing is closed.
    expect(linkState(sidecar as unknown as Parameters<typeof linkState>[0])).toBe('revoked');
    const sign = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(sign.status).toBe(410);
    expect(((await sign.json()) as { error: string }).error).toBe('revoked');
  });

  it('refuses strangers and anonymous callers', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const forbidden = await handleRevokeRequest(revoke(id, 'stranger-jwt'), env, deps);
    expect(forbidden.status).toBe(403);
    const anon = await handleRevokeRequest(revoke(id), env, deps);
    expect(anon.status).toBe(401);
  });

  it('answers 404 for an unknown id', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const res = await handleRevokeRequest(
      revoke('0'.repeat(32), 'owner-jwt'),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(404);
  });

  it('answers 409 for a signed request, keeping the signature', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const signed = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(signed.status).toBe(200);
    const res = await handleRevokeRequest(revoke(id, 'owner-jwt'), env, deps);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('signed');
  });
});

describe('handleResendRequest', () => {
  const resend = (id: string, token?: string) =>
    post('/api/sign-resend', JSON.stringify({ id }), token, true);

  it('re-sends the invitation mail with the signer link', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const before = calls.filter((c) => c.url === 'https://api.resend.com/emails').length;
    const res = await handleResendRequest(resend(id, 'owner-jwt'), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; link: string };
    expect(body.ok).toBe(true);
    expect(body.link).toBe(`https://univerlab.org/sign/${id}`);
    const invites = calls.filter((c) => c.url === 'https://api.resend.com/emails');
    expect(invites.length).toBe(before + 1);
    expect(JSON.parse(String(invites[invites.length - 1].init!.body))).toEqual(
      expect.objectContaining({ to: [SIGNER] }),
    );
  });

  it('moves a pending request to a corrected address and restarts the reminders', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    // The old inbox already got its first reminder: that follow-up says
    // nothing about the new one, so the flags restart.
    const stamped = sidecarOf(bucket, id);
    stamped['reminder1At'] = new Date(NOW).toISOString();
    bucket.files.set(`requests/${id}.json`, new TextEncoder().encode(JSON.stringify(stamped)));
    const before = calls.filter((c) => c.url === 'https://api.resend.com/emails').length;
    const res = await handleResendRequest(
      post('/api/sign-resend', JSON.stringify({ id, email: 'persona@example.com' }), 'owner-jwt', true),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(200);
    const after = sidecarOf(bucket, id);
    expect(after['signerEmail']).toBe('persona@example.com');
    expect(after['reminder1At']).toBeNull();
    expect(after['reminder2At']).toBeNull();
    const invites = calls.filter((c) => c.url === 'https://api.resend.com/emails');
    expect(invites.length).toBe(before + 1);
    expect(JSON.parse(String(invites[invites.length - 1].init!.body))).toEqual(
      expect.objectContaining({ to: ['persona@example.com'] }),
    );
  });

  it('answers 400 for a malformed replacement email and keeps the old address', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const before = calls.filter((c) => c.url === 'https://api.resend.com/emails').length;
    const res = await handleResendRequest(
      post('/api/sign-resend', JSON.stringify({ id, email: 'not-an-email' }), 'owner-jwt', true),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe('invalid');
    expect(sidecarOf(bucket, id)['signerEmail']).toBe(SIGNER);
    expect(calls.filter((c) => c.url === 'https://api.resend.com/emails')).toHaveLength(before);
  });

  it('answers 409 for a signed request even with a replacement email', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const signed = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(signed.status).toBe(200);
    const res = await handleResendRequest(
      post('/api/sign-resend', JSON.stringify({ id, email: 'persona@example.com' }), 'owner-jwt', true),
      env,
      deps,
    );
    expect(res.status).toBe(409);
    expect(sidecarOf(bucket, id)['signerEmail']).toBe(SIGNER);
  });

  it('answers 410 for an expired request', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const sidecar = JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<
      string,
      unknown
    >;
    sidecar['createdAt'] = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
    bucket.files.set(`requests/${id}.json`, new TextEncoder().encode(JSON.stringify(sidecar)));
    const res = await handleResendRequest(resend(id, 'owner-jwt'), envOf(bucket, fetch), depsOf(fetch));
    expect(res.status).toBe(410);
    expect(((await res.json()) as { error: string }).error).toBe('expired');
  });

  it('answers 409 for a signed request, keeping the signature', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id, hash } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const signed = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(signed.status).toBe(200);
    const res = await handleResendRequest(resend(id, 'owner-jwt'), env, deps);
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('signed');
  });

  it('answers 410 for a revoked request', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const wasRevoked = await handleRevokeRequest(
      post('/api/sign-revoke', JSON.stringify({ id }), 'owner-jwt', true),
      env,
      deps,
    );
    expect(wasRevoked.status).toBe(200);
    const res = await handleResendRequest(resend(id, 'owner-jwt'), env, deps);
    expect(res.status).toBe(410);
    expect(((await res.json()) as { error: string }).error).toBe('revoked');
  });

  it('refuses strangers and answers 404 for an unknown id', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const { id } = await createOk(bucket, fetch);
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const forbidden = await handleResendRequest(resend(id, 'stranger-jwt'), env, deps);
    expect(forbidden.status).toBe(403);
    const missing = await handleResendRequest(resend('0'.repeat(32), 'owner-jwt'), env, deps);
    expect(missing.status).toBe(404);
  });
});

describe('revoked requests in lists and pages', () => {
  const revoke = (id: string, token?: string) =>
    post('/api/sign-revoke', JSON.stringify({ id }), token, true);

  it('lists the stored status and the signed date, newest first', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const first = await createOk(bucket, fetch);
    const res = await handleRevokeRequest(revoke(first.id, 'owner-jwt'), env, deps);
    expect(res.status).toBe(200);
    const list = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' } }),
      env,
      deps,
    );
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      ok: boolean;
      requests: { id: string; state: string; status: string; signedAt: string | null }[];
    };
    expect(body.requests).toHaveLength(1);
    expect(body.requests[0].status).toBe('revoked');
    expect(body.requests[0].state).toBe('revoked');
    expect(body.requests[0].signedAt).toBeNull();
  });

  it('marks a revoked link revoked even inside the signing window', () => {
    expect(
      linkState({
        id: 'x',
        title: 't',
        signerName: 'n',
        signerEmail: 'e',
        auditSlug: null,
        origHash: 'h',
        createdAt: new Date(Date.now()).toISOString(),
        labAcceptedAt: new Date(Date.now()).toISOString(),
        issuerName: 'i',
        issuerId: '1',
        issuerEmail: 'o',
        issuerSignedAt: new Date(Date.now()).toISOString(),
        lang: 'en',
        signerIp: '',
        signerUserAgent: '',
        bookingTokenHash: null,
        bookedAt: null,
        bookingGuests: null,
        lastManualResendAt: null,
        reminder1At: null,
        reminder2At: null,
        status: 'revoked',
        signedAt: null,
        signedHash: null,
      }),
    ).toBe('revoked');
  });

  it('shows the revoked status on the verification page', () => {
    const html = verifyHtml(
      {
        id: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
        title: 'Service order 7',
        signerName: 'María López',
        signerEmail: 'maria@example.com',
        auditSlug: null,
        origHash: 'a'.repeat(64),
        createdAt: new Date(Date.now()).toISOString(),
        labAcceptedAt: new Date(Date.now()).toISOString(),
        issuerName: 'UniverLab',
        issuerId: '901234567-8',
        issuerEmail: 'owner@univerlab.org',
        issuerSignedAt: '2026-11-13T19:00:00.000Z',
        lang: 'en',
        signerIp: '',
        signerUserAgent: '',
        bookingTokenHash: null,
        bookedAt: null,
        bookingGuests: null,
        lastManualResendAt: null,
        reminder1At: null,
        reminder2At: null,
        status: 'revoked',
        signedAt: null,
        signedHash: null,
      },
      'en',
      en.sign,
    );
    expect(html).toContain('Revoked: no signature');
    expect(html).not.toContain('Waiting for signature');
  });
});

describe('signing-session invite option', () => {
  it('without the option the invite is byte-for-byte the legacy mail', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, link, bookingLink } = await createOk(bucket, fetch);
    expect(bookingLink).toBeUndefined();
    const texts = inviteTexts(calls);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toBe(
      `Hello María López:\n\nThe lab asks you to sign "Service order 7".\nOpen this link to read the document and sign it: ${link}\n\nThe link expires after 30 days and works once.\n— UniverLab · https://univerlab.org`,
    );
    expect(texts[0]).not.toContain('workbench?signing=');
    const sidecar = sidecarOf(bucket, id);
    expect(sidecar['bookingTokenHash']).toBeNull();
    expect(sidecar['bookedAt']).toBeNull();
    expect(sidecar['bookingGuests']).toBeNull();
    expect(sidecar).not.toHaveProperty('bookingToken');
    // The owner list carries no booked time either.
    const list = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' } }),
      envOf(bucket, fetch),
      depsOf(fetch),
    );
    const listed = (await list.json()) as { requests: { id: string; bookedAt: unknown }[] };
    expect(listed.requests.find((r) => r.id === id)?.bookedAt).toBeNull();
  });

  it('with the option the invite carries the localized booking link and only a hash is stored', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    expect(bookingLink).toMatch(new RegExp(`^https://univerlab\\.org/workbench\\?signing=${id}&key=[0-9a-f]{32}#first-call$`));
    const token = new URL(bookingLink!).searchParams.get('key')!;
    const texts = inviteTexts(calls);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain(
      `If you prefer to sign together, book a free 45-minute kickoff session here: ${bookingLink}`,
    );
    const sidecar = sidecarOf(bucket, id);
    expect(sidecar['bookingTokenHash']).toMatch(/^[0-9a-f]{64}$/);
    expect(sidecar['bookingTokenHash']).not.toContain(token);
    expect(sidecar).not.toHaveProperty('bookingToken');
    expect(sidecar['bookedAt']).toBeNull();
  });

  it('with the option the Spanish invite carries the localized booking link', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1', lang: 'es' });
    expect(bookingLink).toMatch(
      new RegExp(`^https://univerlab\\.org/es/workbench\\?signing=${id}&key=[0-9a-f]{32}#primera-llamada$`),
    );
    const texts = inviteTexts(calls);
    expect(texts).toHaveLength(1);
    expect(texts[0]).toContain(
      `Si prefieres firmar en compañía, agenda aquí tu sesión de contexto gratuita de 45 minutos: ${bookingLink}`,
    );
  });

  it('the resend rotates the capability while pending and drops the link once booked', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const first = await createOk(bucket, fetch, { bookSession: '1' });
    const firstToken = new URL(first.bookingLink!).searchParams.get('key')!;
    const resend = (id: string) => post('/api/sign-resend', JSON.stringify({ id }), 'owner-jwt', true);
    const res = await handleResendRequest(resend(first.id), env, deps);
    expect(res.status).toBe(200);
    const secondLink = ((await res.json()) as { bookingLink?: string }).bookingLink!;
    expect(secondLink).toMatch(/workbench\?signing=/);
    expect(secondLink).not.toBe(first.bookingLink);
    const secondToken = new URL(secondLink).searchParams.get('key')!;
    // The rotated link validates; the old mailed link is dead.
    const validate = (token: string) =>
      handleValidateSignBooking(
        new Request(`https://univerlab.org/api/sign-booking?id=${first.id}&token=${token}`),
        env,
        deps,
      );
    expect((await validate(firstToken)).status).toBe(404);
    expect((await validate(secondToken)).status).toBe(200);
    // Without the option the resend stays link-free.
    const plain = await createOk(bucket, fetch);
    const plainRes = await handleResendRequest(resend(plain.id), env, deps);
    expect(plainRes.status).toBe(200);
    expect(((await plainRes.json()) as { bookingLink?: string }).bookingLink).toBeUndefined();
    expect(inviteTexts(calls).pop()).not.toContain('workbench?signing=');
  });
});

describe('sign-booking capability', () => {
  const validate = (env: SignEnv, deps: SignDeps, id: string, token: string) =>
    handleValidateSignBooking(new Request(`https://univerlab.org/api/sign-booking?id=${id}&token=${token}`), env, deps);
  const confirm = (env: SignEnv, deps: SignDeps, id: string, token: string, start: string) =>
    handleConfirmSignBooking(
      post('/api/sign-booking', JSON.stringify({ id, token, start }), undefined, true, {
        Authorization: 'Bearer booking-secret',
      }),
      env,
      deps,
    );

  it('validates the capability and confirms the exact start, shown on the owner list', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    const token = new URL(bookingLink!).searchParams.get('key')!;
    const ok = await validate(env, deps, id, token);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      ok: true,
      id,
      signerName: 'María López',
      signerEmail: SIGNER,
      ownerEmail: OWNER,
      lang: 'en',
      title: TITLE,
    });
    const start = '2026-11-19T15:00:00.000Z';
    const done = await confirm(env, deps, id, token, start);
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ ok: true, id, bookedAt: start });
    // The owner sees the booked time on the request.
    const list = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' } }),
      env,
      deps,
    );
    const listed = (await list.json()) as { requests: { id: string; bookedAt: string | null }[] };
    expect(listed.requests.find((r) => r.id === id)?.bookedAt).toBe(start);
    // The used link refuses the replay.
    expect((await validate(env, deps, id, token)).status).toBe(409);
    expect((((await (await validate(env, deps, id, token)).json()) as { error: string }).error)).toBe('booked');
    expect((await confirm(env, deps, id, token, start)).status).toBe(200);
    expect((await confirm(env, deps, id, token, '2026-11-20T15:00:00.000Z')).status).toBe(409);
  });

  it('confirms with guests, lists them, and ignores later guests on retry', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    const token = new URL(bookingLink!).searchParams.get('key')!;
    const start = '2026-11-19T15:00:00.000Z';
    const done = await handleConfirmSignBooking(
      post('/api/sign-booking', JSON.stringify({ id, token, start, guests: ['b@example.com', 'c@example.com'] }), undefined, true, {
        Authorization: 'Bearer booking-secret',
      }),
      env,
      deps,
    );
    expect(done.status).toBe(200);
    // A retry of the same start with different guests keeps the first list.
    const retry = await handleConfirmSignBooking(
      post('/api/sign-booking', JSON.stringify({ id, token, start, guests: ['late@example.com'] }), undefined, true, {
        Authorization: 'Bearer booking-secret',
      }),
      env,
      deps,
    );
    expect(retry.status).toBe(200);
    const list = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', { headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' } }),
      env,
      deps,
    );
    const listed = (await list.json()) as { requests: { id: string; bookedAt: string | null; bookingGuests: string[] | null }[] };
    const row = listed.requests.find((r) => r.id === id)!;
    expect(row.bookedAt).toBe(start);
    expect(row.bookingGuests).toEqual(['b@example.com', 'c@example.com']);
    // The used capability refuses the replay, validate and confirm alike.
    expect((await validate(env, deps, id, token)).status).toBe(409);
    expect((await confirm(env, deps, id, token, '2026-11-20T15:00:00.000Z')).status).toBe(409);
  });

  it('only the booking Worker can confirm a session', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    const token = new URL(bookingLink!).searchParams.get('key')!;
    const direct = await handleConfirmSignBooking(
      post('/api/sign-booking', JSON.stringify({ id, token, start: '2026-11-19T15:00:00.000Z' }), undefined, true),
      env,
      deps,
    );
    expect(direct.status).toBe(401);
    expect(sidecarOf(bucket, id)['bookedAt']).toBeNull();
  });

  it('rejects missing, forged and malformed capabilities', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const { id, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    const token = new URL(bookingLink!).searchParams.get('key')!;
    expect((await validate(env, deps, '0'.repeat(32), token)).status).toBe(404);
    expect((await validate(env, deps, id, 'f'.repeat(32))).status).toBe(404);
    expect((await validate(env, deps, id, '')).status).toBe(400);
    const plain = await createOk(bucket, fetch);
    expect((await validate(env, deps, plain.id, token)).status).toBe(404);
    // A forged start never records a booked time.
    expect((await confirm(env, deps, id, token, 'tomorrow')).status).toBe(400);
    expect(sidecarOf(bucket, id)['bookedAt']).toBeNull();
  });

  it('refuses the link once the request is signed', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const { id, hash, bookingLink } = await createOk(bucket, fetch, { bookSession: '1' });
    const token = new URL(bookingLink!).searchParams.get('key')!;
    const signed = await handleSignComplete(
      post(
        '/api/sign-complete',
        JSON.stringify({ id, name: 'María López', idNumber: '12345678', accept: true, hash }),
        'signer-jwt',
        true,
      ),
      env,
      deps,
    );
    expect(signed.status).toBe(200);
    expect((await validate(env, deps, id, token)).status).toBe(409);
    expect((((await (await validate(env, deps, id, token)).json()) as { error: string }).error)).toBe('signed');
    expect((await confirm(env, deps, id, token, '2026-11-19T15:00:00.000Z')).status).toBe(409);
    // Signing clears the stored hash: nothing capability-shaped remains.
    expect(sidecarOf(bucket, id)['bookingTokenHash']).toBeNull();
  });

  it('refuses the link once the request is revoked or expired', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const env = envOf(bucket, fetch);
    const deps = depsOf(fetch);
    const revoked = await createOk(bucket, fetch, { bookSession: '1' });
    const revokedToken = new URL(revoked.bookingLink!).searchParams.get('key')!;
    const wasRevoked = await handleRevokeRequest(
      post('/api/sign-revoke', JSON.stringify({ id: revoked.id }), 'owner-jwt', true),
      env,
      deps,
    );
    expect(wasRevoked.status).toBe(200);
    expect((await validate(env, deps, revoked.id, revokedToken)).status).toBe(410);
    expect(sidecarOf(bucket, revoked.id)['bookingTokenHash']).toBeNull();

    const old = await createOk(bucket, fetch, { bookSession: '1' });
    const oldToken = new URL(old.bookingLink!).searchParams.get('key')!;
    const aged = sidecarOf(bucket, old.id) as Record<string, unknown>;
    aged['createdAt'] = new Date(NOW - 31 * 24 * 60 * 60 * 1000).toISOString();
    bucket.files.set(`requests/${old.id}.json`, new TextEncoder().encode(JSON.stringify(aged)));
    expect((await validate(env, deps, old.id, oldToken)).status).toBe(410);
    expect((((await (await validate(env, deps, old.id, oldToken)).json()) as { error: string }).error)).toBe('expired');
  });
});
