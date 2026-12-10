// Private storage for the signing flow (FR8): originals, signed PDFs and
// their JSON sidecars live in the SIGN_DOCS R2 bucket and are never public.
// The JSON mirror follows the AUDITS pattern — R2 holds the bytes, a small
// sidecar holds what listings need without reading the PDFs.

import { asSignLang, type SigningRequest } from './evidence';

/** The R2 surface the signing flow needs: reads, writes and a prefix list. */
export interface SignBucket {
  get(key: string): Promise<{ body: ReadableStream | Uint8Array | string | null; text(): Promise<string>; arrayBuffer(): Promise<ArrayBuffer> } | null>;
  put(key: string, value: Uint8Array | ArrayBuffer | string, opts?: { httpMetadata?: { contentType?: string } }): Promise<void>;
  list(options?: { prefix?: string }): Promise<{ objects: { key: string }[] }>;
}

export const requestKey = (id: string): string => `requests/${id}.json`;
export const originalKey = (id: string): string => `originals/${id}.pdf`;
export const signedKey = (id: string): string => `signed/${id}.pdf`;

/** Request ids are hex tokens minted by the lab, never user input to trust. */
export function isRequestId(id: unknown): id is string {
  return typeof id === 'string' && /^[0-9a-f]{32}$/.test(id);
}

function isRequest(v: unknown): v is SigningRequest {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r['id'] === 'string' &&
    typeof r['title'] === 'string' &&
    typeof r['signerEmail'] === 'string' &&
    typeof r['origHash'] === 'string' &&
    typeof r['createdAt'] === 'string'
  );
}

export async function loadRequest(bucket: SignBucket | undefined, id: string): Promise<SigningRequest | null> {
  try {
    if (!bucket || !isRequestId(id)) return null;
    const obj = await bucket.get(requestKey(id));
    if (!obj) return null;
    const parsed: unknown = JSON.parse(await obj.text());
    if (!isRequest(parsed)) return null;
    // Sidecars written before the issuer block predate it: they read as
    // Spanish with an empty issuer block instead of failing to load.
    const r = parsed as unknown as Record<string, unknown>;
    const rawStatus = r['status'];
    const status =
      rawStatus === 'signed' || rawStatus === 'expired' || rawStatus === 'revoked' ? rawStatus : 'pending';
    return {
      ...parsed,
      status,
      issuerName: typeof r['issuerName'] === 'string' ? r['issuerName'] : '',
      issuerId: typeof r['issuerId'] === 'string' ? r['issuerId'] : '',
      issuerEmail: typeof r['issuerEmail'] === 'string' ? r['issuerEmail'] : '',
      issuerSignedAt: typeof r['issuerSignedAt'] === 'string' ? r['issuerSignedAt'] : parsed.createdAt,
      lang: asSignLang(r['lang']),
      signerIp: typeof r['signerIp'] === 'string' ? r['signerIp'] : '',
      signerUserAgent: typeof r['signerUserAgent'] === 'string' ? r['signerUserAgent'] : '',
      // Old sidecars predate the booking option: no capability, no session.
      bookingTokenHash: typeof r['bookingTokenHash'] === 'string' ? r['bookingTokenHash'] : null,
      bookedAt: typeof r['bookedAt'] === 'string' ? r['bookedAt'] : null,
      bookingGuests: Array.isArray(r['bookingGuests'])
        ? (r['bookingGuests'] as unknown[]).filter((g): g is string => typeof g === 'string')
        : null,
      // Old sidecars predate manual resends and automatic reminders: no
      // resend was ever recorded and no reminder ever went out for them.
      lastManualResendAt: typeof r['lastManualResendAt'] === 'string' ? r['lastManualResendAt'] : null,
      reminder1At: typeof r['reminder1At'] === 'string' ? r['reminder1At'] : null,
      reminder2At: typeof r['reminder2At'] === 'string' ? r['reminder2At'] : null,
    };
  } catch {
    return null;
  }
}

export async function saveRequest(bucket: SignBucket, req: SigningRequest): Promise<void> {
  await bucket.put(requestKey(req.id), JSON.stringify(req), {
    httpMetadata: { contentType: 'application/json; charset=utf-8' },
  });
}

/** Every request sidecar, newest first. Only metadata is read, never PDFs. */
export async function listRequests(bucket: SignBucket | undefined): Promise<SigningRequest[]> {
  try {
    if (!bucket?.list) return [];
    const listed = await bucket.list({ prefix: 'requests/' });
    const out: SigningRequest[] = [];
    for (const obj of listed.objects) {
      const m = /^requests\/([0-9a-f]{32})\.json$/.exec(obj.key);
      if (!m) continue;
      const req = await loadRequest(bucket, m[1]);
      if (req) out.push(req);
    }
    return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  } catch {
    return [];
  }
}
