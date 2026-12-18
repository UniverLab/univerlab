// The signing API core (FR1, FR6, FR7): create, list, complete and serve
// files. Pure orchestration over injected dependencies — the Pages Function
// files under functions/api/ are thin adapters, so these handlers run
// unchanged in jest with a fake bucket, a stub verifier and a stub fetch.

import { PDFDocument } from 'pdf-lib';
import {
  asSignLang,
  canSign,
  isExpired,
  linkState,
  newRequestId,
  sha256Hex,
  signedNotice,
  type EvidenceInput,
  type SignLang,
  type SigningRequest,
} from './evidence';
import { sealPage } from './seal';
import { verifyUrlFor } from './verify';
import { BOOK_ANCHOR } from '../book-target';
import { isRequestId, listRequests, loadRequest, originalKey, saveRequest, signedKey, type SignBucket } from './store';
import { inviteMail, ownerSignedMail, reminderMail, sendMail, signedCopyMail } from './mail';
import { en } from '../../i18n/en';
import { es } from '../../i18n/es';

export interface SignEnv {
  SIGN_DOCS?: SignBucket;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  SIGN_OWNER_EMAILS?: string;
  RESEND_API_KEY?: string;
  SIGN_NOTIFY_URL?: string;
  SIGN_NOTIFY_SECRET?: string;
  SIGN_BOOKING_SECRET?: string;
}

export interface SignDeps {
  verify: (token: string, env: { ACCESS_TEAM_DOMAIN?: string; ACCESS_AUD?: string }) => Promise<string | null>;
  fetchImpl?: typeof fetch;
  now?: () => number;
  uuid?: () => string;
}

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

const json = (obj: unknown, status = 200): Response =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

/** The Access JWT: the `Cf-Access-Jwt-Assertion` header, or the
 *  `CF_Authorization` cookie browsers carry after the email OTP (FR3). */
export function readToken(request: Request): string | null {
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  if (header) return header;
  const cookie = request.headers.get('Cookie') ?? '';
  for (const part of cookie.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === 'CF_Authorization' && rest.length > 0) return rest.join('=').trim();
  }
  return null;
}

function ownerAllowlist(env: SignEnv): string[] {
  return (env.SIGN_OWNER_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => e !== '');
}

export function isOwnerEmail(email: string, env: SignEnv): boolean {
  return ownerAllowlist(env).includes(email.toLowerCase());
}

async function authedEmail(request: Request, env: SignEnv, deps: SignDeps): Promise<string | null> {
  const token = readToken(request);
  if (!token) return null;
  return deps.verify(token, env);
}

/** The signed PDF: the original pages unchanged plus the designed seal
 *  page in the request's language (FR6). */
export async function buildSignedPdf(original: Uint8Array, e: EvidenceInput): Promise<Uint8Array> {
  const src = await PDFDocument.load(original, { ignoreEncryption: true });
  const doc = await PDFDocument.create();
  const copied = await doc.copyPages(src, src.getPageIndices());
  for (const p of copied) doc.addPage(p);
  await sealPage(doc, e, e.lang === 'en' ? en.sign : es.sign);
  return new Uint8Array(await doc.save());
}

/** POST /api/sign-request: the owner creates a request (FR1). Multipart
 *  form: pdf, title, name, email, auditSlug?, lang?. */
