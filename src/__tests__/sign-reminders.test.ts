/**
 * The automatic signing reminders: a request still pending 7 days after it
 * was sent gets one reminder mail, at 14 days a second one, and never more
 * than these two. Signed, revoked, expired and freshly hand-resent requests
 * are skipped, and a failed send stamps nothing so the next run retries it.
 *
 * @jest-environment node
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { handleListRequests, handleResendRequest, runSignReminders, type SignDeps, type SignEnv } from '../lib/sign/handlers';
import type { SigningRequest } from '../lib/sign/evidence';
import { saveRequest, type SignBucket } from '../lib/sign/store';

const NOW = Date.parse('2026-11-13T19:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const OWNER = 'owner@univerlab.org';
const ORIGIN = 'https://univerlab.org';

function makeBucket(): SignBucket & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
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
      const u = typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value as ArrayBuffer);
      const copy = new Uint8Array(u.length);
      copy.set(u);
      files.set(key, copy);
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

function makeFetch(ok = true): { calls: SeenCall[]; fetch: typeof globalThis.fetch } {
  const calls: SeenCall[] = [];
  const fetch = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response('{}', { status: ok ? 200 : 500 });
  }) as unknown as typeof globalThis.fetch;
  return { calls, fetch };
}

const noVerify = async (): Promise<string | null> => null;
const depsOf = (fetchImpl: typeof globalThis.fetch, now: () => number = () => NOW): SignDeps => ({
  verify: noVerify,
  fetchImpl,
  now,
});

const envOf = (bucket: SignBucket, fetchImpl: typeof globalThis.fetch): SignEnv => ({
  SIGN_DOCS: bucket,
  SIGN_OWNER_EMAILS: OWNER,
  RESEND_API_KEY: 'test-key',
});

let seq = 0;
const idOf = (): string => (seq++).toString(16).padStart(32, 'a');

async function seed(bucket: SignBucket, over: Partial<SigningRequest> = {}): Promise<SigningRequest> {
  const createdAt = new Date(NOW - 10 * DAY).toISOString();
  const req: SigningRequest = {
    id: idOf(),
    title: 'Service order 7',
    signerName: 'María López',
    signerEmail: 'maria@example.com',
    auditSlug: null,
    origHash: 'a'.repeat(64),
    createdAt,
    labAcceptedAt: createdAt,
    issuerName: 'UniverLab',
    issuerId: '901234567-8',
    issuerEmail: OWNER,
    issuerSignedAt: createdAt,
    lang: 'en',
    signerIp: '',
    signerUserAgent: '',
    bookingTokenHash: null,
    bookedAt: null,
    bookingGuests: null,
    lastManualResendAt: null,
    reminder1At: null,
    reminder2At: null,
    status: 'pending',
    signedAt: null,
    signedHash: null,
    ...over,
  };
  await saveRequest(bucket, req);
  return req;
}

const aged = (days: number): string => new Date(NOW - days * DAY).toISOString();

const mailsOf = (calls: SeenCall[]): { to: unknown; subject: string; text: string }[] =>
  calls
    .filter((c) => c.url === 'https://api.resend.com/emails')
    .map((c) => JSON.parse(String(c.init!.body)) as { to: unknown; subject: string; text: string });

const sidecarOf = (bucket: SignBucket & { files: Map<string, Uint8Array> }, id: string): Record<string, unknown> =>
  JSON.parse(Buffer.from(bucket.files.get(`requests/${id}.json`)!).toString('utf8')) as Record<string, unknown>;

describe('runSignReminders', () => {
  beforeEach(() => {
    seq = 0;
  });

  it('sends the first reminder at 7 days and nothing before', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const due = await seed(bucket, { createdAt: aged(7), labAcceptedAt: aged(7), issuerSignedAt: aged(7) });
    const young = await seed(bucket, { createdAt: aged(6), labAcceptedAt: aged(6), issuerSignedAt: aged(6) });
    const run = await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    expect(run).toEqual({ sent: [due.id], failed: [] });
    const mails = mailsOf(calls);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(`https://univerlab.org/sign/${due.id}`);
    expect(sidecarOf(bucket, due.id)['reminder1At']).toBe(new Date(NOW).toISOString());
    expect(sidecarOf(bucket, due.id)['reminder2At']).toBeNull();
    expect(sidecarOf(bucket, young.id)['reminder1At']).toBeNull();
  });

  it('sends the second reminder at 14 days and never a third', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const second = await seed(bucket, {
      createdAt: aged(14),
      labAcceptedAt: aged(14),
      issuerSignedAt: aged(14),
      reminder1At: aged(7),
    });
    const waiting = await seed(bucket, {
      createdAt: aged(13),
      labAcceptedAt: aged(13),
      issuerSignedAt: aged(13),
      reminder1At: aged(6),
    });
    const done = await seed(bucket, {
      createdAt: aged(20),
      labAcceptedAt: aged(20),
      issuerSignedAt: aged(20),
      reminder1At: aged(13),
      reminder2At: aged(6),
    });
    const run = await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    expect(run).toEqual({ sent: [second.id], failed: [] });
    const mails = mailsOf(calls);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toContain('(2 of 2)');
    expect(sidecarOf(bucket, second.id)['reminder2At']).toBe(new Date(NOW).toISOString());
    expect(sidecarOf(bucket, waiting.id)['reminder2At']).toBeNull();
    expect(sidecarOf(bucket, done.id)['reminder2At']).toBe(aged(6));
  });

  it('skips signed, revoked and expired requests', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const signed = await seed(bucket, { createdAt: aged(10), status: 'signed', signedAt: aged(2), signedHash: 's' });
    const revoked = await seed(bucket, { createdAt: aged(10), status: 'revoked' });
    const expired = await seed(bucket, { createdAt: aged(31) });
    const run = await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    expect(run).toEqual({ sent: [], failed: [] });
    expect(mailsOf(calls)).toHaveLength(0);
    for (const r of [signed, revoked, expired]) {
      expect(sidecarOf(bucket, r.id)['reminder1At']).toBeNull();
    }
  });

  it('skips a hand resend within 7 days but resumes after', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const quiet = await seed(bucket, { createdAt: aged(10), lastManualResendAt: new Date(NOW - 6 * DAY).toISOString() });
    const loud = await seed(bucket, { createdAt: aged(10), lastManualResendAt: new Date(NOW - 8 * DAY).toISOString() });
    const run = await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    expect(run).toEqual({ sent: [loud.id], failed: [] });
    expect(mailsOf(calls)).toHaveLength(1);
    expect(sidecarOf(bucket, quiet.id)['reminder1At']).toBeNull();
    expect(sidecarOf(bucket, loud.id)['reminder1At']).toBe(new Date(NOW).toISOString());
  });

  it('leaves the slot empty when the send fails so the next run retries', async () => {
    const bucket = makeBucket();
    const bad = makeFetch(false);
    const req = await seed(bucket, { createdAt: aged(8) });
    const first = await runSignReminders(bucket, envOf(bucket, bad.fetch), depsOf(bad.fetch), ORIGIN);
    expect(first).toEqual({ sent: [], failed: [req.id] });
    expect(sidecarOf(bucket, req.id)['reminder1At']).toBeNull();
    const { calls, fetch } = makeFetch();
    const second = await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    expect(second).toEqual({ sent: [req.id], failed: [] });
    expect(mailsOf(calls)).toHaveLength(1);
    expect(sidecarOf(bucket, req.id)['reminder1At']).toBe(new Date(NOW).toISOString());
  });

  it('writes the English reminder with the signing link and the Banco de trabajo line', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const req = await seed(bucket, { createdAt: aged(7), lang: 'en' });
    await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    const mails = mailsOf(calls);
    expect(mails).toHaveLength(1);
    expect(mails[0].text).toContain(`https://univerlab.org/sign/${req.id}`);
    expect(mails[0].text).not.toContain('/es/sign/');
    expect(mails[0].text).toContain('Banco de trabajo');
    expect(mails[0].text).toContain('https://wa.me/573053892323?text=');
    const wa = decodeURIComponent(mails[0].text.split('https://wa.me/573053892323?text=')[1].split(/\s/)[0]);
    expect(wa).toContain('Banco de trabajo');
    expect(wa).toContain('contract reminder');
  });

  it('writes the Spanish reminder with the /es link and the Banco de trabajo line', async () => {
    const bucket = makeBucket();
    const { calls, fetch } = makeFetch();
    const req = await seed(bucket, { createdAt: aged(7), lang: 'es' });
    await runSignReminders(bucket, envOf(bucket, fetch), depsOf(fetch), ORIGIN);
    const mails = mailsOf(calls);
    expect(mails).toHaveLength(1);
    expect(mails[0].subject).toContain('Recordatorio');
    expect(mails[0].text).toContain(`https://univerlab.org/es/sign/${req.id}`);
    expect(mails[0].text).toContain('Banco de trabajo');
    expect(mails[0].text).not.toMatch(/[\s]banco[\s.,]/);
    expect(mails[0].text).toContain('https://wa.me/573053892323?text=');
    const wa = decodeURIComponent(mails[0].text.split('https://wa.me/573053892323?text=')[1].split(/\s/)[0]);
    expect(wa).toContain('recordatorio de contrato');
  });

  it('keeps the scheduled worker on a daily cron with the signing bucket', () => {
    const toml = readFileSync(join(__dirname, '..', '..', 'workers', 'sign-reminders', 'wrangler.toml'), 'utf8');
    expect(toml).toContain('name = "univerlab-sign-reminders"');
    expect(toml).toContain('binding = "SIGN_DOCS"');
    expect(toml).toContain('crons = ["0 12 * * *"]');
  });
});

describe('reminder bookkeeping on the owner API', () => {
  const verify = async (token: string): Promise<string | null> =>
    token === 'owner-jwt' ? OWNER : null;

  it('stamps the hand resend so reminders stay quiet for 7 days', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const req = await seed(bucket, {});
    const res = await handleResendRequest(
      new Request('https://univerlab.org/api/sign-resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Cf-Access-Jwt-Assertion': 'owner-jwt' },
        body: JSON.stringify({ id: req.id }),
      }),
      { SIGN_DOCS: bucket, SIGN_OWNER_EMAILS: OWNER, RESEND_API_KEY: 'test-key' },
      { verify, fetchImpl: fetch, now: () => NOW },
    );
    expect(res.status).toBe(200);
    expect(sidecarOf(bucket, req.id)['lastManualResendAt']).toBe(new Date(NOW).toISOString());
  });

  it('exposes the reminder stamps on the owner list', async () => {
    const bucket = makeBucket();
    const { fetch } = makeFetch();
    const req = await seed(bucket, { reminder1At: aged(3), lastManualResendAt: aged(1) });
    const res = await handleListRequests(
      new Request('https://univerlab.org/api/sign-request', {
        headers: { 'Cf-Access-Jwt-Assertion': 'owner-jwt' },
      }),
      { SIGN_DOCS: bucket, SIGN_OWNER_EMAILS: OWNER, RESEND_API_KEY: 'test-key' },
      { verify, fetchImpl: fetch, now: () => NOW },
    );
    expect(res.status).toBe(200);
    const listed = (await res.json()) as {
      requests: { id: string; lastManualResendAt: unknown; reminder1At: unknown; reminder2At: unknown }[];
    };
    expect(listed.requests.find((r) => r.id === req.id)).toEqual(
      expect.objectContaining({ lastManualResendAt: aged(1), reminder1At: aged(3), reminder2At: null }),
    );
  });
});
