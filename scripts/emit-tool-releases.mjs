/** Publish `dist/tool-releases.json`: the newest published release per tool.
 *
 *  Runs at the end of the shared build-site action, after `npm run build`,
 *  so every site build — release, refresh or preview — publishes the file
 *  the refresh workflow reads from the live site. Newest means greatest
 *  `published_at ?? created_at`, prereleases included, drafts excluded (see
 *  `src/lib/tool-releases.ts`): the same rule the refresh compares against.
 *
 *  Fail-open per tool, like the page version (`src/lib/releases.ts`): a tool
 *  GitHub does not answer for is recorded as `null`, never a build failure.
 *  The refresh treats `null`-vs-release as outdated and rebuilds once GitHub
 *  answers again, so the file heals itself instead of blocking a release.
 *
 *  Runs on plain Node (24+) via native type-stripping.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveExperiments } from '../src/lib/experiments.ts';
import { readCurrentReleases } from '../src/lib/tool-releases.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(ROOT, 'dist', 'tool-releases.json');

const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || undefined;

const current = await readCurrentReleases(fetch, token, liveExperiments, { failOpen: true });
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(current, null, 2)}\n`, 'utf8');
console.log(`emit-tool-releases: wrote ${OUT} (${Object.keys(current).length} tools)`);