export async function handleCreateRequest(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  const uuid = deps.uuid ?? newRequestId;
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  const file = form.get('pdf');
  const title = String(form.get('title') ?? '').trim();
  const name = String(form.get('name') ?? '').trim();
  const signerEmail = String(form.get('email') ?? '').trim().toLowerCase();
  const auditSlug = String(form.get('auditSlug') ?? '').trim();
  const lang = asSignLang(form.get('lang'));
  const issuerName = String(form.get('issuerName') ?? '').trim();
  const issuerId = String(form.get('issuerId') ?? '').trim();

  if (!(file instanceof File)) return json({ ok: false, error: 'pdf' }, 400);
  if (file.size <= 0 || file.size > MAX_PDF_BYTES) return json({ ok: false, error: 'pdf' }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 5 || new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') {
    return json({ ok: false, error: 'pdf' }, 400);
  }
  if (title === '' || title.length > 140) return json({ ok: false, error: 'title' }, 400);
  if (name.length < 2 || name.length > 120 || name.includes('\n')) return json({ ok: false, error: 'name' }, 400);
  if (issuerName.length < 2 || issuerName.length > 120 || issuerName.includes('\n')) {
    return json({ ok: false, error: 'issuer' }, 400);
  }
  if (issuerId === '' || issuerId.length > 60 || issuerId.includes('\n')) {
    return json({ ok: false, error: 'issuer' }, 400);
  }
  if (!EMAIL_RE.test(signerEmail)) return json({ ok: false, error: 'email' }, 400);
  if (auditSlug !== '' && !SLUG_RE.test(auditSlug)) return json({ ok: false, error: 'audit' }, 400);

  // The signing-session option: off unless the owner ticks the box. A
  // random capability is minted and only its hash is stored.
  const bookSession = ['1', 'on', 'true'].includes(String(form.get('bookSession') ?? '').toLowerCase());
  const bookingToken = bookSession ? uuid() : null;

  const createdAt = new Date(now()).toISOString();
  const req: SigningRequest = {
    id: uuid(),
    title,
    signerName: name,
    signerEmail,
    auditSlug: auditSlug === '' ? null : auditSlug,
    origHash: await sha256Hex(bytes),
    createdAt,
    labAcceptedAt: createdAt,
    issuerName,
    issuerId,
    issuerEmail: email.toLowerCase(),
    issuerSignedAt: createdAt,
    lang,
    signerIp: '',
    signerUserAgent: '',
    bookingTokenHash: bookingToken ? await sha256Hex(new TextEncoder().encode(bookingToken)) : null,
    bookedAt: null,
    bookingGuests: null,
    lastManualResendAt: null,
    reminder1At: null,
    reminder2At: null,
    status: 'pending',
    signedAt: null,
    signedHash: null,
  };
  try {
    await env.SIGN_DOCS.put(originalKey(req.id), bytes, { httpMetadata: { contentType: 'application/pdf' } });
    await saveRequest(env.SIGN_DOCS, req);
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  const origin = new URL(request.url).origin;
  const link = `${origin}${lang === 'es' ? '/es' : ''}/sign/${req.id}`;
  const dict = lang === 'es' ? es.sign : en.sign;
  const bookingLink = bookingToken ? bookingUrlFor(origin, lang, req.id, bookingToken) : undefined;
  await sendMail(
    env,
    inviteMail(dict, { to: signerEmail, signerName: name, title, link, lang, ...(bookingLink ? { bookingLink } : {}) }),
    deps.fetchImpl,
  );
  return json({ ok: true, id: req.id, link, ...(bookingLink ? { bookingLink } : {}) });
}

/** The booking page for one signing request: the Workbench booking section
 *  in the request's language, carrying the request id and its capability. */
export function bookingUrlFor(origin: string, lang: SignLang, id: string, token: string): string {
  const prefix = lang === 'es' ? '/es' : '';
  return `${origin}${prefix}/workbench?signing=${encodeURIComponent(id)}&key=${encodeURIComponent(token)}${BOOK_ANCHOR[lang]}`;
}

/** GET /api/sign-request: the owner's private list (FR8). */
export async function handleListRequests(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  const reqs = await listRequests(env.SIGN_DOCS);
  return json({
    ok: true,
    requests: reqs.map((r) => ({
      id: r.id,
      title: r.title,
      signerName: r.signerName,
      signerEmail: r.signerEmail,
      auditSlug: r.auditSlug,
      origHash: r.origHash,
      createdAt: r.createdAt,
      labAcceptedAt: r.labAcceptedAt,
      state: linkState(r, now()),
      status: r.status,
      signedAt: r.signedAt,
      signedHash: r.signedHash,
      bookedAt: r.bookedAt,
      bookingGuests: r.bookingGuests ?? null,
      lastManualResendAt: r.lastManualResendAt ?? null,
      reminder1At: r.reminder1At ?? null,
      reminder2At: r.reminder2At ?? null,
    })),
  });
}

async function readId(request: Request): Promise<string | null> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    return typeof body['id'] === 'string' ? (body['id'] as string) : null;
  } catch {
    return null;
  }
}

