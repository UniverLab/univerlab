/** Newest-published-release tracking for the automatic site refresh.
 *
 *  The site rebuilds itself every 30 minutes when a tool publishes a release
 *  (see `.github/workflows/site-refresh.yml`). Each build publishes
 *  `dist/tool-releases.json` — the newest published release per tool,
 *  prereleases included — and the refresh compares that live file against
 *  what GitHub publishes now. The page version (`src/lib/releases.ts`) keeps
 *  its own rule (highest *stable* release, warn-and-omit on failure); this
 *  module only decides whether a refresh is due, so a release GitHub cannot
 *  answer for fails the refresh before the deploy instead of shipping a page
 *  that lost its version.
 *
 *  No runtime imports beyond the site's own data: the two `scripts/*.mjs`
 *  CLIs run on plain Node via native type-stripping and import this file
 *  with an explicit `.ts` extension, the same way
 *  `scripts/stable-release-tag.ts` imports `stable-release.ts`.
 */
import { liveExperiments } from './experiments.ts';
import { parseGitHubUrl } from './github-sync.ts';

/** The only experiment fields the refresh reads: the site id and the repo URL. */
export interface TrackedExperiment {
  id: string;
  github: string;
}

/** One entry of `tool-releases.json`: the newest published release of a tool. */
export interface ToolRelease {
  version: string; // tag_name verbatim, e.g. 'v0.9.0'
  publishedAt: string; // ISO, published_at ?? created_at
  url: string; // html_url of the release page
}

/** `null` when the tool has no published release (or none could be read). */
export type ToolReleaseEntry = ToolRelease | null;

/** `tool-releases.json` body, keyed by `owner/repo` slug. */
export type ToolReleaseMap = Record<string, ToolReleaseEntry>;

/** A `/releases` list item, as far as the newest-release rule looks. */
export interface NewestReleaseCandidate {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  created_at?: unknown;
  html_url?: unknown;
}

/** A tool the refresh tracks: the site id plus its `owner/repo` slug. */
export interface TrackedTool {
  id: string;
  slug: string;
}

/** Every live experiment with a repository, from the site's own data — never
 *  a second list. Tools without a repository URL cannot have releases, so
 *  they are not tracked. */
export function trackedTools(exps: readonly TrackedExperiment[] = liveExperiments): TrackedTool[] {
  const tools: TrackedTool[] = [];
  for (const exp of exps) {
    const parsed = parseGitHubUrl(exp.github);
    if (!parsed) continue;
    tools.push({ id: exp.id, slug: `${parsed.owner}/${parsed.repo}` });
  }
  return tools;
}

/** Newest published release in a `/releases` list payload, or null when the
 *  repository has no published release. Drafts never count; prereleases do —
 *  the refresh fires on any new release, stable or not. Newest means the
 *  greatest `published_at ?? created_at`, never list order and never GitHub's
 *  "Latest" mark. `slug` (`owner/repo`) only feeds the `url` fallback when the
 *  payload omits `html_url`. */
export function selectNewestRelease(
  list: readonly NewestReleaseCandidate[] | null | undefined,
  slug = '',
): ToolRelease | null {
  if (!Array.isArray(list)) return null;
  let best: ToolRelease | null = null;
  let bestDate = '';
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    if (item.draft) continue;
    const tag = typeof item.tag_name === 'string' ? item.tag_name.trim() : '';
    if (!tag) continue;
    const date =
      (typeof item.published_at === 'string' && item.published_at) ||
      (typeof item.created_at === 'string' && item.created_at) ||
      '';
    // ISO timestamps compare lexicographically; strictly greater keeps the
    // first of two releases stamped with the same instant.
    if (best && date <= bestDate) continue;
    bestDate = date;
    best = {
      version: tag,
      publishedAt: date,
      url:
        (typeof item.html_url === 'string' && item.html_url) ||
        (slug ? `https://github.com/${slug}/releases/tag/${tag}` : ''),
    };
  }
  return best;
}

/** Why the live site is (or is not) behind the newest published releases. */
export interface CompareResult {
  outdated: boolean;
  reason: string;
}

/** Live file against freshly read releases: a new, deleted or changed newest
 *  release on any tracked tool — or a live file that is missing or unreadable,
 *  or a tool the site no longer tracks — means the site is outdated. */
export function compareToolReleases(live: unknown, current: ToolReleaseMap): CompareResult {
  if (!live || typeof live !== 'object' || Array.isArray(live)) {
    return { outdated: true, reason: 'live tool-releases.json is missing or unreadable' };
  }
  const seen = live as Record<string, unknown>;
  for (const [slug, entry] of Object.entries(current)) {
    if (!(slug in seen)) {
      return { outdated: true, reason: `${slug} is not in the live tool-releases.json` };
    }
    const liveVersion =
      seen[slug] && typeof seen[slug] === 'object'
        ? (seen[slug] as { version?: unknown }).version
        : undefined;
    const currentVersion = entry?.version ?? null;
    if ((liveVersion ?? null) !== currentVersion) {
      return {
        outdated: true,
        reason: `${slug} moved from ${liveVersion ?? 'none'} to ${currentVersion ?? 'none'}`,
      };
    }
  }
  for (const slug of Object.keys(seen)) {
    if (!(slug in current)) {
      return { outdated: true, reason: `${slug} is no longer tracked by the site` };
    }
  }
  return { outdated: false, reason: 'live tool releases match the newest published releases' };
}

