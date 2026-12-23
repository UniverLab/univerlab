/** The one switch for how a site build reads tool releases.
 *
 *  `lenient` (release and preview builds): a tool GitHub does not answer for
 *  is warned about and omitted, so a release is never blocked by GitHub.
 *  `strict` (the automatic site refresh, which deploys without approval): the
 *  same tool fails the build, so a refresh never publishes a page that lost
 *  its version or a `tool-releases.json` entry. A tool that answers and has
 *  no stable or no published release is not a failure in either mode.
 *
 *  The build action sets `RELEASE_READING` from its `release-reading` input;
 *  an unset or empty value is `lenient`. Any other value is a mistake and
 *  throws, so a typo can never silently select the lenient reading.
 *
 *  No runtime imports: the emit script runs this through Node's native
 *  type-stripping.
 */
export type ReleaseReading = 'strict' | 'lenient';

export const RELEASE_READING_ENV = 'RELEASE_READING';

export function releaseReadingFrom(value: string | undefined): ReleaseReading {
  if (value === undefined || value === '' || value === 'lenient') return 'lenient';
  if (value === 'strict') return 'strict';
  throw new Error(`${RELEASE_READING_ENV} must be "strict" or "lenient", got "${value}"`);
}

/** The reading the running build asked for, from its environment. */
export function currentReleaseReading(env: Record<string, string | undefined> = process.env): ReleaseReading {
  return releaseReadingFrom(env[RELEASE_READING_ENV]);
}