/** The resend body: the request id plus an optional corrected inbox. */
async function readResendBody(request: Request): Promise<{ id: string | null; newEmail: unknown }> {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    return {
      id: typeof body['id'] === 'string' ? (body['id'] as string) : null,
      newEmail: body['email'],
    };
  } catch {
    return { id: null, newEmail: undefined };
  }
}

/** POST /api/sign-revoke: the owner cancels a request (FR5). The signer
 *  link then reads as revoked; a signed request can no longer be revoked. */
export async function handleRevokeRequest(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  const id = await readId(request);
  if (!isRequestId(id)) return json({ ok: false, error: 'invalid' }, 400);
  const req = await loadRequest(env.SIGN_DOCS, id);
  if (!req) return json({ ok: false, error: 'missing' }, 404);
  if (req.status === 'signed') return json({ ok: false, error: 'signed' }, 409);
  if (req.status !== 'revoked') {
    try {
      // Revoking kills the signing link and the booking capability with it.
      await saveRequest(env.SIGN_DOCS, { ...req, status: 'revoked', bookingTokenHash: null });
    } catch {
      return json({ ok: false, error: 'store' }, 500);
    }
  }
  return json({ ok: true, id, status: 'revoked' });
}

/** POST /api/sign-resend: the owner re-sends the invitation mail (FR5).
 *  Only a pending, unexpired request can be re-sent. An optional `email`
 *  moves the request to a corrected address first: the contract, the
 *  signature slot and the expiry stay, only the inbox changes, and the
 *  reminder flags restart — the follow-up the old inbox got says nothing
 *  about the new one. */
