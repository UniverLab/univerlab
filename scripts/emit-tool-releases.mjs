/** Publish `dist/tool-releases.json`: the site version and the newest published release per tool.
 *
 *  Runs at the end of the shared build-site action, after `npm run build`,
 *  so every site build — release, refresh or preview — publishes the file
 *  the refresh workflow reads from the live site. The file carries:
 *  - `site`: the version of this build, from package.json. The refresh deploys
 *    only when it equals the version of the release tag it built.
 *  - one entry per tool: the newest published release, prereleases included,
 *    drafts excluded (see `src/lib/tool-releases.ts`). The refresh compares it
 *    against what GitHub publishes now.
 *
 *  The build's release reading (`RELEASE_READING`, see
 *  `src/lib/release-reading.ts`) decides a tool GitHub does not answer for:
 *  lenient records it as `null` with a warning, so a release is never blocked;
 *  strict fails the build, so a refresh never publishes a file that hides a
 *  tool's releases. Either way the refresh treats a `null` entry as outdated
 *  once GitHub answers again.
 *
 *  Runs on plain Node (24+) via native type-stripping.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveExperiments } from '../src/lib/experiments.ts';
import { readCurrentReleases, SITE_KEY } from '../src/lib/tool-releases.ts';
import { currentReleaseReading } from '../src/lib/release-reading.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'dist', 'tool-releases.json');

const siteVersion = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8')).version;
if (typeof siteVersion !== 'string' || !siteVersion) {
  throw new Error('emit-tool-releases: package.json has no version');
}
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;
const reading = currentReleaseReading(process.env);

const current = await readCurrentReleases(fetch, token, liveExperiments, {
  failOpen: reading === 'lenient',
});
const file = { [SITE_KEY]: siteVersion, ...current };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(file, null, 2)}\n`, 'utf8');
console.log(
  `emit-tool-releases: wrote ${OUT} (site ${siteVersion}, ${Object.keys(current).length} tools, ${reading} reading)`,
);
