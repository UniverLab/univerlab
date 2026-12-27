/** Live lab status: the version and date each tool shows come from its newest
 *  published GitHub release, not from the hand-edited `status.json`.
 *
 *  - The newest release is chosen by `selectNewestRelease` (tool-releases.ts):
 *    prereleases count, drafts do not, newest by `published_at ?? created_at`.
 *  - The tag's leading `v` is dropped and the rest must match `VERSION_RE`;
 *    a tag that does not is an error in both modes, naming tool and tag.
 *  - The date is the release's publication day in UTC.
 *  - A tool with no published release, or with no repository, keeps its
 *    `status.json` row without a request.
 *  - A tool GitHub does not answer for: a strict build (the automatic site
 *    refresh) fails naming it; a lenient build warns once and keeps the row.
 *  - Each slug is requested at most once per build: the lookups are memoized
 *    at module level, like `releases.ts`.
 */
import { experiments } from './experiments';
import { parseGitHubUrl } from './github-sync';
import { currentReleaseReading } from './release-reading';
import { loadStatus, VERSION_RE, type StatusEntry } from './status';
import { readNewestRelease, ToolReleasesApiError, type ToolRelease } from './tool-releases';

const cache = new Map<string, Promise<ToolRelease | null>>();

/** Same token `releases.ts` sends: unauthenticated runner traffic is rate-limited. */
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;

/** Newest published release of `slug`, memoized. A lenient build turns an
 *  unanswered GitHub request into one warning and `null`; a strict build
 *  rethrows it. The error text already names the repository. */
function newestRelease(slug: string): Promise<ToolRelease | null> {
  let hit = cache.get(slug);
  if (!hit) {
    hit = readNewestRelease(slug, fetch, token).catch((err: unknown) => {
      if (!(err instanceof ToolReleasesApiError)) throw err;
      if (currentReleaseReading() === 'strict') throw err;
      console.warn(`status-live: ${err.message} — status.json row kept`);
      return null;
    });
    cache.set(slug, hit);
  }
  return hit;
}

async function liveRow(row: StatusEntry): Promise<StatusEntry> {
  const exp = experiments.find((e) => e.id === row.id);
  const parsed = exp ? parseGitHubUrl(exp.github) : null;
  if (!parsed) return row;
  const slug = `${parsed.owner}/${parsed.repo}`;
  const release = await newestRelease(slug);
  if (!release) return row;

  const tag = release.version;
  const version = tag.replace(/^v/, '');
  if (!VERSION_RE.test(version)) {
    throw new Error(`status-live: ${row.id} (${slug}): tag ${JSON.stringify(tag)} is not a version`);
  }
  const published = new Date(release.publishedAt);
  if (Number.isNaN(published.getTime())) {
    throw new Error(`status-live: ${row.id} (${slug}): release ${tag} has no publication date`);
  }
  return { ...row, version, deployedAt: published.toISOString().slice(0, 10) };
}

/** Every status row, validated by `loadStatus()`, with the version and date
 *  of the newest published release where the tool has one. Sorted by id. */
export async function loadLiveStatus(): Promise<StatusEntry[]> {
  return Promise.all(loadStatus().map((row) => liveRow(row)));
}