export async function handleResendRequest(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (!isOwnerEmail(email, env)) return json({ ok: false, error: 'forbidden' }, 403);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  const { id, newEmail } = await readResendBody(request);
  if (!isRequestId(id)) return json({ ok: false, error: 'invalid' }, 400);
  const req = await loadRequest(env.SIGN_DOCS, id);
  if (!req) return json({ ok: false, error: 'missing' }, 404);
  if (req.status === 'signed') return json({ ok: false, error: 'signed' }, 409);
  if (req.status === 'revoked') return json({ ok: false, error: 'revoked' }, 410);
  if (req.status !== 'pending' || isExpired(req.createdAt, now())) {
    return json({ ok: false, error: 'expired' }, 410);
  }
  let target = req;
  if (newEmail !== undefined && newEmail !== null && newEmail !== '') {
    if (typeof newEmail !== 'string' || !EMAIL_RE.test(newEmail)) return json({ ok: false, error: 'invalid' }, 400);
    if (newEmail !== req.signerEmail) {
      target = { ...req, signerEmail: newEmail, reminder1At: null, reminder2At: null };
    }
  }
  const origin = new URL(request.url).origin;
  const link = `${origin}${target.lang === 'es' ? '/es' : ''}/sign/${target.id}`;
  const dict = target.lang === 'es' ? es.sign : en.sign;
  // The booking option travels only while the session is still unbooked:
  // a fresh capability rotates the old mailed link out.
  let bookingLink: string | undefined;
  let next = target;
  if (target.bookingTokenHash && !target.bookedAt) {
    const uuid = deps.uuid ?? newRequestId;
    const token = uuid();
    bookingLink = bookingUrlFor(origin, target.lang, target.id, token);
    next = { ...target, bookingTokenHash: await sha256Hex(new TextEncoder().encode(token)) };
    try {
      await saveRequest(env.SIGN_DOCS, next);
    } catch {
      return json({ ok: false, error: 'store' }, 500);
    }
  }
  await sendMail(
    env,
    inviteMail(dict, {
      to: next.signerEmail,
      signerName: next.signerName,
      title: next.title,
      link,
      lang: next.lang,
      ...(bookingLink ? { bookingLink } : {}),
    }),
    deps.fetchImpl,
  );
  // The owner's hand resend quiets the automatic reminders for 7 days.
  try {
    await saveRequest(env.SIGN_DOCS, { ...next, lastManualResendAt: new Date(now()).toISOString() });
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  return json({ ok: true, id, link, ...(bookingLink ? { bookingLink } : {}) });
}

/** The agent's WhatsApp line, prefilled per language so the conversation
 *  shows it came from a contract reminder. */
const WA_NUMBER = 'https://wa.me/573053892323';

const REMINDER_1_MS = 7 * 24 * 60 * 60 * 1000;
const REMINDER_2_MS = 14 * 24 * 60 * 60 * 1000;
/** A hand resend quiets the automatic reminders for this long. */
const RESEND_QUIET_MS = 7 * 24 * 60 * 60 * 1000;

export interface ReminderRun {
  sent: string[];
  failed: string[];
}

/** One scheduled pass over every signing request: a request still pending 7
 *  days after it was sent gets its first reminder, at 14 days its second,
 *  and no request ever receives more than these two. Signed, revoked and
 *  expired requests are skipped, as is any request the owner re-sent by hand
 *  within the last 7 days. A send that fails stamps nothing, so the next
 *  run retries it instead of losing it. */
export async function runSignReminders(
  bucket: SignBucket | undefined,
  env: SignEnv,
  deps: SignDeps,
  origin: string,
): Promise<ReminderRun> {
  const now = deps.now ?? Date.now;
  const at = now();
  const run: ReminderRun = { sent: [], failed: [] };
  if (!bucket) return run;
  const reqs = await listRequests(bucket);
  for (const req of reqs) {
    if (req.status !== 'pending' || !canSign(req, at)) continue;
    if (req.reminder1At && req.reminder2At) continue;
    const created = Date.parse(req.createdAt);
    if (!Number.isFinite(created)) continue;
    const age = at - created;
    let nth: 1 | 2 | null = null;
    if (!req.reminder1At && age >= REMINDER_1_MS) nth = 1;
    else if (req.reminder1At && !req.reminder2At && age >= REMINDER_2_MS) nth = 2;
    if (!nth) continue;
    if (req.lastManualResendAt) {
      const resent = Date.parse(req.lastManualResendAt);
      if (Number.isFinite(resent) && at - resent < RESEND_QUIET_MS) continue;
    }
    const dict = req.lang === 'es' ? es.sign : en.sign;
    const link = `${origin}${req.lang === 'es' ? '/es' : ''}/sign/${req.id}`;
    const whatsappLink = `${WA_NUMBER}?text=${encodeURIComponent(dict.mailReminderWhatsapp.replace('{title}', req.title))}`;
    const mailed = await sendMail(
      env,
      reminderMail(dict, {
        to: req.signerEmail,
        signerName: req.signerName,
        title: req.title,
        link,
        lang: req.lang,
        whatsappLink,
        nth,
      }),
      deps.fetchImpl,
    );
    if (!mailed) {
      run.failed.push(req.id);
      continue;
    }
    try {
      await saveRequest(bucket, {
        ...req,
        ...(nth === 1 ? { reminder1At: new Date(at).toISOString() } : { reminder2At: new Date(at).toISOString() }),
      });
      run.sent.push(req.id);
    } catch {
      // The mail went out but the slot is unstamped: the next run sends it
      // again rather than losing track of it.
      run.failed.push(req.id);
    }
  }
  return run;
}

function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ?? '';
}

/** POST /api/sign-complete: the signer signs (FR5, FR6). JSON body:
 *  id, name, idNumber, accept, hash. */
