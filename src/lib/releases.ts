/** Build-time latest-release lookup for an experiment's GitHub repository.
 *  Result is baked into the plate at build time — no client-side fetch, no
 *  exposed token. The build's release reading decides a tool GitHub does not
 *  answer for (see src/lib/release-reading.ts):
 *  - lenient (release and preview builds): one warning line, null, the build
 *    goes on without the plate's release segment;
 *  - strict (the automatic site refresh): the build fails naming the tool, so
 *    a refresh never publishes a page that lost its version.
 *  A tool that answers with no stable release is null with a warning in both
 *  modes; a repository URL without a repository is null without a request. */
import { parseGitHubUrl } from './github-sync';
import { selectStableRelease, type StableReleaseCandidate } from './stable-release';
import { currentReleaseReading } from './release-reading';

export interface ReleaseInfo {
  version: string; // tag_name verbatim, e.g. 'v0.9.0'
  publishedAt: string; // ISO, published_at ?? created_at
  url: string; // html_url of the release page
}

const TIMEOUT_MS = 5000;

const cache = new Map<string, Promise<ReleaseInfo | null>>();

function warn(scope: string, reason: string): void {
  console.warn(`releases: ${scope}: ${reason} — plate release segment omitted`);
}

/** A tool GitHub did not answer for: a strict build fails, a lenient one warns. */
function unanswered(slug: string, reason: string): null {
  if (currentReleaseReading() === 'strict') {
    throw new Error(`releases: ${slug}: ${reason} — the strict site build fails`);
  }
  warn(slug, reason);
  return null;
}

function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'TimeoutError')) return true;
  return (err as { name?: string } | null)?.name === 'AbortError';
}

/** What GitHub answered for the list: the parsed payload, or why it is unread. */
type ListRead = { list: StableReleaseCandidate[] } | { reason: string };

async function readList(slug: string): Promise<ListRead> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'univerlab-site',
  };
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.github.com/repos/${slug}/releases?per_page=100`, {
      headers,
      signal: ctrl.signal,
    });
    if (res.status === 404) return { reason: 'no published release (404)' };
    if (res.status === 403 || res.status === 429) return { reason: `rate limited (HTTP ${res.status})` };
    if (!res.ok) return { reason: `HTTP ${res.status}` };
    let body: unknown;
    try {
      body = (await res.json()) as unknown;
    } catch (err) {
      return { reason: `invalid JSON: ${err instanceof Error ? err.message : String(err)}` };
    }
    if (!Array.isArray(body)) return { reason: 'unexpected payload: releases list is not an array' };
    return { list: body as StableReleaseCandidate[] };
  } catch (err) {
    return {
      reason: isAbortError(err)
        ? `timeout after ${TIMEOUT_MS} ms`
        : `network error: ${err instanceof Error ? err.message : String(err)}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchRelease(github: string): Promise<ReleaseInfo | null> {
  const parsed = parseGitHubUrl(github);
  if (!parsed) {
    warn(github, 'no repository in github URL');
    return null;
  }
  const slug = `${parsed.owner}/${parsed.repo}`;
  const read = await readList(slug);
  if ('reason' in read) return unanswered(slug, read.reason);
  // Highest stable release by semver — never GitHub's "Latest" mark, which
  // can stay stuck on an older release after a newer one is published.
  const stable = selectStableRelease(read.list, slug);
  if (!stable) {
    warn(slug, 'no stable release — omitted');
    return null;
  }
  return stable;
}

export function latestRelease(github: string): Promise<ReleaseInfo | null> {
  const hit = cache.get(github);
  if (hit) return hit;
  const p = fetchRelease(github);
  cache.set(github, p);
  return p;
}

export function releaseAgeLabel(publishedAt: string, locale: string, now: Date = new Date()): string {
  const ms = Date.parse(publishedAt);
  if (Number.isNaN(ms)) return '';
  const days = Math.max(0, Math.floor((now.getTime() - ms) / 86_400_000));
  const [value, unit]: [number, 'day' | 'week' | 'month'] =
    days < 7 ? [days, 'day'] : days < 28 ? [Math.round(days / 7), 'week'] : [Math.round(days / 30.44), 'month'];
  // Unary -value is load-bearing: -0 formats as "0 days ago" while +0 formats
  // as "in 0 days". Do not rewrite as `0 - value` (which yields +0).
  return new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).format(-value, unit);
}