/** Minimal fetch shape the refresh needs; injectable so tests stub it. */
export type FetchLike = (
  url: string,
  init?: { headers?: Record<string, string>; signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

/** The live site refuses to answer: missing file, non-200 status, bad JSON. */
export class LiveReleasesUnreadableError extends Error {}

/** GitHub refuses to answer for a tool: the refresh must fail before the
 *  deploy, so a page never loses its version because GitHub did not answer. */
export class ToolReleasesApiError extends Error {}

/** Read the live site's `tool-releases.json`. Anything missing or unparsable
 *  throws `LiveReleasesUnreadableError` — the caller treats the site as
 *  outdated, never as an error. */
export async function readLiveReleases(
  siteUrl: string,
  fetchFn: FetchLike = fetch,
): Promise<ToolReleaseMap> {
  const url = `${siteUrl.replace(/\/$/, '')}/tool-releases.json`;
  let res: Awaited<ReturnType<FetchLike>>;
  try {
    res = await fetchFn(url, { headers: { Accept: 'application/json' } });
  } catch (err) {
    throw new LiveReleasesUnreadableError(
      `cannot read the live tool-releases.json: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!res.ok) {
    throw new LiveReleasesUnreadableError(`live tool-releases.json answered HTTP ${res.status}`);
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    throw new LiveReleasesUnreadableError(
      `live tool-releases.json is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new LiveReleasesUnreadableError('live tool-releases.json is not a JSON object');
  }
  return body as ToolReleaseMap;
}

const LIST_TIMEOUT_MS = 15000;

/** Newest published release per tracked tool. A tool with no published
 *  releases maps to `null`; any tool GitHub does not answer for throws
 *  `ToolReleasesApiError` naming it — unless `failOpen` is set, in which case
 *  that tool maps to `null` with one warning line, mirroring the page
 *  version's warn-and-omit rule (`src/lib/releases.ts`). The build-time emit
 *  uses `failOpen`; the refresh check never does. */
export async function readCurrentReleases(
  fetchFn: FetchLike = fetch,
  token?: string,
  exps: readonly TrackedExperiment[] = liveExperiments,
  opts: { failOpen?: boolean } = {},
): Promise<ToolReleaseMap> {
  const current: ToolReleaseMap = {};
  for (const { slug } of trackedTools(exps)) {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'univerlab-site',
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), LIST_TIMEOUT_MS);
    try {
      const res = await fetchFn(`https://api.github.com/repos/${slug}/releases?per_page=100`, {
        headers,
        signal: ctrl.signal,
      });
      if (!res.ok) {
        throw new ToolReleasesApiError(
          `cannot read releases for ${slug}: GitHub answered HTTP ${res.status}`,
        );
      }
      let body: unknown;
      try {
        body = await res.json();
      } catch (err) {
        throw new ToolReleasesApiError(
          `cannot read releases for ${slug}: invalid JSON (${err instanceof Error ? err.message : String(err)})`,
        );
      }
      if (!Array.isArray(body)) {
        throw new ToolReleasesApiError(
          `cannot read releases for ${slug}: releases list is not an array`,
        );
      }
      current[slug] = selectNewestRelease(body, slug);
    } catch (err) {
      const apiError =
        err instanceof ToolReleasesApiError
          ? err
          : new ToolReleasesApiError(
              `cannot read releases for ${slug}: ${err instanceof Error ? err.message : String(err)}`,
            );
      if (!opts.failOpen) throw apiError;
      console.warn(`tool-releases: ${apiError.message} — recorded as null`);
      current[slug] = null;
    } finally {
      clearTimeout(timer);
    }
  }
  return current;
}

/** Live file against the newest published releases: `outdated` decides
 *  whether the refresh deploys. An unreadable live file means outdated; a
 *  tool GitHub does not answer for throws `ToolReleasesApiError`. */
export async function checkForRefresh(
  siteUrl: string,
  fetchFn: FetchLike = fetch,
  token?: string,
  exps: readonly TrackedExperiment[] = liveExperiments,
): Promise<CompareResult> {
  let live: ToolReleaseMap;
  try {
    live = await readLiveReleases(siteUrl, fetchFn);
  } catch (err) {
    if (err instanceof LiveReleasesUnreadableError) {
      return { outdated: true, reason: err.message };
    }
    throw err;
  }
  const current = await readCurrentReleases(fetchFn, token, exps);
  return compareToolReleases(live, current);
}