export async function handleSignComplete(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const now = deps.now ?? Date.now;
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  const { id, name, idNumber, accept, hash } = body as {
    id?: unknown; name?: unknown; idNumber?: unknown; accept?: unknown; hash?: unknown;
  };
  if (!isRequestId(id)) return json({ ok: false, error: 'invalid' }, 400);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  const req = await loadRequest(env.SIGN_DOCS, id);
  if (!req) return json({ ok: false, error: 'missing' }, 404);
  if (req.status === 'signed') return json({ ok: false, error: 'signed' }, 409);
  if (req.status === 'revoked') return json({ ok: false, error: 'revoked' }, 410);
  if (!canSign(req, now())) {
    if (req.status !== 'expired') {
      try {
        await saveRequest(env.SIGN_DOCS, { ...req, status: 'expired' });
      } catch {
        // The expiry mark is a courtesy; the link stays expired regardless.
      }
    }
    return json({ ok: false, error: 'expired' }, 410);
  }
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  if (email.toLowerCase() !== req.signerEmail.toLowerCase()) return json({ ok: false, error: 'forbidden' }, 403);
  const fullName = typeof name === 'string' ? name.trim() : '';
  const idNum = typeof idNumber === 'string' ? idNumber.trim() : '';
  if (fullName.length < 2 || fullName.length > 120 || fullName.includes('\n')) {
    return json({ ok: false, error: 'name' }, 400);
  }
  if (idNum === '' || idNum.length > 60 || idNum.includes('\n')) return json({ ok: false, error: 'id' }, 400);
  if (accept !== true) return json({ ok: false, error: 'accept' }, 400);
  if (typeof hash !== 'string' || hash.toLowerCase() !== req.origHash) {
    // A changed document needs a new request: the hash must match exactly.
    return json({ ok: false, error: 'hash' }, 422);
  }
  let original: Uint8Array;
  try {
    const obj = await env.SIGN_DOCS.get(originalKey(req.id));
    if (!obj) return json({ ok: false, error: 'missing' }, 404);
    original = new Uint8Array(await obj.arrayBuffer());
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  const signedAt = new Date(now());
  const origin = new URL(request.url).origin;
  const signerIp = clientIp(request);
  const signerUserAgent = request.headers.get('User-Agent') ?? '';
  const evidence: EvidenceInput = {
    signerName: fullName,
    idNumber: idNum,
    verifiedEmail: email.toLowerCase(),
    signedAt,
    ip: signerIp,
    userAgent: signerUserAgent,
    origHash: req.origHash,
    labAcceptedAt: req.labAcceptedAt,
    requestId: req.id,
    issuerName: req.issuerName,
    issuerId: req.issuerId,
    issuerEmail: req.issuerEmail,
    issuerSignedAt: req.issuerSignedAt,
    lang: req.lang,
    verifyUrl: verifyUrlFor(origin, req.lang, req.id),
  };
  let signed: Uint8Array;
  try {
    signed = await buildSignedPdf(original, evidence);
  } catch {
    return json({ ok: false, error: 'pdf' }, 500);
  }
  const signedHash = await sha256Hex(signed);
  try {
    await env.SIGN_DOCS.put(signedKey(req.id), signed, { httpMetadata: { contentType: 'application/pdf' } });
    // Signing closes the booking capability: the session link stops working.
    await saveRequest(env.SIGN_DOCS, { ...req, status: 'signed', signedAt: signedAt.toISOString(), signedHash, signerIp, signerUserAgent, bookingTokenHash: null });
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  // The seal page renders in the request's language; the mailed copy
  // follows the signer's page language, Spanish by default.
  const lang: 'en' | 'es' = body.lang === 'en' ? 'en' : 'es';
  await sendMail(
    env,
    signedCopyMail(lang === 'es' ? es.sign : en.sign, {
      to: req.signerEmail,
      title: req.title,
      signedHash,
      lang,
      pdf: signed,
    }),
    deps.fetchImpl,
  );
  const ownerDict = req.lang === 'es' ? es.sign : en.sign;
  const ownerWhen = new Intl.DateTimeFormat(req.lang, {
    timeZone: 'America/Bogota',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(signedAt);
  const ownerConsoleLink = `${origin}${req.lang === 'es' ? '/es' : ''}/sign/owner`;
  const ownerPdfLink = `${origin}/api/sign-file?id=${req.id}&signed=1`;
  for (const owner of ownerAllowlist(env)) {
    try {
      const ownerSent = await sendMail(
        env,
        ownerSignedMail(ownerDict, {
          to: owner,
          signerName: fullName,
          title: req.title,
          when: ownerWhen,
          consoleLink: ownerConsoleLink,
          pdfLink: ownerPdfLink,
          lang: req.lang,
        }),
        deps.fetchImpl,
      );
      if (!ownerSent) console.error(`[sign] owner notice not sent to ${owner} for request ${req.id}`);
    } catch (err) {
      // The signature stands without the owner notice; the signer mail is unaffected.
      console.error(`[sign] owner notice failed for ${owner} on request ${req.id}:`, err);
    }
  }
  if (env.SIGN_NOTIFY_URL) {
    try {
      await (deps.fetchImpl ?? fetch)(env.SIGN_NOTIFY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(env.SIGN_NOTIFY_SECRET ? { Authorization: `Bearer ${env.SIGN_NOTIFY_SECRET}` } : {}),
        },
        body: JSON.stringify({ text: signedNotice(req.title, req.id) }),
      });
    } catch {
      // The signature stands without the notice; the operator misses one line.
    }
  }
  return json({ ok: true, signedHash });
}

/** GET /api/sign-file?id=&signed=: the original or the signed PDF (FR4, FR6).
 *  The signer sees it only with the request's verified email; the owner with
 *  any owner-allowlisted address. */
export async function handleSignFile(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const url = new URL(request.url);
  const id = url.searchParams.get('id') ?? '';
  const wantSigned = url.searchParams.get('signed') === '1';
  if (!isRequestId(id)) return json({ ok: false, error: 'invalid' }, 400);
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  const req = await loadRequest(env.SIGN_DOCS, id);
  if (!req) return json({ ok: false, error: 'missing' }, 404);
  const email = await authedEmail(request, env, deps);
  if (!email) return json({ ok: false, error: 'unauthorized' }, 401);
  const allowed = isOwnerEmail(email, env) || email.toLowerCase() === req.signerEmail.toLowerCase();
  if (!allowed) return json({ ok: false, error: 'forbidden' }, 403);
  if (wantSigned && req.status !== 'signed') return json({ ok: false, error: 'missing' }, 404);
  let bytes: Uint8Array;
  try {
    const obj = await env.SIGN_DOCS.get(wantSigned ? signedKey(id) : originalKey(id));
    if (!obj) return json({ ok: false, error: 'missing' }, 404);
    bytes = new Uint8Array(await obj.arrayBuffer());
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/pdf',
    'Content-Length': String(bytes.length),
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex',
  };
  if (wantSigned) headers['Content-Disposition'] = 'attachment; filename="signed-document.pdf"';
  // A fresh view: Response wants a real ArrayBuffer, never a shared one.
  const view = new Uint8Array(bytes.length);
  view.set(bytes);
  return new Response(view, { status: 200, headers });
}

/** The booking capability check shared by the validation read and the
 *  booking confirmation: the capability only works for its own request,
 *  while the request is pending and unexpired, and until the session is
 *  booked. Returns the request, or the refusal response to send. */
async function bookingCapability(
  env: SignEnv,
  deps: SignDeps,
  id: unknown,
  token: unknown,
  allowBooked = false,
): Promise<{ req: SigningRequest } | { refusal: Response }> {
  const now = deps.now ?? Date.now;
  if (!env.SIGN_DOCS) return { refusal: json({ ok: false, error: 'unavailable' }, 503) };
  if (!isRequestId(id) || typeof token !== 'string' || token === '') {
    return { refusal: json({ ok: false, error: 'invalid' }, 400) };
  }
  const req = await loadRequest(env.SIGN_DOCS, id);
  if (!req) return { refusal: json({ ok: false, error: 'missing' }, 404) };
  // A booked session cannot be booked twice: the link is used up.
  if (req.bookedAt && !allowBooked) return { refusal: json({ ok: false, error: 'booked' }, 409) };
  if (req.status === 'signed') return { refusal: json({ ok: false, error: 'signed' }, 409) };
  if (req.status === 'revoked') return { refusal: json({ ok: false, error: 'revoked' }, 410) };
  if (req.status !== 'pending' || isExpired(req.createdAt, now())) {
    return { refusal: json({ ok: false, error: 'expired' }, 410) };
  }
  // The terminal states report first, so a cleared hash still reads as the
  // state that cleared it. Otherwise the capability must match the stored
  // hash: unknown or forged capabilities read as missing.
  if (!req.bookingTokenHash) return { refusal: json({ ok: false, error: 'missing' }, 404) };
  const presented = await sha256Hex(new TextEncoder().encode(token));
  if (presented !== req.bookingTokenHash) return { refusal: json({ ok: false, error: 'missing' }, 404) };
  return { req };
}

/** GET /api/sign-booking?id=&token=: the booking worker (and the booking
 *  page) checks the capability before showing slots. No Access JWT: the
 *  unguessable capability is the credential. */
export async function handleValidateSignBooking(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const url = new URL(request.url);
  const checked = await bookingCapability(env, deps, url.searchParams.get('id'), url.searchParams.get('token'));
  if ('refusal' in checked) return checked.refusal;
  const { req } = checked;
  return json({
    ok: true,
    id: req.id,
    signerName: req.signerName,
    signerEmail: req.signerEmail,
    ownerEmail: req.issuerEmail,
    lang: req.lang,
    title: req.title,
  });
}

/** POST /api/sign-booking: the booking worker confirms the exact start it
 *  just reserved. JSON body: id, token, start. The booked time is saved
 *  only here, after the successful reservation, so the owner list reads it
 *  and every later validation refuses the replay. */
export async function handleConfirmSignBooking(request: Request, env: SignEnv, deps: SignDeps): Promise<Response> {
  const secret = env.SIGN_BOOKING_SECRET;
  if (!secret) return json({ ok: false, error: 'unavailable' }, 503);
  if (request.headers.get('Authorization') !== `Bearer ${secret}`) {
    return json({ ok: false, error: 'unauthorized' }, 401);
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  const checked = await bookingCapability(env, deps, body['id'], body['token'], true);
  if ('refusal' in checked) return checked.refusal;
  const { req } = checked;
  const start = body['start'];
  if (typeof start !== 'string' || !Number.isFinite(Date.parse(start))) {
    return json({ ok: false, error: 'invalid' }, 400);
  }
  // The Worker may retry if Pages committed the confirmation but its
  // response was lost. Accept only the same reservation as an idempotent
  // confirmation; a different start remains a used capability. The guests
  // are stored only on the first confirmation: a retry ignores new ones.
  if (req.bookedAt) {
    return req.bookedAt === start
      ? json({ ok: true, id: req.id, bookedAt: start })
      : json({ ok: false, error: 'booked' }, 409);
  }
  const guests = Array.isArray(body['guests'])
    ? (body['guests'] as unknown[]).filter((g): g is string => typeof g === 'string')
    : [];
  if (!env.SIGN_DOCS) return json({ ok: false, error: 'unavailable' }, 503);
  try {
    await saveRequest(env.SIGN_DOCS, { ...req, bookedAt: start, bookingGuests: guests });
  } catch {
    return json({ ok: false, error: 'store' }, 500);
  }
  return json({ ok: true, id: req.id, bookedAt: start });
}
