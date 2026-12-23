/** Highest-stable-release selector shared by the tool pages and the build action.
 *
 *  GitHub's "Latest" mark can stay stuck on an older release (astro-denoise
 *  showed 0.5.0 for two weeks after 0.6.0 was published), so neither the
 *  tool pages nor the docs build may trust it. Both list the repository's
 *  published releases and pick the winner with {@link selectStableRelease}:
 *  the highest semantic version among releases that are neither drafts nor
 *  prereleases. One request per repository; no pagination (a page of 100
 *  covers every tool repo).
 *
 *  No runtime imports: the build action runs this through Node's native
 *  type-stripping, where only erasable syntax is allowed.
 */

export interface StableReleaseCandidate {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  published_at?: unknown;
  created_at?: unknown;
  html_url?: unknown;
}

export interface StableRelease {
  version: string; // tag_name verbatim, e.g. 'v0.9.0'
  publishedAt: string; // ISO, published_at ?? created_at
  url: string; // html_url of the release page
}

const SEMVER_TAG = /^v?(\d+)\.(\d+)\.(\d+)$/;

function compareTriples(a: [number, number, number], b: [number, number, number]): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Highest stable release in a `/releases` list payload, or null when the
 *  repository has no stable release. Order-independent: drafts, prereleases
 *  and non-semver tags never count, so a backport published after a higher
 *  version still loses to it. `slug` (`owner/repo`) only feeds the `url`
 *  fallback when the payload omits `html_url`. */
export function selectStableRelease(
  list: readonly StableReleaseCandidate[] | null | undefined,
  slug = '',
): StableRelease | null {
  if (!Array.isArray(list)) return null;
  let best: StableRelease | null = null;
  let bestTriple: [number, number, number] | null = null;
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    if (item.draft || item.prerelease) continue;
    const tag = typeof item.tag_name === 'string' ? item.tag_name.trim() : '';
    const m = SEMVER_TAG.exec(tag);
    if (!m) continue;
    const triple: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (bestTriple && compareTriples(triple, bestTriple) <= 0) continue;
    const publishedAt =
      (typeof item.published_at === 'string' && item.published_at) ||
      (typeof item.created_at === 'string' && item.created_at) ||
      '';
    if (!publishedAt) continue;
    bestTriple = triple;
    best = {
      version: tag,
      publishedAt,
      url:
        (typeof item.html_url === 'string' && item.html_url) ||
        (slug ? `https://github.com/${slug}/releases/tag/${tag}` : ''),
    };
  }
  return best;
}
