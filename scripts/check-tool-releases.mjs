/** Compare the live site's `tool-releases.json` with the newest published releases.
 *
 *  Exit 0 with `outdated=true` when the live site is behind: a new, deleted
 *  or changed newest release on any tool the site tracks. Exit 0 with
 *  `outdated=false` when they match, or when the live site version is not the
 *  version of the release tag checked out here (a newer site may be live
 *  whose tag does not exist yet, or the live file predates the `site` key):
 *  the reason says which. Exit 1 when the live file cannot be read (missing,
 *  an error answer, not JSON) or a tool release cannot be read at all: the
 *  refresh fails before any build or deploy, and the message names what was
 *  answered. A missing or unreadable file is never an outdated verdict.
 *
 *  Appends `outdated=<bool>` and a one-line `reason=<text>` to `$GITHUB_OUTPUT`
 *  when it is set, so later steps can gate on `steps.<id>.outputs.outdated`
 *  and report the reason.
 *
 *  The tool list comes from the site's own data (`liveExperiments`), never
 *  from a second list. The site version comes from this checkout's
 *  package.json. Tag names only travel as values, never interpolated into
 *  script text.
 *
 *  Env: SITE_URL (default `https://univerlab.pages.dev`, the Pages project's
 *  production address: univerlab.org answers GitHub runners with a challenge),
 *  GITHUB_TOKEN or GH_TOKEN (lifts the rate limit). Runs on plain Node (24+)
 *  via native type-stripping.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveExperiments } from '../src/lib/experiments.ts';
import {
  checkForRefresh,
  ToolReleasesApiError,
  LiveReleasesUnreadableError,
} from '../src/lib/tool-releases.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteUrl = (process.env.SITE_URL || 'https://univerlab.pages.dev').replace(/\/$/, '');
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
const siteVersion = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version;

try {
  const { outdated, reason } = await checkForRefresh(
    siteUrl,
    fetch,
    token,
    liveExperiments,
    siteVersion,
  );
  // One line each: a reason from live data must never break the output format.
  const oneLine = String(reason).replace(/\s+/g, ' ');
  const line = `outdated=${outdated ? 'true' : 'false'}`;
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `${line}\nreason=${oneLine}\n`, 'utf8');
  }
  console.log(line);
  console.log(`reason=${oneLine}`);
} catch (err) {
  const kind =
    err instanceof LiveReleasesUnreadableError || err instanceof ToolReleasesApiError
      ? ''
      : 'unexpected error: ';
  console.error(`check-tool-releases: ${kind}${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
