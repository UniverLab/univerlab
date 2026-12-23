/** Compare the live site's `tool-releases.json` with the newest published releases.
 *
 *  Exit 0 with `outdated=true` when the site is behind (missing or unreadable
 *  live file, or a new, deleted or changed newest release on any tool the
 *  site tracks); exit 0 with `outdated=false` when they match. Exit 1 when a
 *  tool release cannot be read at all — the refresh workflow fails before
 *  the deploy instead of shipping a page that lost its version. When
 *  `$GITHUB_OUTPUT` is set, `outdated=<bool>` is appended there so a later
 *  job can gate on `steps.<id>.outputs.outdated`.
 *
 *  The tool list comes from the site's own data (`liveExperiments`), never
 *  from a second list. Tag names only travel as values, never interpolated
 *  into script text.
 *
 *  Env: SITE_URL (default `https://univerlab.org`), GITHUB_TOKEN or GH_TOKEN
 *  (lifts the rate limit). Runs on plain Node (24+) via native type-stripping.
 */
import { appendFileSync } from 'node:fs';
import { liveExperiments } from '../src/lib/experiments.ts';
import {
  checkForRefresh,
  ToolReleasesApiError,
} from '../src/lib/tool-releases.ts';

const siteUrl = (process.env.SITE_URL || 'https://univerlab.org').replace(/\/$/, '');
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;

try {
  const { outdated, reason } = await checkForRefresh(siteUrl, fetch, token, liveExperiments);
  const line = `outdated=${outdated ? 'true' : 'false'}`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${line}\n`, 'utf8');
  console.log(line);
  console.log(`reason=${reason}`);
} catch (err) {
  const message = err instanceof ToolReleasesApiError ? err.message : String(err);
  console.error(`check-tool-releases: ${message}`);
  process.exit(1);
}
